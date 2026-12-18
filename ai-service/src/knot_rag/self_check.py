"""Student self-check: the student's own free text is split into claims and each claim is compared
with the course materials.

This is feedback from recorded evidence, never a grade: no score, no percentage. The comparison is
lexical (words, numbers, polarity), the same family of checks as claim_check.check_claim, applied to
the best matching passage window of the retrieved sources. A claim is only reported as CONFLICTS in
the two clear cases (the same statement with a different number, or with the opposite polarity);
whenever that is not clear the claim is reported as NOT_IN_SOURCE, never as a made-up contradiction.

`claim_check.check_claim` is reused unchanged. Nothing here calls an LLM.
"""

from __future__ import annotations

import os
import re
import threading
from collections import OrderedDict

from pydantic import Field

from knot_rag.claim_check import LIGHT_WORDS, MIN_TERMS, check_claim
from knot_rag.text import NEGATION_WORDS, STOPWORDS, content_tokens, fold, has_negation, normalize_text, numbers, stem, stem_in, stem_set, stems_match
from knot_rag import self_check_glossary as glossary
from knot_rag.self_check_synonyms import adapt as adapt_synonyms
from knot_rag.self_check_denial import compounds, explicit_conflict
from knot_rag.self_check_judge import judge, judge_enabled
from knot_rag.self_check_rules import RULE_KINDS, antonym_conflict, direction_confirmed, order_of_another_thing, roles as claim_roles, rule_conflict
from knot_rag.self_check_norm import canon, is_readable, polar_word_present, polar_words, repair_ocr, slide_units as _sentences
from knot_rag.self_check_translate import dictionary_translate, language_of, model_translate
from knot_rag.unified import Manifest, Search, UnifiedIndex

METHOD = "self-check-lexical-v1"
MAX_TEXT_CHARS = 4000
MAX_CLAIMS = 25
MAX_SKIPPED = 10
QUOTE_CHARS = 160
PASSAGE_WHOLE_CHARS = 900
MAX_SOURCES = 2
WINDOW_SENTENCES = 3
# A contradiction needs the claim to be about the same thing as the source sentence: almost all of the
# claim's own words are in it, and enough of them to be a real topic match.
CONFLICT_COVERAGE = 0.8
NUMBER_MIN_SHARED = 3
# A negation conflict may rest on a shorter claim ("UDP is not connectionless"), but then every
# word of the claim must be in the one source sentence.
NEGATION_MIN_SHARED = 3
# "Partly" is for claims whose words are mostly in the source. When most of the key terms are missing
# the honest answer is "not in the sources", not a partial match.
PARTIAL_MIN_COVERAGE = 0.6
PARTIAL_MAX_MISSING = 2

_GOOD = ("SUPPORTED", "ANCHORED")
# "always" and "only" turn a statement into a stronger one: they are never forgiven as rephrasing.
_ABSOLUTE = re.compile(r"(?<![a-z])(?:always|only|her zaman|daima|yalnizca|sadece)(?![a-z])")
_ACRONYM_RE = re.compile(r"(?<![A-Za-z])[A-Z][A-Z0-9]{1,9}(?![A-Za-z])")
_FOLD = str.maketrans("çğıöşüâîûÇĞİÖŞÜ", "cgiosuaiuCGIOSU")
_BULLET = re.compile(r"^\s*(?:[-–—•*▪●◦·]|\d{1,2}[.)])\s+")
_BOUNDARY = re.compile(r"(?<=[.!?…])\s+|[\n;]+")
_ABBREVIATIONS = ("örn.", "vb.", "vs.", "yak.", "bkz.", "e.g.", "i.e.", "etc.", "fig.", "yy.")
_LEADING = (
    "ayrıca", "yani", "ama", "fakat", "ancak", "ve", "çünkü", "ki", "dolayısıyla", "sonra", "ardından",
    "ayrıca", "peki", "şöyle ki", "also", "and", "but", "so", "because", "however", "then", "thus",
    "sanırım", "galiba", "herhalde", "belki", "i guess", "maybe", "perhaps", "probably",
)
# Opinion markers: the sentence is the student's view, not a statement the materials can confirm.
_OPINION = re.compile(r"^(?:bence|bana göre|bence de|i think|i feel|in my opinion|imo)\b", re.IGNORECASE)


class SelfCheck(Manifest):
    text: str = Field(min_length=1, max_length=MAX_TEXT_CHARS)
    # Claims already checked in an earlier request for the same text ("check the rest").
    offset: int = Field(default=0, ge=0, le=500)



def _missing(support):
    """Missing terms folded for comparison: check_claim returns them in the claim's own spelling ("AES")."""
    return {fold(t) for t in support.get("missing_terms", [])}

def split_claims(text: str) -> tuple[list[str], list[dict]]:
    """(claim candidates, skipped sentences with a reason). Rule based; nothing is dropped silently
    except empty fragments."""
    claims: list[str] = []
    skipped: list[dict] = []
    pieces: list[str] = []
    for raw in _BOUNDARY.split(normalize_text_keep_lines(text)):
        raw = _BULLET.sub("", raw).strip()
        if not raw:
            continue
        if pieces and fold(pieces[-1]).endswith(_ABBREVIATIONS):
            pieces[-1] += " " + raw
        else:
            pieces.append(raw)
    for sentence in pieces:
        if sentence.endswith("?"):
            skipped.append({"text": _short(sentence), "reason": "QUESTION"})
            continue
        body = sentence.strip()
        stripped = True
        while stripped:
            stripped = False
            for lead in sorted(set(_LEADING), key=len, reverse=True):
                m = re.match(rf"^{re.escape(lead)}\b[\s,]*", body, re.IGNORECASE)
                if m and m.end() < len(body):
                    body, stripped = body[m.end():], True
                    break
        if _OPINION.match(body):
            skipped.append({"text": _short(sentence), "reason": "OPINION"})
            continue
        words = [t for t in dict.fromkeys(content_tokens(body))
                 if not t.replace(".", "").replace(",", "").isdigit() and t not in LIGHT_WORDS]
        # Two words are a claim when they name something ("TCP is connectionless", "UDP is unreliable").
        specific = bool(_ACRONYM_RE.search(body)) or bool(polar_words(words))
        if len(words) < (2 if specific else MIN_TERMS):
            skipped.append({"text": _short(sentence), "reason": "TOO_SHORT"})
            continue
        claims.append(body.rstrip(".!…").strip())
    return claims, skipped[:MAX_SKIPPED]


def normalize_text_keep_lines(text: str) -> str:
    """Newlines separate bullet items, so they are kept; everything else is normalized per line."""
    return "\n".join(normalize_text(line) for line in text.splitlines())


def _short(text: str, limit: int = 90) -> str:
    return text if len(text) <= limit else text[: limit - 1].rstrip() + "…"


def _claim_words(claim: str) -> list[str]:
    return [t for t in dict.fromkeys(content_tokens(claim))
            if not t.replace(".", "").replace(",", "").isdigit() and t not in LIGHT_WORDS]


def _windows(passage: str) -> list[tuple[str, int]]:
    """(text, sentence count) windows of up to WINDOW_SENTENCES consecutive sentences."""
    sentences = _sentences(passage)
    out = []
    for i in range(len(sentences)):
        for n in range(1, WINDOW_SENTENCES + 1):
            if i + n <= len(sentences):
                out.append((" ".join(sentences[i:i + n]), n))
    # Slide text has no sentence punctuation: its bullets only make sense together, so the whole passage
    # is one more window (size 0). It can support a claim but never proves a negation.
    return out + [(passage, 0)]


HEADING_MAX_WORDS = 5


def _acronyms(text: str) -> set[str]:
    return {a.lower() for a in _ACRONYM_RE.findall(text)}


def _headed_units(passage: str, claim: str) -> list[str]:
    """Slide bullets read with the heading they stand under ("TCP service: … connection-oriented: setup
    required"): the bullet's subject is in the heading, several lines above. Only headings and bullets that
    name no acronym other than the claim's own are used, so "TCP vs UDP:" never lends a subject. The
    elided lines are marked with "…"; both pieces are literal source text."""
    allowed = _acronyms(claim)
    out, heading = [], None
    for unit in _sentences(passage):
        if unit.endswith(":") and len(unit.split()) <= HEADING_MAX_WORDS:
            heading = unit if _acronyms(unit) and _acronyms(unit) <= allowed else None
            continue
        if heading and _acronyms(unit) <= allowed:
            out.append(f"{heading} … {unit}")
    return out


def _best_in(claim: str, lines: list[str]) -> str:
    """The unit of `lines` that shares the most words with the claim."""
    words = _claim_words(claim)
    claim_stems = {stem(t) for t in words}
    # a line about the opposite ("unreliable ..." for "reliable") is the worst quote for the claim
    opposites = [prefix + w for w in words if len(w) >= 5 for prefix in ("un", "non")]
    best, score = "", (-10, 0)
    for line in lines:
        folded = fold(line)
        overlap = len(claim_stems & stem_set(line)) - (3 if any(o in folded for o in opposites) else 0)
        # equal overlap: prefer a real sentence/bullet over a bare heading ("TCP 3-way handshake")
        key = (overlap, min(len(line.split()), 8))
        if key > score:
            best, score = line, key
    return best


def _best_line(claim: str, window: str) -> str:
    """The unit (bullet item or sentence) of the window that shares the most words with the claim."""
    return _best_in(claim, _sentences(window)) or window


_COMPLEXITY = re.compile(r"(?<![A-Za-z])O\s*\(([^()]{1,24})\)")


def _complexities(text: str) -> set[str]:
    """Big-O expressions, normalized (`O( log n )` -> `O(LOGN)`). Letters are not numbers, but O(n) vs
    O(1) is exactly the kind of difference a lexical check must not skip."""
    return {"O(" + re.sub(r"\s+", "", m).upper() + ")" for m in _COMPLEXITY.findall(normalize_text(text))}


def _quantities(text: str) -> set[str]:
    return numbers(text) | _complexities(text)


_EXAMPLE = re.compile(r"(?<![A-Za-z])(?:for example|for instance|e\.g|suppose|consider|assume|örnek|örneğin|diyelim|varsayalım)", re.IGNORECASE)
_FOOTER = re.compile(r"(?<!\d)\d{1,3}\s*[-–]\s*\d{1,4}\s*$")


def _numeric_line(claim: str, window: str) -> str:
    """The line with numbers that shares the most words with the claim. Slide footers ("Transport
    Layer: 3-127") are page counters, not statements, and are never used."""
    claim_stems = {stem(t) for t in _claim_words(claim)}
    best, score = "", 1
    for line in _sentences(window):
        if _FOOTER.search(line) or _EXAMPLE.search(line) or not _quantities(line):
            continue
        overlap = len(claim_stems & stem_set(line))
        if overlap > score:
            best, score = line, overlap
    return best


def _best_at(claim: str, window: str) -> tuple[list[str], int]:
    """(lines of the window, index of the line that matches the claim best); chosen on the repaired text."""
    lines = _sentences(window)
    if len(lines) <= 1:
        return lines, 0
    vocabulary = {w.translate(_FOLD).lower() for w in re.findall(r"[^\W\d_]{3,}", claim)}
    repaired = _sentences(repair_ocr(window, vocabulary))
    # repair keeps the line structure, so the index found on the repaired lines is valid for the originals
    if len(repaired) == len(lines):
        return lines, repaired.index(_best_in(claim, repaired))
    return lines, lines.index(_best_line(claim, window))


def _quote(claim: str, window: str) -> str:
    """The most relevant stretch of the window, at most QUOTE_CHARS, always a literal part of the source
    (damaged OCR characters included)."""
    lines, at = _best_at(claim, window)
    text = normalize_text(window) if len(lines) <= 1 else normalize_text(" ".join(lines[at:at + 3]))
    return text if len(text) <= QUOTE_CHARS else text[: QUOTE_CHARS - 1].rstrip() + "…"


def _passage(claim: str, window: str) -> str:
    """Context for the meaning check: a small slide is given whole (its bullets explain each other); a long
    passage as the matching unit with its neighbours."""
    whole = normalize_text(window)
    if len(whole) <= PASSAGE_WHOLE_CHARS:
        return whole
    lines, at = _best_at(claim, window)
    return normalize_text(" ".join(lines[max(0, at - 3):at + 5]))[:PASSAGE_WHOLE_CHARS]


def _location(evidence: dict) -> dict:
    loc = evidence.get("location") or {}
    if "page" in loc:
        return {"page": loc["page"]}
    if "slide" in loc:
        return {"slide": loc["slide"]}
    if "start_ms" in loc:
        return {"start_ms": loc["start_ms"], "end_ms": loc.get("end_ms")}
    return {}


def _source(evidence: dict, window: str, claim: str) -> dict:
    return {
        "source_id": evidence["id"],
        "material_id": evidence["material_id"],
        "title": evidence.get("title", ""),
        "kind": evidence.get("kind"),
        "location": _location(evidence),
        "quote": _quote(claim, window),
        "passage": _passage(claim, window),  # for the meaning check; removed before the answer leaves
    }


_PAIR = re.compile(r"(\d+(?:[.,]\d+)?)\s*-?\s*([A-Za-zÇĞİÖŞÜçğıöşüâîû]{2,})")


def _pairs(text: str) -> set[tuple[str, str]]:
    """(number, unit) pairs such as ("10", "mss") or ("64", "bayt"): a number and the word it counts."""
    out = set()
    for num, unit in _PAIR.findall(normalize_text(text)):
        key = stem(fold(unit))
        if fold(unit) not in STOPWORDS:
            out.add((num.replace(",", "."), key))
    return out


def _unit_conflict(claim: str, window: str, all_pairs: set[tuple[str, str]]) -> dict | None:
    """Same unit, different number ("10 MSS" against "1 MSS"). Works for claims with several numbers: each
    (number, unit) pair is judged alone. A source line that introduces an example is no statement of fact."""
    claim_pairs = _pairs(claim)
    if not claim_pairs:
        return None
    for line in _sentences(window):
        if _EXAMPLE.search(line) or _FOOTER.search(line):
            continue
        for m, unit in sorted(_pairs(line)):
            for n, claim_unit in sorted(claim_pairs):
                if claim_unit == unit and n != m and (n, unit) not in all_pairs:
                    return {"kind": "NUMBER", "claim": [n], "source": [m]}
    return None


def _basic_conflict(claim: str, window: str, size: int, all_numbers: set[str],
                    all_pairs: set[tuple[str, str]] | None = None) -> dict | None:
    """A clear contradiction between the claim and ONE source sentence, or None. Both rules need the
    claim to be about the same thing (almost all of its words are in the sentence)."""
    words = [t for t in _claim_words(claim) if t not in NEGATION_WORDS]
    window_stems = stem_set(window)
    shared = [t for t in words if stem_in(stem(t), window_stems)]
    if not shared or len(shared) / len(words) < CONFLICT_COVERAGE:
        return None
    claim_numbers, window_numbers = _quantities(claim), _quantities(window)
    line = _numeric_line(claim, window)
    line_shared = sum(1 for t in words if stem_in(stem(t), stem_set(line))) if line else 0
    # Different number about the same thing: the claim's number is nowhere in the retrieved sources,
    # and the sentence itself states another number.
    line_numbers = _quantities(line)
    # Only a claim with ONE quantity: with several, a different number may just be another example.
    if (len(shared) >= NUMBER_MIN_SHARED and line_shared >= 2 and len(claim_numbers) == 1 and line_numbers
            and not claim_numbers & all_numbers and not line_numbers <= claim_numbers):
        return {"kind": "NUMBER", "claim": sorted(claim_numbers)[:3], "source": sorted(line_numbers - claim_numbers)[:3]}
    if len(claim_numbers) > 1 or (all_pairs is not None and len(claim_numbers) == 1 and not line_numbers):
        unit = _unit_conflict(claim, window, all_pairs or set())
        if unit and len(shared) >= NUMBER_MIN_SHARED:
            return unit
    # Polarity: one sentence at a time. A student who DENIES something may also be compared with a short
    # window (the statement can span two lines) as long as the window holds no negation at all.
    denial = has_negation(claim) and not has_negation(window) and 1 <= size <= WINDOW_SENTENCES
    if (size == 1 or denial) and len(shared) >= NEGATION_MIN_SHARED and (not claim_numbers or claim_numbers <= window_numbers):
        if has_negation(claim) != has_negation(window):
            return {"kind": "NEGATION", "claim_negated": has_negation(claim), "source_negated": has_negation(window)}
    return None


def _conflict(claim: str, window: str, size: int, all_numbers: set[str],
              all_pairs: set[tuple[str, str]] | None = None) -> dict | None:
    """Number / negation conflict, else a rule-based one (opposite word, swapped direction, comparison)."""
    return _basic_conflict(claim, window, size, all_numbers, all_pairs) or rule_conflict(claim, window, size)


# ── the subject of an English claim ──────────────────────────────────────────────────────────
# "Quantum cryptography makes TCP connections completely secure": the claim is ABOUT quantum cryptography.
# When that is nowhere in the sources, the other words being there (TCP, connections, secure) does not make
# the claim partly found. English only: there the subject is the run of words before the verb.
_DETERMINERS = frozenset("the a an all every each any some most many both this that these those".split())
_VERB_BOUNDARY = frozenset("""is are was were be been being has have had can could will would shall should may
    might must does do did not never always only""".split())
# A generic adjective in front of the subject ("modern TCP") is not what the claim is about.
_GENERIC = frozenset("modern typical standard simple basic common traditional classic classical new old early "
                     "original default usual normal general whole entire".split())
SUBJECT_MAX_WORDS = 3


def subject_words(claim: str) -> list[str]:
    """Folded content words of the claim's subject, or [] when it cannot be told (not English, no verb
    within the first words)."""
    if language_of(claim) != "en":
        return []
    tokens = [fold(t) for t in re.findall(r"[A-Za-z][A-Za-z0-9]*(?:-[A-Za-z0-9]+)*", claim)]
    while tokens and tokens[0] in _DETERMINERS:
        tokens = tokens[1:]
    run: list[str] = []
    for tok in tokens:
        if tok in _VERB_BOUNDARY or tok in STOPWORDS or tok in LIGHT_WORDS or tok in _DETERMINERS:
            break
        run.append(tok)
        if len(run) > SUBJECT_MAX_WORDS:
            return []  # no verb in sight: the subject is not clear
    else:
        return []  # the whole claim is one phrase
    return [t for t in run if t not in _GENERIC]


def _subject_missing(claim: str, support: dict, evidence_stems: set[str]) -> list[str]:
    """[the subject's leading word] when it is missing from this window AND from every retrieved source, else [].
    The leading word is what names the concept ("QUANTUM cryptography", "CHECKSUM operation"); a later word is
    often only the kind of thing, or a translation's choice ("işlem" -> "operation"), and is not enough."""
    subject = subject_words(claim)
    if not subject:
        return []
    lead = stem(subject[0])
    missing = {stem(fold(t)) for t in support.get("missing_terms", [])}
    if any(stems_match(lead, m) for m in missing) and not stem_in(lead, evidence_stems):
        return [subject[0]]
    return []


PARTIAL_NUMBER_COVERAGE = 0.85
# The nearest passage of a claim that was not found must still share this much of the claim's key terms.
NEAREST_MIN_COVERAGE = 0.4
# A claim of this many content words or fewer is one subject + one property.
SHORT_CLAIM_WORDS = 4


def classify(claim: str, evidence: list[dict], short_ok: bool = False, same_language: bool = False) -> dict:
    """`_classify` after putting the sources' own synonyms into the claim; missing terms are reported in
    the student's words again."""
    claim, restore = adapt_synonyms(claim, [e["text"] for e in evidence])
    result = _classify(claim, evidence, short_ok, same_language)
    if restore and result.get("missing_terms"):
        result["missing_terms"] = [restore.get(fold(t).translate(_FOLD), t) for t in result["missing_terms"]]
    return result


def _classify(claim: str, evidence: list[dict], short_ok: bool, same_language: bool) -> dict:
    """{label, sources, missing_terms, unmatched_numbers, conflict} for one claim and its retrieved evidence.
    `same_language`: the claim and the materials are known to be in one language (the claim is written in it
    or was translated into it). check_claim's "other language" shortcut (acronyms only) is then not
    meaningful and its answers are ignored: it fires on number tables and garbled text."""
    evidence = [e for e in evidence if is_readable(e["text"])]
    if not evidence:
        return {"label": "NOT_IN_SOURCE", "sources": [], "missing_terms": [], "unmatched_numbers": [], "conflict": None}
    claim = canon(claim)  # compared in the same form as the source: number words become digits
    stated = explicit_conflict(claim, evidence)
    if stated:
        conflict, quote, e = stated
        return {"label": "CONFLICTS", "sources": [{**_source(e, quote, claim), "quote": _short(quote, QUOTE_CHARS)}],
                "missing_terms": [], "unmatched_numbers": [], "conflict": conflict}
    vocabulary = {w.translate(_FOLD).lower() for w in re.findall(r"[^\W\d_]{3,}", claim)}
    vocabulary |= {w[:-4] for w in vocabulary if w.endswith("less") and len(w) >= 8}  # "connection" for "connectionless"
    all_numbers: set[str] = set()
    for e in evidence:
        all_numbers |= _quantities(canon(e["text"]))
    all_pairs: set[tuple[str, str]] = set()
    for e in evidence:
        all_pairs |= _pairs(canon(e["text"]))
    rank = {"SUPPORTED": 4, "ANCHORED": 3, "PARTIAL": 2, "UNCHECKED": 1, "UNSUPPORTED": 0}
    scored = []  # (rank, coverage, evidence index, window, support)
    conflicts = []
    single_good = False
    multi_good = False
    line_conflict = False
    claim_negated = has_negation(claim)
    claim_content = _claim_words(claim)
    polar = polar_words(claim_content)
    short_claim = len([w for w in claim_content if w not in NEGATION_WORDS]) <= SHORT_CLAIM_WORDS
    acronyms = {a.translate(_FOLD).lower() for a in re.findall(r"(?<![A-Za-z])[A-Z][A-Z0-9]{1,9}(?![A-Za-z])", claim)}
    if len([w for w in claim_content if w not in NEGATION_WORDS]) == 2 and (acronyms or polar):
        short_ok = True  # a two word statement about a named thing is judged inside one sentence
    # A long claim with most of its words in one passage is partly found, not "not in the sources": the
    # number of words that may be missing grows with the claim (12 words, 8 found -> partly).
    checked_words = [t for t in dict.fromkeys(content_tokens(claim))
                     if not t.replace(".", "").replace(",", "").isdigit() and t not in LIGHT_WORDS]
    partial_max_missing = max(PARTIAL_MAX_MISSING, len(checked_words) // 3)
    evidence_stems: set[str] = set()
    for e in evidence:
        evidence_stems |= stem_set(repair_ocr(canon(e["text"]), vocabulary))
    subject_missing: list[str] = []
    for n, e in enumerate(evidence):
        for window, size in _windows(e["text"]):
            raw_window, window = window, repair_ocr(canon(window), vocabulary)
            support = check_claim(claim, [window])
            if same_language and "matched_terms" in support:
                continue  # check_claim took its "different language" path on text that is not comparable
            if support.get("reason") == "TOO_SHORT_TO_CHECK":
                if not (short_ok and size == 1):
                    continue
                # A short half of a compound claim ("UDP is connectionless"): supported only when EVERY
                # one of its words (and numbers) is in one or two consecutive source sentences.
                words = _claim_words(claim)
                stems_in = stem_set(window)
                if len(words) < 2 or not all(stem_in(stem(t), stems_in) for t in words) or (numbers(claim) - numbers(window)):
                    continue
                support = {"label": "SUPPORTED", "reason": "WORDS_FOUND_IN_SOURCE", "coverage": 1.0,
                           "missing_terms": [], "unmatched_numbers": [], "negation_mismatch": False}
            absolute = [w for w in _ABSOLUTE.findall(fold(claim)) if size == 0 or w not in fold(window)]
            if support["label"] in _GOOD and absolute:
                support = {**support, "label": "PARTIAL", "reason": "ABSOLUTE_NOT_IN_SOURCE",
                           "missing_terms": [*support.get("missing_terms", []), *absolute]}
            missing_quantity = sorted((_complexities(claim) | compounds(claim)) - (_complexities(window) | compounds(window)))
            if support["label"] in _GOOD and missing_quantity:
                support = {**support, "label": "PARTIAL", "reason": "NUMBER_NOT_IN_SOURCE",
                           "unmatched_numbers": [*support.get("unmatched_numbers", []), *missing_quantity]}
            if support.get("reason") == "TERMS_FOUND_TRANSLATED" and len(support.get("matched_terms", [])) < 2:
                support = {**support, "label": "UNCHECKED"}
            if support["label"] == "SUPPORTED" and _missing(support) & acronyms:
                # check_claim forgives ONE missing word as rephrasing; an acronym (AES, TLS) is no rephrasing,
                # it is the very thing the claim asserts.
                support = {**support, "label": "UNSUPPORTED", "reason": "MISSING_ACRONYM"}
            if support["label"] in _GOOD and polar:
                # "connectionless" is not "connection": a word with a reversing affix must be there in full.
                folded = fold(window)
                if any(not polar_word_present(w, folded) for w in polar):
                    support = {**support, "label": "UNSUPPORTED", "reason": "POLAR_WORD_MISSING"}
            if support["label"] in _GOOD and polar and short_claim and size != 1 and "matched_terms" not in support:
                # "TCP is connectionless": a subject and one reversing property. Both must be in ONE sentence; the
                # same page, or the neighbouring line, is another statement.
                support = {**support, "label": "UNSUPPORTED", "reason": "NEEDS_ONE_SENTENCE"}
            if support["label"] in _GOOD and claim_negated:
                # A DENIAL needs a sentence that denies the same thing: not a page that merely contains a
                # "not" somewhere. So: never from a whole page, and within 1-3 sentences the claim's own
                # (non-negation) words must be there.
                words = [t for t in _claim_words(claim) if t not in NEGATION_WORDS]
                window_stems = stem_set(window)
                local = size in (1, 2, 3) and words and sum(stem_in(stem(t), window_stems) for t in words) / len(words) >= 0.7
                if not local or not has_negation(window):
                    support = {**support, "label": "UNSUPPORTED", "reason": "NEGATION_MISMATCH"}
            if support["label"] in _GOOD and claim_negated and not has_negation(window):
                # The student denies something the source states without any negation.
                support = {**support, "label": "UNSUPPORTED", "reason": "NEGATION_MISMATCH"}
            elif support["label"] == "PARTIAL" and (
                not ((support["coverage"] or 0) >= PARTIAL_MIN_COVERAGE and len(support["missing_terms"]) <= partial_max_missing)
                # a number of the claim that is nowhere in the window is a specific the source does not give
                or (support.get("unmatched_numbers") and (support["coverage"] or 0) < PARTIAL_NUMBER_COVERAGE)
                # an acronym of the claim (AES, TLS) that the source lacks is the very thing being asserted
                or _missing(support) & acronyms
            ):
                support = {**support, "label": "UNSUPPORTED", "reason": "LOW_COVERAGE"}
            elif support["label"] == "PARTIAL" and (gone := _subject_missing(claim, support, evidence_stems)):
                # what the claim is about is in no source: the rest of its words do not make it partly found
                support = {**support, "label": "UNSUPPORTED", "reason": "SUBJECT_NOT_IN_SOURCE"}
                subject_missing = gone
            if support["label"] in _GOOD and order_of_another_thing(claim, window):
                support = {**support, "label": "UNSUPPORTED", "reason": "SUBJECT_NOT_IN_SOURCE"}
            # Polarity is compared one sentence at a time: a negation in a neighbouring sentence of a
            # wider window says nothing about this claim. A good single sentence also settles it.
            c = _conflict(claim, window, size, all_numbers, all_pairs)
            if c and support["label"] in _GOOD:
                # Same words, opposite meaning (swapped roles, opposite word): this sentence does not
                # support the claim, it contradicts it.
                support = {**support, "label": "UNSUPPORTED", "reason": "CONTRADICTED"}
            scored.append((rank[support["label"]], support["coverage"] or 0.0, -n, raw_window, support, e))
            if c:
                conflicts.append((c, raw_window, e))
            if c and size == 1:
                line_conflict = True
            if support["label"] in _GOOD:
                if size == 1:
                    single_good = True
                elif size in (2, 3):
                    multi_good = True
        for unit in _headed_units(e["text"], claim):
            # an opposite word in a bullet whose subject is the heading: one statement, like one sentence
            c = antonym_conflict(claim, repair_ocr(canon(unit), vocabulary))
            if c:
                conflicts.append((c, unit, e))
                line_conflict = True
    if not scored:
        return {"label": "NOT_IN_SOURCE", "sources": [], "missing_terms": [], "unmatched_numbers": [], "conflict": None}
    scored.sort(key=lambda s: (s[0], s[1], s[2]), reverse=True)
    best = scored[0]
    label_rank = best[0]

    def pick(rows):
        out, seen = [], set()
        for row in rows:
            window, e = row[3], row[5]
            if e["id"] in seen:
                continue
            seen.add(e["id"])
            out.append(_source(e, window, claim))
            if len(out) == MAX_SOURCES:
                break
        return out

    # A few consecutive sentences that match word by word do not outweigh ONE sentence that contradicts:
    # they count as support only when no single sentence conflicts with the claim.
    supported_locally = single_good or (multi_good and not line_conflict)
    if conflicts and not supported_locally and not (label_rank >= rank["ANCHORED"] and conflicts[0][0]["kind"] == "NUMBER"):
        c, window, e = conflicts[0]
        return {"label": "CONFLICTS", "sources": [_source(e, window, claim)], "missing_terms": [],
                "unmatched_numbers": [], "conflict": c}
    if label_rank >= rank["ANCHORED"] and claim_roles(claim):
        # The claim says WHO sends to WHOM. Matching words do not show the direction; a source unit with the
        # same giver and receiver does. Without one the claim is only partly confirmed, never "in source".
        units = [u for e in evidence for u in _sentences(repair_ocr(canon(e["text"]), vocabulary))]
        if not direction_confirmed(claim, units):
            good = [s for s in scored if s[0] >= rank["ANCHORED"]]
            return {"label": "PARTIAL", "sources": pick(good), "missing_terms": [], "unmatched_numbers": [], "conflict": None,
                    "note": "DIRECTION_UNCONFIRMED"}
    if label_rank >= rank["ANCHORED"]:
        good = [s for s in scored if s[0] >= rank["ANCHORED"]]
        translated = best[4].get("reason") == "TERMS_FOUND_TRANSLATED"
        return {"label": "IN_SOURCE", "sources": pick(good), "missing_terms": [], "unmatched_numbers": [], "conflict": None,
                "translated": translated, "matched_terms": best[4].get("matched_terms", []) if translated else []}
    if label_rank == rank["PARTIAL"]:
        support = best[4]
        return {"label": "PARTIAL", "sources": pick([s for s in scored if s[0] == rank["PARTIAL"]]),
                "missing_terms": support.get("missing_terms", []),
                "unmatched_numbers": support.get("unmatched_numbers", []), "conflict": None}
    if label_rank == rank["UNCHECKED"]:
        # Nothing was compared, so nothing is shown as evidence.
        return {"label": "UNCHECKED", "sources": [], "missing_terms": [], "unmatched_numbers": [], "conflict": None}
    # Not found. The passage that shares the most words with the claim is kept: it is shown as "the closest
    # sentence about this", never as support ("on timeout cwnd halves" next to "on timeout cwnd = 1 MSS"
    # lets the student see the difference). The words differ too much for a word match, the topic is the same.
    nearest = _source(best[5], best[3], claim) if (best[1] or 0) >= NEAREST_MIN_COVERAGE else None
    # Why it was not found, when that can be said for certain: words of the claim that no retrieved passage has.
    absent = [w for w in claim_content if w not in NEGATION_WORDS and not stem_in(stem(w), evidence_stems)]
    out = {"label": "NOT_IN_SOURCE", "sources": [], "missing_terms": absent[:6], "unmatched_numbers": [], "conflict": None,
            "nearest": nearest}
    # Internal: the comparison positively found that the claim's subject is in no source (see check_statement).
    return {**out, "subject_missing": subject_missing} if subject_missing else out


# ── compound claims ──────────────────────────────────────────────────────────────────────────
# "A and B": each half is judged alone, so a contradicted half is not hidden by a supported one.
# Split only when both halves are real statements: enough content words on each side.
MAX_PARTS = 4
PART_MIN_WORDS = 3
_STRONG_JOIN = re.compile(r"\s*,?\s+(?:but|whereas|while|ama|fakat|ancak|oysa|halbuki|ise)\s+|\s*;\s*", re.IGNORECASE)
_PLAIN_JOIN = re.compile(r"\s*,\s*(?:and|ve|ayrıca|also)\s+|\s+(?:and|ve)\s+", re.IGNORECASE)


def _content_count(text: str) -> int:
    return len(_claim_words(text))


LOOSE_MIN_WORDS = 2


def split_compound(claim: str, loose: bool = False) -> list[str]:
    """Halves of a compound claim, or [claim] when it is a single statement. `loose` also splits a short
    half ("UDP is connectionless and TCP uses AES"); it is only trusted when the split is confirmed by
    the sources (see self_check)."""
    parts = [claim]
    low = LOOSE_MIN_WORDS if loose else PART_MIN_WORDS
    for pattern, minimum in ((_STRONG_JOIN, low), (_PLAIN_JOIN, low if loose else PART_MIN_WORDS + 1)):
        nxt: list[str] = []
        for part in parts:
            pieces = [x.strip(" ,") for x in pattern.split(part) if x and x.strip(" ,")]
            if len(pieces) > 1 and all(_content_count(x) >= minimum for x in pieces):
                nxt.extend(pieces)
            else:
                nxt.append(part)
        parts = nxt
    return parts[:MAX_PARTS] if len(parts) > 1 else [claim]


def context_terms(parts: list[str], index: int) -> str:
    """Retrieval help for a half that lost its subject ("the server answers with SYNACK"): the acronyms and
    the longest words of the FIRST half are added to its search. Only the search sees them; the half is
    still judged on its own words."""
    if index == 0:
        return ""
    first = parts[0]
    acronyms = [a.lower() for a in dict.fromkeys(_ACRONYM_RE.findall(first))]  # lowercase: no search anchor
    words = sorted((w for w in dict.fromkeys(_claim_words(first)) if len(w) >= 5), key=len, reverse=True)[:2]
    return " ".join(acronyms + words)


def own_missing_terms(statement: str, missing: list[str]) -> list[str]:
    """The missing terms as the student wrote them, and ONLY words the student wrote.

    The comparison works on folded keys ("tekniğidir" -> "teknigidir" in a dictionary translation) and,
    for a claim in another language than the materials, on a translation: its words ("operation",
    "every") are not the student's. A term is kept only when a word of the statement has the same stem;
    it is shown in the statement's own spelling; a translation word is first put back through the glossary
    ("operation" -> "işlem"). A translation word that still has no match is dropped: the label
    (partly found) still tells the student, a word they never wrote would only confuse them."""
    surface = []
    for m in re.finditer(r"[^\W_]+", statement):
        word = m.group(0)
        surface.append((word, stem(fold(word))))
    language = language_of(statement)
    out: list[str] = []
    for term in missing:
        key = stem(fold(term))
        word = next((w for w, s in surface if stems_match(s, key)), None)
        back = None if word else dictionary_translate(term, language)  # "operation" -> "işlem": the student's own word
        if back:
            found = [next((w for w, s in surface if stems_match(s, stem(fold(b)))), None) for b in back.split()]
            word = " ".join(found) if all(found) else None  # "handshake" -> "el sıkışma", both words written
        if word and word not in out:
            out.append(word)
    return out


def _own_terms(result: dict, statement: str) -> dict:
    result = {k: v for k, v in result.items() if k != "subject_missing"}  # internal to the comparison
    if not result.get("missing_terms"):
        return result
    return {**result, "missing_terms": own_missing_terms(statement, result["missing_terms"])}


def _combine(claim: str, subs: list[dict]) -> dict:
    """One result for a compound claim from the results of its parts."""
    labels = [x["label"] for x in subs]
    conflict = next((x for x in subs if x["label"] == "CONFLICTS"), None)
    partly_unchecked = False
    if conflict:
        label = "CONFLICTS"
    elif all(l == "IN_SOURCE" for l in labels):
        label = "IN_SOURCE"
    elif all(l in ("IN_SOURCE", "UNCHECKED") for l in labels):
        # Every part that could be compared is in the sources; the rest could not be compared at all
        # (not "missing"). The claim is found, and the student is told a part was not compared.
        label, partly_unchecked = "IN_SOURCE", True
    elif all(l == "NOT_IN_SOURCE" for l in labels):
        label = "NOT_IN_SOURCE"
    elif all(l in ("NOT_IN_SOURCE", "UNCHECKED") for l in labels):
        label = "UNCHECKED"
    else:
        label = "PARTIAL"
    sources, seen = [], set()
    for x in ([conflict] if conflict else []) + subs:
        for src in x["sources"]:
            if src["source_id"] not in seen and len(sources) < MAX_SOURCES:
                seen.add(src["source_id"])
                sources.append(src)
    return {
        "label": label,
        "sources": sources,
        "missing_terms": [t for x in subs for t in x["missing_terms"]][:6],
        "unmatched_numbers": [t for x in subs for t in x["unmatched_numbers"]][:4],
        "conflict": conflict["conflict"] if conflict else None,
        "partly_unchecked": partly_unchecked,
        "note": next((x.get("note") for x in subs if x.get("note")), None),
        "nearest": next((x["nearest"] for x in subs if x.get("nearest")), None) if label == "NOT_IN_SOURCE" else None,
        "translated": any(x.get("translated") for x in subs),
        "matched_terms": [t for x in subs for t in x.get("matched_terms", [])][:6],
        "parts": [{"text": t, "label": x["label"], "sources": x["sources"][:1], "missing_terms": x["missing_terms"], "meaning_warning": None,
                   "unmatched_numbers": x["unmatched_numbers"], "conflict": x["conflict"]}
                  for t, x in zip(_part_texts(subs), subs)],
    }


def _part_texts(subs: list[dict]) -> list[str]:
    return [x["text"] for x in subs]


# One checked claim stays valid while the materials (ids + versions) are the same: editing one sentence
# and checking again only works on the sentence that changed.
CACHE_SIZE = 600
_cache: "OrderedDict[tuple, dict]" = OrderedDict()
_cache_lock = threading.Lock()


def _cache_key(body: SelfCheck, claim: str) -> tuple:
    return (body.course_id, tuple(sorted((m.id, m.version) for m in body.materials)), claim)


def _cached(key: tuple):
    with _cache_lock:
        if key in _cache:
            _cache.move_to_end(key)
            return _cache[key]
    return None


def _remember(key: tuple, value: dict) -> None:
    with _cache_lock:
        _cache[key] = value
        _cache.move_to_end(key)
        while len(_cache) > CACHE_SIZE:
            _cache.popitem(last=False)


def debug_enabled() -> bool:
    """Developer trace (SELF_CHECK_DEBUG=on): why each statement got its label. Never reaches the student:
    the backend only forwards known fields."""
    return os.environ.get("SELF_CHECK_DEBUG", "").strip().lower() in ("1", "on", "true", "yes")


def _brief(result: dict) -> dict:
    return {"label": result["label"], "conflict": result.get("conflict"), "missing": result.get("missing_terms"),
            "numbers": result.get("unmatched_numbers"),
            "sources": [{"title": x.get("title"), "location": x.get("location"), "quote": x.get("quote")}
                        for x in result.get("sources", [])]}


def _join_translations(subs: list[dict]) -> dict | None:
    used = [x["translation"] for x in subs if x.get("translation")]
    if not used:
        return None
    return {"text": "; ".join(t["text"] for t in used if t["text"]) or None,
            "method": "model" if any(t["method"] == "model" for t in used) else "dictionary", "to": used[0]["to"]}


def _meaning_check(results: list[dict], judge_fn) -> None:
    """Second opinion from the local model for claims found in a source. Adds `meaning_warning` (the
    deciding quote) when the model says CONTRADICTS and the quote is literally in the passage. The label
    is never changed here."""
    if judge_fn is None and not judge_enabled():
        return
    targets = []
    for r in results:
        for t in (r["parts"] if len(r["parts"]) > 1 else [r]):
            if t["label"] in ("IN_SOURCE", "PARTIAL") and t["sources"] and t["sources"][0].get("passage"):
                targets.append((r, t))
    verdicts = (judge_fn or judge)([(t["text"], t["sources"][0]["passage"]) for _, t in targets])
    for (r, t), v in zip(targets, verdicts):
        if v and v["verdict"] == "CONTRADICTS":
            warning = {"quote": v["quote"][:240], "source_id": t["sources"][0]["source_id"]}
            t["meaning_warning"] = warning
            r["meaning_warning"] = r["meaning_warning"] or warning


def _strip_passages(result: dict) -> None:
    result.pop("nearest", None)
    for t in [result, *result["parts"]]:
        t["sources"] = [{k: v for k, v in s.items() if k != "passage"} for s in t["sources"]]


_RANK = {"IN_SOURCE": 4, "PARTIAL": 3, "CONFLICTS": 2, "UNCHECKED": 1, "NOT_IN_SOURCE": 0}
_materials_language_cache: dict[tuple, str | None] = {}


def materials_language(index: UnifiedIndex, body: SelfCheck) -> str | None:
    """'tr' or 'en': the language most of the selected materials' text is written in (None when unknown).
    Sampled from the index, so it also holds when a claim shares no word with the sources."""
    key = (body.course_id, tuple(sorted((m.id, m.version) for m in body.materials)))
    if key in _materials_language_cache:
        return _materials_language_cache[key]
    language = None
    try:
        with index.lock:
            rows = index.collection().get(
                where={"$and": [{"course_id": body.course_id},
                                {"material_id": {"$in": [m.id for m in body.materials]}},
                                {"marker": False}]},
                limit=60,
            )
        texts = [t for t in rows.get("documents", []) if isinstance(t, str) and len(t) > 80]
        if texts:
            turkish = sum(1 for t in texts if language_of(t) == "tr")
            language = "tr" if turkish * 2 > len(texts) else "en"
    except Exception:  # the sample only decides whether to translate; no sample means no translation
        language = None
    if len(_materials_language_cache) > 200:
        _materials_language_cache.clear()
    _materials_language_cache[key] = language
    return language


def self_check(index: UnifiedIndex, body: SelfCheck, translate=model_translate, judge_fn=None) -> dict:
    claims, skipped = split_claims(body.text)
    window = claims[body.offset:body.offset + MAX_CLAIMS]
    remaining = max(0, len(claims) - body.offset - len(window))
    claims = window
    if body.offset:
        skipped = []  # already reported with the first part
    evidence_cache: dict[str, list[dict]] = {}

    def search(question: str) -> list[dict]:
        found = index.search(
            Search(
                course_id=body.course_id,
                materials=body.materials,
                question=question[:2000],
                strategy="unified",
                reference_mode="conversation",
            )
        )
        return found.get("evidence", [])

    def evidence_for(text: str, context: str = "") -> list[dict]:
        query = (text + " " + context).strip()
        if query not in evidence_cache:
            found = search(query)
            if not found and _ACRONYM_RE.search(query):
                # The search demands every acronym of the question in the passage, so a claim that SWAPS
                # an acronym (FIFO for LIFO) would never meet the passage it contradicts. Ask again
                # with the acronyms as plain words; classify() still treats a missing acronym as missing.
                found = search(_ACRONYM_RE.sub(lambda m: m.group(0).lower(), query))
            evidence_cache[query] = found
        return evidence_cache[query]

    trace: list[dict] = []
    pending = [(c, [c] + [x for x in split_compound(c) + split_compound(c, loose=True) if x != c])
               for c in claims if _cached(_cache_key(body, c)) is None]
    # A half of a sentence takes the language of the whole sentence: "TCP baglantisizdir" alone looks English.
    statement_language: dict[str, str] = {}
    for c, group in pending:
        whole_language = language_of(c)
        for x in group:
            statement_language.setdefault(x, whole_language)

    def lang(text: str) -> str:
        return statement_language.get(text) or language_of(text)

    source_language = materials_language(index, body) if pending else None
    # Statements written in another language than the materials are compared through a translation.
    cross = sorted({p for _, parts in pending for p in parts if source_language and lang(p) != source_language})
    course_pairs = glossary.course_pairs(body.course_id, [m.id for m in body.materials]) if cross else []
    model_translations: dict[str, str] = {}
    if cross:
        for text, translated in zip(cross, translate(cross, source_language)):
            if translated:
                model_translations[text] = translated

    def check_statement(text: str, short_ok: bool = False, context: str = "") -> dict:
        first = {"text": text, "translated": False, "matched_terms": [], "translation": None, **classify(text, evidence_for(text, context), short_ok, same_language=bool(source_language) and lang(text) == source_language)}
        step = {"statement": text, "source_language": source_language, "as_written": _brief(first), "variants": []}
        trace.append(step)
        if not source_language or lang(text) == source_language:
            return _own_terms(first, text)
        best, best_key = first, (_RANK[first["label"]], 0)
        variants = []
        dictionary = dictionary_translate(text, source_language, course_pairs)
        if dictionary:
            variants.append((dictionary, "dictionary"))
        if text in model_translations:
            variants.append((model_translations[text], "model"))
        informed = None  # the model translation, when it compared something
        for variant, method in variants:
            result = classify(variant, evidence_for(variant, context), short_ok, same_language=True)
            conflict = result.get("conflict")
            step["variants"].append({"method": method, "text": variant, **_brief(result)})
            if result["label"] == "CONFLICTS" and method == "dictionary" and (not conflict or conflict["kind"] != "NUMBER"):
                # a word-by-word translation can lose a negation: only a number difference is trusted
                continue
            candidate = {**first, **result, "text": text, "translated": True, "matched_terms": [],
                         "translation": {"text": variant if method == "model" else None, "method": method, "to": source_language}}
            if method == "model" and (result["label"] in ("IN_SOURCE", "PARTIAL", "CONFLICTS") or result.get("subject_missing")):
                # also "not in the sources" when the comparison showed what the sentence is about is in none of them
                informed = candidate
            key = (_RANK[candidate["label"]], 2 if method == "model" else 1)
            if key > best_key:
                best, best_key = candidate, key
        # A sentence the model translated and the sources answered (found / partly / contradicted) is judged
        # on THAT comparison. A word-by-word dictionary translation, however lucky its match, never
        # outranks it: it is the weaker translation.
        return _own_terms(informed or best, text)

    results = []
    fresh: list[tuple[tuple, dict]] = []
    for claim in claims:
        key = _cache_key(body, claim)
        hit = _cached(key)
        if hit is not None:
            results.append(hit)
            continue
        base = {"text": claim, "translated": False, "matched_terms": [], "translation": None, "parts": [],
                "meaning_warning": None, "partly_unchecked": False, "note": None}
        # The WHOLE claim is judged first. Only when it is not found as written (and not contradicted) is it
        # split, so a good claim is never made worse by splitting it.
        result = {**base, **check_statement(claim)}
        if result["label"] != "CONFLICTS":
            parts, loose = split_compound(claim), False
            if len(parts) == 1:  # short halves too: they are only used when they contradict, or when the whole was not found
                parts, loose = split_compound(claim, loose=True), True
            if len(parts) > 1:
                subs = [check_statement(p, short_ok=loose, context=context_terms(parts, i)) for i, p in enumerate(parts)]
                combined = {**base, **_combine(claim, subs)}
                combined["translation"] = _join_translations(subs)
                if combined["label"] == "CONFLICTS":
                    result = combined  # a contradicted half is never hidden by a whole that matched word by word
                elif result["label"] != "IN_SOURCE" and (not loose or any(x["label"] == "IN_SOURCE" for x in subs)):
                    # not found as written: the parts say more. A loose split is trusted only when the
                    # sources confirm at least one part.
                    result = combined
        fresh.append((key, result))
        results.append(result)
    _meaning_check([r for _, r in fresh], judge_fn)
    for key, result in fresh:
        near = result.get("nearest")
        if result["label"] == "NOT_IN_SOURCE" and near and not result["sources"]:
            result["sources"], result["related_only"] = [near], True
        _strip_passages(result)
        _remember(key, result)
    counts = {label: sum(1 for r in results if r["label"] == label)
              for label in ("IN_SOURCE", "NOT_IN_SOURCE", "CONFLICTS", "PARTIAL", "UNCHECKED")}
    return {
        "claims": results,
        "skipped": skipped,
        "summary": {**counts, "total": len(results)},
        "truncated": remaining > 0,
        "remaining": remaining,
        "next_offset": body.offset + len(claims),
        "method": METHOD,
        "verified": False,
        **({"debug": trace} if debug_enabled() else {}),
    }
