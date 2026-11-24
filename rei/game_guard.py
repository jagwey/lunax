"""Windows fullscreen / Direct3D game & OBS privacy detector for Lunax vision OS control.

Uses Win32 `SHQueryUserNotificationState` (shell32) to detect `QUNS_BUSY`,
`QUNS_RUNNING_D3D_FULL_SCREEN`, and `QUNS_PRESENTATION_MODE`, combined with
foreground process/window inspection for OBS Studio, streaming tools, common
fullscreen games, and a user-configurable denylist.
"""
from __future__ import annotations

import ctypes
import sys
from typing import Any, Callable, Iterable

# Win32 QUERY_USER_NOTIFICATION_STATE enum values
QUNS_NOT_PRESENT = 1
QUNS_BUSY = 2
QUNS_RUNNING_D3D_FULL_SCREEN = 3
QUNS_PRESENTATION_MODE = 4
QUNS_ACCEPTS_NOTIFICATIONS = 5
QUNS_QUIET_TIME = 6
QUNS_APP = 7

BLOCKING_QUNS = frozenset({
    QUNS_BUSY,
    QUNS_RUNNING_D3D_FULL_SCREEN,
    QUNS_PRESENTATION_MODE,
})

_QUNS_REASONS = {
    QUNS_BUSY: "fullscreen_busy",
    QUNS_RUNNING_D3D_FULL_SCREEN: "fullscreen_d3d",
    QUNS_PRESENTATION_MODE: "presentation_mode",
}

DEFAULT_PRIVACY_PROCESSES = frozenset({
    "obs64.exe",
    "obs32.exe",
    "obs.exe",
    "streamlabs obs.exe",
    "streamlabs desktop.exe",
    "xsplit.core.exe",
})

DEFAULT_PRIVACY_TITLES = (
    "obs studio",
    "obs ",
    "streamlabs desktop",
)

DEFAULT_GAME_PROCESSES = frozenset({
    "valorant.exe",
    "valorant-win64-shipping.exe",
    "cs2.exe",
    "csgo.exe",
    "dota2.exe",
    "league of legends.exe",
    "fortniteclient-win64-shipping.exe",
    "r5apex.exe",
    "overwatch.exe",
    "eldenring.exe",
    "cyberpunk2077.exe",
    "gta5.exe",
    "minecraft.windows.exe",
    "robloxplayerbeta.exe",
    "genshinimpact.exe",
    "starrail.exe",
    "tslgame.exe",
    "cod.exe",
    "helldivers2.exe",
    "rocketleague.exe",
})

_PROCESS_QUERY_LIMITED_INFORMATION = 0x1000

if sys.platform == "win32":
    from ctypes import wintypes

    try:
        _SHELL32 = ctypes.WinDLL("shell32", use_last_error=True)
        _SHELL32.SHQueryUserNotificationState.argtypes = (ctypes.POINTER(ctypes.c_int),)
        _SHELL32.SHQueryUserNotificationState.restype = ctypes.c_long
    except Exception:
        _SHELL32 = None

    try:
        _USER32 = ctypes.WinDLL("user32", use_last_error=True)
        _USER32.GetForegroundWindow.restype = wintypes.HWND
        _USER32.GetWindowTextW.argtypes = (wintypes.HWND, wintypes.LPWSTR, ctypes.c_int)
        _USER32.GetWindowTextW.restype = ctypes.c_int
        _USER32.GetWindowThreadProcessId.argtypes = (wintypes.HWND, ctypes.POINTER(wintypes.DWORD))
        _USER32.GetWindowThreadProcessId.restype = wintypes.DWORD
        _USER32.IsWindowVisible.argtypes = (wintypes.HWND,)
        _USER32.IsWindowVisible.restype = wintypes.BOOL
        _ENUM_PROC = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
        _USER32.EnumWindows.argtypes = (_ENUM_PROC, wintypes.LPARAM)
        _USER32.EnumWindows.restype = wintypes.BOOL
    except Exception:
        _USER32 = None
        _ENUM_PROC = None

    try:
        _KERNEL32 = ctypes.WinDLL("kernel32", use_last_error=True)
        _KERNEL32.OpenProcess.argtypes = (wintypes.DWORD, wintypes.BOOL, wintypes.DWORD)
        _KERNEL32.OpenProcess.restype = wintypes.HANDLE
        _KERNEL32.QueryFullProcessImageNameW.argtypes = (
            wintypes.HANDLE,
            wintypes.DWORD,
            wintypes.LPWSTR,
            ctypes.POINTER(wintypes.DWORD),
        )
        _KERNEL32.QueryFullProcessImageNameW.restype = wintypes.BOOL
        _KERNEL32.CloseHandle.argtypes = (wintypes.HANDLE,)
        _KERNEL32.CloseHandle.restype = wintypes.BOOL
    except Exception:
        _KERNEL32 = None
else:  # pragma: no cover - non-Windows platforms
    _SHELL32 = None
    _USER32 = None
    _KERNEL32 = None
    _ENUM_PROC = None


def query_notification_state() -> int | None:
    """Query Win32 SHQueryUserNotificationState, returning QUNS_* int or None."""
    if _SHELL32 is None:
        return None
    try:
        state = ctypes.c_int(0)
        hr = _SHELL32.SHQueryUserNotificationState(ctypes.byref(state))
        if hr == 0:
            return int(state.value)
    except Exception:
        pass
    return None


def _process_name_for_pid(pid: int) -> str:
    if _KERNEL32 is None or pid <= 0:
        return ""
    handle = _KERNEL32.OpenProcess(_PROCESS_QUERY_LIMITED_INFORMATION, False, pid)
    if not handle:
        return ""
    try:
        size = ctypes.c_ulong(512)
        buf = ctypes.create_unicode_buffer(512)
        if _KERNEL32.QueryFullProcessImageNameW(handle, 0, buf, ctypes.byref(size)):
            full = buf.value[:size.value]
            return full.replace("/", "\\").rsplit("\\", 1)[-1].lower()
    except Exception:
        pass
    finally:
        try:
            _KERNEL32.CloseHandle(handle)
        except Exception:
            pass
    return ""


def foreground_process_info() -> dict[str, Any]:
    """Return active window title, lowercase executable name, and PID on Windows."""
    if _USER32 is None:
        return {"title": "", "process": "", "pid": 0}
    try:
        hwnd = _USER32.GetForegroundWindow()
        if not hwnd:
            return {"title": "", "process": "", "pid": 0}
        buf = ctypes.create_unicode_buffer(256)
        length = _USER32.GetWindowTextW(hwnd, buf, 256)
        title = buf.value[:length] if length > 0 else ""
        pid = ctypes.c_ulong(0)
        _USER32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
        proc = _process_name_for_pid(int(pid.value))
        return {"title": title, "process": proc, "pid": int(pid.value)}
    except Exception:
        return {"title": "", "process": "", "pid": 0}


def detect_obs_window() -> str:
    """Return matching OBS/broadcast window title if a visible OBS Studio window is open."""
    if _USER32 is None or _ENUM_PROC is None:
        return ""
    found = ""

    def _cb(hwnd, _lparam):
        nonlocal found
        try:
            if not _USER32.IsWindowVisible(hwnd):
                return True
            buf = ctypes.create_unicode_buffer(128)
            length = _USER32.GetWindowTextW(hwnd, buf, 128)
            if length <= 0:
                return True
            title = buf.value[:length]
            low = title.strip().lower()
            if any(low.startswith(prefix) or prefix in low for prefix in DEFAULT_PRIVACY_TITLES):
                if low.startswith("obs ") or "obs studio" in low or "streamlabs desktop" in low:
                    found = title
                    return False
        except Exception:
            pass
        return True

    try:
        _USER32.EnumWindows(_ENUM_PROC(_cb), 0)
    except Exception:
        pass
    return found


class GameGuard:
    """Detects fullscreen games, presentation mode, and OBS privacy windows to pause OS injection."""

    def __init__(
        self,
        *,
        enabled: bool = True,
        override: bool = False,
        denylist: Iterable[str] | None = None,
        live: bool = True,
        quns_fn: Callable[[], int | None] | None = None,
        fg_fn: Callable[[], dict[str, Any]] | None = None,
        obs_fn: Callable[[], str] | None = None,
    ) -> None:
        self.enabled = bool(enabled)
        self.override = bool(override)
        self.live = bool(live)
        self._quns_fn = quns_fn
        self._fg_fn = fg_fn
        self._obs_fn = obs_fn
        self.denylist: set[str] = set()
        self.set_denylist(denylist or ())
        self._last_state: dict[str, Any] = self._build_state(False, "", "", "", None)

    def set_denylist(self, items: Iterable[str]) -> None:
        cleaned = set()
        for item in items or ():
            s = str(item or "").strip().lower()
            if s:
                cleaned.add(s)
        self.denylist = cleaned

    def _build_state(
        self,
        detected: bool,
        reason: str,
        process: str,
        title: str,
        quns: int | None,
    ) -> dict[str, Any]:
        active = bool(detected and self.enabled and not self.override)
        return {
            "active": active,
            "detected": bool(detected),
            "reason": reason if detected else "",
            "process": process,
            "title": title,
            "quns": quns,
            "enabled": self.enabled,
            "override": self.override,
        }

    def state(self) -> dict[str, Any]:
        st = dict(self._last_state)
        st["enabled"] = self.enabled
        st["override"] = self.override
        st["active"] = bool(st["detected"] and self.enabled and not self.override)
        return st

    def check(self) -> dict[str, Any]:
        """Run fullscreen/game/OBS probes and return updated guard state."""
        has_custom_probes = any(fn is not None for fn in (self._quns_fn, self._fg_fn, self._obs_fn))
        if not self.live and not has_custom_probes:
            self._last_state = self._build_state(False, "", "", "", None)
            return self.state()

        quns_probe = self._quns_fn or query_notification_state
        fg_probe = self._fg_fn or foreground_process_info
        obs_probe = self._obs_fn or detect_obs_window

        quns = None
        try:
            quns = quns_probe()
        except Exception:
            quns = None

        fg = {"title": "", "process": "", "pid": 0}
        try:
            res = fg_probe()
            if isinstance(res, dict):
                fg = res
        except Exception:
            pass

        proc = str(fg.get("process") or "").strip().lower()
        title = str(fg.get("title") or "").strip()
        title_low = title.lower()

        detected = False
        reason = ""

        # 1. Foreground process / title check for OBS Studio & broadcast privacy tools
        if proc in DEFAULT_PRIVACY_PROCESSES or (
            title_low.startswith("obs ") or "obs studio" in title_low or "streamlabs desktop" in title_low
        ):
            detected = True
            reason = "obs_privacy"

        # 2. User-configured denylist (matches process name or substring of window title)
        if not detected and self.denylist:
            if proc in self.denylist or any(d in title_low or (proc and d == proc) for d in self.denylist):
                detected = True
                reason = "denylist"

        # 3. Known fullscreen/competitive game processes
        if not detected and proc and proc in DEFAULT_GAME_PROCESSES:
            detected = True
            reason = "game_process"

        # 4. Win32 SHQueryUserNotificationState fullscreen / D3D / presentation detection
        if not detected and quns in BLOCKING_QUNS:
            detected = True
            reason = _QUNS_REASONS.get(quns, "fullscreen_busy")

        # 5. Background visible OBS Studio window privacy guard
        if not detected:
            try:
                obs_title = str(obs_probe() or "").strip()
            except Exception:
                obs_title = ""
            if obs_title:
                detected = True
                reason = "obs_privacy"
                if not title:
                    title = obs_title

        self._last_state = self._build_state(detected, reason, proc, title, quns)
        return self.state()
