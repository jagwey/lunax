"""Automatic Fullscreen Game & OBS Guard detector for Lunax Vision v2.

Detects:
1. Fullscreen borderless/exclusive foreground windows (comparing foreground rect
   against monitor screen/work rect and Windows Direct3D fullscreen notification
   state) while ignoring desktop/shell chrome (`Progman`, `WorkerW`, `explorer.exe`).
2. Running or foreground game, stream, and screen-capture processes from a
   configurable case-insensitive blocklist (`obs64.exe`, `obs32.exe`,
   `VALORANT-Win64-Shipping.exe`, `cs2.exe`, `League of Legends.exe`,
   `eldenring.exe`, plus user `gameGuardDenylist`).

Provides injectable foreground/process probes so unit tests run deterministically
on any platform without invoking live Win32 calls.
"""
from __future__ import annotations

import ctypes
import os
import sys
import time
from dataclasses import dataclass
from typing import Callable, Iterable

MONITOR_DEFAULTTONEAREST = 2
GWL_STYLE = -16
WS_CAPTION = 0x00C00000
WS_THICKFRAME = 0x00040000
QUNS_RUNNING_D3D_FULL_SCREEN = 3
PROCESS_QUERY_LIMITED_INFORMATION = 0x1000
TH32CS_SNAPPROCESS = 0x00000002

ULONG_PTR = ctypes.c_uint64 if ctypes.sizeof(ctypes.c_void_p) == 8 else ctypes.c_uint32

DEFAULT_CAPTURE_PROCESSES: frozenset[str] = frozenset(
    {
        "obs64.exe",
        "obs32.exe",
        "streamlabs obs.exe",
        "xsplit.broadcaster.exe",
        "nvidia share.exe",
        "bandicam.exe",
        "action.exe",
    }
)

DEFAULT_GAME_PROCESSES: frozenset[str] = frozenset(
    {
        "valorant-win64-shipping.exe",
        "valorant.exe",
        "cs2.exe",
        "csgo.exe",
        "league of legends.exe",
        "eldenring.exe",
        "dota2.exe",
        "overwatch.exe",
        "r5apex.exe",
        "fortniteclient-win64-shipping.exe",
        "cyberpunk2077.exe",
        "gta5.exe",
        "rocketleague.exe",
        "tslgame.exe",
        "destiny2.exe",
        "helldivers2.exe",
        "bg3.exe",
        "bg3_dx11.exe",
        "witcher3.exe",
        "rdr2.exe",
        "cod.exe",
        "rainbowsix.exe",
        "minecraft.windows.exe",
    }
)

DEFAULT_GAME_GUARD_BLOCKLIST: frozenset[str] = DEFAULT_CAPTURE_PROCESSES | DEFAULT_GAME_PROCESSES

IGNORED_SHELL_CLASSES: frozenset[str] = frozenset(
    {
        "Progman",
        "WorkerW",
        "Shell_TrayWnd",
        "Shell_SecondaryTrayWnd",
        "NotifyIconOverflowWindow",
        "Windows.UI.Core.CoreWindow",
    }
)

IGNORED_SHELL_PROCESSES: frozenset[str] = frozenset(
    {
        "explorer.exe",
        "dwm.exe",
        "shellexperiencehost.exe",
        "searchhost.exe",
        "startmenuexperiencehost.exe",
        "lockapp.exe",
    }
)


class _RECT(ctypes.Structure):
    _fields_ = [
        ("left", ctypes.c_long),
        ("top", ctypes.c_long),
        ("right", ctypes.c_long),
        ("bottom", ctypes.c_long),
    ]


class _MONITORINFO(ctypes.Structure):
    _fields_ = [
        ("cbSize", ctypes.c_uint32),
        ("rcMonitor", _RECT),
        ("rcWork", _RECT),
        ("dwFlags", ctypes.c_uint32),
    ]


class _PROCESSENTRY32W(ctypes.Structure):
    _fields_ = [
        ("dwSize", ctypes.c_uint32),
        ("cntUsage", ctypes.c_uint32),
        ("th32ProcessID", ctypes.c_uint32),
        ("th32DefaultHeapID", ULONG_PTR),
        ("th32ModuleID", ctypes.c_uint32),
        ("cntThreads", ctypes.c_uint32),
        ("th32ParentProcessID", ctypes.c_uint32),
        ("pcPriClassBase", ctypes.c_long),
        ("dwFlags", ctypes.c_uint32),
        ("szExeFile", ctypes.c_wchar * 260),
    ]


@dataclass(frozen=True)
class Rect:
    left: int
    top: int
    right: int
    bottom: int

    @property
    def width(self) -> int:
        return max(0, self.right - self.left)

    @property
    def height(self) -> int:
        return max(0, self.bottom - self.top)


@dataclass(frozen=True)
class ForegroundWindowInfo:
    hwnd: int
    title: str
    class_name: str
    process_name: str
    pid: int
    window_rect: Rect
    monitor_rect: Rect
    work_rect: Rect
    is_minimized: bool = False
    has_caption: bool = True
    has_thick_frame: bool = True
    d3d_fullscreen: bool = False


@dataclass(frozen=True)
class GameGuardDecision:
    paused: bool
    reason: str | None = None
    match_kind: str | None = None
    process_name: str | None = None


def is_fullscreen_window(info: ForegroundWindowInfo, *, tolerance_px: int = 2) -> bool:
    """Returns True when a foreground window is exclusive or borderless fullscreen."""
    if info.is_minimized:
        return False
    if info.class_name in IGNORED_SHELL_CLASSES:
        return False
    proc_lower = info.process_name.strip().lower()
    if proc_lower in IGNORED_SHELL_PROCESSES:
        return False
    if info.d3d_fullscreen:
        return True

    mon = info.monitor_rect
    win = info.window_rect
    if mon.width <= 0 or mon.height <= 0:
        return False

    covers_monitor = (
        win.left <= mon.left + tolerance_px
        and win.top <= mon.top + tolerance_px
        and win.right >= mon.right - tolerance_px
        and win.bottom >= mon.bottom - tolerance_px
    )
    if not covers_monitor:
        return False

    # If the taskbar reduces work_rect relative to monitor_rect, a normal maximized
    # app stays within work_rect while a fullscreen game/borderless app covers monitor_rect.
    if mon != info.work_rect:
        return True

    # Auto-hide taskbar (work_rect == monitor_rect): require borderless/captionless style.
    return (not info.has_caption) or (not info.has_thick_frame)


def _win32_process_name_for_pid(pid: int) -> str:
    if sys.platform != "win32" or pid <= 0:
        return ""
    kernel32 = ctypes.windll.kernel32
    kernel32.OpenProcess.argtypes = [ctypes.c_uint32, ctypes.c_int, ctypes.c_uint32]
    kernel32.OpenProcess.restype = ctypes.c_void_p
    kernel32.CloseHandle.argtypes = [ctypes.c_void_p]
    kernel32.CloseHandle.restype = ctypes.c_int
    kernel32.QueryFullProcessImageNameW.argtypes = [
        ctypes.c_void_p,
        ctypes.c_uint32,
        ctypes.c_wchar_p,
        ctypes.POINTER(ctypes.c_uint32),
    ]
    kernel32.QueryFullProcessImageNameW.restype = ctypes.c_int

    handle = kernel32.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, int(pid))
    if not handle:
        return ""
    try:
        buf = ctypes.create_unicode_buffer(1024)
        size = ctypes.c_uint32(len(buf))
        if kernel32.QueryFullProcessImageNameW(handle, 0, buf, ctypes.byref(size)):
            return os.path.basename(buf.value[: size.value])
    finally:
        kernel32.CloseHandle(handle)
    return ""


def probe_win32_running_processes() -> list[str]:
    """Enumerates running process executable basenames via Win32 Toolhelp32 snapshot."""
    if sys.platform != "win32":
        return []
    kernel32 = ctypes.windll.kernel32
    kernel32.CreateToolhelp32Snapshot.argtypes = [ctypes.c_uint32, ctypes.c_uint32]
    kernel32.CreateToolhelp32Snapshot.restype = ctypes.c_void_p
    kernel32.Process32FirstW.argtypes = [ctypes.c_void_p, ctypes.POINTER(_PROCESSENTRY32W)]
    kernel32.Process32FirstW.restype = ctypes.c_int
    kernel32.Process32NextW.argtypes = [ctypes.c_void_p, ctypes.POINTER(_PROCESSENTRY32W)]
    kernel32.Process32NextW.restype = ctypes.c_int
    kernel32.CloseHandle.argtypes = [ctypes.c_void_p]
    kernel32.CloseHandle.restype = ctypes.c_int

    invalid_handle = ctypes.c_void_p(-1).value
    snap = kernel32.CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0)
    if not snap or snap == invalid_handle:
        return []

    names: list[str] = []
    try:
        entry = _PROCESSENTRY32W()
        entry.dwSize = ctypes.sizeof(_PROCESSENTRY32W)
        if kernel32.Process32FirstW(snap, ctypes.byref(entry)):
            while True:
                if entry.szExeFile:
                    names.append(entry.szExeFile)
                if not kernel32.Process32NextW(snap, ctypes.byref(entry)):
                    break
    finally:
        kernel32.CloseHandle(snap)
    return names


def probe_win32_foreground_window() -> ForegroundWindowInfo | None:
    """Inspects the current Windows foreground window, process name, and monitor geometry."""
    if sys.platform != "win32":
        return None
    try:
        user32 = ctypes.windll.user32
        user32.GetForegroundWindow.argtypes = []
        user32.GetForegroundWindow.restype = ctypes.c_void_p
        user32.IsIconic.argtypes = [ctypes.c_void_p]
        user32.IsIconic.restype = ctypes.c_int
        user32.GetClassNameW.argtypes = [ctypes.c_void_p, ctypes.c_wchar_p, ctypes.c_int]
        user32.GetClassNameW.restype = ctypes.c_int
        user32.GetWindowTextW.argtypes = [ctypes.c_void_p, ctypes.c_wchar_p, ctypes.c_int]
        user32.GetWindowTextW.restype = ctypes.c_int
        user32.GetWindowThreadProcessId.argtypes = [
            ctypes.c_void_p,
            ctypes.POINTER(ctypes.c_uint32),
        ]
        user32.GetWindowThreadProcessId.restype = ctypes.c_uint32
        user32.GetWindowRect.argtypes = [ctypes.c_void_p, ctypes.POINTER(_RECT)]
        user32.GetWindowRect.restype = ctypes.c_int
        user32.MonitorFromWindow.argtypes = [ctypes.c_void_p, ctypes.c_uint32]
        user32.MonitorFromWindow.restype = ctypes.c_void_p
        user32.GetMonitorInfoW.argtypes = [ctypes.c_void_p, ctypes.POINTER(_MONITORINFO)]
        user32.GetMonitorInfoW.restype = ctypes.c_int
        user32.GetWindowLongW.argtypes = [ctypes.c_void_p, ctypes.c_int]
        user32.GetWindowLongW.restype = ctypes.c_long

        hwnd = int(user32.GetForegroundWindow() or 0)
        if not hwnd:
            return None

        is_minimized = bool(user32.IsIconic(ctypes.c_void_p(hwnd)))

        class_buf = ctypes.create_unicode_buffer(256)
        class_len = int(user32.GetClassNameW(ctypes.c_void_p(hwnd), class_buf, 256))
        class_name = class_buf.value[:class_len] if class_len > 0 else ""

        title_buf = ctypes.create_unicode_buffer(512)
        title_len = int(user32.GetWindowTextW(ctypes.c_void_p(hwnd), title_buf, 512))
        title = title_buf.value[:title_len] if title_len > 0 else ""

        pid_val = ctypes.c_uint32(0)
        user32.GetWindowThreadProcessId(ctypes.c_void_p(hwnd), ctypes.byref(pid_val))
        pid = int(pid_val.value)
        process_name = _win32_process_name_for_pid(pid)

        wrect = _RECT()
        if not user32.GetWindowRect(ctypes.c_void_p(hwnd), ctypes.byref(wrect)):
            return None
        window_rect = Rect(wrect.left, wrect.top, wrect.right, wrect.bottom)

        hmon = user32.MonitorFromWindow(ctypes.c_void_p(hwnd), MONITOR_DEFAULTTONEAREST)
        minfo = _MONITORINFO()
        minfo.cbSize = ctypes.sizeof(_MONITORINFO)
        if hmon and user32.GetMonitorInfoW(ctypes.c_void_p(hmon), ctypes.byref(minfo)):
            monitor_rect = Rect(
                minfo.rcMonitor.left,
                minfo.rcMonitor.top,
                minfo.rcMonitor.right,
                minfo.rcMonitor.bottom,
            )
            work_rect = Rect(
                minfo.rcWork.left,
                minfo.rcWork.top,
                minfo.rcWork.right,
                minfo.rcWork.bottom,
            )
        else:
            monitor_rect = window_rect
            work_rect = window_rect

        style = int(user32.GetWindowLongW(ctypes.c_void_p(hwnd), GWL_STYLE))
        has_caption = (style & WS_CAPTION) == WS_CAPTION
        has_thick_frame = bool(style & WS_THICKFRAME)

        d3d_fullscreen = False
        try:
            shell32 = ctypes.windll.shell32
            qstate = ctypes.c_int(0)
            hr = shell32.SHQueryUserNotificationState(ctypes.byref(qstate))
            if hr == 0 and qstate.value == QUNS_RUNNING_D3D_FULL_SCREEN:
                d3d_fullscreen = True
        except Exception:
            d3d_fullscreen = False

        return ForegroundWindowInfo(
            hwnd=hwnd,
            title=title,
            class_name=class_name,
            process_name=process_name,
            pid=pid,
            window_rect=window_rect,
            monitor_rect=monitor_rect,
            work_rect=work_rect,
            is_minimized=is_minimized,
            has_caption=has_caption,
            has_thick_frame=has_thick_frame,
            d3d_fullscreen=d3d_fullscreen,
        )
    except Exception:
        return None


def _normalize_blocklist(entries: Iterable[str]) -> set[str]:
    normalized: set[str] = set()
    for entry in entries:
        cleaned = os.path.basename(str(entry).strip()).lower()
        if cleaned:
            normalized.add(cleaned)
    return normalized


class GameGuardDetector:
    """Periodic (~1 Hz) Windows fullscreen game & OBS/stream auto-guard detector."""

    def __init__(
        self,
        *,
        blocklist: Iterable[str] | None = None,
        min_poll_interval_sec: float = 1.0,
        foreground_probe: Callable[[], ForegroundWindowInfo | None] | None = None,
        process_list_probe: Callable[[], Iterable[str]] | None = None,
    ) -> None:
        self._base_blocklist: frozenset[str] = frozenset(
            _normalize_blocklist(
                DEFAULT_GAME_GUARD_BLOCKLIST if blocklist is None else blocklist
            )
        )
        self.min_poll_interval_sec = max(0.0, float(min_poll_interval_sec))
        self._foreground_probe = foreground_probe or probe_win32_foreground_window
        self._process_list_probe = process_list_probe or probe_win32_running_processes
        self._last_poll_mono: float | None = None
        self._last_decision: GameGuardDecision | None = None

    @property
    def base_blocklist(self) -> frozenset[str]:
        return self._base_blocklist

    def reset(self) -> None:
        self._last_poll_mono = None
        self._last_decision = None

    def evaluate(self, *, extra_blocklist: Iterable[str] = ()) -> GameGuardDecision:
        """Performs an immediate foreground + running-process Game/OBS Guard check."""
        effective_blocklist = set(self._base_blocklist)
        if extra_blocklist:
            effective_blocklist.update(_normalize_blocklist(extra_blocklist))

        fg = self._foreground_probe()
        if fg is not None:
            proc = fg.process_name.strip()
            proc_lower = proc.lower()
            if is_fullscreen_window(fg):
                label = proc or fg.class_name or "window"
                return GameGuardDecision(
                    paused=True,
                    reason=f"fullscreen:{label}",
                    match_kind="fullscreen",
                    process_name=proc or None,
                )
            if proc_lower and proc_lower in effective_blocklist:
                return GameGuardDecision(
                    paused=True,
                    reason=f"process:{proc}",
                    match_kind="foreground_process",
                    process_name=proc,
                )

        for raw_proc in self._process_list_probe():
            proc = os.path.basename(str(raw_proc).strip())
            proc_lower = proc.lower()
            if proc_lower and proc_lower in effective_blocklist:
                return GameGuardDecision(
                    paused=True,
                    reason=f"process:{proc}",
                    match_kind="running_process",
                    process_name=proc,
                )

        return GameGuardDecision(paused=False, reason=None, match_kind=None, process_name=None)

    def poll(
        self,
        now_monotonic: float | None = None,
        *,
        extra_blocklist: Iterable[str] = (),
        force: bool = False,
    ) -> GameGuardDecision:
        """Throttled (~1 Hz) GameGuard check returning the cached decision between intervals."""
        now = time.monotonic() if now_monotonic is None else float(now_monotonic)
        if (
            not force
            and self._last_decision is not None
            and self._last_poll_mono is not None
            and (now - self._last_poll_mono) < self.min_poll_interval_sec
        ):
            return self._last_decision

        decision = self.evaluate(extra_blocklist=extra_blocklist)
        self._last_poll_mono = now
        self._last_decision = decision
        return decision
