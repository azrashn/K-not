from knot_ingest.extraction import garbled_ligature_count, repair_garbled_ligatures


def test_detects_misdecoded_ti_ligatures():
    assert garbled_ligature_count("applica8on layer, EncapsulaDon, Introduc)on") == 3
    assert garbled_ligature_count("The application layer uses encapsulation. iPhone 8 D-day") == 0


def test_page_with_enough_hits_is_repaired():
    raw = "applica8on EncapsulaDon Introduc)on of the transport layer"
    assert repair_garbled_ligatures(raw) == "application Encapsulation Introduction of the transport layer"


def test_clean_or_barely_affected_pages_are_untouched():
    assert repair_garbled_ligatures("Use 8 bits. The x8y token and McDonald stay.") == "Use 8 bits. The x8y token and McDonald stay."
    two = "applica8on and EncapsulaDon only"
    assert repair_garbled_ligatures(two) == two


def test_extract_pdf_repairs_page(monkeypatch):
    from knot_ingest import extraction

    class Page:
        def extract_text(self):
            return "applica8on EncapsulaDon Introduc)on of layers"

    class Reader:
        pages = [Page()]

    monkeypatch.setattr(extraction, "_open", lambda data: Reader())
    doc = extraction.extract_pdf(b"%PDF-1.4", max_pages=5, max_empty_page_ratio=0.5)
    assert doc.page_texts == ["application Encapsulation Introduction of layers"]


def test_real_pdf_with_ti_glyph_decoded_as_digit_is_repaired():
    from pathlib import Path
    from knot_ingest.extraction import extract_pdf

    data = (Path(__file__).parent / "fixtures" / "ligature_ti_as_digit.pdf").read_bytes()
    doc = extract_pdf(data, max_pages=10, max_empty_page_ratio=0.5)
    text = "\n".join(doc.page_texts)
    assert "application" in text and "Encapsulation" in text and "Introduction" in text
    assert garbled_ligature_count(text) == 0


# Computer Networks dersi (canlı test): Mac'ten aktarılan Kurose-Ross slaytlarında her yazı tipi alt kümesi
# "ti"/"tt"/"ft" ligatürünü başka bir karaktere eşler.
import pytest  # noqa: E402

from knot_ingest.extraction import repair_ligature_standins  # noqa: E402


@pytest.mark.parametrize("raw, fixed", [
    ("rou4ng", "routing"), ("conges=on control", "congestion control"), ("ac@on", "action"),
    ("Applica.on Layer", "Application Layer"), ("Applica’on Layer", "Application Layer"),
    ("mul$plexing", "multiplexing"), ("iden@fier", "identifier"), ("desKnaKon", "destination"),
    ("rouKng", "routing"), ("liFle", "little"), ("be{er", "better"), ("transmiRed", "transmitted"),
    ("bo@leneck", "bottleneck"), ("o@en", "often"), ("so9ware", "software"), ("geHng", "getting"),
    ("h=ps://example.org", "https://example.org"), ("h{p://example.org", "http://example.org"),
    ("des/na/on", "destination"), ("no/fy sender", "notify sender"), ("conges/on", "congestion"),
])
def test_ligature_standins_are_repaired(raw, fixed):
    assert repair_ligature_standins([raw]) == [fixed]


@pytest.mark.parametrize("text", [
    "seq=x ACKnum=y+1", "TCP/IP", "client/server", "send/receive", "input/output", "McKeown", "NameValue", "clientSocket", "iPhone", "YouTube", "macOS",
    "www.example.com/search?monkeys&banana", "alice@crepes.fr", "main.c file", "Ankara’da", "e.g. on",
    "Zincirleme yönteminde anahtarlar bağlı bir listede tutulur; güç ve öğrenci ağaçları.",
])
def test_ordinary_text_is_left_alone(text):
    assert repair_ligature_standins([text]) == [text]


def test_a_document_wide_standin_is_repaired_everywhere():
    # "$" stands for "ti" in most places of the document, so u$liza$on is repaired too.
    pages = ["conges$on control", "connec$on setup", "applica$ons", "u$liza$on of the link"]
    assert repair_ligature_standins(pages)[-1] == "utilization of the link"


def test_a_rare_character_is_not_treated_as_a_standin():
    assert repair_ligature_standins(["a$bcd and x$yz"]) == ["a$bcd and x$yz"]


_STANDIN_PAGES = ["conges$on control", "connec$on setup", "applica$ons", "u$liza$on"]


@pytest.mark.parametrize("raw, fixed", [
    ("a $meout and a $mer", "a timeout and a timer"),
    ("iden$fied by", "identified by"), ("a no$fication", "a notification"),
    ("implementa)on of", "implementation of"),
])
def test_further_ligature_shapes(raw, fixed):
    got = repair_ligature_standins(_STANDIN_PAGES + [raw])[-1]
    assert got == fixed


@pytest.mark.parametrize("text", [
    "It costs $5 or $20.", "§understand the goal", "transport§transport", "see (x)on the left", "ab)cd and hex abcd8ef0",
])
def test_bullets_prices_and_parentheses_are_left_alone(text):
    assert repair_ligature_standins(_STANDIN_PAGES + [text])[-1] == text
