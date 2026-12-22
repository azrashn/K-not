"""Text as Piper should read it. espeak skips or spells math symbols, so "x(0) = 1" is read as
"x(0) eşittir 1". Only symbols change, never the content; [mm:ss] source labels are not read."""

from __future__ import annotations

import re

from knot_rag.tts.terms_tr import respell

_WORDS = {
    "tr": {
        "=": "eşittir", "+": "artı", "-": "eksi", "*": "çarpı", "/": "bölü", "≠": "eşit değildir",
        "≤": "küçük eşittir", "≥": "büyük eşittir", "<": "küçüktür", ">": "büyüktür", "⇒": "ise",
        "^2": "kare", "^3": "küp", "^": "üssü",
    },
    "en": {
        "=": "equals", "+": "plus", "-": "minus", "*": "times", "/": "divided by", "≠": "is not equal to",
        "≤": "is at most", "≥": "is at least", "<": "is less than", ">": "is greater than", "⇒": "so",
        "^2": "squared", "^3": "cubed", "^": "to the power of",
    },
}

_REF = re.compile(r"\[\d{1,2}:\d{2}(?::\d{2})?\]|\[\d{1,2}\]")
_OPERAND = r"[\w)\]²³]"
_SIGNS = {
    "tr": {"√": "karekök", "∞": "sonsuz", "∈": "elemanıdır", "≈": "yaklaşık", "prime": "üssü", "prime2": "iki üssü"},
    "en": {"√": "square root of", "∞": "infinity", "∈": "in", "≈": "is about", "prime": "prime", "prime2": "double prime"},
}
# Turkish letter names; "o" is a word of its own, "a", "e", "u" are already said right.
_LETTERS = {
    "b": "be", "c": "ce", "d": "de", "f": "fe", "g": "ge", "h": "he", "j": "je", "k": "ke", "l": "le",
    "m": "me", "n": "ne", "p": "pe", "q": "kü", "r": "re", "s": "se", "t": "te", "v": "ve", "w": "çift ve",
    "x": "iks", "y": "ye", "z": "ze",
}


_SUBSCRIPT = str.maketrans("ₐₑₕₖₙₜₓ", "aehkntx")
_VAR = r"[a-zA-Zₐₑₕₖₙₜₓ]"
_ARROW = r"\s*(?:→|->)\s*"
_POINT = r"(-?(?:\d+(?:\.\d+)?|[a-zA-Z]\b|∞))"


def _limits(t: str, lang: str) -> str:
    """"limₕ→0" → "limit, h 0 değerine giderken,"; an arrow between a variable and a point is read the
    same way (not as "ise", which is for implications)."""
    def going(m: re.Match, lead: str) -> str:
        var, point = m[1].translate(_SUBSCRIPT), m[2]
        if lang == "en":
            return f"{'the limit as ' if lead else ''}{var} approaches {point}{',' if lead else ''}"
        return f"{lead}{var} {point} değerine giderken{',' if lead else ''}"

    t = re.sub(rf"\blim[\s_]*\{{?({_VAR}){_ARROW}{_POINT}\}}?", lambda m: " " + going(m, "limit, ") + " ", t)
    return re.sub(rf"(?<![^\W\d_])([a-zA-Z]){_ARROW}{_POINT}", lambda m: going(m, ""), t)


def _math(t: str, signs: dict[str, str]) -> str:
    """f'(x) → "f üssü x", (a,b) → "a, b", √ and ∞ by name."""
    t = re.sub(r"(?<![^\W\d_])([a-zA-Z])\s*(?:''|″|’’)(?=\s*\()", rf"\1 {signs['prime2']} ", t)
    t = re.sub(r"(?<![^\W\d_])([a-zA-Z])\s*(?:['’′](?=\s*\()|′)", rf"\1 {signs['prime']} ", t)
    t = re.sub(r"(?<![^\W\d_])([a-zA-Z])(\s(?:%s|%s))?\s*\(([^()]{1,30})\)" % (signs["prime"], signs["prime2"]),
               # "f(a)" said in one breath sounds like one word ("faa"): a pause before a vowel.
               lambda m: f"{m[1]}{m[2] or ''}{',' if not m[2] and signs['prime'] == 'üssü' and m[3][:1] in 'ae' else ''} {m[3]} ", t)
    end = r"-?(?:\d+(?:\.\d+)?|[a-zA-Z]|∞)"
    t = re.sub(rf"[(\[\]]\s*({end})\s*[,;]\s*\+?({end})\s*[)\]\[]", r" \1, \2 ", t)
    for sign in ("√", "∞", "∈", "≈"):
        t = t.replace(sign, f" {signs[sign]} ")
    return re.sub(r"\s+([,.;:!?])", r"\1", t)


def speakable(text: str, lang: str | None) -> str:
    words = _WORDS["en" if lang == "en" else "tr"]
    t = _limits(_REF.sub("", text).replace("\u2011", "-"), "en" if lang == "en" else "tr")
    # "4x" is "4 times x" said as "4 iks"; "x-4" is a subtraction.
    t = re.sub(r"(?<=\d)([xyz])(?![a-zA-Z])", r" \1", t)
    t = re.sub(r"(?<![^\W\d_])([xyz])\s*[-−]\s*(?=\d|[a-h](?![\w’']))", rf"\1 {words['-']} ", t)
    t = re.sub(r"(?<=[\])])\s*/\s*(?=[\w(\[])", f" {words['/']} ", t)
    t = _math(t, _SIGNS["en" if lang == "en" else "tr"])
    t = t.replace("−", "-").replace("×", "*").replace("·", "*").replace("=>", "⇒").replace("→", "⇒")
    t = t.replace("<=", "≤").replace(">=", "≥").replace("!=", "≠")
    t = t.replace("²", "^2").replace("³", "^3")
    t = re.sub(r"\^\{?2\}?(?!\d)", f" {words['^2']} ", t)
    t = re.sub(r"\^\{?3\}?(?!\d)", f" {words['^3']} ", t)
    t = re.sub(r"\^\{?(\w+)\}?", lambda m: f" {words['^']} {m.group(1)} ", t)
    for op in ("≠", "≤", "≥", "⇒", "="):
        t = t.replace(op, f" {words[op]} ")
    # < and > only between two terms ("->" or a lone bracket stays).
    t = re.sub(rf"(?<={_OPERAND})\s*([<>])\s*(?=[\w(-])", lambda m: f" {words[m.group(1)]} ", t)
    # + and * between terms; "/" only between numbers or single letters ("ve/veya" stays).
    t = re.sub(rf"(?<={_OPERAND})\s*\+\s*(?=[\w(])", f" {words['+']} ", t)
    t = re.sub(rf"(?<={_OPERAND})\s*\*\s*(?=[\w(])", f" {words['*']} ", t)
    t = re.sub(r"(?<=\b\w)\s*/\s*(?=\w\b)|(?<=\d)\s*/\s*(?=\d)", f" {words['/']} ", t)
    # minus: "a - b" (spaced) or a sign before a number / variable ("-4", "= -x"); hyphenated words stay.
    t = re.sub(r"(?<=\s)-\s+(?=[\w(])", f"{words['-']} ", t)
    t = re.sub(r"(?:(?<=^)|(?<=[\s(=,]))-(?=[\d(]|[a-zA-Z]\b)", f"{words['-']} ", t)
    t = re.sub(r"(?<=\d)\s*-\s*(?=\d)", f" {words['-']} ", t)
    if lang != "en":
        t = respell(t)   # English terms are said the English way
        # A lone letter in Turkish text is a variable: say its name.
        t = re.sub(r"(?<![\w'’])([b-df-hj-np-tv-zB-DF-HJ-NP-TV-Z])(?![\w])", lambda m: _LETTERS[m[1].lower()], t)
    return re.sub(r"\s{2,}", " ", t).strip()
