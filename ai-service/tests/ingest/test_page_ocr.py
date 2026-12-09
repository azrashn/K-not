"""Phase H: page classes, the choice between text layer and OCR, and the text_source metadata."""

from pathlib import Path

import pytest

from knot_ingest import extraction
from knot_ingest.chunking import build_chunks, chunk_spans, layout_pages
from knot_ingest.config import IngestSettings
from knot_ingest.errors import IngestFailure
from knot_ingest.extraction import extract_pdf
from knot_ingest.ocr import OcrOptions, ocr_pages, runner_for
from knot_ingest.pages import (LAYER, OCR, PageClass, PageThresholds, choose, classify_page, nonsense_ratio,
                               vocabulary)
from knot_rag.schemas.documents import DocumentMetadata, DocumentType

FIXTURES = Path(__file__).parent / "fixtures"
SLIDE_AREA = 720.0 * 405.0

CLEAN_TEXT = ("The transport layer provides logical communication between application processes. "
              "TCP is connection oriented and offers reliable delivery, flow control and congestion control.")
BROKEN_LAYER = "The transmiCed segment reaches the applica8on layer. Encapsula8on and Introduc)on of reliable delivery."
OCR_GOOD = "The transmitted segment reaches the application layer. Encapsulation and Introduction of reliable delivery."
OCR_SPLIT = "The transmitt ed segment reaches the applicati on layer. Encapsulati on and Introducti on of reliable delivery."
REFERENCE = [CLEAN_TEXT + " The transmitted segment reaches the application layer. Encapsulation and Introduction "
             "of reliable delivery. Congestion control and flow control keep the network stable under load. "
             "Routers forward datagrams using forwarding tables, while switches learn addresses and "
             "segments carry sequence numbers, acknowledgements and window advertisements between hosts."] * 2


# ---- classification -----------------------------------------------------------------------------

def test_a_page_with_enough_clean_text_is_clean():
    assert classify_page(CLEAN_TEXT, 0, SLIDE_AREA) is PageClass.CLEAN


def test_empty_and_very_short_pages_are_sparse():
    assert classify_page("", 0, SLIDE_AREA) is PageClass.SPARSE
    assert classify_page("Figure 3", 0, SLIDE_AREA) is PageClass.SPARSE


def test_the_text_threshold_scales_with_the_page_area():
    t = PageThresholds()
    assert t.required_chars(SLIDE_AREA) == 30
    assert t.required_chars(SLIDE_AREA * 4) == 120
    assert t.required_chars(None) == 30
    forty = "x" * 40
    assert classify_page(forty, 0, SLIDE_AREA) is PageClass.CLEAN
    assert classify_page(forty, 0, SLIDE_AREA * 4) is PageClass.SPARSE


def test_garbled_ligatures_make_a_page_garbled_even_after_repair():
    # the count comes from the raw text, so the repaired text still counts as a page that needed repair
    assert classify_page(CLEAN_TEXT, 3, SLIDE_AREA) is PageClass.GARBLED
    assert classify_page(CLEAN_TEXT, 2, SLIDE_AREA) is PageClass.CLEAN


def test_replacement_characters_make_a_page_garbled():
    junk = "Tran\ufffd\ufffdmission con\ufffdrol protocol of the trans\ufffdport layer for every application"
    assert nonsense_ratio(junk) > 0.05
    assert classify_page(junk * 3, 0, SLIDE_AREA) is PageClass.GARBLED
    assert nonsense_ratio("") == 0.0


# ---- the choice ---------------------------------------------------------------------------------

def test_a_sparse_page_without_layer_takes_the_ocr_text():
    d = choose(4, PageClass.SPARSE, "", "Congestion window grows", frozenset())
    assert (d.source, d.reason) == (OCR, "no_text_layer")


def test_a_sparse_page_keeps_its_layer_when_ocr_adds_nothing():
    d = choose(4, PageClass.SPARSE, "Figure 3 Window size", "Figure 3 Window size", frozenset())
    assert (d.source, d.reason) == (LAYER, "ocr_adds_nothing")
    d = choose(4, PageClass.SPARSE, "Figure 3", "Figure 3 " + "TCP congestion window grows by one segment per RTT", frozenset())
    assert d.source == OCR


def test_ocr_that_reads_nothing_keeps_the_layer():
    assert choose(1, PageClass.SPARSE, "", "  ", frozenset()).source == LAYER
    assert choose(1, PageClass.GARBLED, BROKEN_LAYER, "", vocabulary(REFERENCE)).reason == "ocr_empty"


def test_a_garbled_page_takes_the_ocr_text_that_covers_more_document_terms():
    d = choose(2, PageClass.GARBLED, BROKEN_LAYER, OCR_GOOD, vocabulary(REFERENCE))
    assert d.source == OCR and d.reason == "ocr_covers_more_terms"
    assert d.ocr_score > d.layer_score
    assert set(d.log_fields()) == {"page", "page_class", "text_source", "reason", "layer_score", "ocr_score"}


def test_a_garbled_page_keeps_the_layer_when_ocr_splits_words():
    repaired = "The transmiCed segment reaches the application layer. Encapsulation and Introduction of reliable delivery."
    d = choose(2, PageClass.GARBLED, repaired, OCR_SPLIT, vocabulary(REFERENCE))
    assert d.source == LAYER and d.reason == "layer_kept"


def test_a_tie_keeps_the_layer_and_no_reference_vocabulary_keeps_it_too():
    d = choose(2, PageClass.GARBLED, OCR_GOOD, OCR_GOOD, vocabulary(REFERENCE))
    assert d.source == LAYER
    assert choose(2, PageClass.GARBLED, BROKEN_LAYER, OCR_GOOD, frozenset({"the"})).reason == "no_reference_vocabulary"


def test_a_clean_page_is_never_decided():
    assert choose(1, PageClass.CLEAN, CLEAN_TEXT, "other", vocabulary(REFERENCE)).source == LAYER


# ---- extraction ---------------------------------------------------------------------------------

class FakeBox:
    width, height = 720.0, 405.0


class FakePage:
    mediabox = FakeBox()

    def __init__(self, text):
        self._text = text

    def extract_text(self):
        return self._text


def fake_pdf(monkeypatch, texts):
    class Reader:
        pages = [FakePage(t) for t in texts]

    monkeypatch.setattr(extraction, "_open", lambda data: Reader())


def recorder(answers):
    calls = []

    def run(data, pages, languages, dpi):
        calls.append(list(pages))
        return {p: answers[p] for p in pages if p in answers}

    return run, calls


CLEAN_PAGES = [CLEAN_TEXT, CLEAN_TEXT.replace("TCP", "UDP"), REFERENCE[0]]


def test_page_level_ocr_is_off_unless_asked_for(monkeypatch):
    fake_pdf(monkeypatch, CLEAN_PAGES + [BROKEN_LAYER, ""])
    run, calls = recorder({4: OCR_GOOD, 5: "Slide read from an image"})
    doc = extract_pdf(b"%PDF-1.4", max_pages=9, max_empty_page_ratio=0.9, ocr=OcrOptions(run=run))  # document-level mode
    assert calls == [[5]] or calls == []  # the legacy rule never looks at garbled pages
    assert doc.page_sources == () and doc.decisions == ()
    plain = extract_pdf(b"%PDF-1.4", max_pages=9, max_empty_page_ratio=0.9)
    assert plain.page_texts[:4] == doc.page_texts[:4]


def test_clean_pages_are_never_sent_to_ocr_and_keep_their_text_exactly(monkeypatch):
    fake_pdf(monkeypatch, CLEAN_PAGES + [BROKEN_LAYER, ""])
    run, calls = recorder({4: OCR_GOOD, 5: "Slide read from an image about congestion"})
    on = extract_pdf(b"%PDF-1.4", max_pages=9, max_empty_page_ratio=0.9, ocr=OcrOptions(run=run, pages=True))
    off = extract_pdf(b"%PDF-1.4", max_pages=9, max_empty_page_ratio=0.9)
    assert calls == [[4, 5]]
    assert on.page_texts[:3] == off.page_texts[:3]  # byte for byte
    assert on.page_sources == (LAYER, LAYER, LAYER, OCR, OCR)
    assert on.ocr_pages == (4, 5)
    assert any(w.startswith("OCR_PAGES:4,5") for w in on.warnings)
    assert {d.page for d in on.decisions} == {4, 5}


def test_a_document_of_only_clean_pages_is_identical_with_ocr_on(monkeypatch):
    fake_pdf(monkeypatch, CLEAN_PAGES)
    run, calls = recorder({})
    on = extract_pdf(b"%PDF-1.4", max_pages=9, max_empty_page_ratio=0.5, ocr=OcrOptions(run=run, pages=True))
    off = extract_pdf(b"%PDF-1.4", max_pages=9, max_empty_page_ratio=0.5)
    assert calls == []
    assert on.page_texts == off.page_texts and on.empty_pages == off.empty_pages
    assert on.ocr_pages == () and on.page_sources == (LAYER,) * 3


def test_real_fixtures_with_clean_text_are_unchanged_by_page_ocr():
    for name in ("notes_tr.pdf", "slides_tr.pdf"):
        data = (FIXTURES / name).read_bytes()
        run, calls = recorder({})
        on = extract_pdf(data, max_pages=400, max_empty_page_ratio=0.5, ocr=OcrOptions(run=run, pages=True))
        off = extract_pdf(data, max_pages=400, max_empty_page_ratio=0.5)
        assert on.page_texts == off.page_texts
        assert all(src == LAYER for src in on.page_sources)


def test_the_ligature_fixture_page_is_garbled_and_gets_an_ocr_decision():
    data = (FIXTURES / "ligature_ti_as_digit.pdf").read_bytes()
    run, calls = recorder({1: "COMPUTER NETWORKS\nThe applicati on layer"})
    doc = extract_pdf(data, max_pages=10, max_empty_page_ratio=0.5, ocr=OcrOptions(run=run, pages=True))
    assert calls == [[1, 2, 3]]  # all three pages carry the broken glyphs; none is clean
    assert {d.page_class for d in doc.decisions} == {PageClass.GARBLED}
    assert doc.decisions[0].source == LAYER  # one page: no reference vocabulary, the repaired layer stays
    assert "application" in doc.page_texts[0]


def test_ocr_unavailable_keeps_every_text_layer(monkeypatch):
    fake_pdf(monkeypatch, CLEAN_PAGES + [BROKEN_LAYER])

    def broken(*args):
        raise FileNotFoundError("pdftoppm")

    doc = extract_pdf(b"%PDF-1.4", max_pages=9, max_empty_page_ratio=0.5, ocr=OcrOptions(run=broken, pages=True))
    assert doc.page_sources == (LAYER,) * 4 and doc.ocr_pages == ()


def test_only_max_pages_pages_are_sent(monkeypatch):
    fake_pdf(monkeypatch, CLEAN_PAGES + ["", "", ""])
    run, calls = recorder({})
    extract_pdf(b"%PDF-1.4", max_pages=9, max_empty_page_ratio=0.9, ocr=OcrOptions(run=run, pages=True, max_pages=2))
    assert calls == [[4, 5]]


def test_a_scanned_pdf_is_still_refused_when_ocr_reads_nothing(monkeypatch):
    fake_pdf(monkeypatch, ["", ""])
    run, _ = recorder({})
    with pytest.raises(IngestFailure):
        extract_pdf(b"%PDF-1.4", max_pages=9, max_empty_page_ratio=0.5, ocr=OcrOptions(run=run, pages=True))


# ---- metadata -----------------------------------------------------------------------------------

def test_chunks_carry_text_source_by_page():
    doc = DocumentMetadata(document_id="d", course_id="c", title="t", document_type=DocumentType.SLIDE,
                           indexing_version="c1", page_count=3)
    layout = layout_pages(["First slide text that is long enough", "Second slide read from an image text", "Third slide text long enough"])
    chunks = build_chunks(doc, "job", layout, chunk_spans(layout, DocumentType.SLIDE), page_sources=(LAYER, OCR, LAYER))
    assert [c.extra["text_source"] for c in chunks] == ["layer", "ocr", "layer"]
    assert chunks[1].to_chroma_metadata()["x_text_source"] == "ocr"
    plain = build_chunks(doc, "job", layout, chunk_spans(layout, DocumentType.SLIDE))
    assert {c.extra["text_source"] for c in plain} == {"layer"}


def test_a_prose_chunk_over_an_ocr_page_is_marked_ocr():
    doc = DocumentMetadata(document_id="d", course_id="c", title="t", document_type=DocumentType.NOTES,
                           indexing_version="c1", page_count=2)
    layout = layout_pages(["Paragraph on the first page about hashing.", "Paragraph on the second page about trees."])
    chunks = build_chunks(doc, "job", layout, chunk_spans(layout, DocumentType.NOTES), page_sources=(LAYER, OCR))
    assert len(chunks) == 1 and chunks[0].extra["text_source"] == "ocr"


# ---- settings and engines -----------------------------------------------------------------------

def test_settings_default_to_page_ocr_off_and_validate_the_new_values():
    base = {"INGEST_ENABLED": "true", "STORAGE_ROOT": str(FIXTURES), "NESTJS_INTERNAL_URL": "http://x", "INGEST_CALLBACK_TOKEN": "t"}
    s = IngestSettings.from_env(base)
    assert (s.ocr_pages, s.ocr_enabled, s.ocr_engine, s.ocr_min_chars, s.ocr_margin) == (False, False, "tesseract", 30, 0.05)
    on = IngestSettings.from_env({**base, "INGEST_OCR_PAGES": "on", "INGEST_OCR_ENGINE": "RapidOCR"})
    assert on.ocr_pages and on.ocr_engine == "rapidocr"
    from knot_rag.errors import ConfigurationError
    for bad in ({"INGEST_OCR_ENGINE": "cloud"}, {"INGEST_OCR_MARGIN": "2"}, {"INGEST_OCR_MIN_CHARS": "0"}):
        with pytest.raises(ConfigurationError):
            IngestSettings.from_env({**base, "INGEST_OCR_PAGES": "on", **bad})


def test_an_unknown_engine_is_rejected_before_any_program_runs():
    with pytest.raises(ValueError):
        runner_for("cloud")
    with pytest.raises(ValueError):
        ocr_pages(b"%PDF-1.4", [1], "tur+eng", 200, engine="cloud")


def test_the_page_artifact_marks_only_ocr_pages_and_is_unchanged_without_them():
    from knot_ingest.chunking import build_page_artifact

    layout = layout_pages(["one", "two", "three"])
    plain = build_page_artifact("d", "c1", layout).model_dump(mode="json", exclude_none=True)
    assert all("text_source" not in p for p in plain["pages"])
    assert plain == build_page_artifact("d", "c1", layout, (LAYER, LAYER, LAYER)).model_dump(mode="json", exclude_none=True)
    marked = build_page_artifact("d", "c1", layout, (LAYER, OCR, LAYER)).model_dump(mode="json", exclude_none=True)
    assert [p.get("text_source") for p in marked["pages"]] == [None, "ocr", None]
