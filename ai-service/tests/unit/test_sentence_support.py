"""Every sentence of a generated answer gets its own source check and its exact place in the answer.

The sample file is the contract with the interface (docs/arayuz/alan-sozlesmesi.md, "Ö1") and is read by
the backend tests too. If its shape changes, all sides must change together."""

import json
from pathlib import Path

import pytest

from knot_rag.claim_check import check_claims
from knot_rag.evidence.sentences import sentence_spans, sentence_support
from knot_rag.explanations import explain
from knot_rag.generation.providers.base import LLMResponse
from knot_rag.generation.providers.openai_compatible import OpenAICompatibleProvider
from knot_rag.unified import Explain

FIXTURE = json.loads((Path(__file__).resolve().parents[1] / "contract" / "explain_sentences_response.json").read_text(encoding="utf-8"))
LABELS = {"SUPPORTED", "ANCHORED", "PARTIAL", "UNSUPPORTED", "UNCHECKED"}


@pytest.fixture(autouse=True)
def local(monkeypatch):
    monkeypatch.setenv("UNIFIED_LLM_BASE_URL", "http://127.0.0.1:11436/v1")
    monkeypatch.setenv("UNIFIED_LLM_MODEL", "test-double")
    monkeypatch.setenv("UNIFIED_STEPS_ENABLED", "false")


def run(monkeypatch, claims, evidence=FIXTURE["evidence"], mode="default"):
    monkeypatch.setattr(OpenAICompatibleProvider, "complete",
                        lambda self, request: LLMResponse(text=json.dumps({"claims": claims, "clarification": ""})))
    return explain(Explain(question="Arama ve AVL ağacı nedir?", evidence=evidence, response_mode=mode))


def sentences(text):
    return [text[s:e] for s, e in sentence_spans(text)]


def test_the_service_returns_exactly_the_documented_fields(monkeypatch):
    result = run(monkeypatch, FIXTURE["model_output"]["claims"])
    assert {k: result[k] for k in FIXTURE["response"]} == FIXTURE["response"]


def test_only_the_sentence_missing_from_the_source_is_unsupported(monkeypatch):
    result = run(monkeypatch, FIXTURE["model_output"]["claims"])
    items = result["sentence_support"]
    assert [s["text"] for s in items if s["label"] == "UNSUPPORTED"] == ["Döndürmeler kuantum bilgisayarlarda paralel çalıştırılır."]
    assert result["sentence_support_summary"] == {"total": 5, "found": 3, "not_compared": 1}
    # a source is named only where the sentence was found in it
    assert all(bool(s["source_refs"]) == (s["label"] == "SUPPORTED") for s in items)


@pytest.mark.parametrize("mode", ["default", "detailed", "step_by_step", "example"])
def test_positions_are_code_points_and_leave_out_citations_and_step_numbers(monkeypatch, mode):
    claims = [
        {"text": "Karmaşıklık 𝑂(𝑛) olur. Genişlik öncelikli arama bir kuyruk kullanır.", "sources": [2, 1]},
        {"text": "Genişlik öncelikli arama bir kuyruk kullanır.", "sources": [1]},  # repeated on purpose
        {"text": "AVL ağacında denge döndürmelerle sağlanır.", "sources": [2]},
    ]
    result = run(monkeypatch, claims, mode=mode)
    answer, items = result["answer"], result["sentence_support"]
    assert [s["text"] for s in items] == [
        "Karmaşıklık 𝑂(𝑛) olur.", "Genişlik öncelikli arama bir kuyruk kullanır.",
        "Genişlik öncelikli arama bir kuyruk kullanır.", "AVL ağacında denge döndürmelerle sağlanır.",
    ]
    for s in items:
        assert answer[s["start"]:s["end"]] == s["text"]
        assert "[" not in s["text"] and not s["text"][0].isdigit()
    assert all(a["end"] <= b["start"] for a, b in zip(items, items[1:]))
    assert ("\n\n2. " in answer) == (mode == "step_by_step")
    assert [s["sources"] for s in items] == [[1, 2], [1, 2], [1], [2]]  # inherited from the claim


@pytest.mark.parametrize("text, expected", [
    ("Dr. Ayşe Yılmaz anlatır. Şimdi İzmir'de çalışır.", ["Dr. Ayşe Yılmaz anlatır.", "Şimdi İzmir'de çalışır."]),
    ("Taşıma protokolleri (örn. TCP) güvenilirdir. Öyle değil mi? Evet!", ["Taşıma protokolleri (örn. TCP) güvenilirdir.", "Öyle değil mi?", "Evet!"]),
    ("Oran 3.14 ya da 2,5 olur. Çarpan 1.5'tir.", ["Oran 3.14 ya da 2,5 olur.", "Çarpan 1.5'tir."]),
    ("Yönlendirme 3. katmanda yapılır. İletim 4. katmandadır.", ["Yönlendirme 3. katmanda yapılır.", "İletim 4. katmandadır."]),
    ("3. katman yönlendirme yapar.", ["3. katman yönlendirme yapar."]),
    ("Yığın, kuyruk vb. yapılar vardır. Liste, ağaç vb. Ayrıca çizge vardır.", ["Yığın, kuyruk vb. yapılar vardır.", "Liste, ağaç vb.", "Ayrıca çizge vardır."]),
    ("M.Ö. 300 yılında yazıldı. A. Turing sonra geldi.", ["M.Ö. 300 yılında yazıldı.", "A. Turing sonra geldi."]),
    ("HTTP uses port 80. DNS uses port 53.", ["HTTP uses port 80.", "DNS uses port 53."]),
    ("TCP vs. UDP, e.g. in video, matters. It depends.", ["TCP vs. UDP, e.g. in video, matters.", "It depends."]),
    ("Adres 192.168.1.1 olur. push() ekler.", ["Adres 192.168.1.1 olur.", "push() ekler."]),
    ("Faktöriyel n! = n (n-1)! olur. Bitti.", ["Faktöriyel n! = n (n-1)! olur.", "Bitti."]),
    ('Buna "kuyruk." denir. (Sıra da denir.) Sonra gelir…', ['Buna "kuyruk." denir.', "(Sıra da denir.)", "Sonra gelir…"]),
])
def test_abbreviations_decimals_and_turkish_letters_do_not_split_a_sentence(text, expected):
    assert sentences(text) == expected


def test_citation_marks_written_by_the_model_and_list_marks_stay_outside():
    assert sentences("Kuyruk kullanır. [1][2] Yığın kullanmaz [3]. Son cümle.[1]") == ["Kuyruk kullanır.", "Yığın kullanmaz", "Son cümle."]
    assert sentences("1. Kuyruk kurulur.\n- Düğüm eklenir.\n* Sonra çıkarılır.") == ["Kuyruk kurulur.", "Düğüm eklenir.", "Sonra çıkarılır."]
    assert sentences("İlk eleman dizi[0] olur.") == ["İlk eleman dizi[0] olur."]


def test_code_blocks_are_not_sentences():
    assert sentences("Kod şöyledir:\n```c\nint x = 1;\nreturn x;\n```\nDeğer döner.") == ["Kod şöyledir:", "Değer döner."]
    assert sentence_support("```c\nint x;\n``` [1]", [{"text": "```c\nint x;\n```", "sources": [1]}], FIXTURE["evidence"]) == {
        "sentence_support": [], "sentence_support_summary": {"total": 0, "found": 0, "not_compared": 0}}


def test_translated_sentences_are_counted_as_not_compared_never_as_found(monkeypatch):
    evidence = [{**FIXTURE["evidence"][0], "text": "TCP provides reliable, in-order delivery and it uses a handshake to set up the connection."}]
    result = run(monkeypatch, [{"text": "TCP verinin güvenilir ve sıralı ulaşmasını sağlar. Bağlantı kurmak için el sıkışma kullanılır.", "sources": [1]}], evidence)
    assert [s["label"] for s in result["sentence_support"]] == ["ANCHORED", "UNCHECKED"]
    assert result["sentence_support_summary"] == {"total": 2, "found": 0, "not_compared": 2}


def test_a_sentence_found_only_in_another_source_is_a_wrong_citation(monkeypatch):
    result = run(monkeypatch, [{"text": "Genişlik öncelikli arama bir kuyruk kullanır.", "sources": [2]}])
    s = result["sentence_support"][0]
    assert (s["label"], s["reason"], s["sources"], s["source_refs"]) == ("PARTIAL", "WRONG_SOURCE_CITED", [2], [])


def test_no_percentage_ratio_or_score_is_returned(monkeypatch):
    result = run(monkeypatch, FIXTURE["model_output"]["claims"])
    new = {k: result[k] for k in ("sentence_support", "sentence_support_summary")}
    assert "%" not in json.dumps(result, ensure_ascii=False)
    for s in new["sentence_support"]:
        assert set(s) == {"start", "end", "text", "label", "reason", "sources", "source_refs"}
        assert s["label"] in LABELS
    assert all(type(n) is int for n in new["sentence_support_summary"].values())


def test_the_earlier_fields_are_unchanged(monkeypatch):
    claims = FIXTURE["model_output"]["claims"]
    result = run(monkeypatch, claims)
    expected, summary = check_claims(claims, FIXTURE["evidence"])
    assert result["claims"] == expected and result["support_summary"] == summary
    assert result["answer"] == "\n\n".join(f"{c['text']} [{c['sources'][0]}]" for c in claims)


def test_an_answer_the_model_did_not_write_has_no_sentence_fields(monkeypatch):
    monkeypatch.delenv("UNIFIED_LLM_BASE_URL")
    for evidence in ([], FIXTURE["evidence"]):
        result = explain(Explain(question="Kuyruk nedir?", evidence=evidence))
        assert "sentence_support" not in result and "sentence_support_summary" not in result
