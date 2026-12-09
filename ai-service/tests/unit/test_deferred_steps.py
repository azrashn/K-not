"""Board steps asked for after the answer: the answer does not wait for the second model call."""

from knot_rag import explanations
from knot_rag.unified import Explain

EVIDENCE = [{"id": "a" * 64, "text": "TCP uses AIMD.", "kind": "pdf", "location": {"kind": "page", "page": 1}}]


def test_explain_request_defaults_to_steps_in_the_same_call():
    assert Explain(question="AIMD?", evidence=EVIDENCE).defer_steps is False


def test_deferred_steps_without_a_model_are_skipped(monkeypatch):
    monkeypatch.delenv("UNIFIED_LLM_BASE_URL", raising=False)
    assert explanations.deferred_board_steps("AIMD?", EVIDENCE, "answer") == {"steps": [], "steps_status": "SKIPPED"}


def test_deferred_steps_call_the_step_generator_once(monkeypatch):
    seen = []

    def fake_generate(complete, question, evidence, context, timeout_seconds):
        seen.append((question, context))
        return {"steps": [{"title": "x"}], "steps_status": "MODEL", "summary": ""}

    monkeypatch.setenv("UNIFIED_LLM_BASE_URL", "http://127.0.0.1:1/v1")
    monkeypatch.setenv("UNIFIED_LLM_MODEL", "m")
    monkeypatch.delenv("UNIFIED_STEPS_ENABLED", raising=False)
    monkeypatch.setattr(explanations, "generate_steps", fake_generate)
    result = explanations.deferred_board_steps("AIMD?", EVIDENCE, "the answer")
    assert result["steps_status"] == "MODEL" and seen == [("AIMD?", "the answer")]
