"""Computer Networks retest (English Kurose-Ross slides): slide labels, broken PDF words, mixed languages."""

import pytest

from knot_rag import quiz_checks as qc
from knot_rag.quiz_engine import number_sentences, quotable, source_language

SLIDE = ("Apache Web server\n\nTransport Layer: 3-12\n\nGET O1 GET O2GET O3GET O4\n\nHTTP msg\n\n"
         "The browser opens a TCP connection to port 80 at the server. "
         "HTTP/3 adds security and per object congestion control over UDP. "
         "A web cache satisfies the client request without involving the origin server.")


@pytest.mark.parametrize("sentence, ok", [
    ("Apache Web server", False), ("Transport Layer: 3-12", False), ("GET O1 GET O2GET O3GET O4", False),
    ("HTTP msg", False), ("Introduc)on: 1-11", False),
    ("The browser opens a TCP connection to port 80 at the server.", True),
    ("Zincirleme yönteminde anahtarlar bağlı bir listede tutulur.", True),
    # Third live run: a protocol-stack diagram read row by row, and a server header of version strings.
    ("transport physical link network transport application physical link network transport application", False),
    ("OpenSSL/1.0.2k-fips PHP/7.4.9 mod_perl/2.0.11 Perl/v5.16.3", False),
    ("The client sends the request to the server and the server returns the object to the client.", True),
])
def test_quotable(sentence, ok):
    assert quotable(sentence) is ok


def test_slide_labels_are_not_offered_as_sentences():
    texts = [s["text"] for s in number_sentences([{"source": 1, "text": SLIDE}])]
    assert texts == ["The browser opens a TCP connection to port 80 at the server.",
                     "HTTP/3 adds security and per object congestion control over UDP.",
                     "A web cache satisfies the client request without involving the origin server."]


def test_a_source_of_only_labels_is_kept_as_it_is():
    assert len(number_sentences([{"source": 1, "text": "Apache Web server\n\nHTTP msg"}])) == 2


def test_source_language():
    assert source_language([SLIDE * 2]) == "en"
    assert source_language(["Karma tabloları ve bir fonksiyon ile bu tablo için daha çok olan " * 3]) == "tr"
    assert source_language(["HTTP TCP UDP"]) is None
    assert source_language(["The client opens a connection to the server and the server sends a response."]) == "en"


@pytest.mark.parametrize("text", ["ac@on", "connec&on", "semanOcs", "na1onal", "1me", "9me", "h#p", "liFle"])
def test_broken_pdf_words_are_refused(text):
    with pytest.raises(qc.QuizCheckError) as exc:
        qc.check_readable("Which one?", ["TCP", text, "UDP", "IP"])
    assert exc.value.code == qc.BAD_FORMAT


@pytest.mark.parametrize("text", ["HTTP/1.1", "IPv4", "802.11ac", "O(n log n)", "iPhone", "Java’da", "QUIC", "1678"])
def test_ordinary_words_are_readable(text):
    qc.check_readable("Which one?", ["TCP", text, "UDP", "IP"])


def test_a_number_word_counts_as_a_number():
    with pytest.raises(qc.QuizCheckError) as exc:
        qc.check_option_balance("How many RTTs are needed?", "one RTT", ["browsers", "issues", "between"])
    assert exc.value.code == qc.BAD_FORMAT


@pytest.mark.parametrize("option, example", [
    ("www.someSchool.edu", True), ("gaia.cs.umass.edu", True), ("someDepartment/home.index", True),
    ("http://netcinema.com/6Y7B23V", True), ("/index.html", True),
    ("HTTP/1.1", False), ("HTTP/2", False), ("TCP/IP", False), ("port 80", False), ("Web cache", False),
    ("127.0.0.1", False), ("O(n log n)", False),
])
def test_example_address(option, example):
    assert qc.example_address(option) is example


def test_a_slide_example_address_is_not_an_answer():
    draft = {"question": "What is the domain name of the server in the HTTP connection?",
             "options": ["www.someSchool.edu", "home.index", "port 80", "someDepartment"],
             "answer": "www.someSchool.edu", "quote": "The client connects to the process at www.someSchool.edu on port 80.",
             "explanation": "The URL names the server host."}
    with pytest.raises(qc.QuizCheckError) as exc:
        qc.check_question("MULTIPLE_CHOICE", draft, [{"text": draft["quote"]}])
    assert exc.value.code == qc.BAD_FORMAT and "example address" in str(exc.value)


@pytest.mark.parametrize("raw, clean", [
    ("10 jpeg images”,", "10 jpeg images"), ("“effective”", "effective"), ("'GET',", "GET"), ("O(1)", "O(1)"),
])
def test_clean_option(raw, clean):
    assert qc.clean_option(raw) == clean


def _mc(options, answer, quote, question, spares=()):
    return {"question": question, "options": options, "answer": answer, "quote": quote,
            "explanation": "The slide states it.", "spare_options": list(spares)}


def test_a_quoted_answer_matches_its_cleaned_option():
    q = "QUIC adopts the congestion control algorithms of which protocol?"
    d = _mc(['"UDP"', '"TCP"', '"IP"', '"RTP"'], '"TCP"', "QUIC uses algorithms that parallel well-known TCP ones.", q)
    result = qc.check_question("MULTIPLE_CHOICE", d, [{"text": d["quote"]}])
    assert result["options"][int(result["expected"])] == "TCP"


def test_a_wrong_option_the_question_names_is_replaced_by_a_spare():
    q = "Which protocol's congestion control algorithms does QUIC use?"
    d = _mc(["QUIC", "TCP", "UDP", "RTP"], "TCP", "QUIC uses algorithms that parallel well-known TCP ones.", q,
            spares=["SCTP", "DCCP"])
    result = qc.check_question("MULTIPLE_CHOICE", d, [{"text": d["quote"]}])
    assert "QUIC" not in result["options"] and "SCTP" in result["options"]


@pytest.mark.parametrize("option, fragment", [("C,E", True), ("a; b", True), ("R/2", False), ("TCP/IP", False), ("ECN", False)])
def test_fragment(option, fragment):
    assert bool(qc._FRAGMENT.search(option)) is fragment


@pytest.mark.parametrize("sentence, ok", [
    ("FSR\nUrg data pointer", False), ("Explicit congestion notification (ECN)", False),
    ("congestion inferred from\nobserved loss, delay", True), ("BBR deployed on Google's backbone network", True),
    ("cwnd is dynamically adjusted in response to observed network congestion", True),
])
def test_english_statement(sentence, ok):
    from knot_rag.quiz_engine import english_statement
    assert english_statement(sentence) is ok


def test_label_quote_is_refused_even_when_the_part_language_is_unknown():
    from knot_rag.quiz_engine import english_statement, turkish
    quote = "Approaches towards congestion control\ndatadataACKs ACKs"
    assert not turkish(quote) and not english_statement(quote)
    assert turkish("Karesel sondalama ve çift karma bu sorunu azaltır.")


def test_figure_labels_are_not_offered_to_the_model():
    text = ("Approaches towards congestion control\ndatadataACKs ACKs\n\n"
            "Routers provide direct feedback to the sending hosts. Congestion is inferred from observed loss and delay.")
    texts = [s["text"] for s in number_sentences([{"source": 1, "text": text}])]
    assert not any("datadataACKs" in t for t in texts) and len(texts) == 2


def test_a_figure_annotation_cluster_is_not_a_statement():
    from knot_rag.quiz_engine import statement
    tcp_header = ("32 bits\nnot\nused receive window flow control: # bytes\nreceiver willing to accept\n"
                  "sequence number\nsegment seq #: counting\nbytes of data into bytestream")
    assert not statement(tcp_header)
    assert statement("routers provide direct feedback\nto sending/receiving hosts with\nflows passing through congested\nrouter")
