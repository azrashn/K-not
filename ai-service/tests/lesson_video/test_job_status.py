"""V1a: a failed job says in which stage it stopped and whether asking again can help; a retry queues the same job."""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from knot_rag.lesson_video import store
from knot_rag.lesson_video.config import LessonVideoSettings

CONTRACT = json.loads((Path(__file__).parents[1] / "contract" / "lesson_video_job_status_response.json").read_text(encoding="utf-8"))
REQ = {"pages": [], "question": "", "lang": "tr", "answer_text": "", "course_id": "c1"}
KEY1, KEY2 = "a" * 64, "b" * 64


def make_store(tmp_path, **kw) -> store.JobStore:
    return store.JobStore(LessonVideoSettings(out_dir=tmp_path, **kw))


def failed_at(js: store.JobStore, stage: str, code: str, user: str = "u1", key: str = KEY1) -> dict:
    job = js.create(user, "c1", REQ, key)
    js.update(job["id"], status="RUNNING", stage=stage)
    return js.fail(job["id"], code)


# ---- store ------------------------------------------------------------------------------------
def test_fail_keeps_the_stage_the_job_stopped_in(tmp_path):
    js = make_store(tmp_path)
    job = failed_at(js, "audio", "TTS_PROVIDER_FAILED")
    assert job["status"] == "FAILED" and job["stage"] == "failed" and job["failed_stage"] == "audio"
    assert js.fail("f" * 32, "TIMEOUT") is None                                  # unknown job


def test_fail_outside_a_work_stage_records_no_stage(tmp_path):
    js = make_store(tmp_path)
    job = failed_at(js, "ready", "INTERNAL_ERROR")
    assert job["failed_stage"] is None


def test_restart_failure_keeps_its_stage_and_can_be_retried(tmp_path):
    js = make_store(tmp_path)
    job = js.create("u1", "c1", REQ, KEY1)
    js.update(job["id"], status="RUNNING", stage="video", step=4, attempts=store.MAX_ATTEMPTS)
    js.recover()
    pub = js.public(js.get(job["id"]))
    assert pub["code"] == "RESTARTED" and pub["failed_stage"] == "video" and pub["retryable"] is True


@pytest.mark.parametrize("code", sorted(store.RETRYABLE_CODES))
def test_passing_failures_are_retryable(tmp_path, code):
    js = make_store(tmp_path)
    assert js.public(failed_at(js, "script", code))["retryable"] is True


@pytest.mark.parametrize("code", ["NO_GROUNDED_NARRATION", "NO_PAGE_TEXT", "SOURCE_UNREADABLE", "MODEL_UNAVAILABLE",
                                  "TTS_UNAVAILABLE", "FFMPEG_UNAVAILABLE", "TOO_MANY_SCENES", "AUTH", "WHATEVER"])
def test_failures_that_repeat_are_not_retryable(tmp_path, code):
    js = make_store(tmp_path)
    assert js.public(failed_at(js, "script", code))["retryable"] is False


def test_only_a_failed_job_is_retryable_and_says_a_failed_stage(tmp_path):
    js = make_store(tmp_path)
    job = js.create("u1", "c1", REQ, KEY1)
    js.update(job["id"], status="RUNNING", stage="audio", code="TIMEOUT", failed_stage="audio")   # stale fields
    pub = js.public(js.get(job["id"]))
    assert pub["retryable"] is False and pub["failed_stage"] is None


def test_retry_queues_the_same_job_with_its_own_request_and_clears_the_failure(tmp_path):
    js = make_store(tmp_path, per_user_hourly=1)
    job = failed_at(js, "script", "TIMEOUT")
    again = js.retry(job["id"])                                                  # hourly limit is not charged
    assert again["id"] == job["id"] and again["status"] == "QUEUED" and again["stage"] == "queued" and again["step"] == 0
    assert again["code"] is None and again["failed_stage"] is None and again["retries"] == 1 and again["attempts"] == 0
    assert again["request"] == REQ and again["key"] == KEY1 and again["created_at"] == job["created_at"]
    assert js.next_queued()["id"] == job["id"]


def test_retry_refuses_a_failure_that_would_repeat_and_a_job_that_did_not_fail(tmp_path):
    js = make_store(tmp_path)
    for job_id in (failed_at(js, "verify", "NO_GROUNDED_NARRATION")["id"], js.create("u2", "c1", REQ, KEY2)["id"], "f" * 32):
        with pytest.raises(store.QuotaError) as e:
            js.retry(job_id)
        assert e.value.code == "NOT_RETRYABLE"


def test_retry_respects_one_active_job_per_user(tmp_path):
    js = make_store(tmp_path)
    job = failed_at(js, "script", "TIMEOUT")
    js.create("u1", "c1", REQ, KEY2)                                              # another job now running
    with pytest.raises(store.QuotaError) as e:
        js.retry(job["id"])
    assert e.value.code == "ACTIVE_JOB_EXISTS" and js.get(job["id"])["status"] == "FAILED"


def test_retries_are_capped(tmp_path):
    js = make_store(tmp_path)
    job = failed_at(js, "script", "TIMEOUT")
    for _ in range(store.MAX_RETRIES):
        js.retry(job["id"])
        js.update(job["id"], status="RUNNING", stage="script")
        js.fail(job["id"], "TIMEOUT")
    assert js.public(js.get(job["id"]))["retryable"] is False
    with pytest.raises(store.QuotaError):
        js.retry(job["id"])


def test_public_record_matches_the_contract_example(tmp_path):
    js = make_store(tmp_path)
    for name in ("queued", "running", "failed_retryable", "failed_not_retryable"):
        example = CONTRACT["cases"][name]["ai_service_job"]
        job = js.create("u1", "c1", REQ, KEY1)
        fields = {k: example[k] for k in ("status", "stage", "step", "code")}
        if example["status"] == "FAILED":
            js.update(job["id"], status="RUNNING", stage=example["failed_stage"], step=example["step"])
            js.fail(job["id"], example["code"])
        else:
            js.update(job["id"], **fields)
        pub = js.public(js.get(job["id"]))
        assert set(pub) == set(example), name
        assert {k: pub[k] for k in ("status", "stage", "step", "code", "failed_stage", "retryable")} == \
               {k: example[k] for k in ("status", "stage", "step", "code", "failed_stage", "retryable")}, name
        js._path(job["id"]).unlink()


# ---- worker: the stage a real failure happens in ---------------------------------------------
def test_worker_records_the_stage_of_the_failure(tmp_path, monkeypatch):
    from knot_rag.lesson_video import worker as worker_mod
    from knot_rag.lesson_video.compose import ComposeError
    from knot_rag.lesson_video.script import ScriptError

    js = make_store(tmp_path)

    def video_stage_times_out(job, settings, services, store_, progress):
        progress("audio", 3)
        progress("video", 4)
        raise ComposeError("FFMPEG_TIMEOUT")

    monkeypatch.setattr(worker_mod, "produce", video_stage_times_out)
    job = js.create("u1", "c1", REQ, KEY1)
    worker_mod.Worker(js.s, js, lambda **kw: object()).run_one(job)
    done = js.public(js.get(job["id"]))
    assert done["status"] == "FAILED" and done["code"] == "FFMPEG_TIMEOUT" and done["failed_stage"] == "video" and done["retryable"]

    def model_missing(**kw):
        raise ScriptError("MODEL_UNAVAILABLE")

    job2 = js.create("u2", "c1", REQ, KEY2)
    worker_mod.Worker(js.s, js, model_missing).run_one(job2)
    done2 = js.public(js.get(job2["id"]))
    assert done2["code"] == "MODEL_UNAVAILABLE" and done2["failed_stage"] == "script" and not done2["retryable"]


# ---- internal route -----------------------------------------------------------------------------
def test_retry_route_202_409_404(tmp_path, monkeypatch):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient

    from knot_rag.lesson_video import routes

    class QuietWorker:                       # no background thread in a unit test
        notified = 0

        def __init__(self, *a, **kw):
            pass

        def start(self):
            pass

        def notify(self):
            QuietWorker.notified += 1

    monkeypatch.setattr(routes, "Worker", QuietWorker)
    settings = LessonVideoSettings(out_dir=tmp_path)
    app = FastAPI()
    routes.install(app, lambda: None, settings=settings, services_factory=lambda resolve: None)
    js = store.JobStore(settings)
    retryable = failed_at(js, "audio", "TTS_PROVIDER_FAILED")
    final = failed_at(js, "verify", "NO_GROUNDED_NARRATION", user="u2", key=KEY2)
    client = TestClient(app)

    r = client.post(f"/api/v1/lesson-videos/{retryable['id']}/retry")
    assert r.status_code == 202 and r.json() == {"job_id": retryable["id"], "status": "QUEUED"} and QuietWorker.notified == 1
    assert client.get(f"/api/v1/lesson-videos/{retryable['id']}").json()["retryable"] is False     # queued now
    r = client.post(f"/api/v1/lesson-videos/{final['id']}/retry")
    assert r.status_code == 409 and r.json() == {"error": {"code": "NOT_RETRYABLE"}}
    assert client.post(f"/api/v1/lesson-videos/{'f' * 32}/retry").status_code == 404
    assert client.post("/api/v1/lesson-videos/not-a-job/retry").status_code == 404
