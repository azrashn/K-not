"""Page lines with their position on the page, from Poppler's `pdftotext -bbox-layout`.

Poppler runs as a separate process (like `pdftoppm` in visuals.py); no PDF library with a copyleft
licence is imported. A line keeps the rectangle the PDF itself reports, so a highlight is drawn on
text that really exists on the page.
"""

from __future__ import annotations

import re
import subprocess
import os
import xml.etree.ElementTree as ET
from dataclasses import dataclass
from pathlib import Path

MIN_ALNUM = 3
MAX_LINE_CHARS = 220
MAX_LINES_PER_PAGE = 45
_WS = re.compile(r"\s+")


@dataclass(frozen=True)
class PageLine:
    text: str
    x0: float
    y0: float
    x1: float
    y1: float
    block: int = 0     # number of the Poppler <block> the line stands in


@dataclass(frozen=True)
class PageLines:
    width: float
    height: float
    lines: tuple[PageLine, ...]                  # what the model sees, numbered
    # Every line of the page, also the short table cells ("25") that are not numbered; only for finding a region.
    all_lines: tuple[PageLine, ...] = ()

    @property
    def text(self) -> str:
        return "\n".join(line.text for line in self.lines)


_CONTROL = re.compile(rb"[\x00-\x08\x0b\x0c\x0e-\x1f]")


FOOTER_FROM, FOOTER_WORDS = 0.92, 10


class LinesError(RuntimeError):
    """Poppler is missing or could not read the page."""


def clean_text(text: str) -> str:
    return _WS.sub(" ", text.replace("\u00ad", "").replace("\u00a0", " ")).strip()


def usable(text: str) -> bool:
    """A line a narrator can point at: at least 3 letters/digits, not a paragraph-length run."""
    return sum(ch.isalnum() for ch in text) >= MIN_ALNUM and len(text) <= MAX_LINE_CHARS


def running_text(line: PageLine, height: float) -> bool:
    """A short line in the bottom strip of the page: a footer (course name, page number), never something
    to narrate. It stays in `all_lines`."""
    return line.y0 > height * FOOTER_FROM and len(line.text.split()) <= FOOTER_WORDS


def _local(tag: str) -> str:
    return tag.rsplit("}", 1)[-1]


def parse_bbox_layout(xml_bytes: bytes) -> PageLines:
    """The first <page> of a `-bbox-layout` document → cleaned lines in reading order."""
    try:
        # TeX PDFs carry glyphs as control characters (math delimiters), which XML does not allow.
        root = ET.fromstring(_CONTROL.sub(b"", xml_bytes))
    except ET.ParseError as exc:
        raise LinesError("pdftotext output is not valid XML") from exc
    page = next((el for el in root.iter() if _local(el.tag) == "page"), None)
    if page is None:
        raise LinesError("pdftotext output has no page")
    width, height = float(page.get("width", 0)), float(page.get("height", 0))
    if width <= 0 or height <= 0:
        raise LinesError("page size missing")
    lines: list[PageLine] = []
    every: list[PageLine] = []
    block = 0
    for el in page.iter():
        if _local(el.tag) == "block":
            block += 1
        if _local(el.tag) != "line":
            continue
        words = [clean_text(w.text or "") for w in el if _local(w.tag) == "word"]
        text = clean_text(" ".join(w for w in words if w))
        if not text:
            continue
        try:
            box = tuple(float(el.get(k, "")) for k in ("xMin", "yMin", "xMax", "yMax"))
        except ValueError:
            continue
        if box[2] <= box[0] or box[3] <= box[1]:
            continue
        line = PageLine(text, *box, block)
        every.append(line)
        if usable(text) and not running_text(line, height):
            lines.append(line)
    return PageLines(width, height, tuple(lines[:MAX_LINES_PER_PAGE]), tuple(every))


def extract_page_lines(pdf: Path, page: int, pdftotext: str | None, timeout: int = 45) -> PageLines:
    if not pdftotext:
        raise LinesError("pdftotext (Poppler) is not available")
    args = [pdftotext, "-bbox-layout", "-enc", "UTF-8", "-f", str(page), "-l", str(page), str(pdf), "-"]
    try:
        done = subprocess.run(
            args, capture_output=True, timeout=timeout, check=True,
            creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0,
        )
    except (subprocess.SubprocessError, OSError) as exc:
        raise LinesError("pdftotext failed") from exc
    return parse_bbox_layout(done.stdout)


def numbered_prompt(pages: list[tuple[str, PageLines]]) -> tuple[str, list[tuple[int, int]]]:
    """The text given to the model plus `index`: global line number n (1-based) → (page_index, line_index).

    Numbers run through ALL pages without restarting, so one number names exactly one line.
    """
    out: list[str] = []
    index: list[tuple[int, int]] = []
    for p, (label, page) in enumerate(pages):
        out.append(f"PAGE {p + 1} ({label}):")
        for i, line in enumerate(page.lines):
            index.append((p, i))
            out.append(f"{len(index)}. {line.text}")
        out.append("")
    return "\n".join(out).strip(), index
