"""Optional cross-encoder re-ranking of the first-stage candidates (Faz D).

The first stage (dense search + topic overlap + lexical channel, see `unified.UnifiedIndex.search`) hands over an
ordered candidate list. A cross-encoder reads question and passage together and gives each candidate a relevance
probability in 0..1; the best candidates are put first. Three rules keep this honest:

* **Abstain instead of guessing.** A cross-encoder often gives every candidate ~0.00x when the question and the
  slides are in different languages (Turkish question, English slide). The order of such scores is noise, so when
  the best score is below `abstain_below` the first-stage order is kept unchanged and the result says
  `rerank-abstained`. Optionally the re-ranker is not run at all for a question whose language differs from the
  candidates' (`cross_lingual = false`), `rerank-skipped-cross-lingual`.
* **One scale.** Whether the model already returns probabilities is decided once, when the model is loaded; a
  per-batch look at the min/max would leave one query on logits and the next on probabilities.
* **Own field.** The result is written to `rerank` on each candidate. `rank_score` / `similarity` keep their
  meaning, so the score floor and other thresholds of the first stage are untouched.

Everything is off unless RERANK_ENABLED=true. Variables (defaults in brackets):
RERANK_ENABLED [false], RERANK_MODEL [BAAI/bge-reranker-v2-m3], RERANK_CANDIDATES [20], RERANK_ABSTAIN_BELOW [0.05],
RERANK_CROSS_LINGUAL [true], RERANK_DEVICE [auto], RERANK_MAX_LENGTH [512], RERANK_BATCH_SIZE [16].
"""

from __future__ import annotations

import logging
import math
import os
import threading
from dataclasses import dataclass
from typing import Callable, Protocol, Sequence

log = logging.getLogger(__name__)

MODE_OFF = "off"
MODE_RERANKED = "reranked"
MODE_ABSTAINED = "rerank-abstained"
MODE_SKIPPED_CROSS_LINGUAL = "rerank-skipped-cross-lingual"
MODE_FAILED = "rerank-failed"


def _bool(value: str | None, default: bool) -> bool:
    if value is None or value.strip() == "":
        return default
    return value.strip().lower() in {"1", "true", "yes", "on"}


@dataclass(frozen=True)
class RerankSettings:
    enabled: bool = False
    model: str = "BAAI/bge-reranker-v2-m3"
    candidates: int = 20
    abstain_below: float = 0.05
    cross_lingual: bool = True
    device: str = ""
    max_length: int = 512
    batch_size: int = 16

    @classmethod
    def from_env(cls, env=None) -> "RerankSettings":
        g = (os.environ if env is None else env).get
        return cls(
            enabled=_bool(g("RERANK_ENABLED"), False),
            model=g("RERANK_MODEL") or cls.model,
            candidates=max(1, int(g("RERANK_CANDIDATES") or cls.candidates)),
            abstain_below=float(g("RERANK_ABSTAIN_BELOW") or cls.abstain_below),
            cross_lingual=_bool(g("RERANK_CROSS_LINGUAL"), True),
            device=g("RERANK_DEVICE") or "",
            max_length=int(g("RERANK_MAX_LENGTH") or cls.max_length),
            batch_size=int(g("RERANK_BATCH_SIZE") or cls.batch_size),
        )


class Reranker(Protocol):
    def score(self, query: str, texts: Sequence[str]) -> list[float]:
        """Relevance probabilities in 0..1, one per text, same order."""
        ...


def sigmoid(x: float) -> float:
    return 1.0 / (1.0 + math.exp(-x)) if x >= 0 else math.exp(x) / (1.0 + math.exp(x))


class CrossEncoderReranker:
    """sentence-transformers CrossEncoder, loaded lazily and once (thread-safe)."""

    def __init__(self, settings: RerankSettings):
        self._s = settings
        self._model = None
        self._needs_sigmoid = True
        self._lock = threading.Lock()

    @property
    def needs_sigmoid(self) -> bool:
        self._load()
        return self._needs_sigmoid

    def _load(self):
        if self._model is None:
            with self._lock:
                if self._model is None:
                    from sentence_transformers import CrossEncoder  # noqa: PLC0415 (optional extra)

                    device = self._s.device or None
                    model = CrossEncoder(self._s.model, max_length=self._s.max_length, device=device)
                    self._needs_sigmoid = not _returns_probabilities(model)
                    self._model = model
                    log.info("rerank.loaded", extra={"model": self._s.model, "sigmoid_applied_here": self._needs_sigmoid})
        return self._model

    def score(self, query: str, texts: Sequence[str]) -> list[float]:
        if not texts:
            return []
        model = self._load()
        raw = model.predict([(query, t) for t in texts], batch_size=self._s.batch_size, show_progress_bar=False)
        values = [float(x) for x in raw]
        return [sigmoid(v) for v in values] if self._needs_sigmoid else values


def _returns_probabilities(model) -> bool:
    """True when `predict` already ends in a sigmoid. Decided from the loaded model's activation, never from
    the values of one batch."""
    for attr in ("activation_fn", "activation_fct", "default_activation_function"):
        act = getattr(model, attr, None)
        if act is not None:
            return "sigmoid" in type(act).__name__.lower()
    return False


def _dominant_language(texts: Sequence[str], language_of: Callable[[str], str]) -> str | None:
    votes: dict[str, int] = {}
    for t in texts:
        votes[language_of(t)] = votes.get(language_of(t), 0) + 1
    return max(votes, key=votes.get) if votes else None


def apply_rerank(
    question: str,
    ranked: list[dict],
    reranker: Reranker | None,
    settings: RerankSettings,
    language_of: Callable[[str], str],
) -> tuple[list[dict], str]:
    """Re-order the head of `ranked` (first-stage order, best first). Returns (new list, mode).

    Only the first `settings.candidates` items are scored; the rest keep their place behind them. On any error the
    original order is returned (`rerank-failed`): ranking must never break a search."""
    if not settings.enabled or reranker is None or not ranked:
        return ranked, MODE_OFF
    head, tail = ranked[: settings.candidates], ranked[settings.candidates :]
    if not settings.cross_lingual:
        source = _dominant_language([e["text"] for e in head], language_of)
        if source is not None and language_of(question) != source:
            return ranked, MODE_SKIPPED_CROSS_LINGUAL
    try:
        scores = reranker.score(question, [e["text"] for e in head])
    except Exception:  # noqa: BLE001 - a broken model must not break search
        log.warning("rerank.failed", exc_info=True)
        return ranked, MODE_FAILED
    if len(scores) != len(head):
        return ranked, MODE_FAILED
    for e, s in zip(head, scores):
        e["rerank"] = round(float(s), 6)
    if max(scores) < settings.abstain_below:
        return ranked, MODE_ABSTAINED
    order = sorted(range(len(head)), key=lambda i: (-scores[i], i))  # stable: ties keep first-stage order
    return [head[i] for i in order] + tail, MODE_RERANKED
