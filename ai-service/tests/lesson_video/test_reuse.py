"""V1f: asking again for a video the student already has (same pages, question, language, model and voice) gives
that video back instead of making it again; a cached video costs none of the per-user limits."""

from __future__ import annotations

import json

import pytest

from knot_rag.lesson_video import store
from knot_rag.lesson_video.config import LessonVideoSettings

REQ = {"pages": [], "question": "TCP nedir?", "lang": "tr", "answer_text": "", "course_id": "c1"}
KEY, OTHER = "a" * 64, "b" * 64


def make_store(tmp_path, **kw) -> store.JobStore:
    return store.JobStore(LessonVideoSettings(out_dir=tmp_path, **kw))


def finish(js: store.JobStore, job: dict) -> None:
    """The worker's end state: the artifact on disk and the job READY."""
    d = js.artifact_dir(job["key"])
    d.mkdir(parents=True, exist_ok=True)
    (d / "video.mp4").write_bytes(b"mp4")
    (d / "chapters.json").write_text("[]", encoding="utf-8")
    (d / "meta.json").write_text(json.dumps({"duration_ms": 1000}), encoding="utf-8")
    js.update(job["id"], status="READY", stage="ready", step=store.STEPS, result={"duration_ms": 1000})


def test_the_same_ready_video_is_given_back_without_a_new_record_or_a_limit(tmp_path):
    js = make_store(tmp_path, per_user_hourly=1)
    first = js.create("u1", "c1", REQ, KEY)
    finish(js, first)
    again = js.create("u1", "c1", REQ, KEY)                                     # hourly limit already used
    assert again["id"] == first["id"] and again["reused"] is True and again["status"] == "READY"
    assert len(js.all()) == 1 and "reused" not in js.get(first["id"])          # nothing written


def test_the_same_video_being_made_is_given_back_not_refused(tmp_path):
    js = make_store(tmp_path)
    first = js.create("u1", "c1", REQ, KEY)
    again = js.create("u1", "c1", REQ, KEY)
    assert again["id"] == first["id"] and again["reused"] is True and again["status"] == "QUEUED"
    with pytest.raises(store.QuotaError) as e:                                 # another video still waits
        js.create("u1", "c1", REQ, OTHER)
    assert e.value.code == "ACTIVE_JOB_EXISTS"


def test_a_failed_video_or_one_whose_files_are_gone_is_made_again(tmp_path):
    js = make_store(tmp_path)
    failed = js.create("u1", "c1", REQ, KEY)
    js.fail(failed["id"], "TIMEOUT")
    second = js.create("u1", "c1", REQ, KEY)
    assert second["id"] != failed["id"] and not second.get("reused")
    finish(js, second)
    for f in js.artifact_dir(KEY).iterdir():                                   # retention removed the files
        f.unlink()
    third = js.create("u1", "c1", REQ, KEY)
    assert third["id"] not in (failed["id"], second["id"]) and third["status"] == "QUEUED"


def test_another_users_video_is_not_their_record_but_its_cache_costs_no_limit(tmp_path):
    js = make_store(tmp_path, per_user_hourly=1)
    theirs = js.create("u2", "c1", REQ, KEY)
    finish(js, theirs)
    js.create("u1", "c1", REQ, OTHER)                                         # u1: hourly used, one job waiting
    mine = js.create("u1", "c1", REQ, KEY)                                     # ready in the cache: no work
    assert mine["id"] != theirs["id"] and mine["user_id"] == "u1"
    assert mine["status"] == "READY" and mine["cached"] is True and not mine.get("reused")


def test_cached_videos_do_not_use_up_the_hourly_limit_for_new_work(tmp_path):
    js = make_store(tmp_path, per_user_hourly=1)
    theirs = js.create("u2", "c1", REQ, KEY)
    finish(js, theirs)
    js.create("u1", "c1", REQ, KEY)                                            # cached, free
    real = js.create("u1", "c1", REQ, OTHER)
    assert real["status"] == "QUEUED"                                          # the one real job of the hour
    js.update(real["id"], status="FAILED")
    with pytest.raises(store.QuotaError) as e:
        js.create("u1", "c1", REQ, "c" * 64)
    assert e.value.code == "HOURLY_LIMIT"


def test_another_voice_is_another_video(tmp_path):
    js = make_store(tmp_path)
    first = js.create("u1", "c1", REQ, KEY)
    finish(js, first)
    other_voice = js.create("u1", "c1", {**REQ, "voice": "ahenk-cep"}, OTHER)   # the voice is in the key
    assert other_voice["id"] != first["id"] and not other_voice.get("reused")


def test_route_says_when_it_gave_a_video_back(tmp_path, monkeypatch):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient

    from knot_rag.lesson_video import routes
    from knot_rag.lesson_video.voice import VoiceSettings
    from knot_rag.tts.settings import TtsSettings

    class QuietWorker:
        notified = 0

        def __init__(self, *a, **kw):
            pass

        def start(self):
            pass

        def notify(self):
            QuietWorker.notified += 1

    monkeypatch.setattr(routes, "Worker", QuietWorker)
    monkeypatch.setattr(routes, "unavailable_reasons", lambda *a, **k: [])
    settings = LessonVideoSettings(out_dir=tmp_path)
    app = FastAPI()
    routes.install(app, lambda: None, settings=settings, tts=TtsSettings(cache_dir=tmp_path / "c", key_secret="s" * 32),
                   voice=VoiceSettings(provider="piper"), services_factory=lambda resolve: None)
    page = {"material_id": "pdf_a", "version": "0" * 64, "storage_key": "documents/a/original.pdf", "page": 1,
            "label": "Notlar · s.1"}
    body = {"user_id": "u1", "course_id": "c1", "pages": [page], "question": "TCP nedir?"}
    c = TestClient(app)
    first = c.post("/api/v1/lesson-videos", json=body).json()
    again = c.post("/api/v1/lesson-videos", json=body)
    assert first["reused"] is False and QuietWorker.notified == 1
    assert again.status_code == 202 and again.json() == {"job_id": first["job_id"], "status": "QUEUED", "reused": True}
    assert QuietWorker.notified == 1                                          # nothing new to make
