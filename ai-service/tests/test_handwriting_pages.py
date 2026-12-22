from knot_ingest.handwriting import glued, pages_to_read

GLUED = "Tangent Lines\nAtangentlinetoacircleatapointPonthecircle\nisthelinethattakesthecircleatexactlyonepoint"
CLEAN = "A tangent line to a circle at a point P on the circle is the line that touches the circle once."


def test_a_layer_with_words_run_together_is_unreadable():
    assert glued(GLUED) and not glued(CLEAN) and not glued("P")


def test_mostly_glued_document_is_read_whole_and_one_bad_page_alone():
    assert pages_to_read([GLUED, "Ta n g e n t", GLUED]) == [1, 2, 3]
    assert pages_to_read([CLEAN] * 9 + [GLUED]) == [10]
    assert pages_to_read([CLEAN, CLEAN]) == []
