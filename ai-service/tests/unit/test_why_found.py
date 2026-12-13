"""Ö2: places in the keyword and semantic channels, the question's own shared words, no scores."""

from __future__ import annotations

import json
from pathlib import Path

from knot_rag.why_found import (
    MAX_SHARED_TERMS,
    WhyFound,
    competition_ranks,
    question_words,
)

CONTRACT = json.loads((Path(__file__).parents[1] / "contract" / "why_found_evidence.json").read_text(encoding="utf-8"))


def from_contract() -> tuple[WhyFound, list[dict]]:
    why = WhyFound()
    for c in CONTRACT["input"]["candidates"]:
        why.note(c["id"], set(c["matches"]), c["similarity"])
    selected = [{"id": sid} for sid in CONTRACT["input"]["selected"]]
    why.attach(selected, CONTRACT["input"]["question"])
    return why, selected


def test_contract_example_is_exactly_what_attach_writes():
    _, selected = from_contract()
    assert [e["why_found"] for e in selected] == [e["why_found"] for e in CONTRACT["evidence"]]


def test_contract_evidence_has_no_score_or_percentage():
    text = json.dumps(CONTRACT["evidence"], ensure_ascii=False)
    for word in ("score", "similarity", "rerank", "fused", "%", "confidence"):
        assert word not in text


def test_ties_share_a_place_and_the_next_place_is_skipped():
    assert competition_ranks({"a": 3, "b": 1, "c": 3, "d": 2}) == {"a": 1, "c": 1, "d": 3, "b": 4}
    assert competition_ranks({}) == {}


def test_semantic_rank_is_null_when_similarity_was_not_measured():
    why = WhyFound()
    why.note("dense", {"tcp"}, 0.2)
    why.note("lexical", {"tcp"}, None)
    sel = [{"id": "dense"}, {"id": "lexical"}]
    why.attach(sel, "TCP nedir")
    assert sel[0]["why_found"]["semantic_rank"] == 1 and sel[1]["why_found"]["semantic_rank"] is None
    assert sel[0]["why_found"]["keyword_rank"] == sel[1]["why_found"]["keyword_rank"] == 1


def test_zero_similarity_is_a_measured_value_not_missing():
    why = WhyFound()
    why.note("a", {"tcp"}, 0.0)
    why.note("b", {"tcp"}, -0.1)
    sel = [{"id": "a"}, {"id": "b"}]
    why.attach(sel, "TCP")
    assert [e["why_found"]["semantic_rank"] for e in sel] == [1, 2]


def test_a_source_the_search_did_not_find_gets_null_and_stale_values_are_replaced():
    why = WhyFound()
    why.note("a", {"tcp"}, 0.5)
    sel = [{"id": "chosen", "why_found": {"keyword_rank": 1}}, {"id": None}]
    why.attach(sel, "TCP")
    assert sel[0]["why_found"] is None and sel[1]["why_found"] is None


def test_a_later_note_with_similarity_replaces_a_lexical_only_one():
    why = WhyFound()
    why.note("a", {"tcp"}, None)
    why.note("a", {"tcp"}, 0.3)
    sel = [{"id": "a"}]
    why.attach(sel, "TCP")
    assert sel[0]["why_found"] == {"keyword_rank": 1, "semantic_rank": 1, "candidates": 1, "shared_terms": ["TCP"]}


def test_question_words_are_as_typed_in_question_order_without_repeats():
    q = "Segment nedir? TCP segmentleri ve TCP başlığı, ağaç ağacı"
    assert question_words(q, {"segme", "tcp", "basli"}) == ["Segment", "TCP", "başlığı"]
    assert question_words(q, {"agac"}) == ["ağaç"]          # ASCII-folded stem, Turkish word shown
    assert question_words(q, set()) == []


def test_question_words_skip_short_words_and_numbers_but_keep_short_uppercase_terms():
    assert question_words("ip 12 adres", {"ip", "12", "adres"}) == ["adres"]
    assert question_words("IP adresi ve OS", {"ip", "os", "adres"}) == ["IP", "adresi", "OS"]


def test_question_words_respect_the_limit():
    words = ["alpha", "bravo", "charl", "delta", "echoo", "foxtr", "golfo", "hotel"]
    assert question_words(" ".join(words), set(words)) == words[:MAX_SHARED_TERMS]
