"""Evidence layers (Faz E): the kind of document a chunk comes from decides how much it counts as evidence.

Lecture slides and notes are the primary evidence; a textbook is nearly as good; "other" is weaker; a past exam
is a style guide for questions, never evidence for an answer, so it weighs 0 and is left out of answer search.
Material that the system itself generated (summaries, board texts, video narrations) is never indexed as a source
(the unified index only holds uploaded files); `generated` therefore also weighs 0, as a guard if one ever shows up.

Weights multiply the fused (RRF) score of a hit, so they re-order close candidates but never create results.
Off unless EVIDENCE_LAYERS=on. EVIDENCE_LAYER_WEIGHTS overrides, e.g. "textbook=0.9,other=0.8".
Only the `RetrievalService` hat carries `document_type`; the unified index has no such field yet.
"""

from __future__ import annotations

import os

DEFAULT_WEIGHTS = {"slide": 1.0, "notes": 1.0, "textbook": 0.95, "other": 0.9, "past_exam": 0.0, "generated": 0.0}


def enabled_from_env(env=None) -> bool:
    return (os.environ if env is None else env).get("EVIDENCE_LAYERS", "").strip().lower() in {"1", "true", "on", "yes"}


def weights_from_env(env=None) -> dict[str, float]:
    raw = (os.environ if env is None else env).get("EVIDENCE_LAYER_WEIGHTS", "")
    weights = dict(DEFAULT_WEIGHTS)
    for part in raw.split(","):
        key, _, value = part.partition("=")
        key = key.strip()
        if key and value.strip():
            try:
                weights[key] = max(0.0, min(1.0, float(value)))
            except ValueError:
                continue
    return weights


def weight_of(document_type: str, weights: dict[str, float]) -> float:
    return weights.get(document_type, weights.get("other", 0.9))


def apply_layers(hits, weights: dict[str, float]):
    """Drop zero-weight types, order by weighted fused score (ties: original order). Returns new ChunkHits."""
    from dataclasses import replace  # noqa: PLC0415

    scored = []
    for i, h in enumerate(hits):
        w = weight_of(h.chunk.document.document_type.value, weights)
        if w <= 0:
            continue
        base = h.fused if h.fused is not None else (1.0 / (i + 1))
        scored.append((-(base * w), i, h))
    scored.sort(key=lambda t: (t[0], t[1]))
    return [replace(h, rank=n) for n, (_, _, h) in enumerate(scored, start=1)]
