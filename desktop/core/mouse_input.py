"""Low-latency mouse input adapter for the hand-control worker."""
from __future__ import annotations

import ctypes
import sys
from ctypes import wintypes


class MouseInput:
    """Use Win32 SendInput on Windows and retain a PyAutoGUI fallback elsewhere."""

    def __init__(self) -> None:
        self._fallback = None
        self._user32 = None
        self._input_type = None
        self._mouse_input = None
        self._input = None
        if sys.platform == "win32":
            self._configure_windows()
        else:
            import pyautogui
            self._fallback = pyautogui

    def _configure_windows(self) -> None:
        class MOUSEINPUT(ctypes.Structure):
            _fields_ = [
                ("dx", wintypes.LONG),
                ("dy", wintypes.LONG),
                ("mouseData", wintypes.DWORD),
                ("dwFlags", wintypes.DWORD),
                ("time", wintypes.DWORD),
                ("dwExtraInfo", ctypes.c_void_p),
            ]

        class INPUT_UNION(ctypes.Union):
            _fields_ = [("mi", MOUSEINPUT)]

        class INPUT(ctypes.Structure):
            _anonymous_ = ("union",)
            _fields_ = [
                ("type", wintypes.DWORD),
                ("union", INPUT_UNION),
            ]

        self._user32 = ctypes.windll.user32
        self._input_type = 0
        self._mouse_input = MOUSEINPUT
        self._input = INPUT

    @property
    def is_native(self) -> bool:
        return self._user32 is not None

    def size(self) -> tuple[int, int]:
        if self._user32 is not None:
            return (
                int(self._user32.GetSystemMetrics(78)),
                int(self._user32.GetSystemMetrics(79)),
            )
        return tuple(self._fallback.size())

    @staticmethod
    def normalize_absolute(
        x: int,
        y: int,
        *,
        left: int,
        top: int,
        width: int,
        height: int,
    ) -> tuple[int, int]:
        """Map virtual-screen pixels to the 0..65535 SendInput range."""
        safe_width = max(int(width), 1)
        safe_height = max(int(height), 1)
        clamped_x = max(int(left), min(int(left) + safe_width - 1, int(x)))
        clamped_y = max(int(top), min(int(top) + safe_height - 1, int(y)))
        normalized_x = round((clamped_x - int(left)) * 65535 / max(safe_width - 1, 1))
        normalized_y = round((clamped_y - int(top)) * 65535 / max(safe_height - 1, 1))
        return normalized_x, normalized_y

    def _send(self, flags: int, *, dx: int = 0, dy: int = 0, data: int = 0) -> None:
        if self._user32 is None:
            raise RuntimeError("native mouse input is unavailable")
        event = self._input(
            type=self._input_type,
            mi=self._mouse_input(
                dx=dx,
                dy=dy,
                mouseData=data,
                dwFlags=flags,
                time=0,
                dwExtraInfo=None,
            ),
        )
        sent = self._user32.SendInput(1, ctypes.byref(event), ctypes.sizeof(event))
        if sent != 1:
            raise ctypes.WinError()

    def move_to(self, x: int, y: int) -> None:
        if self._user32 is None:
            self._fallback.moveTo(x, y)
            return
        left = int(self._user32.GetSystemMetrics(76))
        top = int(self._user32.GetSystemMetrics(77))
        width, height = self.size()
        normalized_x, normalized_y = self.normalize_absolute(
            x,
            y,
            left=left,
            top=top,
            width=width,
            height=height,
        )
        self._send(0x0001 | 0x4000 | 0x8000, dx=normalized_x, dy=normalized_y)

    def click(self, button: str = "left") -> None:
        if self._user32 is None:
            self._fallback.click(button=button)
            return
        down, up = {
            "left": (0x0002, 0x0004),
            "right": (0x0008, 0x0010),
            "middle": (0x0020, 0x0040),
        }[button]
        self._send(down)
        self._send(up)

    def double_click(self) -> None:
        if self._user32 is None:
            self._fallback.doubleClick()
            return
        self.click()
        self.click()

    def mouse_down(self) -> None:
        if self._user32 is None:
            self._fallback.mouseDown()
            return
        self._send(0x0002)

    def mouse_up(self) -> None:
        if self._user32 is None:
            self._fallback.mouseUp()
            return
        self._send(0x0004)

    def scroll(self, amount: int) -> None:
        if self._user32 is None:
            self._fallback.scroll(amount)
            return
        self._send(0x0800, data=int(amount) * 120)


def create_mouse_input() -> MouseInput:
    return MouseInput()
