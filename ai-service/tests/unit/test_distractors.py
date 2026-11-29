"""Wrong options from the course's own terms (distractors.py) and how the engine plugs into checking."""

import pytest

from knot_rag import distractors as dg
from knot_rag import quiz_checks as qc
from knot_rag.quiz_engine import with_course_distractors

NOTES = ("Zincirleme yönteminde aynı indekse düşen anahtarlar bağlı bir listede tutulur. "
         "Açık adresleme yönteminde tüm elemanlar tablonun kendisinde saklanır. Doğrusal sondalamada "
         "çakışma olduğunda bir sonraki boş hücre aranır; bu yaklaşım birincil kümelenmeye yol açar. "
         "Yük faktörü belirli bir eşiği aştığında tablo büyütülür.")


def test_terms_are_noun_phrases_of_the_text():
    found = [t.lower() for t in dg.terms([NOTES])]
    for term in ["zincirleme", "açık adresleme", "doğrusal sondalamada", "yük faktörü", "birincil kümelenmeye"]:
        assert term in found
    # Not a term: a verb form, a cut phrase with a case ending inside, a short word.
    for junk in ["tutulur", "sondalamada çakışma", "aranır", "bir", "doğrusal"]:
        assert junk not in found


def test_forms_drop_a_case_ending():
    assert "Doğrusal sondalama" in dg.forms("Doğrusal sondalamada")
    assert dg.forms("Zincirleme") == ["Zincirleme"]


@pytest.mark.parametrize("quote, answer, found", [
    ("Zincirleme yönteminde anahtarlar\nlistede tutulur.", "zincirleme", "Zincirleme"),
    ("Anahtarlar zincirlemede tutulur.", "zincirleme", "zincirlemede"),
    ("Anahtarlar listede tutulur.", "zincirleme", None),
])
def test_answer_span(quote, answer, found):
    span = dg.answer_span(quote.replace("\n", " "), answer)
    assert (quote.replace("\n", " ")[span[0]:span[1]] if span else None) == found


def test_turned_off_or_another_language_has_no_engine(monkeypatch):
    monkeypatch.setenv("QUIZ_DISTRACTORS", "off")
    assert dg.engine("tr") is None
    monkeypatch.setenv("QUIZ_DISTRACTORS", "mlm")
    assert dg.engine("en") is None
    assert isinstance(dg.engine("tr"), dg.MaskedLMDistractors)


def test_a_missing_model_gives_no_candidates_instead_of_an_error():
    engine = dg.MaskedLMDistractors("knot-test/no-such-model-anywhere")
    engine._failed = True  # as after a failed load; never touches the network in tests
    assert engine.candidates("Zincirleme yönteminde anahtarlar listede tutulur.", "Zincirleme", [NOTES]) == []


def test_numbers_and_long_answers_are_left_to_the_question_model():
    engine = dg.MaskedLMDistractors()
    engine._failed = True
    assert engine.candidates("Tablo 2 katına çıkar.", "2 katına", [NOTES]) == []
    assert engine.candidates("a b c d e.", "a b c d", [NOTES]) == []


class FakeEngine:
    def __init__(self, found):
        self.found = found

    def candidates(self, quote, answer, texts, k=4, question=""):
        self.question = question
        return list(self.found)


QUOTE = "Karesel sondalama ve çift karma bu sorunu azaltır."
SOURCES = [{"source": 1, "text": NOTES + " " + QUOTE}]


def draft(options, spares=()):
    return {"question": "Hangisi kümelenme sorununu azaltır?", "options": options, "answer": "karesel sondalama",
            "quote": QUOTE, "spare_options": list(spares),
            "explanation": "Karesel sondalama adımları büyüterek kümelenmeyi azaltır."}


def test_course_terms_come_before_the_models_spares():
    out = with_course_distractors(draft(["karesel sondalama", "çift karma", "doğrusal sondalama", "zincirleme"],
                                        ["model spare"]), FakeEngine(["açık adresleme"]), SOURCES)
    assert out["spare_options"] == ["açık adresleme", "model spare"]
    result = qc.check_question("MULTIPLE_CHOICE", out, [{"text": QUOTE}])
    assert "çift karma" not in result["options"] and "açık adresleme" in result["options"]


def test_an_invented_wrong_option_is_replaced_by_a_course_term():
    out = with_course_distractors(draft(["karesel sondalama", "önbelle-ekler", "doğrusal sondalama", "dört katına"]),
                                  FakeEngine(["açık adresleme", "zincirleme"]), SOURCES)
    assert out["options"] == ["karesel sondalama", "açık adresleme", "doğrusal sondalama", "dört katına"]
    assert out["spare_options"] == ["zincirleme"]


def test_the_engine_sees_the_question_so_its_words_are_not_offered():
    engine = FakeEngine(["açık adresleme"])
    with_course_distractors(draft(["karesel sondalama", "çift karma", "x", "y"]), engine, SOURCES)
    assert engine.question == "Hangisi kümelenme sorununu azaltır?"


def test_without_an_engine_the_draft_is_unchanged():
    d = draft(["karesel sondalama", "x", "y", "z"])
    assert with_course_distractors(d, None, SOURCES) is d
    assert with_course_distractors(d, FakeEngine([]), SOURCES) is d


@pytest.mark.parametrize("option", ["kaçınılmazdır", "indekslerine", "anahtarları aynı", "düzgün dağıtır",
                                    "hızlı hesaplanır", "arama başarısız olur"])
def test_verb_forms_and_cut_pieces_are_not_options(option):
    assert not dg.usable_option(option)


@pytest.mark.parametrize("option", ["zincirleme", "yük faktörü", "tablo boyutu", "sözlükler", "iki katına",
                                    "doğrusal sondalama", "yeniden boyutlandırma", "metinler", "ikili arama ağacı"])
def test_concepts_are_options(option):
    assert dg.usable_option(option)


def test_a_verb_form_wrong_option_is_replaced_by_a_course_term():
    out = with_course_distractors(draft(["karesel sondalama", "kaçınılmazdır", "doğrusal sondalama", "zincirleme"]),
                                  FakeEngine(["açık adresleme"]), SOURCES)
    assert out["options"][1] == "açık adresleme"


def test_an_answer_named_in_the_question_with_a_suffix_is_a_leak():
    d = {"question": "Aşağıdakilerden hangisi yük faktörüne eşittir?",
         "options": ["yük faktörü", "tablo boyutu", "anahtar sayısı", "zincirleme"], "answer": "yük faktörü",
         "quote": "Yük faktörü α = n / m olarak tanımlanır.", "explanation": "Yük faktörü n / m oranıdır."}
    with pytest.raises(qc.QuizCheckError) as exc:
        qc.check_question("MULTIPLE_CHOICE", d, [{"text": d["quote"]}])
    assert exc.value.code == qc.ANSWER_LEAKED
