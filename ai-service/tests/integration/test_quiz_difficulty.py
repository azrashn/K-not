"""The difficulty the student picks reaches the writer's prompt; "medium" leaves the prompt as it was."""
import pytest
from pydantic import ValidationError

from knot_rag import quiz_engine as qe

SOURCES = [{"source": 1, "text": "TCP bağlantı kurar. UDP bağlantı kurmadan veri gönderir."}]


def request(**extra):
    return qe.QuizRequest(topic="TCP", evidence=[{"text": SOURCES[0]["text"]}],
                          items=[{"kind": "MULTIPLE_CHOICE"}], **extra)


def system(**extra):
    return qe.build_request(request(**extra), "MULTIPLE_CHOICE", 1, SOURCES, [], 30).system


def test_default_is_medium_and_adds_nothing():
    assert request().difficulty == "medium"
    assert system() == system(difficulty="medium")
    assert "Difficulty" not in system()


@pytest.mark.parametrize("level", ["easy", "hard"])
def test_level_adds_exactly_its_rule(level):
    rule = qe.DIFFICULTY_RULES[level]
    assert system(difficulty=level).replace(rule + " ", "") == system()


def test_unknown_level_is_refused():
    with pytest.raises(ValidationError):
        request(difficulty="extreme")
