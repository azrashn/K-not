"""Frames: the real page image with the narrated line highlighted, a source label and a caption.

Colours come from design_tokens.json, which scripts/export-design-tokens.mjs generates from the CSS
tokens; nothing is copied by hand. No gradient, glow or animated ornament. A highlight is drawn only
for a line that exists on the page (its rectangle comes from the PDF itself), as a frame without a fill so
the text inside keeps its contrast.
"""

from __future__ import annotations

import json
import os
import subprocess
from dataclasses import dataclass, replace
from functools import lru_cache
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

from knot_rag.lesson_video.captions import wrap_two_lines
from knot_rag.lesson_video.figure import ink
from knot_rag.lesson_video.lines import PageLine, PageLines

W, H = 1920, 1080
MARGIN = 48
CAPTION_H = 150
TRACK_TITLE = -0.03  # em, headings
TOKENS_FILE = Path(__file__).with_name("design_tokens.json")

_SANS = ("geist-regular", "geist", "inter-regular", "inter", "segoeui", "arial", "dejavusans")
_SANS_BOLD = ("geist-bold", "geist-semibold", "inter-bold", "inter-semibold", "segoeuib", "arialbd", "dejavusans-bold")
_MONO = ("jetbrainsmono-regular", "jetbrainsmono", "consola", "couri", "dejavusansmono")


class RenderError(RuntimeError):
    pass


@lru_cache(maxsize=2)
def tokens(theme: str) -> dict[str, tuple[int, int, int]]:
    data = json.loads(TOKENS_FILE.read_text(encoding="utf-8"))[theme]
    return {k: tuple(int(v[i:i + 2], 16) for i in (1, 3, 5)) for k, v in data.items()}


def _font_dirs() -> list[Path]:
    dirs = [os.environ.get("LESSON_VIDEO_FONT_DIR", ""), r"C:\Windows\Fonts", "/usr/share/fonts", "/usr/share/fonts/truetype",
            "/Library/Fonts", str(Path.home() / ".fonts"), str(Path(os.environ.get("LOCALAPPDATA", "")) / "Microsoft/Windows/Fonts")]
    return [Path(d) for d in dirs if d and Path(d).is_dir()]


@lru_cache(maxsize=1)
def _font_index() -> dict[str, Path]:
    index: dict[str, Path] = {}
    for folder in _font_dirs():
        for pattern in ("*.ttf", "*.otf", "*/*.ttf", "*/*.otf"):
            for path in folder.glob(pattern):
                index.setdefault(path.stem.lower(), path)
    return index


@lru_cache(maxsize=64)
def font(kind: str, size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    names = {"sans": _SANS, "bold": _SANS_BOLD, "mono": _MONO}[kind]
    index = _font_index()
    for name in names:
        if name in index:
            try:
                return ImageFont.truetype(str(index[name]), size)
            except OSError:
                continue
    return ImageFont.load_default(size)  # last resort: Pillow's bundled face


def text_width(text: str, f, tracking_em: float = 0.0) -> float:
    size = getattr(f, "size", 16)
    return sum(f.getlength(ch) for ch in text) + tracking_em * size * max(0, len(text) - 1) if tracking_em else f.getlength(text)


def draw_tracked(draw: ImageDraw.ImageDraw, xy: tuple[float, float], text: str, f, fill, tracking_em: float = 0.0) -> None:
    """Heading text with letter-spacing (em). Plain `draw.text` when no tracking is asked."""
    if not tracking_em:
        draw.text(xy, text, font=f, fill=fill)
        return
    x, y = xy
    size = getattr(f, "size", 16)
    for ch in text:
        draw.text((x, y), ch, font=f, fill=fill)
        x += f.getlength(ch) + tracking_em * size


def wrap_pixels(text: str, f, max_width: int, tracking_em: float = 0.0, max_lines: int = 3) -> list[str]:
    lines: list[str] = []
    current = ""
    for word in text.split():
        trial = f"{current} {word}".strip()
        if current and text_width(trial, f, tracking_em) > max_width:
            lines.append(current)
            current = word
        else:
            current = trial
    if current:
        lines.append(current)
    if len(lines) > max_lines:
        lines = lines[:max_lines]
        lines[-1] = lines[-1].rstrip(" .,;:") + "…"
    return lines


CROP_PAD_PT = 36.0
CROP_MIN_SHARE = 0.45
PROBE_DPI = 36.0     # small picture of the whole page, only to check its size
SCALE_SLACK_PX = 2
FRAME_PX = 5
ZOOM_HEIGHT = 330
ZOOM_MIN_W, ZOOM_PAD, ZOOM_MAX = 700, 24, 3.0   # enlarged copy of the marked place: room needed, border, factor


@dataclass(frozen=True)
class PageView:
    """The part of the page that is shown: its origin in PDF points and the pixels per point."""
    x0: float
    y0: float
    scale: float
    aligned: bool = True    # False: the picture does not match the page size, nothing may be marked on it


def content_box(page: PageLines) -> tuple[float, float, float, float]:
    """The area holding the page's text lines (plus padding), never smaller than 45 % of the page, so a
    sparse page is zoomed to its content but not blown up. Nothing outside the page is invented."""
    if not page.lines:
        return 0.0, 0.0, page.width, page.height
    x0 = min(l.x0 for l in page.lines) - CROP_PAD_PT
    y0 = min(l.y0 for l in page.lines) - CROP_PAD_PT
    x1 = max(l.x1 for l in page.lines) + CROP_PAD_PT
    y1 = max(l.y1 for l in page.lines) + CROP_PAD_PT
    w, h = max(x1 - x0, page.width * CROP_MIN_SHARE), max(y1 - y0, page.height * CROP_MIN_SHARE)
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    x0, y0 = max(0.0, min(cx - w / 2, page.width - w)), max(0.0, min(cy - h / 2, page.height - h))
    return x0, y0, min(page.width, x0 + w), min(page.height, y0 + h)


def scale_matches(image_size: tuple[int, int], page: PageLines, dpi: float) -> bool:
    """The picture and the line boxes must describe the same page (a rotation or a crop box breaks this)."""
    return (abs(image_size[0] - page.width * dpi / 72) <= SCALE_SLACK_PX
            and abs(image_size[1] - page.height * dpi / 72) <= SCALE_SLACK_PX)


def including(page: PageLines, boxes: list[tuple[float, float, float, float]]) -> PageLines:
    """`page` for rendering only: a box that the text crop would cut off (a short table cell) widens the crop."""
    x0, y0, x1, y1 = content_box(page)
    outside = [PageLine("", *b) for b in boxes if b[0] < x0 or b[1] < y0 or b[2] > x1 or b[3] > y1]
    return replace(page, lines=(*page.lines, *outside)) if outside else page


def _fit_dpi(width: float, height: float) -> float:
    scale = min((W - 2 * MARGIN) / width, (H - 2 * MARGIN - CAPTION_H - 40) / height)
    return max(36.0, min(300.0, 72.0 * scale))


def _pdftoppm(tool: str, pdf: Path, page: int, dpi: float, dest: Path, crop: list[str], timeout: int) -> None:
    args = [tool, "-f", str(page), "-l", str(page), "-singlefile", "-png", "-r", f"{dpi:.2f}", *crop,
            str(pdf), str(dest.with_suffix(""))]
    try:
        subprocess.run(args, capture_output=True, timeout=timeout, check=True,
                       creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0)
    except (subprocess.SubprocessError, OSError) as exc:
        raise RenderError("page rendering failed") from exc


def render_page_png(pdf: Path, page: int, size: PageLines, dest: Path, pdftoppm: str | None, timeout: int = 60) -> tuple[Path, PageView]:
    """The text area of the page as PNG, at the size it will have on the canvas (aspect kept). When the
    rendered page is not the size the line boxes speak of, the whole page is shown and `aligned` is False."""
    if not pdftoppm:
        raise RenderError("pdftoppm (Poppler) is not available")
    probe = dest.with_name(f"{dest.stem}-probe.png")
    _pdftoppm(pdftoppm, pdf, page, PROBE_DPI, probe, [], timeout)
    with Image.open(probe) as whole:
        shown = whole.size
    if not scale_matches(shown, size, PROBE_DPI):
        dpi = _fit_dpi(shown[0] * 72 / PROBE_DPI, shown[1] * 72 / PROBE_DPI)
        _pdftoppm(pdftoppm, pdf, page, dpi, dest, [], timeout)
        return dest, PageView(0.0, 0.0, dpi / 72.0, aligned=False)
    x0, y0, x1, y1 = content_box(size)
    dpi = _fit_dpi(x1 - x0, y1 - y0)
    px = dpi / 72.0
    crop = ["-x", str(int(x0 * px)), "-y", str(int(y0 * px)), "-W", str(max(1, int((x1 - x0) * px))), "-H", str(max(1, int((y1 - y0) * px)))]
    _pdftoppm(pdftoppm, pdf, page, dpi, dest, crop, timeout)
    return dest, PageView(int(x0 * px) / px, int(y0 * px) / px, px)


def highlight_box(line: PageLine, view: PageView, pad: int = 5) -> tuple[int, int, int, int]:
    """Line rectangle (PDF points) → pixels of the shown page image."""
    return (int((line.x0 - view.x0) * view.scale) - pad, int((line.y0 - view.y0) * view.scale) - pad,
            int((line.x1 - view.x0) * view.scale) + pad, int((line.y1 - view.y0) * view.scale) + pad)


MIN_FRAME_SHARE = 0.45


def widened(frame: tuple[int, ...], page_width: int) -> tuple[int, ...]:
    """A handwritten page's text layer breaks into scraps ("= f"); a scrap enlarged says nothing, so a narrow
    frame is widened around its middle to a readable part of the row."""
    x0, y0, x1, y1 = frame
    wide = int(page_width * MIN_FRAME_SHARE)
    if x1 - x0 >= wide:
        return frame
    left = max(0, min((x0 + x1 - wide) // 2, page_width - wide))
    return (left, y0, left + wide, y1)


class Renderer:
    def __init__(self, theme: str = "light") -> None:
        self.c = tokens(theme)

    def _canvas(self) -> tuple[Image.Image, ImageDraw.ImageDraw]:
        img = Image.new("RGB", (W, H), self.c["paper"])
        return img, ImageDraw.Draw(img)

    def source_chip(self, draw: ImageDraw.ImageDraw, label: str) -> None:
        f = font("mono", 26)
        w = int(text_width(label, f)) + 36
        x1, y0 = W - MARGIN, 16
        draw.rectangle((x1 - w, y0, x1, y0 + 44), fill=self.c["accent-tint"], outline=self.c["accent-line"], width=1)
        draw.text((x1 - w + 18, y0 + 8), label, font=f, fill=self.c["accent-deep"])

    def caption(self, img: Image.Image, text: str | None) -> Image.Image:
        out = img.copy()
        draw = ImageDraw.Draw(out)
        top = H - CAPTION_H
        draw.rectangle((0, top, W, H), fill=self.c["surface"])
        draw.line((0, top, W, top), fill=self.c["line"], width=1)
        if text:
            f = font("sans", 44)
            lines = wrap_two_lines(text, 52)
            total = len(lines) * 56
            y = top + (CAPTION_H - total) // 2
            for line in lines:
                draw.text(((W - text_width(line, f)) / 2, y), line, font=f, fill=self.c["ink"])
                y += 56
        return out

    def page_scene(self, page_img: Image.Image, page: PageLines, view: PageView, line_index: int | None, label: str,
                   boxes: list[tuple[float, float, float, float]] | None = None,
                   say: str = "", step: str = "") -> Image.Image:
        """Page + frames + source label; no caption yet. `boxes` (PDF points) are drawn as given; without
        them the line `line_index` is framed when it names a real line. Nothing is drawn on a picture that
        does not match the page."""
        img, draw = self._canvas()
        area_h = H - 2 * MARGIN - CAPTION_H - 40
        area_w = W - 2 * MARGIN
        scale = min(area_w / page_img.width, area_h / page_img.height, 1.0 if page_img.width < area_w else 10)
        shown = page_img.convert("RGB") if scale == 1 else page_img.convert("RGB").resize(
            (max(1, round(page_img.width * scale)), max(1, round(page_img.height * scale))), Image.LANCZOS)
        if boxes is not None:
            frames = [highlight_box(PageLine("", *box), view, pad=0) for box in boxes]
        elif line_index is not None and 0 <= line_index < len(page.lines):
            frames = [highlight_box(page.lines[line_index], view)]
        else:
            frames = []
        frames = [widened(f, page_img.width) for f in frames] if view.aligned else []
        # A narrow (portrait) page moves left, so the marked place can be shown enlarged beside it.
        zoom = bool(say) and W - 3 * MARGIN - shown.width >= ZOOM_MIN_W
        ox, oy = MARGIN if zoom else (W - shown.width) // 2, MARGIN + 36 + (area_h - shown.height) // 2
        img.paste(shown, (ox, oy))
        draw.rectangle((ox - 1, oy - 1, ox + shown.width, oy + shown.height), outline=self.c["line"], width=1)
        if zoom:
            left, below = ox + shown.width + MARGIN, MARGIN + 60
            if frames:
                below = self._enlarge(img, draw, shown, [tuple(round(v * scale) for v in f) for f in frames], left)
            if say:
                self._explain(draw, say, step, left, below + 48)
        for frame in frames:
            x0, y0, x1, y1 = (round(v * scale) for v in frame)
            x0, y0 = max(0, x0), max(0, y0)
            x1, y1 = min(shown.width, x1), min(shown.height, y1)
            if x1 > x0 and y1 > y0:
                draw.rectangle((ox + x0, oy + y0, ox + x1, oy + y1), outline=self.c["accent"], width=FRAME_PX)
        self.source_chip(draw, label)
        draw.text((MARGIN, 24), "K-not · kaynaktan anlatım", font=font("sans", 24), fill=self.c["ink-3"])
        return img

    def _enlarge(self, img: Image.Image, draw: ImageDraw.ImageDraw, shown: Image.Image,
                 frames: list[tuple[int, ...]], left: int) -> int:
        """The part of the page inside the frames, copied larger into the free space on the right."""
        box = (max(0, min(f[0] for f in frames)), max(0, min(f[1] for f in frames)),
               min(shown.width, max(f[2] for f in frames)), min(shown.height, max(f[3] for f in frames)))
        if box[2] <= box[0] or box[3] <= box[1]:
            return MARGIN + 60
        part = shown.crop(box)
        area_w, area_h = W - MARGIN - left - 2 * ZOOM_PAD, ZOOM_HEIGHT
        factor = min(area_w / part.width, area_h / part.height, ZOOM_MAX)
        big = part.resize((max(1, round(part.width * factor)), max(1, round(part.height * factor))), Image.LANCZOS)
        x, y = left + ZOOM_PAD, MARGIN + 36 + ZOOM_PAD
        draw.rectangle((x - ZOOM_PAD, y - ZOOM_PAD, x + big.width + ZOOM_PAD, y + big.height + ZOOM_PAD),
                       fill=part.getpixel((0, 0)), outline=self.c["accent"], width=FRAME_PX)
        img.paste(big, (x, y))
        return y + big.height + ZOOM_PAD

    def _explain(self, draw: ImageDraw.ImageDraw, say: str, step: str, left: int, top: int) -> None:
        """The sentence being read, written large under the enlarged lines."""
        if step:
            draw.text((left, top), step, font=font("mono", 30), fill=self.c["accent"])
        f = font("sans", 44)
        y = top + 52
        for line in wrap_pixels(say, f, W - MARGIN - left, 0, 7):
            draw.text((left, y), line, font=f, fill=self.c["ink"])
            y += 62

    def figure_scene(self, figure: Image.Image, box: tuple[int, int, int, int] | None, label: str,
                     say: str = "", step: str = "", colour: str = "") -> Image.Image:
        """The selected graph or drawing large on the left, the part being read about marked; the rest is faded."""
        img, draw = self._canvas()
        area_w, area_h = W * 62 // 100, H - 2 * MARGIN - CAPTION_H - 40
        scale = min(area_w / figure.width, area_h / figure.height)
        shown = figure.resize((max(1, round(figure.width * scale)), max(1, round(figure.height * scale))), Image.LANCZOS)
        ox, oy = MARGIN, MARGIN + 36 + (area_h - shown.height) // 2
        frame = None
        mask = ink(shown, colour) if colour else None
        if mask:
            faded = Image.blend(shown, Image.new("RGB", shown.size, (255, 255, 255)), 0.78)
            faded.paste(shown, (0, 0), mask)
            shown = faded
        elif box:
            frame = (max(0, round(box[0] * scale) - 10), max(0, round(box[1] * scale) - 10),
                     min(shown.width, round(box[2] * scale) + 10), min(shown.height, round(box[3] * scale) + 10))
            faded = Image.blend(shown, Image.new("RGB", shown.size, (255, 255, 255)), 0.72)
            faded.paste(shown.crop(frame), frame[:2])
            shown = faded
        img.paste(shown, (ox, oy))
        draw.rectangle((ox - 1, oy - 1, ox + shown.width, oy + shown.height), outline=self.c["line"], width=1)
        if frame:
            draw.rectangle((ox + frame[0], oy + frame[1], ox + frame[2], oy + frame[3]), outline=self.c["accent"], width=6)
        if say:
            self._explain(draw, say, step, ox + shown.width + MARGIN, MARGIN + 140)
        self.source_chip(draw, label)
        draw.text((MARGIN, 24), "K-not · kaynaktan anlatım", font=font("sans", 24), fill=self.c["ink-3"])
        return img

    def intro_card(self, title: str, labels: list[str]) -> Image.Image:
        img, draw = self._canvas()
        tag = font("mono", 28)
        draw.rectangle((MARGIN * 2, 150, MARGIN * 2 + int(text_width("ANLATIMLI DERS", tag)) + 40, 206),
                       outline=self.c["accent"], width=2)
        draw.text((MARGIN * 2 + 20, 160), "ANLATIMLI DERS", font=tag, fill=self.c["accent"])
        f = font("bold", 84)
        y = 280
        for line in wrap_pixels(title, f, W - 4 * MARGIN, TRACK_TITLE, 3):
            draw_tracked(draw, (MARGIN * 2, y), line, f, self.c["ink"], TRACK_TITLE)
            y += 104
        mono = font("mono", 30)
        y = max(y + 40, 700)
        for label in labels[:3]:
            draw.text((MARGIN * 2, y), label, font=mono, fill=self.c["ink-3"])
            y += 46
        return img

    def closing_card(self, labels: list[str]) -> Image.Image:
        img, draw = self._canvas()
        f = font("bold", 72)
        draw_tracked(draw, (MARGIN * 2, 220), "Kaynaklar", f, self.c["ink"], TRACK_TITLE)
        mono = font("mono", 34)
        y = 360
        for label in labels[:3]:
            draw.line((MARGIN * 2, y + 52, MARGIN * 2 + 560, y + 52), fill=self.c["line"], width=1)
            draw.text((MARGIN * 2, y), label, font=mono, fill=self.c["accent-deep"])
            y += 80
        return img
