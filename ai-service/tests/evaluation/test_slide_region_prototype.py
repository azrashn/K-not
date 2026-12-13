"""Slide-region prototype (evaluation/prototypes/slide_region): choosing and checking a region. No model is called."""

import importlib.util
import json
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2] / "evaluation" / "prototypes" / "slide_region"
PDF, PPTX = ROOT / "sample" / "slides.pdf", ROOT / "sample" / "slides.pptx"
spec = importlib.util.spec_from_file_location("slide_region_prototype", ROOT / "slide_region.py")
sr = importlib.util.module_from_spec(spec)
sys.modules[spec.name] = sr   # dataclasses look their module up by name
spec.loader.exec_module(sr)

SETTINGS = sr.LessonVideoSettings()


def poppler_reads_the_sample() -> bool:
    try:
        return bool(SETTINGS.pdftoppm and sr.layer_page(PDF, 1, SETTINGS.pdftotext).lines)
    except sr.ToolMissing:   # missing, or a build without -bbox-layout (Xpdf)
        return False


def why_no_sample() -> str | None:
    if not PDF.is_file():   # project rule: no PDF is committed outside tests/ingest/fixtures
        return "sample/slides.pdf repoda yok; make_slides.py ile üretilir"
    return None if poppler_reads_the_sample() else "Poppler not installed"


NO_SAMPLE = why_no_sample()
needs_sample = pytest.mark.skipif(NO_SAMPLE is not None, reason=NO_SAMPLE or "")


def page(*rows) -> "sr.PageText":
    """rows: (text, block) one under another, or (text, block, x, y) for a cell."""
    lines = []
    for i, row in enumerate(rows):
        x, y = row[2:] if len(row) == 4 else (50, 50 + i * 30)
        lines.append(sr.Line(row[0], (x, y, x + 100, y + 20), row[1]))
    return sr.PageText(960, 540, lines, "metin katmani")


def table(*rows):
    return page(*[(cell, r * 10 + c, 50 + c * 200, 50 + r * 40) for r, row in enumerate(rows) for c, cell in enumerate(row)])


PORTS = table(("Protokol", "Taşıma", "Port"), ("HTTP", "TCP", "80"), ("DNS", "UDP", "53"))


def test_the_smallest_line_that_carries_the_sentence_is_chosen():
    region, _, _ = sr.choose("Akış denetimi arabellek taşmasını önler.", page(("Tıkanıklık denetimi ağı korur", 0), ("Akış denetimi arabellek taşmasını önler", 0)))
    assert [line.text for line in region.lines] == ["Akış denetimi arabellek taşmasını önler"]


def test_a_wrapped_sentence_takes_both_lines_but_never_crosses_a_block():
    say = "Gönderici hızını düşürür, pencereyi büyütür."
    region, _, _ = sr.choose(say, page(("Gönderici hızını düşürür", 0), ("pencereyi yeniden büyütür", 0)))
    assert len(region.lines) == 2 and len(sr.region_boxes(region)) == 1
    region, near, why = sr.choose(say, page(("Gönderici hızını düşürür", 0), ("pencereyi yeniden büyütür", 1)))
    assert region is None and len(near) == 2 and "ayrı yerlerinde" in why


def test_the_same_text_in_two_places_is_not_guessed():
    text = "Akış denetimi arabellek taşmasını önler"
    region, near, why = sr.choose(text + ".", page((text, 0), ("Başka bir satır", 1), ("Özet: " + text, 2)))
    assert region is None and len(near) == 2 and "belirsiz" in why


def test_a_table_fact_takes_its_own_row_with_the_header():
    region, _, _ = sr.choose("DNS protokolü UDP taşıma ve 53 port kullanır.", PORTS)
    assert region.kind == "tablo_satiri+baslik" and region.lines[-1].text == "53"
    assert len(sr.region_boxes(region)) == 2


def test_a_fact_mixed_from_two_rows_gets_no_region():
    assert sr.choose("DNS protokolü TCP taşıma ve 80 port kullanır.", PORTS)[0] is None


def test_two_text_columns_are_not_read_as_a_table():
    assert sr.table_rows(table(("a b", "c d"), ("e f", "g h"), ("i j", "k l")).lines) == []


def test_a_rectangle_that_reads_differently_is_refused():
    region = sr.Region((sr.Line("Akış denetimi arabellek taşmasını önler", (0, 0, 10, 10), 0),), "satir")
    say = "Akış denetimi arabellek taşmasını önler."
    assert sr.verify_region(say, region, "Akış denetimi arabellek taşmasını önler")[0]
    assert not sr.verify_region(say, region, "denetimi arabellek")[0]   # a shifted box


def test_tesseract_words_become_lines_with_one_box():
    head = "level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext"
    rows = ["4\t1\t1\t1\t1\t0\t10\t10\t90\t20\t-1\t", "5\t1\t1\t1\t1\t1\t10\t12\t40\t18\t96\tSon", "5\t1\t1\t1\t1\t2\t60\t10\t40\t20\t91\teklenen",
            "5\t1\t1\t1\t2\t1\t10\t50\t30\t20\t90\tilk"]
    assert sr.parse_tesseract_tsv("\n".join([head, *rows])) == [("Son eklenen", (10, 10, 100, 30)), ("ilk", (10, 50, 40, 70))]


def test_missing_poppler_is_said_in_words_not_raised(monkeypatch):
    monkeypatch.setenv("PDFTOPPM_PATH", "yok-boyle-bir-arac")
    monkeypatch.setenv("PDFTOTEXT_PATH", "yok-boyle-bir-arac")
    result, got = sr.decide("DNS sorguları çoğunlukla UDP üzerinden taşınır.", PDF, 1, sr.LessonVideoSettings(), None)
    assert result["sonuc"] == sr.NO_SCENE and result["neden"] and got is None


def test_the_result_holds_no_score():
    text = (ROOT / "output" / "sonuc.json").read_text(encoding="utf-8")
    assert "%" not in text and not any(k in text for k in ("coverage", "score", "conf", "puan", "güven"))
    assert len(json.loads(text)["sahneler"]) == len(sr.SCENES)


@needs_sample
@pytest.mark.parametrize("name, expected", [
    ("a1-tek-satir", sr.REGION), ("a2-iki-satira-bolunen", sr.REGION), ("a3-iki-yerde", sr.FALLBACK), ("a4-ayri-maddelerden", sr.FALLBACK),
    ("a5-kaynakta-yok", sr.NO_SCENE), ("b1-tablo-satiri", sr.REGION), ("b2-sekil-kutusu", sr.REGION), ("b3-yanlis-satir-karisimi", sr.FALLBACK)])
def test_sample_slides_with_a_text_layer(tmp_path, name, expected):
    number, say = next((n, s) for key, n, s in sr.SCENES if key == name)
    result, got = sr.decide(say, PDF, number, SETTINGS, None, PPTX)
    assert result["sonuc"] == expected and result["neden"]
    assert (result["bolge"] is not None) == (expected == sr.REGION)
    assert sr.draw(result, PDF, got, SETTINGS, tmp_path / "x.png") is None
    assert (tmp_path / "x.png").is_file() == (expected != sr.NO_SCENE)


@needs_sample
def test_a_scanned_slide_without_ocr_gives_no_scene_and_says_why():
    result, _ = sr.decide("Son eklenen eleman ilk çıkar.", PDF, 3, SETTINGS, None)
    assert result["sonuc"] == sr.NO_SCENE and "OCR" in result["neden"]


@pytest.mark.skipif(sr.ocr_engine() is None, reason="Tesseract / RapidOCR not installed")
@needs_sample
def test_a_scanned_slide_with_ocr_gives_a_checked_region():
    result, _ = sr.decide("Son eklenen eleman ilk çıkar.", PDF, 3, SETTINGS, sr.ocr_engine())
    assert result["sonuc"] == sr.REGION and result["metin_kaynagi"].startswith("ocr:")


@needs_sample
def test_a_rotated_page_is_caught_by_the_scale_check(tmp_path):
    from pypdf import PdfWriter

    writer = PdfWriter()
    writer.append(str(PDF), pages=(0, 1))
    writer.pages[0].rotate(90)
    turned = tmp_path / "turned.pdf"
    writer.write(str(turned))
    image = sr.render_page(turned, 1, 72, SETTINGS.pdftoppm)
    assert not sr.scale_matches(image, sr.layer_page(turned, 1, SETTINGS.pdftotext), 72)
