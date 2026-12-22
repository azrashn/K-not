import json

from knot_rag.grade_short import grade


def test_verdict_is_passed_on_and_anything_else_is_unsure():
    said = lambda v: (lambda request: json.dumps({"verdict": v, "reason": "Aynı şeyi söylüyor."}))
    assert grade("q", "e", "quote", "answer", said("CORRECT"))["verdict"] == "CORRECT"
    assert grade("q", "e", "quote", "answer", said("MAYBE"))["verdict"] == "UNSURE"
    assert grade("q", "e", "quote", "answer", lambda request: "not json")["verdict"] == "UNSURE"
    assert grade("q", "e", "quote", "  ", said("CORRECT"))["verdict"] == "UNSURE"
