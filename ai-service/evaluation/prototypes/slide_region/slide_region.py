"""Prototype (Plan V1-0): narration sentence -> the region of the source slide that carries it.

    python evaluation/prototypes/slide_region/slide_region.py [--ocr auto|yok] [--out DIR]

Outside the product: imports product modules, changes none. Rules:
* A sentence the page does not support gives no scene (same claim check as the product), with the reason.
* A region is shown only when its OWN text supports the sentence and reading the rectangle again gives the same text.
* Otherwise: the whole page with line marks, and the result says so. Nothing is scored, no percentage is written.
"""

from __future__ import annotations

import argparse
import csv
import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
import xml.etree.ElementTree as ET
from dataclasses import dataclass
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parents[2] / "src"))

from PIL import Image, ImageDraw  # noqa: E402

from knot_ingest import ocr as product_ocr  # noqa: E402
from knot_rag.claim_check import check_claim  # noqa: E402
from knot_rag.lesson_video.config import LessonVideoSettings  # noqa: E402
from knot_rag.lesson_video.lines import clean_text  # noqa: E402
from knot_rag.lesson_video.render import font, tokens, wrap_pixels  # noqa: E402
from knot_rag.text import content_tokens, fold, stem, stem_in, stem_set  # noqa: E402

REGION, FALLBACK, NO_SCENE = "BOLGE", "TAM_SAYFA_SATIR", "SAHNE_YOK"
GOOD = ("SUPPORTED", "ANCHORED")


def acceptable(support: dict, has_line: bool) -> tuple[bool, int | None]:
    """The page-level rule of lesson_video/script.py as it stood when this prototype was measured (main,
    12 Dec 2026). Kept here so the prototype's results do not change when the product rule changes."""
    label, reason = support.get("label"), support.get("reason")
    if label in GOOD:
        return True, None
    if label == "PARTIAL" and reason == "WRONG_SOURCE_CITED":
        suggested = support.get("suggested_sources") or []
        return (True, suggested[0]) if suggested else (False, None)
    if label == "PARTIAL" and not support.get("missing_terms") and not support.get("unmatched_numbers") \
            and not support.get("negation_mismatch"):
        return (reason != "TOO_SHORT_TO_CHECK" or has_line), None
    return False, None


DPI = 96            # output picture
OCR_DPI = 200       # same default as INGEST_OCR_DPI
PAD_PT = 3.0
MAX_LINES = 3       # longest run of neighbouring lines tried as one region
MIN_CELLS = 3       # fewer columns than this is read as text columns, not as a table

Box = tuple[float, float, float, float]


class ToolMissing(RuntimeError):
    """An external program is not installed or refused the file; the message says what could not be done."""


@dataclass(frozen=True)
class Line:
    text: str
    box: Box         # PDF points, origin top left
    block: int


@dataclass(frozen=True)
class Region:
    lines: tuple[Line, ...]
    kind: str        # "satir" | "satirlar" | "tablo_satiri" | "tablo_satiri+baslik"

    @property
    def text(self) -> str:
        return " ".join(line.text for line in self.lines)


@dataclass
class PageText:
    width: float
    height: float
    lines: list[Line]
    source: str      # "metin katmani" | "ocr:<engine>" | "yok"
    note: str = ""


def run(args: list[str], what: str) -> bytes:
    try:
        return subprocess.run(args, capture_output=True, timeout=120, check=True,
                              creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0).stdout
    except (subprocess.SubprocessError, OSError) as exc:
        raise ToolMissing(f"{what} yapılamadı ({Path(args[0]).name} çalışmadı).") from exc


# ── Reading the page ─────────────────────────────────────────────────────────────────────────────

def parse_layout(xml_bytes: bytes) -> PageText:
    """Like the product's parse_bbox_layout, but keeps the block of a line and short cells such as "80"."""
    page = next(el for el in ET.fromstring(xml_bytes).iter() if el.tag.endswith("page"))
    lines = []
    for number, block in enumerate(el for el in page.iter() if el.tag.endswith("block")):
        for el in block:
            text = clean_text(" ".join(w.text or "" for w in el))
            if text:
                lines.append(Line(text, tuple(float(el.get(k)) for k in ("xMin", "yMin", "xMax", "yMax")), number))
    return PageText(float(page.get("width")), float(page.get("height")), lines, "metin katmani" if lines else "yok")


def layer_page(pdf: Path, page: int, pdftotext: str | None) -> PageText:
    if not pdftotext:
        raise ToolMissing("Poppler (pdftotext) kurulu değil: sayfadaki satır kutuları okunamadı.")
    return parse_layout(run([pdftotext, "-bbox-layout", "-enc", "UTF-8", "-f", str(page), "-l", str(page), str(pdf), "-"],
                            "Satır kutularını okuma"))


def render_page(pdf: Path, page: int, dpi: int, pdftoppm: str | None) -> Image.Image:
    if not pdftoppm:
        raise ToolMissing("Poppler (pdftoppm) kurulu değil: sayfa görüntüsü üretilemedi.")
    with tempfile.TemporaryDirectory() as tmp:
        base = Path(tmp) / "page"
        run([pdftoppm, "-f", str(page), "-l", str(page), "-singlefile", "-png", "-r", str(dpi), str(pdf), str(base)], "Sayfa görüntüsü")
        return Image.open(base.with_suffix(".png")).convert("RGB")


def scale_matches(image: Image.Image, page: PageText, dpi: int) -> bool:
    """The picture and the boxes must describe the same page (a crop box or a rotation breaks this)."""
    return abs(image.width - page.width * dpi / 72) <= 2 and abs(image.height - page.height * dpi / 72) <= 2


def with_blocks(rows: list[tuple[str, Box]]) -> list[Line]:
    """OCR gives loose lines: a line joins the block of the line above when it is close below and overlaps it."""
    out: list[Line] = []
    for text, box in sorted(rows, key=lambda r: (r[1][1], r[1][0])):
        block = len(out)
        for prev in reversed(out):
            gap, height = box[1] - prev.box[3], prev.box[3] - prev.box[1]
            if -height / 2 <= gap <= height * 0.6 and min(box[2], prev.box[2]) > max(box[0], prev.box[0]):
                block = prev.block
                break
        out.append(Line(text, box, block))
    return out


def parse_tesseract_tsv(tsv: str) -> list[tuple[str, Box]]:
    """Word rows (level 5) of `tesseract ... tsv` -> lines with the union box, in pixels."""
    groups: dict[tuple, list[dict]] = {}
    for row in csv.DictReader(io.StringIO(tsv), delimiter="\t", quoting=csv.QUOTE_NONE):
        if row["level"] == "5" and row["text"].strip() and float(row["conf"]) >= 0:
            groups.setdefault((row["block_num"], row["par_num"], row["line_num"]), []).append(row)
    out = []
    for words in groups.values():
        boxes = [(int(w["left"]), int(w["top"]), int(w["left"]) + int(w["width"]), int(w["top"]) + int(w["height"])) for w in words]
        out.append((clean_text(" ".join(w["text"] for w in words)), union(boxes)))
    return out


def union(boxes) -> Box:
    boxes = list(boxes)
    return min(b[0] for b in boxes), min(b[1] for b in boxes), max(b[2] for b in boxes), max(b[3] for b in boxes)


def ocr_engine(choice: str = "auto") -> str | None:
    if choice == "yok":
        return None
    if shutil.which("tesseract"):
        return "tesseract"
    return "rapidocr" if product_ocr._rapidocr() is not None else None


def ocr_image(image: Image.Image, engine: str) -> list[tuple[str, Box]]:
    """[(line text, pixel box)]. The product's readers drop the boxes; here they are kept."""
    with tempfile.TemporaryDirectory() as tmp:
        png = Path(tmp) / "in.png"
        image.save(png)
        if engine == "tesseract":
            return parse_tesseract_tsv(run(["tesseract", str(png), "stdout", "-l", "tur+eng", "--psm", "6", "tsv"], "OCR").decode("utf-8", "replace"))
        result = product_ocr._rapidocr()(str(png))
        if getattr(result, "boxes", None) is None:
            return []
        return [(clean_text(t), union((p[0], p[1], p[0], p[1]) for p in quad))
                for quad, t, sc in zip(result.boxes.tolist(), result.txts, result.scores) if float(sc) >= product_ocr.RAPIDOCR_MIN_SCORE]


def read_page(pdf: Path, page: int, settings: LessonVideoSettings, engine: str | None) -> PageText:
    """Text layer first; a page without one is read by OCR when an engine is installed."""
    got = layer_page(pdf, page, settings.pdftotext)
    if got.lines:
        return got
    if engine is None:
        got.note = "Sayfada metin katmanı yok ve OCR (Tesseract ya da RapidOCR) kurulu değil ya da kapalı."
        return got
    image = render_page(pdf, page, OCR_DPI, settings.pdftoppm)
    if not scale_matches(image, got, OCR_DPI):
        got.note = "OCR görüntüsü ile sayfa ölçüsü uyuşmuyor; OCR kutuları kullanılmadı."
        return got
    k = 72 / OCR_DPI
    got.lines = with_blocks([(t, tuple(v * k for v in box)) for t, box in ocr_image(image, engine)])
    got.source = f"ocr:{engine}" if got.lines else "yok"
    got.note = "Metin görüntüden okundu; küçük okuma hataları olabilir." if got.lines else "OCR bu sayfada metin bulamadı."
    return got


# ── Choosing a region ────────────────────────────────────────────────────────────────────────────

def table_rows(lines: list[Line]) -> list[list[Line]]:
    """Rows of at least MIN_CELLS single-line cells standing on one height, only inside a run of three or
    more rows with the same number of cells. The first row of a run is its header."""
    rows: list[list[Line]] = []
    for line in sorted(lines, key=lambda l: (l.box[1] + l.box[3]) / 2):
        middle = (line.box[1] + line.box[3]) / 2
        if rows and rows[-1][0].box[1] <= middle <= rows[-1][0].box[3]:
            rows[-1].append(line)
        else:
            rows.append([line])
    runs: list[list[list[Line]]] = []
    for row in rows:
        row.sort(key=lambda l: l.box[0])
        if runs and len(runs[-1][-1]) == len(row):
            runs[-1].append(row)
        else:
            runs.append([row])
    return next((r for r in runs if len(r) >= 3 and len(r[0]) >= MIN_CELLS), [])


def candidates(page: PageText) -> list[Region]:
    out = [Region((line,), "satir") for line in page.lines]
    for size in range(2, MAX_LINES + 1):
        for i in range(len(page.lines) - size + 1):
            part = tuple(page.lines[i:i + size])
            if len({line.block for line in part}) == 1:
                out.append(Region(part, "satirlar"))
    rows = table_rows(page.lines)
    for row in rows[1:]:
        out += [Region(tuple(row), "tablo_satiri"), Region((*rows[0], *row), "tablo_satiri+baslik")]
    return out


def carries(say: str, text: str, page: PageText) -> bool:
    """claim_check lets one word of a supported sentence be missing. For a region that word must be missing from
    the whole page: one that stands elsewhere on it ("DNS" for the HTTP row of a table) means the wrong place."""
    support = check_claim(say, [text])
    on_page = stem_set(" ".join(line.text for line in page.lines))
    return support["label"] in GOOD and not any(stem_in(stem(fold(w)), on_page) for w in support["missing_terms"])


def choose(say: str, page: PageText) -> tuple[Region | None, list[Line], str]:
    """(region, lines to mark when there is none, why there is none). Sets of words decide, not a score: of the
    regions that carry the sentence, one is dropped when another holds all its matched words and more; the
    smallest of the rest wins; two different ones of the same size are a tie and nothing is picked."""
    wanted = stem_set(say)
    passing = [(r, wanted & stem_set(r.text)) for r in candidates(page) if carries(say, r.text, page)]
    passing = [(r, m) for r, m in passing if not any(m < other for _, other in passing)]
    if not passing:
        near = [line for line in page.lines if len(wanted & stem_set(line.text)) >= 2]
        return None, near, "Cümleyi tek başına taşıyan bir bölge yok; sözcükleri sayfanın ayrı yerlerinde."
    size = min(len(r.lines) for r, _ in passing)
    smallest = [r for r, _ in passing if len(r.lines) == size]
    if len(smallest) > 1:
        lines = list(dict.fromkeys(line for r in smallest for line in r.lines))
        return None, lines, f"Aynı bilgi {len(smallest)} ayrı yerde bulundu; hangisinin anlatıldığı belirsiz."
    return smallest[0], [], ""


# ── Checking the rectangle ───────────────────────────────────────────────────────────────────────

def padded(box: Box, page: PageText, pad: float = PAD_PT) -> Box:
    return max(0.0, box[0] - pad), max(0.0, box[1] - pad), min(page.width, box[2] + pad), min(page.height, box[3] + pad)


def region_boxes(region: Region) -> list[Box]:
    """One rectangle per run of lines; header and data row of a table stay two rectangles."""
    if region.kind == "tablo_satiri+baslik":
        half = len(region.lines) // 2
        return [union(line.box for line in region.lines[:half]), union(line.box for line in region.lines[half:])]
    return [union(line.box for line in region.lines)]


def reread(pdf: Path, number: int, page: PageText, boxes: list[Box], settings: LessonVideoSettings, engine: str | None) -> str:
    """What the rectangles say when read again on their own: Poppler's crop, or OCR of the cropped picture."""
    if page.source.startswith("ocr:"):
        image, k = render_page(pdf, number, OCR_DPI, settings.pdftoppm), OCR_DPI / 72
        return " ".join(t for box in boxes for t, _ in ocr_image(image.crop(tuple(round(v * k) for v in padded(box, page, 8))), engine))
    parts = []
    for x0, y0, x1, y1 in boxes:
        crop = ["-x", str(int(x0)), "-y", str(int(y0)), "-W", str(int(x1 - x0) + 2), "-H", str(int(y1 - y0) + 2)]
        parts.append(run([settings.pdftotext, "-r", "72", *crop, "-enc", "UTF-8", "-f", str(number), "-l", str(number), str(pdf), "-"], "Bölgeyi yeniden okuma").decode("utf-8", "replace"))
    return clean_text(" ".join(parts))


def verify_region(say: str, region: Region, again: str) -> tuple[bool, str]:
    lost = [t for t in dict.fromkeys(content_tokens(region.text)) if t not in content_tokens(again)]
    if lost:
        return False, "Kutu yeniden okununca seçilen metin tam çıkmadı: " + ", ".join(lost[:4])
    if check_claim(say, [again])["label"] not in GOOD:
        return False, "Kutudan okunan metin cümleyi desteklemiyor."
    return True, "Kutu yeniden okundu: seçilen metnin tamamı içinde ve cümleyi destekliyor."


def shape_around(pptx: Path | None, number: int, boxes: list[Box]) -> dict | None:
    """The smallest PPTX shape with text whose own rectangle (EMU / 12700 = points) holds the region."""
    if pptx is None or not pptx.is_file() or len(boxes) != 1:
        return None
    try:
        from pptx import Presentation
    except ImportError:   # development-only dependency
        return None
    x0, y0, x1, y1 = boxes[0]
    found = []
    for shape in Presentation(str(pptx)).slides[number - 1].shapes:
        if not shape.has_text_frame or not shape.text_frame.text.strip() or None in (shape.left, shape.top):
            continue
        box = tuple(v / 12700 for v in (shape.left, shape.top, shape.left + shape.width, shape.top + shape.height))
        if box[0] - 1 <= x0 and box[1] - 1 <= y0 and box[2] + 1 >= x1 and box[3] + 1 >= y1:
            found.append(((box[2] - box[0]) * (box[3] - box[1]), shape.name, box))
    if not found:
        return None
    _, name, box = min(found)
    return {"ad": name, "kutu_pt": [round(v, 1) for v in box]}


# ── One scene ────────────────────────────────────────────────────────────────────────────────────

def decide(say: str, pdf: Path, number: int, settings: LessonVideoSettings, engine: str | None, pptx: Path | None = None) -> tuple[dict, PageText | None]:
    result = {"cumle": say, "sayfa": number, "sonuc": NO_SCENE, "neden": "", "metin_kaynagi": "yok", "bolge": None,
              "isaretli_satirlar": [], "dogrulama": None}
    try:
        page = read_page(pdf, number, settings, engine)
    except ToolMissing as exc:
        result["neden"] = str(exc)
        return result, None
    result["metin_kaynagi"] = page.source
    if not page.lines:
        result["neden"] = page.note or "Sayfada okunabilir metin yok."
        return result, page
    support = check_claim(say, [" ".join(line.text for line in page.lines)])
    if not acceptable(support, False)[0]:
        missing = support["missing_terms"] + support["unmatched_numbers"]
        result["neden"] = "Cümlenin kaynakta karşılığı yok." + (f" Kaynakta bulunmayan: {', '.join(missing)}." if missing else "")
        return result, page
    region, near, why = choose(say, page)
    if region is not None:
        boxes = [padded(b, page) for b in region_boxes(region)]
        try:
            ok, text = verify_region(say, region, reread(pdf, number, page, boxes, settings, engine))
        except ToolMissing as exc:
            ok, text = False, str(exc)
        result["dogrulama"] = {"gecti": ok, "aciklama": text}
        if ok:
            result.update(sonuc=REGION, neden="Bölgenin kendi metni cümleyi taşıyor.", bolge={
                "tur": region.kind, "metin": [line.text for line in region.lines],
                "kutular_pt": [[round(v, 1) for v in b] for b in boxes], "sekil": shape_around(pptx, number, region_boxes(region))})
            return result, page
        near, why = list(region.lines), text
    result.update(sonuc=FALLBACK, neden=why,
                  isaretli_satirlar=[{"metin": line.text, "kutu_pt": [round(v, 1) for v in padded(line.box, page)]} for line in near])
    return result, page


def draw(result: dict, pdf: Path, page: PageText, settings: LessonVideoSettings, dest: Path) -> str | None:
    """Writes the marked picture; returns a problem in words, or None."""
    if result["sonuc"] == NO_SCENE:
        return None
    try:
        image = render_page(pdf, result["sayfa"], DPI, settings.pdftoppm)
    except ToolMissing as exc:
        return str(exc)
    c, k = tokens("light"), DPI / 72
    is_region = result["sonuc"] == REGION
    boxes = result["bolge"]["kutular_pt"] if is_region else [s["kutu_pt"] for s in result["isaretli_satirlar"]]
    color = c["accent"] if is_region else c["gevesek"]
    problem = None
    if not scale_matches(image, page, DPI):
        boxes, problem = [], "Görüntü ile koordinat ölçeği uyuşmuyor; vurgu çizilmedi."
    overlay = Image.new("RGBA", image.size, (0, 0, 0, 0))
    pen = ImageDraw.Draw(overlay)
    for box in boxes:
        pen.rectangle(tuple(round(v * k) for v in box), fill=(*color, 60 if is_region else 24), outline=(*color, 255), width=3 if is_region else 2)
    if is_region and boxes and result["bolge"]["sekil"]:
        pen.rectangle(tuple(round(v * k) for v in result["bolge"]["sekil"]["kutu_pt"]), outline=(*color, 255), width=1)
    image = Image.alpha_composite(image.convert("RGBA"), overlay).convert("RGB")

    band = 150
    out = Image.new("RGB", (image.width, image.height + band), c["surface"])
    out.paste(image, (0, 0))
    pen = ImageDraw.Draw(out)
    pen.line((0, image.height, out.width, image.height), fill=c["line"], width=1)
    label = "BÖLGE DOĞRULANDI" if is_region else "TAM SAYFA + SATIR VURGUSU (bölge güvenilir bulunamadı)"
    pen.text((24, image.height + 12), label, font=font("mono", 18), fill=color)
    y = image.height + 42
    for text in wrap_pixels(result["cumle"], font("sans", 24), out.width - 48, max_lines=2):
        pen.text((24, y), text, font=font("sans", 24), fill=c["ink"])
        y += 32
    pen.text((24, image.height + 116), problem or result["neden"], font=font("sans", 18), fill=c["ink-3"])
    dest.parent.mkdir(parents=True, exist_ok=True)
    out.quantize(64, dither=Image.Dither.NONE).save(dest, "PNG", optimize=True)
    return problem


SCENES = [  # (name, slide, sentence): written by hand, standing in for the model's narration
    ("a1-tek-satir", 1, "DNS sorguları çoğunlukla UDP üzerinden taşınır."),
    ("a2-iki-satira-bolunen", 1, "TCP tıkanıklık denetimi ile ağ yoğunlaştığında gönderim hızını düşürür, kayıp azalınca pencereyi büyütür."),
    ("a3-iki-yerde", 1, "Akış denetimi alıcının arabelleğinin taşmasını önler."),
    ("a4-ayri-maddelerden", 1, "UDP kaybolan paketleri yeniden göndermez, TCP ise önce üçlü el sıkışma yapar."),
    ("a5-kaynakta-yok", 1, "QUIC protokolü şifrelemeyi Google sunucularında zorunlu tutar."),
    ("b1-tablo-satiri", 2, "SMTP protokolü TCP taşıma ve 25 port ile e-posta gönderme görevini yapar."),
    ("b4-tablo-baglac-sozcukleri", 2, "SMTP, TCP taşıma protokolü ile 25 numaralı port üzerinden e-posta gönderir."),
    ("b2-sekil-kutusu", 2, "Sunucu, SYN-ACK segmenti ile istemciye yanıt verir."),
    ("b3-yanlis-satir-karisimi", 2, "DNS, TCP taşıma protokolü ile 80 portundan web sayfası gönderir."),
    ("c1-taranmis-iki-ek-sozcuk", 3, "Yığında push işlemi en üste yeni eleman ekler."),
    ("c2-taranmis-bolge", 3, "Son eklenen eleman ilk çıkar."),
    ("c3-taranmis-kaynakta-yok", 3, "Kuyruk yapısında ilk giren eleman dairesel dizide saklanır."),
]


def main() -> int:
    ap = argparse.ArgumentParser(description="Anlatım cümlesi -> slayt bölgesi (prototip)")
    ap.add_argument("--ocr", choices=("auto", "yok"), default="auto")
    ap.add_argument("--out", type=Path, default=HERE / "output")
    args = ap.parse_args()
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    pdf, pptx = HERE / "sample" / "slides.pdf", HERE / "sample" / "slides.pptx"
    if not pdf.is_file():
        print("sample/slides.pdf yok. Önce make_slides.py çalıştırılmalı (Docker + knot-office-renderer ister).")
        return 1
    settings, engine = LessonVideoSettings(), ocr_engine(args.ocr)
    tools = {"pdftotext": bool(settings.pdftotext), "pdftoppm": bool(settings.pdftoppm), "ocr": engine or "yok"}
    print("Araçlar:", tools)
    results = []
    for name, number, say in SCENES:
        result, page = decide(say, pdf, number, settings, engine, pptx)
        dest = args.out / f"{name}.png"
        problem = draw(result, pdf, page, settings, dest) if page else None
        result = {"sahne": name, **result, "goruntu": dest.name if result["sonuc"] != NO_SCENE and dest.is_file() else None, "cizim_sorunu": problem}
        results.append(result)
        print(f"{name}: {result['sonuc']} · {result['neden']}")
    args.out.mkdir(parents=True, exist_ok=True)
    (args.out / "sonuc.json").write_text(json.dumps({"araclar": tools, "sahneler": results}, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    return 0


if __name__ == "__main__":
    sys.exit(main())
