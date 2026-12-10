"""Lesson-video settings from the environment (see ai-service/.env.example, "Lesson video")."""

from __future__ import annotations

import os
import shutil
from dataclasses import dataclass, field
from pathlib import Path


def _bool(name: str, default: bool) -> bool:
    value = os.environ.get(name)
    if value is None or not value.strip():
        return default
    return value.strip().lower() not in ("0", "false", "no", "off")


def _int(name: str, default: int, low: int, high: int) -> int:
    try:
        return max(low, min(high, int(os.environ.get(name, default))))
    except ValueError:
        return default


def _float(name: str, default: float, low: float, high: float) -> float:
    try:
        return max(low, min(high, float(os.environ.get(name, default))))
    except ValueError:
        return default


def _out_dir() -> Path:
    explicit = os.environ.get("LESSON_VIDEO_DIR", "").strip()
    if explicit:
        return Path(explicit)
    storage = os.environ.get("STORAGE_ROOT", "").strip()
    # data/storage → data/generated/lesson-videos (generated output, never the originals).
    return (Path(storage).parent / "generated" / "lesson-videos") if storage else Path("./generated/lesson-videos")


def find_tool(env_name: str, *names: str) -> str | None:
    """A tool from its environment variable, else from PATH, else next to pdftoppm (Poppler's folder)."""
    explicit = os.environ.get(env_name, "").strip()
    if explicit:
        return explicit if shutil.which(explicit) or Path(explicit).is_file() else None
    for name in names:
        found = shutil.which(name)
        if found:
            return found
    return None


@dataclass(frozen=True)
class LessonVideoSettings:
    enabled: bool = field(default_factory=lambda: _bool("LESSON_VIDEO_ENABLED", False))
    out_dir: Path = field(default_factory=_out_dir)
    theme: str = field(default_factory=lambda: "dark" if os.environ.get("LESSON_VIDEO_THEME", "light").strip().lower() == "dark" else "light")
    max_pages: int = field(default_factory=lambda: _int("LESSON_VIDEO_MAX_PAGES", 3, 1, 3))
    max_beats: int = field(default_factory=lambda: _int("LESSON_VIDEO_MAX_BEATS", 7, 1, 7))
    # Jobs: one worker (the machine has one GPU), per-user limits, retention.
    per_user_active: int = field(default_factory=lambda: _int("LESSON_VIDEO_PER_USER_ACTIVE", 1, 1, 5))
    per_user_hourly: int = field(default_factory=lambda: _int("LESSON_VIDEO_PER_USER_HOURLY", 6, 1, 100))
    per_user_stored: int = field(default_factory=lambda: _int("LESSON_VIDEO_PER_USER_STORED", 20, 1, 500))
    retention_days: int = field(default_factory=lambda: _int("LESSON_VIDEO_RETENTION_DAYS", 14, 1, 365))
    llm_timeout_seconds: float = field(default_factory=lambda: _float("LESSON_VIDEO_LLM_TIMEOUT_SECONDS", 90.0, 10.0, 300.0))
    intro_seconds: float = field(default_factory=lambda: _float("LESSON_VIDEO_INTRO_SECONDS", 2.5, 1.0, 3.0))
    fps: int = 12
    ffmpeg_timeout_seconds: int = field(default_factory=lambda: _int("LESSON_VIDEO_FFMPEG_TIMEOUT_SECONDS", 600, 30, 3600))

    @property
    def ffmpeg(self) -> str | None:
        found = find_tool("FFMPEG_PATH", "ffmpeg")
        if found or os.environ.get("FFMPEG_PATH", "").strip():
            return found
        # winget installs ffmpeg for the user, but a shell opened before that has no PATH entry yet.
        base = os.environ.get("LOCALAPPDATA", "")
        if base:
            hits = sorted(Path(base, "Microsoft", "WinGet", "Packages").glob("Gyan.FFmpeg*/*/bin/ffmpeg.exe"))
            if hits:
                return str(hits[-1])
        return None

    @property
    def pdftotext(self) -> str | None:
        """Same Poppler build as pdftoppm first (a stray older pdftotext on PATH has failed on real PDFs)."""
        explicit = os.environ.get("PDFTOTEXT_PATH", "").strip()
        if explicit:
            return explicit
        ppm = self.pdftoppm
        if ppm:
            sibling = Path(ppm).with_name("pdftotext" + Path(ppm).suffix)
            if sibling.is_file():
                return str(sibling)
        return shutil.which("pdftotext")

    @property
    def pdftoppm(self) -> str | None:
        return find_tool("PDFTOPPM_PATH", "pdftoppm")
