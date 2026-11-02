"""Opt-in read-only Win32 observation. UIA actions and screenshots are future ports."""
import ctypes
from ctypes import wintypes
import sys


def foreground_window(args: dict) -> dict:
    if sys.platform != "win32":
        raise OSError("Windows 11 gerekli")
    user32 = ctypes.WinDLL("user32", use_last_error=True)
    user32.GetForegroundWindow.restype = wintypes.HWND
    user32.GetWindowTextLengthW.argtypes = [wintypes.HWND]
    user32.GetWindowTextW.argtypes = [wintypes.HWND, wintypes.LPWSTR, ctypes.c_int]
    hwnd = user32.GetForegroundWindow()
    if not hwnd:
        return {"title": ""}
    title = ctypes.create_unicode_buffer(user32.GetWindowTextLengthW(hwnd) + 1)
    user32.GetWindowTextW(hwnd, title, len(title))
    return {"title": title.value}
