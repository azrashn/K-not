"""Internal routes of the lesson video (internal token; the NestJS backend is the only caller and
decides who may see which job):

- GET  /api/v1/lesson-videos/status                  → what is installed / switched on, and the voices
- POST /api/v1/lesson-videos/voice-preview           → 200 {key, duration_ms, voice} | 422 | 503 {error:{code}}
- POST /api/v1/lesson-videos                         → 202 {job_id, status, reused} | 429/503 {error:{code}}
- GET  /api/v1/lesson-videos/{id}                    → job record without the request body
- POST /api/v1/lesson-videos/{id}/retry              → 202 {job_id} | 404 | 409/429 {error:{code}}
- GET  /api/v1/lesson-videos/{id}/file | chapters | captions.vtt | chapters.vtt
"""

from __future__ import annotations

import hashlib

from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse
from pydantic import ConfigDict, Field

from knot_rag.explanations import question_language
from knot_rag.lesson_video.config import LessonVideoSettings
from knot_rag.lesson_video.store import JOB_ID, JobStore, QuotaError, cache_key
from knot_rag.lesson_video.voice import (
    AHENK_CREDIT,
    PREVIEW_TEXT,
    VoiceProviderError,
    VoiceSettings,
    external_blockers,
    gemini_voice_id,
    make_narrator,
    settings_for_choice,
)
from knot_rag.lesson_video.worker import Worker, llm_settings, production_services
from knot_rag.schemas.common import Identifier, StrictModel
from knot_rag.tts.engine import engine_installed, voice_ready
from knot_rag.tts.ahenk_voice import AHENK_VOICE, is_ahenk
from knot_rag.tts.piper_voice import TtsUnavailable
from knot_rag.tts.settings import TtsSettings


class PageRef(StrictModel):
    model_config = ConfigDict(extra="forbid")
    material_id: str = Field(pattern=r"^(pdf|file)_[A-Za-z0-9_-]{1,80}$")
    version: str = Field(pattern=r"^[a-f0-9]{64}$")
    storage_key: str = Field(pattern=r"^(documents|materials)/[A-Za-z0-9_-]+/original\.(pdf|pptx)$")
    page: int = Field(ge=1, le=500)
    label: str = Field(min_length=1, max_length=80)


class LessonVideoRequest(StrictModel):
    user_id: str = Field(pattern=r"^[A-Za-z0-9_-]{1,64}$")
    course_id: Identifier
    pages: list[PageRef] = Field(min_length=1, max_length=3)
    question: str = Field(default="", max_length=500)
    lang: Literal["tr", "en"] | None = None   # None = the language of the question
    answer_text: str = Field(default="", max_length=3000)
    # A selected graph or drawing (base64 JPEG): the video explains that picture. Stays on this computer.
    figure: str = Field(default="", max_length=235000)
    voice: Literal["standard", "ahenk-cep"] = "standard"


class VoicePreviewRequest(StrictModel):
    model_config = ConfigDict(extra="forbid")
    voice: Literal["standard", "ahenk-cep"] = "standard"
    lang: Literal["tr", "en"] = "tr"


def voice_identity(voice: VoiceSettings, tts: TtsSettings, lang: str, provider: str | None = None) -> str:
    """The voice that goes into a video's cache key (provider + model + voice for an external voice)."""
    if (provider or voice.provider) == "gemini":
        return gemini_voice_id(voice, lang)
    return tts.voice_for(lang)


def unavailable_reasons(settings: LessonVideoSettings, tts: TtsSettings, lang: str = "tr", voice: VoiceSettings | None = None) -> list[str]:
    voice = voice or VoiceSettings()
    reasons = []
    if not settings.enabled:
        reasons.append("DISABLED")
    if not settings.ffmpeg:
        reasons.append("FFMPEG_MISSING")
    if not settings.pdftotext or not settings.pdftoppm:
        reasons.append("POPPLER_MISSING")
    if voice.provider not in ("piper", "gemini"):
        reasons.append("TTS_PROVIDER_UNKNOWN")
    elif not tts.configured:
        reasons.append("TTS_NOT_CONFIGURED")
    elif voice.is_external:
        reasons.extend(external_blockers(voice))
        # With a declared Piper fallback the local voice must be ready too; without it Piper is not needed.
        if voice.fallback == "piper" and (not engine_installed(tts.voice_for(lang)) or (not voice_ready(tts, tts.voice_for(lang)) and not tts.auto_download)):
            reasons.append("PIPER_MISSING")
    elif not engine_installed(tts.voice_for(lang)):
        reasons.append("PIPER_MISSING")
    elif not voice_ready(tts, tts.voice_for(lang)) and not (tts.auto_download and not is_ahenk(tts.voice_for(lang))):
        reasons.append("VOICE_MISSING")
    if llm_settings() is None:
        reasons.append("MODEL_MISSING")
    return reasons


def ahenk_ready(tts: TtsSettings) -> bool:
    return engine_installed(AHENK_VOICE) and voice_ready(tts, AHENK_VOICE)


def voices_status(settings: LessonVideoSettings, tts: TtsSettings, lang: str, voice: VoiceSettings) -> list[dict]:
    """The voices a student may pick for this language. Ahenk Cep reads Turkish only."""
    out = [{"id": "standard", "available": not unavailable_reasons(settings, tts, lang, voice), "langs": ["tr", "en"],
            "credit": None}]
    out.append({"id": AHENK_VOICE, "available": lang == "tr" and ahenk_ready(tts), "langs": ["tr"], "credit": AHENK_CREDIT})
    return out


def _error(status: int, code: str) -> JSONResponse:
    return JSONResponse({"error": {"code": code}}, status_code=status)


def install(app, auth, settings: LessonVideoSettings | None = None, tts: TtsSettings | None = None,
            services_factory=None, voice: VoiceSettings | None = None) -> None:
    cfg = settings or LessonVideoSettings()
    tts_cfg = tts or TtsSettings()
    voice_cfg = voice or VoiceSettings()
    narrators: dict[tuple[str, str], object] = {}  # one per provider and voice: the spend guard keeps its total
    holder: dict[str, object] = {}

    def store() -> JobStore:
        if "store" not in holder:
            holder["store"] = JobStore(cfg)
        return holder["store"]  # type: ignore[return-value]

    def narrator_for(provider: str, choice: str):
        if (provider, choice) not in narrators:  # one narrator per provider and voice: the model loads once
            narrators[(provider, choice)] = make_narrator(voice_cfg, tts_cfg, provider, choice=choice)
        return narrators[(provider, choice)]

    def factory(provider: str | None = None, choice: str = "standard"):
        from knot_rag.visuals import Visual, source_pdf

        def resolve(ref: dict):
            body = Visual(course_id=ref["course_id"], material_id=ref["material_id"], version=ref["version"],
                          storage_key=ref["storage_key"], page=ref["page"])
            return source_pdf(body)[0]

        if services_factory is not None:
            return services_factory(resolve)
        chosen = "piper" if choice == AHENK_VOICE else (provider or voice_cfg.provider)
        return production_services(resolve, narrator_for(chosen, choice))

    def worker() -> Worker:
        if "worker" not in holder:
            holder["worker"] = Worker(cfg, store(), factory, voice_cfg, tts_cfg)
            holder["worker"].start()  # type: ignore[attr-defined]
        return holder["worker"]  # type: ignore[return-value]

    router = APIRouter(prefix="/api/v1/lesson-videos", dependencies=[Depends(auth)], tags=["lesson-video"])

    @router.get("/status")
    def status(lang: Literal["tr", "en"] = "tr") -> dict:
        reasons = unavailable_reasons(cfg, tts_cfg, lang, voice_cfg)
        return {"available": not reasons, "reasons": reasons, "voices": voices_status(cfg, tts_cfg, lang, voice_cfg), "limits": {
            "max_pages": cfg.max_pages, "max_beats": cfg.max_beats, "per_user_active": cfg.per_user_active,
            "per_user_hourly": cfg.per_user_hourly, "retention_days": cfg.retention_days}}

    # `def`: synthesis keeps a CPU busy, FastAPI runs it in its thread pool.
    @router.post("/voice-preview")
    def voice_preview(body: VoicePreviewRequest):
        """About five seconds of one voice, through the shared audio cache (heard once, then served from disk)."""
        if body.voice == AHENK_VOICE:
            if body.lang != "tr":
                return _error(422, "VOICE_NOT_FOR_LANG")
            if not ahenk_ready(tts_cfg):
                return _error(503, "UNAVAILABLE_AHENK_MISSING")
        v_cfg, t_cfg = settings_for_choice(body.voice, voice_cfg, tts_cfg)
        reasons = unavailable_reasons(cfg, t_cfg, body.lang, v_cfg)
        if reasons:
            return _error(503, "UNAVAILABLE_" + reasons[0])
        provider = "piper" if body.voice == AHENK_VOICE else voice_cfg.provider
        try:
            narrator = narrator_for(provider, body.voice)
            audio = narrator.cached(PREVIEW_TEXT[body.lang], body.lang)
        except TtsUnavailable:
            return _error(503, "UNAVAILABLE_TTS_UNAVAILABLE")
        except VoiceProviderError:
            return _error(503, "UNAVAILABLE_TTS_PROVIDER_FAILED")
        return {"key": audio.key, "duration_ms": audio.duration_ms, "voice": narrator.identity(body.lang)}

    @router.post("", status_code=202)
    def create(body: LessonVideoRequest):
        if body.lang is None:
            lang = question_language(body.question, body.answer_text) if body.question.strip() else "tr"
            body = body.model_copy(update={"lang": lang})
        if body.voice == AHENK_VOICE and not ahenk_ready(tts_cfg):
            return _error(503, "UNAVAILABLE_AHENK_MISSING")
        v_cfg, t_cfg = settings_for_choice(body.voice, voice_cfg, tts_cfg)
        reasons = unavailable_reasons(cfg, t_cfg, body.lang, v_cfg)
        if reasons:
            return _error(503, "UNAVAILABLE_" + reasons[0])
        pages = [p.model_dump() for p in body.pages[: cfg.max_pages]]
        model = (llm_settings() or ("", ""))[1]
        # The chosen voice is part of the key: another voice is another video, never the old one.
        # The answer is what gets read aloud, so another answer is another video.
        key = cache_key(body.course_id, pages, f"{body.question}\n{body.answer_text}" + (f"\nfig6:{hashlib.sha256(body.figure.encode()).hexdigest()}" if body.figure else ""), body.lang, model, voice_identity(v_cfg, t_cfg, body.lang), cfg)
        request = {"pages": pages, "question": body.question, "lang": body.lang, "answer_text": body.answer_text,
                   "figure": body.figure, "course_id": body.course_id, "model": model, "voice": body.voice}
        try:
            job = store().create(body.user_id, body.course_id, request, key)
        except QuotaError as exc:
            return _error(429, exc.code)
        if not job.get("reused"):
            worker().notify()
        return {"job_id": job["id"], "status": job["status"], "reused": bool(job.get("reused"))}

    def job_or_404(job_id: str) -> dict:
        job = store().get(job_id) if JOB_ID.match(job_id) else None
        if job is None:
            raise HTTPException(404, "Job not found.")
        return job

    @router.get("")
    def list_jobs(user_id: str, course_id: str) -> dict:
        """Newest first, at most 50: one user's records in one course (the backend filters again)."""
        if not cfg.enabled:
            return {"jobs": []}
        mine = [store().public(j) for j in store().all() if j["user_id"] == user_id and j["course_id"] == course_id]
        return {"jobs": sorted(mine, key=lambda j: j["created_at"], reverse=True)[:50]}

    @router.get("/{job_id}")
    def get(job_id: str) -> dict:
        return store().public(job_or_404(job_id))

    @router.post("/{job_id}/retry", status_code=202)
    def retry(job_id: str):
        """The same failed job again (the backend has checked the owner). 409 NOT_RETRYABLE when its failure
        does not pass by itself or it was retried too often; 429 ACTIVE_JOB_EXISTS when the user has a job running."""
        job_or_404(job_id)
        try:
            job = store().retry(job_id)
        except QuotaError as exc:
            return _error(409 if exc.code == "NOT_RETRYABLE" else 429, exc.code)
        worker().notify()
        return {"job_id": job["id"], "status": job["status"]}

    def artifact(job_id: str, name: str, media: str):
        job = job_or_404(job_id)
        path = store().artifact_dir(job["key"]) / name
        if job["status"] != "READY" or not path.is_file():
            raise HTTPException(404, "Not ready.")
        return FileResponse(path, media_type=media, headers={"Cache-Control": "private, no-store"})

    @router.get("/{job_id}/file")
    def file(job_id: str, request: Request):
        return artifact(job_id, "video.mp4", "video/mp4")

    @router.get("/{job_id}/chapters")
    def chapters(job_id: str):
        return artifact(job_id, "chapters.json", "application/json")

    @router.get("/{job_id}/captions.vtt")
    def captions(job_id: str):
        return artifact(job_id, "captions.vtt", "text/vtt; charset=utf-8")

    @router.get("/{job_id}/chapters.vtt")
    def chapters_vtt(job_id: str):
        return artifact(job_id, "chapters.vtt", "text/vtt; charset=utf-8")

    app.include_router(router)
