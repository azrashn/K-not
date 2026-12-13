"""The single worker (one job at a time on the whole server) and the production wiring."""

from __future__ import annotations

import json
import logging
import os
import threading
import time
from pathlib import Path

import httpx

from knot_rag.generation.providers.base import LLMRequest
from knot_rag.generation.providers.openai_compatible import OpenAICompatibleProvider
from knot_rag.generation.providers.policy import is_local_endpoint
from knot_rag.lesson_video.compose import ComposeError
from knot_rag.lesson_video.config import LessonVideoSettings
from knot_rag.lesson_video.pipeline import Services, produce
from knot_rag.lesson_video.script import ScriptError
from knot_rag.lesson_video.store import JobStore, cache_key
from knot_rag.lesson_video.voice import CachedNarrator, PiperProvider, VoiceProviderError, VoiceSettings
from knot_rag.tts.piper_voice import TtsUnavailable
from knot_rag.tts.settings import TtsSettings

log = logging.getLogger(__name__)


class PiperNarrator(CachedNarrator):
    """Piper clips (the default voice). Kept as a name for callers that want the local voice explicitly."""

    def __init__(self, cfg: TtsSettings | None = None, synthesizer=None) -> None:
        super().__init__(PiperProvider(cfg, synthesizer), cfg)


def llm_settings() -> tuple[str, str] | None:
    url, model = os.environ.get("UNIFIED_LLM_BASE_URL", ""), os.environ.get("UNIFIED_LLM_MODEL", "")
    if not url or not model or not is_local_endpoint(url):
        return None
    return url, model


def production_services(resolve_pdf, narrator=None) -> Services:
    cfg = llm_settings()
    if cfg is None:
        raise ScriptError("MODEL_UNAVAILABLE", "no local explanation model configured")
    url, model = cfg

    def complete(request: LLMRequest) -> str:
        with httpx.Client() as client:
            return OpenAICompatibleProvider(url, model, client=client).complete(request).text

    def translate(claims, lang):
        from knot_rag.explanations import ensure_answer_language
        return ensure_answer_language(claims, lang, complete)

    def to_source_language(texts, target):
        from knot_rag.self_check_translate import model_translate
        return model_translate(texts, target, complete)

    return Services(complete, narrator or PiperNarrator(), resolve_pdf, translate, to_source_language, model)


class Worker:
    def __init__(self, settings: LessonVideoSettings, store: JobStore, services_factory,
                 voice: VoiceSettings | None = None, tts: TtsSettings | None = None) -> None:
        self.s, self.store, self.factory = settings, store, services_factory
        self.voice, self.tts = voice or VoiceSettings(), tts or TtsSettings()
        self._wake = threading.Event()
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None
        self._last_cleanup = 0.0

    def start(self) -> None:
        self.store.recover()
        self._thread = threading.Thread(target=self._loop, name="lesson-video-worker", daemon=True)
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()
        self._wake.set()

    def notify(self) -> None:
        self._wake.set()

    def _loop(self) -> None:
        while not self._stop.is_set():
            if time.time() - self._last_cleanup > 3600:
                self._last_cleanup = time.time()
                try:
                    self.store.cleanup()
                except Exception:  # cleanup never stops the worker
                    log.exception("lesson_video.cleanup_failed")
            job = self.store.next_queued()
            if job is None:
                self._wake.wait(5.0)
                self._wake.clear()
                continue
            self.run_one(job)

    def _produce(self, job_id: str, progress) -> dict:
        """One video. A failing external voice either fails the job or, when LESSON_VIDEO_TTS_FALLBACK=piper,
        redoes the whole video with Piper (one voice per video) and records why in the result."""
        job = self.store.get(job_id)
        choice = job["request"].get("voice", "standard")   # V1d; jobs from before it have no voice: standard
        try:
            services = self.factory() if choice == "standard" else self.factory(choice=choice)
            return produce(job, self.s, services, self.store, progress)
        except VoiceProviderError as exc:
            if self.voice.fallback != "piper" or not self.voice.is_external:
                raise
            log.warning("lesson_video.voice_fallback", extra={"job": job_id, "voice_code": exc.code})
            piper = PiperProvider(self.tts)
            req = job["request"]
            key = cache_key(req["course_id"], req["pages"], req["question"], req["lang"], req.get("model", ""),
                            piper.voice_id(req["lang"]), self.s)
            self.store.update(job_id, key=key)
            meta = produce(self.store.get(job_id), self.s, self.factory(provider="piper"), self.store, progress)
            meta["voice_fallback"] = {"from": "gemini", "to": "piper", "reason": exc.code}
            (self.store.artifact_dir(key) / "meta.json").write_text(json.dumps(meta, ensure_ascii=False), encoding="utf-8")
            return meta

    def run_one(self, job: dict) -> None:
        job_id = job["id"]
        self.store.update(job_id, status="RUNNING", stage="script", step=1, attempts=job.get("attempts", 0) + 1)

        def progress(stage: str, step: int) -> None:
            self.store.update(job_id, stage=stage, step=step)

        try:
            if self.store.artifact_ready(job["key"]):   # another job finished the same video meanwhile
                meta = self.store.read_meta(job["key"])
            else:
                meta = self._produce(job_id, progress)
            self.store.update(job_id, status="READY", stage="ready", step=4, result=meta, code=None)
        except (ScriptError, ComposeError) as exc:
            self.store.fail(job_id, exc.code)
            log.warning("lesson_video.failed", extra={"job": job_id, "code": exc.code})
        except VoiceProviderError as exc:
            self.store.fail(job_id, "TTS_PROVIDER_FAILED")
            log.warning("lesson_video.voice_failed", extra={"job": job_id, "voice_code": exc.code})
        except TtsUnavailable:
            self.store.fail(job_id, "TTS_UNAVAILABLE")
        except Exception:
            log.exception("lesson_video.internal_error")
            self.store.fail(job_id, "INTERNAL_ERROR")
