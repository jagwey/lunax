"""Win32 SendInput & window-management spatial control executor for Lunax Vision v2.

Design guarantees:
- Pure Python stdlib + `ctypes` Win32 `SendInput` / `SetWindowPos` (zero third-party deps).
- Strict safety gates: NEVER executes OS input when `os_control_enabled=False`,
  `muted=True`, `game_guard_paused=True`, or `clutch_active=True`.
- Clean latch release: if a drag or window grab was active when a safety gate trips,
  only the held button/grab is released so the host desktop is never left stuck.
- Full `dry_run=True` mode with deterministic action recording for headless unit tests.
"""
from __future__ import annotations

import ctypes
import math
import sys
from collections import deque
from dataclasses import dataclass, field
from typing import Any

try:
    from gesture_fsm import GestureStepResult
    from protocol import GestureDispatchEvent, VisionConfig, now_ms
except ImportError:
    from .gesture_fsm import GestureStepResult
    from .protocol import GestureDispatchEvent, VisionConfig, now_ms

# Win32 SendInput constants
INPUT_MOUSE = 0
INPUT_KEYBOARD = 1

MOUSEEVENTF_MOVE = 0x0001
MOUSEEVENTF_LEFTDOWN = 0x0002
MOUSEEVENTF_LEFTUP = 0x0004
MOUSEEVENTF_RIGHTDOWN = 0x0008
MOUSEEVENTF_RIGHTUP = 0x0010
MOUSEEVENTF_WHEEL = 0x0800
MOUSEEVENTF_VIRTUALDESK = 0x4000
MOUSEEVENTF_ABSOLUTE = 0x8000

WHEEL_DELTA = 120

KEYEVENTF_KEYUP = 0x0002

VK_TAB = 0x09
VK_SHIFT = 0x10
VK_CONTROL = 0x11

# Win32 system metrics & window flags
SM_XVIRTUALSCREEN = 76
SM_YVIRTUALSCREEN = 77
SM_CXVIRTUALSCREEN = 78
SM_CYVIRTUALSCREEN = 79

GA_ROOT = 2
SW_MAXIMIZE = 3
SW_RESTORE = 9

SWP_NOSIZE = 0x0001
SWP_NOZORDER = 0x0004
SWP_NOACTIVATE = 0x0010
MONITOR_DEFAULTTONEAREST = 2

IGNORED_WINDOW_CLASSES = frozenset(
    {
        "Progman",
        "WorkerW",
        "Shell_TrayWnd",
        "Shell_SecondaryTrayWnd",
        "NotifyIconOverflowWindow",
        "Windows.UI.Core.CoreWindow",
    }
)

ULONG_PTR = ctypes.c_uint64 if ctypes.sizeof(ctypes.c_void_p) == 8 else ctypes.c_uint32


class _RECT(ctypes.Structure):
    _fields_ = [
        ("left", ctypes.c_long),
        ("top", ctypes.c_long),
        ("right", ctypes.c_long),
        ("bottom", ctypes.c_long),
    ]


class _POINT(ctypes.Structure):
    _fields_ = [
        ("x", ctypes.c_long),
        ("y", ctypes.c_long),
    ]


class _MONITORINFO(ctypes.Structure):
    _fields_ = [
        ("cbSize", ctypes.c_uint32),
        ("rcMonitor", _RECT),
        ("rcWork", _RECT),
        ("dwFlags", ctypes.c_uint32),
    ]


class _MOUSEINPUT(ctypes.Structure):
    _fields_ = [
        ("dx", ctypes.c_long),
        ("dy", ctypes.c_long),
        ("mouseData", ctypes.c_uint32),
        ("dwFlags", ctypes.c_uint32),
        ("time", ctypes.c_uint32),
        ("dwExtraInfo", ULONG_PTR),
    ]


class _KEYBDINPUT(ctypes.Structure):
    _fields_ = [
        ("wVk", ctypes.c_uint16),
        ("wScan", ctypes.c_uint16),
        ("dwFlags", ctypes.c_uint32),
        ("time", ctypes.c_uint32),
        ("dwExtraInfo", ULONG_PTR),
    ]


class _HARDWAREINPUT(ctypes.Structure):
    _fields_ = [
        ("uMsg", ctypes.c_uint32),
        ("wParamL", ctypes.c_uint16),
        ("wParamH", ctypes.c_uint16),
    ]


class _INPUT_UNION(ctypes.Union):
    _fields_ = [
        ("mi", _MOUSEINPUT),
        ("ki", _KEYBDINPUT),
        ("hi", _HARDWAREINPUT),
    ]


class _INPUT(ctypes.Structure):
    _anonymous_ = ("u",)
    _fields_ = [
        ("type", ctypes.c_uint32),
        ("u", _INPUT_UNION),
    ]


@dataclass(frozen=True)
class ScreenRect:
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
class MonitorGeometry:
    monitor_rect: ScreenRect
    work_rect: ScreenRect
    primary: bool = False


@dataclass(frozen=True)
class RecordedAction:
    kind: str
    params: dict[str, Any] = field(default_factory=dict)
    timestamp_ms: int = field(default_factory=now_ms)


def is_execution_allowed(
    *,
    os_control_enabled: bool,
    muted: bool,
    game_guard_paused: bool,
    clutch_active: bool = False,
) -> bool:
    """Central hard safety gate checked before every OS input call."""
    return bool(os_control_enabled) and not muted and not game_guard_paused and not clutch_active


def _clamp01(value: float) -> float:
    if not math.isfinite(value):
        return 0.0
    return max(0.0, min(1.0, value))


class Win32SpatialController:
    """Executes Lunax Vision v2 spatial gestures as Win32 SendInput & window operations."""

    def __init__(
        self,
        *,
        dry_run: bool | None = None,
        margin_x: float = 0.08,
        margin_y: float = 0.08,
        snap_edge_threshold: float = 0.06,
        screen_bounds: ScreenRect | None = None,
        monitors: list[MonitorGeometry] | None = None,
        max_recorded_actions: int = 512,
    ) -> None:
        self.dry_run = (sys.platform != "win32") if dry_run is None else bool(dry_run)
        self.margin_x = min(max(float(margin_x), 0.0), 0.45)
        self.margin_y = min(max(float(margin_y), 0.0), 0.45)
        self.snap_edge_threshold = min(max(float(snap_edge_threshold), 0.01), 0.25)
        self._injected_bounds = screen_bounds
        self._injected_monitors = list(monitors) if monitors is not None else None
        self._actions: deque[RecordedAction] = deque(maxlen=max(1, int(max_recorded_actions)))

        self._user32: Any = None
        if not self.dry_run and sys.platform == "win32":
            self._user32 = self._init_user32()

        self._last_norm: tuple[float, float] | None = None
        self._last_cursor_px: tuple[int, int] | None = None
        self._left_button_down = False

        self._grabbed_hwnd: int | None = None
        self._grab_origin_rect: ScreenRect | None = None
        self._grab_origin_px: tuple[int, int] | None = None
        self._grab_current_rect: ScreenRect | None = None

    @staticmethod
    def _init_user32() -> Any:
        user32 = ctypes.windll.user32
        try:
            # Per-monitor DPI awareness v2 so virtual screen metrics match physical pixels.
            user32.SetProcessDpiAwarenessContext.argtypes = [ctypes.c_void_p]
            user32.SetProcessDpiAwarenessContext.restype = ctypes.c_int
            user32.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4))
        except Exception:
            pass
        user32.SendInput.argtypes = [
            ctypes.c_uint,
            ctypes.POINTER(_INPUT),
            ctypes.c_int,
        ]
        user32.SendInput.restype = ctypes.c_uint
        user32.GetForegroundWindow.argtypes = []
        user32.GetForegroundWindow.restype = ctypes.c_void_p
        user32.WindowFromPoint.argtypes = [_POINT]
        user32.WindowFromPoint.restype = ctypes.c_void_p
        user32.GetAncestor.argtypes = [ctypes.c_void_p, ctypes.c_uint]
        user32.GetAncestor.restype = ctypes.c_void_p
        user32.GetClassNameW.argtypes = [ctypes.c_void_p, ctypes.c_wchar_p, ctypes.c_int]
        user32.GetClassNameW.restype = ctypes.c_int
        user32.GetWindowRect.argtypes = [ctypes.c_void_p, ctypes.POINTER(_RECT)]
        user32.GetWindowRect.restype = ctypes.c_int
        user32.IsZoomed.argtypes = [ctypes.c_void_p]
        user32.IsZoomed.restype = ctypes.c_int
        user32.ShowWindow.argtypes = [ctypes.c_void_p, ctypes.c_int]
        user32.ShowWindow.restype = ctypes.c_int
        user32.SetWindowPos.argtypes = [
            ctypes.c_void_p,
            ctypes.c_void_p,
            ctypes.c_int,
            ctypes.c_int,
            ctypes.c_int,
            ctypes.c_int,
            ctypes.c_uint,
        ]
        user32.SetWindowPos.restype = ctypes.c_int
        user32.GetMonitorInfoW.argtypes = [ctypes.c_void_p, ctypes.POINTER(_MONITORINFO)]
        user32.GetMonitorInfoW.restype = ctypes.c_int
        return user32

    @property
    def recorded_actions(self) -> list[RecordedAction]:
        return list(self._actions)

    @property
    def left_button_down(self) -> bool:
        return self._left_button_down

    @property
    def grabbed_hwnd(self) -> int | None:
        return self._grabbed_hwnd

    def clear_recorded_actions(self) -> None:
        self._actions.clear()

    def _record(self, kind: str, **params: Any) -> RecordedAction:
        action = RecordedAction(kind=kind, params=dict(params))
        self._actions.append(action)
        return action

    def get_virtual_screen_bounds(self) -> ScreenRect:
        if self._injected_bounds is not None:
            return self._injected_bounds
        if self._injected_monitors:
            left = min(m.monitor_rect.left for m in self._injected_monitors)
            top = min(m.monitor_rect.top for m in self._injected_monitors)
            right = max(m.monitor_rect.right for m in self._injected_monitors)
            bottom = max(m.monitor_rect.bottom for m in self._injected_monitors)
            return ScreenRect(left, top, right, bottom)
        if self._user32 is not None:
            try:
                left = int(self._user32.GetSystemMetrics(SM_XVIRTUALSCREEN))
                top = int(self._user32.GetSystemMetrics(SM_YVIRTUALSCREEN))
                width = int(self._user32.GetSystemMetrics(SM_CXVIRTUALSCREEN))
                height = int(self._user32.GetSystemMetrics(SM_CYVIRTUALSCREEN))
                if width > 0 and height > 0:
                    return ScreenRect(left, top, left + width, top + height)
            except Exception:
                pass
        return ScreenRect(0, 0, 1920, 1080)

    def get_monitors(self) -> list[MonitorGeometry]:
        if self._injected_monitors is not None:
            return sorted(
                self._injected_monitors,
                key=lambda m: (m.monitor_rect.left, m.monitor_rect.top),
            )
        if self._user32 is not None:
            found: list[MonitorGeometry] = []
            monitor_enum_proc = ctypes.WINFUNCTYPE(
                ctypes.c_int,
                ctypes.c_void_p,
                ctypes.c_void_p,
                ctypes.POINTER(_RECT),
                ctypes.c_void_p,
            )

            def _cb(hmon: int, _hdc: int, _lprect: Any, _lparam: int) -> int:
                info = _MONITORINFO()
                info.cbSize = ctypes.sizeof(_MONITORINFO)
                if self._user32.GetMonitorInfoW(ctypes.c_void_p(hmon), ctypes.byref(info)):
                    found.append(
                        MonitorGeometry(
                            monitor_rect=ScreenRect(
                                info.rcMonitor.left,
                                info.rcMonitor.top,
                                info.rcMonitor.right,
                                info.rcMonitor.bottom,
                            ),
                            work_rect=ScreenRect(
                                info.rcWork.left,
                                info.rcWork.top,
                                info.rcWork.right,
                                info.rcWork.bottom,
                            ),
                            primary=bool(info.dwFlags & 1),
                        )
                    )
                return 1

            try:
                self._user32.EnumDisplayMonitors(0, 0, monitor_enum_proc(_cb), 0)
            except Exception:
                found = []
            if found:
                return sorted(found, key=lambda m: (m.monitor_rect.left, m.monitor_rect.top))

        bounds = self.get_virtual_screen_bounds()
        work = ScreenRect(bounds.left, bounds.top, bounds.right, max(bounds.top + 1, bounds.bottom - 40))
        return [MonitorGeometry(monitor_rect=bounds, work_rect=work, primary=True)]

    def map_normalized_to_screen(
        self,
        norm_x: float,
        norm_y: float,
        *,
        sensitivity: float = 1.0,
    ) -> tuple[int, int]:
        """Maps normalized [0, 1] camera coordinates to virtual desktop pixels with margin & sensitivity."""
        bounds = self.get_virtual_screen_bounds()
        span_x = max(1e-6, 1.0 - 2.0 * self.margin_x)
        span_y = max(1e-6, 1.0 - 2.0 * self.margin_y)
        u = (norm_x - self.margin_x) / span_x
        v = (norm_y - self.margin_y) / span_y
        sens = max(0.25, float(sensitivity))
        if abs(sens - 1.0) > 1e-6:
            u = 0.5 + (u - 0.5) * sens
            v = 0.5 + (v - 0.5) * sens
        u = _clamp01(u)
        v = _clamp01(v)
        px = bounds.left + int(round(u * max(1, bounds.width - 1)))
        py = bounds.top + int(round(v * max(1, bounds.height - 1)))
        return px, py

    def _send_inputs(self, inputs: list[_INPUT]) -> int:
        if self.dry_run or self._user32 is None or not inputs:
            return len(inputs)
        arr = (_INPUT * len(inputs))(*inputs)
        return int(self._user32.SendInput(len(inputs), arr, ctypes.sizeof(_INPUT)))

    def _mouse_input(self, *, dx: int = 0, dy: int = 0, mouse_data: int = 0, flags: int = 0) -> _INPUT:
        return _INPUT(
            type=INPUT_MOUSE,
            u=_INPUT_UNION(
                mi=_MOUSEINPUT(
                    dx=int(dx),
                    dy=int(dy),
                    mouseData=int(mouse_data) & 0xFFFFFFFF,
                    dwFlags=int(flags),
                    time=0,
                    dwExtraInfo=0,
                )
            ),
        )

    def _key_input(self, vk: int, *, key_up: bool = False) -> _INPUT:
        return _INPUT(
            type=INPUT_KEYBOARD,
            u=_INPUT_UNION(
                ki=_KEYBDINPUT(
                    wVk=int(vk),
                    wScan=0,
                    dwFlags=KEYEVENTF_KEYUP if key_up else 0,
                    time=0,
                    dwExtraInfo=0,
                )
            ),
        )

    def _to_absolute_coords(self, px: int, py: int) -> tuple[int, int]:
        bounds = self.get_virtual_screen_bounds()
        abs_x = int(round((px - bounds.left) * 65535.0 / max(1, bounds.width - 1)))
        abs_y = int(round((py - bounds.top) * 65535.0 / max(1, bounds.height - 1)))
        return max(0, min(65535, abs_x)), max(0, min(65535, abs_y))

    def move_cursor(
        self,
        norm_x: float,
        norm_y: float,
        *,
        sensitivity: float = 1.0,
        deadzone: float = 0.0,
        force: bool = False,
    ) -> RecordedAction | None:
        """Moves OS cursor via absolute virtual-desktop SendInput respecting deadzone."""
        if not force and deadzone > 0.0 and self._last_norm is not None:
            dist = math.hypot(norm_x - self._last_norm[0], norm_y - self._last_norm[1])
            if dist < deadzone:
                return None

        px, py = self.map_normalized_to_screen(norm_x, norm_y, sensitivity=sensitivity)
        if not force and self._last_cursor_px == (px, py):
            self._last_norm = (norm_x, norm_y)
            return None

        abs_x, abs_y = self._to_absolute_coords(px, py)
        self._send_inputs(
            [
                self._mouse_input(
                    dx=abs_x,
                    dy=abs_y,
                    flags=MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK,
                )
            ]
        )
        self._last_norm = (norm_x, norm_y)
        self._last_cursor_px = (px, py)
        return self._record("cursor_move", x=px, y=py, norm_x=round(norm_x, 4), norm_y=round(norm_y, 4))

    def left_click(
        self,
        norm_x: float | None = None,
        norm_y: float | None = None,
        *,
        sensitivity: float = 1.0,
    ) -> RecordedAction:
        if norm_x is not None and norm_y is not None:
            self.move_cursor(norm_x, norm_y, sensitivity=sensitivity, deadzone=0.0, force=True)
        self._send_inputs(
            [
                self._mouse_input(flags=MOUSEEVENTF_LEFTDOWN),
                self._mouse_input(flags=MOUSEEVENTF_LEFTUP),
            ]
        )
        self._left_button_down = False
        px, py = self._last_cursor_px or (0, 0)
        return self._record("left_click", x=px, y=py)

    def right_click(
        self,
        norm_x: float | None = None,
        norm_y: float | None = None,
        *,
        sensitivity: float = 1.0,
    ) -> RecordedAction:
        if norm_x is not None and norm_y is not None:
            self.move_cursor(norm_x, norm_y, sensitivity=sensitivity, deadzone=0.0, force=True)
        self._send_inputs(
            [
                self._mouse_input(flags=MOUSEEVENTF_RIGHTDOWN),
                self._mouse_input(flags=MOUSEEVENTF_RIGHTUP),
            ]
        )
        px, py = self._last_cursor_px or (0, 0)
        return self._record("right_click", x=px, y=py)

    def double_click(
        self,
        norm_x: float | None = None,
        norm_y: float | None = None,
        *,
        sensitivity: float = 1.0,
    ) -> RecordedAction:
        if norm_x is not None and norm_y is not None:
            self.move_cursor(norm_x, norm_y, sensitivity=sensitivity, deadzone=0.0, force=True)
        self._send_inputs(
            [
                self._mouse_input(flags=MOUSEEVENTF_LEFTDOWN),
                self._mouse_input(flags=MOUSEEVENTF_LEFTUP),
                self._mouse_input(flags=MOUSEEVENTF_LEFTDOWN),
                self._mouse_input(flags=MOUSEEVENTF_LEFTUP),
            ]
        )
        self._left_button_down = False
        px, py = self._last_cursor_px or (0, 0)
        return self._record("double_click", x=px, y=py)

    def drag_down(
        self,
        norm_x: float | None = None,
        norm_y: float | None = None,
        *,
        sensitivity: float = 1.0,
    ) -> RecordedAction:
        if norm_x is not None and norm_y is not None:
            self.move_cursor(norm_x, norm_y, sensitivity=sensitivity, deadzone=0.0, force=True)
        if not self._left_button_down:
            self._send_inputs([self._mouse_input(flags=MOUSEEVENTF_LEFTDOWN)])
            self._left_button_down = True
        px, py = self._last_cursor_px or (0, 0)
        return self._record("drag_down", x=px, y=py)

    def drag_up(
        self,
        norm_x: float | None = None,
        norm_y: float | None = None,
        *,
        sensitivity: float = 1.0,
    ) -> RecordedAction | None:
        if norm_x is not None and norm_y is not None:
            self.move_cursor(norm_x, norm_y, sensitivity=sensitivity, deadzone=0.0, force=True)
        if not self._left_button_down:
            return None
        self._send_inputs([self._mouse_input(flags=MOUSEEVENTF_LEFTUP)])
        self._left_button_down = False
        px, py = self._last_cursor_px or (0, 0)
        return self._record("drag_up", x=px, y=py)

    def scroll_vertical(self, delta_y: float) -> RecordedAction | None:
        """Scrolls vertically; positive delta_y (downward hand motion) scrolls down (negative WHEEL_DELTA)."""
        if not math.isfinite(delta_y) or abs(delta_y) < 1e-6:
            return None
        raw_wheel = int(round(-delta_y * WHEEL_DELTA))
        if raw_wheel == 0:
            raw_wheel = -WHEEL_DELTA if delta_y > 0 else WHEEL_DELTA
        wheel_delta = max(-10 * WHEEL_DELTA, min(10 * WHEEL_DELTA, raw_wheel))
        self._send_inputs([self._mouse_input(mouse_data=wheel_delta, flags=MOUSEEVENTF_WHEEL)])
        return self._record("scroll", wheel_delta=wheel_delta, direction="down" if wheel_delta < 0 else "up")

    def navigate_tab(self, direction: str) -> RecordedAction:
        """Sends Ctrl+Shift+Tab (left) or Ctrl+Tab (right) for tab/view swipes."""
        normalized = "left" if direction == "left" else "right"
        if normalized == "left":
            vk_seq = (VK_CONTROL, VK_SHIFT, VK_TAB)
        else:
            vk_seq = (VK_CONTROL, VK_TAB)
        inputs = [self._key_input(vk, key_up=False) for vk in vk_seq] + [
            self._key_input(vk, key_up=True) for vk in reversed(vk_seq)
        ]
        self._send_inputs(inputs)
        return self._record("navigate_tab", direction=normalized)

    def _get_window_class(self, hwnd: int) -> str:
        if self._user32 is None or not hwnd:
            return ""
        buf = ctypes.create_unicode_buffer(256)
        length = self._user32.GetClassNameW(ctypes.c_void_p(hwnd), buf, 256)
        return buf.value[:length] if length > 0 else ""

    def _get_window_rect(self, hwnd: int) -> ScreenRect | None:
        if self.dry_run or self._user32 is None:
            if self._grab_current_rect is not None:
                return self._grab_current_rect
            bounds = self.get_virtual_screen_bounds()
            return ScreenRect(
                bounds.left + 200,
                bounds.top + 120,
                bounds.left + 1200,
                bounds.top + 820,
            )
        rect = _RECT()
        if not self._user32.GetWindowRect(ctypes.c_void_p(hwnd), ctypes.byref(rect)):
            return None
        return ScreenRect(rect.left, rect.top, rect.right, rect.bottom)

    def _resolve_target_hwnd(self, px: int | None, py: int | None) -> int | None:
        if self.dry_run or self._user32 is None:
            return 1001
        hwnd = 0
        if px is not None and py is not None:
            pt = _POINT(int(px), int(py))
            child = self._user32.WindowFromPoint(pt)
            if child:
                root = self._user32.GetAncestor(ctypes.c_void_p(child), GA_ROOT)
                hwnd = int(root or child)
        if not hwnd:
            hwnd = int(self._user32.GetForegroundWindow() or 0)
        if not hwnd:
            return None
        if self._get_window_class(hwnd) in IGNORED_WINDOW_CLASSES:
            return None
        return hwnd

    def _find_monitor_for_rect(self, rect: ScreenRect) -> tuple[int, list[MonitorGeometry]]:
        monitors = self.get_monitors()
        cx = (rect.left + rect.right) // 2
        cy = (rect.top + rect.bottom) // 2
        for idx, mon in enumerate(monitors):
            if (
                mon.monitor_rect.left <= cx < mon.monitor_rect.right
                and mon.monitor_rect.top <= cy < mon.monitor_rect.bottom
            ):
                return idx, monitors
        return 0, monitors

    def _apply_window_bounds(self, hwnd: int, rect: ScreenRect, *, resize: bool) -> None:
        self._grab_current_rect = rect
        if self.dry_run or self._user32 is None:
            return
        flags = SWP_NOZORDER | SWP_NOACTIVATE
        if not resize:
            flags |= SWP_NOSIZE
        self._user32.SetWindowPos(
            ctypes.c_void_p(hwnd),
            None,
            int(rect.left),
            int(rect.top),
            int(rect.width),
            int(rect.height),
            flags,
        )

    def window_grab_start(
        self,
        norm_x: float | None = None,
        norm_y: float | None = None,
        *,
        sensitivity: float = 1.0,
    ) -> RecordedAction | None:
        px, py = (
            self.map_normalized_to_screen(norm_x, norm_y, sensitivity=sensitivity)
            if norm_x is not None and norm_y is not None
            else (self._last_cursor_px or (960, 540))
        )
        hwnd = self._resolve_target_hwnd(px, py)
        if hwnd is None:
            return None
        if not self.dry_run and self._user32 is not None:
            try:
                if self._user32.IsZoomed(ctypes.c_void_p(hwnd)):
                    self._user32.ShowWindow(ctypes.c_void_p(hwnd), SW_RESTORE)
            except Exception:
                pass
        rect = self._get_window_rect(hwnd)
        if rect is None:
            return None
        self._grabbed_hwnd = hwnd
        self._grab_origin_rect = rect
        self._grab_current_rect = rect
        self._grab_origin_px = (px, py)
        return self._record("window_grab_start", hwnd=hwnd, x=rect.left, y=rect.top)

    def window_grab_move(
        self,
        norm_x: float | None = None,
        norm_y: float | None = None,
        *,
        delta_x: float | None = None,
        delta_y: float | None = None,
        sensitivity: float = 1.0,
    ) -> RecordedAction | None:
        if self._grabbed_hwnd is None:
            self.window_grab_start(norm_x, norm_y, sensitivity=sensitivity)
        if self._grabbed_hwnd is None or self._grab_current_rect is None:
            return None

        bounds = self.get_virtual_screen_bounds()
        if delta_x is not None and delta_y is not None:
            dx_px = int(round(delta_x * bounds.width * max(0.5, sensitivity)))
            dy_px = int(round(delta_y * bounds.height * max(0.5, sensitivity)))
            cur = self._grab_current_rect
            new_left = cur.left + dx_px
            new_top = cur.top + dy_px
            new_rect = ScreenRect(new_left, new_top, new_left + cur.width, new_top + cur.height)
        elif norm_x is not None and norm_y is not None and self._grab_origin_rect is not None and self._grab_origin_px is not None:
            px, py = self.map_normalized_to_screen(norm_x, norm_y, sensitivity=sensitivity)
            dx_px = px - self._grab_origin_px[0]
            dy_px = py - self._grab_origin_px[1]
            orig = self._grab_origin_rect
            new_left = orig.left + dx_px
            new_top = orig.top + dy_px
            new_rect = ScreenRect(new_left, new_top, new_left + orig.width, new_top + orig.height)
        else:
            return None

        self._apply_window_bounds(self._grabbed_hwnd, new_rect, resize=False)
        return self._record(
            "window_move",
            hwnd=self._grabbed_hwnd,
            x=new_rect.left,
            y=new_rect.top,
            width=new_rect.width,
            height=new_rect.height,
        )

    def window_snap(self, direction: str, hwnd: int | None = None) -> RecordedAction | None:
        target = hwnd if hwnd is not None else (self._grabbed_hwnd or self._resolve_target_hwnd(None, None))
        if target is None:
            return None
        rect = self._get_window_rect(target)
        if rect is None:
            return None
        mon_idx, monitors = self._find_monitor_for_rect(rect)
        work = monitors[mon_idx].work_rect

        if direction == "maximize":
            if not self.dry_run and self._user32 is not None:
                self._user32.ShowWindow(ctypes.c_void_p(target), SW_MAXIMIZE)
            self._grab_current_rect = work
            return self._record("window_snap", hwnd=target, direction="maximize", x=work.left, y=work.top, width=work.width, height=work.height)

        if direction == "restore":
            if not self.dry_run and self._user32 is not None:
                self._user32.ShowWindow(ctypes.c_void_p(target), SW_RESTORE)
            return self._record("window_snap", hwnd=target, direction="restore")

        half_w = max(1, work.width // 2)
        if direction == "left":
            snapped = ScreenRect(work.left, work.top, work.left + half_w, work.bottom)
        else:
            snapped = ScreenRect(work.left + half_w, work.top, work.right, work.bottom)
        self._apply_window_bounds(target, snapped, resize=True)
        return self._record(
            "window_snap",
            hwnd=target,
            direction="left" if direction == "left" else "right",
            x=snapped.left,
            y=snapped.top,
            width=snapped.width,
            height=snapped.height,
        )

    def window_grab_end(
        self,
        norm_x: float | None = None,
        norm_y: float | None = None,
    ) -> RecordedAction | None:
        hwnd = self._grabbed_hwnd
        if hwnd is None:
            return None

        snap_action: RecordedAction | None = None
        if norm_x is not None and norm_x <= self.snap_edge_threshold:
            snap_action = self.window_snap("left", hwnd=hwnd)
        elif norm_x is not None and norm_x >= 1.0 - self.snap_edge_threshold:
            snap_action = self.window_snap("right", hwnd=hwnd)
        elif norm_y is not None and norm_y <= self.snap_edge_threshold:
            snap_action = self.window_snap("maximize", hwnd=hwnd)

        self._grabbed_hwnd = None
        self._grab_origin_rect = None
        self._grab_origin_px = None
        end_action = self._record("window_grab_end", hwnd=hwnd, snapped=snap_action is not None)
        return snap_action or end_action

    def window_fling(self, direction: str, hwnd: int | None = None) -> RecordedAction | None:
        """Flings a grabbed/foreground window to an adjacent monitor, or snaps when single-monitor."""
        target = hwnd if hwnd is not None else (self._grabbed_hwnd or self._resolve_target_hwnd(None, None))
        if target is None:
            return None
        rect = self._get_window_rect(target)
        if rect is None:
            return None

        mon_idx, monitors = self._find_monitor_for_rect(rect)
        step = -1 if direction == "left" else 1
        target_idx = mon_idx + step

        self._grabbed_hwnd = None
        self._grab_origin_rect = None
        self._grab_origin_px = None

        if 0 <= target_idx < len(monitors):
            dst = monitors[target_idx].work_rect
            width = min(rect.width, dst.width)
            height = min(rect.height, dst.height)
            new_left = dst.left + max(0, (dst.width - width) // 2)
            new_top = dst.top + max(0, (dst.height - height) // 2)
            moved = ScreenRect(new_left, new_top, new_left + width, new_top + height)
            self._apply_window_bounds(target, moved, resize=True)
            return self._record(
                "window_fling",
                hwnd=target,
                direction="left" if step < 0 else "right",
                target_monitor=target_idx,
                x=moved.left,
                y=moved.top,
                width=moved.width,
                height=moved.height,
            )

        return self.window_snap("left" if step < 0 else "right", hwnd=target)

    def release_active_inputs(self) -> list[RecordedAction]:
        """Safely releases any button/window latched by this controller without sending new clicks."""
        released: list[RecordedAction] = []
        if self._left_button_down:
            act = self.drag_up()
            if act is not None:
                released.append(act)
        if self._grabbed_hwnd is not None:
            hwnd = self._grabbed_hwnd
            self._grabbed_hwnd = None
            self._grab_origin_rect = None
            self._grab_origin_px = None
            released.append(self._record("window_grab_end", hwnd=hwnd, snapped=False))
        return released

    def execute_event(
        self,
        event: GestureDispatchEvent,
        *,
        config: VisionConfig,
        muted: bool,
        game_guard_paused: bool,
        clutch_active: bool = False,
    ) -> list[RecordedAction]:
        """Executes one FSM GestureDispatchEvent under strict safety gates."""
        if not is_execution_allowed(
            os_control_enabled=config.os_control_enabled,
            muted=muted,
            game_guard_paused=game_guard_paused,
            clutch_active=clutch_active,
        ):
            return self.release_active_inputs()

        if event.suppressed_by is not None:
            return self.release_active_inputs()

        px_norm = event.pointer.x if event.pointer is not None else None
        py_norm = event.pointer.y if event.pointer is not None else None
        sens = config.sensitivity
        executed: list[RecordedAction] = []

        if event.gesture == "pinch_click" and event.phase == "trigger":
            executed.append(self.left_click(px_norm, py_norm, sensitivity=sens))
        elif event.gesture == "pinch_drag":
            if event.phase == "start":
                executed.append(self.drag_down(px_norm, py_norm, sensitivity=sens))
            elif event.phase == "hold" and px_norm is not None and py_norm is not None:
                act = self.move_cursor(
                    px_norm, py_norm, sensitivity=sens, deadzone=config.deadzone
                )
                if act is not None:
                    executed.append(act)
            elif event.phase == "end":
                act = self.drag_up(px_norm, py_norm, sensitivity=sens)
                if act is not None:
                    executed.append(act)
        elif event.gesture == "right_click" and event.phase == "trigger":
            executed.append(self.right_click(px_norm, py_norm, sensitivity=sens))
        elif event.gesture == "double_click" and event.phase == "trigger":
            executed.append(self.double_click(px_norm, py_norm, sensitivity=sens))
        elif event.gesture == "scroll" and event.phase == "trigger":
            if event.delta_y is not None:
                act = self.scroll_vertical(event.delta_y)
                if act is not None:
                    executed.append(act)
        elif event.gesture == "swipe_left" and event.phase == "trigger":
            executed.append(self.navigate_tab("left"))
        elif event.gesture == "swipe_right" and event.phase == "trigger":
            executed.append(self.navigate_tab("right"))
        elif event.gesture == "window_grab":
            if event.phase == "start":
                act = self.window_grab_start(px_norm, py_norm, sensitivity=sens)
                if act is not None:
                    executed.append(act)
            elif event.phase == "hold":
                act = self.window_grab_move(
                    px_norm,
                    py_norm,
                    delta_x=event.delta_x,
                    delta_y=event.delta_y,
                    sensitivity=sens,
                )
                if act is not None:
                    executed.append(act)
            elif event.phase == "end":
                act = self.window_grab_end(px_norm, py_norm)
                if act is not None:
                    executed.append(act)
        elif event.gesture == "window_fling" and event.phase == "trigger":
            act = self.window_fling(event.target_direction or "right")
            if act is not None:
                executed.append(act)
        elif event.gesture == "estop":
            executed.extend(self.release_active_inputs())
        elif event.gesture == "clutch_pause" and event.phase == "start":
            executed.extend(self.release_active_inputs())

        return executed

    def apply_step_result(
        self,
        result: GestureStepResult,
        *,
        config: VisionConfig,
        muted: bool,
        game_guard_paused: bool,
    ) -> list[RecordedAction]:
        """Applies one full FSM step (continuous cursor tracking + discrete gesture events)."""
        if not is_execution_allowed(
            os_control_enabled=config.os_control_enabled,
            muted=muted,
            game_guard_paused=game_guard_paused,
            clutch_active=result.clutch_active,
        ):
            return self.release_active_inputs()

        if result.suppressed_by is not None:
            return self.release_active_inputs()

        executed: list[RecordedAction] = []
        handled_cursor_in_event = False

        for event in result.events:
            actions = self.execute_event(
                event,
                config=config,
                muted=muted,
                game_guard_paused=game_guard_paused,
                clutch_active=result.clutch_active,
            )
            executed.extend(actions)
            if event.gesture in (
                "pinch_click",
                "pinch_drag",
                "right_click",
                "double_click",
                "window_grab",
                "window_fling",
                "estop",
            ):
                handled_cursor_in_event = True

        if (
            not handled_cursor_in_event
            and result.pointer is not None
            and not result.pointer.frozen
            and result.active_gesture in ("point", "none")
        ):
            move_act = self.move_cursor(
                result.pointer.x,
                result.pointer.y,
                sensitivity=config.sensitivity,
                deadzone=config.deadzone,
            )
            if move_act is not None:
                executed.append(move_act)

        return executed
