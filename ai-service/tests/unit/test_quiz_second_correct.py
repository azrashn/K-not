"""Retest after the E2E merge: a wrong option that the sources state is a second right answer, and an
explanation about where or how often a word occurs teaches nothing."""

import pytest

from knot_rag import quiz_checks as qc
from knot_rag.quiz_checks import QuizCheckError, check_question, stated_in_sources

HASH = ("Zincirleme yönteminde aynı indekse düşen anahtarlar bağlı bir listede tutulur. "
        "Yük faktörü α = n / m olarak tanımlanır; burada n eleman sayısı, m\ntablo boyutudur. "
        "Zincirlemede ortalama arama maliyeti O(1 + α) olur.")
EVIDENCE = [{"text": HASH}]
QUOTE = "Zincirleme yönteminde aynı indekse düşen anahtarlar bağlı bir listede tutulur."


def mc(options, answer):
    return {"question": "Zincirleme yönteminde aynı indekse düşen anahtarlar nerede tutulur?",
            "options": options, "answer": answer, "quote": QUOTE,
            "explanation": "Zincirlemede çakışan anahtarlar bir bağlı listede birlikte durur."}


def test_a_wrong_option_the_source_states_is_refused():
    draft = mc(["Bağlı bir listede tutulur", "Zincirlemede ortalama arama maliyeti O(1 + α) olur",
                "Ayrı bir yığında tutulur", "Tablonun başına yazılır"], "Bağlı bir listede tutulur")
    with pytest.raises(QuizCheckError) as exc:
        check_question("MULTIPLE_CHOICE", draft, EVIDENCE)
    assert exc.value.code == qc.SECOND_CORRECT_OPTION


def test_sentence_long_options_are_refused():
    draft = mc(["Bağlı bir listede tutulur", "Yük faktörü α = n / m olarak tanımlanır ve n eleman sayısıdır",
                "Ayrı bir yığında tutulur", "Tablonun başına yazılır"], "Bağlı bir listede tutulur")
    with pytest.raises(QuizCheckError) as exc:
        check_question("MULTIPLE_CHOICE", draft, EVIDENCE)
    assert exc.value.code == qc.BAD_FORMAT
    assert "at most 8 words" in str(exc.value)


def test_distractors_that_change_a_concept_pass():
    draft = mc(["Bağlı bir listede tutulur", "Ayrı bir yığında tutulur", "Sıralı bir dizide tutulur",
                "İkili arama ağacında tutulur"], "Bağlı bir listede tutulur")
    assert check_question("MULTIPLE_CHOICE", draft, EVIDENCE)["kind"] == "MULTIPLE_CHOICE"


@pytest.mark.parametrize("option, stated", [
    ("Yük faktörü α = n / m olarak tanımlanır ve n eleman sayısıdır", True),   # wrapped line joined
    ("Zincirlemede ortalama arama maliyeti O(1 + α) olur", True),
    ("Zincirlemede ortalama arama maliyeti O(n) olur", False),                 # number the source lacks
    ("Zincirlemede ortalama arama maliyeti O(1 + α) olmaz", False),            # flipped polarity
    ("Yük faktörü tablo boyutuna eşittir", False),                             # changed relation
    ("Bağlı liste", False),                                                    # too short to judge
])
def test_stated_in_sources(option, stated):
    assert stated_in_sources(option, EVIDENCE) is stated


@pytest.mark.parametrize("explanation", [
    "Cümle 5'te 'yük faktörü' terimi sadece bir kez kullanılır ve performansı etkiler.",
    "Bu terim metinde iki kez yer alır.",
    "3. cümlede geçen kavram budur.",
])
def test_explanations_about_the_wording_are_refused(explanation):
    with pytest.raises(QuizCheckError) as exc:
        qc._explanation({"explanation": explanation})
    assert exc.value.code == qc.BAD_FORMAT


def test_an_explanation_about_the_subject_passes():
    assert qc._explanation({"explanation": "Yük faktörü, eleman sayısının tablo boyutuna oranıdır."})


@pytest.mark.parametrize("correct, wrong, quote, listed", [
    # E2E retest: both items of the list answer "Hangisi çakışmayı azaltır?"
    ("karesel sondalama", "çift karma", "Karesel sondalama ve çift karma bu sorunu azaltır.", True),
    ("sözlükler", "önbellekler", "Karma tabloları sözlükler, önbellekler ve küme veri yapılarının temelidir.", True),
    # Live retest: the third item of the list, and the answer misspelt on purpose.
    ("sözlükler", "kümeler", "Karma tabloları sözlükler, önbellekler ve küme veri yapılarının temelidir.", True),
    ("sözlükler", "önbelle-ekler", "Karma tabloları sözlükler, önbellekler ve küme veri yapılarının temelidir.", True),
    ("sözlükler", "ağaçlar", "Karma tabloları sözlükler, önbellekler ve küme veri yapılarının temelidir.", False),
    # Named in the sentence, but not as an item of the same list.
    ("karesel sondalama", "doğrusal sondalama",
     "Doğrusal sondalama kümelenmeye yol açar; karesel sondalama bunu azaltır.", False),
    ("eleman sayısı", "tablo boyutu", "Burada n eleman sayısı, m tablo boyutudur.", False),
    ("zincirleme", "yük faktörü", "Zincirleme yönteminde anahtarlar listede tutulur.", False),
])
def test_listed_with(correct, wrong, quote, listed):
    assert qc.listed_with(correct, wrong, quote) is listed


def test_a_wrong_option_listed_with_the_answer_is_refused():
    draft = {"question": "Hangisi kümelenme sorununu azaltır?",
             "options": ["karesel sondalama", "çift karma", "doğrusal sondalama", "zincir uzatma"],
             "answer": "karesel sondalama", "quote": "Karesel sondalama ve çift karma bu sorunu azaltır.",
             "explanation": "Karesel sondalama adımları büyüterek kümelenmeyi azaltır."}
    with pytest.raises(QuizCheckError) as exc:
        check_question("MULTIPLE_CHOICE", draft, [{"text": draft["quote"]}])
    assert exc.value.code == qc.SECOND_CORRECT_OPTION


LISTED = {"question": "Hangisi kümelenme sorununu azaltır?",
          "options": ["karesel sondalama", "çift karma", "doğrusal sondalama", "zincir uzatma"],
          "answer": "karesel sondalama", "quote": "Karesel sondalama ve çift karma bu sorunu azaltır.",
          "explanation": "Karesel sondalama adımları büyüterek kümelenmeyi azaltır."}


def test_a_second_right_option_is_replaced_by_a_spare_one():
    draft = {**LISTED, "spare_options": ["çift karma", "rastgele silme"]}  # the first spare is also true
    result = check_question("MULTIPLE_CHOICE", draft, [{"text": draft["quote"]}])
    assert "çift karma" not in result["options"]
    assert "rastgele silme" in result["options"]
    assert result["options"][int(result["expected"])] == "karesel sondalama"
    assert result[qc.CORRECTIONS_KEY] == [qc.REPLACED_SECOND_CORRECT]


def test_without_a_usable_spare_the_question_is_still_refused():
    draft = {**LISTED, "spare_options": ["çift karma", "doğrusal sondalama"]}
    with pytest.raises(QuizCheckError) as exc:
        check_question("MULTIPLE_CHOICE", draft, [{"text": draft["quote"]}])
    assert exc.value.code == qc.SECOND_CORRECT_OPTION


def test_a_clean_draft_has_no_correction():
    draft = mc(["Bağlı bir listede tutulur", "Ayrı bir yığında tutulur", "Sıralı bir dizide tutulur",
                "İkili arama ağacında tutulur"], "Bağlı bir listede tutulur")
    draft["spare_options"] = ["Kökte tutulur", "Silinir"]
    assert qc.CORRECTIONS_KEY not in check_question("MULTIPLE_CHOICE", draft, EVIDENCE)


@pytest.mark.parametrize("a, b, same", [
    ("O(1 + α)", "1 + α", True), ("O(1 + α)", "O(α + 1)", True), ("O(n)", "O(1)", False),
    ("iki katına", "dört katına", False), ("O(n log n)", "O(nlogn)", True),
])
def test_math_key(a, b, same):
    assert (qc.math_key(a) == qc.math_key(b)) is same


def test_the_same_expression_written_twice_is_refused():
    d = {"question": "Ortalama arama maliyeti nedir?", "options": ["O(1 + α)", "α + 1", "O(n)", "O(log n)"],
         "answer": "O(1 + α)", "quote": "Ortalama arama maliyeti O(1 + α) olur.",
         "explanation": "Zincirlemede arama listenin ortalama uzunluğu kadar sürer."}
    with pytest.raises(QuizCheckError) as exc:
        check_question("MULTIPLE_CHOICE", d, [{"text": d["quote"]}])
    assert exc.value.code == qc.DUPLICATE_OPTIONS
