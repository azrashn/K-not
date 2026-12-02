"""Deterministic checks for model-written quiz questions (QUIZ_ENGINE=v2).

Pure functions: no model call, no I/O. A draft either becomes a publishable question or raises
QuizCheckError with a stable code; the code is what logs, API responses and the bench count.
The model never proves its own answer here: quotes must occur in the source, answers must be
among the options or in the quote, and calculations are recomputed.
"""

from __future__ import annotations

import ast
import difflib
import hashlib
import math
import operator
import random
import re

from knot_rag.text import content_tokens, fold, has_negation, numbers, stem, stem_in, stem_set, stems_match

# ── failure codes (stable strings; also used by quiz_engine and the backend) ─────────────────
TIMEOUT = "TIMEOUT"
MODEL_UNREACHABLE = "MODEL_UNREACHABLE"
INVALID_JSON = "INVALID_JSON"
SCHEMA_MISMATCH = "SCHEMA_MISMATCH"
QUOTE_NOT_FOUND = "QUOTE_NOT_FOUND"
ANSWER_NOT_IN_OPTIONS = "ANSWER_NOT_IN_OPTIONS"
DUPLICATE_OPTIONS = "DUPLICATE_OPTIONS"
ANSWER_LEAKED = "ANSWER_LEAKED"
ANSWER_NOT_IN_SOURCE = "ANSWER_NOT_IN_SOURCE"
BAD_FORMAT = "BAD_FORMAT"
CALC_MISMATCH = "CALC_MISMATCH"
CALC_DATA_MISSING = "CALC_DATA_MISSING"
DUPLICATE_STEM = "DUPLICATE_STEM"
BUDGET_EXHAUSTED = "BUDGET_EXHAUSTED"
TRUNCATED = "TRUNCATED"  # the output hit the token limit (finish_reason "length")
NOT_SELF_CONTAINED = "NOT_SELF_CONTAINED"  # the stem leans on a sentence the student does not see
DUPLICATE_QUOTE = "DUPLICATE_QUOTE"  # the source sentence already carries another question of the set
SECOND_CORRECT_OPTION = "SECOND_CORRECT_OPTION"  # a wrong option is itself a sentence of the sources
OFF_TOPIC = "OFF_TOPIC"  # the chosen sentence is far from every mention of the requested topic

FAILURE_CODES = (
    TIMEOUT, MODEL_UNREACHABLE, INVALID_JSON, SCHEMA_MISMATCH, QUOTE_NOT_FOUND,
    ANSWER_NOT_IN_OPTIONS, DUPLICATE_OPTIONS, ANSWER_LEAKED, ANSWER_NOT_IN_SOURCE, BAD_FORMAT,
    CALC_MISMATCH, CALC_DATA_MISSING, DUPLICATE_STEM, BUDGET_EXHAUSTED, TRUNCATED, NOT_SELF_CONTAINED,
    DUPLICATE_QUOTE, SECOND_CORRECT_OPTION, OFF_TOPIC,
)
EXPLANATION_MAX = 200
# Long sentence options are easy to tell apart by wording alone and often make a second true option.
MAX_OPTION_WORDS = 8

# Server corrections of an otherwise valid draft. Internal: quiz_engine logs and removes them.
CORRECTIONS_KEY = "_corrections"
COPIED_FALSE_TO_TRUE = "copied_false_to_true"
REPLACED_SECOND_CORRECT = "replaced_second_correct_option_with_spare"
REPLACED_GIVEAWAY = "replaced_giveaway_option_with_spare"
_FRAGMENT = re.compile(r"^\W*\w{1,2}(?:\s*[,;]\s*\w{1,2})+\W*$")  # "C,E", "a; b"
TRUE_COPY_EXPLANATION = {
    "tr": "İfade, kaynaktaki cümleyle birebir aynıdır; bu yüzden doğrudur.",
    "en": "The statement is the source sentence word for word, so it is true.",
}

KINDS = ("MULTIPLE_CHOICE", "TRUE_FALSE", "CLOZE", "SHORT_ANSWER", "OPEN", "MATCHING")
CALCULATION = "CALCULATION"

CLOZE_PREFIX = {"tr": "Kaynakta kullanılan kavramla tamamla:", "en": "Complete with the term used in the source:"}
TRUE_FALSE_OPTIONS = {"tr": ["Doğru", "Yanlış"], "en": ["True", "False"]}


class QuizCheckError(ValueError):
    def __init__(self, code: str, detail: str = ""):
        super().__init__(f"{code}: {detail}" if detail else code)
        self.code = code
        self.detail = detail


# ── text helpers ────────────────────────────────────────────────────────────────────────────
def canonical(s: str) -> str:
    # Operators carry meaning: x+y, x-y and x/y are different answers.
    return re.sub(r"\s*([+*/=<>−-])\s*", r"\1", fold(s)).rstrip(".!?;,")


def _contains_word(container: str, part: str) -> bool:
    return bool(re.search(r"(?<!\w)" + re.escape(part) + r"(?!\w)", container))


def _root(token: str) -> str:
    """Crude Turkish-friendly stem: a prefix that survives suffixes and consonant softening
    (kuyruk → kuyruğu, ağaç → ağacı). Numbers and short tokens stay whole."""
    if token.isdigit() or len(token) <= 3:
        return token
    return token[: max(3, min(5, len(token) - 1))]


def shares_root(answer: str, quote: str) -> bool:
    """At least one meaningful word of the answer has its root in the quote."""
    quote_tokens = content_tokens(quote)
    for token in content_tokens(answer):
        root = _root(token)
        exact = token.isdigit() or len(token) <= 3
        if any(q == token if exact else q.startswith(root) for q in quote_tokens):
            return True
    return False


def _text(draft: dict, key: str, low: int, high: int) -> str:
    value = draft.get(key)
    if not isinstance(value, str):
        raise QuizCheckError(SCHEMA_MISMATCH, f"{key} must be a string")
    value = value.strip()
    if not low <= len(value) <= high:
        raise QuizCheckError(BAD_FORMAT, f"{key} length {len(value)} outside {low}-{high}")
    return value


# ── source quote ────────────────────────────────────────────────────────────────────────────
def find_quote(quote: str, evidence: list[dict]) -> tuple[int, str]:
    """(1-based source index, exact source substring). Only whitespace may differ; every other
    character, digit and operator must be in the source as written."""
    quote = quote.strip().strip("\"'“”‘’«»").strip()
    if len(quote) < 8:
        raise QuizCheckError(BAD_FORMAT, "quote is too short")
    pattern = re.compile(r"\s+".join(re.escape(t) for t in quote.split()))
    for index, item in enumerate(evidence, 1):
        source = item.get("text") if isinstance(item, dict) else None
        if not isinstance(source, str):
            continue
        if quote in source:
            return index, quote
        match = pattern.search(source)
        if match:
            return index, match.group(0)
    raise QuizCheckError(QUOTE_NOT_FOUND, quote[:120])


def _quote(draft: dict, evidence: list[dict]) -> tuple[int, str]:
    return find_quote(_text(draft, "quote", 1, 600), evidence)


def short_explanation(text: str, limit: int = EXPLANATION_MAX) -> str:
    """One sentence, at most `limit` characters: the first sentence, cut at a word if still too long.
    A longer explanation is shortened here rather than costing the question."""
    text = re.sub(r"\s+", " ", text).strip()
    end = re.search(r"[.!?…](?=\s|$)", text)
    # A very short first "sentence" ("Doğru.") is not an explanation on its own; keep reading then.
    sentence = text[: end.end()] if end and end.end() >= 20 else text
    if len(sentence) <= limit:
        return sentence
    cut = sentence[: limit - 1]
    space = cut.rfind(" ")
    return (cut[:space] if space > limit // 2 else cut).rstrip(" ,;:") + "…"


# Explanations about the wording instead of the subject (E2E D5: "'düzgün' teriminin sadece bir kez
# geçtiğini gösterir"). They teach nothing; the draft is repaired.
# Matched on fold(text), where "ı" is already "i". The retest after the merge saw "Cümle 5'te 'yük faktörü'
# terimi sadece bir kez kullanılır": a count with another verb, and a sentence number.
_META_EXPLANATION = re.compile(
    r"(?:\b(?:bir|iki|üç|\d+)\s+(?:kez|kere|defa)\s+(?:geç|kullan|yer\s+al|bulun|tekrarlan)|"
    r"terim(?:i|inin)?\s+(?:cümlede\s+)?(?:geçtiğini|kullanildiğini)|"
    r"\bcümle\s+\d+\s*'?\s*(?:te|de|da|ta)\b|\b\d+\.\s*cümlede\b|"
    r"\bappears?\s+(?:only\s+)?(?:once|twice)|\bthe\s+word\s+\S+\s+(?:occurs|appears)|\bsentence\s+\d+\b)",
    re.IGNORECASE,
)
_DANGLING_END = re.compile(r"(?:,|\b(?:ve|veya|ile|ya da|ama|fakat|ancak|and|or|but))\s*$", re.IGNORECASE)


def _explanation(draft: dict) -> str:
    text = short_explanation(_text(draft, "explanation", 10, 700))
    if _META_EXPLANATION.search(fold(text)):
        raise QuizCheckError(BAD_FORMAT, "the explanation describes the wording, not the subject; explain the fact")
    return text


def _objective(draft: dict) -> str | None:
    value = draft.get("objective")
    if value is None or (isinstance(value, str) and not value.strip()):
        return None
    return _text(draft, "objective", 4, 300)


def _no_options(draft: dict) -> None:
    if draft.get("options") not in (None, []):
        raise QuizCheckError(BAD_FORMAT, "this kind has no options")


# ── per kind ────────────────────────────────────────────────────────────────────────────────
# ── multiple choice: the correct option must not stand out, the question asks one thing ──────────
LONGEST_RATIO = 1.5       # the correct option may not be this many times the longest wrong one …
LONGEST_MIN_GAP = 15      # … while also this many characters longer (short options like years are fine)
_QUESTION_WORD = (r"(?:hangi\w*|ne|neyi|neye|neden|nerede|nereye|nereden|ne\s+zaman|kim|kimin|kimi|kime|"
                  r"kimden|kimler\w*|kaç|kaçta|kaçıncı|nasıl|"
                  r"which|what|when|who|whom|whose|where|why|how)")
# Two questions joined into one: "hangi dönemde ve hangi kuruluşta", "ne zaman ve kim tarafından".
_DOUBLE_QUESTION = re.compile(rf"(?<!\w){_QUESTION_WORD}(?!\w).*?(?<!\w)(?:ve|and)\s+{_QUESTION_WORD}(?!\w)")


# A digit or a number word: "one RTT" is a number as much as "2RTT".
_NUMBER_LIKE = re.compile(r"\d|(?<!\w)(?:one|two|three|four|five|six|seven|eight|nine|ten|twice|half|"
                          r"bir|iki|üç|dört|beş|altı|yedi|sekiz|dokuz|on|yarı)(?!\w)", re.IGNORECASE)
# A word broken by a PDF font that maps the "ti"/"tt" ligatures to other characters: "connec&on",
# "ac@on", "semanOcs", "na1onal", "9me", "h#p", "liFle".
_BROKEN_WORD = re.compile(r"[a-z][&@#)][a-z]|[a-z][OF][a-z]{2}|[a-z][19][a-z]{2}|(?<![\w.])[19][a-z]{2,}")


def check_readable(question: str, options: list[str]) -> None:
    """BAD_FORMAT when the question or an option holds a word the PDF extraction broke."""
    for text in [question, *options]:
        if _BROKEN_WORD.search(text):
            raise QuizCheckError(BAD_FORMAT, "a word is broken by the PDF text extraction; use another sentence "
                                             "or write the word correctly")


def check_option_balance(question: str, correct: str, wrong: list[str]) -> None:
    """BAD_FORMAT when the question asks two things, when the correct option is clearly the longest, or
    when only the correct option holds a number (a year, an amount): a student could guess it unread."""
    if _DOUBLE_QUESTION.search(_lower_tr(question)):
        raise QuizCheckError(BAD_FORMAT, "the question asks two things at once; ask exactly one")
    longest_wrong = max(len(o) for o in wrong)
    if len(correct) > LONGEST_RATIO * longest_wrong and len(correct) - longest_wrong >= LONGEST_MIN_GAP:
        raise QuizCheckError(BAD_FORMAT, "the correct option is clearly the longest; make the options alike")
    has_digit = _NUMBER_LIKE
    if has_digit.search(correct) and sum(1 for o in wrong if not has_digit.search(o)) >= 2:
        raise QuizCheckError(BAD_FORMAT, "only the correct option holds a number or year; "
                                         "wrong options must be the same type of answer")


# Sentence ends, or a blank line. A single line break inside a sentence is a PDF wrap and is joined first.
_SENTENCE_END = re.compile(r"(?<=[.!?])\s+|\n{2,}")
_WRAP = re.compile(r"(?<!\n)\n(?!\n)")


def stated_in_sources(option: str, evidence: list[dict]) -> bool:
    """True when one source sentence already says everything the option says: every content word of the
    option is in that sentence, with the same polarity and no number the sentence lacks. A small model
    takes such sentences as "wrong" options, and the question then has two right answers (retest after
    the E2E merge: "α = n / m" and "O(1 + α)" both offered as wrong, both true). A good distractor
    changes at least one concept, so it keeps a word the sentence does not have."""
    terms = [stem(t) for t in dict.fromkeys(content_tokens(option)) if not t.replace(".", "").isdigit()]
    if len(terms) < 3:
        return False
    option_numbers, negated = set(numbers(option)), has_negation(option)
    for item in evidence:
        text = item.get("text") if isinstance(item, dict) else None
        if not isinstance(text, str):
            continue
        for sentence in _SENTENCE_END.split(_WRAP.sub(" ", text)):
            words = stem_set(sentence)
            if (all(stem_in(t, words) for t in terms) and has_negation(sentence) == negated
                    and option_numbers <= set(numbers(sentence))
                    and _complexities(option) <= _complexities(sentence)):
                return True
    return False


# Words that join the items of a list: "A, B ve C", "A veya B", "A ya da B", "A and B".
_LIST_JOINERS = frozenset({",", ";", "ve", "veya", "yahut", "ya", "da", "de", "and", "or"})
_LIST_TOKEN = re.compile(r"\w+|[,;]")


# A hyphen, hyphen sign or soft hyphen inside a word: "önbelle-ekler" is read as one word.
_INNER_HYPHEN = re.compile(r"(?<=\w)[\-\u2010\u00ad](?=\w)")


def _same_word(a: str, b: str) -> bool:
    """Same word up to its suffix, or the same word misspelt on purpose ("önbelle-ekler" for "önbellekler")."""
    if stems_match(stem(a), stem(b)):
        return True
    return min(len(a), len(b)) >= 6 and difflib.SequenceMatcher(None, a, b).ratio() >= 0.85


def _spans(phrase: str, tokens: list[str]) -> list[tuple[int, int]]:
    words = re.findall(r"\w+", _INNER_HYPHEN.sub("", fold(phrase)))
    if not words:
        return []
    return [(i, i + len(words)) for i in range(len(tokens) - len(words) + 1)
            if all(_same_word(w, t) for w, t in zip(words, tokens[i:i + len(words)]))]


# Items of a list may themselves have a few words: "sözlükler, önbellekler ve küme veri yapıları".
_LIST_ITEM_WORDS = 3


def _only_list_items(between: list[str]) -> bool:
    """The tokens between two options are joiners, or other short items separated by joiners
    (", önbellekler ve"): the two options are items of the same list."""
    if not between or between[0] not in _LIST_JOINERS or between[-1] not in _LIST_JOINERS:
        return False
    run = 0
    for token in between:
        run = 0 if token in _LIST_JOINERS else run + 1
        if run > _LIST_ITEM_WORDS:
            return False
    return True


def listed_with(correct: str, wrong: str, quote: str) -> bool:
    """The quote lists the wrong option in the same list as the correct one ("Karesel sondalama ve
    çift karma bu sorunu azaltır", "sözlükler, önbellekler ve küme"): both answer the question, so the
    wrong option is a second right answer. Short options escape stated_in_sources, so they are checked here."""
    tokens = _LIST_TOKEN.findall(fold(quote))
    for a_start, a_end in _spans(correct, tokens):
        for b_start, b_end in _spans(wrong, tokens):
            between = tokens[a_end:b_start] if a_end <= b_start else tokens[b_end:a_start]
            if _only_list_items(between):
                return True
    return False


# Computer Networks retest: "What is the domain name of the server?" → www.someSchool.edu. A slide's example
# address or file name teaches nothing about the concept it illustrates, so it is not an answer.
_EXAMPLE_ADDRESS = re.compile(
    r"://|^www\.|^[\w-]+(?:\.[\w-]+)*\.(?:com|edu|org|net|gov|io|fr|de|uk|tr)$"
    r"|^[\w.~-]*/[\w./~-]*\.(?:html?|index|jpe?g|png|gif|txt|php|js|css|pdf)$", re.IGNORECASE)
_EDGE_PUNCT = "\"'`“”‘’„«»,;"


def example_address(option: str) -> bool:
    return bool(_EXAMPLE_ADDRESS.search(option.strip()))


def clean_option(option: str) -> str:
    """Strips quote marks and commas a PDF line left at the edges ('10 jpeg images”,' → '10 jpeg images')."""
    return option.strip().strip(_EDGE_PUNCT).strip()


def check_multiple_choice(draft: dict, evidence: list[dict], seed: str | None = None) -> dict:
    question = _text(draft, "question", 10, 600)
    options = draft.get("options")
    if not isinstance(options, list) or any(not isinstance(o, str) for o in options):
        raise QuizCheckError(SCHEMA_MISMATCH, "options must be a list of strings")
    options = [clean_option(o) for o in options]
    if len(options) != 4 or any(not 1 <= len(o) <= 180 for o in options):
        raise QuizCheckError(BAD_FORMAT, "exactly four options of 1-180 characters required")
    keys = [canonical(o) for o in options]
    if len(set(keys)) != 4 or not all(keys):
        raise QuizCheckError(DUPLICATE_OPTIONS, " | ".join(options))
    check_readable(question, options)
    if len({math_key(o) for o in options}) != 4:
        raise QuizCheckError(DUPLICATE_OPTIONS, "two options are the same expression: " + " | ".join(options))
    if any(len(o.split()) > MAX_OPTION_WORDS for o in options):
        raise QuizCheckError(BAD_FORMAT, f"options must be short answers of at most {MAX_OPTION_WORDS} words; "
                                         "ask a specific question whose answer is a term, a name or a number")
    if max(map(len, options)) > 4 * max(4, min(map(len, options))):
        raise QuizCheckError(BAD_FORMAT, "option lengths are conspicuously unbalanced")
    answer = clean_option(_text(draft, "answer", 1, 180))  # cleaned like the options
    hits = [i for i, k in enumerate(keys) if k == canonical(answer)]
    if len(hits) != 1:
        raise QuizCheckError(ANSWER_NOT_IN_OPTIONS, answer[:120])
    correct = options[hits[0]]
    if example_address(correct):
        raise QuizCheckError(BAD_FORMAT, "the answer is an example address or file name from a slide; ask about "
                                         "the concept it illustrates, not the example")
    check_option_balance(question, correct, [o for i, o in enumerate(options) if i != hits[0]])
    if len(keys[hits[0]]) >= 4 and (_contains_word(canonical(question), keys[hits[0]])
                                     or _named_in(correct, question)):
        raise QuizCheckError(ANSWER_LEAKED, correct[:120])
    source_index, quote = _quote(draft, evidence)
    if not shares_root(correct, quote):
        raise QuizCheckError(ANSWER_NOT_IN_SOURCE, correct[:120])
    corrections = []
    spares = [clean_option(s) for s in draft.get("spare_options") or [] if isinstance(s, str) and clean_option(s)]
    for i, wrong in enumerate(options):
        if i == hits[0]:
            continue
        if not _also_true(correct, wrong, quote, evidence):
            # A wrong option the question itself names ("Which protocol's algorithms does QUIC use?" — QUIC)
            # or a fragment like "C,E" gives itself away; a spare one replaces it when there is one.
            giveaway = _contains_word(canonical(question), canonical(wrong)) or bool(_FRAGMENT.search(wrong))
            usable = [s for s in spares if len(s.split()) <= MAX_OPTION_WORDS and canonical(s)
                      and canonical(s) not in {canonical(o) for o in options}
                      and not _contains_word(canonical(question), canonical(s)) and not _FRAGMENT.search(s)
                      and not _also_true(correct, s, quote, evidence)]
            if giveaway and usable:
                spares.remove(usable[0])
                options[i] = usable[0]
                corrections.append(REPLACED_GIVEAWAY)
            continue
        # A wrong option that is also true is replaced by a spare one rather than losing the question.
        keys = [canonical(o) for o in options]
        spare = next((s for s in spares if len(s) <= 180 and len(s.split()) <= MAX_OPTION_WORDS
                      and canonical(s) and canonical(s) not in keys
                      and not _contains_word(canonical(question), canonical(s))
                      and not _also_true(correct, s, quote, evidence)), None)
        if spare is None:
            raise QuizCheckError(SECOND_CORRECT_OPTION, wrong[:120])
        spares.remove(spare)
        options[i] = spare
        corrections.append(REPLACED_SECOND_CORRECT)
    if corrections:
        if max(map(len, options)) > 4 * max(4, min(map(len, options))):
            raise QuizCheckError(BAD_FORMAT, "option lengths are conspicuously unbalanced")
        check_option_balance(question, correct, [o for i, o in enumerate(options) if i != hits[0]])
    explanation = _explanation(draft)
    # Small models favour one letter; the server decides the position, reproducibly.
    order = list(range(4))
    random.Random(seed if seed is not None else hashlib.sha256(question.encode()).hexdigest()).shuffle(order)
    shuffled = [options[i] for i in order]
    result = {
        "kind": "MULTIPLE_CHOICE", "question": question, "options": shuffled,
        "expected": str(order.index(hits[0])), "quote": quote, "source_index": source_index,
        "explanation": explanation, "objective": _objective(draft),
    }
    if corrections:
        result[CORRECTIONS_KEY] = corrections
    return result


def math_key(option: str) -> str:
    """The same expression however it is written: "O(1 + α)", "O(α + 1)" and "1 + α" give one key.
    A big-O wrapper is dropped, spaces removed, the terms of a plain sum sorted. Words stay as they are."""
    text = re.sub(r"\s+", "", option)
    inner = re.fullmatch(r"[OΘΩoθω]\((.+)\)", text)
    if inner:
        text = inner.group(1)
    if "+" in text and re.fullmatch(r"[\w.α-ωΑ-Ω^*/]+(?:\+[\w.α-ωΑ-Ω^*/]+)+", text):
        text = "+".join(sorted(text.split("+")))
    return canonical(text) or text


def _named_in(answer: str, question: str) -> bool:
    """Every word of the answer stands in the question with only a suffix added ("Hangisi yük faktörüne
    eşittir?" for "yük faktörü"): the question gives the answer away."""
    words = content_tokens(answer)
    asked = stem_set(question)
    return bool(words) and all(stem_in(stem(w), asked) for w in words)


def _also_true(correct: str, wrong: str, quote: str, evidence: list[dict]) -> bool:
    return stated_in_sources(wrong, evidence) or listed_with(correct, wrong, quote)


# "O(n)", "Θ(n log n)": the letter must start a word, so "foo(x)" is not a complexity.
_BIG_O = re.compile(r"(?<!\w)[OΘΩoθω]\s*\(([^()]{1,30})\)")


def _complexities(text: str) -> set[str]:
    """Asymptotic notations written the same way regardless of spacing: "O( n log n )" -> "O(nlogn)"."""
    return {"O(" + re.sub(r"\s+", "", m.group(1)).lower() + ")" for m in _BIG_O.finditer(text)}


def check_true_key(statement: str, quote: str) -> None:
    """A "true" key must not contradict its own source sentence (E2E K1: "O(1)" keyed true over a quote
    saying "O(n)"). Numbers and complexity notations of the statement must be in the quote, and the
    statement must not flip the quote's polarity."""
    extra = sorted(numbers(statement) - numbers(quote))
    if extra:
        raise QuizCheckError(ANSWER_NOT_IN_SOURCE, "true statement has numbers the source lacks: " + ", ".join(extra))
    bigo = sorted(_complexities(statement) - _complexities(quote))
    if bigo:
        raise QuizCheckError(ANSWER_NOT_IN_SOURCE, "true statement has a complexity the source lacks: " + ", ".join(bigo))
    if has_negation(statement) != has_negation(quote):
        raise QuizCheckError(ANSWER_NOT_IN_SOURCE, "true statement flips the polarity of the source sentence")


def check_true_false(draft: dict, evidence: list[dict], language: str = "tr") -> dict:
    statement = _text(draft, "statement", 10, 400)
    is_true = draft.get("is_true")
    if type(is_true) is not bool:
        raise QuizCheckError(SCHEMA_MISMATCH, "is_true must be a boolean")
    source_index, quote = _quote(draft, evidence)
    corrections = []
    explanation = _explanation(draft)
    if not is_true and canonical(statement) == canonical(quote):
        # The whole source sentence, word for word: it is true whatever the model said. The model's
        # explanation argued "false", so the server writes one that matches the key.
        is_true = True
        corrections.append(COPIED_FALSE_TO_TRUE)
        explanation = TRUE_COPY_EXPLANATION[language]
    elif not is_true and canonical(statement) in canonical(quote):
        # Only part of the sentence: cutting words can change the meaning, so neither key is safe.
        raise QuizCheckError(BAD_FORMAT, "a false statement cannot be copied from the source")
    if is_true:
        check_true_key(statement, quote)
    result = {
        "kind": "TRUE_FALSE", "question": statement, "options": list(TRUE_FALSE_OPTIONS[language]),
        "expected": "0" if is_true else "1", "quote": quote, "source_index": source_index,
        "explanation": explanation, "objective": _objective(draft),
    }
    if corrections:
        result[CORRECTIONS_KEY] = corrections
    return result


def check_cloze(draft: dict, evidence: list[dict], language: str = "tr") -> dict:
    """The model picks the term; the server writes the blank, so the format cannot be wrong."""
    _no_options(draft)
    source_index, quote = _quote(draft, evidence)
    answer = _text(draft, "answer", 1, 80)
    if not content_tokens(answer):
        raise QuizCheckError(BAD_FORMAT, "the blank must hide a meaningful term")
    if len(answer) > 0.6 * len(quote):
        raise QuizCheckError(BAD_FORMAT, "the blank hides most of the sentence")
    if _DANGLING_END.search(quote):
        raise QuizCheckError(BAD_FORMAT, "the sentence is cut off; choose a complete sentence")
    # Case-insensitive: a small model often writes "Transport" where the source has "transport". The key
    # then uses the source's own spelling.
    found = list(re.finditer(r"(?<!\w)" + re.escape(answer) + r"(?!\w)", quote, re.IGNORECASE))
    if not found:
        raise QuizCheckError(ANSWER_NOT_IN_SOURCE, answer[:120])
    if len(found) > 1:
        raise QuizCheckError(BAD_FORMAT, "the term occurs more than once in the quote")
    m = found[0]
    question = CLOZE_PREFIX[language] + "\n" + quote[: m.start()] + "_____" + quote[m.end():]
    return {
        "kind": "CLOZE", "question": question, "options": [], "expected": m.group(0), "quote": quote,
        "source_index": source_index, "explanation": _explanation(draft), "objective": _objective(draft),
    }


MATCHING_PAIRS = 4
MATCHING_CANDIDATES = 6
# Slide bullets (§, •, ▪ …) in front of a sentence are layout, not part of what the student reads.
_BULLET = re.compile(r"^[^\w(\"'“‘]+")
MATCHING_PREFIX = {"tr": "Her cümledeki boşluğu, kaynakta kullanılan terimle eşleştir.",
                   "en": "Match each sentence's blank with the term the source uses."}


def _blank(term: str, quote: str) -> re.Match | None:
    found = list(re.finditer(r"(?<!\w)" + re.escape(term) + r"(?!\w)", quote, re.IGNORECASE))
    return found[0] if len(found) == 1 else None


# A matching sentence must be whole: a slide bullet cut at the line end ("buffering equal to",
# "RTT (say") cannot be read on its own.
_CUT_OFF = re.compile(r"\b(?:to|of|the|a|an|with|for|by|from|in|on|at|as|than|that|is|are|bir|için|gibi|olan)\s*$",
                      re.IGNORECASE)


def whole_sentence(quote: str) -> bool:
    text = quote.strip()
    balanced = all(text.count(a) == text.count(b) for a, b in ("()", "[]", "“”"))
    return balanced and not _DANGLING_END.search(text) and not _CUT_OFF.search(text)


def _match_pair(quote: str, term: str) -> tuple[str, re.Match]:
    """One sentence/term pair on its own: a real term, a whole sentence, the term once and not most of it."""
    if not canonical(term) or not content_tokens(term) or len(term.split()) > 4:
        raise QuizCheckError(BAD_FORMAT, "each term is a meaningful term of 1-4 words")
    if not whole_sentence(quote):
        raise QuizCheckError(BAD_FORMAT, "a sentence is cut off; choose complete sentences")
    m = _blank(term, quote)
    if m is None:
        raise QuizCheckError(ANSWER_NOT_IN_SOURCE, f"the term must occur exactly once in its sentence: {term[:60]}")
    if len(m.group(0)) > 0.6 * len(quote):
        raise QuizCheckError(BAD_FORMAT, "a blank hides most of its sentence")
    return quote, m


def _gap(quote: str, m: re.Match) -> str:
    return canonical(quote[: m.start()] + " " + quote[m.end():])


def _occurs(term: str, text: str) -> bool:
    return bool(re.search(r"(?<!\w)" + re.escape(term) + r"(?!\w)", text, re.IGNORECASE))


def check_matching(draft: dict, evidence: list[dict], language: str = "tr", seed: str | None = None) -> dict:
    """Four source sentences, each with one term blanked by the server; the student matches the blanks
    with the terms. Every pair is a copy of the source, so the key cannot be the model's invention:
    a term occurs exactly once in its own sentence and never in the other three.

    The model may offer up to MATCHING_CANDIDATES pairs; the first four that fit together are kept, so
    one repeated sentence or term does not cost the whole question."""
    pairs = draft.get("pairs")
    if (not isinstance(pairs, list) or not MATCHING_PAIRS <= len(pairs) <= MATCHING_CANDIDATES
            or any(not isinstance(x, dict) for x in pairs)):
        raise QuizCheckError(SCHEMA_MISMATCH, f"pairs must be a list of {MATCHING_PAIRS}-{MATCHING_CANDIDATES} objects")
    chosen: list[tuple[int, str, str, re.Match]] = []
    first_error: QuizCheckError | None = None
    for pair in pairs:
        try:
            index, quote = _quote(pair, evidence)
            quote = _BULLET.sub("", quote)
            term = clean_option(_text(pair, "term", 1, 60))
            if chosen and index != chosen[0][0]:
                raise QuizCheckError(BAD_FORMAT, "all four sentences must come from the same source")
            if any(canonical(quote) == canonical(q) for _, q, _, _ in chosen):
                raise QuizCheckError(DUPLICATE_OPTIONS, "choose four different sentences")
            folded = canonical(term)
            if any(canonical(t) == folded for _, _, t, _ in chosen):
                raise QuizCheckError(DUPLICATE_OPTIONS, "the four terms must be different: " + term)
            if any(folded and (folded in canonical(t) or canonical(t) in folded) for _, _, t, _ in chosen):
                # "reliable" / "unreliable": both fit "_____ transport", the student cannot tell which is which.
                raise QuizCheckError(SECOND_CORRECT_OPTION, "one term is part of another: " + term)
            quote, m = _match_pair(quote, term)
            if any(_occurs(term, q) or _occurs(t, quote) for _, q, t, _ in chosen):
                raise QuizCheckError(SECOND_CORRECT_OPTION, f"the term also fits another sentence: {term[:60]}")
            if any(_gap(quote, m) == _gap(q, n) for _, q, _, n in chosen):
                # "reliable transport between …" / "unreliable data transfer between …": once blanked, the
                # two prompts read the same and either term fits either blank.
                raise QuizCheckError(SECOND_CORRECT_OPTION, "two sentences are the same once blanked")
        except QuizCheckError as error:
            first_error = first_error or error
            continue
        chosen.append((index, quote, term, m))
        if len(chosen) == MATCHING_PAIRS:
            break
    if len(chosen) < MATCHING_PAIRS:
        raise first_error or QuizCheckError(BAD_FORMAT, f"{MATCHING_PAIRS} usable pairs are needed")
    quotes = [quote for _, quote, _, _ in chosen]
    prompts = [re.sub(r"\s+", " ", quote[: m.start()] + "_____" + quote[m.end():]).strip() for _, quote, _, m in chosen]
    keys = [m.group(0) for _, _, _, m in chosen]
    order = list(range(MATCHING_PAIRS))
    random.Random(seed if seed is not None else hashlib.sha256("|".join(quotes).encode()).hexdigest()).shuffle(order)
    options = [keys[i] for i in order]
    expected = ",".join(str(order.index(i)) for i in range(MATCHING_PAIRS))
    return {
        "kind": "MATCHING", "question": MATCHING_PREFIX[language], "prompts": prompts, "options": options,
        "expected": expected, "quote": quotes[0], "quotes": quotes, "source_index": chosen[0][0],
        "explanation": _explanation(draft), "objective": _objective(draft),
    }


# A stem that points at answer choices it does not have ("Aşağıdakilerden hangisi …?" on an open question
# leaves the student with nothing to choose from).
_POINTS_AT_OPTIONS = re.compile(
    r"aşağıdaki(?:ler)?(?:den)?\s+(?:hangisi|hangileri|hangi)(?!\w)|şıklardan|seçeneklerden|"
    r"which\s+of\s+the\s+following|one\s+of\s+the\s+following|(?:choose|select)\s+(?:the\s+)?(?:correct|best)"
)


def check_no_option_reference(question: str) -> None:
    """BAD_FORMAT when a question without options asks the student to pick among options."""
    if _POINTS_AT_OPTIONS.search(_lower_tr(question)):
        raise QuizCheckError(BAD_FORMAT, "the question asks to choose among options it does not have")


def check_short_answer(draft: dict, evidence: list[dict]) -> dict:
    _no_options(draft)
    question = _text(draft, "question", 10, 600)
    check_no_option_reference(question)
    answer = _text(draft, "answer", 1, 180)
    source_index, quote = _quote(draft, evidence)
    if canonical(answer) not in canonical(quote):
        raise QuizCheckError(ANSWER_NOT_IN_SOURCE, answer[:120])
    if len(canonical(answer)) >= 4 and _contains_word(canonical(question), canonical(answer)):
        raise QuizCheckError(ANSWER_LEAKED, answer[:120])
    return {
        "kind": "SHORT_ANSWER", "question": question, "options": [], "expected": answer, "quote": quote,
        "source_index": source_index, "explanation": _explanation(draft), "objective": _objective(draft),
    }


def _lower_tr(text: str) -> str:
    return text.replace("I", "ı").replace("İ", "i").lower()


# An instruction in the imperative: açıklayınız, yazın, karşılaştırınız, örnek veriniz, explain …
_DIRECTIVE = re.compile(
    r"(?<!\w)(?:açıkla|yaz|karşılaştır|tartış|değerlendir|belirt|tanımla|örnekle|göster|yorumla|özetle|"
    r"listele|sırala|anlat|incele|tasarla|öner|ver|çiz|gerekçelendir|ilişkilendir|açıklayarak|kanıtla)"
    r"(?:ınız|iniz|unuz|ünüz|yınız|yiniz|yunuz|yünüz|ın|in|un|ün|yın|yin)(?!\w)"
    r"|(?<!\w)(?:explain|describe|compare|discuss|justify|outline|summari[sz]e|evaluate|why|how)(?!\w)"
)


def is_question_or_instruction(text: str) -> bool:
    """Ends with a question mark, or gives an instruction (Açıklayınız, Karşılaştırınız …)."""
    stripped = text.strip().rstrip("\"'”’)» ")
    return stripped.endswith(("?", "？")) or bool(_DIRECTIVE.search(_lower_tr(text)))


def check_open(draft: dict, evidence: list[dict]) -> dict:
    _no_options(draft)
    if isinstance(draft.get("answer"), str) and draft["answer"].strip():
        raise QuizCheckError(BAD_FORMAT, "open questions have no answer key")
    question = _text(draft, "question", 10, 600)
    check_no_option_reference(question)
    if not is_question_or_instruction(question):
        raise QuizCheckError(BAD_FORMAT, "an open question must end with ? or give an instruction "
                                         "such as Açıklayınız; this is a plain statement")
    source_index, quote = _quote(draft, evidence)
    return {
        "kind": "OPEN", "question": question, "options": [], "expected": "", "quote": quote,
        "source_index": source_index, "explanation": _explanation(draft), "objective": _objective(draft),
    }


# ── calculation ─────────────────────────────────────────────────────────────────────────────
_OPS = {
    ast.Add: operator.add, ast.Sub: operator.sub, ast.Mult: operator.mul,
    ast.Div: operator.truediv, ast.Pow: operator.pow, ast.Mod: operator.mod,
}
_UNARY = {ast.USub: operator.neg, ast.UAdd: operator.pos}
_NUMBER = re.compile(r"(?<![\w.,])\d+(?:[.,]\d+)?(?![\w])")
# Turkish: "1.000" and "25.000.000" group thousands with dots (exactly three digits per group);
# the comma is the decimal mark ("3,5" = 3.5, "12.345,6" = 12345.6). A dot that is not followed
# by exactly three-digit groups ("1.5") stays a decimal point.
_TR_THOUSANDS = r"\d{1,3}(?:\.\d{3})+(?:,\d+)?"
_NUMBER_TR = re.compile(r"(?<![\w.,])(?:" + _TR_THOUSANDS + r"(?![\w]|[.,]\d)|\d+(?:[.,]\d+)?(?![\w]))")
# Constants a worked solution may introduce without the question stating them (halves, percent).
_FREE_CONSTANTS = {0.0, 1.0, 2.0, 100.0}


def _to_float(token: str, language: str) -> float:
    if language == "tr" and re.fullmatch(_TR_THOUSANDS, token):
        token = token.replace(".", "")
    return float(token.replace(",", "."))


def _normalize_expression(expression: str, language: str = "en") -> str:
    s = expression.replace("×", "*").replace("·", "*").replace("÷", "/").replace("−", "-").replace("^", "**")
    if language == "tr":
        s = _NUMBER_TR.sub(lambda m: repr(_to_float(m.group(0), "tr")), s)
    return re.sub(r"(?<=\d),(?=\d)", ".", s)


def safe_eval(expression: str, language: str = "en") -> float:
    """Arithmetic only: numbers, + - * / % ** and parentheses. Names, calls and attributes are
    rejected; exponents and magnitudes are bounded so a draft cannot stall the service."""
    if not isinstance(expression, str) or not 1 <= len(expression) <= 160:
        raise QuizCheckError(BAD_FORMAT, "expression must be 1-160 characters")
    try:
        tree = ast.parse(_normalize_expression(expression, language), mode="eval")
    except SyntaxError as exc:
        raise QuizCheckError(BAD_FORMAT, "expression is not arithmetic") from exc

    def walk(node):
        if isinstance(node, ast.Expression):
            return walk(node.body)
        if isinstance(node, ast.Constant) and type(node.value) in (int, float):
            return float(node.value)
        if isinstance(node, ast.UnaryOp) and type(node.op) in _UNARY:
            return _UNARY[type(node.op)](walk(node.operand))
        if isinstance(node, ast.BinOp) and type(node.op) in _OPS:
            left, right = walk(node.left), walk(node.right)
            if isinstance(node.op, ast.Pow) and (abs(right) > 10 or abs(left) > 1e6):
                raise QuizCheckError(BAD_FORMAT, "exponent out of range")
            try:
                value = _OPS[type(node.op)](left, right)
            except ZeroDivisionError as exc:
                raise QuizCheckError(BAD_FORMAT, "division by zero") from exc
            if isinstance(value, complex) or not math.isfinite(value) or abs(value) > 1e15:
                raise QuizCheckError(BAD_FORMAT, "result out of range")
            return value
        raise QuizCheckError(BAD_FORMAT, "only numbers and arithmetic operators are allowed")

    return walk(tree)


def _number_tokens(text: str, language: str) -> list[str]:
    return (_NUMBER_TR if language == "tr" else _NUMBER).findall(text)


def _numbers(text: str, language: str = "en") -> list[float]:
    return [_to_float(n, language) for n in _number_tokens(text, language)]


def _decimals(token: str, language: str) -> int:
    mark = "," if language == "tr" and re.fullmatch(_TR_THOUSANDS, token) else "[.,]"
    parts = re.split(mark, token)
    return len(parts[-1]) if len(parts) > 1 else 0


def _format_number(value: float, language: str = "en") -> str:
    """Expected answers are written the way a student of that language types them."""
    rounded = round(value, 6)
    text = str(int(rounded)) if rounded == int(rounded) else f"{rounded:f}".rstrip("0")
    return text.replace(".", ",") if language == "tr" else text


def check_calculation(draft: dict, evidence: list[dict], language: str = "tr") -> dict:
    """SHORT_ANSWER + variant CALCULATION: the server recomputes the answer from the expression,
    and every number the expression uses must be given in the question."""
    _no_options(draft)
    question = _text(draft, "question", 10, 600)
    expression = _text(draft, "expression", 1, 160)
    answer_text = _text(draft, "answer", 1, 60)
    value = safe_eval(expression, language)
    given = _numbers(question, language)
    missing = [n for n in _numbers(expression, language)
               if n not in _FREE_CONSTANTS and not any(math.isclose(n, g) for g in given)]
    if missing:
        raise QuizCheckError(CALC_DATA_MISSING, ", ".join(_format_number(n, language) for n in missing))
    stated = _numbers(answer_text, language)
    if len(stated) != 1:
        raise QuizCheckError(BAD_FORMAT, "answer must state exactly one number")
    # A rounded answer is right when it matches the exact result to the decimals it states.
    decimals = _decimals(_number_tokens(answer_text, language)[0], language)
    tolerance = 0.5 * 10 ** -decimals + 1e-9 if decimals else 1e-9 * max(1.0, abs(value))
    if abs(stated[0] - value) > tolerance:
        raise QuizCheckError(CALC_MISMATCH, f"{answer_text} != {_format_number(value, language)}")
    source_index, quote = _quote(draft, evidence)
    return {
        "kind": "SHORT_ANSWER", "variant": CALCULATION, "question": question, "options": [],
        "expected": _format_number(stated[0], language), "quote": quote, "source_index": source_index,
        "explanation": _explanation(draft), "objective": _objective(draft),
        "solution_expression": expression,
    }


# ── Turkish roots (the backend's exam-style.ts rule, plus verbs) ───────────────────────────────
# Words are compared after fold() (ı → i), so the suffixes are folded too. Two words share a root when
# their sets of possible stems meet: bellek / belleği, sürecinde / sürecinin.
_NOUN_SUFFIXES = sorted({fold(s) for s in (
    "lerinin larının lerini larını lerine larına lerden lardan lerin ların lerde larda leri ları sinin sının "
    "sunun sünün inin ının unun ünün sini sını sunu sünü sine sına suna süne ler lar nin nın nun nün den dan "
    "ten tan yla yle nde nda de da te ta in ın un ün si sı su sü yi yı yu yü ye ya la le i ı u ü e a"
).split()}, key=len, reverse=True)
# Verb endings: infinitive, "let's", present, past, future, ability, necessity, polite imperative.
_VERB_SUFFIXES = sorted({fold(s) for s in (
    "abilir ebilir abilmek ebilmek acak ecek malı meli mak mek alım elim ıyor iyor uyor üyor mış miş muş "
    "müş ınız iniz unuz ünüz dı di du dü tı ti tu tü"
).split()}, key=len, reverse=True)
ROOT_MIN = 4       # a noun stem shorter than this is not compared (dizi / dizin stay apart)
VERB_ROOT_MIN = 2  # aç-alım / aç-mak: allowed only when BOTH words end in a verb ending
_SOFTENED = {"ğ": "k", "c": "ç", "b": "p", "d": "t"}


def _stems(word: str, suffixes: list[str], minimum: int) -> set[str]:
    out = set()
    for suffix in suffixes:
        if word.endswith(suffix) and len(word) - len(suffix) >= minimum:
            stem = word[: -len(suffix)]
            out.add(stem)
            if stem[-1] in _SOFTENED:
                out.add(stem[:-1] + _SOFTENED[stem[-1]])
    return out


def _is_verb(word: str) -> bool:
    return any(word.endswith(s) and len(word) - len(s) >= VERB_ROOT_MIN for s in _VERB_SUFFIXES)


def same_root(a: str, b: str) -> bool:
    """True when two words are inflections of one word (case and ı/i ignored)."""
    a, b = fold(a), fold(b)
    if a == b:
        return True
    forms_a = {a} | _stems(a, _NOUN_SUFFIXES, ROOT_MIN)
    forms_b = {b} | _stems(b, _NOUN_SUFFIXES, ROOT_MIN)
    if forms_a & forms_b:
        return True
    if _is_verb(a) and _is_verb(b):
        return bool(_stems(a, _VERB_SUFFIXES, VERB_ROOT_MIN) & _stems(b, _VERB_SUFFIXES, VERB_ROOT_MIN))
    return False


# ── repeat avoidance (the backend's repeat guard uses the same rule) ─────────────────────────────
_STEM_STOP = frozenset(fold(w) for w in
                       "ve ile bir bu için olan olarak gibi the and of is are a an to in ne nedir hangi".split())


def _stem_words(text: str) -> list[str]:
    cleaned = re.sub(r"[^\w\s]", " ", fold(text))
    return list(dict.fromkeys(w for w in cleaned.split() if len(w) > 2 and w not in _STEM_STOP))


def is_duplicate_stem(stem: str, existing: list[str]) -> bool:
    """Most content words shared with an earlier stem, a word counting as shared when the other stem
    has a word of the same root (order, punctuation and Turkish suffixes ignored)."""
    mine = _stem_words(stem)
    if not mine:
        return False
    for other in existing:
        theirs = _stem_words(other)
        if not theirs:
            continue
        shared = sum(1 for w in mine if any(same_root(w, t) for t in theirs))
        union = len(mine) + len(theirs) - shared
        if shared / min(len(mine), len(theirs)) >= 0.7 or shared / union >= 0.5:
            return True
    return False


def is_used_quote(quote: str, used: list[str] | None) -> bool:
    """The sentence is one an earlier question of the same exam or quiz already rests on."""
    key = canonical(quote)
    return bool(key) and any(canonical(u) == key for u in used or [])


# ── self-contained stems ────────────────────────────────────────────────────────────────────
# Openings that point back to a sentence the student never sees ("Bu yöntem…", "Ardından…").
# "O" counts only as a word ("O, …" / "O yapı"), so "O(n log n)" is fine.
_DANGLING_OPENING = re.compile(
    r"^(?:bu|şu|o|bunlar|şunlar|onlar|bunun|şunun|onun|bunu|şunu|onu|buna|şuna|ona|bundan|ondan|bunda|onda|"
    r"burada|orada|böyle|şöyle|öyle|daha\s+sonra|sonra|ardından|böylece|dolayısıyla|ayrıca|bununla|"
    r"this|that|these|those|it|they|then|thus|therefore|afterwards)(?=[\s,;:.!?]|$)"
)


def check_self_contained(text: str) -> None:
    """NOT_SELF_CONTAINED when the stem starts by pointing at an earlier sentence."""
    start = re.sub(r"^[\s\"'“‘«(\[]+", "", text)
    match = _DANGLING_OPENING.match(_lower_tr(start))
    if match:
        raise QuizCheckError(NOT_SELF_CONTAINED, f"starts with \"{start[: match.end()]}\"")


# ── dispatcher ──────────────────────────────────────────────────────────────────────────────
def check_question(kind: str, draft, evidence: list[dict], *, variant: str | None = None,
                   language: str = "tr", seed: str | None = None,
                   existing_stems: list[str] | None = None, used_quotes: list[str] | None = None) -> dict:
    if not isinstance(draft, dict):
        raise QuizCheckError(SCHEMA_MISMATCH, "question must be a JSON object")
    if kind not in KINDS:
        raise QuizCheckError(SCHEMA_MISMATCH, f"unknown kind {kind}")
    if variant == CALCULATION:
        if kind != "SHORT_ANSWER":
            raise QuizCheckError(SCHEMA_MISMATCH, "calculation is a SHORT_ANSWER variant")
        result = check_calculation(draft, evidence, language)
    elif variant is not None:
        raise QuizCheckError(SCHEMA_MISMATCH, f"unknown variant {variant}")
    elif kind == "MULTIPLE_CHOICE":
        result = check_multiple_choice(draft, evidence, seed)
    elif kind == "TRUE_FALSE":
        result = check_true_false(draft, evidence, language)
    elif kind == "CLOZE":
        result = check_cloze(draft, evidence, language)
    elif kind == "MATCHING":
        result = check_matching(draft, evidence, language, seed)
    elif kind == "SHORT_ANSWER":
        result = check_short_answer(draft, evidence)
    else:
        result = check_open(draft, evidence)
    if kind not in ("CLOZE", "MATCHING"):  # these stems are source sentences, written by the server
        check_self_contained(result["question"])
    # A matching stem is the same instruction every time; its sentences are checked as quotes below.
    if kind != "MATCHING" and existing_stems and is_duplicate_stem(result["question"], existing_stems):
        raise QuizCheckError(DUPLICATE_STEM, result["question"][:120])
    if any(is_used_quote(q, used_quotes) for q in result.get("quotes") or [result["quote"]]):
        raise QuizCheckError(DUPLICATE_QUOTE, "the chosen sentence is already used by another question")
    return result
