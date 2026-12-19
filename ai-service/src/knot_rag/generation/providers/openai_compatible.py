"""Adapter for any OpenAI-compatible `/chat/completions` endpoint: OpenAI, Azure-style
gateways, OpenRouter, Groq, vLLM, LM Studio, or a free local Ollama (`/v1`). The vendor is
chosen purely by configuration (`LLM_BASE_URL`, `LLM_MODEL`, `LLM_API_KEY`)."""

from __future__ import annotations

import json
import re

import httpx

from knot_rag.generation.providers.base import (
    LLMRequest,
    LLMResponse,
    ProviderAuthError,
    ProviderError,
    ProviderRateLimitError,
    ProviderResponseError,
    ProviderTimeoutError,
    ProviderTruncatedError,
    ProviderUnavailableError,
)


class OpenAICompatibleProvider:
    def __init__(
        self,
        base_url: str,
        model: str,
        api_key: str = "",
        client: httpx.Client | None = None,
        reasoning_effort: str = "",
        extra_tokens: int = 0,
    ):
        # Room for a reasoning model's thinking, which counts against max_tokens.
        self._extra_tokens = extra_tokens
        # Only for reasoning models (e.g. gpt-oss): "low" answers sooner. Empty sends nothing.
        self._reasoning_effort = reasoning_effort
        if not base_url or not model:
            raise ValueError(
                "OpenAI-compatible provider requires LLM_BASE_URL and LLM_MODEL"
            )
        self._url = base_url.rstrip("/") + "/chat/completions"
        self._model = model
        self._api_key = api_key
        self._client = client or httpx.Client()

    @property
    def name(self) -> str:
        return "openai_compatible"

    @property
    def model(self) -> str:
        return self._model

    def _stream(self, body, headers, request):
        """Same answer as a plain call, read piece by piece; an error response comes back unchanged."""
        text, finish, usage = "", None, None
        with self._client.stream(
            "POST", self._url, json={**body, "stream": True}, headers=headers, timeout=request.timeout_seconds
        ) as resp:
            if resp.status_code != 200:
                resp.read()
                return resp
            for line in resp.iter_lines():
                if not line.startswith("data:") or line[5:].strip() == "[DONE]":
                    continue
                try:
                    data = json.loads(line[5:])
                    choice = data["choices"][0]
                    piece = (choice.get("delta") or {}).get("content") or ""
                except (ValueError, KeyError, IndexError, TypeError, AttributeError) as exc:
                    raise ProviderResponseError("unexpected provider response shape") from exc
                finish = choice.get("finish_reason") or finish
                usage = data.get("usage") or usage
                if piece:
                    text += piece
                    request.on_text(text)
        answer = {"choices": [{"message": {"content": text}, "finish_reason": finish}], "usage": usage}
        return httpx.Response(200, json=answer)

    def _send(self, body, headers, request):
        try:
            if request.on_text:
                return self._stream(body, headers, request)
            return self._client.post(
                self._url, json=body, headers=headers, timeout=request.timeout_seconds
            )
        except httpx.TimeoutException as exc:
            raise ProviderTimeoutError("provider timed out") from exc
        except httpx.TransportError as exc:
            raise ProviderUnavailableError(f"provider unreachable ({type(exc).__name__})") from exc

    @staticmethod
    def _detail(resp) -> str:
        """Short reason from the server (Ollama answers {"error": "..."}), for diagnosis. Never the request."""
        try:
            body = resp.json()
            msg = body.get("error") if isinstance(body, dict) else None
            if isinstance(msg, dict):
                msg = msg.get("message")
        except ValueError:
            msg = None
        text = str(msg or resp.text or "").replace("\n", " ").strip()
        return text[:200]

    def complete(self, request: LLMRequest) -> LLMResponse:
        body: dict = {
            "model": self._model,
            "messages": [
                {"role": "system", "content": request.system},
                {"role": "user", "content": request.user},
            ],
            "temperature": request.temperature,
            "max_tokens": request.max_output_tokens + self._extra_tokens,
        }
        if request.images:
            if len(request.images) > 1 or any(
                len(i) > 8_000_000
                or not re.fullmatch(r"data:image/(png|jpeg);base64,[A-Za-z0-9+/=]+", i)
                for i in request.images
            ):
                raise ProviderError("Invalid local image input")
            body["messages"][1]["content"] = [
                {"type": "text", "text": request.user},
                *[
                    {"type": "image_url", "image_url": {"url": i}}
                    for i in request.images
                ],
            ]
        if request.json_mode:
            body["response_format"] = {"type": "json_object"}
        if request.response_schema is not None:
            body["response_format"] = {
                "type": "json_schema",
                "json_schema": {
                    "name": "knot_response",
                    "strict": True,
                    "schema": request.response_schema,
                },
            }
        if request.top_p is not None:
            body["top_p"] = request.top_p
        if request.presence_penalty is not None:
            body["presence_penalty"] = request.presence_penalty
        if request.frequency_penalty is not None:
            body["frequency_penalty"] = request.frequency_penalty
        if self._reasoning_effort:
            body["reasoning_effort"] = self._reasoning_effort
        headers = {"Content-Type": "application/json"}
        if self._api_key:
            headers["Authorization"] = f"Bearer {self._api_key}"
        resp = self._send(body, headers, request)
        # Some local servers (older Ollama / llama.cpp builds) cannot build a grammar from a strict JSON
        # schema and answer 400/422/500/501. The output is validated semantically by the caller anyway,
        # so retry once with plain JSON mode instead of failing the whole request.
        if request.response_schema is not None and resp.status_code in (400, 422, 500, 501):
            body = {**body, "response_format": {"type": "json_object"}}
            resp = self._send(body, headers, request)

        if resp.status_code in (401, 403):
            raise ProviderAuthError(
                f"provider rejected credentials ({resp.status_code})"
            )
        if resp.status_code == 429:
            raise ProviderRateLimitError("provider rate limit")
        if resp.status_code >= 500:
            detail = self._detail(resp)
            raise ProviderUnavailableError(f"provider error {resp.status_code}" + (f": {detail}" if detail else ""))
        if resp.status_code >= 400:
            detail = self._detail(resp)
            raise ProviderError(f"provider rejected request ({resp.status_code})" + (f": {detail}" if detail else ""))
        try:
            data = resp.json()
            choice = data["choices"][0]
            text = choice["message"]["content"] or ""
        except (ValueError, KeyError, IndexError, TypeError) as exc:
            raise ProviderResponseError("unexpected provider response shape") from exc
        finish = choice.get("finish_reason")
        usage = data.get("usage") if isinstance(data, dict) else None
        usage = usage if isinstance(usage, dict) else {}
        if finish == "length":
            completion = usage.get("completion_tokens")
            raise ProviderTruncatedError(
                "provider output truncated (max tokens)",
                finish_reason=finish,
                output_tokens=completion if isinstance(completion, int) else None,
                max_tokens=request.max_output_tokens,
            )
        if not text.strip():
            raise ProviderResponseError("empty provider output")
        return LLMResponse(
            text=text,
            finish_reason=finish,
            input_tokens=(
                usage.get("prompt_tokens")
                if isinstance(usage.get("prompt_tokens"), int)
                else None
            ),
            output_tokens=(
                usage.get("completion_tokens")
                if isinstance(usage.get("completion_tokens"), int)
                else None
            ),
        )
