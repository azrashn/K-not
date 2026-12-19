"""Provider-independent LLM interface and error classification."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from typing import Protocol


@dataclass(frozen=True)
class LLMRequest:
    system: str
    user: str
    temperature: float = 0.0
    max_output_tokens: int = 1200
    json_mode: bool = True
    timeout_seconds: float = 30.0
    top_p: float | None = None
    presence_penalty: float | None = None
    frequency_penalty: float | None = None
    images: tuple[
        str, ...
    ] = ()  # Internal, bounded data URLs; no remote image fetches.
    response_schema: dict | None = None
    # Set: the answer is streamed and this gets the text written so far.
    on_text: Callable[[str], None] | None = None


@dataclass(frozen=True)
class LLMResponse:
    text: str
    finish_reason: str | None = None
    # Token usage as reported by the provider (None when unknown); used for spend accounting.
    input_tokens: int | None = None
    output_tokens: int | None = None


class ProviderError(Exception):
    """Base for provider failures. `retryable` says whether a new attempt could help."""

    retryable = False


class ProviderTimeoutError(ProviderError):
    retryable = True


class ProviderUnavailableError(ProviderError):
    retryable = True


class ProviderRateLimitError(ProviderError):
    retryable = True


class ProviderAuthError(ProviderError):
    pass


class ProviderResponseError(ProviderError):
    """The provider answered, but not with usable content (empty, refused, truncated)."""


class ProviderTruncatedError(ProviderResponseError):
    """The output hit the max-token limit (finish_reason "length"). Keeps the usage it reported,
    so callers can log how far the model got."""

    def __init__(self, message: str, *, finish_reason: str | None = "length",
                 output_tokens: int | None = None, max_tokens: int | None = None):
        super().__init__(message)
        self.finish_reason = finish_reason
        self.output_tokens = output_tokens
        self.max_tokens = max_tokens


class LLMProvider(Protocol):
    @property
    def name(self) -> str: ...

    @property
    def model(self) -> str: ...

    def complete(self, request: LLMRequest) -> LLMResponse: ...
