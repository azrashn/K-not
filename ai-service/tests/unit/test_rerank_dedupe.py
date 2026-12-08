"""Faz D/F: re-ranking rules (abstain, one scale, own field, order) and near-duplicate removal."""

import pytest

from knot_rag import dedupe
from knot_rag.rerank import (
    MODE_ABSTAINED, MODE_FAILED, MODE_OFF, MODE_RERANKED, MODE_SKIPPED_CROSS_LINGUAL,
    CrossEncoderReranker, RerankSettings, apply_rerank, sigmoid, _returns_probabilities,
)


class Fixed:
    def __init__(self, scores):
        self.scores, self.calls = scores, 0

    def score(self, query, texts):
        self.calls += 1
        return list(self.scores)[: len(texts)]


def cand(i, text="alpha beta gamma delta", material="m"):
    return {"id": f"s{i}", "material_id": material, "text": text, "location": {"kind": "page", "page": i}, "rank_score": 1.0 - i / 100}


def lang(text):
    return "tr" if any(c in text for c in "çğıöşü") or text.startswith("soru") else "en"


ON = RerankSettings(enabled=True, candidates=3, abstain_below=0.05)


def test_disabled_or_missing_model_changes_nothing():
    ranked = [cand(1), cand(2)]
    assert apply_rerank("q", ranked, Fixed([0.1, 0.9]), RerankSettings(), lang) == (ranked, MODE_OFF)
    assert apply_rerank("q", ranked, None, ON, lang)[1] == MODE_OFF


def test_reorders_by_rerank_score_and_keeps_own_field():
    ranked = [cand(1), cand(2), cand(3), cand(4)]
    out, mode = apply_rerank("q", ranked, Fixed([0.1, 0.9, 0.5]), ON, lang)
    assert mode == MODE_RERANKED
    assert [e["id"] for e in out] == ["s2", "s3", "s1", "s4"]  # head re-ordered, tail (beyond candidates) stays behind
    assert out[0]["rerank"] == 0.9 and "rerank" not in out[3]
    assert out[0]["rank_score"] == pytest.approx(0.98)  # first-stage score untouched


def test_ties_keep_first_stage_order():
    out, _ = apply_rerank("q", [cand(1), cand(2), cand(3)], Fixed([0.5, 0.5, 0.5]), ON, lang)
    assert [e["id"] for e in out] == ["s1", "s2", "s3"]


def test_abstains_when_every_score_is_below_the_floor():
    ranked = [cand(1), cand(2), cand(3)]
    out, mode = apply_rerank("q", ranked, Fixed([0.004, 0.02, 0.01]), ON, lang)
    assert mode == MODE_ABSTAINED and [e["id"] for e in out] == ["s1", "s2", "s3"]
    assert out[1]["rerank"] == 0.02  # scores are still reported
    # exactly at the floor is not an abstention
    assert apply_rerank("q", ranked, Fixed([0.05, 0.01, 0.0]), ON, lang)[1] == MODE_RERANKED


def test_cross_lingual_can_skip_the_model_entirely():
    ranked = [cand(1, "english slide text here"), cand(2, "more english slide text")]
    model = Fixed([0.9, 0.1])
    off = RerankSettings(enabled=True, candidates=3, cross_lingual=False)
    out, mode = apply_rerank("soru türkçe", ranked, model, off, lang)
    assert mode == MODE_SKIPPED_CROSS_LINGUAL and model.calls == 0 and out == ranked
    assert apply_rerank("english question", ranked, model, off, lang)[1] == MODE_RERANKED  # same language: runs


def test_model_errors_never_break_the_search():
    class Boom:
        def score(self, q, t):
            raise RuntimeError("no gpu")

    ranked = [cand(1), cand(2)]
    assert apply_rerank("q", ranked, Boom(), ON, lang) == (ranked, MODE_FAILED)
    assert apply_rerank("q", ranked, Fixed([0.9]), ON, lang)[1] == MODE_FAILED  # wrong number of scores


def test_sigmoid_is_stable_and_decided_from_the_model_not_the_batch():
    assert sigmoid(0) == 0.5 and sigmoid(-800) == 0.0 and sigmoid(800) == 1.0  # no overflow at the extremes

    class Act: pass
    class Sigmoid(Act): pass
    class Identity(Act): pass
    class M1: activation_fn = Sigmoid()
    class M2: activation_fn = Identity()
    class M3: pass

    assert _returns_probabilities(M1()) and not _returns_probabilities(M2()) and not _returns_probabilities(M3())

    r = CrossEncoderReranker(RerankSettings(enabled=True))
    calls = []

    class Model:
        activation_fn = Identity()

        def predict(self, pairs, batch_size, show_progress_bar):
            calls.append(len(pairs))
            return [-50.0, 0.0, 50.0] if len(pairs) == 3 else [0.9]  # a "probability-looking" batch must still be sigmoided

    r._model, r._needs_sigmoid = Model(), True
    first = r.score("q", ["a", "b", "c"])
    second = r.score("q", ["a"])
    assert first[1] == 0.5 and second[0] == pytest.approx(sigmoid(0.9))  # same transform for every batch


def test_settings_from_env():
    s = RerankSettings.from_env({"RERANK_ENABLED": "true", "RERANK_CANDIDATES": "7", "RERANK_ABSTAIN_BELOW": "0.2", "RERANK_CROSS_LINGUAL": "off"})
    assert s.enabled and s.candidates == 7 and s.abstain_below == 0.2 and not s.cross_lingual
    assert RerankSettings.from_env({}) == RerankSettings()
    assert not RerankSettings().enabled  # off by default


# ── Faz F ──────────────────────────────────────────────────────────

def chunk(i, text, material="m"):
    return {"id": f"c{i}", "material_id": material, "text": text, "location": {"kind": "page", "page": i}}


def test_page_numbers_do_not_make_slides_different():
    a = chunk(7, "Transport layer roadmap services multiplexing reliable data transfer Transport Layer: 3-7")
    b = chunk(12, "Transport layer roadmap services multiplexing reliable data transfer Transport Layer: 3-12")
    assert dedupe.is_near_duplicate(a, b, 0.9)


def test_ipv4_and_ipv6_slides_stay_apart():
    a = chunk(1, "IPv4 datagram format header fields source address destination address payload length")
    b = chunk(2, "IPv6 datagram format header fields source address destination address payload length")
    assert dedupe.jaccard(dedupe.word_set(a["text"]), dedupe.word_set(b["text"])) < 0.9
    assert not dedupe.is_near_duplicate(a, b, 0.9)


def test_jaccard_boundaries():
    base = "one two three four five six seven eight nine ten"
    nine = "one two three four five six seven eight nine"  # 9/10 = 0.9 exactly
    a, b = chunk(1, base), chunk(2, nine)
    assert dedupe.is_near_duplicate(a, b, 0.9)
    assert not dedupe.is_near_duplicate(a, b, 0.91)
    assert not dedupe.is_near_duplicate(a, b, 0.0)  # threshold 0 = off


def test_other_material_and_thin_chunks_are_not_duplicates():
    text = "same words in two lectures about hashing and buckets"
    assert not dedupe.is_near_duplicate(chunk(1, text, "a"), chunk(1, text, "b"), 0.9)
    assert not dedupe.is_near_duplicate(chunk(1, "Questions? 5"), chunk(2, "Questions? 6"), 0.9)  # too short to judge


def test_turkish_case_folding_and_duplicates_list():
    a = chunk(1, "İstemci ve sunucu arasında ışık hızında bağlantı kurulur 3")
    b = chunk(2, "İSTEMCİ VE SUNUCU ARASINDA IŞIK HIZINDA BAĞLANTI KURULUR 9")
    assert dedupe.is_near_duplicate(a, b, 0.9)
    dedupe.remember_duplicate(a, b)
    assert a["duplicates"] == [{"id": "c2", "location": {"kind": "page", "page": 2}}]


def test_threshold_from_env():
    assert dedupe.threshold_from_env({}) == 0.0 and dedupe.threshold_from_env({"DEDUPE_THRESHOLD": "0.9"}) == 0.9
    assert dedupe.threshold_from_env({"DEDUPE_THRESHOLD": "abc"}) == 0.0
