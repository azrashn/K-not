"""Word-level check of a generated claim against the sources it cites.

This is a lexical heuristic, not a proof of truth: it asks whether the claim's own words, numbers
and polarity can be found in the cited passages. It catches the common failure of an answer that
cites a real source but adds a term, a number or a negation the source does not contain.
The result is shown to the student next to the answer and never marks anything as verified.
"""

import re

from knot_rag.text import content_tokens, fold, has_negation, normalize_text, numbers, stem, stem_in, stem_set

SUPPORTED_COVERAGE = 0.7
PARTIAL_COVERAGE = 0.35
MAX_MISSING_FOR_SUPPORTED = 1
MIN_TERMS = 3
METHOD = "lexical-v5"
# Linking verbs and fillers a writer adds when rephrasing a source sentence ("services include ...",
# "such as", "using"). They carry no claim of their own, so a source lacking them is not evidence against it.
LIGHT_WORDS = frozenset(
    fold(w)
    for w in """
    include includes included including enable enables enabled enabling using use uses used like such
    provide provides provided providing allow allows allowed make makes made give gives given
    called known also can may might well various several many other some more most often
    typically generally mainly main basic basically based thing things way ways kind kinds type types
    içerir içeren sağlar sağlayan kullanarak kullanır kullanılır gibi çeşitli birçok genellikle
    """.split()
)
# Turkish helper verbs, reciprocal/relational fillers and their inflections ("olmasına", "dayanır",
# "birbirine"). Compared by stem, so every inflected form counts as light: a source that phrases the same
# fact without them is not evidence against the claim.
LIGHT_STEMS = frozenset(
    stem(fold(w))
    for w in """
    olması olmak olduğu oldukça olabilmesi oluşur dayanır dayanarak birbirine birbiriyle yakın korur korunur
    sağlamak sağlanır şekilde biçimde durumda halinde sayesinde nedeniyle yardımcı
    """.split()
)
_MIN_SUBSTRING = 6
_GOOD = ("SUPPORTED", "ANCHORED")


def _collapsed(text):
    """Source text with every separator removed, so `e-commerce` / `multi-media` still contain
    `commerce` / `multimedia`."""
    return re.sub(r"\W+", "", fold(text))


_TR_CHARS = re.compile(r"[çğıöşüÇĞİÖŞÜ]")
_TR_STOP = frozenset(fold(w) for w in "ve bir bu için ile olarak gibi daha çok olan her ise ama veya de da".split())
_EN_STOP = frozenset("the and of to in is are for with that this as by on it be an".split())


def _is_turkish(text):
    words = re.findall(r"\w+", fold(text))
    tr = sum(w in _TR_STOP for w in words) + 2 * len(_TR_CHARS.findall(text))
    en = sum(w in _EN_STOP for w in words)
    return tr > en


_ACRONYM = re.compile(r"\b[A-Z][A-Z0-9]{1,9}s?\b")
_PAREN_TERM = re.compile(r"\(([A-Za-z][A-Za-z0-9 /\-]{1,40})\)")


def anchor_terms(text):
    """Language-independent anchors of a translated claim: acronyms (CRC, MAC, TCP) and original terms
    kept in parentheses ("çerçeve (frame)"). Single letters (D, G, r) are variables, not terms."""
    out = []
    for m in _ACRONYM.findall(text):
        term = m[:-1] if m.endswith("s") and m[:-1].isupper() else m
        if len(term) >= 2 and term not in out:
            out.append(term)
    for m in _PAREN_TERM.findall(text):
        term = m.strip()
        if len(term) >= 3 and term not in out and not term.isupper():
            out.append(term)
    return out


def _sentences(text):
    return [s.strip() for s in re.split(r"(?<=[.!?])\s+|\n+", text) if s.strip()]


def _best_sentence(claim_stems, cited_texts):
    best, score = "", -1
    for text in cited_texts:
        for sentence in _sentences(text):
            overlap = len(claim_stems & stem_set(sentence))
            if overlap > score:
                best, score = sentence, overlap
    return best


def _surface_forms(text):
    """Folded token -> the claim's own spelling, so the student sees "olmasına", not "olmasina"."""
    out = {}
    for m in re.finditer(r"\w+", normalize_text(text)):
        out.setdefault(fold(m.group(0)), m.group(0))
    return out


def _light(token):
    return token in LIGHT_WORDS or stem_in(stem(token), LIGHT_STEMS)


def check_claim(claim_text, cited_texts):
    """{label, coverage, missing_terms, unmatched_numbers, negation_mismatch, method, verified}."""
    words = [t for t in dict.fromkeys(content_tokens(claim_text))
             if not t.replace(".", "").replace(",", "").isdigit() and not _light(t)]
    base = {"method": METHOD, "verified": False}
    if len(words) < MIN_TERMS:
        return {**base, "label": "PARTIAL", "coverage": None, "missing_terms": [], "unmatched_numbers": [],
                "negation_mismatch": False, "reason": "TOO_SHORT_TO_CHECK"}
    source_stems = set()
    source_numbers = set()
    collapsed = ""
    for text in cited_texts:
        source_stems |= stem_set(text)
        source_numbers |= numbers(text)
        collapsed += " " + _collapsed(text)
    if cited_texts and _is_turkish(claim_text) != _is_turkish(" ".join(cited_texts)):
        # A translated claim shares almost no words with its source: a word comparison would call every
        # correct translation "unsupported". Only language-independent things (numbers) can still be checked.
        # Acronyms and original terms kept in parentheses can still be compared with the source.
        unmatched = sorted(n for n in numbers(claim_text) if n not in source_numbers)
        source_folded = fold(" ".join(cited_texts))
        anchors = anchor_terms(claim_text)
        missing_anchors = [a for a in anchors if fold(a) not in source_folded and re.sub(r"\W+", "", fold(a)) not in collapsed]
        if unmatched:
            label, reason = "PARTIAL", "NUMBER_NOT_IN_SOURCE"
        elif missing_anchors:
            label, reason = "PARTIAL", "TERMS_NOT_IN_SOURCE"
        elif anchors:
            label, reason = "ANCHORED", "TERMS_FOUND_TRANSLATED"
        else:
            label, reason = "UNCHECKED", "DIFFERENT_LANGUAGE"
        return {**base, "label": label, "reason": reason, "coverage": None, "missing_terms": missing_anchors[:6],
                "matched_terms": [a for a in anchors if a not in missing_anchors][:6],
                "unmatched_numbers": unmatched[:4], "negation_mismatch": False}
    missing = [t for t in words
               if not stem_in(stem(t), source_stems) and not (len(t) >= _MIN_SUBSTRING and t in collapsed)]
    coverage = round(1 - len(missing) / len(words), 2)
    surface = _surface_forms(claim_text)
    unmatched = sorted(n for n in numbers(claim_text) if n not in source_numbers)
    claim_stems = {stem(t) for t in words}
    sentence = _best_sentence(claim_stems, cited_texts)
    # Polarity is only compared when the claim clearly rests on that sentence.
    mismatch = bool(sentence) and len(claim_stems & stem_set(sentence)) >= 2 and has_negation(claim_text) != has_negation(sentence)

    if mismatch:
        label, reason = "UNSUPPORTED", "NEGATION_MISMATCH"
    elif coverage < PARTIAL_COVERAGE:
        label, reason = "UNSUPPORTED", "LOW_COVERAGE"
    elif coverage < SUPPORTED_COVERAGE or len(missing) > MAX_MISSING_FOR_SUPPORTED or unmatched:
        label, reason = "PARTIAL", "NUMBER_NOT_IN_SOURCE" if unmatched else "TERMS_NOT_IN_SOURCE"
    else:
        label, reason = "SUPPORTED", "WORDS_FOUND_IN_SOURCE"
    return {**base, "label": label, "reason": reason, "coverage": coverage,
            "missing_terms": [surface.get(t, t) for t in missing[:6]],
            "unmatched_numbers": unmatched[:4], "negation_mismatch": mismatch}


# ---- one statement of the source ---------------------------------------------------------------
# check_claim compares a claim with ALL cited text at once, so words of different sentences can add up to
# something no sentence says. check_claims therefore also asks for ONE statement that carries the claim.
# check_claim itself stays as it is: self_check.py cuts the source on its own and relies on it.
SEPARATE_SENTENCES = "WORDS_IN_SEPARATE_SENTENCES"
_ITEM = re.compile(r"(?:\d{1,3}[.)]\s+|[-–—*]\s+|[•▪●◦·]\s*)")
_LINE_END = re.compile(r"[.!?:]$")
_WRAP_MIN_WORDS = 5
_HEADING_MAX_WORDS = 8
_SENTENCE_END = re.compile(r"[.!?]+[\"')\]”’»]*\s+")
_NEVER_END = frozenset(fold(w) for w in "örn bkz dr prof doç şek fig eq vs cf e.g i.e".split())
_MAY_CONTINUE = frozenset(fold(w) for w in "vb vd etc".split())
# A heading that names two things does not say which of them a bullet is about.
_JOINED = re.compile(r"[,/&+|]|\s[-–—]\s|\b(?:ve|veya|ile|and|or|vs|versus|with)\b", re.IGNORECASE)


def _split_sentences(text):
    """Like _sentences, but "örn. TCP", "e.g. TCP" and "3. katman" do not end a sentence."""
    out = []
    for line in text.splitlines():
        start = 0
        for m in _SENTENCE_END.finditer(line):
            word = fold(re.search(r"[\w.]*$", line[:m.start()]).group(0))
            goes_on = line[m.end():m.end() + 1].islower() and (word.isdigit() or word in _MAY_CONTINUE)
            if m.group(0)[0] == "." and (word in _NEVER_END or goes_on):
                continue
            out.append(line[start:m.end()].strip())
            start = m.end()
        out.append(line[start:].strip())
    return [s for s in out if s]


def _source_lines(text):
    """[is_item, text] of each line; a sentence cut by the page width is put together again.

    A line goes on in the next one when it has no final punctuation and the next one starts in lower case.
    Slides also list entries that way ("Portlar / dns udp 53 / http tcp 80"), so a short line needs more: the
    next line must finish the sentence. Text that itself starts in lower case is taken for such an entry."""
    rows, previous = [], ""  # previous: the last line as written, "" after a blank line
    for raw in text.splitlines():
        line = raw.strip()
        if not line:
            previous = ""
            continue
        mark = _ITEM.match(line + " ")
        if mark:
            rows.append([True, line[mark.end():]])
        elif rows and not rows[-1][1]:  # the bullet sign stood alone on its line
            rows[-1][1] = line
        elif (previous and not _LINE_END.search(previous) and line[0].islower()
              and (rows[-1][0] or not rows[-1][1][0].islower())
              and (len(previous.split()) >= _WRAP_MIN_WORDS or re.search(r"[.!?]$", line))):
            rows[-1][1] += " " + line
        else:
            rows.append([False, line])
        previous = line
    return rows


def _statements(text):
    """(statement, heading, other statements under that heading). A statement is one sentence, line or
    bullet. The heading is "" unless it clearly belongs to the bullet and names one thing."""
    rows = _source_lines(text)

    def is_title(i):
        return (i >= 0 and not rows[i][0] and len(rows[i][1].split()) <= _HEADING_MAX_WORDS
                and not re.search(r"[.!?]$", rows[i][1]) and any(c.isalpha() for c in rows[i][1]))

    out, i = [], 0
    while i < len(rows):
        if not rows[i][0]:
            out += [(s, "", []) for s in _split_sentences(rows[i][1])]
            i += 1
            continue
        first = i
        while i < len(rows) and rows[i][0]:
            i += 1
        # Two titles in a row may be two columns: whose bullets follow is then unknown.
        heading = rows[first - 1][1] if is_title(first - 1) and not is_title(first - 2) else ""
        if _JOINED.search(heading) or len(set(_ACRONYM.findall(heading))) > 1:
            heading = ""
        listed = [s for _, item in rows[first:i] for s in _split_sentences(item)]
        out += [(s, heading, listed[:n] + listed[n + 1:]) for n, s in enumerate(listed)]
    return out


def _claim_words(text):
    return [t for t in dict.fromkeys(content_tokens(text))
            if not t.replace(".", "").replace(",", "").isdigit() and not _light(t)]


def _absent(words, text):
    stems, collapsed = stem_set(text), _collapsed(text)
    return [t for t in words if not stem_in(stem(t), stems) and not (len(t) >= _MIN_SUBSTRING and t in collapsed)]


def _carries(sentence, words, statement, all_text):
    """Does this one statement hold the sentence's words, numbers and polarity? A missing word is forgiven
    as rephrasing only if no source has it: "DNS" standing in the next sentence is a mix, not a synonym."""
    missing = _absent(words, statement)
    if missing and (len(missing) > MAX_MISSING_FOR_SUPPORTED
                    or 1 - len(missing) / len(words) < SUPPORTED_COVERAGE
                    or _absent(missing, all_text) != missing):
        return False
    return numbers(sentence) <= numbers(statement) and has_negation(sentence) == has_negation(statement)


def _heading_applies(words, statement, heading, siblings):
    """A bullet may borrow its heading's words, unless the bullet names a subject of its own that the claim
    leaves out, or the borrowed word is what another bullet is about."""
    own = _claim_words(statement)
    borrowed = [t for t in _absent(words, statement) if not _absent([t], heading)]
    if not own or not borrowed:
        return False
    claim_stems = {stem(t) for t in words}
    named = [own[0], *(fold(a) for a in _ACRONYM.findall(statement))]
    return all(stem_in(stem(t), claim_stems) for t in named) and _absent(borrowed, "\n".join(siblings)) == borrowed


def _in_one_statement(support, claim_text, cited_texts, all_texts):
    """Takes SUPPORTED back when a sentence of the claim is not carried by one statement of the cited
    texts; never raises a label. A heavier label of a single sentence wins over the new reason."""
    if support["label"] != "SUPPORTED":
        return support
    sentences = _split_sentences(claim_text)
    if len(sentences) > 1:
        # "matched_terms": a short sentence was taken for a translation; that says nothing here.
        alone = [r for r in (check_claim(s, cited_texts) for s in sentences)
                 if "matched_terms" not in r and r["reason"] != "TOO_SHORT_TO_CHECK"]
        for label in ("UNSUPPORTED", "PARTIAL"):
            for result in alone:
                if result["label"] == label:
                    return result
    all_text = "\n".join(all_texts)
    statements = [s for text in cited_texts for s in _statements(text)]
    for sentence in sentences:
        words = _claim_words(sentence)
        if not words and not numbers(sentence):
            continue
        if not any(_carries(sentence, words, statement, all_text)
                   or (heading and _heading_applies(words, statement, heading, siblings)
                       and _carries(sentence, words, f"{heading} {statement}", all_text))
                   for statement, heading, siblings in statements):
            return {**support, "label": "PARTIAL", "reason": SEPARATE_SENTENCES,
                    "missing_terms": [t for t in support["missing_terms"] if _absent([fold(t)], all_text)]}
    return support


def check_claims(claims, evidence):
    """Adds `support` to each claim and returns (claims, summary). `sources` are 1-based evidence numbers.
    SUPPORTED needs one source statement per sentence of the claim (see _in_one_statement)."""
    out = []
    texts = [item["text"] for item in evidence]
    for claim in claims:
        cited_numbers = [n for n in sorted(set(claim["sources"])) if 1 <= n <= len(evidence)]
        cited = [evidence[n - 1]["text"] for n in cited_numbers]
        whole = check_claim(claim["text"], cited)
        support = _in_one_statement(whole, claim["text"], cited, texts)
        # Same-language words that only form a mix are not rescued by matching acronyms in a translated source.
        accepted = ("SUPPORTED",) if support is not whole else _GOOD
        if support["label"] not in _GOOD:
            # The model may have cited the wrong [n]. Look for support in the other evidence of the same
            # answer before telling the student the claim is missing from the sources.
            for n, item in enumerate(evidence, start=1):
                if n in cited_numbers:
                    continue
                other = _in_one_statement(check_claim(claim["text"], [item["text"]]), claim["text"], [item["text"]], texts)
                if other["label"] in accepted:
                    # The claim is supported, but not by the passage it cites: never SUPPORTED, so the
                    # student still sees a mismatch, yet no longer a false "term missing from the sources".
                    support = {**other, "label": "PARTIAL", "reason": "WRONG_SOURCE_CITED", "missing_terms": [],
                               "suggested_sources": [n], "cited_sources": cited_numbers}
                    break
        out.append({**claim, "support": support})
    summary = {k: sum(1 for c in out if c["support"]["label"] == k) for k in ("SUPPORTED", "ANCHORED", "PARTIAL", "UNSUPPORTED", "UNCHECKED")}
    return out, {**summary, "total": len(out), "method": METHOD, "verified": False}
