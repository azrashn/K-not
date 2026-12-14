"""Beni kontrol et: iki yanlış etiket (Computer Networks dersi, gerçek slayt metni).

1. "TCP is a connectionless protocol." KISMEN değil ÇELİŞİR: slaytta TCP başlığının altındaki madde
   "connection-oriented" der. Özne başlıkta, zıt kelime maddede.
2. Ana kavramı ("quantum cryptography") kaynakta hiç geçmeyen bir iddia KISMEN değil KAYNAKTA YOK.
"""

from knot_rag.self_check import classify, subject_words
from knot_rag.self_check_norm import repair_ocr
from knot_rag.self_check_rules import antonym_conflict

# Chapter_2 s.14, metin çıkarımındaki bozuk bağlar ("connec<on", "conges<on") olduğu gibi.
SERVICES = (
    "Internet transport protocols services\nTCP service:\n§reliable transport between sending\nand receiving process\n"
    "§flow control: sender won’t\noverwhelm receiver\n§conges<on control: throFle sender\nwhen network overloaded\n"
    "§connec<on-oriented: setup required\nbetween client and server processes\n§does not provide: Oming, minimum\n"
    "throughput guarantee, security\nUDP service:\n§unreliable data transfer\nbetween sending and receiving\nprocess\n"
    "§does not provide: reliability,\nflow control, congesOon\ncontrol, Oming, throughput\nguarantee, security, or\n"
    "connecOon setup.\nQ: why bother? Why\nis there a UDP?"
)
# Chapter_3 s.144, Chapter_2 s.16, Chapter_3 s.143
QUIC_HANDSHAKE = (
    "QUIC: Connec=on establishment\nTCP handshake\n(transport layer)\nTLS handshake\n(security)\nTCP (reliability, "
    "conges=on control\nstate) + TLS (authen=ca=on, crypto\nstate)\n§2 serial handshakes\ndata\nQUIC handshake\ndata\n"
    "QUIC: reliability, conges/on control,\nauthen/ca/on, crypto state\n§1 handshake"
)
SECURING_TCP = (
    "Securing TCP\nVanilla TCP & UDP sockets:\n§no encrypOon\n§cleartext passwords sent into socket\ntraverse Internet in "
    "cleartext (!)\nTransport Layer Security (TLS)\n§provides encrypted TCP connecOons\n§data integrity\n§end-point "
    "authenOcaOon\nTLS implemented in\napplica1on layer\n§apps use TLS libraries, that\nuse TCP in turn\n§cleartext sent "
    "into “socket”\ntraverse Internet encrypted\n§more: Chapter 8"
)
QUIC_INTRO = (
    "QUIC: Quick UDP Internet Connec=ons\nadopts approaches we’ve studied in this chapter for\nconnec8on establishment, "
    "error control, conges8on control\n§mul$ple applica$on-level “streams” mul$plexed over single QUIC\nconnec$on\n"
    "•separate reliable data transfer, security\n•common conges/on control\n•connection establishment: reliability, "
    "congestion control,\nauthentication, encryption, state established in one RTT"
)


def _evidence(*pages):
    return [{"id": f"s{i}", "text": text, "material_id": "m", "title": "Chapter", "location": {"page": page}}
            for i, (text, page) in enumerate(pages)]


# ── 1. zıt kutuplu kelime, özne slayt başlığında ───────────────────────────────────────────────

def test_connectionless_tcp_conflicts_with_the_tcp_service_bullet():
    r = classify("TCP is a connectionless protocol", _evidence((SERVICES, 14)), same_language=True)
    assert r["label"] == "CONFLICTS", r
    assert r["conflict"]["kind"] == "ANTONYM"
    assert r["sources"][0]["location"] == {"page": 14}
    assert "TCP service:" in r["sources"][0]["quote"] and "oriented" in r["sources"][0]["quote"]


def test_category_noun_is_not_needed_for_an_opposite_word():
    # "protocol" names the kind of thing; the claim is about TCP and its property
    assert antonym_conflict("TCP is a connectionless protocol", "Connection-oriented transport: TCP")["kind"] == "ANTONYM"
    assert antonym_conflict("TCP is a connectionless protocol", "Connectionless transport: UDP") is None


def test_damaged_ligature_with_angle_bracket_is_repaired():
    assert repair_ocr("connec<on-oriented", {"connection-oriented"}) == "connection-oriented"
    assert repair_ocr("if i<j then", {"connection"}) == "if i<j then"  # a real comparison stays


def test_the_true_statement_under_its_own_heading_is_not_a_conflict():
    r = classify("UDP is a connectionless protocol", _evidence((SERVICES, 14)), same_language=True)
    assert r["label"] != "CONFLICTS", r


def test_a_heading_about_another_subject_never_lends_its_subject():
    slide = "TCP vs UDP:\n§connection-oriented setup between client and server\n§connectionless: no setup"
    r = classify("TCP is a connectionless protocol", _evidence((slide, 3)), same_language=True)
    assert r["label"] != "CONFLICTS", r


# ── 2. ana kavramı kaynakta olmayan iddia ───────────────────────────────────────────────────────

def test_subject_of_an_english_claim():
    assert subject_words("Quantum cryptography makes TCP connections completely secure") == ["quantum", "cryptography"]
    assert subject_words("TCP is a connectionless protocol") == ["tcp"]
    assert subject_words("The modern TCP sender uses a congestion window") == ["tcp", "sender"]
    assert subject_words("Kuantum şifreleme TCP bağlantılarını güvenli hale getirir") == []  # only English is parsed


def test_claim_whose_subject_is_nowhere_in_the_sources_is_not_partly_found():
    pages = _evidence((QUIC_HANDSHAKE, 144), (SECURING_TCP, 16), (QUIC_INTRO, 143))
    r = classify("Quantum cryptography makes TCP connections completely secure", pages, same_language=True)
    assert r["label"] == "NOT_IN_SOURCE", r
    assert r.get("subject_missing") == ["quantum"]


def test_claim_whose_subject_is_in_the_sources_stays_partly_found():
    pages = _evidence((SECURING_TCP, 16))
    r = classify("TLS provides encrypted TCP connections for mobile browsers", pages, same_language=True)
    assert r["label"] == "PARTIAL", r


# Chapter_3 s.37
CHECKSUM = (
    "Internet checksum\nsender:\n§treat contents of UDP\nsegment (including UDP header\nfields and IP addresses) as\n"
    "sequence of 16-bit integers\n§checksum: addi$on (one’s\ncomplement sum) of segment\ncontent\n§checksum value put into\n"
    "UDP checksum field\nreceiver:\n§compute checksum of received\nsegment\n§check if computed checksum equals\n"
    "checksum field value:\n•not equal - error detected\n•equal - no error detected. But maybe\nerrors nonetheless? "
    "More later ….\nGoal: detect errors (i.e., flipped bits) in transmiPed segment"
)


def test_only_the_leading_subject_word_decides():
    # "Checksum işlemi" -> "Checksum operation": the concept (checksum) is there; "operation" is the
    # translation's word for "işlem" and does not make the claim absent
    r = classify("Checksum operation is used to detect errors in the sent segment", _evidence((CHECKSUM, 37)), same_language=True)
    assert r["label"] == "PARTIAL", r
