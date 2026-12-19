"""Start-up warm-up, so the first question does not wait for models to load.

The search embedding is run once; the local Ollama model is loaded and then pinged so it stays in memory
(Ollama unloads an idle model after five minutes). Only a model on this machine is touched: a ping never
leaves the computer and carries no text. Turn off with KNOT_WARMUP=false (it keeps the model's RAM busy).
"""

from __future__ import annotations

import logging
import os
import threading
import time
from urllib.parse import urlsplit

import httpx

log = logging.getLogger(__name__)

PING_SECONDS = 240  # below Ollama's five minute default, which every ordinary request restores
LOOPBACK = {"localhost", "127.0.0.1", "::1"}


def ollama_target(env=os.environ) -> tuple[str, str] | None:
    """(address, model) of the local model to keep loaded, or None."""
    url, model = env.get("UNIFIED_LLM_BASE_URL", "").strip(), env.get("UNIFIED_LLM_MODEL", "").strip()
    parts = urlsplit(url)
    if not model or parts.hostname not in LOOPBACK:
        return None
    return f"{parts.scheme}://{parts.netloc}/api/generate", model


def ping(address: str, model: str, post=httpx.post) -> bool:
    """Loads the model (no prompt, so nothing is generated). False when the server is not reachable or not Ollama."""
    try:
        return post(address, json={"model": model, "keep_alive": "10m"}, timeout=120.0).status_code == 200
    except httpx.HTTPError:
        return False


def _run(embedder, env) -> None:
    try:
        embedder.embed_query("warm-up")
    except Exception as exc:  # warm-up never stops the service
        log.warning("embedding warm-up failed: %s", type(exc).__name__)
    target = ollama_target(env)
    while target:
        if not ping(*target):
            log.info("local model warm-up: %s did not answer", target[0])
        time.sleep(PING_SECONDS)


def start(embedder, env=os.environ) -> threading.Thread | None:
    if env.get("KNOT_WARMUP", "true").strip().lower() in {"0", "false", "no", "off"}:
        return None
    thread = threading.Thread(target=_run, args=(embedder, env), name="knot-warmup", daemon=True)
    thread.start()
    return thread
