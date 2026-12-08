"""Internal routes of the lesson video (internal token; the NestJS backend is the only caller and
decides who may see which job):

- GET  /api/v1/lesson-videos/status                  → what is installed / switched on
- POST /api/v1/lesson-videos                         → 202 {job_id} | 429/503 {error:{code}}
- GET  /api/v1/lesson-videos/{id}                    → job record without the request body
- GET  /api/v1/lesson-videos/{id}/file | chapters | captions.vtt | chapters.vtt
"""

from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse
from pydantic import ConfigDict, Field

from knot_rag.lesson_video.config import LessonVideoSettings
from knot_rag.lesson_video.store import JOB_ID, JobStore, QuotaError, cache_key
from knot_rag.lesson_video.worker import PiperNarrator, Worker, llm_settings, production_services
from knot_rag.schemas.common import Identifier, StrictModel
from knot_rag.tts.piper_voice import piper_installed, voice_files_present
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
    lang: Literal["tr", "en"] = "tr"
    answer_text: str = Field(default="", max_length=3000)


def unavailable_reasons(settings: LessonVideoSettings, tts: TtsSettings, lang: str = "tr") -> list[str]:
    reasons = []
    if not settings.enabled:
        reasons.append("DISABLED")
    if not settings.ffmpeg:
        reasons.append("FFMPEG_MISSING")
    if not settings.pdftotext or not settings.pdftoppm:
        reasons.append("POPPLER_MISSING")
    if not piper_installed():
        reasons.append("PIPER_MISSING")
    elif not tts.configured:
        reasons.append("TTS_NOT_CONFIGURED")
    elif not voice_files_present(tts, tts.voice_for(lang)) and not tts.auto_download:
        reasons.append("VOICE_MISSING")
    if llm_settings() is None:
        reasons.append("MODEL_MISSING")
    return reasons


def _error(status: int, code: str) -> JSONResponse:
    return JSONResponse({"error": {"code": code}}, status_code=status)


def install(app, auth, settings: LessonVideoSettings | None = None, tts: TtsSettings | None = None,
            services_factory=None) -> None:
    cfg = settings or LessonVideoSettings()
    tts_cfg = tts or TtsSettings()
    holder: dict[str, object] = {}

    def store() -> JobStore:
        if "store" not in holder:
            holder["store"] = JobStore(cfg)
        return holder["store"]  # type: ignore[return-value]

    def factory():
        from knot_rag.visuals import Visual, source_pdf

        def resolve(ref: dict):
            body = Visual(course_id=ref["course_id"], material_id=ref["material_id"], version=ref["version"],
                          storage_key=ref["storage_key"], page=ref["page"])
            return source_pdf(body)[0]

        if services_factory is not None:
            return services_factory(resolve)
        return production_services(resolve, PiperNarrator(tts_cfg))

    def worker() -> Worker:
        if "worker" not in holder:
            holder["worker"] = Worker(cfg, store(), factory)
            holder["worker"].start()  # type: ignore[attr-defined]
        return holder["worker"]  # type: ignore[return-value]

    router = APIRouter(prefix="/api/v1/lesson-videos", dependencies=[Depends(auth)], tags=["lesson-video"])

    @router.get("/status")
    def status(lang: Literal["tr", "en"] = "tr") -> dict:
        reasons = unavailable_reasons(cfg, tts_cfg, lang)
        return {"available": not reasons, "reasons": reasons, "limits": {
            "max_pages": cfg.max_pages, "max_beats": cfg.max_beats, "per_user_active": cfg.per_user_active,
            "per_user_hourly": cfg.per_user_hourly, "retention_days": cfg.retention_days}}

    @router.post("", status_code=202)
    def create(body: LessonVideoRequest):
        reasons = unavailable_reasons(cfg, tts_cfg, body.lang)
        if reasons:
            return _error(503, "UNAVAILABLE_" + reasons[0])
        pages = [p.model_dump() for p in body.pages[: cfg.max_pages]]
        model = (llm_settings() or ("", ""))[1]
        key = cache_key(body.course_id, pages, body.question, body.lang, model, tts_cfg.voice_for(body.lang), cfg)
        request = {"pages": pages, "question": body.question, "lang": body.lang, "answer_text": body.answer_text,
                   "course_id": body.course_id}
        try:
            job = store().create(body.user_id, body.course_id, request, key)
        except QuotaError as exc:
            return _error(429, exc.code)
        worker().notify()
        return {"job_id": job["id"], "status": job["status"]}

    def job_or_404(job_id: str) -> dict:
        job = store().get(job_id) if JOB_ID.match(job_id) else None
        if job is None:
            raise HTTPException(404, "Job not found.")
        return job

    @router.get("")
    def list_jobs(user_id: str, course_id: str) -> dict:
        """Newest first, at most 20: one user's records in one course (the backend filters again)."""
        if not cfg.enabled:
            return {"jobs": []}
        mine = [store().public(j) for j in store().all() if j["user_id"] == user_id and j["course_id"] == course_id]
        return {"jobs": sorted(mine, key=lambda j: j["created_at"], reverse=True)[:20]}

    @router.get("/{job_id}")
    def get(job_id: str) -> dict:
        return store().public(job_or_404(job_id))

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
