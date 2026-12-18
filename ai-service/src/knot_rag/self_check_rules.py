"""Rule based contradiction types for the self-check (no model).

Each rule compares the claim with ONE source sentence and answers only when the pattern is unmistakable:
* ANTONYM:    an opposite word in place of the claim's word, everything else the same
              ("increases" / "decreases", "reliable" / "unreliable", "LIFO" / "FIFO", "before" / "after")
* DIRECTION:  the same two roles with sender and receiver swapped ("the client sends to the server" /
              "the server sends to the client")
* COMPARISON: "A is faster than B" against "B is faster than A", or the opposite adjective

A rule that is not sure returns None, and the claim is then judged as before (never a made-up conflict).
Works on both languages; the Turkish side uses the case suffixes (-e/-a target, -den/-dan source).
"""

from __future__ import annotations

import re

from knot_rag.self_check_norm import repair_ocr
from knot_rag.text import fold, has_negation, stem, stem_in, stem_set

_ASCII = str.maketrans("çğıöşüâîûÇĞİÖŞÜ", "cgiosuaiuCGIOSU")


RULE_KINDS = ("ANTONYM", "DIRECTION", "COMPARISON")


def _w(text: str) -> list[str]:
    """Words of the text (ASCII-folded, lower case). Hyphenated terms ("connection-oriented") also appear as
    one word, so that the opposite pairs below can name them."""
    folded = text.translate(_ASCII).lower()
    return re.findall(r"[a-z0-9]+", folded) + re.findall(r"[a-z0-9]+(?:-[a-z0-9]+)+", folded)


# Opposite pairs, English and Turkish, as word stems (prefix match on the folded word).
ANTONYMS: list[tuple[tuple[str, ...], tuple[str, ...]]] = [
    (("increas", "raise", "grow", "artir", "artar", "yukselt"), ("decreas", "reduc", "lower", "shrink", "azal", "dusur", "kucul")),
    (("reliable", "guaranteed", "guvenilir"), ("unreliable", "guvenilmez", "best-effort")),
    (("connectionless", "baglantisiz"), ("connection-oriented", "baglanti odakli")),
    (("synchronous", "senkron"), ("asynchronous", "asenkron")),
    (("static", "statik"), ("dynamic", "dinamik")),
    (("ascending", "artan"), ("descending", "azalan")),
    (("sorted", "ordered", "sirali"), ("unsorted", "unordered", "sirasiz")),
    (("lifo",), ("fifo",)),
    (("push",), ("pop",)),
    (("enqueue",), ("dequeue",)),
    (("before", "once", "onc"), ("after", "sonra")),
    (("first", "ilk"), ("last", "son")),
    (("minimum", "smallest", "least", "en kucuk", "en az"), ("maximum", "largest", "most", "en buyuk", "en fazla")),
    (("fast", "quick", "hizli"), ("slow", "yavas")),
    (("large", "big", "buyuk"), ("small", "kucuk")),
    (("encrypt", "sifrele"), ("decrypt", "sifre coz")),
    (("open", "acik"), ("closed", "kapali")),
    (("input", "giris"), ("output", "cikis")),
    (("left", "sol"), ("right", "sag")),
    (("internal", "ic"), ("external", "dis")),
    (("serial", "seri"), ("parallel", "paralel")),
    (("stateful",), ("stateless",)),
    (("preemptive",), ("non-preemptive", "nonpreemptive")),
    (("directed", "yonlu"), ("undirected", "yonsuz")),
    (("max-heap",), ("min-heap",)),
    (("breadth", "genislik"), ("depth", "derinlik")),
    (("true", "dogru"), ("false", "yanlis")),
    # general vocabulary: not only computing
    (("higher", "yuksek", "greater"), ("lower", "dusuk", "smaller")),
    (("above", "ustunde"), ("below", "altinda")),
    (("inside", "icerde", "icinde"), ("outside", "disarida", "disinda")),
    (("forward", "ileri"), ("backward", "geri")),
    (("positive", "pozitif"), ("negative", "negatif")),
    (("allow", "izin"), ("forbid", "prohibit", "yasakla")),
    (("possible", "mumkun"), ("impossible", "imkansiz")),
    (("early", "erken"), ("late", "gec")),
    (("begin", "start", "basla", "baslar"), ("stop", "finish", "biter", "bitir")),
    (("more", "daha fazla", "cok"), ("fewer", "less", "az")),
    (("legal", "yasal"), ("illegal", "yasadisi")),
    (("win", "kazan"), ("lose", "kaybet")),
    (("rise", "yuksel"), ("fall", "dus")),
    (("expand", "genisle"), ("contract", "daral")),
    (("accept", "kabul"), ("reject", "reddet")),
    (("cause", "neden"), ("effect", "sonuc")),
    (("public", "acik"), ("private", "ozel")),
    (("local", "yerel"), ("global", "kuresel")),
    (("success", "basari"), ("failure", "basarisiz")),
    (("always", "daima", "her zaman"), ("never", "asla", "hicbir zaman")),
]


# Whole words of the pairs, to put damaged slide ligatures back ("Connec8on-oriented") before comparing.
_PAIR_WORDS = {w for left, right in ANTONYMS for group in (left, right) for w in group if " " not in w}


def _hits(words: list[str], stems: tuple[str, ...]) -> list[str]:
    out = []
    for w in words:
        for s in stems:
            if " " in s:
                continue
            if w.startswith(s) and (len(w) - len(s) <= 5):
                out.append(w)
                break
    return out


# Words that only name the KIND of thing ("TCP is a connectionless protocol"): the statement is about TCP and
# its property, so the sentence that says the opposite need not repeat the kind.
_ACRONYM = re.compile(r"(?<![A-Za-z])[A-Z][A-Z0-9]{1,9}(?![A-Za-z])")
_CATEGORY = ("protocol", "protokol", "method", "yontem", "technique", "teknik", "algorithm", "algoritma")


def _category(word: str) -> bool:
    return any(word.startswith(c) and len(word) - len(c) <= 5 for c in _CATEGORY)


def antonym_conflict(claim: str, window: str, min_shared: int = 3) -> dict | None:
    """The claim uses one word of an opposite pair, the sentence the other, and the rest of the claim
    is in the sentence."""
    window = repair_ocr(window, _PAIR_WORDS)
    cw, ww = _w(claim), _w(window)
    if has_negation(claim) != has_negation(window):
        return None
    for left, right in ANTONYMS:
        for a, b in ((left, right), (right, left)):
            in_claim, in_window = _hits(cw, a), _hits(ww, b)
            if not in_claim or not in_window or _hits(ww, a) or _hits(cw, b):
                continue
            hit_parts = {part for hit in in_claim for part in hit.split("-")}  # "connection-oriented" also made "connection", "oriented"
            rest = [t for t in dict.fromkeys(cw) if t not in in_claim and t not in hit_parts and len(t) >= 3
                    and t not in {"the", "and", "that", "with"} and not _category(t)]
            window_stems = {stem(t) for t in ww}
            shared = [t for t in rest if stem(t) in window_stems or stem_in(stem(t), window_stems)]
            # A short claim ("TCP is connectionless") has few other words: then ALL of them must be in the
            # sentence, and the sentence must be one line (size 1 is the caller's choice for short claims).
            needed = min(min_shared, len(rest)) if rest else 0
            if len(rest) < min_shared and _ACRONYM.findall(window) and not set(_ACRONYM.findall(window)) <= set(_ACRONYM.findall(claim)):
                # A short claim rests on its subject alone; a sentence that also names another subject
                # ("TCP vs UDP: connection-oriented …") may say the opposite word about that one.
                continue
            if needed >= 1 and len(shared) >= needed and len(shared) / max(1, len(rest)) >= (0.7 if len(rest) >= min_shared else 1.0):
                return {"kind": "ANTONYM", "claim": [in_claim[0]], "source": [in_window[0]]}
    return None


# ── direction / roles ─────────────────────────────────────────────────────────────────────────
ROLE_WORDS = {
    "client": "client", "istemci": "client", "server": "server", "sunucu": "server",
    "sender": "sender", "gonderici": "sender", "receiver": "receiver", "alici": "receiver",
    "source": "source", "kaynak": "source", "destination": "destination", "hedef": "destination",
    "parent": "parent", "ebeveyn": "parent", "child": "child", "cocuk": "child",
    "producer": "producer", "uretici": "producer", "consumer": "consumer", "tuketici": "consumer",
    "caller": "caller", "callee": "callee", "master": "master", "slave": "slave",
}
_EN_FROM = {"from", "by"}
_EN_TO = {"to", "toward", "towards"}


def _entity(token: str) -> str | None:
    for stem_word, role in ROLE_WORDS.items():
        if token.startswith(stem_word) and len(token) - len(stem_word) <= 6:
            return role
    return None


def _case(token: str) -> str:
    """Turkish case of an entity token: 'dat' (-e/-a/-ye/-ya), 'abl' (-den/-dan/-ten/-tan), else 'nom'."""
    for stem_word in ROLE_WORDS:
        if token.startswith(stem_word):
            tail = token[len(stem_word):]
            if tail in {"e", "a", "ye", "ya", "ne", "na", "ine", "ina"}:
                return "dat"
            if tail in {"den", "dan", "ten", "tan", "nden", "ndan"}:
                return "abl"
    return "nom"


def roles(text: str) -> tuple[str, str] | None:
    """(giver, receiver) of the two role words in the sentence, or None when it is not unmistakable."""
    tokens = _w(text)
    found = [(i, _entity(t), t) for i, t in enumerate(tokens) if _entity(t)]
    distinct = []
    for i, role, t in found:
        if role not in [r for _, r, _ in distinct]:
            distinct.append((i, role, t))
    if len(distinct) != 2:
        return None
    (i1, r1, t1), (i2, r2, t2) = distinct
    between = set(tokens[i1 + 1:i2])
    before = set(tokens[max(0, i1 - 2):i1])
    c1, c2 = _case(t1), _case(t2)
    # Turkish: case suffixes
    if c1 != "nom" or c2 != "nom":
        if c2 == "dat" and c1 != "dat":
            return (r1, r2)
        if c1 == "dat" and c2 != "dat":
            return (r2, r1)
        if c2 == "abl" and c1 != "abl":
            return (r2, r1)
        if c1 == "abl" and c2 != "abl":
            return (r1, r2)
        return None
    # English: "E1 ... to E2" / "E1 ... from E2" / "E1 ... by E2"; "from E1 to E2"
    if between & _EN_FROM:
        return (r2, r1)
    if between & _EN_TO:
        return (r1, r2)
    if before & _EN_FROM and between & _EN_TO:
        return (r1, r2)
    return None


def direction_conflict(claim: str, window: str, min_shared: int = 3) -> dict | None:
    a, b = roles(claim), roles(window)
    if not a or not b or a == b or a != (b[1], b[0]):
        return None
    if has_negation(claim) != has_negation(window):
        return None
    cw = [t for t in dict.fromkeys(_w(claim)) if len(t) >= 3 and not _entity(t)]
    window_stems = {stem(t) for t in _w(window)}
    shared = [t for t in cw if stem_in(stem(t), window_stems)]
    if len(shared) < min_shared or len(shared) / max(1, len(cw)) < 0.7:
        return None
    return {"kind": "DIRECTION", "claim": list(a), "source": list(b)}


# ── comparison ────────────────────────────────────────────────────────────────────────────────
_EN_CMP = re.compile(r"\b([a-z][a-z0-9\-]*)\b(?: is| are)? (?:much |far )?(?:more )?([a-z]+?(?:er)?) than ([a-z][a-z0-9\-]*)", re.IGNORECASE)
_TR_CMP = re.compile(r"\b([a-z0-9]+)'?,? ([a-z0-9]+)'?(?:den|dan|ten|tan) daha ([a-z]+)", re.IGNORECASE)


def _comparison(text: str) -> tuple[str, str, str] | None:
    t = text.translate(_ASCII).lower()
    m = _EN_CMP.search(t)
    if m:
        return (stem(m.group(1)), stem(m.group(3)), m.group(2))
    m = _TR_CMP.search(t)
    if m:
        return (stem(m.group(1)), stem(m.group(2)), m.group(3))
    return None


def comparison_conflict(claim: str, window: str) -> dict | None:
    a, b = _comparison(claim), _comparison(window)
    if not a or not b or has_negation(claim) != has_negation(window):
        return None
    same_adj = a[2][:4] == b[2][:4]
    opposite = any((_hits([a[2]], l) and _hits([b[2]], r)) or (_hits([a[2]], r) and _hits([b[2]], l)) for l, r in ANTONYMS)
    if same_adj and (a[0], a[1]) == (b[1], b[0]):
        return {"kind": "COMPARISON", "claim": [a[0], a[1]], "source": [b[0], b[1]]}
    if opposite and (a[0], a[1]) == (b[0], b[1]):
        return {"kind": "COMPARISON", "claim": [a[2]], "source": [b[2]]}
    return None


def direction_confirmed(claim: str, units: list[str]) -> bool:
    """Does any source unit state the claim's direction? Same giver and receiver as the claim, and at
    least one more word of the claim in that unit (the verb or the thing sent)."""
    wanted = roles(claim)
    if not wanted:
        return True  # the claim states no direction
    words = [t for t in dict.fromkeys(_w(claim)) if len(t) >= 3 and not _entity(t) and t not in {"the", "and", "that", "with", "from"}]
    stems = {stem(t) for t in words}
    for unit in units:
        if roles(unit) == wanted:
            unit_stems = {stem(t) for t in _w(unit)}
            if any(stem_in(x, unit_stems) for x in stems):
                return True
    return False


# ── serving order ─────────────────────────────────────────────────────────────────────────────
# "ilk giren ilk çıkar" against "son giren ilk çıkar": the words are the same, so a word match cannot see it.
_ORDER = re.compile(r"\b(ilk|son) giren (?:\w+ )?(ilk|son) cik|\b(first|last)[ -]in[ ,-]+(first|last)[ -]out")


def _order(text: str) -> tuple[str, str] | None:
    found = _ORDER.findall(text.translate(_ASCII).lower())
    pairs = {tuple({"first": "ilk", "last": "son"}.get(w, w) for w in m if w) for m in found}
    return next(iter(pairs)) if len(pairs) == 1 else None


def order_conflict(claim: str, window: str) -> dict | None:
    a, b = _order(claim), _order(window)
    if not a or not b or a == b or has_negation(claim) or has_negation(window):
        return None
    words = _w(claim)
    # both sentences must be about the same thing: the claim's first word (the subject) is in the source
    if not words or stem(words[0])[:4] not in {stem(t)[:4] for t in _w(window)}:
        return None
    # an opposite-wording conflict: reported with the kind the backend and the page already know
    return {"kind": "ANTONYM", "claim": [" ".join(a)], "source": [" ".join(b)]}


def order_of_another_thing(claim: str, window: str) -> bool:
    """The claim states a serving order and the window never names its subject: a page about the queue
    must not confirm what the student says about the stack."""
    words = _w(claim)
    return bool(_order(claim) and words) and stem(words[0])[:4] not in {stem(t)[:4] for t in _w(window)}


# ── one property of a named thing ─────────────────────────────────────────────────────────────
_NOT_AFTER = r"\w* (?:degil\w*|olmayan)"


def property_conflict(claim: str, window: str) -> dict | None:
    """"UDP güvenilir bir protokoldür" against "UDP güvenilir değildir", and "TCP güvenilir olmayan …"
    against "TCP güvenilir bir protokoldür". Only for a named subject (acronym) with ONE property."""
    subject = {a.lower() for a in _ACRONYM.findall(claim)}
    if not subject or {a.lower() for a in _ACRONYM.findall(window)} != subject:
        return None
    folded_claim = claim.translate(_ASCII).lower()
    folded = window.translate(_ASCII).lower()
    skip = subject | {"bir", "olmayan", "degil", "degildir"}
    props = [t for t in _w(claim) if t not in skip and len(t) >= 4 and not _category(t)]
    if len(props) != 1:
        return None
    prop = re.escape(props[0])
    claim_denies = bool(re.search(prop + _NOT_AFTER, folded_claim))
    source_denies = bool(re.search(r"\b" + prop + _NOT_AFTER, folded))
    if claim_denies:
        conflict = bool(re.search(r"\b" + prop, folded)) and not source_denies and not has_negation(window)
    else:
        conflict = source_denies and not has_negation(claim)
    if not conflict:
        return None
    return {"kind": "NEGATION", "claim_negated": claim_denies, "source_negated": source_denies}


def rule_conflict(claim: str, window: str, size: int) -> dict | None:
    """First clear rule-based contradiction of the claim with this source window, or None."""
    if size == 1:
        return (order_conflict(claim, window) or property_conflict(claim, window) or direction_conflict(claim, window)
                or comparison_conflict(claim, window) or antonym_conflict(claim, window))
    if size in (2, 3):
        return antonym_conflict(claim, window)
    return None
