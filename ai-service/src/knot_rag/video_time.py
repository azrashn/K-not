"""Time weighting for questions asked while a video is playing (Faz G).

A student who asks something while watching most likely means what was said a moment ago. When the chat request
carries the active video and the playback position (`active_material_id`, `current_time_ms`), transcript chunks of
THAT video near the position get a small extra score. Rules that keep this honest:

* **Same video only.** Chunks of other materials (a PDF, another video) never receive anything.
* **Own field.** The bonus is written to `time_boost`; `rank_score` keeps its meaning, so the low-score floor
  (`LOW_SCORE_RATIO`) is computed from scores without it. A boosted video chunk therefore cannot lift the floor and
  push a better source from another material out of the list. It only changes the order (sort key
  `rank_score + time_boost`), and the bonus is small next to the 0..1.25 range of `rank_score`.
* **One mechanism.** The old flat `ACTIVE_MATERIAL_BOOST` (+0.4 for every chunk of the open material) is not applied
  to the active video while this weighting is on; otherwise the two would stack. Pages of an open PDF keep it.
* **Off by default.** VIDEO_TIME_WEIGHT=true turns it on.

Variables (defaults in brackets): VIDEO_TIME_WEIGHT [false], VIDEO_TIME_BEHIND_S [180], VIDEO_TIME_AHEAD_S [20],
VIDEO_TIME_BOOST [0.12], VIDEO_TIME_DECAY_S [120], VIDEO_TIME_EXTRA_CANDIDATES [5], VIDEO_MOMENT_RADIUS_S [60].
"""

from __future__ import annotations

import os
from dataclasses import dataclass

MOMENT_NOT_FOUND = "Bu anda konuşma metni bulunamadı."


def _bool(value: str | None, default: bool) -> bool:
    if value is None or value.strip() == "":
        return default
    return value.strip().lower() in {"1", "true", "yes", "on"}


def _num(value: str | None, default: float, lo: float, hi: float) -> float:
    try:
        v = float(value) if value not in (None, "") else default
    except ValueError:
        return default
    return v if lo <= v <= hi else default


@dataclass(frozen=True)
class VideoTimeSettings:
    enabled: bool = False
    behind_s: float = 180.0
    ahead_s: float = 20.0
    boost: float = 0.12
    decay_s: float = 120.0
    extra_candidates: int = 5
    moment_radius_s: float = 60.0

    @classmethod
    def from_env(cls, env=None) -> "VideoTimeSettings":
        g = (os.environ if env is None else env).get
        return cls(
            enabled=_bool(g("VIDEO_TIME_WEIGHT"), False),
            behind_s=_num(g("VIDEO_TIME_BEHIND_S"), 180.0, 0, 3600),
            ahead_s=_num(g("VIDEO_TIME_AHEAD_S"), 20.0, 0, 3600),
            boost=_num(g("VIDEO_TIME_BOOST"), 0.12, 0, 1),
            decay_s=_num(g("VIDEO_TIME_DECAY_S"), 120.0, 1, 3600),
            extra_candidates=int(_num(g("VIDEO_TIME_EXTRA_CANDIDATES"), 5, 0, 20)),
            moment_radius_s=_num(g("VIDEO_MOMENT_RADIUS_S"), 60.0, 1, 3600),
        )


def window_ms(settings: VideoTimeSettings, now_ms: int) -> tuple[int, int]:
    return max(0, now_ms - int(settings.behind_s * 1000)), now_ms + int(settings.ahead_s * 1000)


def gap_ms(location: dict, lo: int, hi: int) -> int | None:
    """0 when the chunk's time range intersects [lo, hi]; else the distance to the nearer edge. None: no time range."""
    start, end = location.get("start_ms"), location.get("end_ms")
    if not isinstance(start, (int, float)) or not isinstance(end, (int, float)):
        return None
    if end < lo:
        return int(lo - end)
    if start > hi:
        return int(start - hi)
    return 0


def time_bonus(settings: VideoTimeSettings, location: dict, now_ms: int) -> float:
    """BOOST inside the window; outside it BOOST * max(0, 1 - gap/DECAY), linear."""
    lo, hi = window_ms(settings, now_ms)
    gap = gap_ms(location, lo, hi)
    if gap is None:
        return 0.0
    if gap == 0:
        return settings.boost
    return settings.boost * max(0.0, 1.0 - gap / (settings.decay_s * 1000))


def in_moment(settings: VideoTimeSettings, location: dict, now_ms: int) -> bool:
    """Chunk intersects now ± radius (the "explain this moment" scope)."""
    r = int(settings.moment_radius_s * 1000)
    return gap_ms(location, max(0, now_ms - r), now_ms + r) == 0


def apply_time_weight(pool: dict, settings: VideoTimeSettings, video_id: str, now_ms: int) -> None:
    """Set `time_boost` on every chunk of `video_id` in the pool; chunks of other materials are untouched."""
    for e in pool.values():
        if e["material_id"] == video_id:
            e["time_boost"] = round(time_bonus(settings, e["location"], now_ms), 6)


def sort_key(e: dict) -> float:
    return e["rank_score"] + e.get("time_boost", 0.0)
