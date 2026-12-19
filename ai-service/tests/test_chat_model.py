from knot_rag.chat_model import chat_model

LOCAL = {"UNIFIED_LLM_BASE_URL": "http://127.0.0.1:11434/v1", "UNIFIED_LLM_MODEL": "local"}
CLOUD = {**LOCAL, "CHAT_LLM_BASE_URL": "https://api.groq.com/openai/v1", "CHAT_LLM_MODEL": "cloud",
         "UNIFIED_LLM_API_KEY": "k", "LLM_ALLOW_EXTERNAL": "true"}


def test_a_cloud_model_is_used_only_with_approval_key_and_https():
    assert chat_model(CLOUD) == ("https://api.groq.com/openai/v1", "cloud", "k", True, "low")
    for missing in ({"LLM_ALLOW_EXTERNAL": "false"}, {"UNIFIED_LLM_API_KEY": ""}, {"CHAT_LLM_BASE_URL": "http://x/v1"}):
        chosen = chat_model({**CLOUD, **missing})
        assert (chosen.url, chosen.model, chosen.api_key, chosen.external) == (LOCAL["UNIFIED_LLM_BASE_URL"], "local", "", False)


def test_the_local_model_answers_when_the_cloud_cannot(monkeypatch):
    from knot_rag import chat_model as cm
    from knot_rag.generation.providers.base import LLMRequest, ProviderRateLimitError, ProviderResponseError

    class Fake:
        name = model = "f"

        def __init__(self, result):
            self.result, self.calls = result, 0

        def complete(self, request):
            self.calls += 1
            if isinstance(self.result, Exception):
                raise self.result
            return self.result

    monkeypatch.setattr(cm, "_paused_until", 0.0)
    request = LLMRequest(system="s", user="u")
    cloud, local = Fake(ProviderRateLimitError("429")), Fake("local")
    both = cm.CloudFirst(cloud, local, clock=lambda: 100.0)
    assert both.complete(request) == "local" and both.complete(request) == "local"
    assert cloud.calls == 1  # paused after the quota answer
    monkeypatch.setattr(cm, "_paused_until", 0.0)
    bad = cm.CloudFirst(Fake(ProviderResponseError("bad")), local)
    try:
        bad.complete(request)
    except ProviderResponseError:
        pass
    else:
        raise AssertionError("a bad answer is not hidden by the local model")
