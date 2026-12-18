"""Wrong options for multiple-choice questions, chosen from the course's own terms by a Turkish masked
language model (BERTurk), instead of being invented by the small model that writes the question.

Method after DisGeM (Çavuşoğlu et al., "DisGeM: Distractor Generation for Multiple Choice Questions with
Span Masking", Findings of EMNLP 2024, https://github.com/obss/disgem, Apache-2.0): two stages, candidate
generation and candidate selection, with a pre-trained masked language model and no training. No DisGeM
code is copied; this is our own implementation of the idea, adapted to Turkish:

1. Candidates are terms of the course text itself (1-3 word noun phrases), not words the model invents,
   so a wrong option is always a real concept of the same material ("doğrusal sondalama", "yük faktörü").
2. Candidates near the answer in meaning are kept (cosine of BERTurk's mean hidden states), the answer
   itself and anything from the answer's own sentence left out.
3. Each candidate (and its forms without a case suffix) is put into the answer's place in the source
   sentence; the masked language model scores how well it fits there (mean pseudo-log-likelihood of its
   tokens). The best-fitting candidates are the plausible wrong options.

The checks of quiz_checks still decide: a candidate the sources state as true is never used.

Model: dbmdz/bert-base-turkish-cased (MIT), about 440 MB, downloaded once on first use.
QUIZ_DISTRACTORS=off turns this off; then only the question model's own options are used.
"""

from __future__ import annotations

import logging
import os
import re
import threading
import time

log = logging.getLogger(__name__)

DEFAULT_MODEL = "dbmdz/bert-base-turkish-cased"
CANDIDATES_PER_QUESTION = 4
SIMILAR_KEEP = 20          # candidates scored in the sentence, picked by meaning first
SAME_AS_ANSWER = 0.95      # cosine above this is the answer in other words
MAX_TERMS = 400
MEANING_WEIGHT = 3.0       # how much closeness in meaning adds to the fit in the sentence (log-prob units)
MEANING_MODEL = "sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2"  # the retrieval default

_STOP = frozenset("""
ve veya ile bir bu şu o da de ki için gibi en çok daha her tüm olarak olur ancak aksi halde nedenle burada
iki üç sonra önce kadar göre ise ya hem ne mi mı mu mü değil var yok olan olduğu olduğunda aynı farklı
the a an and or of to in on for is are be as by with that this it
""".split())
# Case and possessive endings a noun phrase's last word may carry in the text ("sondalamada", "tablosunda").
_SUFFIXES = sorted("nda nde da de ta te ndan nden dan den tan ten nın nin nun nün ın in un ün yı yi yu yü "
                   "ya ye sı si su sü".split(), key=len, reverse=True)
# A word that ends like a verb or a verb form ("tutulur", "yapılmalıdır", "aştığında", "düşmesidir").
_VERB_END = re.compile(r"(?:[dt][ıiuü]r|m[ae]l[ıi]d[ıi]r|d[ıiuü][ğk][ıiuü]nda|m[ae]s[ıi]d[ıi]r|[ae]r[ae]k|"
                       r"[ıiuü]r|[ae]r|m[ae]k|d[ıiuü]|t[ıiuü]|y[ae]n|[ıiuü]p|[ıiuü]nc[ae])$")
# "TCP", "NAT", "IPv6": a protocol or system name. It is answered only by another one.
_ACRONYM = re.compile(r"(?<!\w)[A-ZÇĞİÖŞÜ]{2,6}(?:v\d)?(?!\w)")
_ADJECTIVE_END = ("sal", "sel", "lı", "li", "lu", "lü", "sız", "siz", "suz", "süz")
_SEGMENT = re.compile(r"[.,;:!?()\[\]{}\n=/\"“”'’]+")
_WORD = re.compile(r"[^\W\d_]+")


def _lower(text: str) -> str:
    return text.replace("İ", "i").replace("I", "ı").lower()


def _upper_first(text: str) -> str:
    head = {"i": "İ", "ı": "I"}.get(text[:1], text[:1].upper())
    return head + text[1:]


# Endings that make a form unusable as an option on its own: genitive ("yapılarının"), plural possessive
# ("anahtarları"), a lone word in the accusative or possessive ("eşiği", "harfleri"). A compound's head may
# keep its possessive ("tablo boyutu").
_OBLIQUE_END = ("nın", "nin", "nun", "nün", "ları", "leri", "ını", "ini", "unu", "ünü")
_LONE_OBLIQUE_END = ("ğı", "ği", "ğu", "ğü", "sı", "si", "su", "sü", "yı", "yi", "yu", "yü", "ını", "ini", "nı", "ni", "nu", "nü")


_CASE_END = ("nda", "nde", "da", "de", "ta", "te", "ndan", "nden", "dan", "den", "tan", "ten", "ya", "ye",
             "yla", "yle", "la", "le", "ına", "ine", "una", "üne", "nına", "nine")


def _bare(form: str) -> bool:
    words = [_lower(w) for w in form.split()]
    if words[-1].endswith(_OBLIQUE_END):
        return False
    if any(words[-1].endswith(e) and len(words[-1]) - len(e) >= 4 for e in _CASE_END):
        return False
    if len(words) > 1:
        return True
    lone = words[-1]
    genitive = lone.endswith(("ın", "in", "un", "ün")) and len(lone) >= 7  # "yöntemin", not "dizin"
    return not genitive and not lone.endswith(_LONE_OBLIQUE_END)


def _inflected(word: str) -> bool:
    w = _lower(word)
    return any(w.endswith(s) and len(w) - len(s) >= 3 for s in (*_SUFFIXES, "ları", "leri", "ını", "ini"))


def terms(texts: list[str]) -> list[str]:
    """Noun-phrase-like terms of the texts, 1-3 words, in order of first appearance."""
    out: dict[str, str] = {}
    for text in texts:
        # An English gloss in parentheses ("(separate chaining)") is not a Turkish option.
        for segment in _SEGMENT.split(re.sub(r"\([^)]*\)", " ", text)):
            words = _WORD.findall(segment)
            for n in (1, 2, 3):
                for i in range(len(words) - n + 1):
                    gram = words[i:i + n]
                    lowered = [_lower(w) for w in gram]
                    if any(w in _STOP for w in lowered) or any(len(w) < 3 for w in gram):
                        continue
                    # A lone adjective ("doğrusal", "karesel", "bağlı") is not a concept to answer with.
                    if n == 1 and (len(gram[0]) < 5 or lowered[0].endswith(_ADJECTIVE_END)):
                        continue
                    # A modifier inside a Turkish noun phrase carries no case ending ("doğrusal sondalama",
                    # not "sondalamada çakışma"); the head is not a verb form.
                    if any(_inflected(w) and not w.endswith(("lı", "li", "lu", "lü", "sal", "sel"))
                           for w in lowered[:-1]):
                        continue
                    # "pencere doğrusal" is a noun cut off from what follows its adjective.
                    if n > 1 and lowered[-1].endswith(("sal", "sel")):
                        continue
                    if _VERB_END.search(lowered[-1]) and len(lowered[-1]) <= 12:
                        continue
                    out.setdefault(" ".join(lowered), " ".join(gram))
                    if len(out) >= MAX_TERMS:
                        return list(out.values())
    return list(out.values())


def is_acronym(text: str) -> bool:
    return bool(_ACRONYM.fullmatch(text.strip()))


def acronyms(texts: list[str]) -> list[str]:
    return list(dict.fromkeys(m for text in texts for m in _ACRONYM.findall(text)))


def forms(term: str) -> list[str]:
    """The term and its forms without a case ending on the last word ("sondalamada" -> "sondalama")."""
    *head, last = term.split()
    out = [term]
    low = _lower(last)
    for suffix in _SUFFIXES:
        if low.endswith(suffix) and len(last) - len(suffix) >= 4:
            form = " ".join([*head, last[: -len(suffix)]])
            if form not in out:
                out.append(form)
    return out


def _stem(word: str) -> str:
    return _lower(word)[:5]


def _with_case(term: str, like: str) -> str:
    """The term written with the first-letter case of `like`."""
    if not term:
        return term
    if is_acronym(term.split()[0]):  # "DHCP ağa" must not become "dHCP ağa"
        return term
    first = _upper_first(term[0]) if like[:1].isupper() else _lower(term[0])
    return first + term[1:]


def answer_span(quote: str, answer: str) -> tuple[int, int] | None:
    """Where the answer stands in the quote, ignoring case, line breaks and a case ending of its own."""
    flat = re.sub(r"\s+", " ", quote)
    target = re.sub(r"\s+", " ", answer.strip())
    if not target:
        return None
    at = _lower(flat).find(_lower(target))
    if at < 0:
        return None
    end = at + len(target)
    while end < len(flat) and flat[end].isalpha():  # "zincirleme" in "zincirlemede"
        end += 1
    if end - (at + len(target)) > 4:
        return None
    return at, end


class MaskedLMDistractors:
    """Lazily loaded BERTurk; every public call is safe: on any error it returns no candidates."""

    def __init__(self, model_name: str = DEFAULT_MODEL):
        self.model_name = model_name
        self._lock = threading.Lock()
        self._loaded = False
        self._failed = False
        self._tok = None
        self._mlm = None
        self._meaning = None  # the multilingual sentence embedder, when installed

    def _load(self) -> bool:
        if self._loaded or self._failed:
            return self._loaded
        with self._lock:
            if self._loaded or self._failed:
                return self._loaded
            try:
                started = time.monotonic()
                from transformers import AutoModelForMaskedLM, AutoTokenizer

                self._tok = AutoTokenizer.from_pretrained(self.model_name)
                self._mlm = AutoModelForMaskedLM.from_pretrained(self.model_name).eval()
                self._meaning = _meaning_model()
                self._loaded = True
                log.info("distractors model=%s loaded seconds=%.1f", self.model_name, time.monotonic() - started)
            except Exception as exc:  # no transformers, no network for the first download, no memory …
                self._failed = True
                log.warning("distractors model=%s unavailable: %s", self.model_name, str(exc)[:200])
        return self._loaded

    def _vectors(self, phrases: list[str]):
        import torch

        if self._meaning is not None:  # far better at "same kind of concept" than BERT's mean hidden state
            return torch.tensor(self._meaning.encode(phrases, normalize_embeddings=True, show_progress_bar=False))
        with torch.no_grad():
            enc = self._tok(phrases, return_tensors="pt", padding=True, truncation=True, max_length=16)
            hidden = self._mlm(**enc, output_hidden_states=True).hidden_states[-1]
            mask = enc["attention_mask"].unsqueeze(-1)
            mean = (hidden * mask).sum(1) / mask.sum(1)
            return torch.nn.functional.normalize(mean, dim=-1)

    def _fit(self, sentence: str, start: int, end: int) -> float:
        """Mean log-probability of the tokens of sentence[start:end], each masked in turn."""
        import torch

        with torch.no_grad():
            enc = self._tok(sentence, return_offsets_mapping=True, return_tensors="pt", truncation=True,
                            max_length=128)
            offsets = enc.pop("offset_mapping")[0].tolist()
            index = [i for i, (a, b) in enumerate(offsets) if b > a and a >= start and b <= end]
            if not index:
                return float("-inf")
            batch = enc["input_ids"].repeat(len(index), 1)
            for row, i in enumerate(index):
                batch[row, i] = self._tok.mask_token_id
            logits = self._mlm(input_ids=batch, attention_mask=enc["attention_mask"].repeat(len(index), 1)).logits
            scores = [torch.log_softmax(logits[row, i], -1)[enc["input_ids"][0, i]].item()
                      for row, i in enumerate(index)]
            return sum(scores) / len(scores)

    def candidates(self, quote: str, answer: str, texts: list[str], k: int = CANDIDATES_PER_QUESTION,
                   question: str = "") -> list[str]:
        """Up to k wrong options for `answer`, best first. Numbers and answers not found in the quote get none.
        No candidate repeats a word of the quote or of the question ("Hangisi çakışmaları azaltır?" never
        gets "çakışma" as an option)."""
        if not answer or re.search(r"\d", answer) or len(answer.split()) > 3:
            return []
        sentence = re.sub(r"\s+", " ", quote)
        span = answer_span(sentence, answer)
        if span is None or not self._load():
            return []
        try:
            started = time.monotonic()
            taken = {_stem(w) for w in _WORD.findall(f"{sentence} {answer} {question}")}
            size = len(answer.split())
            # terms() leaves short words out, so "UDP" would be answered with words like "pencere".
            pool = [t for t in (acronyms(texts) if is_acronym(answer) else terms(texts))
                    if abs(len(t.split()) - size) <= 1 and not any(_stem(w) in taken for w in t.split())]
            if not pool:
                return []
            vectors = self._vectors([answer, *pool])
            similarity = (vectors[1:] @ vectors[0]).tolist()
            near = [t for s, t in sorted(zip(similarity, pool), reverse=True) if s < SAME_AS_ANSWER][:SIMILAR_KEEP]
            start, end = span
            original = sentence[start:end]
            scored = []
            closeness = dict(zip(pool, similarity))
            for term in near:
                options = [term] if is_acronym(term) else [_with_case(x, original) for x in forms(term) if _bare(x)]
                if not options:
                    continue
                fit, form = max(((self._fit(sentence[:start] + f + sentence[end:], start, start + len(f)), f)
                                 for f in options), key=lambda p: p[0])
                # Fits the sentence (a plausible answer) and is the same kind of concept as the answer.
                scored.append((fit + MEANING_WEIGHT * closeness[term], form))
            out, seen = [], set()
            for _, form in sorted(scored, reverse=True):
                stems = {_stem(w) for w in form.split()}
                if stems & seen:  # "zincirleme yöntemi" after "zincirleme": one concept, one option
                    continue
                seen |= stems
                out.append(form if is_acronym(form) else _with_case(form, answer))
                if len(out) == k:
                    break
            log.info("distractors pool=%s scored=%s chosen=%s seconds=%.2f", len(pool), len(near), len(out),
                     time.monotonic() - started)
            return out
        except Exception as exc:
            log.warning("distractors failed: %s", str(exc)[:200])
            return []


def _meaning_model():
    try:
        from sentence_transformers import SentenceTransformer

        return SentenceTransformer(os.environ.get("EMBEDDING_MODEL", "").strip() or MEANING_MODEL)
    except Exception as exc:
        log.info("distractors: no sentence embedder (%s); BERTurk vectors are used", str(exc)[:120])
        return None


def usable_option(option: str) -> bool:
    """A wrong option a student can read as an answer: no verb form ("kaçınılmazdır", "dağıtır") and no
    word cut out of a sentence with its case ending ("indekslerine"). Numbers and short words pass."""
    words = _WORD.findall(option)
    if not words or len(words) > 4:
        return True  # long options are judged by the other checks
    last = _lower(words[-1])
    if last in _STOP or _OPTION_VERB_END.search(last) or (_CONVERB_END.search(last) and last != "düşünce"):
        return False
    return _bare(" ".join(words))


# Verb endings only (not the plural "-ler", not a possessive "-u"): "-dır", "-maz", "-ır/-ar", "-yor".
_OPTION_VERB_END = re.compile(r"(?:[dt][ıiuü]r|m[ae]z|[^l\W][ae]r|[ıiuü]r|yor)$")


_CONVERB_END = re.compile(r"[ıiuü]nc[ae]$")  # "ulaşınca"


_ENGINE: MaskedLMDistractors | None = None
_ENGINE_LOCK = threading.Lock()


def setting() -> str:
    """QUIZ_DISTRACTORS: "mlm" (default) or "off"."""
    return (os.environ.get("QUIZ_DISTRACTORS", "mlm").strip().lower() or "mlm")


def engine(language: str) -> MaskedLMDistractors | None:
    """The shared engine for Turkish questions, or None when it is turned off."""
    global _ENGINE
    if language != "tr" or setting() == "off":
        return None
    with _ENGINE_LOCK:
        if _ENGINE is None:
            _ENGINE = MaskedLMDistractors(os.environ.get("QUIZ_DISTRACTOR_MODEL", "").strip() or DEFAULT_MODEL)
        return _ENGINE
