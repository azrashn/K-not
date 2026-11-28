import logging

import pytest
from fastapi import HTTPException

from knot_rag import quiz_engine as qe


def _req():
    return qe.QuizRequest(topic="TCP", evidence=[{"text": "TCP güvenilir bir taşıma protokolüdür ve bağlantı kurar."}],
                          items=[{"kind": "TRUE_FALSE"}])


@pytest.fixture
def no_model(monkeypatch):
    for k in ("QUIZ_LLM_BASE_URL", "QUIZ_LLM_MODEL", "UNIFIED_LLM_BASE_URL", "UNIFIED_LLM_MODEL"):
        monkeypatch.delenv(k, raising=False)


def test_not_configured_logs_why_without_changing_the_answer(no_model, caplog):
    caplog.set_level(logging.WARNING)
    with pytest.raises(HTTPException) as exc:
        qe.quiz_v2(_req())
    assert exc.value.status_code == 503 and exc.value.detail["code"] == "MODEL_UNREACHABLE"
    assert "all empty" in caplog.text and "quiz_model_unreachable" in caplog.text


def test_a_closed_port_logs_the_address_and_model_tried(no_model, monkeypatch, caplog):
    monkeypatch.setenv("QUIZ_LLM_BASE_URL", "http://127.0.0.1:9/v1?key=secret")
    monkeypatch.setenv("QUIZ_LLM_MODEL", "qwen3:4b-instruct")
    caplog.set_level(logging.WARNING)
    with pytest.raises(HTTPException) as exc:
        qe.quiz_v2(_req())
    assert exc.value.detail["code"] == "MODEL_UNREACHABLE"
    assert "base_url=http://127.0.0.1:9/v1" in caplog.text and "model=qwen3:4b-instruct" in caplog.text
    assert "secret" not in caplog.text
