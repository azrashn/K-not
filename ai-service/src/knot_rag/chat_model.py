"""Which model writes the chat answers: the local one (default) or, when the team has approved it, a cloud one.

A cloud model needs LLM_ALLOW_EXTERNAL=true, CHAT_LLM_BASE_URL (https), CHAT_LLM_MODEL and UNIFIED_LLM_API_KEY.
The question and source excerpts then leave the computer; pictures never do. Everything else (quiz, summary,
cards, lesson video) keeps using the local model.
"""

from __future__ import annotations

import logging
import os
import time
from dataclasses import replace
from typing import NamedTuple
from urllib.parse import urlsplit

from knot_rag.generation.providers.base import ProviderError, ProviderRateLimitError, ProviderResponseError

log = logging.getLogger(__name__)
# After the cloud says "quota reached", it is left alone for this long.
PAUSE_SECONDS = 60
_paused_until = 0.0


class ChatModel(NamedTuple):
    url: str
    model: str
    api_key: str = ""
    external: bool = False
    effort: str = ""


def chat_model(env=os.environ) -> ChatModel:
    effort = env.get("UNIFIED_LLM_REASONING_EFFORT", "").strip()
    url, model = env.get("CHAT_LLM_BASE_URL", "").strip(), env.get("CHAT_LLM_MODEL", "").strip()
    key = env.get("UNIFIED_LLM_API_KEY", "").strip()
    approved = env.get("LLM_ALLOW_EXTERNAL", "").strip().lower() == "true"
    if approved and url and model and key and urlsplit(url).scheme == "https":
        return ChatModel(url, model, key, True, effort or "low")
    # Not approved or not complete: nothing leaves the computer.
    return ChatModel(env.get("UNIFIED_LLM_BASE_URL", ""), env.get("UNIFIED_LLM_MODEL", ""), effort=effort)


class CloudFirst:
    """Asks the cloud model; on quota, network or key trouble the local model answers instead."""

    def __init__(self, cloud, local=None, clock=time.monotonic):
        self._cloud, self._local, self._clock = cloud, local, clock

    @property
    def name(self) -> str:
        return self._cloud.name

    @property
    def model(self) -> str:
        return self._cloud.model

    def complete(self, request):
        global _paused_until
        if self._local is not None and self._clock() < _paused_until:
            return self._local.complete(request)
        try:
            return self._cloud.complete(request)
        except ProviderResponseError:
            raise  # the model answered badly; the caller already handles that
        except ProviderError as exc:
            if self._local is None:
                raise
            if isinstance(exc, ProviderRateLimitError):
                _paused_until = self._clock() + PAUSE_SECONDS
            log.warning("cloud model failed (%s), answering locally", type(exc).__name__)
            return self._local.complete(replace(request, on_text=request.on_text))
