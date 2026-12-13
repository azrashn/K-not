"""Audio and video assembly: Piper clips → one timeline WAV → one ffmpeg run (argument lists only).

Timeline: intro card (silent), then per beat one still image per caption part (the caption text is
not in the image: it is a WebVTT cue, see captions.vtt), 0.2 s of silence between parts and 0.45 s
after the scene, then the closing card. The
chapter records (scene, material, page, start/end ms, highlighted line text) come from this timeline,
so they are measured, not guessed.
"""

from __future__ import annotations

import io
import os
import subprocess
import wave
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable, Protocol

from PIL import Image

from knot_rag.lesson_video.captions import split_caption
from knot_rag.lesson_video.config import LessonVideoSettings
from knot_rag.lesson_video.render import Renderer

GAP_PART_S = 0.2
GAP_SCENE_S = 0.45
FADE_IN_S = 0.4
FADE_OUT_S = 0.6
MAX_SCENES = 14


class ComposeError(RuntimeError):
    def __init__(self, code: str, message: str = "") -> None:
        super().__init__(message or code)
        self.code = code


class Narrator(Protocol):
    def clip(self, text: str, lang: str) -> bytes:
        """WAV bytes of the text read in the voice of `lang`."""
        ...


@dataclass
class Scene:
    kind: str                       # "intro" | "page" | "closing"
    base: Image.Image               # frame without caption
    speech: str | None              # None = silent (intro)
    label: str = ""
    material_id: str | None = None
    page: int | None = None
    line_text: str | None = None
    silent_seconds: float = 0.0


@dataclass
class Timeline:
    wav: bytes
    duration_ms: int
    stills: list[tuple[Image.Image, int]] = field(default_factory=list)       # (frame, duration ms)
    cues: list[tuple[int, int, str]] = field(default_factory=list)
    chapters: list[dict] = field(default_factory=list)


class _Wav:
    """PCM accumulator: all clips must share one format.

    Silence asked for before the first clip (the intro card) waits until the first clip says the format, then is
    written in that format: voices differ (Piper 22050 Hz, Ahenk Cep 48000 Hz, Gemini 24000 Hz) and a fixed
    silence format made every non-22050 voice fail with AUDIO_FORMAT_MISMATCH."""

    DEFAULT = (1, 2, 22050)  # only when a video has no clip at all

    def __init__(self) -> None:
        self.params: tuple[int, int, int] | None = None
        self.frames = bytearray()
        self.pending: list[float] = []  # seconds, one entry per silence (rounded one by one, as before)

    def _check(self, params: tuple[int, int, int]) -> None:
        if self.params is None:
            self.params = params
            ch, width, rate = params
            self.frames[:0] = b"".join(b"\x00" * (round(s * rate) * ch * width) for s in self.pending)
            self.pending = []
        elif self.params != params:
            raise ComposeError("AUDIO_FORMAT_MISMATCH", "clips have different sample formats")

    def add_clip(self, data: bytes) -> int:
        with wave.open(io.BytesIO(data), "rb") as w:
            self._check((w.getnchannels(), w.getsampwidth(), w.getframerate()))
            self.frames += w.readframes(w.getnframes())
            return round(w.getnframes() * 1000 / w.getframerate())

    def add_silence(self, seconds: float) -> None:
        if self.params is None:
            self.pending.append(seconds)
            return
        ch, width, rate = self.params
        self.frames += b"\x00" * (round(seconds * rate) * ch * width)

    @property
    def ms(self) -> int:
        if not self.params:
            return round(sum(self.pending) * 1000)
        ch, width, rate = self.params
        return round(len(self.frames) / (ch * width) * 1000 / rate)

    def bytes(self) -> bytes:
        if self.params is None:
            self._check(self.DEFAULT)
        ch, width, rate = self.params  # type: ignore[misc]
        buf = io.BytesIO()
        with wave.open(buf, "wb") as w:
            w.setnchannels(ch)
            w.setsampwidth(width)
            w.setframerate(rate)
            w.writeframes(bytes(self.frames))
        return buf.getvalue()


def build_timeline(scenes: list[Scene], narrator: Narrator, voice_lang: str, renderer: Renderer, intro_seconds: float,
                   on_clip: Callable[[int, int], None] | None = None) -> Timeline:
    if len(scenes) > MAX_SCENES:
        raise ComposeError("TOO_MANY_SCENES", f"{len(scenes)} scenes > {MAX_SCENES}")
    wav = _Wav()
    tl = Timeline(b"", 0)
    total_clips = sum(len(split_caption(s.speech)) for s in scenes if s.speech)
    done = 0
    for number, scene in enumerate(scenes, 1):
        start_ms = wav.ms
        if scene.speech is None:
            seconds = scene.silent_seconds or intro_seconds
            wav.add_silence(seconds)
            tl.stills.append((renderer.caption(scene.base, None), round(seconds * 1000)))
        else:
            parts = split_caption(scene.speech)
            # V1e: the caption text is not drawn into the frame; it comes only from captions.vtt, which the player
            # can switch on and off. The empty band stays: the player writes the caption there, over no content.
            frame = renderer.caption(scene.base, None)
            for i, part in enumerate(parts):
                t0 = wav.ms
                duration = wav.add_clip(narrator.clip(part, voice_lang))
                tl.cues.append((t0, t0 + duration, part))
                wav.add_silence(GAP_SCENE_S if i == len(parts) - 1 else GAP_PART_S)
                tl.stills.append((frame, wav.ms - t0))
                done += 1
                if on_clip:
                    on_clip(done, total_clips)
        tl.chapters.append({
            "scene": number, "kind": scene.kind, "material_id": scene.material_id, "page": scene.page,
            "label": scene.label, "start_ms": start_ms, "end_ms": wav.ms, "line_text": scene.line_text,
        })
    tl.wav, tl.duration_ms = wav.bytes(), wav.ms
    return tl


def ffmpeg_args(ffmpeg: str, concat_list: str, audio: str, out: str, duration_s: float, fps: int) -> list[str]:
    """The whole command as a list. Only paths made here and numbers go in; no narration text."""
    fade_out = max(0.0, duration_s - FADE_OUT_S)
    return [
        ffmpeg, "-y", "-hide_banner", "-loglevel", "error",
        "-f", "concat", "-safe", "0", "-i", concat_list, "-i", audio,
        "-vf", f"fps={fps},format=yuv420p,fade=t=in:st=0:d={FADE_IN_S},fade=t=out:st={fade_out:.3f}:d={FADE_OUT_S}",
        "-af", f"afade=t=in:st=0:d={FADE_IN_S},afade=t=out:st={fade_out:.3f}:d={FADE_OUT_S}",
        "-c:v", "libx264", "-preset", "veryfast", "-tune", "stillimage", "-crf", "20",
        "-c:a", "aac", "-b:a", "128k", "-ar", "44100", "-ac", "1",
        "-movflags", "+faststart", "-t", f"{duration_s:.3f}", out,
    ]


def write_concat_list(path: Path, files: list[tuple[str, int]]) -> None:
    lines: list[str] = []
    for name, ms in files:
        lines += [f"file '{name}'", f"duration {ms / 1000:.3f}"]
    lines.append(f"file '{files[-1][0]}'")  # the concat demuxer ignores the last duration without a repeat
    path.write_text("\n".join(lines) + "\n", encoding="ascii")


def encode(tl: Timeline, workdir: Path, out: Path, settings: LessonVideoSettings) -> None:
    ffmpeg = settings.ffmpeg
    if not ffmpeg:
        raise ComposeError("FFMPEG_UNAVAILABLE", "ffmpeg is not installed")
    workdir.mkdir(parents=True, exist_ok=True)
    names: list[tuple[str, int]] = []
    for i, (frame, ms) in enumerate(tl.stills):
        name = f"f{i:04d}.png"
        frame.save(workdir / name, "PNG", compress_level=3)
        names.append((name, ms))
    write_concat_list(workdir / "list.txt", names)
    (workdir / "audio.wav").write_bytes(tl.wav)
    args = ffmpeg_args(ffmpeg, str(workdir / "list.txt"), str(workdir / "audio.wav"), str(out), tl.duration_ms / 1000, settings.fps)
    try:
        subprocess.run(args, capture_output=True, timeout=settings.ffmpeg_timeout_seconds, check=True,
                       creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0)
    except subprocess.TimeoutExpired as exc:
        raise ComposeError("FFMPEG_TIMEOUT", "ffmpeg timed out") from exc
    except (subprocess.SubprocessError, OSError) as exc:
        detail = getattr(exc, "stderr", b"") or b""
        raise ComposeError("FFMPEG_FAILED", detail.decode("utf-8", "replace")[-300:] or "ffmpeg failed") from exc
