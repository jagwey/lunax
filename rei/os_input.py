"""Native Windows global mouse & keyboard controller via Win32 SendInput.

Provides zero-overhead cursor movement, click/drag, smooth scrolling, and
shortcut injection across the entire OS (even when Rei is minimized or
unfocused). Falls back cleanly to no-op/recording mode on non-Windows hosts
or when instantiated with dry_run=True for unit tests.
"""
from __future__ import annotations

import ctypes
import os
import sys
from ctypes import wintypes

INPUT_MOUSE = 0
INPUT_KEYBOARD = 1

MOUSEEVENTF_MOVE = 0x0001
MOUSEEVENTF_LEFTDOWN = 0x0002
MOUSEEVENTF_LEFTUP = 0x0004
MOUSEEVENTF_RIGHTDOWN = 0x0008
MOUSEEVENTF_RIGHTUP = 0x0010
MOUSEEVENTF_MIDDLEDOWN = 0x0020
MOUSEEVENTF_MIDDLEUP = 0x0040
MOUSEEVENTF_WHEEL = 0x0800
MOUSEEVENTF_ABSOLUTE = 0x8000

KEYEVENTF_EXTENDEDKEY = 0x0001
KEYEVENTF_KEYUP = 0x0002

WHEEL_DELTA = 120

VK_TAB = 0x09
VK_RETURN = 0x0D
VK_SHIFT = 0x10
VK_CONTROL = 0x11
VK_MENU = 0x12
VK_ESCAPE = 0x1B
VK_SPACE = 0x20
VK_PRIOR = 0x21
VK_NEXT = 0x22
VK_LEFT = 0x25
VK_UP = 0x26
VK_RIGHT = 0x27
VK_DOWN = 0x28
VK_VOLUME_MUTE = 0xAD
VK_VOLUME_DOWN = 0xAE
VK_VOLUME_UP = 0xAF
VK_MEDIA_PLAY_PAUSE = 0xB3

EXTENDED_VKS = frozenset({VK_PRIOR, VK_NEXT, VK_LEFT, VK_UP, VK_RIGHT, VK_DOWN})

if sys.platform == "win32":
    ULONG_PTR = ctypes.POINTER(ctypes.c_ulong) if ctypes.sizeof(ctypes.c_void_p) == 4 else ctypes.c_uint64

    class MOUSEINPUT(ctypes.Structure):
        _fields_ = [
            ("dx", wintypes.LONG),
            ("dy", wintypes.LONG),
            ("mouseData", wintypes.DWORD),
            ("dwFlags", wintypes.DWORD),
            ("time", wintypes.DWORD),
            ("dwExtraInfo", ctypes.c_size_t),
        ]

    class KEYBDINPUT(ctypes.Structure):
        _fields_ = [
            ("wVk", wintypes.WORD),
            ("wScan", wintypes.WORD),
            ("dwFlags", wintypes.DWORD),
            ("time", wintypes.DWORD),
            ("dwExtraInfo", ctypes.c_size_t),
        ]

    class HARDWAREINPUT(ctypes.Structure):
        _fields_ = [
            ("uMsg", wintypes.DWORD),
            ("wParamL", wintypes.WORD),
            ("wParamH", wintypes.WORD),
        ]

    class _INPUT_UNION(ctypes.Union):
        _fields_ = [
            ("mi", MOUSEINPUT),
            ("ki", KEYBDINPUT),
            ("hi", HARDWAREINPUT),
        ]

    class INPUT(ctypes.Structure):
        _anonymous_ = ("_input",)
        _fields_ = [
            ("type", wintypes.DWORD),
            ("_input", _INPUT_UNION),
        ]

    _USER32 = ctypes.WinDLL("user32", use_last_error=True)
    _USER32.SendInput.argtypes = (wintypes.UINT, ctypes.POINTER(INPUT), ctypes.c_int)
    _USER32.SendInput.restype = wintypes.UINT
    _USER32.GetForegroundWindow.restype = wintypes.HWND
    _USER32.GetWindowTextW.argtypes = (wintypes.HWND, wintypes.LPWSTR, ctypes.c_int)
    _USER32.GetWindowTextW.restype = ctypes.c_int
else:  # pragma: no cover - non-Windows fallback
    INPUT = None
    _USER32 = None


def map_normalized_coords(nx: float, ny: float, margin: float = 0.08) -> tuple[int, int]:
    """Map camera [0..1] pointer with edge padding to Win32 [0..65535] absolute coords."""
    m = max(0.0, min(0.30, float(margin)))
    span = max(0.2, 1.0 - 2.0 * m)
    tx = max(0.0, min(1.0, (float(nx) - m) / span))
    ty = max(0.0, min(1.0, (float(ny) - m) / span))
    return int(round(tx * 65535)), int(round(ty * 65535))


def foreground_info() -> dict:
    """Inspect active OS window title and whether it belongs to the Rei app."""
    if _USER32 is None:
        return {"title": "", "is_rei": False}
    try:
        hwnd = _USER32.GetForegroundWindow()
        if not hwnd:
            return {"title": "", "is_rei": False}
        buf = ctypes.create_unicode_buffer(256)
        length = _USER32.GetWindowTextW(hwnd, buf, 256)
        title = buf.value[:length] if length > 0 else ""
        low = title.strip().lower()
        is_rei = any(low == n or low.startswith(n + " ") or low.startswith(n + " —") or low.startswith(n + " -") for n in ("lunax", "rei"))
        return {"title": title, "is_rei": is_rei}
    except Exception:
        return {"title": "", "is_rei": False}


class OsInputController:
    """Dispatches system-wide mouse & keyboard actions via Win32 SendInput."""

    def __init__(self, dry_run: bool | None = None) -> None:
        if dry_run is None:
            dry_run = (sys.platform != "win32") or (os.environ.get("REI_TEST") == "1")
        self.dry_run = bool(dry_run)
        self.events: list[dict] = []
        self.last_send_ok: bool = True
        self.last_error: int = 0

    def _send(self, *items) -> bool:
        if self.dry_run or _USER32 is None or INPUT is None:
            self.last_send_ok = True
            self.last_error = 0
            return True
        ctypes.set_last_error(0)
        arr = (INPUT * len(items))(*items)
        sent = _USER32.SendInput(len(items), arr, ctypes.sizeof(INPUT))
        ok = sent == len(items)
        self.last_send_ok = ok
        self.last_error = 0 if ok else int(ctypes.get_last_error() or 0)
        return ok

    def _mouse_input(self, flags: int, dx: int = 0, dy: int = 0, data: int = 0):
        if INPUT is None:
            return None
        item = INPUT()
        item.type = INPUT_MOUSE
        item.mi = MOUSEINPUT(dx=dx, dy=dy, mouseData=data & 0xFFFFFFFF, dwFlags=flags, time=0, dwExtraInfo=0)
        return item

    def _key_input(self, vk: int, up: bool = False):
        if INPUT is None:
            return None
        flags = (KEYEVENTF_KEYUP if up else 0) | (KEYEVENTF_EXTENDEDKEY if vk in EXTENDED_VKS else 0)
        item = INPUT()
        item.type = INPUT_KEYBOARD
        item.ki = KEYBDINPUT(wVk=vk, wScan=0, dwFlags=flags, time=0, dwExtraInfo=0)
        return item

    def _record(self, kind: str, **payload) -> None:
        if self.dry_run:
            self.events.append({"kind": kind, **payload})
            if len(self.events) > 128:
                self.events.pop(0)

    def move_norm(self, nx: float, ny: float, margin: float = 0.08) -> tuple[int, int]:
        ax, ay = map_normalized_coords(nx, ny, margin=margin)
        self._record("move", x=ax, y=ay, nx=round(float(nx), 4), ny=round(float(ny), 4))
        item = self._mouse_input(MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE, dx=ax, dy=ay)
        if item is not None:
            self._send(item)
        return ax, ay

    def mouse_down(self, button: str = "left") -> bool:
        flag = MOUSEEVENTF_RIGHTDOWN if button == "right" else MOUSEEVENTF_LEFTDOWN
        self._record("down", button=button)
        item = self._mouse_input(flag)
        return self._send(item) if item is not None else True

    def mouse_up(self, button: str = "left") -> bool:
        flag = MOUSEEVENTF_RIGHTUP if button == "right" else MOUSEEVENTF_LEFTUP
        self._record("up", button=button)
        item = self._mouse_input(flag)
        return self._send(item) if item is not None else True

    def click(self, button: str = "left") -> bool:
        self._record("click", button=button)
        if self.dry_run or INPUT is None:
            return True
        if button == "right":
            down, up = self._mouse_input(MOUSEEVENTF_RIGHTDOWN), self._mouse_input(MOUSEEVENTF_RIGHTUP)
        else:
            down, up = self._mouse_input(MOUSEEVENTF_LEFTDOWN), self._mouse_input(MOUSEEVENTF_LEFTUP)
        return self._send(down, up)

    def double_click(self, button: str = "left") -> bool:
        self._record("double_click", button=button)
        if self.dry_run or INPUT is None:
            return True
        if button == "right":
            seq = (
                self._mouse_input(MOUSEEVENTF_RIGHTDOWN),
                self._mouse_input(MOUSEEVENTF_RIGHTUP),
                self._mouse_input(MOUSEEVENTF_RIGHTDOWN),
                self._mouse_input(MOUSEEVENTF_RIGHTUP),
            )
        else:
            seq = (
                self._mouse_input(MOUSEEVENTF_LEFTDOWN),
                self._mouse_input(MOUSEEVENTF_LEFTUP),
                self._mouse_input(MOUSEEVENTF_LEFTDOWN),
                self._mouse_input(MOUSEEVENTF_LEFTUP),
            )
        return self._send(*seq)

    def scroll(self, steps: float) -> bool:
        delta = int(round(float(steps) * WHEEL_DELTA))
        if delta == 0:
            return True
        self._record("scroll", steps=round(float(steps), 3), delta=delta)
        item = self._mouse_input(MOUSEEVENTF_WHEEL, data=delta)
        return self._send(item) if item is not None else True

    def hotkey(self, *vks: int) -> bool:
        if not vks:
            return True
        self._record("hotkey", vks=list(vks))
        if self.dry_run or INPUT is None:
            return True
        presses = [self._key_input(vk, up=False) for vk in vks]
        releases = [self._key_input(vk, up=True) for vk in reversed(vks)]
        return self._send(*(presses + releases))

    def press_key(self, vk: int) -> bool:
        return self.hotkey(vk)
