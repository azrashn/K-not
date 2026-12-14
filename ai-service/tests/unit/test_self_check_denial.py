"""A source that says the opposite explicitly, with real slide text."""

from knot_rag.self_check_denial import compounds, explicit_conflict

SERVICES = """Internet transport protocols services
TCP service:
§reliable transport between sending
and receiving process
§flow control: sender won't
overwhelm receiver
§does not provide: timing, minimum
throughput guarantee, security
UDP service:
§unreliable data transfer
§does not provide: reliability, flow control, congestion control, timing"""
SECURING = """Securing TCP
Vanilla TCP & UDP sockets:
§no encryption
§cleartext passwords sent into socket"""
SOCKETS = """Socket programming with UDP
UDP: no connection between client and server:
§no handshaking before sending data"""
HANDSHAKE = """TCP 3-way handshake
choose init seq num, x
send TCP SYN msg"""
TWO_WAY = """Agreeing to establish a connection
2-way handshake:
Q: will 2-way handshake always work in network?"""


def run(claim, *texts):
    return explicit_conflict(claim, [{"id": str(i), "text": t} for i, t in enumerate(texts)])


def test_listed_as_missing_for_the_same_protocol():
    conflict, quote, evidence = run("TCP provides security", SERVICES)
    assert conflict["kind"] == "NEGATION" and "security" in quote and evidence["id"] == "0"
    assert run("TCP provides encryption", SECURING)[1] == "Vanilla TCP & UDP sockets: no encryption"
    assert run("UDP provides flow control", SERVICES)[0]["kind"] == "NEGATION"


def test_another_protocols_list_is_not_a_denial():
    assert run("TCP provides flow control", SERVICES) is None
    assert run("TCP provides congestion control", SERVICES) is None
    assert run("UDP provides security", SERVICES) is None


def test_claims_that_agree_with_the_denial_are_left_alone():
    assert run("UDP is connectionless", SOCKETS) is None
    assert run("TCP does not provide security", SERVICES) is None
    assert run("TCP and UDP provide security", SERVICES) is None


def test_other_count_of_the_same_named_thing():
    conflict, quote, _ = run("TCP uses a two-way handshake", TWO_WAY, HANDSHAKE)
    assert conflict == {"kind": "NUMBER", "claim": ["2"], "source": ["3"]}
    assert quote == "TCP 3-way handshake"
    assert run("TCP uses a three-way handshake", HANDSHAKE) is None
    assert run("The protocol uses a 2-way handshake", HANDSHAKE) is None


def test_counted_compounds_read_both_languages():
    assert compounds("üç yollu el sıkışma") == compounds("three-way handshake") == {"3-way"}
    assert compounds("3 duplicate ACKs") == set()
