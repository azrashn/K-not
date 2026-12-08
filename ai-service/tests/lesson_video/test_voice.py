"""Voice providers behind one interface. No real network: Gemini is a mock transport, the key is a dummy."""

import base64
import io
import json
import wave
from pathlib import Path

import httpx
import pytest

from knot_rag.config import LLMSettings
from knot_rag.generation.providers.policy import ExternalCallsNotApproved
from knot_rag.lesson_video import voice as V
from knot_rag.lesson_video.config import LessonVideoSettings
from knot_rag.lesson_video.pipeline import Services
from knot_rag.lesson_video.routes import unavailable_reasons, voice_identity
from knot_rag.lesson_video.store import JobStore
from knot_rag.lesson_video.worker import Worker
from knot_rag.tts.cache import wav_duration_ms
from knot_rag.tts.settings import TtsSettings

DUMMY_KEY = "dummy-test-key-not-real"
FIXTURES = Path(__file__).parents[1] / "ingest" / "fixtures"


def wav(ms, rate=24000):
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1), w.setsampwidth(2), w.setframerate(rate)
        w.writeframes(b"\x01\x00" * round(rate * ms / 1000))
    return buf.getvalue()


def approved(**kw):
    return LLMSettings(allow_external=True, budget_usd=1.0, **kw)


def vs(**kw):
    base = dict(provider="gemini", price_input_per_mtok=0.5, price_output_per_mtok=9.0)
    base.update(kw)
    return V.VoiceSettings(**base)


class FakeGoogle:
    """Mock of the interactions endpoint; records what it received."""

    def __init__(self, audio=None, status=200):
        self.requests, self.audio, self.status = [], audio, status

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        if self.status != 200:
            return httpx.Response(self.status, json={"error": {"message": "echo of the request text"}})
        data = base64.b64encode(self.audio if self.audio is not None else wav(1500)).decode()
        return httpx.Response(200, json={"steps": [{"type": "user_input"}, {"type": "model_output", "content": [{"type": "audio", "data": data}]}]})

    def client(self):
        return httpx.Client(transport=httpx.MockTransport(self))


@pytest.fixture(autouse=True)
def key(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", DUMMY_KEY)


def tts(tmp_path):
    return TtsSettings(cache_dir=tmp_path / "cache", key_secret="s" * 32)


# ---- spend policy ---------------------------------------------------------------------------------
@pytest.mark.parametrize("llm,voice,missing_key", [
    (LLMSettings(), vs(), False),                                        # nothing approved (default)
    (LLMSettings(allow_external=True), vs(), False),                      # no budget
    (approved(), vs(price_input_per_mtok=None), False),                   # no price
    (approved(), vs(), True),                                             # no key
])
def test_gemini_is_refused_unless_every_approval_is_present(monkeypatch, llm, voice, missing_key):
    if missing_key:
        monkeypatch.delenv("GEMINI_API_KEY")
    fake = FakeGoogle()
    with pytest.raises(ExternalCallsNotApproved):
        V.GeminiProvider(voice, llm, fake.client())
    assert fake.requests == []


def test_piper_default_needs_no_approval_and_status_reasons_name_the_gap(tmp_path, monkeypatch):
    assert V.VoiceSettings().provider == "piper" and V.external_blockers(V.VoiceSettings(), LLMSettings()) == []
    monkeypatch.delenv("GEMINI_API_KEY")
    reasons = unavailable_reasons(LessonVideoSettings(enabled=True, out_dir=tmp_path), tts(tmp_path), "tr", vs())
    assert "EXTERNAL_NOT_APPROVED" in reasons and "GEMINI_KEY_MISSING" in reasons


# ---- request, response, WAV, cache ------------------------------------------------------------------
def test_request_follows_the_documented_shape_and_key_stays_in_the_header():
    fake = FakeGoogle()
    p = V.GeminiProvider(vs(gemini_style="calm and clear"), approved(), fake.client())
    out = p.synthesize("Merhaba dünya.", "tr")
    req = fake.requests[0]
    body = json.loads(req.content)
    assert req.url == httpx.URL("https://generativelanguage.googleapis.com/v1beta/interactions")
    assert req.headers["x-goog-api-key"] == DUMMY_KEY and DUMMY_KEY not in req.content.decode() and DUMMY_KEY not in str(req.url)
    assert body["model"] == "gemini-3.8-flash-tts" and body["response_format"] == {"type": "audio"}
    assert body["generation_config"] == {"speech_config": [{"voice": "Kore"}]}
    part = body["input"][0]["content"][0]
    assert part["text"] == "Merhaba dünya." and part["annotations"] == [{"type": "speech_metadata", "style": "calm and clear"}]
    assert wav_duration_ms(out) == 1500


def test_raw_pcm_is_wrapped_into_a_wav_and_bad_audio_is_an_error():
    pcm = b"\x01\x00" * 24000
    fake = FakeGoogle(audio=pcm)
    out = V.GeminiProvider(vs(), approved(), fake.client()).synthesize("Merhaba.", "tr")
    assert out.startswith(b"RIFF") and wav_duration_ms(out) == 1000
    with pytest.raises(V.VoiceProviderError) as e:
        V.GeminiProvider(vs(), approved(), FakeGoogle(audio=b"").client()).synthesize("Merhaba.", "tr")
    assert e.value.code in ("BAD_AUDIO", "NO_AUDIO")


def test_same_sentence_leaves_the_machine_once_and_a_voice_change_is_a_new_clip(tmp_path):
    fake = FakeGoogle()
    n = V.CachedNarrator(V.GeminiProvider(vs(), approved(), fake.client()), tts(tmp_path))
    a = n.clip("Bu bir cümledir.", "tr")
    b = n.clip("Bu bir cümledir.", "tr")
    assert a == b and len(fake.requests) == 1
    other = V.CachedNarrator(V.GeminiProvider(vs(gemini_voice_tr="Puck"), approved(), fake.client()), tts(tmp_path))
    other.clip("Bu bir cümledir.", "tr")
    assert len(fake.requests) == 2
    assert n.identity("tr")["voice"].startswith("gemini:gemini-3.8-flash-tts:Kore")
    assert voice_identity(vs(), tts(tmp_path), "tr") != voice_identity(vs(provider="piper"), tts(tmp_path), "tr")


def test_budget_cap_stops_the_call_before_it_is_made():
    fake = FakeGoogle()
    p = V.GeminiProvider(vs(), LLMSettings(allow_external=True, budget_usd=0.000001), fake.client())
    with pytest.raises(V.VoiceProviderError) as e:
        p.synthesize("Uzun bir cümle " * 20, "tr")
    assert e.value.code == "BUDGET_EXCEEDED" and fake.requests == []


def test_spend_is_accounted_and_capped_over_several_clips():
    fake = FakeGoogle()
    p = V.GeminiProvider(vs(), LLMSettings(allow_external=True, budget_usd=0.004), fake.client())
    done = 0
    with pytest.raises(V.VoiceProviderError):
        for i in range(50):
            p.synthesize(f"Cümle numara {i}, kısa bir örnek.", "tr")
            done += 1
    assert 0 < done < 50 and p.spent_usd <= 0.004


def test_provider_error_carries_only_the_status_never_text_or_key():
    p = V.GeminiProvider(vs(), approved(), FakeGoogle(status=500).client())
    with pytest.raises(V.VoiceProviderError) as e:
        p.synthesize("Gizli ders cümlesi.", "tr")
    msg = str(e.value)
    assert e.value.code == "HTTP_500" and "Gizli" not in msg and DUMMY_KEY not in msg


# ---- worker: error or declared fallback, never silent ---------------------------------------------
class FailingNarrator:
    def clip(self, text, lang):
        raise V.VoiceProviderError("HTTP_503")


class OkNarrator:
    def clip(self, text, lang):
        return wav(1000, 22050)


def _run(tmp_path, fallback):
    settings = LessonVideoSettings(out_dir=tmp_path)
    if not (settings.ffmpeg and settings.pdftotext and settings.pdftoppm):
        pytest.skip("ffmpeg/Poppler not installed")
    from knot_rag.lesson_video.lines import extract_page_lines
    pdf = FIXTURES / "notes_tr.pdf"
    first = extract_page_lines(pdf, 1, settings.pdftotext).lines[0].text
    reply = {"beats": [{"line": 1, "say": first}], "closing": "Bitti."}

    def services(provider=None):
        return Services(complete=lambda r: json.dumps(reply), narrator=OkNarrator() if provider == "piper" else FailingNarrator(),
                        resolve_pdf=lambda ref: pdf, translate=None, to_source_language=None, model_name="fake")

    js = JobStore(settings)
    ref = {"material_id": "pdf_a", "version": "0" * 64, "storage_key": "documents/a/original.pdf", "page": 1, "label": "Notlar · s.1"}
    request = {"pages": [ref], "question": "", "lang": "tr", "answer_text": "", "course_id": "c1", "model": "fake"}
    job = js.create("u1", "c1", request, "a" * 64)
    Worker(settings, js, services, vs(fallback=fallback), tts(tmp_path)).run_one(job)
    return js, js.get(job["id"])


def test_voice_failure_without_fallback_is_a_clear_failed_job(tmp_path):
    js, done = _run(tmp_path, "none")
    assert done["status"] == "FAILED" and done["code"] == "TTS_PROVIDER_FAILED" and not js.artifact_ready("a" * 64)


def test_declared_fallback_redoes_the_video_with_piper_and_says_so(tmp_path):
    js, done = _run(tmp_path, "piper")
    assert done["status"] == "READY"
    assert done["result"]["voice_fallback"] == {"from": "gemini", "to": "piper", "reason": "HTTP_503"}
    assert done["key"] != "a" * 64 and js.artifact_ready(done["key"]) and not js.artifact_ready("a" * 64)
    assert json.loads((js.artifact_dir(done["key"]) / "meta.json").read_text(encoding="utf-8"))["voice_fallback"]["to"] == "piper"
