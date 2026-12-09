"""Gemini'nin OpenAI uyumlu uç noktası (…/v1beta/openai/) mevcut `openai_compatible` sağlayıcıyla.

Sahte (mock) taşıma kullanılır: gerçek ağ çağrısı ve gerçek anahtar yoktur. Bu testler yalnızca
bizim tarafımızın istek biçimini ve yanıt/hata ayrıştırmasını doğrular. Gemini'nin hangi parametreleri
kabul ettiği (json_object, json_schema, penalty alanları) resmî sayfada yazmıyor; onu ancak kullanıcı
kendi anahtarıyla yaptığı bir gerçek çağrı gösterir (docs/gemini-secenegi.md).
"""

import json

import httpx
import pytest

from knot_rag.config import LLMSettings
from knot_rag.generation.providers.base import ProviderTruncatedError
from knot_rag.generation.providers import (
    BudgetGuardProvider,
    ExternalCallsNotApproved,
    LLMRequest,
    OpenAICompatibleProvider,
    ProviderError,
    build_provider,
)

GEMINI = "https://generativelanguage.googleapis.com/v1beta/openai/"
FAKE_KEY = "test-placeholder-not-a-real-key"
REQ = LLMRequest(system="sys", user="usr", timeout_seconds=1.0)


def provider(handler, base=GEMINI):
    return OpenAICompatibleProvider(base, "gemini-test", FAKE_KEY, client=httpx.Client(transport=httpx.MockTransport(handler)))


@pytest.mark.parametrize("base", [GEMINI, GEMINI.rstrip("/")])
def test_url_and_bearer_header_match_the_documented_rest_form(base):
    seen = {}

    def h(req):
        seen["url"] = str(req.url)
        seen["auth"] = req.headers["authorization"]
        seen["body"] = json.loads(req.content)
        return httpx.Response(200, json={"choices": [{"message": {"content": "{}"}, "finish_reason": "stop"}]})

    provider(h, base).complete(REQ)
    assert seen["url"] == GEMINI + "chat/completions"
    assert seen["auth"] == f"Bearer {FAKE_KEY}"
    assert seen["body"]["model"] == "gemini-test"
    assert seen["body"]["messages"][0] == {"role": "system", "content": "sys"}


def test_a_gemini_shaped_response_with_extra_fields_is_parsed():
    body = {
        "object": "chat.completion", "model": "gemini-test",
        "choices": [{"index": 0, "finish_reason": "stop", "message": {"role": "assistant", "content": "merhaba", "extra": 1}}],
        "usage": {"prompt_tokens": 11, "completion_tokens": 3, "total_tokens": 14},
    }
    r = provider(lambda req: httpx.Response(200, json=body)).complete(REQ)
    assert (r.text, r.input_tokens, r.output_tokens) == ("merhaba", 11, 3)


def test_an_error_body_shaped_as_a_list_does_not_crash_the_adapter():
    # Google bazı hatalarda gövdeyi nesne yerine liste olarak döndürür.
    err = [{"error": {"code": 400, "message": "Invalid JSON payload", "status": "INVALID_ARGUMENT"}}]
    with pytest.raises(ProviderError) as e:
        provider(lambda req: httpx.Response(400, json=err)).complete(REQ)
    assert "400" in str(e.value)
    assert FAKE_KEY not in str(e.value)


def test_thinking_that_uses_the_whole_token_budget_is_reported_as_truncated():
    # Düşünme (reasoning) belirteçleri çıktı sınırını yerse içerik boş, finish_reason "length" gelir.
    body = {"choices": [{"message": {"content": None}, "finish_reason": "length"}], "usage": {"completion_tokens": 1200}}
    with pytest.raises(ProviderTruncatedError):
        provider(lambda req: httpx.Response(200, json=body)).complete(REQ)


def gemini_settings(**kw):
    base = dict(provider="openai_compatible", model="gemini-test", base_url=GEMINI, api_key=FAKE_KEY)
    return LLMSettings(**{**base, **kw})


def test_default_policy_refuses_gemini_until_all_four_settings_are_given():
    with pytest.raises(ExternalCallsNotApproved):
        build_provider(gemini_settings())
    for partial in (dict(allow_external=True), dict(allow_external=True, budget_usd=1.0), dict(budget_usd=1.0, price_input_per_mtok=0.1, price_output_per_mtok=0.4)):
        with pytest.raises(ExternalCallsNotApproved):
            build_provider(gemini_settings(**partial))


def test_with_all_four_settings_gemini_is_wrapped_in_the_budget_guard():
    p = build_provider(gemini_settings(allow_external=True, budget_usd=1.0, price_input_per_mtok=0.1, price_output_per_mtok=0.4))
    assert isinstance(p, BudgetGuardProvider)
