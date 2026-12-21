"""The part of the source page that carries a narrated sentence (text layer only).

* A region is shown only when its OWN text carries the sentence and reading its rectangles again gives the
  same text.
* Otherwise the whole page is shown with a line mark and the reason.
* On a page with a table there is no such fallback: the sentence is left out, because words of two rows add
  up to a sentence that the page as a whole seems to support.
Nothing is scored.
"""

from __future__ import annotations

import os
import re
import subprocess
from dataclasses import dataclass
from pathlib import Path
from typing import Callable

from knot_rag.claim_check import _is_turkish, anchor_terms, check_claim
from knot_rag.lesson_video.lines import LinesError, PageLine, PageLines, clean_text
from knot_rag.text import content_tokens, fold, stem, stem_in, stem_set

REGION, FULL_PAGE, DROP = "REGION", "FULL_PAGE", "DROP"

# why there is no region
NO_CARRYING_REGION = "NO_CARRYING_REGION"            # no line, run of lines or table row carries the sentence alone
AMBIGUOUS_REGION = "AMBIGUOUS_REGION"                # two places carry it equally; both are marked
REREAD_MISMATCH = "REREAD_MISMATCH"                  # the rectangles read again give other text
REREAD_FAILED = "REREAD_FAILED"                      # the rectangles could not be read again
SCALE_MISMATCH = "SCALE_MISMATCH"                    # the page picture does not match the boxes
TABLE_REGION_NOT_FOUND = "TABLE_REGION_NOT_FOUND"    # page with a table and no checked region: sentence left out

PAD_PT = 3.0
MAX_LINES = 3       # longest run of neighbouring lines tried as one region
MIN_CELLS = 3       # three or more columns: a run of three equal rows is a table
# Two columns are a table only under all of these (otherwise they are newspaper-style text columns):
MIN_ROWS_2COL = 3   # at least this many consecutive rows of exactly two cells
X_TOLERANCE_PT = 6.0   # left cells start at about one x, right cells at about another (this much apart at most)
MAX_KEY_WORDS = 4   # every left cell is short (key / label) ...
MAX_HEADER_WORDS = 3   # ... or the first row is a header whose every cell is this short
_GOOD = ("SUPPORTED", "ANCHORED")

Box = tuple[float, float, float, float]
Reread = Callable[[Path, int, "list[Box]"], str]     # (pdf, page number, boxes in PDF points) → their text


@dataclass(frozen=True)
class Choice:
    kind: str                     # REGION | FULL_PAGE | DROP
    boxes: tuple[Box, ...] = ()   # what is framed on the page, PDF points
    reason: str | None = None     # None only for REGION

    def record(self) -> dict:
        return {"kind": self.kind, "boxes": [[round(v, 2) for v in box] for box in self.boxes], "reason": self.reason}


@dataclass(frozen=True)
class Candidate:
    lines: tuple[PageLine, ...]
    header: int = 0     # how many leading lines are a table header; they get their own rectangle

    @property
    def text(self) -> str:
        return " ".join(line.text for line in self.lines)


def table_rows(lines: tuple[PageLine, ...]) -> list[list[PageLine]]:
    """Rows of at least MIN_CELLS cells standing on one height, only inside a run of three or more rows with
    the same number of cells. The first row of a run is its header. When no such run exists, a run of
    two-cell rows counts if `_two_column_table` accepts it."""
    rows: list[list[PageLine]] = []
    for line in sorted(lines, key=lambda l: (l.y0 + l.y1) / 2):
        middle = (line.y0 + line.y1) / 2
        if rows and rows[-1][0].y0 <= middle <= rows[-1][0].y1:
            rows[-1].append(line)
        else:
            rows.append([line])
    runs: list[list[list[PageLine]]] = []
    for row in rows:
        row.sort(key=lambda l: l.x0)
        if runs and len(runs[-1][-1]) == len(row):
            runs[-1].append(row)
        else:
            runs.append([row])
    wide = next((r for r in runs if len(r) >= 3 and len(r[0]) >= MIN_CELLS), None)
    if wide is not None:
        return wide
    return next((r for r in runs if len(r[0]) == 2 and _two_column_table(r)), [])


def _two_column_table(run: list[list[PageLine]]) -> bool:
    """Two cells per row, MIN_ROWS_2COL rows or more, aligned columns, and a key/label look: short left cells
    or a short-celled header row. Long aligned text lines (two text columns) fail the last test."""
    if len(run) < MIN_ROWS_2COL:
        return False
    for column in (0, 1):
        xs = [row[column].x0 for row in run]
        if max(xs) - min(xs) > X_TOLERANCE_PT:
            return False
    words = lambda line: len(line.text.split())
    short_keys = all(words(row[0]) <= MAX_KEY_WORDS for row in run)
    short_header = all(words(cell) <= MAX_HEADER_WORDS for cell in run[0])
    return short_keys or short_header


def candidates(lines: tuple[PageLine, ...], rows: list[list[PageLine]]) -> list[Candidate]:
    row_of = {line: n for n, row in enumerate(rows) for line in row}
    out = [Candidate((line,)) for line in lines]
    for size in range(2, MAX_LINES + 1):
        for i in range(len(lines) - size + 1):
            part = lines[i:i + size]
            # one block, and never cells of two different table rows
            if len({line.block for line in part}) == 1 and len({row_of[l] for l in part if l in row_of}) <= 1:
                out.append(Candidate(part))
    for row in rows[1:]:
        out += [Candidate(tuple(row)), Candidate((*rows[0], *row), header=len(rows[0]))]
    return out


def carries(say: str, text: str, page_text: str, accepted: tuple[str, ...] = _GOOD) -> bool:
    """claim_check lets one word of a supported sentence be missing. For a region that word must be missing
    from the whole page: one that stands elsewhere on it ("DNS" for the HTTP row of a table) means the wrong
    place."""
    support = check_claim(say, [text])
    on_page = stem_set(page_text)
    return support["label"] in accepted and not any(stem_in(stem(fold(w)), on_page) for w in support["missing_terms"])


def choose(say: str, lines: tuple[PageLine, ...], rows: list[list[PageLine]],
           accepted: tuple[str, ...] = _GOOD) -> tuple[Candidate | None, list[PageLine]]:
    """(region, lines of equally good places). Sets of words decide, not a score: of the regions that carry
    the sentence, one is dropped when another holds all its matched words and more; the smallest of the rest
    wins; two of the same size are a tie and nothing is picked."""
    page_text = " ".join(line.text for line in lines)
    wanted = stem_set(say)
    passing = [(c, wanted & stem_set(c.text)) for c in candidates(lines, rows) if carries(say, c.text, page_text, accepted)]
    passing = [(c, m) for c, m in passing if not any(m < other for _, other in passing)]
    if not passing:
        return None, []
    size = min(len(c.lines) for c, _ in passing)
    smallest = [c for c, _ in passing if len(c.lines) == size]
    if len(smallest) > 1:
        return None, list(dict.fromkeys(line for c in smallest for line in c.lines))
    return smallest[0], []


POINT_STEMS = 3   # words a single line must share with the sentence to be pointed at without an original term


_FORMULA = re.compile(r"[(\[]\s*[^()\[\]\s]{1,8}\s*,\s*[^()\[\]\s]{1,8}\s*[)\]]|√\s*\w+")


def _by_formula(say: str, lines: tuple[PageLine, ...]) -> list[PageLine]:
    """Where the intervals and roots the sentence names stand on the page: the line holding most of them,
    with the lines right under it that hold one too."""
    squeeze = lambda text: re.sub(r"\s+", "", text)
    wanted = {squeeze(m) for m in _FORMULA.findall(say)}
    held = [sum(w in squeeze(line.text) for w in wanted) for line in lines]
    if not any(held):
        return []
    start = held.index(max(held))
    end = start + 1
    while end < len(lines) and end - start < MAX_LINES and held[end]:
        end += 1
    return list(lines[start:end])


def pointed(say: str, lines: tuple[PageLine, ...], line_index: int | None = None) -> list[PageLine]:
    """Lines to mark when no region carries the sentence alone. This only shows where to look; the choice stays
    FULL_PAGE with its reason. In this order: where the intervals and roots it names stand; for a sentence in
    another language than the page, where its original term stands (up to MAX_LINES lines, a term may be broken
    over them); the line the model pointed at; for a sentence read word for word, the lines holding it."""
    formula = _by_formula(say, lines)
    if formula:
        return formula
    page_text = " ".join(line.text for line in lines)
    if _is_turkish(say) != _is_turkish(page_text):
        for term in sorted((t for t in anchor_terms(say) if " " in t), key=len, reverse=True):
            wanted = fold(term)
            for size in range(1, MAX_LINES + 1):
                for i in range(len(lines) - size + 1):
                    if wanted in fold(" ".join(line.text for line in lines[i:i + size])):
                        return list(lines[i:i + size])
    if line_index is not None:
        return [lines[line_index]]
    if fold(say) not in fold(page_text):
        return []
    stems = stem_set(say)
    best, shared = [], POINT_STEMS - 1
    for size in range(1, MAX_LINES + 1):
        for i in range(len(lines) - size + 1):
            part = lines[i:i + size]
            found = len(stems & stem_set(" ".join(line.text for line in part)))
            if found > shared:
                best, shared = list(part), found
    return best


def padded(lines: tuple[PageLine, ...], page: PageLines) -> Box:
    """One rectangle around the lines, a little wider, inside the page."""
    return (max(0.0, min(l.x0 for l in lines) - PAD_PT), max(0.0, min(l.y0 for l in lines) - PAD_PT),
            min(page.width, max(l.x1 for l in lines) + PAD_PT), min(page.height, max(l.y1 for l in lines) + PAD_PT))


def region_boxes(found: Candidate, page: PageLines) -> list[Box]:
    """Header and data row of a table stay two rectangles."""
    parts = (found.lines[:found.header], found.lines[found.header:]) if found.header else (found.lines,)
    return [padded(part, page) for part in parts]


def reads_back(say: str, found: Candidate, again: str, accepted: tuple[str, ...] = _GOOD) -> bool:
    """The rectangles read again hold every word of the chosen text and still carry the sentence."""
    seen = set(content_tokens(again))
    return all(t in seen for t in content_tokens(found.text)) and check_claim(say, [again])["label"] in accepted


def poppler_reread(pdftotext: str | None, timeout: int = 45) -> Reread:
    """pdftotext on the cropped area only (at 72 dpi a pixel is a PDF point)."""
    def read(pdf: Path, page: int, boxes: list[Box]) -> str:
        if not pdftotext:
            raise LinesError("pdftotext (Poppler) is not available")
        parts = []
        for x0, y0, x1, y1 in boxes:
            args = [pdftotext, "-r", "72", "-x", str(int(x0)), "-y", str(int(y0)), "-W", str(int(x1 - x0) + 2),
                    "-H", str(int(y1 - y0) + 2), "-enc", "UTF-8", "-f", str(page), "-l", str(page), str(pdf), "-"]
            try:
                done = subprocess.run(args, capture_output=True, timeout=timeout, check=True,
                                      creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0)
            except (subprocess.SubprocessError, OSError) as exc:
                raise LinesError("pdftotext failed") from exc
            parts.append(done.stdout.decode("utf-8", "replace"))
        return clean_text(" ".join(parts))
    return read


def find_region(say: str, page: PageLines, line_index: int | None, pdf: Path, number: int, reread: Reread) -> Choice:
    """`say` is the sentence as it was compared with the page (its translation when it was translated);
    `line_index` is the line script.py marks today."""
    # OCR would go here: a page without a text layer has no lines, so it has no region today.
    lines = page.all_lines or page.lines
    rows = table_rows(lines)
    # A page that carries the sentence word for word asks the same of a region: a matching acronym alone
    # (a table row without Turkish letters reads as "another language") is not enough then.
    word_for_word = check_claim(say, [" ".join(line.text for line in lines)])["label"] == "SUPPORTED"
    accepted = ("SUPPORTED",) if word_for_word else _GOOD
    found, tied = choose(say, lines, rows, accepted)
    reason = AMBIGUOUS_REGION if tied else NO_CARRYING_REGION
    if found is not None:
        boxes = region_boxes(found, page)
        try:
            if reads_back(say, found, reread(pdf, number, boxes), accepted):
                return Choice(REGION, tuple(boxes))
            reason = REREAD_MISMATCH
        except LinesError:
            reason = REREAD_FAILED
    if rows:
        return Choice(DROP, (), TABLE_REGION_NOT_FOUND)
    if tied:
        return Choice(FULL_PAGE, tuple(padded((line,), page) for line in tied), reason)
    run = pointed(say, page.lines, line_index)
    return Choice(FULL_PAGE, (padded(tuple(run), page),) if run else (), reason)
