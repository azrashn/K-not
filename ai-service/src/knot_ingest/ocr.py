"""Optional OCR for PDF pages. Pages are rendered by Poppler `pdftoppm` (external program) and read by
Tesseract (external program, default) or RapidOCR (Apache-2.0 Python package, `requirements-ocr.txt`).

Off by default. Two modes, both opt-in:

* INGEST_OCR_ENABLED: only pages with no text layer, and only for a document that would otherwise be
  refused, so enabling it never changes the text of a document that is processed today.
* INGEST_OCR_PAGES: page-level (Phase H). Sparse and garbled pages of any document are read and compared
  with their text layer (knot_ingest.pages); clean pages are never sent.

Nothing from the file is passed to a shell: pages are numbers, the language is validated, and the
PDF goes through a private temporary directory.
"""

from __future__ import annotations

import logging
import re
import shutil
import subprocess
import tempfile
import threading
from dataclasses import dataclass
from pathlib import Path
from typing import Callable

from knot_ingest.pages import PageThresholds

log = logging.getLogger("knot_rag.ingest.ocr")

LANGUAGES = re.compile(r"^[a-z]{3}(?:_[a-z]+)?(?:\+[a-z]{3}(?:_[a-z]+)?)*$")


ENGINES = ("tesseract", "rapidocr")
RAPIDOCR_MIN_SCORE = 0.5
_rapid = None
_rapid_lock = threading.Lock()


def available(engine: str = "tesseract") -> bool:
    if engine == "rapidocr":
        return bool(shutil.which("pdftoppm")) and _rapidocr() is not None
    return bool(shutil.which("pdftoppm") and shutil.which("tesseract"))


def _rapidocr():
    """RapidOCR engine, created once; None when the package or its models are missing."""
    global _rapid
    with _rapid_lock:
        if _rapid is None:
            try:
                from rapidocr import RapidOCR

                _rapid = RapidOCR()
            except Exception:  # not installed: degrade, never crash ingestion
                _rapid = False
        return _rapid or None


def _read_with_rapidocr(png: Path) -> str:
    engine = _rapidocr()
    if engine is None:
        raise OSError("rapidocr unavailable")
    result = engine(str(png))
    texts = list(getattr(result, "txts", None) or [])
    scores = list(getattr(result, "scores", None) or [1.0] * len(texts))
    return "\n".join(t for t, sc in zip(texts, scores) if float(sc) >= RAPIDOCR_MIN_SCORE)


def valid_languages(value: str) -> bool:
    return bool(LANGUAGES.fullmatch(value or ""))


def ocr_pages(data: bytes, pages: list[int], languages: str, dpi: int, timeout: float = 120.0,
              engine: str = "tesseract") -> dict[int, str]:
    """{page number: recognised text}. A page that fails is simply missing from the result."""
    if engine not in ENGINES:
        raise ValueError("invalid OCR engine")
    if not valid_languages(languages) or not all(isinstance(p, int) and p >= 1 for p in pages):
        raise ValueError("invalid OCR request")
    out: dict[int, str] = {}
    with tempfile.TemporaryDirectory(prefix="knot-ocr-") as tmp:
        pdf = Path(tmp) / "in.pdf"
        pdf.write_bytes(data)
        for page in pages:
            base = Path(tmp) / f"p{page}"
            try:
                subprocess.run(
                    ["pdftoppm", "-f", str(page), "-l", str(page), "-r", str(dpi), "-png", "-singlefile", str(pdf), str(base)],
                    check=True, capture_output=True, timeout=timeout,
                )
                if engine == "rapidocr":  # the language is not used: PP-OCR recognises Latin text with accents
                    out[page] = _read_with_rapidocr(Path(str(base) + ".png"))
                    continue
                done = subprocess.run(
                    ["tesseract", str(base) + ".png", "stdout", "-l", languages, "--psm", "6"],
                    check=True, capture_output=True, timeout=timeout,
                )
                out[page] = done.stdout.decode("utf-8", errors="replace")
            except (subprocess.SubprocessError, OSError) as exc:
                log.warning("ingest.ocr.page_failed", extra={"page": page, "error": type(exc).__name__})
    return out


def runner_for(engine: str) -> Callable[[bytes, list[int], str, int], dict[int, str]]:
    if engine not in ENGINES:
        raise ValueError("invalid OCR engine")
    return lambda data, pages, languages, dpi: ocr_pages(data, pages, languages, dpi, engine=engine)


@dataclass(frozen=True)
class OcrOptions:
    languages: str = "tur+eng"
    dpi: int = 200
    max_pages: int = 40
    run: Callable[[bytes, list[int], str, int], dict[int, str]] = ocr_pages
    # Page-level mode (INGEST_OCR_PAGES): see knot_ingest.pages. False keeps the document-level behaviour.
    pages: bool = False
    thresholds: PageThresholds | None = None
