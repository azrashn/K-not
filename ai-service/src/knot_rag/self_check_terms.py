"""Anchor words for the self-check: a few terms of the selected materials the student may start from.

Only a hint, chosen by counting words of the indexed text (no model). Nothing is stored.
"""

from __future__ import annotations

import re
from collections import Counter

from knot_rag.claim_check import LIGHT_WORDS
from knot_rag.self_check_norm import is_readable
from knot_rag.text import STOPWORDS, fold, stem

MAX_TERMS = 16
MAX_CHUNKS = 200

_WORD = re.compile(r"[^\W\d_]+(?:-[^\W\d_]+)*")
_ASCII = str.maketrans("çğıöşüâîû", "cgiosuaiu")
# Words that are frequent in course texts but name no concept of the course.
_GENERIC = frozenset("""ornek ornegin durum sekil bolum sayfa slayt ders konu kisim adim tablo sonuc amac bilgi
    deger sayi zaman sira farkli ayni ilk son diger buyuk kucuk hizli yavas daha once sonra olarak icin ile
    gore kadar tum butun her bazi birden fazla yalnizca sadece kullan kullanilir yapilir calisir saglar eder
    olur olan verir alir iner tutar eklenir cikarir donusturur gonderilir gerceklesir cevirir
    islem cikar giren example figure chapter section page slide table used using which that this these with from into when
    then than each some more most other same different first last number value data time order""".split())
# Plural and "-e doğru" endings are cut off the shown word ("kentlere" -> "kent", "fabrikaya" -> "fabrika").
_SUFFIX = re.compile(r"(?<=\w{4})l[ae]r\w*$|(?<=\w{6})y[ae]$")
_VERB_ENDINGS = ("lir", "lur", "nir", "nur", "maktadir", "mektedir", "arak", "erek", "ilan", "ilen", "tir", "dur", "iyle", "uyla")


def _plain(word: str) -> str:
    return fold(word).translate(_ASCII)


def _shown(word: str) -> str:
    """Lower case as the student would write it: `fold` drops the dot difference of Turkish "ı"."""
    if re.search(r"[çğıöşüÇĞİÖŞÜ]", word):
        word = word.replace("I", "ı").replace("İ", "i")
    return word.lower()


def key_terms(texts: list[str], limit: int = MAX_TERMS) -> list[str]:
    """Most frequent content words, acronyms first. Forms of one word count together and the shortest
    written form is shown."""
    counts: Counter[str] = Counter()
    forms: dict[str, str] = {}
    for text in texts:
        if not is_readable(text):
            continue
        for word in _WORD.findall(text):
            plain = _plain(word)
            acronym = word.isupper() and 2 <= len(word) <= 10
            if not acronym and (
                len(plain) < 4 or fold(word) in STOPWORDS or plain in STOPWORDS or plain in _GENERIC
                or fold(word) in LIGHT_WORDS or plain.endswith(_VERB_ENDINGS)
            ):
                continue
            key = stem(plain)
            counts[key] += 1
            shown = word if acronym else _SUFFIX.sub("", _shown(word))
            if key not in forms or len(shown) < len(forms[key]):
                forms[key] = shown
    # an acronym is a term of the course even when a short note names it once
    repeated = [(k, n) for k, n in counts.items() if n >= 2 or forms[k].isupper()]
    repeated.sort(key=lambda kv: (not forms[kv[0]].isupper(), -kv[1], forms[kv[0]]))
    return [forms[k] for k, _ in repeated[:limit]]


def material_terms(index, body) -> dict:
    """{terms} of the selected materials, from what is already indexed (empty when nothing is)."""
    if not body.materials:
        return {"terms": []}
    with index.lock:
        rows = index.collection().get(
            where={"$and": [{"course_id": body.course_id},
                            {"material_id": {"$in": [m.id for m in body.materials]}},
                            {"marker": False}]},
            limit=MAX_CHUNKS,
        )
    return {"terms": key_terms([t for t in rows.get("documents", []) if isinstance(t, str)])}
