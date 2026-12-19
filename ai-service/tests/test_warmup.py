import httpx

from knot_rag import warmup


def test_only_a_model_on_this_machine_is_pinged():
    local = {"UNIFIED_LLM_BASE_URL": "http://127.0.0.1:11434/v1", "UNIFIED_LLM_MODEL": "m"}
    assert warmup.ollama_target(local) == ("http://127.0.0.1:11434/api/generate", "m")
    assert warmup.ollama_target({**local, "UNIFIED_LLM_BASE_URL": "https://api.example.com/v1"}) is None
    assert warmup.ollama_target({}) is None


def test_ping_sends_no_text_and_survives_a_missing_server():
    sent = []

    def post(address, json, timeout):
        sent.append(json)
        return httpx.Response(200)

    assert warmup.ping("http://x/api/generate", "m", post)
    assert sent == [{"model": "m", "keep_alive": "10m"}]

    def down(*_a, **_k):
        raise httpx.ConnectError("no")

    assert not warmup.ping("http://x/api/generate", "m", down)


def test_it_can_be_switched_off():
    assert warmup.start(None, {"KNOT_WARMUP": "false"}) is None
