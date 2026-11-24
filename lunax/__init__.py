"""Lunax top-level package namespace.

Provides clean ``lunax.*`` import aliases (``lunax.guard``, ``lunax.pc``,
``lunax.android``, ``lunax.vision_service``, ``lunax.face_store``,
``lunax.os_input``, ``lunax.wakeword``, ``lunax.game_guard``, etc.) by
forwarding lazily to the underlying ``rei.*`` modules without duplicating code.
"""
from __future__ import annotations

import importlib
import importlib.abc
import importlib.machinery
import importlib.util
import sys
from types import ModuleType

__all__ = [
    "android",
    "assistant",
    "face_embed",
    "face_match",
    "face_store",
    "game_guard",
    "guard",
    "metrics",
    "os_input",
    "pc",
    "updater",
    "vision_service",
    "wake_spot",
    "wakeword",
    "window_web",
]

_FORWARDED_SUBMODULES: frozenset[str] = frozenset(__all__)


class _LunaxAliasLoader(importlib.abc.Loader):
    """Loads ``lunax.<submod>`` by returning the canonical ``rei.<submod>`` module."""

    def __init__(self, target_name: str) -> None:
        self._target_name = target_name

    def create_module(self, spec: importlib.machinery.ModuleSpec) -> ModuleType:
        mod = importlib.import_module(self._target_name)
        sys.modules[spec.name] = mod
        return mod

    def exec_module(self, module: ModuleType) -> None:
        return None


class _LunaxAliasFinder(importlib.abc.MetaPathFinder):
    """Resolves ``import lunax.<submod>`` to ``rei.<submod>`` when no native file exists."""

    def find_spec(
        self,
        fullname: str,
        path: object = None,
        target: ModuleType | None = None,
    ) -> importlib.machinery.ModuleSpec | None:
        if not fullname.startswith("lunax."):
            return None
        sub = fullname.split(".", 1)[1]
        top_sub = sub.split(".", 1)[0]
        if top_sub not in _FORWARDED_SUBMODULES:
            return None
        target_name = f"rei.{sub}"
        target_spec = importlib.util.find_spec(target_name)
        if target_spec is None:
            return None
        is_pkg = target_spec.submodule_search_locations is not None
        spec = importlib.machinery.ModuleSpec(
            name=fullname,
            loader=_LunaxAliasLoader(target_name),
            origin=target_spec.origin,
            is_package=is_pkg,
        )
        if is_pkg and target_spec.submodule_search_locations is not None:
            spec.submodule_search_locations = list(target_spec.submodule_search_locations)
        return spec


def _install_finder() -> None:
    if not any(isinstance(f, _LunaxAliasFinder) for f in sys.meta_path):
        sys.meta_path.append(_LunaxAliasFinder())


_install_finder()


def __getattr__(name: str) -> ModuleType:
    if name in _FORWARDED_SUBMODULES:
        target_name = f"rei.{name}"
        try:
            mod = importlib.import_module(target_name)
        except ModuleNotFoundError as exc:
            raise ModuleNotFoundError(f"No module named 'lunax.{name}'", name=f"lunax.{name}") from exc
        sys.modules[f"lunax.{name}"] = mod
        globals()[name] = mod
        return mod
    raise AttributeError(f"module 'lunax' has no attribute {name!r}")


def __dir__() -> list[str]:
    return sorted(set(globals()) | _FORWARDED_SUBMODULES)
