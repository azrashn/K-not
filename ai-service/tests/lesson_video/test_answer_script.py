"""A video asked from a chat answer reads that answer; sentences the pages do not carry stay, marked."""

from knot_rag.lesson_video.lines import PageLine, PageLines
from knot_rag.lesson_video.script import UNVERIFIED, answer_script, answer_sentences

PAGE = PageLines(600, 800, (PageLine("A tangent line touches the circle at exactly one point.", 10, 10, 500, 30),))


def test_citations_are_not_read_and_every_sentence_stays():
    answer = "A tangent line touches the circle at exactly one point. [1]\n\nBananas are yellow and sweet. [2, 3]"
    assert answer_sentences(answer) == ["A tangent line touches the circle at exactly one point.", "Bananas are yellow and sweet."]
    result = answer_script(answer, [("s.1", PAGE)], "en")
    assert [b.say for b in result.beats] == answer_sentences(answer)
    assert result.beats[0].support != UNVERIFIED
    assert result.beats[1].support == UNVERIFIED
