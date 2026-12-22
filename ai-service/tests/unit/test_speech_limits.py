"""Limits, function values and coefficients as the Turkish voice should read them."""

from knot_rag.tts.speech import speakable


def test_limit_and_arrow_are_not_read_as_an_implication():
    said = speakable("limₕ→0 [f(a+h)−f(a)]/h ve x→a", "tr")
    assert "limit, he 0 değerine giderken," in said
    assert "iks a değerine giderken" in said and "ise" not in said


def test_function_values_and_coefficients():
    assert "fe, a" in speakable("f(a)", "tr")
    assert speakable("y = 4x−4", "tr") == "ye eşittir 4 iks eksi 4"
    assert "as h approaches 0" in speakable("lim_h→0", "en")
