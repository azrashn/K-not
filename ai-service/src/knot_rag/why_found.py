"""Ö2 · "Bu kaynağı neden buldum": per selected source, its place in the two search channels.

Only recorded facts of the search are returned, never a score:
  keyword_rank   place among the candidates by the number of question terms the chunk contains
  semantic_rank  place among the candidates whose dense similarity was measured (null when it was not)
  candidates     how many candidates both ranks are counted among
  shared_terms   the question's own words (as typed) whose stem the chunk contains

Equal values share a place (competition ranking: 1, 2, 2, 4). The final order of the answer's sources can differ
from both ranks: the active page, video time, re-ranking, duplicates and the material spread also decide it.
A source the search did not find (the open page, a source the student chose) gets `why_found: null`.
"""

from __future__ import annotations

import re

from knot_rag.text import content_tokens, normalize_text, stem

MAX_SHARED_TERMS = 6
_WORD = re.compile(r"\w+", re.UNICODE)
_TECHNICAL = re.compile(r"[A-Z][A-Z0-9]{1,9}")  # as in unified.technical_terms


def competition_ranks(values: dict[str, float]) -> dict[str, int]:
    """Higher value → better place; ties share the place (1, 2, 2, 4)."""
    ordered = sorted(values.values(), reverse=True)
    first: dict[float, int] = {}
    for i, v in enumerate(ordered, start=1):
        first.setdefault(v, i)
    return {k: first[v] for k, v in values.items()}


def question_words(question: str, stems: set[str], limit: int = MAX_SHARED_TERMS) -> list[str]:
    """The question's words whose stem is in `stems`, in question order, as typed, without repeats."""
    out: list[str] = []
    seen: set[str] = set()
    for m in _WORD.finditer(normalize_text(question)):
        raw = m.group(0)
        toks = content_tokens(raw)
        # The same words `unified.topics` keeps: 3+ letter words, and short uppercase terms (IP, OS).
        if not toks or toks[0].isdigit() or (len(toks[0]) < 3 and not _TECHNICAL.fullmatch(raw)):
            continue
        st = stem(toks[0])
        if st in stems and st not in seen:
            seen.add(st)
            out.append(raw)
            if len(out) >= limit:
                break
    return out


class WhyFound:
    """Collects, for every candidate that entered the search pool, the terms it matched and its dense
    similarity (only when it was measured). `attach` writes `why_found` on the selected sources."""

    def __init__(self) -> None:
        self.matches: dict[str, set[str]] = {}
        self.similarity: dict[str, float] = {}

    def note(self, source_id: str, matches: set[str], similarity: float | None) -> None:
        self.matches[source_id] = set(matches)
        if similarity is not None:
            self.similarity[source_id] = float(similarity)

    def attach(self, selected: list[dict], question: str) -> None:
        keyword = competition_ranks({sid: float(len(m)) for sid, m in self.matches.items() if m})
        semantic = competition_ranks(self.similarity)
        for e in selected:
            sid = e.get("id")
            if sid not in self.matches:
                e["why_found"] = None
                continue
            e["why_found"] = {
                "keyword_rank": keyword.get(sid),
                "semantic_rank": semantic.get(sid),
                "candidates": len(self.matches),
                "shared_terms": question_words(question, self.matches[sid]),
            }
