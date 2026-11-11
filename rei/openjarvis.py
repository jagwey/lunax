"""Local OpenJarvis as a Cowork model backend. Pure Python (no Qt); talks only to loopback.

OpenJarvis serves an OpenAI-compatible API (`/v1/chat/completions`, `/health`).
`openjarvis_llm` returns the same `llm(system, contents) -> str` callable as `cowork.gemini_llm`.
"""
from __future__ import annotations

import json
import urllib.request
from urllib.parse import urlparse

DEFAULT_URL = "http://127.0.0.1:8000"
DEFAULT_MODEL = "qwen3:8b"
_LOOPBACK = {"127.0.0.1", "localhost", "::1"}


def _check_local(base_url: str) -> str:
    # The agent sends mail/Drive text to this server, so refuse anything that is not this machine.
    if urlparse(base_url).hostname not in _LOOPBACK:
        raise ValueError("OpenJarvis adresi yalnızca bu bilgisayar (127.0.0.1) olabilir.")
    return base_url.rstrip("/")


def is_up(base_url: str = DEFAULT_URL, *, urlopen=urllib.request.urlopen, timeout: float = 5) -> bool:
    base_url = _check_local(base_url)
    try:
        with urlopen(base_url + "/health", timeout=timeout) as resp:
            return json.loads(resp.read().decode("utf-8")).get("status") == "ok"
    except (OSError, ValueError):
        return False


def to_messages(system: str, contents: list) -> list[dict]:
    """Gemini-style contents (role user/model, parts[].text) -> OpenAI chat messages."""
    messages = [{"role": "system", "content": system}]
    for item in contents:
        text = "".join(p.get("text", "") for p in item.get("parts", []))
        messages.append({"role": "assistant" if item.get("role") == "model" else "user", "content": text})
    return messages


def openjarvis_llm(base_url: str = DEFAULT_URL, model: str = DEFAULT_MODEL, *,
                   urlopen=urllib.request.urlopen, timeout: int = 180):
    base_url = _check_local(base_url)

    def call(system: str, contents: list) -> str:
        body = json.dumps({"model": model, "messages": to_messages(system, contents),
                           "temperature": 0.2, "stream": False}).encode()
        req = urllib.request.Request(base_url + "/v1/chat/completions", data=body, method="POST",
                                     headers={"Content-Type": "application/json"})
        with urlopen(req, timeout=timeout) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        try:
            text = data["choices"][0]["message"]["content"]
        except (KeyError, IndexError, TypeError):
            text = ""
        if not text:
            raise RuntimeError("OpenJarvis boş yanıt döndürdü.")
        return text
    return call
