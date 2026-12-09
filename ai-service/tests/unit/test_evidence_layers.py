"""Faz E: document-type weights, exam material out of answer search, generated content never evidence."""

from types import SimpleNamespace

from knot_rag import evidence_layers as el
from knot_rag.retrieval.index import ChunkHit


def hit(kind, fused, rank=1, cid="c"):
    chunk = SimpleNamespace(chunk_id=cid, document=SimpleNamespace(document_type=SimpleNamespace(value=kind)))
    return ChunkHit(chunk=chunk, score=0.5, rank=rank, fused=fused)


def test_defaults_and_overrides():
    w = el.weights_from_env({})
    assert w["slide"] == 1.0 and w["textbook"] == 0.95 and w["other"] == 0.9 and w["past_exam"] == 0.0 and w["generated"] == 0.0
    w = el.weights_from_env({"EVIDENCE_LAYER_WEIGHTS": "textbook=0.5, other=bad, notes=2"})
    assert w["textbook"] == 0.5 and w["other"] == 0.9 and w["notes"] == 1.0  # clamped to 0..1, bad value ignored
    assert not el.enabled_from_env({}) and el.enabled_from_env({"EVIDENCE_LAYERS": "on"})


def test_slide_beats_a_slightly_better_textbook_hit_but_not_a_much_better_one():
    close = el.apply_layers([hit("textbook", 0.0320, cid="t"), hit("slide", 0.0310, cid="s")], el.DEFAULT_WEIGHTS)
    assert [h.chunk.chunk_id for h in close] == ["s", "t"]  # 0.0310*1.0 > 0.0320*0.95
    far = el.apply_layers([hit("textbook", 0.0400, cid="t"), hit("slide", 0.0310, cid="s")], el.DEFAULT_WEIGHTS)
    assert [h.chunk.chunk_id for h in far] == ["t", "s"]
    assert [h.rank for h in far] == [1, 2]


def test_past_exam_and_generated_never_count_as_evidence():
    out = el.apply_layers([hit("past_exam", 0.05, cid="e"), hit("generated", 0.04, cid="g"), hit("notes", 0.01, cid="n")], el.DEFAULT_WEIGHTS)
    assert [h.chunk.chunk_id for h in out] == ["n"]


def test_unknown_type_counts_as_other_and_ties_keep_order():
    out = el.apply_layers([hit("mystery", 0.02, cid="a"), hit("mystery", 0.02, cid="b")], el.DEFAULT_WEIGHTS)
    assert [h.chunk.chunk_id for h in out] == ["a", "b"]
    assert el.weight_of("mystery", el.DEFAULT_WEIGHTS) == 0.9


def test_dense_only_hits_without_fused_score_keep_their_dense_order():
    out = el.apply_layers([hit("notes", None, cid="a"), hit("notes", None, cid="b")], el.DEFAULT_WEIGHTS)
    assert [h.chunk.chunk_id for h in out] == ["a", "b"]
