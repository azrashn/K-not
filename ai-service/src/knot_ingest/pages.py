"""Page classes and the choice between a page's text layer and its OCR text (Phase H).

Pure functions, no I/O. A page is one of

* CLEAN   - a text layer that looks right. Never touched: its text is byte-for-byte what the
            extractor produced, whatever the OCR settings are.
* SPARSE  - no text layer, or much less text than the page area suggests (an image slide).
* GARBLED - there is text, but it is damaged (mis-decoded ligatures, replacement characters).

SPARSE and GARBLED pages are the only ones that can be sent to OCR. For a SPARSE page the OCR text is
used when it adds content. For a GARBLED page both candidates are scored by how many of their words
occur in the clean pages of the same document (a document-specific vocabulary, so no dictionary has to
be shipped) and the OCR text wins only by a clear margin; a tie keeps the text layer. The scores are
returned so the job log can show why a page was decided the way it was. No text is ever logged.
"""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass
from enum import Enum

LAYER = "layer"
OCR = "ocr"

_WORD = re.compile(r"[^\W\d_]{3,}")


class PageClass(str, Enum):
    CLEAN = "clean"
    SPARSE = "sparse"
    GARBLED = "garbled"


@dataclass(frozen=True)
class PageThresholds:
    # Minimum characters for a page of the reference size (a 16:9 slide, 720 x 405 pt); other sizes scale
    # with their area, so a dense A4 page needs proportionally more text than a slide before it counts as text.
    min_chars: int = 30
    reference_area: float = 720.0 * 405.0
    min_chars_floor: int = 10
    # Mis-decoded "ti" ligatures per page (same number extraction.py uses for its repair).
    garbled_ligatures: int = 3
    # Share of non-space characters that are replacement/private-use/control characters.
    nonsense_ratio: float = 0.05
    # OCR text must beat the text layer by this much (share of known words) to replace a garbled layer.
    margin: float = 0.05
    min_words: int = 3  # fewer words than this in a candidate: no decision from scores
    min_vocabulary: int = 30  # fewer distinct words on the clean pages: nothing to compare against
    min_gain: int = 20  # a sparse page takes OCR only if it adds at least this many characters

    def required_chars(self, area: float | None) -> int:
        if not area or area <= 0:
            return self.min_chars
        return max(self.min_chars_floor, round(self.min_chars * area / self.reference_area))


DEFAULT = PageThresholds()


def nonsense_ratio(text: str) -> float:
    chars = [c for c in text if not c.isspace()]
    if not chars:
        return 0.0
    bad = sum(1 for c in chars if c == "�" or unicodedata.category(c) in {"Co", "Cc", "Cn"})
    return bad / len(chars)


def classify_page(text: str, garbled_ligatures: int, area: float | None = None, t: PageThresholds = DEFAULT) -> PageClass:
    """`text` is the page text as it will be indexed; `garbled_ligatures` was counted on the raw text
    (before repair), so a repaired page is still recognised as one that needed repair."""
    if len(text.strip()) < t.required_chars(area):
        return PageClass.SPARSE
    if garbled_ligatures >= t.garbled_ligatures or nonsense_ratio(text) >= t.nonsense_ratio:
        return PageClass.GARBLED
    return PageClass.CLEAN


def words(text: str) -> list[str]:
    return [w.casefold() for w in _WORD.findall(text)]


def vocabulary(clean_page_texts: list[str]) -> frozenset[str]:
    return frozenset(w for t in clean_page_texts for w in words(t))


def known_share(text: str, vocab: frozenset[str]) -> tuple[float | None, int]:
    """(share of this text's words found in `vocab`, number of words); None when there are no words."""
    ws = words(text)
    if not ws:
        return None, 0
    return sum(1 for w in ws if w in vocab) / len(ws), len(ws)


@dataclass(frozen=True)
class PageDecision:
    page: int  # 1-based
    page_class: PageClass
    source: str  # LAYER | OCR
    reason: str
    layer_score: float | None = None
    ocr_score: float | None = None

    def log_fields(self) -> dict:
        return {
            "page": self.page, "page_class": self.page_class.value, "text_source": self.source, "reason": self.reason,
            "layer_score": None if self.layer_score is None else round(self.layer_score, 2),
            "ocr_score": None if self.ocr_score is None else round(self.ocr_score, 2),
        }


def choose(page: int, page_class: PageClass, layer: str, ocr_text: str, vocab: frozenset[str],
           t: PageThresholds = DEFAULT) -> PageDecision:
    """Which text a SPARSE or GARBLED page keeps. Never called for a CLEAN page."""
    if page_class is PageClass.CLEAN:
        return PageDecision(page, page_class, LAYER, "clean")
    layer, ocr_text = layer.strip(), ocr_text.strip()
    if not ocr_text:
        return PageDecision(page, page_class, LAYER, "ocr_empty")
    if page_class is PageClass.SPARSE:
        if not layer:
            return PageDecision(page, page_class, OCR, "no_text_layer")
        gain = len(ocr_text) - len(layer)
        return PageDecision(page, page_class, OCR if gain >= t.min_gain else LAYER,
                            "ocr_adds_content" if gain >= t.min_gain else "ocr_adds_nothing")
    # GARBLED: compare vocabulary coverage.
    if len(vocab) < t.min_vocabulary:
        return PageDecision(page, page_class, LAYER, "no_reference_vocabulary")
    layer_score, _ = known_share(layer, vocab)
    ocr_score, ocr_words = known_share(ocr_text, vocab)
    if layer_score is None:
        layer_score = 0.0
    if ocr_score is None or ocr_words < t.min_words:
        return PageDecision(page, page_class, LAYER, "ocr_too_short", layer_score, ocr_score)
    if ocr_score >= layer_score + t.margin:
        return PageDecision(page, page_class, OCR, "ocr_covers_more_terms", layer_score, ocr_score)
    return PageDecision(page, page_class, LAYER, "layer_kept", layer_score, ocr_score)
