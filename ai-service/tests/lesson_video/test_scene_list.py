"""V1b/V1c: the scene list of a lesson video (title, source page, check result, measured times).

The sample file is the contract with the interface (docs/arayuz/alan-sozlesmesi.md, "V1b/V1c") and is read by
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

from knot_rag.lesson_video import pipeline, script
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
NEW_FIELDS = {"title", "support_label", "support_reason", "region"}   # page scenes only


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

    def reread(pdf, page, boxes):   # what Poppler would read inside the rectangles
        return " ".join(l.text for x0, y0, x1, y1 in boxes for l in lines[page].lines if x0 <= l.x0 and y0 <= l.y0 and l.y1 <= y1)

    monkeypatch.setattr(pipeline.region, "poppler_reread", lambda tool: reread)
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


def test_title_and_check_result_are_the_only_new_fields_and_the_old_ones_are_unchanged(sample):
    chapters, _, _, folder = sample()
    assert [{k: v for k, v in c.items() if k not in NEW_FIELDS} for c in chapters] == FIXTURE["old_video"]["ai_service_chapters"]
    for c in chapters:
        assert set(c) == FIELDS | (NEW_FIELDS if c["kind"] == "page" else set())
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


def test_a_closing_that_one_source_sentence_carries_is_read_aloud(sample):
    _, meta, narrator, _ = sample()
    assert meta["closing_checked"] and narrator.spoken[-1] == FIXTURE["input"]["model_output"]["closing"]


def test_a_closing_that_mixes_two_pages_in_one_sentence_gives_way_to_the_fixed_text(sample):
    reply = FIXTURE["input"]["model_output"]
    mixed = "Taşıma katmanı ile yönlendirme anlatıldı."
    chapters, meta, narrator, _ = sample({**reply, "closing": mixed})
    assert not meta["closing_checked"]
    assert mixed not in narrator.spoken and " ".join(narrator.spoken).endswith(script.FALLBACK_CLOSING["tr"])
    assert chapters[:-1] == FIXTURE["ai_service_chapters"][:-1] and chapters[-1]["end_ms"] == meta["duration_ms"] == 21680


# ---- V1b: every scene stands on one page, what was left out is counted --------------------------
ONLY_PAGE_7 = "Yönlendirici paketi hedef adrese göre bir sonraki düğüme iletir."


def test_a_sentence_about_no_line_is_tied_to_the_page_that_carries_it(sample):
    chapters, meta, _, _ = sample({"beats": [{"line": 0, "say": ONLY_PAGE_7}], "closing": ""})
    (scene,) = page_scenes(chapters)
    assert (scene["material_id"], scene["page"], scene["label"]) == ("file_ornek-slayt", 7, "Örnek slayt · s.7")
    assert (scene["support_label"], scene["support_reason"], scene["line_text"]) == ("SUPPORTED", "WORDS_FOUND_IN_SOURCE", None)
    assert meta["marks"][0]["page"] == 7 and meta["dropped"] == 0 and meta["dropped_reasons"] == {}


def test_a_line_on_the_wrong_page_is_followed_to_the_right_one_and_labelled_by_it(sample):
    chapters, _, _, _ = sample({"beats": [{"line": 2, "say": ONLY_PAGE_7}], "closing": ""})
    (scene,) = page_scenes(chapters)
    assert (scene["page"], scene["support_label"], scene["line_text"]) == (7, "SUPPORTED", None)


@pytest.mark.parametrize("spread", [
    "Taşıma katmanı ile yönlendirme anlatıldı.",
    "TCP kaybolan segmentleri yeniden gönderir. Yönlendirici paketi hedef adrese göre iletir.",
])
@pytest.mark.parametrize("line, reason", [
    (0, "WORDS_IN_SEPARATE_SENTENCES"),   # about no line: compared with all pages
    (2, "TERMS_NOT_IN_SOURCE"),           # points at page 4: what that page lacks
])
def test_a_sentence_spread_over_two_pages_is_left_out_and_its_reason_counted(sample, spread, line, reason):
    reply = FIXTURE["input"]["model_output"]
    chapters, meta, narrator, _ = sample({**reply, "beats": [*reply["beats"], {"line": line, "say": spread}]})
    assert chapters == FIXTURE["ai_service_chapters"] and spread not in " ".join(narrator.spoken)
    assert meta["dropped"] == 1 and meta["dropped_reasons"] == {reason: 1}


def test_a_sentence_too_short_to_check_is_left_out_even_on_a_real_line(sample):
    reply = FIXTURE["input"]["model_output"]
    chapters, meta, _, _ = sample({**reply, "beats": [*reply["beats"], {"line": 4, "say": "UDP güvenlidir."}]})
    assert chapters == FIXTURE["ai_service_chapters"]
    assert meta["dropped"] == 1 and meta["dropped_reasons"] == {"TOO_SHORT_TO_CHECK": 1}


def test_dropped_does_not_count_sentences_left_out_by_length(sample):
    reply = FIXTURE["input"]["model_output"]
    by_length = [{"line": 1, "say": "Özet."}, {"line": 2, "say": "Taşıma katmanı " * 40}, {"line": 2, "say": " "}]
    chapters, meta, _, _ = sample({**reply, "beats": [*by_length, *reply["beats"]]})
    assert chapters == FIXTURE["ai_service_chapters"]
    assert meta["dropped"] == 0
    assert meta["dropped_reasons"] == {"SENTENCE_TOO_SHORT": 1, "SENTENCE_TOO_LONG": 1}   # an empty string is no sentence


def test_counts_match_the_documented_job_result_and_left_out_text_stays_out_of_the_scenes(sample):
    reply, job = FIXTURE["input"]["model_output"], FIXTURE["job_result"]
    chapters, meta, _, folder = sample({**reply, "beats": [*reply["beats"], *job["extra_beats"]]})
    assert {k: meta[k] for k in job["ai_service"]} == job["ai_service"]
    assert chapters == FIXTURE["ai_service_chapters"]
    served = "".join((folder / name).read_text(encoding="utf-8") for name in ("chapters.json", "captions.vtt", "chapters.vtt"))
    assert not any(b["say"] in served for b in job["extra_beats"])


def lines_of(*texts):
    return PageLines(600, 800, tuple(PageLine(t, 50, 50 + 20 * i, 500, 66 + 20 * i) for i, t in enumerate(texts)))


EN_PAGES = [lines_of("TCP is connection-oriented and provides reliable data transfer."),
            lines_of("Routing", "A router forwards the packet to the next hop by destination address.")]


def test_only_a_term_matched_is_labelled_anchored_on_the_page_that_has_the_term():
    kept, _ = script.verify([script.Beat("Yönlendirici (router) paketleri iletmekle görevlidir.", 0, None)], EN_PAGES)
    assert [(b.page_index, b.support_label, b.support_reason) for b in kept] == [(1, "ANCHORED", "TERMS_FOUND_TRANSLATED")]


def test_a_translated_sentence_is_tied_to_its_page_and_keeps_a_plain_label():
    english = EN_PAGES[1].lines[1].text
    kept, _ = script.verify([script.Beat(ONLY_PAGE_7, 0, None)], EN_PAGES, lambda texts, lang: [english] * len(texts))
    assert [(b.page_index, b.support, b.support_label) for b in kept] == [(1, "SUPPORTED+translation", "SUPPORTED")]


def test_a_page_in_another_language_than_the_first_is_checked_by_translation_too():
    pages = [lines_of(*PAGES[0]["lines"]), EN_PAGES[1]]
    kept, _ = script.verify([script.Beat(ONLY_PAGE_7, 0, None)], pages, lambda texts, lang: [EN_PAGES[1].lines[1].text] * len(texts))
    assert [(b.page_index, b.support_label) for b in kept] == [(1, "SUPPORTED")]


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
