"""Keep spoken TTS text and sensitive query params out of the default HTTP access log."""
from __future__ import annotations

import logging
import re
from urllib.parse import unquote

_SENSITIVE_QUERY_KEYS = frozenset({
    "token",
    "rei_token",
    "lunax_token",
    "code",
    "secret",
    "access_token",
    "refresh_token",
    "api_key",
    "apikey",
    "password",
    "jwt",
})

_INLINE_QUERY_PARAM_RE = re.compile(
    r"([?&])((?:rei_token|lunax_token|access_token|refresh_token|api_key|apikey|token|code|secret|password|jwt)=)([^&\s\"'#]+)",
    re.IGNORECASE,
)


def redact_target(target: str) -> str:
    """Strip /tts query string entirely and redact sensitive query params on all other routes."""
    if not isinstance(target, str) or "?" not in target:
        return target
    path, _, rest = target.partition("?")
    if path == "/tts":
        return "/tts"
    query, sep_frag, frag = rest.partition("#")
    parts = []
    changed = False
    for seg in query.split("&"):
        if "=" in seg:
            k, _, _v = seg.partition("=")
            if unquote(k).strip().lower() in _SENSITIVE_QUERY_KEYS:
                parts.append(f"{k}=***")
                changed = True
                continue
        parts.append(seg)
    if not changed:
        return target
    rebuilt = f"{path}?{'&'.join(parts)}"
    if sep_frag:
        rebuilt += f"#{frag}"
    return rebuilt


class VoiceAccessFilter(logging.Filter):
    def filter(self, record):
        # Uvicorn access records: client, method, path with query, HTTP version, status.
        if isinstance(record.args, tuple) and len(record.args) == 5:
            client, method, target, version, status = record.args
            if isinstance(target, str) and "?" in target:
                redacted = redact_target(target)
                if redacted != target:
                    record.args = (client, method, redacted, version, status)
        elif not record.args and isinstance(record.msg, str) and "?" in record.msg:
            record.msg = _INLINE_QUERY_PARAM_RE.sub(r"\1\2***", record.msg)
        return True


def install():
    logger = logging.getLogger("uvicorn.access")
    if not any(isinstance(f, VoiceAccessFilter) for f in logger.filters):
        logger.addFilter(VoiceAccessFilter())
