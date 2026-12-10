"""Caption splitting and WebVTT. A caption is at most MAX_CHARS characters (two lines on screen)."""

from __future__ import annotations

import re

MAX_CHARS = 90
SOFT_START = 0.35  # a split point is searched after 35 % of the text
_CONJ = re.compile(r"\s(?:ve|ama|çünkü|yani|and|but|because|so)\s", re.IGNORECASE)
_SENTENCE = re.compile(r"(?<=[.!?…])\s+")


def _cut_point(text: str, limit: int) -> int:
    """Where to cut a text longer than `limit`: last comma or conjunction after 35 %, else last space."""
    window = text[: limit + 1]
    floor = int(len(window) * SOFT_START)
    best = -1
    for m in re.finditer(r"[,;:]\s", window):
        if m.end() > floor:
            best = m.end()
    for m in _CONJ.finditer(window):
        if m.start() > floor:
            best = max(best, m.start() + 1)  # break BEFORE the conjunction
    if best > 0:
        return best
    space = window.rfind(" ", 1, limit + 1)
    return space + 1 if space > 0 else limit


def split_caption(text: str, max_chars: int = MAX_CHARS) -> list[str]:
    """Sentence ends first; a long sentence at a comma / conjunction / word boundary. Order and
    characters are kept (joining the parts with a space gives back the text)."""
    parts: list[str] = []
    for sentence in _SENTENCE.split(" ".join(text.split())):
        rest = sentence.strip()
        while len(rest) > max_chars:
            cut = _cut_point(rest, max_chars)
            head, rest = rest[:cut].strip(), rest[cut:].strip()
            if head:
                parts.append(head)
        if rest:
            parts.append(rest)
    return parts


def wrap_two_lines(text: str, max_line: int = 48) -> list[str]:
    """A caption → at most two display lines, broken at the space nearest the middle."""
    if len(text) <= max_line:
        return [text]
    middle = len(text) // 2
    spaces = [i for i, ch in enumerate(text) if ch == " "]
    if not spaces:
        return [text]
    cut = min(spaces, key=lambda i: abs(i - middle))
    return [text[:cut].strip(), text[cut:].strip()]


def stamp(ms: int) -> str:
    ms = max(0, int(ms))
    h, rest = divmod(ms, 3_600_000)
    m, rest = divmod(rest, 60_000)
    s, milli = divmod(rest, 1000)
    return f"{h:02d}:{m:02d}:{s:02d}.{milli:03d}"


def vtt(cues: list[tuple[int, int, str]]) -> str:
    """WebVTT of (start_ms, end_ms, text). Text never contains the cue arrow or markup."""
    out = ["WEBVTT", ""]
    for i, (start, end, text) in enumerate(cues, 1):
        safe = text.replace("-->", "->").replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
        out += [str(i), f"{stamp(start)} --> {stamp(end)}", safe, ""]
    return "\n".join(out)
