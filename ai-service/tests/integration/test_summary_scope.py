"""Ö3 "summary only" on the real search (real Chroma + deterministic hashing embedder): a material read through its
summary gives only the chunks its summary quotes; other materials are read in full, as before."""

import hashlib
import json
from pathlib import Path

import chromadb
import pytest
from pydantic import ValidationError

from knot_rag.bootstrap import build_components
from knot_rag.config import Settings
from knot_rag.unified import Material, Projection, Search, Segment, UnifiedIndex

QUESTION = "What is evaporation of water?"


@pytest.fixture
def index():
    return UnifiedIndex(build_components(Settings(embedding_backend="hashing")), chromadb.EphemeralClient())


def sid(mid: str, n: int) -> str:
    return hashlib.sha256(f"course-a{mid}{n}".encode()).hexdigest()


def put(index, mid, texts, kind="PDF"):
    m = Material(id=mid, kind=kind, title=mid, version="a" * 64)
    segments = [Segment(id=sid(mid, i), text=t, location={"kind": "page", "page": i + 1}) for i, t in enumerate(texts)]
    index.upsert(Projection(course_id="course-a", material=m, segments=segments))
    return m


NOTES = [
    "Evaporation converts liquid water into vapour at the surface.",
    "Evaporation of water speeds up when the water is heated.",
    "Evaporation of sea water leaves the salt behind.",
]


def test_summary_only_material_gives_only_the_quoted_chunks(index):
    notes = put(index, "pdf_notes", NOTES)
    slides = put(index, "file_slides", ["Evaporation example: water changes to vapour when heated."], kind="PPTX")
    quoted = sid("pdf_notes", 2)
    r = index.search(Search(course_id="course-a", materials=[notes, slides], question=QUESTION,
                            summary_source_ids={notes.id: [quoted]}))
    from_notes = [e["id"] for e in r["evidence"] if e["material_id"] == notes.id]
    assert from_notes == [quoted]
    assert any(e["material_id"] == slides.id for e in r["evidence"])                # read in full, as before
    skipped = {x["id"] for x in r["debug"]["excluded"] if x["reason"] == "SUMMARY_ONLY"}
    assert sid("pdf_notes", 0) in skipped and sid("pdf_notes", 1) in skipped and quoted not in skipped


def test_without_summary_ids_the_search_is_unchanged(index):
    notes = put(index, "pdf_notes", NOTES)
    full = index.search(Search(course_id="course-a", materials=[notes], question=QUESTION))
    again = index.search(Search(course_id="course-a", materials=[notes], question=QUESTION, summary_source_ids=None))
    assert [e["id"] for e in full["evidence"]] == [e["id"] for e in again["evidence"]]
    assert len([e for e in full["evidence"] if e["material_id"] == notes.id]) > 1


def test_a_summary_quote_unrelated_to_the_question_is_not_forced_in(index):
    notes = put(index, "pdf_notes", [*NOTES, "Pressure grows with depth."])
    r = index.search(Search(course_id="course-a", materials=[notes], question=QUESTION,
                            summary_source_ids={notes.id: [sid("pdf_notes", 3)]}))
    assert r["evidence"] == []                                                       # no topic anchor: abstain


def test_summary_ids_of_a_material_outside_the_scope_change_nothing(index):
    notes = put(index, "pdf_notes", NOTES)
    r = index.search(Search(course_id="course-a", materials=[notes], question=QUESTION,
                            summary_source_ids={"pdf_other": [sid("pdf_notes", 0)]}))
    assert len([e for e in r["evidence"] if e["material_id"] == notes.id]) > 1


def test_summary_ids_must_be_source_ids():
    base = {"course_id": "course-a", "materials": [], "question": QUESTION}
    with pytest.raises(ValidationError):
        Search(**base, summary_source_ids={"pdf_a": ["../x"]})
    with pytest.raises(ValidationError):
        Search(**base, summary_source_ids={"pdf_a": ["a" * 64] * 201})


def test_contract_example_search_body_is_accepted():
    example = json.loads((Path(__file__).parents[1] / "contract" / "summary_scope_example.json").read_text(encoding="utf-8"))
    s = Search(course_id="course-a", materials=[], question=QUESTION, **example["search_body"])
    assert s.summary_source_ids == example["search_body"]["summary_source_ids"]
