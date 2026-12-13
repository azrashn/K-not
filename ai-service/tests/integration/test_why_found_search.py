"""Ö2 on the real search (real Chroma + deterministic hashing embedder): every source the search found says
its place in the keyword and semantic channels; a source the student chose that the search did not find says null."""

import hashlib

import chromadb
import pytest

from knot_rag.bootstrap import build_components
from knot_rag.config import Settings
from knot_rag.unified import Material, Projection, Search, Segment, UnifiedIndex

KEYS = {"keyword_rank", "semantic_rank", "candidates", "shared_terms"}
QUESTION = "What is evaporation of water?"


@pytest.fixture
def index():
    return UnifiedIndex(build_components(Settings(embedding_backend="hashing")), chromadb.EphemeralClient())


def put(index, mid, text, *, kind="PDF", loc=None):
    m = Material(id=mid, kind=kind, title=mid, version="a" * 64)
    sid = hashlib.sha256(("course-a" + mid + "a").encode()).hexdigest()
    index.upsert(Projection(course_id="course-a", material=m, segments=[
        Segment(id=sid, text=text, location=loc or {"kind": "page", "page": 2})]))
    return m, sid


def three(index):
    a, _ = put(index, "pdf_notes", "Evaporation converts liquid water into vapour.")
    b, _ = put(index, "file_slides", "Evaporation example: water changes to vapour when heated.", kind="PPTX",
               loc={"kind": "slide", "slide": 3})
    c, _ = put(index, "video_lesson", "Evaporation is the change from liquid water to vapour.", kind="VIDEO",
               loc={"kind": "video", "start_ms": 30000, "end_ms": 40000})
    return [a, b, c]


def test_every_found_source_says_its_places_and_the_question_words_it_contains(index):
    result = index.search(Search(course_id="course-a", materials=three(index), question=QUESTION))
    assert result["evidence"]
    for e in result["evidence"]:
        why = e["why_found"]
        assert set(why) == KEYS
        assert isinstance(why["keyword_rank"], int) and 1 <= why["keyword_rank"] <= why["candidates"]
        assert why["semantic_rank"] is None or 1 <= why["semantic_rank"] <= why["candidates"]
        assert why["candidates"] >= len(result["evidence"])
        assert why["shared_terms"] and all(w in QUESTION for w in why["shared_terms"])
        assert {w.lower() for w in why["shared_terms"]} <= {"evaporation", "water"}


def test_dense_hits_have_a_semantic_place(index):
    result = index.search(Search(course_id="course-a", materials=three(index), question=QUESTION))
    assert any(e["why_found"]["semantic_rank"] == 1 for e in result["evidence"])


def test_a_chosen_source_the_search_did_not_find_says_null(index):
    mats = three(index)
    other, sid = put(index, "pdf_pressure", "Pressure grows with depth.")
    chosen = {"id": sid, "material_id": other.id, "kind": other.kind, "version": other.version, "title": other.title,
              "text": "Pressure grows with depth.", "location": {"kind": "page", "page": 2},
              "why_found": {"keyword_rank": 1, "semantic_rank": 1, "candidates": 1, "shared_terms": ["stale"]}}
    result = index.search(Search(course_id="course-a", materials=[*mats, other], question=QUESTION,
                                 explicit_evidence=[chosen]))
    first = result["evidence"][0]
    assert first["id"] == sid and first["why_found"] is None             # stale value from the request is replaced
    assert all(e["why_found"] is not None for e in result["evidence"][1:])


def test_no_new_score_field_in_why_found(index):
    result = index.search(Search(course_id="course-a", materials=three(index), question=QUESTION))
    text = repr([e["why_found"] for e in result["evidence"]])
    for word in ("score", "similarity", "rerank", "fused", "%"):
        assert word not in text
