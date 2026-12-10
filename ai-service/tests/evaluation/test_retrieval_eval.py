"""Helpers of evaluation/retrieval_eval.py that need no model or index: location → item, course resolution,
flag collection and the report comparison."""

import importlib.util
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2] / "evaluation"
SPEC = importlib.util.spec_from_file_location("retrieval_eval", ROOT / "retrieval_eval.py")
ev = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(ev)


def test_locations_become_page_or_time_items():
    assert ev.item_from_location("a", {"kind": "page", "page": 4}) == {"material": "a", "page_start": 4, "page_end": 4}
    assert ev.item_from_location("a", {"kind": "slide", "slide": 2})["page_start"] == 2
    assert ev.item_from_location("a", {"kind": "text", "section": 1})["page_start"] == 1
    video = ev.item_from_location("v", {"kind": "video", "start_ms": 10, "end_ms": 20}, score=0.5)
    assert video == {"material": "v", "start_ms": 10, "end_ms": 20, "score": 0.5}


def test_course_resolution_needs_every_alias_exactly_once():
    courses = {
        "c2": {"m1": {"title": "Chapter_3 (1)"}, "m2": {"title": "Chapter_4"}},
        "c1": {"m3": {"title": "Chapter_3 (1)"}},
    }
    spec = {"materials": {"ch3": "Chapter_3", "ch4": "Chapter_4"}}
    assert ev.resolve_course(spec, courses) == ("c2", {"m1": "ch3", "m2": "ch4"})
    assert ev.resolve_course({"materials": {"x": "Missing"}}, courses) is None
    ambiguous = {"c": {"a": {"title": "Graphs Part-1"}, "b": {"title": "Graphs Part-1 (copy)"}}}
    assert ev.resolve_course({"materials": {"g": "Graphs Part-1"}}, ambiguous) is None  # two matches: refuse to guess
    # With two matching courses the smaller id wins, so repeated runs agree.
    both = {"b": {"m": {"title": "Chapter_4"}}, "a": {"n": {"title": "Chapter_4"}}}
    assert ev.resolve_course({"materials": {"ch4": "Chapter_4"}}, both)[0] == "a"


def test_flags_in_report_exclude_the_token(monkeypatch):
    monkeypatch.setenv("RERANK_ENABLED", "true")
    monkeypatch.setenv("RAG_INTERNAL_API_TOKEN", "secret")
    monkeypatch.setenv("UNRELATED", "x")
    flags = ev.collect_flags()
    assert flags["RERANK_ENABLED"] == "true"
    assert "RAG_INTERNAL_API_TOKEN" not in flags and "UNRELATED" not in flags


def test_apply_env_sets_defaults_without_overriding(monkeypatch):
    monkeypatch.setenv("EMBEDDING_MODEL", "other/model")
    monkeypatch.delenv("EMBEDDING_QUERY_PREFIX", raising=False)
    ev.apply_env(["DEDUPE_THRESHOLD=0.9"])
    import os

    assert os.environ["EMBEDDING_MODEL"] == "other/model"
    assert os.environ["EMBEDDING_QUERY_PREFIX"] == "query: "
    assert os.environ["DEDUPE_THRESHOLD"] == "0.9"
    monkeypatch.delenv("DEDUPE_THRESHOLD", raising=False)


def test_compare_reports_lists_questions_whose_rank_changed(tmp_path):
    def report(label, rank):
        rel = [{"material": "a", "page": 1}]
        returned = [{"material": "a", "page_start": 1, "page_end": 1}] if rank == 1 else [{"material": "a", "page_start": 9, "page_end": 9}]
        res = [{"kind": "paraphrase", "relevant": rel, "returned": returned, "latency_ms": 5.0, "lang": "en", "source_lang": "en"}]
        return {
            "meta": {"label": label, "pipeline": "unified", "git_commit": "abc", "flags": {}, "dataset_sha256_12": "same"},
            "breakdown": ev.rm.breakdown(res, 6),
            "items": [{"id": "q1", "rank": rank}],
        }

    a, b = tmp_path / "a.json", tmp_path / "b.json"
    a.write_text(json.dumps(report("A", None)), encoding="utf-8")
    b.write_text(json.dumps(report("B", 1)), encoding="utf-8")
    out = ev.compare(str(a), str(b))
    assert "+1.000" in out and "| q1 | — | 1 |" in out
    assert "UYARI" not in out


def test_compare_warns_when_datasets_differ(tmp_path):
    base = {"meta": {"label": "x", "pipeline": "unified", "git_commit": "c", "flags": {}, "dataset_sha256_12": "1"},
            "breakdown": ev.rm.breakdown([], 6), "items": []}
    other = json.loads(json.dumps(base))
    other["meta"]["dataset_sha256_12"] = "2"
    a, b = tmp_path / "a.json", tmp_path / "b.json"
    a.write_text(json.dumps(base), encoding="utf-8")
    b.write_text(json.dumps(other), encoding="utf-8")
    assert "farklı veri kümesiyle" in ev.compare(str(a), str(b))
