"""A sentence is supported only by ONE statement of the source: words collected from different sentences,
bullets or pages do not add up to a fact the source states."""

import json

import pytest

from knot_rag.claim_check import check_claim, check_claims
from knot_rag.lesson_video import script
from knot_rag.lesson_video.lines import PageLine, PageLines

DNS_TR = "DNS alan adını IP adresine çevirir ve UDP 53 portunu kullanır."
HTTP_TR = "HTTP web sayfası gönderir, TCP taşıma protokolü ile 80 portunu kullanır."
TR = f"{DNS_TR} {HTTP_TR}"
EN = ("DNS translates domain names into IP addresses and uses UDP port 53. "
      "HTTP sends web pages and uses the TCP transport protocol on port 80.")
MIXED_PORT = "DNS, TCP ile 80 portunu kullanır."
MIXED_WEB = "DNS, TCP taşıma protokolü ile web sayfası gönderir."
MIXED_EN = "DNS sends web pages and uses the TCP transport protocol."
SEPARATE = "WORDS_IN_SEPARATE_SENTENCES"


def support(text, *sources, cited=None):
    out, _ = check_claims([{"text": text, "sources": cited or list(range(1, len(sources) + 1))}], [{"text": s} for s in sources])
    return out[0]["support"]


def page(*lines):
    return PageLines(600, 800, tuple(PageLine(t, 50, 50 + 20 * i, 500, 66 + 20 * i) for i, t in enumerate(lines)))


# ---- words of different sentences ---------------------------------------------------------------
@pytest.mark.parametrize("claim, source", [(MIXED_PORT, TR), (MIXED_WEB, TR), (MIXED_EN, EN)])
def test_words_of_two_sentences_do_not_support_a_claim(claim, source):
    s = support(claim, source)
    assert (s["label"], s["reason"]) == ("PARTIAL", SEPARATE)
    # the words ARE in the source, so none of them may be listed as missing from it
    assert s["missing_terms"] == [] and s["unmatched_numbers"] == [] and s["verified"] is False


@pytest.mark.parametrize("claim, source", [
    ("DNS UDP 53 portunu kullanır.", TR),
    ("HTTP TCP ile 80 portunu kullanır.", TR),
    ("DNS uses UDP port 53.", EN),
    ("HTTP uses the TCP transport protocol on port 80.", EN),
])
def test_a_claim_stated_by_one_sentence_stays_supported(claim, source):
    s = support(claim, source)
    assert (s["label"], s["reason"]) == ("SUPPORTED", "WORDS_FOUND_IN_SOURCE")


@pytest.mark.parametrize("claim, cited, label, reason", [
    (MIXED_PORT, [1, 2], "PARTIAL", SEPARATE),
    (MIXED_WEB, [1, 2], "PARTIAL", SEPARATE),
    (MIXED_WEB, [2], "PARTIAL", SEPARATE),                # only "DNS" is missing, and page 1 has it
    (MIXED_PORT, [2], "PARTIAL", "TERMS_NOT_IN_SOURCE"),
    (MIXED_PORT, [1], "PARTIAL", "NUMBER_NOT_IN_SOURCE"),
    (MIXED_WEB, [1], "UNSUPPORTED", "LOW_COVERAGE"),      # and page 2 alone is not offered as the right source
])
def test_words_spread_over_two_pages_do_not_support_a_claim(claim, cited, label, reason):
    s = support(claim, DNS_TR, HTTP_TR, cited=cited)
    assert (s["label"], s["reason"]) == (label, reason)


def test_a_true_statement_spread_over_two_sentences_is_not_supported_either():
    """The accepted price of the rule: the check cannot tell this from the DNS mix."""
    s = support("TCP bağlantı kurar ve paketleri sıralı iletir.", "TCP önce bağlantı kurar. Ardından paketleri sıralı iletir.")
    assert (s["label"], s["reason"]) == ("PARTIAL", SEPARATE)


def test_one_word_found_nowhere_in_the_sources_is_still_forgiven():
    s = support("HTTP web sayfası gönderir ve hızlıca TCP taşıma protokolü kullanır.", TR)
    assert s["label"] == "SUPPORTED" and s["missing_terms"] == ["hızlıca"]


def test_a_translated_source_does_not_rescue_a_mixed_claim():
    s = support(MIXED_PORT, TR, EN, cited=[1])
    assert (s["label"], s["reason"]) == ("PARTIAL", SEPARATE)


# ---- what one statement of the source is --------------------------------------------------------
def test_a_sentence_wrapped_over_lines_is_one_statement():
    s = support("TCP provides reliable data transfer between processes.",
                "TCP provides reliable data\ntransfer between processes running on hosts.")
    assert s["label"] == "SUPPORTED"


def test_a_long_line_goes_on_in_the_next_one_over_several_lines():
    s = support("TCP provides reliable data transfer between processes running on different hosts.",
                "TCP provides reliable data transfer\nbetween processes that are running on\ndifferent hosts of the network")
    assert s["label"] == "SUPPORTED"


@pytest.mark.parametrize("source", [
    "Portlar\ndns udp 53 portu\nhttp tcp 80 portu",
    "Portlar\ndns udp 53 portu\nhttp tcp 80 portu.",
    "Portlar\ndns udp 53 portunu kullanır.\nhttp tcp ile 80 portunu kullanır.",
    "Portlar\ndns alan adları için udp 53 portunu kullanır\nhttp web sayfaları için tcp 80 portunu kullanır",
    "DNS UDP 53 portunu kullanır\nHTTP TCP ile 80 portunu kullanır.",
])
def test_putting_wrapped_lines_together_does_not_bring_the_mix_back(source):
    assert support(MIXED_PORT, source)["label"] != "SUPPORTED"


def test_separate_lines_and_bullets_are_separate_statements():
    for source in ("DNS: UDP 53 portunu kullanır\nHTTP: TCP ile 80 portunu kullanır",
                   "- DNS UDP 53 portunu kullanır\n- HTTP TCP ile 80 portunu kullanır",
                   "dns udp 53 portu\nhttp tcp 80 portu"):
        assert support("DNS, TCP ile 80 portunu kullanır.", source)["label"] != "SUPPORTED", source


def test_an_abbreviation_or_ordinal_does_not_cut_a_source_sentence():
    assert support("Taşıma protokolleri TCP ile güvenilir iletim sağlar.",
                   "Taşıma protokolleri (örn. TCP) güvenilir iletim sağlar.")["label"] == "SUPPORTED"
    assert support("Yönlendirme ağ modelinin katmanında yapılır.",
                   "Yönlendirme ağ modelinin 3. katmanında yapılır.")["label"] == "SUPPORTED"


def test_polarity_is_compared_inside_the_statement():
    s = support("UDP paketlerin sırasını garanti eder.", "TCP paketlerin sırasını garanti eder. UDP paketlerin sırasını garanti etmez.")
    assert s["label"] != "SUPPORTED"


# ---- a heading belongs to its bullets -----------------------------------------------------------
@pytest.mark.parametrize("claim, source", [
    ("TCP provides reliable, in-order delivery.", "TCP\n- reliable, in-order delivery\n- congestion control"),
    ("DNS UDP 53 portunu kullanır.", "DNS\n• UDP 53 portunu kullanır\n• Alan adını IP adresine çevirir"),
])
def test_a_bullet_is_read_with_its_heading(claim, source):
    assert support(claim, source)["label"] == "SUPPORTED"


@pytest.mark.parametrize("source", [
    # the heading's word is the subject of another bullet
    "DNS ve HTTP\n- DNS: UDP 53 portunu kullanır\n- HTTP: TCP ile 80 portunu kullanır",
    "DNS portları\n- DNS UDP 53 portunu kullanır\n- TCP ile 80 portunu HTTP kullanır",
    # the bullet names a subject of its own
    "DNS\n- UDP 53 portunu kullanır\n- HTTP, TCP ile 80 portunu kullanır",
    # the heading names two things: which one a bullet is about is unknown
    "DNS ve HTTP\n- UDP 53 portunu kullanır\n- TCP ile 80 portunu kullanır",
    "DNS / HTTP\n- UDP 53 portunu kullanır\n- TCP ile 80 portunu kullanır",
    # two headings side by side (columns)
    "HTTP\nDNS\n- UDP 53 portunu kullanır\n- TCP ile 80 portunu kullanır",
    # the heading of an earlier list
    "DNS\n- UDP 53 portunu kullanır\nHTTP\n- TCP ile 80 portunu kullanır",
    # words of two bullets under one heading
    "DNS\n- TCP bağlantısı açılabilir\n- 80 portunu kullanan sunucu ayrıdır",
])
def test_a_heading_does_not_bring_the_mix_back(source):
    s = support(MIXED_PORT, source)
    assert s["label"] != "SUPPORTED", s


# ---- claims of several sentences ----------------------------------------------------------------
def test_a_claim_of_several_sentences_is_supported_only_when_each_sentence_is():
    good = "DNS UDP 53 portunu kullanır. HTTP TCP ile 80 portunu kullanır."
    assert support(good, TR)["label"] == "SUPPORTED"
    assert support(good, DNS_TR, HTTP_TR)["label"] == "SUPPORTED"
    s = support(f"DNS UDP 53 portunu kullanır. {MIXED_PORT}", TR)
    assert (s["label"], s["reason"]) == ("PARTIAL", SEPARATE)


def test_the_heavier_label_of_a_sentence_wins():
    source = "Dijkstra algoritması en kısa yolu öncelik kuyruğu ile bulur. Dijkstra algoritması negatif kenar ağırlıkları ile doğru çalışmaz."
    claim = "Dijkstra algoritması en kısa yolu öncelik kuyruğu ile bulur. Dijkstra algoritması negatif kenar ağırlıkları ile doğru çalışır."
    assert check_claim(claim, [source])["label"] == "SUPPORTED"
    s = support(claim, source)
    assert (s["label"], s["reason"], s["negation_mismatch"]) == ("UNSUPPORTED", "NEGATION_MISMATCH", True)


def test_a_short_sentence_of_a_claim_needs_all_its_words_in_one_statement():
    first = "HTTP TCP ile 80 portunu kullanır."
    assert support(f"{first} HTTP sayfa gönderir.", TR)["label"] == "SUPPORTED"
    s = support(f"{first} DNS sayfa gönderir.", TR)
    assert (s["label"], s["reason"]) == ("PARTIAL", SEPARATE)


def test_the_summary_counts_the_new_result_as_partial_and_holds_no_ratio():
    claims = [{"text": t, "sources": [1]} for t in (MIXED_PORT, MIXED_WEB, "DNS UDP 53 portunu kullanır.", "HTTP TCP ile 80 portunu kullanır.")]
    out, summary = check_claims(claims, [{"text": TR}])
    assert {k: summary[k] for k in ("SUPPORTED", "PARTIAL", "UNSUPPORTED", "total")} == {"SUPPORTED": 2, "PARTIAL": 2, "UNSUPPORTED": 0, "total": 4}
    assert "%" not in json.dumps([out, summary], ensure_ascii=False)
    assert all(type(v) is not float for v in summary.values())


# ---- "Beni kontrol et" relies on check_claim ----------------------------------------------------
@pytest.mark.parametrize("claim, source", [(MIXED_PORT, TR), (MIXED_WEB, TR), (MIXED_EN, EN)])
def test_check_claim_itself_is_unchanged(claim, source):
    """self_check.py cuts the source itself and calls check_claim on each window."""
    assert check_claim(claim, [source]) == {
        "method": "lexical-v5", "verified": False, "label": "SUPPORTED", "reason": "WORDS_FOUND_IN_SOURCE",
        "coverage": 1.0, "missing_terms": [], "unmatched_numbers": [], "negation_mismatch": False}


# ---- lesson video -------------------------------------------------------------------------------
@pytest.mark.parametrize("line", [None, 0])
@pytest.mark.parametrize("pages", [[page(DNS_TR, HTTP_TR)], [page(DNS_TR), page(HTTP_TR)]])
def test_video_drops_mixed_sentences_and_keeps_stated_ones(pages, line):
    stated = ["DNS UDP 53 portunu kullanır.", "HTTP TCP ile 80 portunu kullanır."]
    kept, dropped = script.verify([script.Beat(t, 0, line) for t in (MIXED_PORT, MIXED_WEB, *stated)], pages)
    assert [b.say for b in kept] == stated
    assert [d["say"] for d in dropped] == [MIXED_PORT, MIXED_WEB]
    # with only the DNS page cited, MIXED_WEB shares one word with it: UNSUPPORTED, as before
    only_dns_page = line == 0 and len(pages) == 2
    assert [d["label"] for d in dropped] == ["PARTIAL", "UNSUPPORTED" if only_dns_page else "PARTIAL"]


@pytest.mark.parametrize("closing, checked", [(MIXED_PORT, False), (MIXED_WEB, False), ("DNS UDP 53 portunu kullanır.", True)])
def test_video_closing_goes_through_the_same_rule(closing, checked):
    raw = json.dumps({"beats": [{"line": 1, "say": "DNS alan adını IP adresine çevirir."}], "closing": closing})
    result = script.generate_script(lambda request: raw, [("Ders · s.1", page(DNS_TR, HTTP_TR))], "DNS nedir?", "tr")
    assert result.closing_checked is checked
    assert result.closing == (closing if checked else script.FALLBACK_CLOSING["tr"])
