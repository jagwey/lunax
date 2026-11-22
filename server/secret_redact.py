"""Che bí mật (API key, token bot, JWT, mật khẩu trong chuỗi kết nối) trước khi chữ rời máy chủ.

Tách khỏi main.py ở 0.256.0 để terminal của engine API (`coding_terminal`) dùng chung đúng một
bộ mẫu với nhật ký hội thoại: hai bản sao của cùng một danh sách regex là hai danh sách sẽ lệch
nhau ở lần thêm nhà cung cấp mới đầu tiên. Không import main (main import module này).
"""
from __future__ import annotations

import re

# Redaction patterns - port subset từ hermes-agent/agent/redact.py.
# Bảo vệ log_conversation() khỏi việc ghi vĩnh viễn API key / Telegram bot token /
# JWT vào brain/memory/conversations/*.md khi user vô tình paste vào chat
# (file này thường bị commit lên git → leak vĩnh viễn).
_SECRET_PREFIX_RE = re.compile(
    r"(?<![A-Za-z0-9_-])("
    r"sk-[A-Za-z0-9_-]{10,}"             # OpenAI / Anthropic (sk-ant) / OpenRouter (sk-or)
    r"|xai-[A-Za-z0-9]{20,}"             # xAI Grok
    r"|gsk_[A-Za-z0-9]{10,}"             # Groq
    r"|ghp_[A-Za-z0-9]{10,}"             # GitHub PAT classic
    r"|gho_[A-Za-z0-9]{10,}"             # GitHub OAuth
    r"|github_pat_[A-Za-z0-9_]{10,}"     # GitHub PAT fine-grained
    r"|AIza[A-Za-z0-9_-]{30,}"           # Google API key
    r"|GOCSPX-[A-Za-z0-9_-]{10,}"        # Google OAuth client secret
    r"|hf_[A-Za-z0-9]{10,}"              # HuggingFace
    r"|tvly-[A-Za-z0-9]{10,}"            # Tavily
    r"|lnx_[A-Za-z0-9_-]{10,}"           # Lunax API token
    r"|jvs_[A-Za-z0-9_-]{10,}"           # Legacy API token
    r"|xoxb-[A-Za-z0-9-]{10,}"           # Slack bot token
    r"|xapp-[A-Za-z0-9-]{10,}"           # Slack app-level token
    r"|AKIA[0-9A-Z]{16}"                 # AWS Access Key ID
    r")(?![A-Za-z0-9_-])"
)
_SECRET_PREFIX_HINTS = (
    "sk-", "xai-", "gsk_", "ghp_", "gho_", "github_pat_", "AIza", "GOCSPX-",
    "hf_", "tvly-", "lnx_", "jvs_", "xoxb-", "xapp-", "AKIA",
)
_PEM_PRIVATE_KEY_RE = re.compile(
    r"-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----"
)
_PEM_PRIVATE_KEY_TRUNC_RE = re.compile(
    r"-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*$"
)
_JWT_RE = re.compile(r"eyJ[A-Za-z0-9_-]{10,}(?:\.[A-Za-z0-9_=-]{4,}){0,2}")
_TELEGRAM_BOT_RE = re.compile(r"(bot)?(\d{8,}):([-A-Za-z0-9_]{30,})")
_AUTH_HEADER_RE = re.compile(r"(authorization\s*:\s*)([A-Za-z][\w.+-]*\s+)?(\S+)", re.IGNORECASE)
_TOKEN_HEADER_RE = re.compile(r"(x-(?:rei|lunax)-token\s*:\s*)(\S+)", re.IGNORECASE)
_COOKIE_HEADER_RE = re.compile(r"\b(cookie\s*:\s*)([^\r\n]+)", re.IGNORECASE)
_QUERY_TOKEN_RE = re.compile(r"\b((?:rei|lunax)_token\s*=\s*)([^&\s;\"'<>]+)", re.IGNORECASE)
_DB_CONN_RE = re.compile(
    r"((?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|amqp)://[^:\s]+:)([^@\s]+)(@)",
    re.IGNORECASE,
)


def _mask_secret(token: str) -> str:
    """head6...tail4 nếu đủ dài, ngược lại '***' để không leak token ngắn."""
    if not token or len(token) < 18:
        return "***"
    return f"{token[:6]}...{token[-4:]}"


def redact_secrets(text: str) -> str:
    """Mask API key / Telegram token / JWT / DB password / PEM / headers trước khi ghi log.

    Cheap substring pre-check trước mỗi regex để không phí cycle trên dòng
    text bình thường (pattern Hermes - ~3x faster trên log thông thường).
    """
    if not text or not isinstance(text, str):
        return text
    if "PRIVATE KEY-----" in text:
        text = _PEM_PRIVATE_KEY_RE.sub("[REDACTED PRIVATE KEY]", text)
        if "PRIVATE KEY-----" in text:
            text = _PEM_PRIVATE_KEY_TRUNC_RE.sub("[REDACTED PRIVATE KEY]", text)
    if "eyJ" in text:
        text = _JWT_RE.sub(lambda m: _mask_secret(m.group(0)), text)
    if any(s in text for s in _SECRET_PREFIX_HINTS):
        text = _SECRET_PREFIX_RE.sub(lambda m: _mask_secret(m.group(1)), text)
    if ":" in text:
        def _redact_tg(m):
            prefix = m.group(1) or ""
            digits = m.group(2)
            return f"{prefix}{digits}:***"
        text = _TELEGRAM_BOT_RE.sub(_redact_tg, text)
    low = text.lower()
    if "authorization" in low:
        text = _AUTH_HEADER_RE.sub(
            lambda m: m.group(1) + (m.group(2) or "") + _mask_secret(m.group(3)),
            text,
        )
    if "x-rei-token" in low or "x-lunax-token" in low:
        text = _TOKEN_HEADER_RE.sub(
            lambda m: m.group(1) + _mask_secret(m.group(2)),
            text,
        )
    if "cookie:" in low or "cookie :" in low:
        text = _COOKIE_HEADER_RE.sub(r"\1***", text)
    if "rei_token" in low or "lunax_token" in low:
        text = _QUERY_TOKEN_RE.sub(r"\1***", text)
    if "://" in text:
        text = _DB_CONN_RE.sub(lambda m: f"{m.group(1)}***{m.group(3)}", text)
    return text
