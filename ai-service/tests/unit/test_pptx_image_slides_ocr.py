"""Phase H: slides that are only a picture are read by OCR when asked; slides with text never are."""

import io
import zipfile

import pytest

from knot_rag import unified
from knot_rag.unified import extract_file

P = "http://schemas.openxmlformats.org/presentationml/2006/main"
A = "http://schemas.openxmlformats.org/drawingml/2006/main"
R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
IMAGE_TYPE = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/image"


def deck(slides, target_prefix="../media/"):
    """slides: list of ("text", str) or ("image", media file name)."""
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("[Content_Types].xml", "<Types/>")
        ids = "".join(f'<p:sldId id="{i + 255}" r:id="r{i}"/>' for i in range(1, len(slides) + 1))
        z.writestr("ppt/presentation.xml", f'<p:presentation xmlns:p="{P}" xmlns:r="{R}"><p:sldIdLst>{ids}</p:sldIdLst></p:presentation>')
        z.writestr("ppt/_rels/presentation.xml.rels", "<Relationships>" + "".join(
            f'<Relationship Id="r{i}" Target="slides/slide{i}.xml"/>' for i in range(1, len(slides) + 1)) + "</Relationships>")
        for i, (kind, value) in enumerate(slides, 1):
            body = (f"<a:p><a:r><a:t>{value}</a:t></a:r></a:p>" if kind == "text" else f'<p:pic><p:blipFill><a:blip r:embed="rIdImg"/></p:blipFill></p:pic>')
            z.writestr(f"ppt/slides/slide{i}.xml", f'<p:sld xmlns:p="{P}" xmlns:a="{A}" xmlns:r="{R}"><p:cSld><p:spTree>{body}</p:spTree></p:cSld></p:sld>')
            if kind == "image":
                z.writestr(f"ppt/slides/_rels/slide{i}.xml.rels",
                           f'<Relationships><Relationship Id="rIdImg" Type="{IMAGE_TYPE}" Target="{target_prefix}{value}"/></Relationships>')
                z.writestr(f"ppt/media/{value}", b"\x89PNG fake")
    return buf.getvalue()


SLIDES = [("text", "Evaporation converts liquid water to gas."), ("image", "image1.png"), ("image", "logo.png")]
READ = {b"\x89PNG fake": "Condensation turns water vapour into liquid during the cycle"}


def test_without_ocr_an_image_slide_stays_a_placeholder_exactly_as_before():
    out = extract_file("PPTX", deck(SLIDES))
    assert [o["location"].get("empty") for o in out] == [None, True, True]
    assert all("text_source" not in o["location"] for o in out)


def test_with_ocr_an_image_only_slide_gets_its_text_marked_as_ocr():
    seen = []

    def ocr(image):
        seen.append(image)
        return READ[image]

    out = extract_file("PPTX", deck(SLIDES), ocr=ocr)
    assert out[0]["text"].startswith("Evaporation") and "text_source" not in out[0]["location"]
    assert out[1]["location"] == {"kind": "slide", "slide": 2, "section": "slide_text", "text_source": "ocr",
                                  "char_start": 0, "char_end": len(out[1]["text"])}
    assert "Condensation" in out[1]["text"]
    assert len(seen) == 2  # both picture-only slides were read; the slide with text never was


def test_a_slide_with_text_is_never_read_by_ocr():
    seen = []
    out = extract_file("PPTX", deck([("text", "Only text here, no pictures at all in this one.")]),
                       ocr=lambda image: seen.append(image) or "x")
    assert seen == [] and "text_source" not in out[0]["location"]


def test_ocr_text_shorter_than_the_minimum_leaves_the_slide_empty():
    out = extract_file("PPTX", deck([("image", "logo.png")]), ocr=lambda image: "Logo", ocr_min_chars=30)
    assert out[0]["location"].get("empty") is True and "text_source" not in out[0]["location"]


def test_ocr_budget_and_failures_are_bounded():
    calls = []
    out = extract_file("PPTX", deck(SLIDES[1:]), ocr=lambda i: calls.append(1) or READ[i], ocr_budget=1)
    assert len(calls) == 1 and out[1]["location"].get("empty") is True

    def broken(image):
        raise RuntimeError("decode")

    out = extract_file("PPTX", deck(SLIDES[1:2]), ocr=broken)
    assert out[0]["location"].get("empty") is True


def test_pictures_outside_the_media_folder_are_not_read():
    data = deck([("image", "image1.png")], target_prefix="../../etc/")
    seen = []
    extract_file("PPTX", data, ocr=lambda i: seen.append(i) or "x" * 40)
    assert seen == []


def test_the_extract_route_helper_is_off_by_default_and_follows_the_environment(monkeypatch):
    monkeypatch.delenv("INGEST_OCR_PAGES", raising=False)
    assert unified._slide_ocr() == {}
    monkeypatch.setenv("INGEST_OCR_PAGES", "on")
    from knot_rag import frame_text

    monkeypatch.setattr(frame_text, "available", lambda: False)
    assert unified._slide_ocr() == {}  # package missing: slides stay as they were
    monkeypatch.setattr(frame_text, "available", lambda: True)
    monkeypatch.setenv("INGEST_OCR_MAX_PAGES", "5")
    monkeypatch.setenv("INGEST_OCR_MIN_CHARS", "12")
    got = unified._slide_ocr()
    assert got["ocr_budget"] == 5 and got["ocr_min_chars"] == 12 and callable(got["ocr"])
