"""Matching: four source sentences, a term blanked in each, the student matches blanks and terms."""

import pytest

from knot_rag import quiz_checks as qc
from knot_rag.quiz_engine import FIELDS, resolve_quote, schema_for

SOURCE = ("TCP uses a congestion window to limit the bytes in flight. "
          "Routers may set the ECN bits to signal congestion to the hosts. "
          "The sender halves its sending rate at each loss event. "
          "QUIC adopts the approaches of this chapter for error control.")
EVIDENCE = [{"text": SOURCE}]
SENTENCES = [s + "." for s in SOURCE.rstrip(".").split(". ")]


def draft(terms, sentences=SENTENCES):
    return {"pairs": [{"quote": q, "term": t} for q, t in zip(sentences, terms)],
            "explanation": "Each term is the one the slide uses in that sentence."}


def test_a_matching_question_is_built_by_the_server():
    result = qc.check_question("MATCHING", draft(["congestion window", "ECN", "loss event", "error control"]),
                               EVIDENCE, language="en", seed="s")
    assert result["kind"] == "MATCHING" and len(result["prompts"]) == 4
    assert all(p.count("_____") == 1 for p in result["prompts"])
    keys = [result["options"][int(i)] for i in result["expected"].split(",")]
    assert keys == ["congestion window", "ECN", "loss event", "error control"]
    assert result["quotes"] == SENTENCES and result["quote"] == SENTENCES[0]


def test_a_term_found_in_another_sentence_is_ambiguous():
    with pytest.raises(qc.QuizCheckError) as exc:   # "congestion" is also in the ECN sentence
        qc.check_question("MATCHING", draft(["congestion", "ECN", "loss event", "error control"]), EVIDENCE)
    assert exc.value.code == qc.SECOND_CORRECT_OPTION


def test_a_term_not_in_its_sentence_is_refused():
    with pytest.raises(qc.QuizCheckError) as exc:
        qc.check_question("MATCHING", draft(["slow start", "ECN", "loss event", "error control"]), EVIDENCE)
    assert exc.value.code == qc.ANSWER_NOT_IN_SOURCE


def test_the_same_sentence_twice_is_refused():
    with pytest.raises(qc.QuizCheckError) as exc:
        qc.check_question("MATCHING", draft(["congestion window", "bytes", "loss event", "error control"],
                                            [SENTENCES[0], SENTENCES[0], SENTENCES[2], SENTENCES[3]]), EVIDENCE)
    assert exc.value.code == qc.DUPLICATE_OPTIONS


def test_three_pairs_are_a_schema_error():
    d = draft(["congestion window", "ECN", "loss event"])
    with pytest.raises(qc.QuizCheckError) as exc:
        qc.check_question("MATCHING", d, EVIDENCE)
    assert exc.value.code == qc.SCHEMA_MISMATCH


def test_quote_ids_of_the_pairs_are_resolved():
    numbered = [{"id": i + 1, "source": 1, "text": t} for i, t in enumerate(SENTENCES)]
    out = resolve_quote({"pairs": [{"quote_id": 2, "term": "ECN"}], "explanation": "x"}, numbered)
    assert out["pairs"][0]["quote"] == SENTENCES[1]


def test_schema_limits_the_pair_quote_ids():
    schema = schema_for("MATCHING", 1, 9)
    pair = schema["properties"]["questions"]["items"]["properties"]["pairs"]["items"]
    assert pair["properties"]["quote_id"]["maximum"] == 9
    assert "MATCHING" in FIELDS


def test_a_term_inside_another_term_is_ambiguous():
    sentences = ["UDP offers unreliable transport between processes.", "TCP offers reliable data transfer.",
                 "The sender halves its sending rate at each loss event.", "QUIC adopts the approaches of this chapter for error control."]
    source = [{"text": " ".join(sentences)}]
    with pytest.raises(qc.QuizCheckError) as exc:
        qc.check_question("MATCHING", draft(["unreliable", "reliable", "loss event", "error control"], sentences), source)
    assert exc.value.code == qc.SECOND_CORRECT_OPTION


@pytest.mark.parametrize("quote, whole", [
    ("more recent recommendation: with N flows, buffering equal to", False),
    ("RFC 3439 rule of thumb: average buffering equal to typical RTT (say", False),
    ("TCP uses a congestion window to limit the bytes in flight.", True),
    ("congestion control: throttle sender when network overloaded", True),
])
def test_whole_sentence(quote, whole):
    assert qc.whole_sentence(quote) is whole


def test_spare_pairs_replace_a_repeated_sentence():
    # The model repeats the first sentence; the fifth pair takes its place.
    extra = "The receiver advertises its free buffer space as rwnd."
    evidence = [{"text": SOURCE + " " + extra}]
    sentences = [SENTENCES[0], SENTENCES[0], SENTENCES[1], SENTENCES[2], extra]
    result = qc.check_question("MATCHING", draft(["congestion window", "bytes", "ECN", "loss event", "rwnd"],
                                                 sentences), evidence, language="en", seed="s")
    keys = [result["options"][int(i)] for i in result["expected"].split(",")]
    assert keys == ["congestion window", "ECN", "loss event", "rwnd"]
    assert result["quotes"] == [SENTENCES[0], SENTENCES[1], SENTENCES[2], extra]


def test_a_slide_bullet_is_not_part_of_the_prompt():
    bullet = "§ TCP uses a congestion window to limit the bytes in flight."
    evidence = [{"text": bullet + " " + " ".join(SENTENCES[1:])}]
    result = qc.check_question("MATCHING", draft(["congestion window", "ECN", "loss event", "error control"],
                                                 [bullet] + SENTENCES[1:]), evidence, language="en", seed="s")
    assert result["quotes"][0] == SENTENCES[0]
    assert not result["prompts"][0].startswith("§")


def test_seven_pairs_are_a_schema_error():
    d = draft(["congestion window", "ECN", "loss event", "error control"])
    d["pairs"] = d["pairs"] + d["pairs"][:3]
    with pytest.raises(qc.QuizCheckError) as exc:
        qc.check_question("MATCHING", d, EVIDENCE)
    assert exc.value.code == qc.SCHEMA_MISMATCH


def test_the_schema_allows_spare_pairs():
    pairs = FIELDS["MATCHING"]["pairs"]
    assert pairs["minItems"] == qc.MATCHING_PAIRS and pairs["maxItems"] == qc.MATCHING_CANDIDATES


def test_sentences_that_read_the_same_once_blanked_are_not_both_used():
    a = "reliable transport between sending and receiving process."
    b = "unreliable data transfer between sending and receiving process."
    evidence = [{"text": " ".join([a, b] + SENTENCES[1:])}]
    with pytest.raises(qc.QuizCheckError) as exc:
        qc.check_question("MATCHING", draft(["reliable transport", "unreliable data transfer", "ECN", "loss event"],
                                            [a, b, SENTENCES[1], SENTENCES[2]]), evidence, language="en")
    assert exc.value.code == qc.SECOND_CORRECT_OPTION
