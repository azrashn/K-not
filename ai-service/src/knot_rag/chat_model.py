"""Which model writes the chat answers: the local one (default) or, when the team has approved it, a cloud one.

A cloud model needs LLM_ALLOW_EXTERNAL=true, CHAT_LLM_BASE_URL (https), CHAT_LLM_MODEL and UNIFIED_LLM_API_KEY.
The question and source excerpts then leave the computer; pictures never do. Everything else (quiz, summary,
cards, lesson video) keeps using the local model.
"""

from __future__ import annotations

import os
from typing import NamedTuple
from urllib.parse import urlsplit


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
