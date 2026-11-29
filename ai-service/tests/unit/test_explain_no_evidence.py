"""E2E O6: an off-course question says the topic is not in the course sources."""

from knot_rag.explanations import explain
from knot_rag.unified import Explain


def test_course_wide_search_without_evidence_says_not_in_course_sources():
    r = explain(Explain(question="Dünyanın başkenti neresi?", evidence=[], scope="course"))
    assert r["status"] == "NO_EVIDENCE" and r["llm_used"] is False
    assert "dersin kaynaklarında geçmiyor" in r["answer"]
    assert "kastediyorsun" not in r["answer"]


def test_narrow_scope_without_evidence_still_asks_to_clarify():
    for scope in ("active", "selected", None):
        r = explain(Explain(question="Bunu açıkla", evidence=[], scope=scope))
        assert r["status"] == "NO_EVIDENCE"
        assert "kastediyorsun" in r["answer"]
