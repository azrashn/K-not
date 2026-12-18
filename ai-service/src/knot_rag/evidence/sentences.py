"""Sentence-level view of the claim check (docs/arayuz/alan-sozlesmesi.md, "Ö1").

A claim of the answer may hold several sentences and gets one label. Here every sentence is checked on
its own with the unchanged `claim_check.check_claims` rule, with the sources of the claim it belongs to,
and tied to its place in the answer. Labels are the ones of `claim_check`; nothing new is graded and,
like there, nothing is marked as verified. The summary only counts.

Offsets are Unicode code points (ADR-016), so `answer[start:end] == text`. Citation marks around a
sentence and the number of a step are outside the span.
"""

from __future__ import annotations

import re

from knot_rag.claim_check import check_claims
from knot_rag.text import fold

# "[2]" as a citation mark; "dizi[2]" is an index of the sentence itself.
_CITE = re.compile(r"(?<!\w)\[\d{1,2}\]")
_TRAILING_CITES = re.compile(r"(?:\s*(?<!\w)\[\d{1,2}\])+(?=[.!?…]*$)")
# Closed fences only, as in src/lib/rich-text.js: code is not a sentence.
_CODE = re.compile(r"^[ \t]*```[^\n`]*\n.*?^[ \t]*```[ \t]*$", re.M | re.S)
_END = re.compile(r"[.!?…]+[\"'”’»)\]*_]*(?:\s*(?<!\w)\[\d{1,2}\])*(?=\s)")
_LIST_MARK = re.compile(r"(?:[-*•]\s+|\d{1,2}[.)]\s+(?=[^\W\d_]))")
_OPENERS = "\"'“‘«([*_`"
_INITIALS = re.compile(r"(?:[^\W\d_]\.)*[^\W\d_]")
# A period after these never ends a sentence.
_ABBREVIATIONS = frozenset(
    fold(w)
    for w in """
    dr prof doç yrd öğr gör arş sn bkz örn ör yy çev şek syf sf mr mrs ms fig eq eqs pp cf vs e.g i.e
    """.split()
)
# These may end one: they do when a capital letter follows ("... vb. Ayrıca").
_MAY_END = frozenset(fold(w) for w in "vb vd etc al ltd şti inc no nr min max maks yak böl tab sec ch ref vol approx".split())


def _ends_sentence(text: str, line_start: int, mark: re.Match, line_end: int) -> bool:
    after = text[mark.end():line_end].lstrip().lstrip(_OPENERS)
    if not after:
        return True
    first = after[0]
    if not first.isalnum():
        return False  # "n! = 120"
    closed = any(c in mark.group(0) for c in "\"'”’»)")  # 'Buna "kuyruk." denir.' goes on
    if closed or text[mark.start()] != "." or mark.group(0).startswith(".."):
        return not first.islower()
    word = re.search(r"[\w.]*$", text[line_start:mark.start()]).group(0)
    key = fold(word)
    if key in _ABBREVIATIONS or (word and _INITIALS.fullmatch(word)):
        return False  # "örn. TCP", "M.Ö. 300", "A. Turing"
    if word.replace(".", "").isdigit():
        return first.isupper()  # "3. katman" is an ordinal, "port 80. UDP ..." is an end
    if key in _MAY_END:
        return first.isupper()
    return not first.islower() or not word or len(word) >= 4


def _trimmed(text: str, start: int, end: int) -> tuple[int, int] | None:
    """The span without spaces, list mark and the citation marks around it; None if no words are left."""
    while True:
        before = (start, end)
        while start < end and text[start].isspace():
            start += 1
        while end > start and text[end - 1].isspace():
            end -= 1
        lead = _CITE.match(text, start, end)
        if lead:
            start = lead.end()
        tail = _TRAILING_CITES.search(text[start:end])
        if tail:
            end = start + tail.start()
        if (start, end) == before:
            break
    return (start, end) if any(c.isalpha() for c in text[start:end]) else None


def sentence_spans(text: str) -> list[tuple[int, int]]:
    """(start, end) of every sentence of a model-written text, in code points. Fenced code is left out."""
    blocks, pos = [], 0
    for code in _CODE.finditer(text):
        blocks.append((pos, code.start()))
        pos = code.end()
    blocks.append((pos, len(text)))
    spans = []
    for block_start, block_end in blocks:
        for line in re.finditer(r"[^\n]+", text[block_start:block_end]):
            start, end = block_start + line.start(), block_start + line.end()
            while start < end and text[start].isspace():
                start += 1
            listed = _LIST_MARK.match(text, start, end)
            # "3. katman ..." starts with an ordinal, "3. Katman ..." with a list number.
            if listed and not (text[start].isdigit() and text[listed.end()].islower()):
                start = listed.end()
            cut = start
            for mark in _END.finditer(text, start, end):
                if _ends_sentence(text, start, mark, end):
                    spans.append((cut, mark.end()))
                    cut = mark.end()
            spans.append((cut, end))
    return [span for span in (_trimmed(text, s, e) for s, e in spans) if span]


def _not_compared(support: dict) -> bool:
    return support["label"] in ("ANCHORED", "UNCHECKED") or support["reason"] == "TOO_SHORT_TO_CHECK"


def sentence_support(answer: str, claims: list[dict], evidence: list[dict]) -> dict:
    """`sentence_support` and `sentence_support_summary` of an answer whose text holds `claims` in order."""
    found, cursor = [], 0
    for claim in claims:
        base = answer.index(claim["text"], cursor)
        cursor = base + len(claim["text"])
        found += [(base + s, base + e, claim["sources"]) for s, e in sentence_spans(claim["text"])]
    # A citation mark left inside a sentence is not one of its numbers.
    plain = [{"text": re.sub(r"\s+", " ", _CITE.sub("", answer[s:e])).strip(), "sources": n} for s, e, n in found]
    checked, _ = check_claims(plain, evidence)

    sentences = []
    for (start, end, sources), result in zip(found, checked):
        support = result["support"]
        cited = [n for n in sorted(set(sources)) if 1 <= n <= len(evidence)]
        sentences.append({
            "start": start,
            "end": end,
            "text": answer[start:end],
            "label": support["label"],
            "reason": support["reason"],
            "sources": cited,
            "source_refs": [
                {"n": n, **{k: evidence[n - 1].get(k) for k in ("id", "material_id", "kind", "location")}}
                for n in cited
            ] if support["label"] == "SUPPORTED" else [],
        })
    return {
        "sentence_support": sentences,
        "sentence_support_summary": {
            "total": len(sentences),
            "found": sum(s["label"] == "SUPPORTED" for s in sentences),
            "not_compared": sum(_not_compared(s) for s in sentences),
        },
    }
