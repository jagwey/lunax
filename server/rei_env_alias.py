"""Read LUNAX_* / REI_* environment variables, and the previous prefix if unset.

Delegates to `lunax_env_alias` while preserving exact legacy exports (`_LEGACY`, `_PATCHED`,
`resolve`, `install`).
"""
from __future__ import annotations

try:
    import lunax_env_alias as _impl
except ImportError:
    from server import lunax_env_alias as _impl

_LEGACY = _impl._LEGACY
_PATCHED = _impl._PATCHED
resolve = _impl.resolve


def install() -> None:
    global _PATCHED
    _impl.install()
    _PATCHED = _impl._PATCHED


install()
