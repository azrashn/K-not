"""Metric functions of the labelled retrieval set: hit@k, MRR, range overlap, no_answer, dataset checks."""

import importlib.util
import json
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2] / "evaluation"
SPEC = importlib.util.spec_from_file_location("retrieval_metrics", ROOT / "retrieval_metrics.py")
rm = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(rm)


def page(material, start, end=None):
    return {"material": material, "page_start": start, "page_end": end if end is not None else start}


def seg(material, start_ms, end_ms):
    return {"material": material, "start_ms": start_ms, "end_ms": end_ms}


def test_range_overlap_requires_positive_length():
    assert rm.ranges_overlap(0, 10, 5, 15)
    assert rm.ranges_overlap(0, 10, 2, 3)
    assert not rm.ranges_overlap(0, 10, 10, 20)  # touching ends
    assert not rm.ranges_overlap(0, 10, 11, 20)
    assert not rm.ranges_overlap(5, 5, 0, 10)  # empty range


def test_page_match_uses_page_range_and_material():
    label = {"material": "ch3", "page": 7}
    assert rm.item_matches(page("ch3", 7), label)
    assert rm.item_matches(page("ch3", 6, 8), label)
    assert not rm.item_matches(page("ch3", 8, 9), label)
    assert not rm.item_matches(page("ch4", 7), label)
    assert not rm.item_matches(seg("ch3", 0, 99), label)


def test_video_match_by_time_overlap():
    label = {"material": "v", "start_ms": 1000, "end_ms": 2000}
    assert rm.item_matches(seg("v", 1500, 3000), label)
    assert not rm.item_matches(seg("v", 2000, 3000), label)
    assert not rm.item_matches(seg("w", 1500, 3000), label)
    assert not rm.item_matches(page("v", 1), label)


def test_first_relevant_rank_and_reciprocal():
    returned = [page("a", 1), page("a", 2), page("b", 5)]
    assert rm.first_relevant_rank(returned, [{"material": "a", "page": 2}]) == 2
    assert rm.first_relevant_rank(returned, [{"material": "b", "page": 5}, {"material": "a", "page": 9}]) == 3
    assert rm.first_relevant_rank(returned, [{"material": "c", "page": 1}]) is None
    assert rm.reciprocal_rank(2) == 0.5 and rm.reciprocal_rank(None) == 0.0


def test_hit_at_boundaries():
    assert rm.hit_at(1, 1) and rm.hit_at(3, 3) and not rm.hit_at(4, 3) and not rm.hit_at(None, 99)


def test_percentile_nearest_rank():
    assert rm.percentile([], 50) is None
    assert rm.percentile([5], 95) == 5
    assert rm.percentile([1, 2, 3, 4], 50) == 2
    assert rm.percentile(list(range(1, 21)), 95) == 19


def result(kind, relevant, returned, latency=10.0, lang="tr", source="en"):
    return {"kind": kind, "relevant": relevant, "returned": returned, "latency_ms": latency, "lang": lang, "source_lang": source}


def test_summary_metrics_and_no_answer_split():
    rel = [{"material": "a", "page": 1}]
    results = [
        result("paraphrase", rel, [page("a", 1), page("a", 2)]),  # rank 1
        result("paraphrase", rel, [page("a", 2), page("a", 3), page("a", 1)]),  # rank 3
        result("paraphrase", rel, [page("a", 2)]),  # miss
        result("paraphrase", rel, [page("a", 5), page("a", 6), page("a", 7), page("a", 1)]),  # rank 4
        result("no_answer", [], []),  # abstained
        result("no_answer", [], [page("a", 1)]),  # false positive
    ]
    s = rm.summarize(results, k_context=6)
    assert s["n"] == 6 and s["n_answerable"] == 4 and s["n_no_answer"] == 2
    assert s["hit@1"] == 0.25 and s["hit@3"] == 0.5 and s["hit@k"] == 0.75
    assert s["mrr"] == round((1 + 1 / 3 + 0 + 1 / 4) / 4, 4)
    assert s["no_answer_abstained"] == 0.5 and s["no_answer_false_positive"] == 0.5


def test_empty_groups_are_none_not_zero():
    s = rm.summarize([result("no_answer", [], [])], 6)
    assert s["hit@1"] is None and s["mrr"] is None
    assert s["no_answer_false_positive"] == 0.0
    s2 = rm.summarize([result("paraphrase", [{"material": "a", "page": 1}], [page("a", 1)])], 6)
    assert s2["no_answer_false_positive"] is None and s2["hit@1"] == 1.0


def test_breakdown_groups_kind_and_language_pairs():
    rel = [{"material": "a", "page": 1}]
    results = [
        result("cross_lingual", rel, [page("a", 1)], lang="tr", source="en"),
        result("exact_term", rel, [page("a", 2)], lang="en", source="en"),
    ]
    b = rm.breakdown(results, 6)
    assert set(b["by_kind"]) == {"cross_lingual", "exact_term"}
    assert set(b["by_lang"]) == {"tr->en", "en->en"}
    assert b["by_kind"]["cross_lingual"]["hit@1"] == 1.0 and b["by_kind"]["exact_term"]["hit@1"] == 0.0


def test_compare_reports_shows_difference_column():
    rel = [{"material": "a", "page": 1}]
    a = {"breakdown": rm.breakdown([result("paraphrase", rel, [page("a", 2)])], 6)}
    b = {"breakdown": rm.breakdown([result("paraphrase", rel, [page("a", 1)])], 6)}
    table = rm.compare_reports(a, b)
    assert "+1.000" in table and "kind: paraphrase" in table


def test_validate_dataset_flags_structural_errors():
    base = {
        "courses": {"c": {"materials": {"m": "Title"}}},
        "questions": [
            {"id": "q1", "course": "c", "question": "x", "lang": "tr", "source_lang": "en", "kind": "paraphrase",
             "relevant": [{"material": "m", "page": 3}]},
        ],
    }
    assert rm.validate_dataset(base) == []
    bad = json.loads(json.dumps(base))
    bad["questions"] += [
        {"id": "q1", "course": "c", "question": "", "lang": "xx", "source_lang": "en", "kind": "nope", "relevant": []},
        {"id": "q2", "course": "c", "question": "y", "lang": "tr", "source_lang": "en", "kind": "no_answer",
         "relevant": [{"material": "m", "page": 1}]},
        {"id": "q3", "course": "c", "question": "y", "lang": "tr", "source_lang": "en", "kind": "video",
         "relevant": [{"material": "m", "page": 1}]},
        {"id": "q4", "course": "zzz", "question": "y", "lang": "tr", "source_lang": "en", "kind": "paraphrase", "relevant": []},
    ]
    text = "\n".join(rm.validate_dataset(bad))
    for needle in ("duplicate id", "bad kind", "bad lang", "empty question", "no_answer must have", "needs a time-range", "unknown course"):
        assert needle in text


def test_committed_dataset_is_structurally_valid_when_present():
    path = ROOT / "data" / "retrieval_labeled_v1.json"
    if not path.exists():
        pytest.skip("dataset not written yet")
    data = json.loads(path.read_text(encoding="utf-8"))
    assert rm.validate_dataset(data) == []
