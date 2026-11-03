"""Move an explicitly selected top-level Windows window over the virtual desktop."""
import ctypes
from ctypes import wintypes


class WindowsWindowDrag:
    def __init__(self, user=None):
        self.user = user if user is not None else ctypes.WinDLL('user32', use_last_error=True)
        self.user.WindowFromPoint.argtypes = [wintypes.POINT]
        self.user.WindowFromPoint.restype = wintypes.HWND
        self.user.GetAncestor.argtypes = [wintypes.HWND, wintypes.UINT]
        self.user.GetAncestor.restype = wintypes.HWND
        self.user.GetWindowRect.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.RECT)]
        self.user.GetWindowRect.restype = wintypes.BOOL
        self.user.GetWindowLongW.argtypes = [wintypes.HWND, ctypes.c_int]
        self.user.GetWindowLongW.restype = ctypes.c_long
        self.user.IsZoomed.argtypes = [wintypes.HWND]
        self.user.ShowWindow.argtypes = [wintypes.HWND, ctypes.c_int]
        self.user.SetWindowPos.argtypes = [wintypes.HWND, wintypes.HWND, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, wintypes.UINT]
        self.user.SetWindowPos.restype = wintypes.BOOL
        self.user.IsWindow.argtypes = [wintypes.HWND]
        self.user.IsWindow.restype = wintypes.BOOL
        self.hwnd = None
        self.maximized = False
        self.offset = (0, 0)

    def screen_point(self, point):
        left, top, width, height = (self.user.GetSystemMetrics(i) for i in (76, 77, 78, 79))
        return (left + round(point[0] * max(0, width - 1)), top + round(point[1] * max(0, height - 1)))

    def _rect(self):
        rect = wintypes.RECT()
        if not self.hwnd or not self.user.GetWindowRect(self.hwnd, ctypes.byref(rect)):
            return None
        return (rect.left, rect.top, rect.right, rect.bottom)

    def begin(self, point):
        self.finish()
        x, y = self.screen_point(point)
        hwnd = self.user.GetAncestor(self.user.WindowFromPoint(wintypes.POINT(x, y)), 2)
        if not hwnd or not (self.user.GetWindowLongW(hwnd, -16) & 0x00C00000):
            return None
        self.hwnd = hwnd
        rect = self._rect()
        if rect is None:
            self.hwnd = None
            return None
        self.maximized = bool(self.user.IsZoomed(hwnd))
        if self.maximized:
            horizontal = max(0.0, min(1.0, (x - rect[0]) / max(1, rect[2] - rect[0])))
            self.user.ShowWindow(hwnd, 9)  # SW_RESTORE; restore maximization on release.
            restored = self._rect()
            if restored is None:
                self.hwnd = None
                return None
            left = x - round(horizontal * (restored[2] - restored[0]))
            top = y - min(24, max(0, y - rect[1]))
            if not self.user.SetWindowPos(hwnd, None, left, top, 0, 0, 0x0015):
                self.finish()
                return None
            rect = self._rect()
        self.offset = (x - rect[0], y - rect[1])
        return rect

    def move(self, point):
        if not self.hwnd or not self.user.IsWindow(self.hwnd):
            self.hwnd = None
            self.maximized = False
            return None
        x, y = self.screen_point(point)
        if not self.user.SetWindowPos(self.hwnd, None, x - self.offset[0], y - self.offset[1], 0, 0, 0x0015):
            self.finish()
            return None
        return self._rect()

    def finish(self):
        if self.hwnd and self.maximized and self.user.IsWindow(self.hwnd):
            self.user.ShowWindow(self.hwnd, 3)  # SW_MAXIMIZE on the destination monitor.
        self.hwnd = None
        self.maximized = False
