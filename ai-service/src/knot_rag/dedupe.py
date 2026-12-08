"""Near-duplicate evidence (Faz F): slides repeated with only a page number or an animation step changed.

Two chunks are near-duplicates when the Jaccard overlap of their word sets is at least a threshold (default
0.9). Words are Turkish-aware folded (`fold`); tokens made only of digits are dropped (page numbers, slide
counters, "3-36"), but a word that merely contains digits is kept, so "IPv4" and "IPv6" slides stay different.
The first (best ranked) chunk is kept and remembers the dropped ones in `duplicates`, so the answer can say
"the same content is also on p.12".

Off unless DEDUPE_THRESHOLD is set to a value above 0 (e.g. DEDUPE_THRESHOLD=0.9).
"""

from __future__ import annotations

import os
import re

from knot_rag.text import fold

_WORD = re.compile(r"\w+", re.UNICODE)
MIN_WORDS = 4  # shorter chunks (titles, "Questions?") are too thin to call duplicates


def threshold_from_env(env=None) -> float:
    raw = (os.environ if env is None else env).get("DEDUPE_THRESHOLD", "")
    try:
        return max(0.0, min(1.0, float(raw))) if raw.strip() else 0.0
    except ValueError:
        return 0.0


def word_set(text: str) -> frozenset[str]:
    return frozenset(w for w in _WORD.findall(fold(text)) if not w.isdigit() and w != "_")


def jaccard(a: frozenset[str], b: frozenset[str]) -> float:
    if not a and not b:
        return 1.0
    return len(a & b) / len(a | b)


def is_near_duplicate(a: dict, b: dict, threshold: float) -> bool:
    """Same material only: the same sentence in another lecture is corroboration, not a duplicate."""
    if threshold <= 0 or a["material_id"] != b["material_id"]:
        return False
    wa, wb = word_set(a["text"]), word_set(b["text"])
    if min(len(wa), len(wb)) < MIN_WORDS:
        return False
    return jaccard(wa, wb) >= threshold


def remember_duplicate(kept: dict, dropped: dict) -> None:
    kept.setdefault("duplicates", []).append({"id": dropped["id"], "location": dropped["location"]})
