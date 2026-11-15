"""Localhost and LAN gate, plus the Rei API token.

Public internet addresses are rejected unless REI_EXPOSE_PUBLIC=1.
The token lives in REI_TOKEN or ~/.rei/token. Loopback may read it
from GET /rei/token so the browser on this PC can talk to the API.
A page on another origin cannot read that response (no CORS).
"""
from __future__ import annotations

import ipaddress
import os
import secrets
from pathlib import Path
from urllib.parse import unquote

_TOKEN: str | None = None


def token_path() -> Path:
    override = os.environ.get("REI_TOKEN_FILE", "").strip()
    if override:
        return Path(override)
    return Path.home() / ".rei" / "token"


def token() -> str:
    global _TOKEN
    if _TOKEN:
        return _TOKEN
    env = os.environ.get("REI_TOKEN", "").strip()
    if env:
        _TOKEN = env
        return _TOKEN
    path = token_path()
    try:
        if path.is_file():
            found = path.read_text(encoding="utf-8").strip()
            if found:
                _TOKEN = found
                return _TOKEN
    except OSError:
        pass
    generated = secrets.token_urlsafe(24)
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(generated, encoding="utf-8")
    except OSError:
        pass
    _TOKEN = generated
    return _TOKEN


def reset_token_cache() -> None:
    global _TOKEN
    _TOKEN = None


def client_allowed(ip: str, expose_public: bool | None = None) -> bool:
    if expose_public is None:
        expose_public = os.environ.get("REI_EXPOSE_PUBLIC", "") == "1"
    if expose_public:
        return True
    host = (ip or "").strip().lower()
    if host in ("", "testclient", "localhost"):
        return True
    if host.startswith("::ffff:"):
        host = host.split("::ffff:", 1)[1]
    try:
        addr = ipaddress.ip_address(host)
    except ValueError:
        return False
    return bool(addr.is_loopback or addr.is_private or addr.is_link_local)


def is_loopback(ip: str) -> bool:
    host = (ip or "").strip().lower()
    if host in ("testclient", "localhost", ""):
        return True
    if host.startswith("::ffff:"):
        host = host.split("::ffff:", 1)[1]
    try:
        return bool(ipaddress.ip_address(host).is_loopback)
    except ValueError:
        return False


def presented_token(headers, query: str = "") -> str:
    headers = headers or {}

    def one(name: str) -> str:
        if hasattr(headers, "get"):
            value = headers.get(name) or headers.get(name.lower()) or ""
        else:
            value = ""
        return str(value).strip()

    auth = one("authorization")
    if auth.lower().startswith("bearer "):
        return auth[7:].strip()
    direct = one("x-rei-token")
    if direct:
        return direct
    cookie = one("cookie")
    for part in cookie.split(";"):
        part = part.strip()
        if part.startswith("rei_token="):
            return part.split("=", 1)[1].strip()
    if query:
        for part in query.split("&"):
            if part.startswith("rei_token="):
                return unquote(part.split("=", 1)[1])
    return ""


def token_ok(headers, query: str = "") -> bool:
    got = presented_token(headers, query)
    return bool(got) and secrets.compare_digest(got, token())

def companion_request_allowed(path: str, headers, ip: str) -> bool:
    """Pairing credentials authenticate only the companion API, never the dashboard."""
    endpoints = {"/rei/health", "/rei/state", "/rei/metrics", "/rei/devices", "/rei/estop",
                 "/rei/focus", "/rei/privacy/mute", "/rei/wake", "/rei/pc", "/rei/phone",
                 "/rei/assistant/profile", "/rei/assistant/hear", "/rei/assistant/notifications",
                 "/jobs", "/status"}
    device_command = path.startswith("/rei/devices/") and path.endswith("/command")
    companion_prefix = path.startswith(("/jobs/", "/approvals/", "/phone/results/"))
    return (path in endpoints or device_command or companion_prefix) and client_allowed(ip) and token_ok(headers)
