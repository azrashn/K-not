"""'Ekrandan seçip sor': the endpoint hands the OCR reader image bytes, not the data URL."""

import base64
import io

from fastapi import FastAPI
from fastapi.testclient import TestClient
from PIL import Image

from knot_rag import frame_text, unified


def test_region_text_passes_png_bytes_to_the_reader(monkeypatch):
    seen = []
    monkeypatch.setattr(frame_text, "read_text", lambda data, engine=None: seen.append(data) or "Tangent Lines")
    app = FastAPI()
    unified.install(app, None, lambda: None)
    picture = io.BytesIO()
    Image.new("RGB", (40, 20), "white").save(picture, "JPEG")
    reply = TestClient(app).post(
        "/api/v1/knowledge/region-text", json={"image_base64": base64.b64encode(picture.getvalue()).decode()}
    )
    assert reply.json() == {"text": "Tangent Lines"}
    assert seen[0].startswith(b"\x89PNG")


def test_region_describe_is_empty_without_a_local_vision_model(monkeypatch):
    monkeypatch.delenv("VISION_LLM_MODEL", raising=False)
    app = FastAPI()
    unified.install(app, None, lambda: None)
    picture = io.BytesIO()
    Image.new("RGB", (40, 20), "white").save(picture, "PNG")
    reply = TestClient(app).post(
        "/api/v1/knowledge/region-describe", json={"image_base64": base64.b64encode(picture.getvalue()).decode()}
    )
    assert reply.json() == {"description": ""}


def test_attached_screen_text_does_not_change_the_answer_language():
    from knot_rag.explanations import question_language
    from knot_rag.steps import build_request

    attached = "\n\nSeçtiğim alandaki yazı: “let P be a point on the curve C”"
    assert question_language("bu kismi aciklar misin" + attached) == "tr"
    assert question_language("what does this part explain" + attached) == "en"
    assert "in Turkish" in build_request("bu kısmı açıklar mısın" + attached, [{"text": "x"}]).system


def test_scrap_frames_are_widened_to_a_readable_part_of_the_row():
    from knot_rag.lesson_video.render import widened

    assert widened((500, 40, 520, 60), 1000) == (285, 40, 735, 60)
    assert widened((0, 40, 20, 60), 1000) == (0, 40, 450, 60)
    assert widened((100, 40, 800, 60), 1000) == (100, 40, 800, 60)
