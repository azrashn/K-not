"""Durable job records and finished videos on disk (no in-memory job table: a restart loses nothing).

Layout under LESSON_VIDEO_DIR (default data/generated/lesson-videos):
  jobs/<job_id>.json        one record per request (status, owner, request, result)
  artifacts/<key>/…         video.mp4, chapters.json, captions.vtt, chapters.vtt, meta.json
Videos are keyed by the SHA-256 of what they depend on, so the same request is produced once.
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import shutil
import threading
import time
import uuid
from pathlib import Path

from knot_rag.lesson_video.config import LessonVideoSettings

PIPELINE_VERSION = "lv13"  # lv13: limits, f(a) and 4x are read right; lv12: a video asked from an answer reads that answer; lv11: narrow frames widened, selected-area text kept off the title; lv10: frames without a fill; lv9: the sentence is written on screen, formulas steer the mark; lv8: the marked place is also shown enlarged; lv7: a translated sentence marks its lines, marks are tinted, footers are not narrated; lv6: two-column tables count as tables; lv5 (V1e): caption text no longer drawn into the frames
JOB_ID = re.compile(r"^[a-f0-9]{32}$")
KEY = re.compile(r"^[a-f0-9]{64}$")
ACTIVE = ("QUEUED", "RUNNING")
STEPS = 4
MAX_ATTEMPTS = 2
# Where a job can be when it fails; `failed_stage` keeps it (the record's `stage` becomes "failed").
WORK_STAGES = ("queued", "script", "verify", "audio", "video")
# Failures that can pass by themselves (a slow or stopped service, a restart). Missing tools, missing text and
# no grounded narration fail the same way again, so asking again is not offered for them.
RETRYABLE_CODES = frozenset({"TIMEOUT", "UNAVAILABLE", "RATE_LIMIT", "INVALID_OR_UNAVAILABLE_RESPONSE",
                             "TTS_PROVIDER_FAILED", "FFMPEG_TIMEOUT", "RESTARTED", "INTERNAL_ERROR"})
MAX_RETRIES = 3


class QuotaError(Exception):
    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


def cache_key(course_id: str, pages: list[dict], question: str, lang: str, model: str, voice: str, settings: LessonVideoSettings) -> str:
    """Stable for equal input: pages are (material, version, page) in the order asked."""
    payload = {
        "v": PIPELINE_VERSION, "course": course_id,
        "pages": [[p["material_id"], p["version"], p["page"]] for p in pages],
        "question": " ".join(question.split()), "lang": lang, "model": model, "voice": voice,
        "max_beats": settings.max_beats, "theme": settings.theme,
    }
    return hashlib.sha256(json.dumps(payload, sort_keys=True, ensure_ascii=False).encode("utf-8")).hexdigest()


class JobStore:
    def __init__(self, settings: LessonVideoSettings) -> None:
        self.s = settings
        self.jobs_dir = settings.out_dir / "jobs"
        self.artifacts_dir = settings.out_dir / "artifacts"
        self.work_dir = settings.out_dir / "work"
        self._lock = threading.RLock()
        for d in (self.jobs_dir, self.artifacts_dir, self.work_dir):
            d.mkdir(parents=True, exist_ok=True)

    # ---- records ----------------------------------------------------------------------------
    def _path(self, job_id: str) -> Path:
        if not JOB_ID.match(job_id):
            raise ValueError("invalid job id")
        return self.jobs_dir / f"{job_id}.json"

    def get(self, job_id: str) -> dict | None:
        if not JOB_ID.match(job_id):
            return None
        with self._lock:
            try:
                return json.loads(self._path(job_id).read_text(encoding="utf-8"))
            except (OSError, ValueError):
                return None

    def _write(self, job: dict) -> None:
        path = self._path(job["id"])
        tmp = path.with_name(f"{path.name}.{os.getpid()}.{threading.get_ident()}.part")
        tmp.write_text(json.dumps(job, ensure_ascii=False), encoding="utf-8")
        tmp.replace(path)

    def all(self) -> list[dict]:
        with self._lock:
            out = []
            for p in self.jobs_dir.glob("*.json"):
                try:
                    out.append(json.loads(p.read_text(encoding="utf-8")))
                except (OSError, ValueError):
                    continue
            return out

    def update(self, job_id: str, **fields) -> dict | None:
        with self._lock:
            job = self.get(job_id)
            if job is None:
                return None
            job.update(fields, updated_at=time.time())
            self._write(job)
            return job

    # ---- artifacts --------------------------------------------------------------------------
    def artifact_dir(self, key: str) -> Path:
        if not KEY.match(key):
            raise ValueError("invalid key")
        return self.artifacts_dir / key

    def artifact_ready(self, key: str) -> bool:
        return (self.artifact_dir(key) / "video.mp4").is_file() and (self.artifact_dir(key) / "chapters.json").is_file()

    # ---- creation with limits ---------------------------------------------------------------
    def create(self, user_id: str, course_id: str, request: dict, key: str, now: float | None = None) -> dict:
        """A job for `key`. V1f: when this user already has the same video (same key: pages, question, language,
        model, voice) ready or being made, that job is returned with `reused: True` and nothing new is written.
        A video that is already in the cache costs no work, so the per-user limits apply only to new work."""
        now = now or time.time()
        with self._lock:
            mine = [j for j in self.all() if j["user_id"] == user_id]
            for old in sorted(mine, key=lambda j: j["created_at"], reverse=True):
                if old["key"] == key and old["course_id"] == course_id and (
                        old["status"] in ACTIVE or (old["status"] == "READY" and self.artifact_ready(key))):
                    return {**old, "reused": True}
            cached = self.artifact_ready(key)
            if not cached:
                if sum(1 for j in mine if j["status"] in ACTIVE) >= self.s.per_user_active:
                    raise QuotaError("ACTIVE_JOB_EXISTS")
                # A page that could not be read never reached the model, so it costs no quota.
                if sum(1 for j in mine if now - j["created_at"] < 3600 and not j.get("cached") and j.get("code") not in ("SOURCE_UNREADABLE", "NO_PAGE_TEXT")) >= self.s.per_user_hourly:
                    raise QuotaError("HOURLY_LIMIT")
            job = {
                "id": uuid.uuid4().hex, "user_id": user_id, "course_id": course_id, "key": key,
                "status": "READY" if cached else "QUEUED", "stage": "ready" if cached else "queued",
                "step": STEPS if cached else 0, "steps": STEPS, "code": None, "attempts": 0,
                "cached": cached, "created_at": now, "updated_at": now, "request": request,
                "result": self.read_meta(key) if cached else None,
            }
            self._write(job)
            self._enforce_stored(user_id)
            return job

    def read_meta(self, key: str) -> dict | None:
        try:
            return json.loads((self.artifact_dir(key) / "meta.json").read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return None

    def _enforce_stored(self, user_id: str) -> None:
        finished = sorted((j for j in self.all() if j["user_id"] == user_id and j["status"] in ("READY", "FAILED")),
                          key=lambda j: j["created_at"])
        for job in finished[: max(0, len(finished) - self.s.per_user_stored)]:
            self._path(job["id"]).unlink(missing_ok=True)

    # ---- worker side ------------------------------------------------------------------------
    def next_queued(self) -> dict | None:
        with self._lock:
            queued = [j for j in self.all() if j["status"] == "QUEUED"]
            return min(queued, key=lambda j: j["created_at"]) if queued else None

    def recover(self) -> int:
        """After a restart a RUNNING job has no process: queue it again once, then give up."""
        n = 0
        with self._lock:
            for job in self.all():
                if job["status"] != "RUNNING":
                    continue
                if job.get("attempts", 0) >= MAX_ATTEMPTS:
                    self.fail(job["id"], "RESTARTED")
                else:
                    self.update(job["id"], status="QUEUED", stage="queued", step=0)
                n += 1
        return n

    def fail(self, job_id: str, code: str) -> dict | None:
        """FAILED with its code, keeping the stage the job was in when it stopped (None if it was not in one)."""
        with self._lock:
            job = self.get(job_id)
            if job is None:
                return None
            stage = job.get("stage")
            return self.update(job_id, status="FAILED", stage="failed", code=code,
                               failed_stage=stage if stage in WORK_STAGES else None)

    @staticmethod
    def retryable(job: dict) -> bool:
        return (job.get("status") == "FAILED" and job.get("code") in RETRYABLE_CODES
                and job.get("retries", 0) < MAX_RETRIES)

    def retry(self, job_id: str) -> dict:
        """The same failed job queued again with its own request. Not a new request: the hourly limit is not
        charged, but only one active job per user still holds. Raises QuotaError (NOT_RETRYABLE, ACTIVE_JOB_EXISTS)."""
        with self._lock:
            job = self.get(job_id)
            if job is None or not self.retryable(job):
                raise QuotaError("NOT_RETRYABLE")
            if sum(1 for j in self.all() if j["user_id"] == job["user_id"] and j["status"] in ACTIVE) >= self.s.per_user_active:
                raise QuotaError("ACTIVE_JOB_EXISTS")
            return self.update(job_id, status="QUEUED", stage="queued", step=0, code=None, failed_stage=None,
                               attempts=0, retries=job.get("retries", 0) + 1)

    def cleanup(self, now: float | None = None) -> dict:
        """Jobs older than the retention, then videos no job points at, then stale work folders."""
        now = now or time.time()
        limit = self.s.retention_days * 86400
        removed_jobs = removed_artifacts = 0
        with self._lock:
            keep: set[str] = set()
            for job in self.all():
                if job["status"] in ("READY", "FAILED") and now - job["created_at"] > limit:
                    self._path(job["id"]).unlink(missing_ok=True)
                    removed_jobs += 1
                else:
                    keep.add(job["key"])
            for d in self.artifacts_dir.iterdir():
                if d.is_dir() and d.name not in keep:
                    shutil.rmtree(d, ignore_errors=True)
                    removed_artifacts += 1
            for d in self.work_dir.iterdir():
                if d.is_dir() and now - d.stat().st_mtime > 86400:
                    shutil.rmtree(d, ignore_errors=True)
        return {"jobs": removed_jobs, "artifacts": removed_artifacts}

    def public(self, job: dict) -> dict:
        """What the backend gets: no request body (it holds storage paths)."""
        out = {k: job.get(k) for k in ("id", "user_id", "course_id", "status", "stage", "step", "steps", "code", "cached",
                                         "created_at", "updated_at")}
        out["failed_stage"] = job.get("failed_stage") if job.get("status") == "FAILED" else None
        out["retryable"] = self.retryable(job)
        out["result"] = job.get("result")
        return out
