"""V1e: the caption is a WebVTT track the player switches on and off; it is never also drawn into the frame, so the
same sentence cannot appear twice at the bottom (once as text, once as the strip)."""

from __future__ import annotations

import io
import re
import wave

from PIL import Image, ImageChops

from knot_rag.lesson_video import captions, compose
from knot_rag.lesson_video.config import LessonVideoSettings
from knot_rag.lesson_video.render import CAPTION_H, H, Renderer, W
from knot_rag.lesson_video.store import PIPELINE_VERSION, cache_key

LONG = ("Taşıma katmanı uygulamalar arasında veri taşır, bağlantıyı yönetir ve kaybolan segmentleri yeniden gönderir. "
        "UDP ise bağlantısızdır ve hız için güvenilirlikten vazgeçer.")


class Narrator:
    def clip(self, text, lang):
        buf = io.BytesIO()
        with wave.open(buf, "wb") as w:
            w.setnchannels(1), w.setsampwidth(2), w.setframerate(22050)
            w.writeframes(b"\x01\x00" * (22050 // 2))
        return buf.getvalue()


class RecordingRenderer(Renderer):
    def __init__(self):
        super().__init__()
        self.texts = []

    def caption(self, img, text):
        self.texts.append(text)
        return super().caption(img, text)


def scenes():
    base = Image.new("RGB", (W, H), "white")
    return [compose.Scene("intro", base, None, silent_seconds=1.0),
            compose.Scene("page", base, LONG, "Doc · s.4", "pdf_a", 4, "Satır"),
            compose.Scene("closing", base, "Bitti.", "Doc · s.4")]


def test_no_caption_text_is_drawn_into_any_frame():
    r = RecordingRenderer()
    compose.build_timeline(scenes(), Narrator(), "tr", r, 1.0)
    assert r.texts and all(t is None for t in r.texts)


def test_the_caption_band_of_a_speaking_frame_is_empty():
    tl = compose.build_timeline(scenes(), Narrator(), "tr", Renderer(), 1.0)
    empty = Renderer().caption(Image.new("RGB", (W, H), "white"), None)
    band = (0, H - CAPTION_H, W, H)
    for still, _ in tl.stills:
        assert ImageChops.difference(still.crop(band), empty.crop(band)).getbbox() is None


def test_the_spoken_text_is_in_the_track_part_by_part_in_order():
    tl = compose.build_timeline(scenes(), Narrator(), "tr", Renderer(), 1.0)
    parts = captions.split_caption(LONG) + ["Bitti."]
    assert len(parts) > 2                                                    # the long sentence is split
    assert [text for _, _, text in tl.cues] == parts
    starts = [s for s, _, _ in tl.cues]
    assert starts == sorted(starts) and all(s < e for s, e, _ in tl.cues)
    assert tl.cues[0][0] >= 1000                                             # after the silent intro
    track = captions.vtt(tl.cues)
    assert track.startswith("WEBVTT\n")
    assert len(re.findall(r"^\d\d:\d\d:\d\d\.\d{3} --> \d\d:\d\d:\d\d\.\d{3}$", track, re.MULTILINE)) == len(parts)


def test_frames_of_one_scene_are_the_same_image_while_the_cues_change():
    tl = compose.build_timeline(scenes(), Narrator(), "tr", Renderer(), 1.0)
    speaking = tl.stills[1:-1]                                                # the long scene's parts
    assert len(speaking) == len(captions.split_caption(LONG))
    assert all(img is speaking[0][0] for img, _ in speaking)


def test_videos_made_with_drawn_captions_are_not_served_again(tmp_path, monkeypatch):
    from knot_rag.lesson_video import store

    s = LessonVideoSettings(out_dir=tmp_path)
    assert PIPELINE_VERSION == "lv12"
    page = {"material_id": "pdf_a", "version": "0" * 64, "storage_key": "documents/a/original.pdf", "page": 1,
            "label": "Notlar · s.1"}
    voice = {"provider": "piper", "voice": "v"}
    new = cache_key("c1", [page], "", "tr", "m", voice, s)
    monkeypatch.setattr(store, "PIPELINE_VERSION", "lv4")
    assert store.cache_key("c1", [page], "", "tr", "m", voice, s) != new
