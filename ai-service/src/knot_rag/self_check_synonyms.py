"""Small, hand written synonym list for the self-check.

Only the CLAIM is rewritten, and only for a word the sources do not have while they do have its synonym
("süratli" -> "hızlı"). A word the sources already use is never touched, so this can only turn "missing"
into "found", not change what the source says. Opposite words are never listed here.
"""

from __future__ import annotations

import re

from knot_rag.text import fold

# Each group: word beginnings (ASCII-folded) that mean the same in course texts.
GROUPS: tuple[tuple[str, ...], ...] = (
    ("yurut", "calistir"),
    ("surat", "hizli"),
    ("cache", "onbellek"),
    ("compiler", "derleyici"),
    ("interpreter", "yorumlayici"),
    ("sadece", "yalnizca"),
    ("siralanmis", "sirali"),
    ("tekrar", "yeniden"),
    ("iletil", "gonderil"),
    ("saklar", "tutar"),
    ("donustur", "cevir"),
    ("tamam", "tumun", "butun"),
    ("tabanli", "yonelimli", "odakli"),
)
# Multi word terms, replaced before the single words.
PHRASES: tuple[tuple[str, str], ...] = (
    ("binary search", "ikili arama"),
    ("linear search", "dogrusal arama"),
    ("main memory", "ana bellek"),
    ("ikiye bolunur", "yariya iner"),
)
_WORD = re.compile(r"[^\W\d_]+")
_ASCII = str.maketrans("çğıöşüâîû", "cgiosuaiu")


def _plain(text: str) -> str:
    return fold(text).translate(_ASCII)


def adapt(claim: str, sources: list[str]) -> tuple[str, dict[str, str]]:
    """(claim with synonyms of the sources' words put in, {new word: the student's word})."""
    folded_sources = _plain(" ".join(sources))
    words = _WORD.findall(folded_sources)
    restore: dict[str, str] = {}
    out = claim
    for said, used in PHRASES:
        folded = _plain(out)
        if said in folded and used in folded_sources and said not in folded_sources and len(folded) == len(out):
            at = folded.index(said)
            restore[used] = out[at:at + len(said)]
            out = out[:at] + used + out[at + len(said):]

    def swap(match: re.Match) -> str:
        word = match.group(0)
        key = _plain(word)
        for group in GROUPS:
            mine = next((g for g in group if key.startswith(g)), None)
            if not mine or any(w.startswith(mine) for w in words):
                continue
            for other in group:
                found = next((w for w in words if other != mine and w.startswith(other)), None)
                if found:
                    restore[found] = word
                    return found
        return word

    return _WORD.sub(swap, out), restore
