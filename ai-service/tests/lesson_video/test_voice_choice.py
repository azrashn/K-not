"""V1d: the voice of one video (standard or Ahenk Cep), its preview, and voices whose sample rate is not 22050 Hz."""

from __future__ import annotations

import io
import wave

import pytest
from PIL import Image

from knot_rag.lesson_video import compose
from knot_rag.lesson_video import voice as V
from knot_rag.lesson_video.config import LessonVideoSettings
from knot_rag.lesson_video.render import Renderer
from knot_rag.lesson_video.store import JobStore
from knot_rag.tts.settings import TtsSettings

AHENK = "ahenk-cep"
PAGE = {"material_id": "pdf_a", "version": "0" * 64, "storage_key": "documents/a/original.pdf", "page": 1, "label": "Notlar · s.1"}


def wav_bytes(ms: int, rate: int) -> bytes:
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1), w.setsampwidth(2), w.setframerate(rate)
        w.writeframes(b"\x01\x00" * round(rate * ms / 1000))
    return buf.getvalue()


def tts(tmp_path, **kw) -> TtsSettings:
    return TtsSettings(cache_dir=tmp_path / "cache", key_secret="s" * 32, **kw)


class RateNarrator:
    def __init__(self, rate: int):
        self.rate = rate

    def clip(self, text, lang):
        return wav_bytes(1000, self.rate)


# ---- sample rate: the intro silence takes the voice's format ------------------------------------------------
@pytest.mark.parametrize("rate", [22050, 24000, 48000])
def test_a_video_starting_with_silence_works_for_every_voice_rate(rate):
    base = Image.new("RGB", (1920, 1080), "white")
    scenes = [compose.Scene("intro", base, None, silent_seconds=2.0),
              compose.Scene("page", base, "Birinci cümle burada.", "Doc · s.4", "pdf_a", 4, "Satır"),
              compose.Scene("closing", base, "Bitti.", "Doc · s.4")]
    tl = compose.build_timeline(scenes, RateNarrator(rate), "tr", Renderer(), 2.5)
    with wave.open(io.BytesIO(tl.wav), "rb") as w:
        assert w.getframerate() == rate
        # 2.0 s intro + 1.0 s + 0.45 s + 1.0 s + 0.45 s
        assert w.getnframes() == round(2.0 * rate) + rate + round(0.45 * rate) + rate + round(0.45 * rate)
    assert [c["start_ms"] for c in tl.chapters] == [0, 2000, 3450] and tl.duration_ms == 4900


def test_two_clips_of_different_formats_are_still_refused():
    w = compose._Wav()
    w.add_silence(1.0)
    w.add_clip(wav_bytes(100, 48000))
    with pytest.raises(compose.ComposeError) as e:
        w.add_clip(wav_bytes(100, 22050))
    assert e.value.code == "AUDIO_FORMAT_MISMATCH"


def test_silence_only_keeps_the_old_default_format():
    w = compose._Wav()
    w.add_silence(0.5)
    assert w.ms == 500
    with wave.open(io.BytesIO(w.bytes()), "rb") as out:
        assert (out.getnchannels(), out.getsampwidth(), out.getframerate(), out.getnframes()) == (1, 2, 22050, 11025)


def test_silence_before_the_first_clip_is_counted_in_time_before_the_format_is_known():
    w = compose._Wav()
    w.add_silence(2.5)
    assert w.ms == 2500
    w.add_clip(wav_bytes(1000, 48000))
    assert w.ms == 3500


# ---- the voice choice ----------------------------------------------------------------------------------
def test_ahenk_choice_is_local_without_fallback_and_reads_turkish_only(tmp_path):
    base_voice = V.VoiceSettings(provider="gemini", fallback="piper")
    v, t = V.settings_for_choice(AHENK, base_voice, tts(tmp_path))
    assert (v.provider, v.fallback, t.voice_for("tr")) == ("piper", "none", AHENK)
    assert t.voice_for("en") == tts(tmp_path).voice_for("en")
    same_v, same_t = V.settings_for_choice("standard", base_voice, tts(tmp_path))
    assert same_v is base_voice and same_t.voice_for("tr") == tts(tmp_path).voice_for("tr")


def test_ahenk_narrator_says_which_voice_it_is(tmp_path):
    n = V.make_narrator(V.VoiceSettings(provider="piper"), tts(tmp_path), choice=AHENK)
    assert n.identity("tr") == {"provider": "piper", "voice": AHENK}
    assert n.identity("en") == {"provider": "piper", "voice": tts(tmp_path).voice_en}
    standard = V.make_narrator(V.VoiceSettings(provider="piper"), tts(tmp_path))
    assert standard.identity("tr") == {"provider": "piper", "voice": tts(tmp_path).voice_tr}


def test_another_voice_is_another_video(tmp_path):
    from knot_rag.lesson_video.routes import voice_identity
    from knot_rag.lesson_video.store import cache_key

    s = LessonVideoSettings(out_dir=tmp_path)
    keys = {}
    for choice in V.VOICE_CHOICES:
        v, t = V.settings_for_choice(choice, V.VoiceSettings(provider="piper"), tts(tmp_path))
        keys[choice] = cache_key("c1", [PAGE], "", "tr", "m", voice_identity(v, t, "tr"), s)
    assert keys["standard"] != keys[AHENK]


def test_preview_clip_is_cached_once_and_has_a_key(tmp_path):
    class Provider:
        name = "piper"
        calls = 0

        def voice_id(self, lang):
            return "fake-voice"

        def synthesize(self, text, lang):
            Provider.calls += 1
            return wav_bytes(5000, 48000)

    n = V.CachedNarrator(Provider(), tts(tmp_path))
    first = n.cached(V.PREVIEW_TEXT["tr"], "tr")
    again = n.cached(V.PREVIEW_TEXT["tr"], "tr")
    assert first.key == again.key and len(first.key) == 64 and first.duration_ms == 5000 and Provider.calls == 1
    assert n.clip(V.PREVIEW_TEXT["tr"], "tr") == first.path.read_bytes()


# ---- worker: the job's voice reaches the services ---------------------------------------------------------
def test_worker_builds_services_with_the_jobs_voice(tmp_path, monkeypatch):
    from knot_rag.lesson_video import worker as worker_mod

    js = JobStore(LessonVideoSettings(out_dir=tmp_path))
    calls = []

    def factory(**kw):
        calls.append(kw)
        return object()

    monkeypatch.setattr(worker_mod, "produce", lambda job, s, services, store, progress: {"beats": 1})
    req = {"pages": [], "question": "", "lang": "tr", "answer_text": "", "course_id": "c1"}
    old = js.create("u1", "c1", req, "a" * 64)                                     # a job from before V1d
    worker_mod.Worker(js.s, js, factory).run_one(old)
    chosen = js.create("u2", "c1", {**req, "voice": AHENK}, "b" * 64)
    worker_mod.Worker(js.s, js, factory).run_one(chosen)
    assert calls == [{}, {"choice": AHENK}]
    assert js.get(chosen["id"])["status"] == "READY"


# ---- internal routes ---------------------------------------------------------------------------------------
@pytest.fixture
def client(tmp_path, monkeypatch):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient

    from knot_rag.lesson_video import routes

    class QuietWorker:
        def __init__(self, *a, **kw):
            pass

        def start(self):
            pass

        def notify(self):
            pass

    class FakeNarrator:
        def __init__(self, choice):
            self.choice = choice

        def identity(self, lang):
            return {"provider": "piper", "voice": AHENK if self.choice == AHENK and lang == "tr" else "tr_TR-dfki-medium"}

        def cached(self, text, lang):
            class Audio:
                key, duration_ms = "c" * 64, 4800
            return Audio()

    state = {"ahenk": False, "reasons": []}
    monkeypatch.setattr(routes, "Worker", QuietWorker)
    monkeypatch.setattr(routes, "ahenk_ready", lambda t: state["ahenk"])
    monkeypatch.setattr(routes, "unavailable_reasons", lambda *a, **k: list(state["reasons"]))
    monkeypatch.setattr(routes, "make_narrator", lambda v, t, p=None, choice="standard": FakeNarrator(choice))
    settings = LessonVideoSettings(out_dir=tmp_path)
    app = FastAPI()
    routes.install(app, lambda: None, settings=settings, tts=tts(tmp_path), voice=V.VoiceSettings(provider="piper"),
                   services_factory=lambda resolve: None)
    return TestClient(app), state, JobStore(settings)


def body(**kw):
    return {"user_id": "u1", "course_id": "c1", "pages": [PAGE], **kw}


def test_status_lists_the_voices_with_ahenk_turkish_only(client):
    c, state, _ = client
    voices = {v["id"]: v for v in c.get("/api/v1/lesson-videos/status").json()["voices"]}
    assert voices["standard"]["available"] is True and voices[AHENK]["available"] is False
    state["ahenk"] = True
    voices = {v["id"]: v for v in c.get("/api/v1/lesson-videos/status").json()["voices"]}
    assert voices[AHENK] == {"id": AHENK, "available": True, "langs": ["tr"], "credit": "Ahenk Cep, Ahenk, CC BY 4.0"}
    en = {v["id"]: v for v in c.get("/api/v1/lesson-videos/status?lang=en").json()["voices"]}
    assert en[AHENK]["available"] is False


def test_create_with_ahenk_missing_is_503_and_nothing_is_queued(client):
    c, _, js = client
    r = c.post("/api/v1/lesson-videos", json=body(voice=AHENK))
    assert r.status_code == 503 and r.json() == {"error": {"code": "UNAVAILABLE_AHENK_MISSING"}} and js.all() == []


def test_create_records_the_voice_and_another_voice_is_another_video(client):
    c, state, js = client
    state["ahenk"] = True
    first = c.post("/api/v1/lesson-videos", json=body()).json()
    js.update(first["job_id"], status="FAILED")                                   # one active job per user
    second = c.post("/api/v1/lesson-videos", json=body(voice=AHENK)).json()
    a, b = js.get(first["job_id"]), js.get(second["job_id"])
    assert a["request"]["voice"] == "standard" and b["request"]["voice"] == AHENK and a["key"] != b["key"]


def test_create_refuses_an_unknown_voice(client):
    c, _, _ = client
    assert c.post("/api/v1/lesson-videos", json=body(voice="someone")).status_code == 422


def test_preview_answers_a_cache_key_and_the_voice(client):
    c, state, _ = client
    r = c.post("/api/v1/lesson-videos/voice-preview", json={"voice": "standard", "lang": "tr"})
    assert r.status_code == 200 and r.json() == {"key": "c" * 64, "duration_ms": 4800,
                                                 "voice": {"provider": "piper", "voice": "tr_TR-dfki-medium"}}
    state["ahenk"] = True
    r = c.post("/api/v1/lesson-videos/voice-preview", json={"voice": AHENK, "lang": "tr"})
    assert r.status_code == 200 and r.json()["voice"]["voice"] == AHENK


def test_preview_refusals(client):
    c, state, _ = client
    assert c.post("/api/v1/lesson-videos/voice-preview", json={"voice": AHENK, "lang": "tr"}).json() == \
        {"error": {"code": "UNAVAILABLE_AHENK_MISSING"}}
    state["ahenk"] = True
    r = c.post("/api/v1/lesson-videos/voice-preview", json={"voice": AHENK, "lang": "en"})
    assert r.status_code == 422 and r.json() == {"error": {"code": "VOICE_NOT_FOR_LANG"}}
    state["reasons"] = ["PIPER_MISSING"]
    r = c.post("/api/v1/lesson-videos/voice-preview", json={"voice": "standard", "lang": "tr"})
    assert r.status_code == 503 and r.json() == {"error": {"code": "UNAVAILABLE_PIPER_MISSING"}}
    assert c.post("/api/v1/lesson-videos/voice-preview", json={"voice": "x"}).status_code == 422
