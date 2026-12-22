"""The slide region in the video chain: what is left out on a page with a table, and what each scene records.
Page reading, page images, reading a rectangle again and encoding are replaced; no PDF, Poppler or ffmpeg."""

from __future__ import annotations

import io
import json
import wave
from pathlib import Path

import pytest
from PIL import Image

from knot_rag.lesson_video import pipeline
from knot_rag.lesson_video.config import LessonVideoSettings
from knot_rag.lesson_video.lines import PageLine, PageLines
from knot_rag.lesson_video.pipeline import Services, produce
from knot_rag.lesson_video.render import PageView
from knot_rag.lesson_video.script import ScriptError
from knot_rag.lesson_video.store import PIPELINE_VERSION, JobStore

KEY = "d" * 64
UDP = "UDP bağlantı kurmaz ve teslimi garanti etmez."
TCP = "TCP kaybolan segmentleri yeniden gönderir."
CELLS = [("Protokol", "Taşıma", "Port"), ("HTTP", "TCP", "80"), ("DNS", "UDP", "53")]


def table_page() -> PageLines:
    cells = [PageLine(t, 50 + 200 * c, 50 + 40 * r, 150 + 200 * c, 70 + 40 * r, c + 1)
             for c in range(3) for r, t in ((r, row[c]) for r, row in enumerate(CELLS))]
    notes = [PageLine(UDP, 50, 300, 600, 320, 4), PageLine(TCP, 50, 360, 600, 380, 5)]
    usable = tuple(l for l in cells + notes if len(l.text) >= 3)
    return PageLines(960, 540, usable, tuple(cells + notes))


class Narrator:
    def clip(self, text, lang):
        buf = io.BytesIO()
        with wave.open(buf, "wb") as w:
            w.setnchannels(1), w.setsampwidth(2), w.setframerate(22050)
            w.writeframes(b"\x00\x00" * 2205)
        return buf.getvalue()


@pytest.fixture
def video(tmp_path, monkeypatch):
    """(says, unreadable=texts whose rectangle reads as something else) → (chapters, meta)."""
    default_page = table_page()
    view = {"aligned": True}

    def image(pdf, number, lines, out, tool):
        Image.new("RGB", (960, 540), "white").save(out)
        return out, PageView(0.0, 0.0, 1.0, aligned=view["aligned"])

    current = {"page": default_page}
    monkeypatch.setattr(pipeline, "extract_page_lines", lambda pdf, number, tool: current["page"])
    monkeypatch.setattr(pipeline, "render_page_png", image)
    monkeypatch.setattr(pipeline, "encode", lambda timeline, workdir, out, settings: out.write_bytes(b"video"))
    settings = LessonVideoSettings(out_dir=tmp_path)

    def run(says, unreadable=(), aligned=True, page=None):
        view["aligned"] = aligned
        current["page"] = page or default_page
        page_ = current["page"]

        def reread(pdf, number, boxes):
            text = " ".join(l.text for x0, y0, x1, y1 in boxes for l in page_.all_lines
                            if x0 <= (l.x0 + l.x1) / 2 <= x1 and y0 <= (l.y0 + l.y1) / 2 <= y1)
            return "başka bir metin" if any(u in text for u in unreadable) else text

        store = JobStore(settings)
        ref = {"material_id": "pdf_a", "version": "0" * 64, "storage_key": "documents/a/original.pdf", "page": 3, "label": "Not · s.3"}
        job = store.create("u1", "c1", {"pages": [ref], "question": "", "lang": "tr", "answer_text": "", "course_id": "c1"}, KEY)
        reply = {"beats": [{"line": 0, "say": s} for s in says], "closing": ""}
        services = Services(complete=lambda request: json.dumps(reply), narrator=Narrator(),
                            resolve_pdf=lambda ref: Path("unused.pdf"), reread=reread)
        meta = produce(job, settings, services, store, lambda stage, step: None)
        return json.loads((store.artifact_dir(KEY) / "chapters.json").read_text(encoding="utf-8")), meta

    return run


def page_scenes(chapters):
    return [c for c in chapters if c["kind"] == "page"]


def test_every_page_scene_records_its_region(video):
    chapters, meta = video([UDP, TCP])
    records = [c["region"] for c in page_scenes(chapters)]
    assert records == [{"kind": "REGION", "boxes": [[47.0, 297.0, 603.0, 323.0]], "reason": None},
                       {"kind": "REGION", "boxes": [[47.0, 357.0, 603.0, 383.0]], "reason": None}]
    assert [b["region"] for b in meta["beat_detail"]] == records
    assert all("region" not in c for c in chapters if c["kind"] != "page")
    assert meta["dropped"] == 0 and meta["dropped_reasons"] == {}


def test_a_sentence_without_a_checked_region_on_a_table_page_is_left_out_and_counted(video):
    chapters, meta = video([UDP, TCP], unreadable=[UDP])
    assert [c["title"] for c in page_scenes(chapters)] == [TCP]
    assert page_scenes(chapters)[0]["region"]["kind"] == "REGION"
    assert meta["beats"] == 1 and meta["dropped"] == 1
    assert meta["dropped_reasons"] == {"TABLE_REGION_NOT_FOUND": 1}
    assert meta["dropped_detail"][0]["say"] == UDP and UDP not in json.dumps(chapters, ensure_ascii=False)


def test_no_sentence_left_is_no_grounded_narration(video):
    with pytest.raises(ScriptError) as e:
        video([UDP, TCP], unreadable=[UDP, TCP])
    assert e.value.code == "NO_GROUNDED_NARRATION"


def test_a_picture_that_does_not_match_the_page_is_not_marked(video):
    chapters, _ = video([UDP], aligned=False)
    assert page_scenes(chapters)[0]["region"] == {"kind": "FULL_PAGE", "boxes": [], "reason": "SCALE_MISMATCH"}


def test_videos_of_the_old_pipeline_are_not_served_from_the_cache():
    assert PIPELINE_VERSION == "lv11"


KEYS = [("Kaçış dizisi", "Açıklama"), ("\\n", "Yeni satır: imleci sonraki satırın başına taşır"),
        ("\\t", "Yatay sekme: imleci sonraki sekme durağına taşır"), ("\\a", "Uyarı: sistem zilini çaldırır")]


def two_column_page() -> PageLines:
    cells = [PageLine(t, 50 + 200 * c, 50 + 40 * r, 150 + 200 * c, 70 + 40 * r, c + 1)
             for r, row in enumerate(KEYS) for c, t in enumerate(row)]
    return PageLines(960, 540, tuple(cells), tuple(cells))


def test_an_unchecked_sentence_on_a_two_column_table_page_is_left_out_and_counted(video):
    # A sentence mixing two rows is already dropped by the product check (LOW_COVERAGE /
    # WORDS_IN_SEPARATE_SENTENCES) before the region search, so that case is covered in
    # tests/unit/test_region.py. Here a sentence that passes the check but whose rectangle reads differently
    # must be left out (not shown with the whole page) because the two-column page is a table.
    good = "Yatay sekme imleci sonraki sekme durağına taşır."
    other = "Uyarı zilini çaldırır."
    chapters, meta = video([good, other], unreadable=["Yatay sekme"], page=two_column_page())
    assert meta["dropped_reasons"] == {"TABLE_REGION_NOT_FOUND": 1}
    assert good not in json.dumps(chapters, ensure_ascii=False)
