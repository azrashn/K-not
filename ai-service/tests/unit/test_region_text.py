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
