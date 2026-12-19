"""The answer while the local model is still writing it, so the student can read along.

A draft is raw model text: nothing in it is checked against the sources yet, and the finished answer
replaces it. Kept in memory only, under the key the backend gives ("user:request"), for a few minutes.
"""

from __future__ import annotations

import json
import re
import threading
import time

TTL_SECONDS = 600
MAX_DRAFTS = 200
_drafts: dict[str, tuple[float, str]] = {}
_lock = threading.Lock()
# The "text" strings of the claims array; the last one may still be open.
_TEXT = re.compile(r'"text"\s*:\s*"((?:[^"\\]|\\.)*)')


def readable(raw: str) -> str:
    """The claim sentences found so far in a partial JSON answer."""
    out = []
    for value in _TEXT.findall(raw):
        value = re.sub(r"\\(u[0-9a-fA-F]{0,3})?$", "", value)  # an escape cut in half
        try:
            out.append(json.loads(f'"{value}"', strict=False))
        except ValueError:
            continue
    return "\n\n".join(t for t in out if t.strip())[:6000]


def put(key: str, raw: str) -> None:
    text = readable(raw)
    if not text:
        return
    now = time.monotonic()
    with _lock:
        for old in [k for k, (at, _) in _drafts.items() if now - at > TTL_SECONDS]:
            del _drafts[old]
        if key not in _drafts and len(_drafts) >= MAX_DRAFTS:
            del _drafts[next(iter(_drafts))]
        _drafts[key] = (now, text)


def get(key: str) -> str:
    with _lock:
        return _drafts.get(key, (0.0, ""))[1]


def drop(key: str) -> None:
    with _lock:
        _drafts.pop(key, None)
