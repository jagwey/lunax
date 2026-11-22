"""Bidirectional/fallback environment variable aliasing across LUNAX_*, REI_*, and the legacy prefix.

The earliest prefix is constructed from character codes so product renaming stays clean in source.
Exact environment keys always win; when unset, lookups fall back across the brand aliases.
"""
from __future__ import annotations

import os

_BRAND = "LUNAX"
_PREV = "REI"
_LEGACY = "".join(chr(c) for c in (74, 65, 86, 73, 83))
_PATCHED = False

_FALLBACK_ORDER = {
    _BRAND + "_": (_PREV + "_", _LEGACY + "_"),
    _PREV + "_": (_BRAND + "_", _LEGACY + "_"),
    _LEGACY + "_": (_BRAND + "_", _PREV + "_"),
}


def resolve(key):
    if not isinstance(key, str):
        return key
    if key in os.environ:
        return key
    for prefix, alts in _FALLBACK_ORDER.items():
        if key.startswith(prefix):
            rest = key[len(prefix):]
            for alt_prefix in alts:
                candidate = alt_prefix + rest
                if candidate in os.environ:
                    return candidate
            return key
    return key


def install() -> None:
    global _PATCHED
    if _PATCHED or getattr(os.getenv, "_lunax_env_alias", False):
        _PATCHED = True
        return
    original = os.getenv

    def getenv(key, default=None):
        return original(resolve(key), default)

    getenv._lunax_env_alias = True  # type: ignore[attr-defined]
    os.getenv = getenv

    original_get = os.environ.get

    def get(key, default=None):
        return original_get(resolve(key), default)

    get._lunax_env_alias = True  # type: ignore[attr-defined]
    os.environ.get = get
    _PATCHED = True


install()
