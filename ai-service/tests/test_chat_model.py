from knot_rag.chat_model import chat_model

LOCAL = {"UNIFIED_LLM_BASE_URL": "http://127.0.0.1:11434/v1", "UNIFIED_LLM_MODEL": "local"}
CLOUD = {**LOCAL, "CHAT_LLM_BASE_URL": "https://api.groq.com/openai/v1", "CHAT_LLM_MODEL": "cloud",
         "UNIFIED_LLM_API_KEY": "k", "LLM_ALLOW_EXTERNAL": "true"}


def test_a_cloud_model_is_used_only_with_approval_key_and_https():
    assert chat_model(CLOUD) == ("https://api.groq.com/openai/v1", "cloud", "k", True, "low")
    for missing in ({"LLM_ALLOW_EXTERNAL": "false"}, {"UNIFIED_LLM_API_KEY": ""}, {"CHAT_LLM_BASE_URL": "http://x/v1"}):
        chosen = chat_model({**CLOUD, **missing})
        assert (chosen.url, chosen.model, chosen.api_key, chosen.external) == (LOCAL["UNIFIED_LLM_BASE_URL"], "local", "", False)
