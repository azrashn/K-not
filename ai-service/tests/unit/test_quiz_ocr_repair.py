"""Slayt PDF'lerindeki bozuk bağ harfleri ("transmiCed", "congesOon") doğru yazılmış cevabı reddettirmez;
onarım yalnızca cevabın kendi kelimesini verdiğinde yapılır ve alıntı kaynaktaki haliyle kalır."""

import pytest

from knot_rag.quiz_checks import ANSWER_NOT_IN_SOURCE, QuizCheckError, check_cloze, check_short_answer

SRC = "Goal: detect errors (i.e., flipped bits) in transmiCed segment. UDP does not provide flow control or congesOon control."
EVIDENCE = [{"source": 1, "text": SRC}]


def test_short_answer_with_the_correct_word_is_accepted_and_quote_kept():
    q = check_short_answer({"question": "What is the goal of the UDP checksum?", "quote": "Goal: detect errors (i.e., flipped bits) in transmiCed segment.",
                            "answer": "detect errors (i.e., flipped bits) in transmitted segment", "explanation": "The source sentence states this."}, EVIDENCE)
    assert q["expected"] == "detect errors (i.e., flipped bits) in transmitted segment"
    assert "transmiCed" in q["quote"]  # the source's own text, so it can still be found and highlighted


def test_cloze_blank_uses_the_repaired_word():
    q = check_cloze({"quote": "UDP does not provide flow control or congesOon control.", "answer": "congestion",
                     "explanation": "The source sentence states this."}, EVIDENCE, "en")
    assert q["expected"] == "congestion" and "_____ control" in q["question"]
    assert "congesOon" in q["quote"]


def test_a_word_the_source_does_not_have_is_still_rejected():
    with pytest.raises(QuizCheckError) as err:
        check_short_answer({"question": "What does UDP not provide?", "quote": "UDP does not provide flow control or congesOon control.",
                            "answer": "reliable delivery", "explanation": "The source sentence states this."}, EVIDENCE)
    assert err.value.code == ANSWER_NOT_IN_SOURCE
