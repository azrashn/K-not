"""Three slides made here (no third-party material): text, table + figure, and a "scanned" picture of text.

    python evaluation/prototypes/slide_region/make_slides.py

Writes sample/slides.pptx and, when Docker and the project's Office renderer image are available, converts it
to sample/slides.pdf with the product's own `visuals.source_pdf` (same container, same limits).
"""

from __future__ import annotations

import io
import os
import random
import shutil
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parents[2] / "src"))

from PIL import Image, ImageDraw, ImageFilter  # noqa: E402

from knot_rag.lesson_video.render import font  # noqa: E402

SAMPLE = HERE / "sample"
INK, GREY = (30, 30, 30), (120, 120, 120)

TEXT_TITLE = "TCP ve UDP karşılaştırması"
TEXT_BULLETS = [
    "TCP bağlantı kurulmadan veri göndermez; önce üçlü el sıkışma yapılır.",
    "UDP bağlantı kurmadan gönderir ve kaybolan paketleri yeniden göndermez.",
    "TCP tıkanıklık denetimi uygular: gönderici, ağ yoğunlaştığında gönderim hızını düşürür ve "
    "kayıp azalınca pencereyi yeniden büyütür.",
    "Akış denetimi alıcının arabelleğinin taşmasını önler.",
    "DNS sorguları çoğunlukla UDP üzerinden taşınır.",
]
TEXT_SUMMARY = "Özet: Akış denetimi alıcının arabelleğinin taşmasını önler."
TABLE = [("Protokol", "Taşıma", "Port", "Görev"), ("HTTP", "TCP", "80", "Web sayfası"),
         ("DNS", "UDP", "53", "Alan adı çözme"), ("SMTP", "TCP", "25", "E-posta gönderme")]
FIGURE = ["İstemci SYN segmenti gönderir", "Sunucu SYN-ACK segmenti ile yanıt verir", "Bağlantı kurulur, veri akar"]
SCAN = ["Yığın (stack) veri yapısı", "Son eklenen eleman ilk çıkar (LIFO).", "push işlemi en üste eleman ekler.",
        "pop işlemi en üstteki elemanı çıkarır.", "Boş yığında pop işlemi hata verir."]


def scan_png() -> bytes:
    """Text drawn as pixels, then tilted and speckled like a scan. Fixed seed: the same picture every time."""
    img = Image.new("RGB", (1600, 900), (246, 244, 238))
    draw = ImageDraw.Draw(img)
    draw.text((110, 80), SCAN[0], font=font("bold", 66), fill=INK)
    for i, line in enumerate(SCAN[1:]):
        draw.text((130, 250 + i * 130), line, font=font("sans", 46), fill=INK)
    img = img.rotate(0.7, resample=Image.BICUBIC, fillcolor=(246, 244, 238))
    rng, px = random.Random(7), img.load()
    for _ in range(5000):
        px[rng.randrange(img.width), rng.randrange(img.height)] = GREY
    out = io.BytesIO()
    img.filter(ImageFilter.GaussianBlur(0.6)).convert("L").save(out, "PNG")
    return out.getvalue()


def build_pptx(dest: Path) -> None:
    from pptx import Presentation
    from pptx.enum.shapes import MSO_SHAPE
    from pptx.util import Inches, Pt

    deck = Presentation()
    deck.slide_width, deck.slide_height = Inches(13.333), Inches(7.5)

    def box(slide, text, x, y, w, h, size):
        shape = slide.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h))
        shape.text_frame.word_wrap = True
        shape.text_frame.text = text
        shape.text_frame.paragraphs[0].font.size = Pt(size)
        return shape

    a = deck.slides.add_slide(deck.slide_layouts[6])
    box(a, TEXT_TITLE, 0.7, 0.4, 11.5, 0.9, 36)
    body = box(a, TEXT_BULLETS[0], 0.7, 1.5, 11.5, 4.4, 22)
    for text in TEXT_BULLETS[1:]:
        body.text_frame.add_paragraph().text = text
    for p in body.text_frame.paragraphs:
        p.font.size, p.space_after = Pt(22), Pt(12)
    box(a, TEXT_SUMMARY, 0.7, 6.4, 11.5, 0.6, 18)

    b = deck.slides.add_slide(deck.slide_layouts[6])
    box(b, "Uygulama protokolleri ve bağlantı kurulumu", 0.7, 0.4, 11.5, 0.9, 32)
    table = b.shapes.add_table(len(TABLE), 4, Inches(0.7), Inches(1.5), Inches(11.5), Inches(2.2)).table
    for r, row in enumerate(TABLE):
        for c, value in enumerate(row):
            table.cell(r, c).text = value
            table.cell(r, c).text_frame.paragraphs[0].font.size = Pt(20)
    for i, text in enumerate(FIGURE):
        shape = b.shapes.add_shape(MSO_SHAPE.RECTANGLE, Inches(0.7 + i * 4.2), Inches(4.9), Inches(3.1), Inches(1.4))
        shape.text_frame.word_wrap = True
        shape.text_frame.text = text
        shape.text_frame.paragraphs[0].font.size = Pt(18)
        if i:
            b.shapes.add_shape(MSO_SHAPE.RIGHT_ARROW, Inches(0.7 + i * 4.2 - 1.0), Inches(5.4), Inches(0.9), Inches(0.4))

    c = deck.slides.add_slide(deck.slide_layouts[6])
    c.shapes.add_picture(io.BytesIO(scan_png()), 0, 0, deck.slide_width, deck.slide_height)
    dest.parent.mkdir(parents=True, exist_ok=True)
    deck.save(str(dest))


def convert(pptx: Path, dest: Path) -> str | None:
    """None when converted, else why not."""
    from fastapi import HTTPException

    from knot_rag.visuals import Visual, source_pdf

    with tempfile.TemporaryDirectory() as tmp:
        previous = os.environ.get("STORAGE_ROOT")
        os.environ["STORAGE_ROOT"] = tmp
        try:
            original = Path(tmp) / "materials" / "ornek" / "original.pptx"
            original.parent.mkdir(parents=True)
            shutil.copyfile(pptx, original)
            pdf = source_pdf(Visual(course_id="ornek", material_id="file_ornek", version="0" * 64,
                                    storage_key="materials/ornek/original.pptx", page=1))[0]
            shutil.copyfile(pdf, dest)
        except HTTPException as exc:
            return f"PPTX, PDF'e çevrilemedi ({exc.detail}): Docker ya da knot-office-renderer imajı yok."
        finally:
            if previous is None:
                os.environ.pop("STORAGE_ROOT", None)
            else:
                os.environ["STORAGE_ROOT"] = previous
    return None


if __name__ == "__main__":
    build_pptx(SAMPLE / "slides.pptx")
    problem = convert(SAMPLE / "slides.pptx", SAMPLE / "slides.pdf")
    print(problem or "sample/slides.pptx ve sample/slides.pdf yazıldı.")
