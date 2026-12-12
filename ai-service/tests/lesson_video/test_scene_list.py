"""V1c: the scene list of a lesson video (title, source page, measured times).

The sample file is the contract with the interface (docs/arayuz/alan-sozlesmesi.md, "V1c") and is read by
the backend tests too. If its shape changes, all sides must change together."""

from __future__ import annotations

import io
import json
import re
import subprocess
import wave
from pathlib import Path

import pytest
from PIL import Image

from knot_rag.lesson_video import pipeline
from knot_rag.lesson_video.config import LessonVideoSettings
from knot_rag.lesson_video.lines import LinesError, PageLine, PageLines, extract_page_lines
from knot_rag.lesson_video.pipeline import Services, produce
from knot_rag.lesson_video.render import PageView
from knot_rag.lesson_video.store import JobStore

TESTS = Path(__file__).resolve().parents[1]
FIXTURE = json.loads((TESTS / "contract" / "lesson_video_chapters_response.json").read_text(encoding="utf-8"))
PAGES = FIXTURE["input"]["pages"]
KEY = "c" * 64
FIELDS = {"scene", "kind", "material_id", "page", "label", "start_ms", "end_ms", "line_text"}


class Narrator:
    """Silence whose length follows the text, so scenes differ in length."""

    def __init__(self):
        self.spoken: list[str] = []

    def clip(self, text, lang):
        self.spoken.append(text)
        buf = io.BytesIO()
        with wave.open(buf, "wb") as w:
            w.setnchannels(1), w.setsampwidth(2), w.setframerate(22050)
            w.writeframes(b"\x00\x00" * round(22050 * FIXTURE["input"]["clip_ms_per_character"] * len(text) / 1000))
        return buf.getvalue()


def make_video(tmp_path, settings, refs, reply, pdf=Path("unused.pdf")):
    """(chapters as served, meta, narrator, artifact folder) of one produced video."""
    store, narrator = JobStore(settings), Narrator()
    pages = [{"material_id": r["material_id"], "version": "0" * 64, "storage_key": "documents/a/original.pdf",
              "page": r["page"], "label": r["label"]} for r in refs]
    job = store.create("u1", "c1", {"pages": pages, "question": "", "lang": "tr", "answer_text": "", "course_id": "c1"}, KEY)
    services = Services(complete=lambda request: json.dumps(reply), narrator=narrator, resolve_pdf=lambda ref: pdf, model_name="fake")
    meta = produce(job, settings, services, store, lambda stage, step: None)
    folder = store.artifact_dir(KEY)
    return json.loads((folder / "chapters.json").read_text(encoding="utf-8")), meta, narrator, folder


@pytest.fixture
def sample(tmp_path, monkeypatch):
    """The whole chain without ffmpeg and Poppler: only page reading, page images and encoding are replaced."""
    lines = {p["page"]: PageLines(600, 800, tuple(PageLine(t, 50, 50 + 20 * i, 500, 66 + 20 * i) for i, t in enumerate(p["lines"])))
             for p in PAGES}

    def image(pdf, page, page_lines, out, tool):
        Image.new("RGB", (600, 800), "white").save(out)
        return out, PageView(0.0, 0.0, 1.0)

    monkeypatch.setattr(pipeline, "extract_page_lines", lambda pdf, page, tool: lines[page])
    monkeypatch.setattr(pipeline, "render_page_png", image)
    monkeypatch.setattr(pipeline, "encode", lambda timeline, workdir, out, settings: out.write_bytes(b"video"))
    settings = LessonVideoSettings(out_dir=tmp_path, intro_seconds=FIXTURE["input"]["intro_seconds"])
    return lambda reply=FIXTURE["input"]["model_output"]: make_video(tmp_path, settings, PAGES, reply)


def page_scenes(chapters):
    return [c for c in chapters if c["kind"] == "page"]


def assert_times_are_in_order(chapters, duration_ms):
    assert chapters[0]["start_ms"] == 0 and chapters[-1]["end_ms"] == duration_ms
    assert all(c["start_ms"] < c["end_ms"] for c in chapters)
    assert all(a["end_ms"] <= b["start_ms"] for a, b in zip(chapters, chapters[1:]))


def test_the_service_writes_exactly_the_documented_scenes(sample):
    chapters, meta, _, _ = sample()
    assert chapters == FIXTURE["ai_service_chapters"]
    assert meta["duration_ms"] == FIXTURE["duration_ms"]


def test_title_is_the_only_new_field_and_the_old_ones_are_unchanged(sample):
    chapters, _, _, folder = sample()
    assert [{k: v for k, v in c.items() if k != "title"} for c in chapters] == FIXTURE["old_video"]["ai_service_chapters"]
    for c in chapters:
        assert set(c) == FIELDS | ({"title"} if c["kind"] == "page" else set())
    track = (folder / "chapters.vtt").read_text(encoding="utf-8")   # still names the source, not the sentence
    assert all(p["label"] in track for p in PAGES) and chapters[1]["title"] not in track


def test_scene_times_are_in_order_without_overlap_and_inside_the_video(sample):
    chapters, meta, _, _ = sample()
    assert_times_are_in_order(chapters, meta["duration_ms"])


def test_every_scene_names_a_requested_material_and_page(sample):
    chapters, _, _, _ = sample()
    lines = {(p["material_id"], p["page"]): p["lines"] for p in PAGES}
    assert len(page_scenes(chapters)) == 3
    for c in page_scenes(chapters):
        assert c["line_text"] in lines[(c["material_id"], c["page"])]


def test_title_is_the_sentence_that_is_read_aloud_uncut(sample):
    chapters, _, narrator, _ = sample()
    titles = [c["title"] for c in page_scenes(chapters)]
    assert titles == [b["say"] for b in FIXTURE["input"]["model_output"]["beats"]]
    assert " ".join(narrator.spoken).startswith(" ".join(titles))


def test_a_sentence_left_out_of_the_video_does_not_shift_the_titles(sample):
    reply = FIXTURE["input"]["model_output"]
    invented = {"line": 2, "say": "Kuantum uyduları bütün paketleri kendiliğinden şifreler."}
    chapters, meta, _, _ = sample({**reply, "beats": [reply["beats"][0], invented, *reply["beats"][1:]]})
    assert meta["dropped"] == 1
    assert chapters == FIXTURE["ai_service_chapters"]
    assert invented["say"] not in json.dumps(chapters, ensure_ascii=False)


def test_no_percentage_in_the_output(sample):
    chapters, _, _, _ = sample()
    assert "%" not in json.dumps(chapters, ensure_ascii=False)
    assert "%" not in json.dumps(FIXTURE, ensure_ascii=False)


def test_times_fit_the_real_video_file(tmp_path):
    settings = LessonVideoSettings(out_dir=tmp_path)
    if not (settings.ffmpeg and settings.pdftotext and settings.pdftoppm):
        pytest.skip("ffmpeg/Poppler not installed")
    pdf = TESTS / "ingest" / "fixtures" / "slides_tr.pdf"
    try:
        read = [extract_page_lines(pdf, n, settings.pdftotext) for n in (1, 2)]
    except LinesError:
        pytest.skip("Poppler too old to read the fixture")
    beats, offset = [], 0
    for page in read:
        n, line = max(enumerate(page.lines, 1), key=lambda item: len(item[1].text))
        beats.append({"line": offset + n, "say": line.text})
        offset += len(page.lines)
    refs = [{"material_id": "pdf_slides", "page": n, "label": f"Slaytlar · s.{n}"} for n in (1, 2)]
    chapters, meta, _, folder = make_video(tmp_path, settings, refs, {"beats": beats, "closing": ""}, pdf)
    assert [(c["page"], c["title"]) for c in page_scenes(chapters)] == [(i, b["say"]) for i, b in enumerate(beats, 1)]
    assert_times_are_in_order(chapters, meta["duration_ms"])
    probe = subprocess.run([settings.ffmpeg, "-hide_banner", "-i", str(folder / "video.mp4")], capture_output=True, text=True)
    h, m, s = re.search(r"Duration: (\d+):(\d+):([\d.]+)", probe.stderr).groups()
    video_ms = (int(h) * 3600 + int(m) * 60 + float(s)) * 1000
    assert abs(video_ms - chapters[-1]["end_ms"]) <= 100   # one frame at 12 fps is 83 ms
