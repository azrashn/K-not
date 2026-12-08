"""The single worker (one job at a time on the whole server) and the production wiring."""

from __future__ import annotations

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
from knot_rag.lesson_video.store import JobStore
from knot_rag.tts.cache import AudioCache
from knot_rag.tts.piper_voice import PiperSynthesizer, TtsUnavailable
from knot_rag.tts.settings import TtsSettings
from knot_rag.tts.speech import speakable

log = logging.getLogger(__name__)


class PiperNarrator:
    """Piper clips through the shared audio cache (the same sentence is synthesized once)."""

    def __init__(self, cfg: TtsSettings | None = None, synthesizer=None) -> None:
        self.cfg = cfg or TtsSettings()
        self.synth = synthesizer or PiperSynthesizer(self.cfg)
        self._cache: AudioCache | None = None

    def clip(self, text: str, lang: str) -> bytes:
        if not self.cfg.configured:
            raise TtsUnavailable("TTS_KEY_SECRET is not configured")
        if self._cache is None:
            self._cache = AudioCache(self.cfg.cache_dir, self.cfg.key_secret)
        spoken = speakable(text, lang)
        audio = self._cache.get_or_create(spoken, self.cfg.voice_for(lang), self.synth)
        return audio.path.read_bytes()


def llm_settings() -> tuple[str, str] | None:
    url, model = os.environ.get("UNIFIED_LLM_BASE_URL", ""), os.environ.get("UNIFIED_LLM_MODEL", "")
    if not url or not model or not is_local_endpoint(url):
        return None
    return url, model


def production_services(resolve_pdf, narrator: PiperNarrator | None = None) -> Services:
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
    def __init__(self, settings: LessonVideoSettings, store: JobStore, services_factory) -> None:
        self.s, self.store, self.factory = settings, store, services_factory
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

    def run_one(self, job: dict) -> None:
        job_id = job["id"]
        self.store.update(job_id, status="RUNNING", stage="script", step=1, attempts=job.get("attempts", 0) + 1)

        def progress(stage: str, step: int) -> None:
            self.store.update(job_id, stage=stage, step=step)

        try:
            if self.store.artifact_ready(job["key"]):   # another job finished the same video meanwhile
                meta = self.store.read_meta(job["key"])
            else:
                meta = produce(self.store.get(job_id), self.s, self.factory(), self.store, progress)
            self.store.update(job_id, status="READY", stage="ready", step=4, result=meta, code=None)
        except (ScriptError, ComposeError) as exc:
            self.store.update(job_id, status="FAILED", stage="failed", code=exc.code)
            log.warning("lesson_video.failed", extra={"job": job_id, "code": exc.code})
        except TtsUnavailable:
            self.store.update(job_id, status="FAILED", stage="failed", code="TTS_UNAVAILABLE")
        except Exception:
            log.exception("lesson_video.internal_error")
            self.store.update(job_id, status="FAILED", stage="failed", code="INTERNAL_ERROR")
