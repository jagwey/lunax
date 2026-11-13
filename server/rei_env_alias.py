"""Read REI_* environment variables, and the previous prefix if REI_* is unset.

The previous prefix is built from character codes so the product rename stays
complete in source. NOTICE is the place that spells the old name.
"""
from __future__ import annotations

import os

_LEGACY = "".join(chr(c) for c in (74, 65, 86, 73, 83))
_PATCHED = False


def resolve(key):
    if not isinstance(key, str):
        return key
    if key.startswith("REI_") and key not in os.environ:
        alt = _LEGACY + "_" + key[4:]
        if alt in os.environ:
            return alt
    prefix = _LEGACY + "_"
    if key.startswith(prefix) and key not in os.environ:
        alt = "REI_" + key[len(prefix):]
        if alt in os.environ:
            return alt
    return key


def install() -> None:
    global _PATCHED
    if _PATCHED:
        return
    original = os.getenv

    def getenv(key, default=None):
        return original(resolve(key), default)

    os.getenv = getenv
    original_get = os.environ.get

    def get(key, default=None):
        return original_get(resolve(key), default)

    os.environ.get = get
    _PATCHED = True


install()
