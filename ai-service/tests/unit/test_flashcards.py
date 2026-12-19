"""Ö4 flashcards: a card is kept only when its quote is literally in the source it cites; nothing unverified is
published."""

import json

import pytest

from knot_rag.generation.providers.base import LLMResponse
from knot_rag.summary import FOCI, build_summary, summary_schema, verified_items

SOURCES = [
    {"text": "A queue removes items in first-in-first-out order. Enqueue adds at the rear."},
    {"text": "Dijkstra's algorithm needs non-negative edge weights to stay correct."},
]


class Fake:
    def __init__(self, payload):
        self.payload = payload
        self.requests = []

    def complete(self, request):
        self.requests.append(request)
        return LLMResponse(text=json.dumps(self.payload))


def card(front, back, quote, n):
    return {"front": front, "back": back, "quote": quote, "source_index": n}


def test_cards_are_kept_only_when_their_quote_is_in_the_cited_source():
    raw = {"cards": [
        card("Kuyruk hangi sırayla çıkarır?", "İlk giren ilk çıkar (FIFO).", "removes items in first-in-first-out order", 1),
        card("Kuyruğa ekleme nereden yapılır?", "Sondan.", "Enqueue adds at the rear.", 2),            # wrong source
        card("Dijkstra hangi ağırlıkları ister?", "Negatif olmayan.", "needs negative edge weights", 2),  # not literal
        card("Kaynak yok mu?", "Yok.", "Enqueue adds at the rear.", 9),                                # no such source
    ]}
    items, proposed = verified_items(raw, "flashcards", SOURCES)
    assert proposed == 4
    assert items == [{"front": "Kuyruk hangi sırayla çıkarır?", "back": "İlk giren ilk çıkar (FIFO).",
                      "quote": "removes items in first-in-first-out order", "source_index": 1}]


def test_bad_shapes_and_repeated_questions_are_dropped():
    raw = {"cards": [
        card("Ne?", "Kısa soru.", "Enqueue adds at the rear.", 1),                       # front too short
        card("Kuyruğa ekleme nereden?", "", "Enqueue adds at the rear.", 1),              # no answer
        card("Kuyruğa ekleme nereden?", "Sondan.", "Enqueue adds at the rear.", 1),
        card("kuyruğa ekleme NEREDEN?", "Arkadan.", "Enqueue adds at the rear.", 1),       # same question again
        card(42, "Sayı.", "Enqueue adds at the rear.", 1),
        "not a card",
    ]}
    items, _ = verified_items(raw, "flashcards", SOURCES)
    assert [i["front"] for i in items] == ["Kuyruğa ekleme nereden?"]


def test_a_summary_answer_is_not_read_as_cards_and_cards_are_not_read_as_points():
    points = {"points": [{"text": "Kuyruk FIFO çalışır.", "quote": "Enqueue adds at the rear.", "source_index": 1}]}
    assert verified_items(points, "flashcards", SOURCES) == ([], 0)
    cards = {"cards": [card("Kuyruğa ekleme nereden?", "Sondan.", "Enqueue adds at the rear.", 1)]}
    assert verified_items(cards, "summary", SOURCES) == ([], 0)


def test_build_asks_for_the_count_and_the_card_schema_and_reports_dropped():
    raw = {"cards": [
        card("Kuyruğa ekleme nereden yapılır?", "Sondan.", "Enqueue adds at the rear.", 1),
        card("Uydurma soru burada mı?", "Evet.", "hiçbir kaynakta yok", 1),
    ]}
    fake = Fake(raw)
    out = build_summary(fake, "flashcards", "tr", SOURCES, count=3)
    assert out["focus"] == "flashcards" and out["dropped"] == 1 and len(out["items"]) == 1
    assert out["quality"] == {"quote_verified": True, "model_generated": True}
    req = fake.requests[0]
    assert "up to 3 flashcards" in req.system and "Turkish" in req.system
    assert set(req.response_schema["properties"]) == {"cards"}
    assert req.temperature == 0.0


def test_no_verifiable_card_is_an_error_not_an_empty_deck():
    from fastapi import HTTPException

    with pytest.raises(HTTPException) as e:
        build_summary(Fake({"cards": [card("Uydurma soru burada mı?", "Evet.", "yok", 1)]}), "flashcards", "tr", SOURCES)
    assert e.value.status_code == 422


def test_count_is_bounded_and_flashcards_is_a_known_focus():
    assert "flashcards" in FOCI
    fake = Fake({"cards": [card("Kuyruğa ekleme nereden yapılır?", "Sondan.", "Enqueue adds at the rear.", 1)]})
    build_summary(fake, "flashcards", "en", SOURCES, count=99)
    assert "up to 10 flashcards" in fake.requests[0].system and "English" in fake.requests[0].system
    schema = summary_schema("flashcards", 2)
    assert schema["properties"]["cards"]["items"]["properties"]["source_index"]["maximum"] == 2


def test_the_request_model_accepts_flashcards_with_a_bounded_count():
    from pydantic import ValidationError

    from knot_rag.unified import Summary

    ok = Summary(focus="flashcards", count=5, evidence=[{"text": "x"}])
    assert ok.count == 5 and Summary(evidence=[{"text": "x"}]).count == 10
    for bad in (0, 11):
        with pytest.raises(ValidationError):
            Summary(focus="flashcards", count=bad, evidence=[{"text": "x"}])
