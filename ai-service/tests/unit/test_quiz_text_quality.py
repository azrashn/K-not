"""E2E D5: complete cloze sentences, explanations about the subject (not the wording)."""

import pytest

from knot_rag import quiz_checks as qc
from knot_rag.quiz_checks import check_question
from knot_rag.quiz_engine import number_sentences

WRAPPED = ("İyi bir karma fonksiyonu anahtarları tabloya düzgün dağıtır ve\n"
           "çakışmaları azaltır.\nKötü bir karma fonksiyonunda arama O(n) sürer.")


def test_a_pdf_line_break_inside_a_sentence_does_not_split_it():
    texts = [s["text"] for s in number_sentences([{"source": 1, "text": WRAPPED}])]
    assert texts[0].replace("\n", " ") == "İyi bir karma fonksiyonu anahtarları tabloya düzgün dağıtır ve çakışmaları azaltır."
    assert texts[1] == "Kötü bir karma fonksiyonunda arama O(n) sürer."


def test_slide_lines_without_punctuation_stay_separate():
    texts = [s["text"] for s in number_sentences([{"source": 1, "text": "Yığın veri yapısı\nKuyruk veri yapısı"}])]
    assert texts == ["Yığın veri yapısı", "Kuyruk veri yapısı"]


def test_a_cut_off_sentence_is_not_a_cloze():
    ev = [{"text": "İyi bir karma fonksiyonu anahtarları tabloya düzgün dağıtır ve"}]
    draft = {"quote": ev[0]["text"], "answer": "düzgün", "explanation": "Kaynağa göre iyi karma fonksiyonu anahtarları düzgün dağıtır."}
    with pytest.raises(qc.QuizCheckError) as e:
        check_question("CLOZE", draft, ev)
    assert e.value.code == qc.BAD_FORMAT


def test_an_explanation_about_the_wording_is_rejected():
    ev = [{"text": "İyi bir karma fonksiyonu anahtarları tabloya düzgün dağıtır."}]
    draft = {"quote": ev[0]["text"], "answer": "düzgün",
             "explanation": "Cümlede 'düzgün' teriminin sadece bir kez geçtiğini gösterir."}
    with pytest.raises(qc.QuizCheckError) as e:
        check_question("CLOZE", draft, ev)
    assert "wording" in e.value.detail
    draft["explanation"] = "İyi bir karma fonksiyonu çakışmaları azaltmak için anahtarları düzgün dağıtır."
    assert check_question("CLOZE", draft, ev)["expected"] == "düzgün"
