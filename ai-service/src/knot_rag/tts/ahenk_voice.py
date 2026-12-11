"""Ahenk Cep: a small Turkish neural voice (8.6M parameters, ~34 MB, CPU, 48 kHz), more natural than Piper.

Optional like Piper: ``requirements-tts-ahenk.txt`` (torch, ema-lightning, trnorm) plus three files in
``TTS_AHENK_DIR`` (``student.pt``, ``decoder.pt``, ``ahenk_cep.py``), installed by ``npm run tts:install -- --engine ahenk``.
They are never in the repository. Weights: CC BY 4.0 (credit "Ahenk Cep, Ahenk, CC BY 4.0",
https://github.com/ozguradmin/ahenk-turkish-tts). The voice is synthetic: label it as an AI voice.

It is selected by name: TTS_VOICE_TR=ahenk-cep (the voice name is part of the audio cache key, so switching
voice never serves old audio). Turkish only; English stays on Piper.
"""

from __future__ import annotations

import importlib.util
import io
import logging
import re
import threading
import wave
from pathlib import Path

from knot_rag.tts.cache import wav_duration_ms
from knot_rag.tts.piper_voice import TtsUnavailable
from knot_rag.tts.settings import TtsSettings
from knot_rag.tts.terms_tr import respell

log = logging.getLogger(__name__)

AHENK_VOICE = "ahenk-cep"
AHENK_FILES = ("student.pt", "decoder.pt", "ahenk_cep.py")
_CHUNK = 220  # characters per call: long inputs are read sentence by sentence
_PAUSE_MS = 120


def is_ahenk(voice: str) -> bool:
    return voice == AHENK_VOICE


def ahenk_installed() -> bool:
    return all(importlib.util.find_spec(m) is not None for m in ("torch", "ema_lightning", "trnorm", "numpy"))


def ahenk_files_present(settings: TtsSettings) -> bool:
    return all((Path(settings.ahenk_dir) / name).is_file() for name in AHENK_FILES)


def split_sentences(text: str, limit: int = _CHUNK) -> list[str]:
    """Sentences, joined up to ``limit`` characters; one overlong sentence is cut at commas / spaces."""
    parts = [p.strip() for p in re.split(r"(?<=[.!?…])\s+|\n+", text) if p.strip()]
    pieces: list[str] = []
    for part in parts:
        while len(part) > limit:
            cut = max(part.rfind(", ", 0, limit), part.rfind("; ", 0, limit), part.rfind(" ", 0, limit))
            cut = cut if cut > 0 else limit
            pieces.append(part[: cut + 1].strip())
            part = part[cut + 1 :].strip()
        if part:
            pieces.append(part)
    chunks: list[str] = []
    for piece in pieces:
        if chunks and len(chunks[-1]) + 1 + len(piece) <= limit:
            chunks[-1] += " " + piece
        else:
            chunks.append(piece)
    return chunks


class AhenkSynthesizer:
    """Loads the model once (thread-safe); one synthesis at a time (it is CPU-bound anyway)."""

    def __init__(self, settings: TtsSettings) -> None:
        self.settings = settings
        self._engine = None
        self._lock = threading.Lock()

    def _load(self):
        if self._engine is not None:
            return self._engine
        if not ahenk_installed():
            raise TtsUnavailable("Ahenk voice is not installed (pip install -r requirements-tts-ahenk.txt)")
        if not ahenk_files_present(self.settings):
            raise TtsUnavailable(f"Ahenk voice files missing in {self.settings.ahenk_dir} (npm run tts:install -- --engine ahenk)")
        base = Path(self.settings.ahenk_dir)
        spec = importlib.util.spec_from_file_location("ahenk_cep", base / "ahenk_cep.py")
        module = importlib.util.module_from_spec(spec)  # type: ignore[arg-type]
        spec.loader.exec_module(module)  # type: ignore[union-attr]
        self._engine = module.AhenkCep(str(base / "student.pt"), str(base / "decoder.pt"))
        return self._engine

    def synthesize(self, text: str, voice: str = AHENK_VOICE) -> tuple[bytes, int]:
        import numpy as np

        chunks = split_sentences(respell(text))
        if not chunks:
            raise TtsUnavailable("Nothing to read.")
        with self._lock:
            engine = self._load()
            audio_parts: list = []
            rate = 0
            for chunk in chunks:
                audio, rate = engine.say(chunk)
                audio_parts.append(np.asarray(audio, dtype=np.float32).reshape(-1))
        pause = np.zeros(int(rate * _PAUSE_MS / 1000), dtype=np.float32)
        merged: list = []
        for i, part in enumerate(audio_parts):
            if i:
                merged.append(pause)
            merged.append(part)
        pcm = (np.clip(np.concatenate(merged), -1.0, 1.0) * 32767).astype("<i2")
        buffer = io.BytesIO()
        with wave.open(buffer, "wb") as wav:
            wav.setnchannels(1)
            wav.setsampwidth(2)
            wav.setframerate(rate)
            wav.writeframes(pcm.tobytes())
        data = buffer.getvalue()
        return data, wav_duration_ms(data)
