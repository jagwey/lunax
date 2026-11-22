"""Localhost and LAN gate, Lunax/Rei API token, CSPRNG rotating pairing PIN, and companion scope.

Public internet addresses are rejected unless LUNAX_EXPOSE_PUBLIC=1 (or REI_EXPOSE_PUBLIC=1).
The token lives in LUNAX_TOKEN / REI_TOKEN or ~/.lunax/token (auto-migrating from ~/.rei/token).
Loopback may read it from GET /lunax/token or GET /rei/token so the browser on this PC can talk
to the API. A page on another origin cannot read that response (no CORS).
"""
from __future__ import annotations

import ipaddress
import os
import re
import secrets
import threading
import time
from collections.abc import Mapping
from pathlib import Path
from urllib.parse import unquote

_TOKEN: str | None = None

FORWARDING_HEADERS = frozenset({
    "x-forwarded-for",
    "x-real-ip",
    "cf-connecting-ip",
    "forwarded",
    "true-client-ip",
})

PAIR_PIN_TTL_S = 300.0
PAIR_MAX_FAILS = 5
PAIR_WINDOW_S = 300.0

_PAIR_LOCK = threading.Lock()
_PAIR_PIN: str = ""
_PAIR_PIN_EXPIRES: float = 0.0
_PAIR_FAILS: dict[str, list[float]] = {}

_COMPANION_SUFFIXES = (
    "/health",
    "/state",
    "/metrics",
    "/devices",
    "/estop",
    "/focus",
    "/privacy/mute",
    "/wake",
    "/pc",
    "/phone",
    "/assistant/profile",
    "/assistant/hear",
    "/assistant/notifications",
)
_COMPANION_ENDPOINTS = (
    frozenset("/rei" + s for s in _COMPANION_SUFFIXES)
    | frozenset("/lunax" + s for s in _COMPANION_SUFFIXES)
    | frozenset({"/jobs", "/status"})
)
_COMPANION_WS_PATHS = frozenset({"/rei/devices/ws", "/lunax/devices/ws"})
# Companion LAN clients may use safe remote-control ops on /rei/pc & /lunax/pc,
# while destructive shell/file/power execution stays restricted to localhost unless explicitly enabled.
_COMPANION_SAFE_PC_OPS = frozenset({"volume", "volume_up", "volume_down", "estop"})


def _env_first(*names: str) -> str:
    for name in names:
        val = os.environ.get(name, "")
        if val and str(val).strip():
            return str(val).strip()
    return ""


def token_path() -> Path:
    override = _env_first("LUNAX_TOKEN_FILE", "REI_TOKEN_FILE")
    if override:
        return Path(override)
    lunax_path = Path.home() / ".lunax" / "token"
    if lunax_path.is_file():
        return lunax_path
    legacy_path = Path.home() / ".rei" / "token"
    if legacy_path.is_file():
        try:
            existing = legacy_path.read_text(encoding="utf-8").strip()
            if existing:
                lunax_path.parent.mkdir(parents=True, exist_ok=True)
                lunax_path.write_text(existing, encoding="utf-8")
                try:
                    os.chmod(lunax_path, 0o600)
                except OSError:
                    pass
                return lunax_path
        except OSError:
            return legacy_path
    return lunax_path


def token() -> str:
    global _TOKEN
    env = _env_first("LUNAX_TOKEN", "REI_TOKEN")
    if env:
        return env
    if _TOKEN:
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
        try:
            os.chmod(path, 0o600)
        except OSError:
            pass
    except OSError:
        pass
    _TOKEN = generated
    return _TOKEN


def reset_token_cache() -> None:
    global _TOKEN
    _TOKEN = None


def client_allowed(ip: str, expose_public: bool | None = None) -> bool:
    if expose_public is None:
        expose_public = _env_first("LUNAX_EXPOSE_PUBLIC", "REI_EXPOSE_PUBLIC") == "1"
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


def has_forwarding_headers(headers) -> bool:
    """Return True if headers carry any proxy/tunnel forwarding header."""
    if not headers:
        return False
    if isinstance(headers, Mapping):
        items = headers.items()
    elif hasattr(headers, "items"):
        items = headers.items()
    else:
        items = headers
    for raw_k, raw_v in items:
        k = raw_k.decode("latin1") if isinstance(raw_k, (bytes, bytearray)) else str(raw_k)
        v = raw_v.decode("latin1") if isinstance(raw_v, (bytes, bytearray)) else str(raw_v)
        if k.strip().lower() in FORWARDING_HEADERS and v.strip():
            return True
    return False


def _header_get(headers, name: str) -> str:
    if not headers:
        return ""
    want = name.lower()
    if hasattr(headers, "items"):
        for k, v in headers.items():
            ks = k.decode("latin1") if isinstance(k, (bytes, bytearray)) else str(k)
            if ks.lower() == want:
                vs = v.decode("latin1") if isinstance(v, (bytes, bytearray)) else str(v)
                return vs.strip()
        return ""
    if hasattr(headers, "get"):
        val = headers.get(name) or headers.get(want) or ""
        return str(val).strip()
    return ""


def presented_token(headers, query: str = "") -> str:
    auth = _header_get(headers, "authorization")
    if auth.lower().startswith("bearer "):
        return auth[7:].strip()
    for hdr_name in ("x-lunax-token", "x-rei-token"):
        direct = _header_get(headers, hdr_name)
        if direct:
            return direct
    cookie = _header_get(headers, "cookie")
    for part in cookie.split(";"):
        part = part.strip()
        if part.startswith("lunax_token="):
            return part.split("=", 1)[1].strip()
        if part.startswith("rei_token="):
            return part.split("=", 1)[1].strip()
    if query:
        for part in query.split("&"):
            if part.startswith("lunax_token="):
                return unquote(part.split("=", 1)[1])
            if part.startswith("rei_token="):
                return unquote(part.split("=", 1)[1])
    return ""


def token_ok(headers, query: str = "") -> bool:
    got = presented_token(headers, query)
    return bool(got) and secrets.compare_digest(got, token())


def _pair_ttl_default() -> float:
    raw = _env_first("LUNAX_PAIR_PIN_TTL", "REI_PAIR_PIN_TTL")
    if raw:
        try:
            return max(15.0, float(raw))
        except ValueError:
            pass
    return PAIR_PIN_TTL_S


def rotate_pair_pin(*, ttl_s: float | None = None, now: float | None = None) -> tuple[str, float]:
    """Generate and activate a new CSPRNG 6-digit pairing PIN with TTL."""
    t = time.monotonic() if now is None else float(now)
    ttl = _pair_ttl_default() if ttl_s is None else max(1.0, float(ttl_s))
    pin = f"{secrets.randbelow(1_000_000):06d}"
    with _PAIR_LOCK:
        global _PAIR_PIN, _PAIR_PIN_EXPIRES
        _PAIR_PIN = pin
        _PAIR_PIN_EXPIRES = t + ttl
        return _PAIR_PIN, _PAIR_PIN_EXPIRES


def current_pair_pin(*, ttl_s: float | None = None, now: float | None = None, rotate: bool = False) -> str:
    """Return the active CSPRNG 6-digit pairing PIN, rotating automatically on expiry."""
    t = time.monotonic() if now is None else float(now)
    ttl = _pair_ttl_default() if ttl_s is None else max(1.0, float(ttl_s))
    with _PAIR_LOCK:
        global _PAIR_PIN, _PAIR_PIN_EXPIRES
        if rotate or not _PAIR_PIN or t >= _PAIR_PIN_EXPIRES:
            _PAIR_PIN = f"{secrets.randbelow(1_000_000):06d}"
            _PAIR_PIN_EXPIRES = t + ttl
        return _PAIR_PIN


def pair_pin_ttl_remaining(*, now: float | None = None) -> int:
    t = time.monotonic() if now is None else float(now)
    with _PAIR_LOCK:
        if not _PAIR_PIN or t >= _PAIR_PIN_EXPIRES:
            return 0
        return max(0, int(_PAIR_PIN_EXPIRES - t))


def reset_pair_state() -> None:
    """Clear active pairing PIN and per-IP failure history (for tests / explicit reset)."""
    with _PAIR_LOCK:
        global _PAIR_PIN, _PAIR_PIN_EXPIRES
        _PAIR_PIN = ""
        _PAIR_PIN_EXPIRES = 0.0
        _PAIR_FAILS.clear()


def verify_pair_pin(
    pin: str,
    client_ip: str = "",
    *,
    now: float | None = None,
    max_fails: int = PAIR_MAX_FAILS,
    window_s: float = PAIR_WINDOW_S,
) -> dict:
    """Verify a submitted 6-digit pairing PIN with TTL and per-IP lockout.

    Returns a dict: {"ok": bool, "status": int, "locked": bool, "error": str, "retry_after": int}.
    After `max_fails` failed attempts within `window_s`, further attempts from the same IP are
    rejected with HTTP 429 until the window expires.
    """
    t = time.monotonic() if now is None else float(now)
    ip_key = (client_ip or "unknown").strip().lower()
    if ip_key.startswith("::ffff:"):
        ip_key = ip_key.split("::ffff:", 1)[1]
    code = re.sub(r"\s+", "", str(pin or ""))

    with _PAIR_LOCK:
        cutoff = t - float(window_s)
        fails = [ts for ts in _PAIR_FAILS.get(ip_key, []) if ts > cutoff]
        if fails:
            _PAIR_FAILS[ip_key] = fails
        else:
            _PAIR_FAILS.pop(ip_key, None)

        if len(fails) >= int(max_fails):
            retry_after = max(1, int(float(window_s) - (t - fails[0])))
            return {
                "ok": False,
                "status": 429,
                "locked": True,
                "error": "too many failed pairing attempts; try again later",
                "retry_after": retry_after,
            }

        active = bool(_PAIR_PIN) and t < _PAIR_PIN_EXPIRES
        if active and code and secrets.compare_digest(code, _PAIR_PIN):
            _PAIR_FAILS.pop(ip_key, None)
            return {
                "ok": True,
                "status": 200,
                "locked": False,
                "error": "",
                "retry_after": 0,
            }

        fails.append(t)
        _PAIR_FAILS[ip_key] = fails
        locked = len(fails) >= int(max_fails)
        err = "pairing code expired" if (bool(_PAIR_PIN) and not active) else "invalid pairing code"
        return {
            "ok": False,
            "status": 401,
            "locked": locked,
            "error": err,
            "retry_after": max(1, int(window_s)) if locked else 0,
        }


def companion_pc_op_allowed(op: str, ip: str) -> bool:
    """Gate destructive /rei/pc & /lunax/pc ops (shell/files/power) to localhost by default."""
    if is_loopback(ip):
        return True
    if _env_first("LUNAX_COMPANION_ALLOW_PC_EXEC", "REI_COMPANION_ALLOW_PC_EXEC") == "1":
        return True
    return str(op or "").strip().lower() in _COMPANION_SAFE_PC_OPS


_COMPANION_WS_EXACT = frozenset({
    "health",
    "providers",
    "system",
    "estop",
    "projects",
    "sessions",
    "approvals",
    "mind-graph",
})
_COMPANION_WS_SESSION_SUBPATHS = frozenset({
    "message",
    "cancel",
    "events",
    "diff",
    "merge-request",
})


def _companion_workspace_path_allowed(path: str) -> bool:
    """Allow only least-privilege Lunax Workspace routes for paired companion devices."""
    clean = (path or "").split("?", 1)[0].rstrip("/")
    sub = ""
    for prefix in ("/lunax/workspace/", "/api/lunax/workspace/"):
        if clean.startswith(prefix):
            sub = clean[len(prefix):]
            break
    if not sub or "//" in sub:
        return False
    parts = sub.split("/")
    if any(p in ("", ".", "..") for p in parts):
        return False
    if len(parts) == 1 and parts[0] in _COMPANION_WS_EXACT:
        return True
    if len(parts) == 2 and parts[0] == "sessions":
        return True
    if len(parts) == 3 and parts[0] == "sessions" and parts[2] in _COMPANION_WS_SESSION_SUBPATHS:
        return True
    if len(parts) == 3 and parts[0] == "approvals" and parts[2] == "decide":
        return True
    return False


def companion_request_allowed(path: str, headers, ip: str) -> bool:
    """Pairing credentials authenticate only the companion API, never the dashboard."""
    if has_forwarding_headers(headers):
        return False
    device_command = (
        path.startswith(("/rei/devices/", "/lunax/devices/"))
        and path.endswith("/command")
    )
    companion_prefix = path.startswith(("/jobs/", "/approvals/", "/phone/results/"))
    return (
        (
            path in _COMPANION_ENDPOINTS
            or device_command
            or companion_prefix
            or _companion_workspace_path_allowed(path)
        )
        and client_allowed(ip)
        and token_ok(headers)
    )


def companion_ws_allowed(path: str, headers, ip: str, query: str = "") -> bool:
    """Non-loopback WebSockets using a companion token may ONLY connect to device telemetry sockets."""
    if has_forwarding_headers(headers):
        return False
    return (
        path in _COMPANION_WS_PATHS
        and client_allowed(ip)
        and token_ok(headers, query)
    )
