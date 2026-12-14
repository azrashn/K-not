"""Beni kontrol et, uçtan uca (gerçek slayt metni, İngilizce materyal): zıt kutuplu kelime ÇELİŞİR, ana kavramı
kaynakta olmayan Türkçe iddia model çevirisiyle karşılaştırılınca KAYNAKTA YOK."""

import hashlib

import chromadb
import pytest

from knot_rag.bootstrap import build_components
from knot_rag.config import Settings
from knot_rag.self_check import SelfCheck, self_check
from knot_rag.unified import Material, Projection, Segment, UnifiedIndex
from tests.unit.test_self_check_polar_subject import QUIC_HANDSHAKE, QUIC_INTRO, SECURING_TCP, SERVICES

COURSE = "course-net-polar"
CLAIM_TR = "Kuantum şifreleme TCP bağlantılarını tamamen güvenli hale getirir."
MODEL = {CLAIM_TR.rstrip("."): "Quantum cryptography makes TCP connections completely secure"}


@pytest.fixture(scope="module")
def env():
    index = UnifiedIndex(build_components(Settings(embedding_backend="hashing")), chromadb.EphemeralClient())
    m = Material(id="pdf_net", kind="PDF", title="Chapter_2", version="b" * 64)
    pages = [(SERVICES, 14), (SECURING_TCP, 16), (QUIC_INTRO, 143), (QUIC_HANDSHAKE, 144)]
    segs = [Segment(id=hashlib.sha256(f"net{p}".encode()).hexdigest(), text=t, location={"kind": "page", "page": p})
            for t, p in pages]
    index.upsert(Projection(course_id=COURSE, material=m, segments=segs))
    return index, [m]


def run(env, text, translate):
    index, materials = env
    return self_check(index, SelfCheck(course_id=COURSE, materials=materials, text=text), translate=translate)["claims"][0]


def test_tcp_connectionless_conflicts(env):
    c = run(env, "TCP is a connectionless protocol.", lambda texts, target: [None] * len(texts))
    assert c["label"] == "CONFLICTS", c
    assert c["conflict"]["kind"] == "ANTONYM"


def test_turkish_claim_about_a_subject_in_no_source_is_not_in_source(env):
    c = run(env, CLAIM_TR, lambda texts, target: [MODEL.get(t) for t in texts])
    assert c["label"] == "NOT_IN_SOURCE", c
    # a passage may be shown as the closest one, never as support
    assert c["missing_terms"] == [] and (not c["sources"] or c.get("related_only") is True)
    assert "subject_missing" not in c
