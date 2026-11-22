"""Lunax local secret protection (Windows DPAPI + safe fallback), Fernet migration,
secret redaction, and proxy forwarding-header detection.
"""
from __future__ import annotations

import base64
import ctypes
import re
import sys
from collections.abc import Mapping
from urllib.parse import unquote

DPAPI_PREFIX = "dpapi:"
FERNET_PREFIX = "enc:"
PLAIN_PREFIX = "plain:"

# Reverse-proxy / tunnel forwarding headers that indicate a request originated
# behind an upstream proxy or public ingress rather than a direct LAN peer.
PROXY_FORWARDING_HEADERS = frozenset({
    "x-forwarded-for",
    "x-real-ip",
    "cf-connecting-ip",
    "forwarded",
    "true-client-ip",
})

SENSITIVE_QUERY_PARAMS = frozenset({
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

_CRYPTPROTECT_UI_FORBIDDEN = 0x01
_DEFAULT_ENTROPY = b"lunax-dpapi-v1"

if sys.platform == "win32":
    from ctypes import wintypes

    class _DATA_BLOB(ctypes.Structure):
        _fields_ = [
            ("cbData", wintypes.DWORD),
            ("pbData", ctypes.POINTER(ctypes.c_char)),
        ]

    try:
        _CRYPT32 = ctypes.WinDLL("crypt32", use_last_error=True)
        _KERNEL32 = ctypes.WinDLL("kernel32", use_last_error=True)

        _CRYPT32.CryptProtectData.argtypes = (
            ctypes.POINTER(_DATA_BLOB),
            wintypes.LPCWSTR,
            ctypes.POINTER(_DATA_BLOB),
            ctypes.c_void_p,
            ctypes.c_void_p,
            wintypes.DWORD,
            ctypes.POINTER(_DATA_BLOB),
        )
        _CRYPT32.CryptProtectData.restype = wintypes.BOOL

        _CRYPT32.CryptUnprotectData.argtypes = (
            ctypes.POINTER(_DATA_BLOB),
            ctypes.POINTER(wintypes.LPWSTR),
            ctypes.POINTER(_DATA_BLOB),
            ctypes.c_void_p,
            ctypes.c_void_p,
            wintypes.DWORD,
            ctypes.POINTER(_DATA_BLOB),
        )
        _CRYPT32.CryptUnprotectData.restype = wintypes.BOOL

        _KERNEL32.LocalFree.argtypes = (ctypes.c_void_p,)
        _KERNEL32.LocalFree.restype = ctypes.c_void_p
    except Exception:  # pragma: no cover - unusual Windows host without crypt32
        _CRYPT32 = None
        _KERNEL32 = None
else:  # pragma: no cover - non-Windows platforms
    _DATA_BLOB = None
    _CRYPT32 = None
    _KERNEL32 = None


def dpapi_available() -> bool:
    """Return True when Windows DPAPI (CryptProtectData/CryptUnprotectData) is usable."""
    return sys.platform == "win32" and _CRYPT32 is not None and _KERNEL32 is not None and _DATA_BLOB is not None


def _make_blob(data: bytes):
    buf = ctypes.create_string_buffer(data, len(data)) if data else ctypes.create_string_buffer(1)
    blob = _DATA_BLOB(len(data), ctypes.cast(buf, ctypes.POINTER(ctypes.c_char)))
    return blob, buf


def dpapi_encrypt(plaintext: bytes, entropy: bytes | None = _DEFAULT_ENTROPY) -> bytes:
    """Encrypt raw bytes using current-user Windows DPAPI (CryptProtectData)."""
    if not isinstance(plaintext, (bytes, bytearray)):
        raise TypeError("plaintext must be bytes")
    if not dpapi_available():
        raise RuntimeError("Windows DPAPI is not available on this platform")
    raw = bytes(plaintext)
    in_blob, _in_buf = _make_blob(raw)
    ent_ptr = None
    _ent_buf = None
    if entropy is not None:
        ent_blob, _ent_buf = _make_blob(bytes(entropy))
        ent_ptr = ctypes.byref(ent_blob)
    out_blob = _DATA_BLOB()
    ctypes.set_last_error(0)
    ok = _CRYPT32.CryptProtectData(
        ctypes.byref(in_blob),
        "LunaxSecret",
        ent_ptr,
        None,
        None,
        _CRYPTPROTECT_UI_FORBIDDEN,
        ctypes.byref(out_blob),
    )
    if not ok:
        err = ctypes.get_last_error()
        raise OSError(err, f"CryptProtectData failed (winerr={err})")
    try:
        return ctypes.string_at(out_blob.pbData, out_blob.cbData)
    finally:
        if out_blob.pbData:
            _KERNEL32.LocalFree(out_blob.pbData)


def dpapi_decrypt(ciphertext: bytes, entropy: bytes | None = _DEFAULT_ENTROPY) -> bytes:
    """Decrypt raw bytes previously encrypted with dpapi_encrypt (CryptUnprotectData)."""
    if not isinstance(ciphertext, (bytes, bytearray)):
        raise TypeError("ciphertext must be bytes")
    if not dpapi_available():
        raise RuntimeError("Windows DPAPI is not available on this platform")
    raw = bytes(ciphertext)
    in_blob, _in_buf = _make_blob(raw)
    ent_ptr = None
    _ent_buf = None
    if entropy is not None:
        ent_blob, _ent_buf = _make_blob(bytes(entropy))
        ent_ptr = ctypes.byref(ent_blob)
    out_blob = _DATA_BLOB()
    ctypes.set_last_error(0)
    ok = _CRYPT32.CryptUnprotectData(
        ctypes.byref(in_blob),
        None,
        ent_ptr,
        None,
        None,
        _CRYPTPROTECT_UI_FORBIDDEN,
        ctypes.byref(out_blob),
    )
    if not ok:
        err = ctypes.get_last_error()
        raise OSError(err, f"CryptUnprotectData failed (winerr={err})")
    try:
        return ctypes.string_at(out_blob.pbData, out_blob.cbData)
    finally:
        if out_blob.pbData:
            _KERNEL32.LocalFree(out_blob.pbData)


def _load_secrets_store():
    try:
        import secrets_store
        return secrets_store
    except ImportError:
        try:
            from server import secrets_store
            return secrets_store
        except ImportError:
            return None


def protect_secret(
    value: str,
    *,
    fallback_fernet=None,
    entropy: bytes | None = _DEFAULT_ENTROPY,
) -> str:
    """Encrypt a secret string with Windows DPAPI, falling back safely to Fernet or plain:.

    Idempotent: empty values and already-prefixed values (dpapi:/enc:/plain:) are returned as-is.
    """
    if not isinstance(value, str) or not value:
        return value
    if value.startswith((DPAPI_PREFIX, FERNET_PREFIX, PLAIN_PREFIX)):
        return value
    if dpapi_available():
        try:
            blob = dpapi_encrypt(value.encode("utf-8"), entropy=entropy)
            return DPAPI_PREFIX + base64.b64encode(blob).decode("ascii")
        except Exception:
            pass
    if fallback_fernet is not None:
        try:
            return FERNET_PREFIX + fallback_fernet.encrypt(value.encode("utf-8")).decode("ascii")
        except Exception:
            pass
    ss = _load_secrets_store()
    if ss is not None:
        try:
            return ss.encrypt(value)
        except Exception:
            pass
    return PLAIN_PREFIX + value


def unprotect_secret(
    value: str,
    *,
    fallback_fernet=None,
    entropy: bytes | None = _DEFAULT_ENTROPY,
) -> str:
    """Decrypt a secret protected by DPAPI, Fernet, plain:, or legacy unprefixed storage."""
    if not isinstance(value, str) or not value:
        return ""
    if value.startswith(DPAPI_PREFIX):
        if not dpapi_available():
            return ""
        try:
            raw = base64.b64decode(value[len(DPAPI_PREFIX):].encode("ascii"))
            return dpapi_decrypt(raw, entropy=entropy).decode("utf-8")
        except Exception:
            return ""
    if value.startswith(PLAIN_PREFIX):
        return value[len(PLAIN_PREFIX):]
    if value.startswith(FERNET_PREFIX):
        token_b = value[len(FERNET_PREFIX):].encode("ascii")
        if fallback_fernet is not None:
            try:
                return fallback_fernet.decrypt(token_b).decode("utf-8")
            except Exception:
                return ""
        ss = _load_secrets_store()
        if ss is not None:
            try:
                return ss.decrypt(value)
            except Exception:
                return ""
        return ""
    return value


def migrate_fernet_to_dpapi(
    value: str,
    *,
    fernet=None,
    entropy: bytes | None = _DEFAULT_ENTROPY,
) -> tuple[str, bool]:
    """Migrate a Fernet ('enc:') or 'plain:' secret to Windows DPAPI ('dpapi:').

    Returns (result_value, migrated). Never destroys a secret if DPAPI is unavailable
    or if Fernet decryption fails (key mismatch).
    """
    if not isinstance(value, str) or not value or value.startswith(DPAPI_PREFIX):
        return value, False
    if not dpapi_available():
        return value, False
    if value.startswith(FERNET_PREFIX):
        plaintext = unprotect_secret(value, fallback_fernet=fernet, entropy=entropy)
        if not plaintext:
            return value, False
    elif value.startswith(PLAIN_PREFIX):
        plaintext = value[len(PLAIN_PREFIX):]
    else:
        plaintext = value
    if not plaintext:
        return value, False
    protected = protect_secret(plaintext, entropy=entropy)
    if protected.startswith(DPAPI_PREFIX):
        return protected, True
    return value, False


def migrate_fernet_map(
    data: dict,
    *,
    fernet=None,
    entropy: bytes | None = _DEFAULT_ENTROPY,
) -> tuple[dict, int]:
    """Migrate all string values in a mapping from Fernet/plain to DPAPI."""
    out = dict(data or {})
    count = 0
    for k, v in list(out.items()):
        if isinstance(v, str) and v:
            new_v, changed = migrate_fernet_to_dpapi(v, fernet=fernet, entropy=entropy)
            if changed:
                out[k] = new_v
                count += 1
    return out, count


def redact_text(text: str) -> str:
    """Mask secrets in arbitrary text via secret_redact."""
    if not text or not isinstance(text, str):
        return text
    try:
        import secret_redact
    except ImportError:
        from server import secret_redact
    return secret_redact.redact_secrets(text)


def redact_query(target: str) -> str:
    """Redact sensitive query parameters in an HTTP request target or URL."""
    if not isinstance(target, str) or "?" not in target:
        return target
    path, _, rest = target.partition("?")
    query, sep_frag, frag = rest.partition("#")
    parts = []
    changed = False
    for seg in query.split("&"):
        if "=" in seg:
            k, _, _v = seg.partition("=")
            if unquote(k).strip().lower() in SENSITIVE_QUERY_PARAMS:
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


def has_proxy_forwarding_headers(headers) -> bool:
    """Return True if headers contain any reverse-proxy / tunnel forwarding header."""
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
        if k.strip().lower() in PROXY_FORWARDING_HEADERS and v.strip():
            return True
    return False
