"""Two cases in which a source states the opposite of a claim although the claim's words are in it.

Word matching reads "Vanilla TCP sockets: no encryption" as support for "TCP provides encryption", and a
"2" anywhere on a page as support for "TCP uses a 2-way handshake". Both are only reported when the source
says it explicitly about the SAME named thing (the claim's acronym); anything less clear is left to the
word comparison.
"""

from __future__ import annotations

import re

from knot_rag.self_check_norm import canon, polar_words, repair_ocr, slide_units
from knot_rag.text import content_tokens, fold, has_negation, stem, stem_in, stem_set
from knot_rag.claim_check import LIGHT_WORDS

_ACRONYM = re.compile(r"(?<![A-Za-z])[A-Z][A-Z0-9]{1,9}(?![A-Za-z])")
_COUNTED = re.compile(r"(?<![\w.])(\d+)\s*-?\s*(?:way|yollu)(?![a-z])(?:\s+([a-zçğıöşü]+))?", re.IGNORECASE)
# "no encryption", "does not provide: timing, ..., security"
_NO = re.compile(r"^\W*(?:no|does not provide|doesn['’]t provide)\b[\s:]*(.*)", re.IGNORECASE | re.DOTALL)
MAX_OBJECT_WORDS = 2
MAX_DENIED_WORDS = 4
QUOTE_CHARS = 160


def compounds(text: str) -> set[str]:
    """Counted compounds ("2-way", "3 yollu" -> "3-way"): the number only means something together."""
    return {f"{n}-way" for n, _ in _COUNTED.findall(canon(text))}


def _count_conflict(claim: str, acronyms: list[str], units: list[str]) -> tuple[dict, int] | None:
    """The claim says "2-way handshake" about TCP and a source says "TCP 3-way handshake"."""
    for number, noun in _COUNTED.findall(claim):
        if not noun:
            continue
        other, found = None, False
        for at, unit in enumerate(units):
            for acronym in acronyms:
                pattern = rf"(?<![A-Za-z]){acronym}\s+(\d+)\s*-?\s*way\s+{re.escape(noun)}"
                for m in re.finditer(pattern, unit, re.IGNORECASE):
                    if m.group(1) == number:
                        found = True
                    elif other is None or len(unit) < len(units[other[1]]):  # the cleanest statement
                        other = (m.group(1), at)
        if other and not found:
            return {"kind": "NUMBER", "claim": [number], "source": [other[0]]}, other[1]
    return None


def _denied_items(unit: str) -> list[str]:
    m = _NO.match(unit)
    if not m:
        return []
    items = re.split(r"[,;]|\bor\b", re.split(r"[(.!?]", m.group(1))[0])
    return [x for x in items if 0 < len(x.split()) <= MAX_DENIED_WORDS]


def _denial(claim: str, acronyms: list[str], units: list[str]) -> tuple[dict, int, int] | None:
    """A short positive claim whose object a source lists under "no ..." / "does not provide ..." in the
    section of the same acronym ("TCP service:" ... "UDP service:")."""
    # "UDP is connectionless" AGREES with "no connection": a claim with a reversing word is never denied here.
    if has_negation(claim) or len(acronyms) != 1 or polar_words(content_tokens(claim)):
        return None
    acronym = fold(acronyms[0])
    wanted = [stem(t) for t in dict.fromkeys(content_tokens(claim)) if t != acronym and t not in LIGHT_WORDS]
    if not 1 <= len(wanted) <= MAX_OBJECT_WORDS:
        return None
    header, subjects = 0, set()
    for at, unit in enumerate(units):
        named = {fold(a) for a in _ACRONYM.findall(unit)}
        if named and unit.rstrip().endswith(":"):
            header, subjects = at, named
            continue
        if acronym not in subjects:
            continue
        for item in _denied_items(unit):
            if all(stem_in(s, stem_set(item)) for s in wanted):
                return {"kind": "NEGATION", "claim_negated": False, "source_negated": True}, header, at
    return None


def explicit_conflict(claim: str, evidence: list[dict]) -> tuple[dict, str, dict] | None:
    """(conflict, quoted source text, evidence) or None. The quote is a literal part of the source."""
    acronyms = list(dict.fromkeys(_ACRONYM.findall(claim)))
    if not acronyms:
        return None
    vocabulary = {fold(w) for w in re.findall(r"[^\W\d_]{3,}", claim)}
    prepared = []
    for e in evidence:
        raw = slide_units(e["text"])
        read = slide_units(repair_ocr(canon(e["text"]), vocabulary))
        prepared.append((e, raw if len(raw) == len(read) else read, read))
    claim = canon(claim)
    every_unit = [u for _, _, read in prepared for u in read]
    if compounds(claim):
        hit = _count_conflict(claim, acronyms, every_unit)
        if hit:
            conflict, at = hit
            for e, raw, read in prepared:
                if at < len(read):
                    return conflict, raw[at], e
                at -= len(read)
    for e, raw, read in prepared:
        hit = _denial(claim, acronyms, read)
        if hit:
            conflict, header, at = hit
            quote = " ".join(raw[header:at + 1])
            return conflict, quote if len(quote) <= QUOTE_CHARS else raw[at], e
    return None
