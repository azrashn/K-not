"""One voice interface for the lesson video: ``provider.synthesize(text, lang) -> WAV bytes``.

Scenes, captions and the timeline only see a ``Narrator`` (``clip(text, lang) -> WAV``); the length of
every clip is measured from its WAV, never taken from a provider. Two providers:

  piper   local, CPU, the default
  gemini  optional, external (Google Gemini TTS). Off unless LESSON_VIDEO_TTS_PROVIDER=gemini AND the same
          approval the LLM providers need: LLM_ALLOW_EXTERNAL=true, LLM_BUDGET_USD > 0 and explicit
          prices (GEMINI_TTS_PRICE_*). The API key comes from the environment only and is never logged.

The audio cache key contains provider + model + voice + text, so a sentence is synthesized once per voice
and a voice change never serves old audio. A provider failure is an error (TTS_PROVIDER_FAILED); with
LESSON_VIDEO_TTS_FALLBACK=piper the worker redoes the whole video with Piper and says so in the result
(``voice_fallback``): voices are never mixed inside one video and the fallback is never silent.
"""

from __future__ import annotations

import base64
import io
import logging
import os
import threading
import wave
from dataclasses import dataclass, field, replace
from typing import Protocol

import httpx

from knot_rag.config import LLMSettings
from knot_rag.generation.providers.policy import ExternalCallsNotApproved
from knot_rag.tts.ahenk_voice import AHENK_VOICE
from knot_rag.tts.cache import AudioCache, CachedAudio, wav_duration_ms
from knot_rag.tts.engine import RoutingSynthesizer
from knot_rag.tts.piper_voice import TtsUnavailable
from knot_rag.tts.settings import TtsSettings
from knot_rag.tts.speech import speakable

log = logging.getLogger(__name__)


class VoiceProviderError(RuntimeError):
    """The provider could not give audio for this text (never retried inside the clip)."""

    def __init__(self, code: str, message: str = "") -> None:
        super().__init__(message or code)
        self.code = code


class VoiceProvider(Protocol):
    name: str

    def voice_id(self, lang: str) -> str:
        """Identity that goes into the cache key: provider, model and voice."""
        ...

    def synthesize(self, text: str, lang: str) -> bytes:
        """16-bit PCM WAV bytes."""
        ...


def _env_float(name: str, default: float | None) -> float | None:
    raw = os.environ.get(name, "").strip()
    try:
        return float(raw) if raw else default
    except ValueError:
        return default


@dataclass(frozen=True)
class VoiceSettings:
    provider: str = field(default_factory=lambda: os.environ.get("LESSON_VIDEO_TTS_PROVIDER", "piper").strip().lower() or "piper")
    fallback: str = field(default_factory=lambda: os.environ.get("LESSON_VIDEO_TTS_FALLBACK", "none").strip().lower() or "none")
    # Values below are read from official Google docs (aistudio.google.com/docs/speech-generation, /pricing)
    # on 2026-12-09; they are plain settings so a model rename never needs a code change.
    gemini_model: str = field(default_factory=lambda: os.environ.get("GEMINI_TTS_MODEL", "gemini-3.8-flash-tts"))
    gemini_base_url: str = field(default_factory=lambda: os.environ.get("GEMINI_TTS_BASE_URL", "https://generativelanguage.googleapis.com"))
    gemini_voice_tr: str = field(default_factory=lambda: os.environ.get("GEMINI_TTS_VOICE_TR", "Kore"))
    gemini_voice_en: str = field(default_factory=lambda: os.environ.get("GEMINI_TTS_VOICE_EN", "Kore"))
    gemini_style: str = field(default_factory=lambda: os.environ.get("GEMINI_TTS_STYLE", "").strip()[:200])
    gemini_timeout_seconds: float = field(default_factory=lambda: _env_float("GEMINI_TTS_TIMEOUT_SECONDS", 60.0) or 60.0)
    price_input_per_mtok: float | None = field(default_factory=lambda: _env_float("GEMINI_TTS_PRICE_INPUT_PER_MTOK", None))
    price_output_per_mtok: float | None = field(default_factory=lambda: _env_float("GEMINI_TTS_PRICE_OUTPUT_PER_MTOK", None))
    audio_tokens_per_second: float = field(default_factory=lambda: _env_float("GEMINI_TTS_AUDIO_TOKENS_PER_SECOND", 25.0) or 25.0)

    @property
    def is_external(self) -> bool:
        return self.provider == "gemini"


def gemini_voice_id(voice: VoiceSettings, lang: str) -> str:
    """Cache identity of an external clip: provider, model, voice and style."""
    name = voice.gemini_voice_en if lang == "en" else voice.gemini_voice_tr
    return f"gemini:{voice.gemini_model}:{name}:{voice.gemini_style}"


def api_key() -> str:
    return os.environ.get("GEMINI_API_KEY", "").strip()


def llm_policy_from_env() -> LLMSettings:
    """Only the spend policy (same variables as the LLM providers); the rest of Settings is not needed here."""
    allow = os.environ.get("LLM_ALLOW_EXTERNAL", "false").strip().lower() in ("1", "true", "yes", "on")
    return LLMSettings(allow_external=allow, budget_usd=_env_float("LLM_BUDGET_USD", 0.0) or 0.0)


def external_blockers(voice: VoiceSettings, llm: LLMSettings | None = None) -> list[str]:
    """Why the external voice may not be used (empty = approved). Same gate as the LLM spend policy."""
    if not voice.is_external:
        return []
    if llm is None:
        llm = llm_policy_from_env()
    out = []
    if not llm.allow_external:
        out.append("EXTERNAL_NOT_APPROVED")
    elif llm.budget_usd <= 0 or voice.price_input_per_mtok is None or voice.price_output_per_mtok is None:
        out.append("EXTERNAL_NOT_APPROVED")
    if not api_key():
        out.append("GEMINI_KEY_MISSING")
    return out


# --- Voice choice per video (V1d) -----------------------------------------------------------------------

# "standard": the voice this installation is set up with (LESSON_VIDEO_TTS_PROVIDER / TTS_VOICE_TR).
# "ahenk-cep": the local Ahenk Cep voice for Turkish speech; English speech stays on the Piper English voice.
VOICE_CHOICES = ("standard", AHENK_VOICE)
AHENK_CREDIT = "Ahenk Cep, Ahenk, CC BY 4.0"
# About five seconds of speech, so a student can hear a voice before asking for a video.
PREVIEW_TEXT = {
    "tr": "Merhaba. Ders videolarındaki anlatımı bu ses okuyacak. Dinleyip seçebilirsin.",
    "en": "Hello. This voice will read the narration of your lesson videos.",
}


def settings_for_choice(choice: str, voice: VoiceSettings, tts: TtsSettings) -> tuple[VoiceSettings, TtsSettings]:
    """The voice and TTS settings one video uses. Ahenk is local: no external provider, no fallback."""
    if choice == AHENK_VOICE:
        return replace(voice, provider="piper", fallback="none"), replace(tts, voice_tr=AHENK_VOICE)
    return voice, tts


# --- Piper ---------------------------------------------------------------------------------------------

class PiperProvider:
    name = "piper"

    def __init__(self, cfg: TtsSettings | None = None, synthesizer=None) -> None:
        self.cfg = cfg or TtsSettings()
        self._synth = synthesizer or RoutingSynthesizer(self.cfg)

    def voice_id(self, lang: str) -> str:
        return self.cfg.voice_for(lang)  # unchanged: existing cached clips stay valid

    def synthesize(self, text: str, lang: str) -> bytes:
        return self._synth.synthesize(text, self.cfg.voice_for(lang))[0]


# --- Gemini --------------------------------------------------------------------------------------------

def pcm_to_wav(pcm: bytes, rate: int = 24000) -> bytes:
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as wav:
        wav.setnchannels(1)
        wav.setsampwidth(2)
        wav.setframerate(rate)
        wav.writeframes(pcm)
    return buffer.getvalue()


def normalize_wav(data: bytes) -> bytes:
    """Provider audio as a 16-bit PCM WAV the ffmpeg flow already handles. Raw PCM (audio/l16) is wrapped."""
    if not data.startswith(b"RIFF"):
        data = pcm_to_wav(data)
    try:
        with wave.open(io.BytesIO(data), "rb") as wav:
            ok = wav.getsampwidth() == 2 and wav.getnchannels() == 1 and wav.getnframes() > 0
    except (wave.Error, EOFError) as exc:
        raise VoiceProviderError("BAD_AUDIO", "provider audio is not a WAV") from exc
    if not ok:
        raise VoiceProviderError("BAD_AUDIO", "provider audio is not 16-bit mono PCM")
    return data


class SpendGuard:
    """Hard cap for this process, in USD. Reserves the worst case before the call, settles on the measured audio."""

    def __init__(self, budget_usd: float, price_in: float, price_out: float, tokens_per_second: float) -> None:
        self.budget, self.pin, self.pout, self.tps = budget_usd, price_in, price_out, tokens_per_second
        self.spent = 0.0
        self._lock = threading.Lock()

    def _cost(self, in_tokens: float, out_tokens: float) -> float:
        return (in_tokens * self.pin + out_tokens * self.pout) / 1_000_000

    def reserve(self, text: str) -> float:
        # Conservative like the LLM guard: 1 token per 2 characters in; at most 1 s of speech per 6 characters out.
        worst = self._cost(len(text) / 2.0, max(2.0, len(text) / 6.0) * self.tps)
        with self._lock:
            if self.spent + worst > self.budget:
                raise VoiceProviderError("BUDGET_EXCEEDED", f"voice budget reached: ${self.spent:.4f} of ${self.budget:.2f}")
            self.spent += worst
        return worst

    def settle(self, reserved: float, text: str, seconds: float) -> None:
        with self._lock:
            self.spent += self._cost(len(text) / 2.0, seconds * self.tps) - reserved


class GeminiProvider:
    name = "gemini"

    def __init__(self, voice: VoiceSettings, llm: LLMSettings | None = None, client: httpx.Client | None = None) -> None:
        if llm is None:
            llm = llm_policy_from_env()
        if external_blockers(voice, llm):
            raise ExternalCallsNotApproved(
                "External voice is not approved. Required: LLM_ALLOW_EXTERNAL=true, LLM_BUDGET_USD > 0, "
                "GEMINI_TTS_PRICE_INPUT_PER_MTOK / GEMINI_TTS_PRICE_OUTPUT_PER_MTOK and GEMINI_API_KEY.")
        self.cfg = voice
        self._client = client
        self._guard = SpendGuard(llm.budget_usd, voice.price_input_per_mtok, voice.price_output_per_mtok,  # type: ignore[arg-type]
                                 voice.audio_tokens_per_second)

    @property
    def spent_usd(self) -> float:
        return self._guard.spent

    def _voice_name(self, lang: str) -> str:
        return self.cfg.gemini_voice_en if lang == "en" else self.cfg.gemini_voice_tr

    def voice_id(self, lang: str) -> str:
        return gemini_voice_id(self.cfg, lang)

    def _body(self, text: str, lang: str) -> dict:
        part: dict = {"type": "text", "text": text}
        if self.cfg.gemini_style:
            part["annotations"] = [{"type": "speech_metadata", "style": self.cfg.gemini_style}]
        return {
            "model": self.cfg.gemini_model,
            "input": [{"type": "user_input", "content": [part]}],
            "response_format": {"type": "audio"},
            "generation_config": {"speech_config": [{"voice": self._voice_name(lang)}]},
        }

    @staticmethod
    def _audio(payload: dict) -> bytes:
        found = None
        for step in payload.get("steps") or []:
            if step.get("type") != "model_output":
                continue
            for item in step.get("content") or []:
                if item.get("type") == "audio" and item.get("data"):
                    found = item["data"]
        if not found:
            raise VoiceProviderError("NO_AUDIO", "response carries no audio")
        try:
            return base64.b64decode(found, validate=True)
        except ValueError as exc:
            raise VoiceProviderError("BAD_AUDIO", "audio is not valid base64") from exc

    def synthesize(self, text: str, lang: str) -> bytes:
        reserved = self._guard.reserve(text)
        url = f"{self.cfg.gemini_base_url.rstrip('/')}/v1beta/interactions"
        headers = {"x-goog-api-key": api_key(), "Content-Type": "application/json"}
        try:
            if self._client is not None:
                response = self._client.post(url, json=self._body(text, lang), headers=headers, timeout=self.cfg.gemini_timeout_seconds)
            else:
                with httpx.Client() as client:
                    response = client.post(url, json=self._body(text, lang), headers=headers, timeout=self.cfg.gemini_timeout_seconds)
        except httpx.HTTPError as exc:   # a failed request may still have been billed: the reservation stays
            raise VoiceProviderError("UNREACHABLE", type(exc).__name__) from None
        if response.status_code != 200:
            # Only the status is kept: error bodies may echo request text, headers never reach the log.
            raise VoiceProviderError(f"HTTP_{response.status_code}", f"provider answered {response.status_code}")
        try:
            wav = normalize_wav(self._audio(response.json()))
        except ValueError as exc:
            raise VoiceProviderError("BAD_RESPONSE", "response is not JSON") from exc
        self._guard.settle(reserved, text, wav_duration_ms(wav) / 1000)
        return wav


# --- Narrator ------------------------------------------------------------------------------------------

class CachedNarrator:
    """Clips through the shared audio cache: the same sentence with the same voice leaves the machine once."""

    def __init__(self, provider: VoiceProvider, cfg: TtsSettings | None = None) -> None:
        self.provider = provider
        self.cfg = cfg or TtsSettings()
        self._cache: AudioCache | None = None

    def identity(self, lang: str) -> dict:
        return {"provider": self.provider.name, "voice": self.provider.voice_id(lang)}

    def clip(self, text: str, lang: str) -> bytes:
        return self.cached(text, lang).path.read_bytes()

    def cached(self, text: str, lang: str) -> CachedAudio:
        """The cached clip itself (its key is what a signed audio URL points at)."""
        if not self.cfg.configured:
            raise TtsUnavailable("TTS_KEY_SECRET is not configured")
        if self._cache is None:
            self._cache = AudioCache(self.cfg.cache_dir, self.cfg.key_secret)

        class _Adapter:
            def synthesize(_self, spoken: str, voice: str) -> tuple[bytes, int]:  # noqa: N805
                data = self.provider.synthesize(spoken, lang)
                return data, wav_duration_ms(data)

        spoken = speakable(text, lang)
        voice = self.provider.voice_id(lang)
        # The key already holds provider + model + voice for Gemini; Piper keeps its bare voice name.
        return self._cache.get_or_create(spoken, voice, _Adapter())


def make_narrator(voice: VoiceSettings, tts: TtsSettings | None = None, provider: str | None = None,
                  llm: LLMSettings | None = None, client: httpx.Client | None = None,
                  choice: str = "standard") -> CachedNarrator:
    if choice == AHENK_VOICE:
        base = tts or TtsSettings()
        return CachedNarrator(PiperProvider(replace(base, voice_tr=AHENK_VOICE)), base)
    chosen = provider or voice.provider
    if chosen == "piper":
        return CachedNarrator(PiperProvider(tts), tts)
    if chosen == "gemini":
        return CachedNarrator(GeminiProvider(voice, llm, client), tts)
    raise VoiceProviderError("UNKNOWN_PROVIDER", f"unknown voice provider {chosen!r}")
