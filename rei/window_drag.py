"""Move an explicitly selected top-level Windows window over the virtual desktop."""
import ctypes
from ctypes import wintypes


class MONITORINFO(ctypes.Structure):
    _fields_ = [('cbSize', wintypes.DWORD), ('rcMonitor', wintypes.RECT), ('rcWork', wintypes.RECT), ('dwFlags', wintypes.DWORD)]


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
        self.user.MonitorFromWindow.argtypes = [wintypes.HWND, wintypes.DWORD]
        self.user.MonitorFromWindow.restype = wintypes.HANDLE
        self.user.MonitorFromPoint.argtypes = [wintypes.POINT, wintypes.DWORD]
        self.user.MonitorFromPoint.restype = wintypes.HANDLE
        self.user.GetMonitorInfoW.argtypes = [wintypes.HANDLE, ctypes.POINTER(MONITORINFO)]
        self.user.GetMonitorInfoW.restype = wintypes.BOOL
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
            vertical = max(0.0, min(1.0, (y - rect[1]) / max(1, rect[3] - rect[1])))
            self.user.ShowWindow(hwnd, 9)  # SW_RESTORE; restore maximization on release.
            restored = self._rect()
            if restored is None:
                self.hwnd = None
                return None
            left = x - round(horizontal * (restored[2] - restored[0]))
            # Selection is allowed anywhere inside a window, not just its title bar.
            # Retain the relative grab position when restoring its smaller rectangle.
            top = y - round(vertical * (restored[3] - restored[1]))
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

    def _monitor(self, monitor):
        info = MONITORINFO(cbSize=ctypes.sizeof(MONITORINFO))
        if not monitor or not self.user.GetMonitorInfoW(monitor, ctypes.byref(info)):
            return None
        return [(r.left, r.top, r.right, r.bottom) for r in (info.rcMonitor, info.rcWork)]

    def _throw(self, direction):
        rect = self._rect()
        current = self._monitor(self.user.MonitorFromWindow(self.hwnd, 2))  # MONITOR_DEFAULTTONEAREST
        if rect is None or current is None:
            return
        screen, work = current
        edge = screen[2] if direction > 0 else screen[0] - 1
        target = self._monitor(self.user.MonitorFromPoint(wintypes.POINT(edge, (screen[1] + screen[3]) // 2), 0))
        if target is None:  # no monitor on that side
            return
        width, height = rect[2] - rect[0], rect[3] - rect[1]
        to = target[1]
        place = lambda pos, start, end, to_start, to_end, size: to_start + round(
            min(1.0, max(0.0, (pos - start) / max(1, end - start - size))) * max(0, to_end - to_start - size))
        self.user.SetWindowPos(self.hwnd, None, place(rect[0], work[0], work[2], to[0], to[2], width),
                               place(rect[1], work[1], work[3], to[1], to[3], height), 0, 0, 0x0015)

    def finish(self, fling=0):
        if self.hwnd and self.user.IsWindow(self.hwnd):
            if fling:
                self._throw(fling)  # keep the window's relative spot on the next monitor
            if self.maximized:
                self.user.ShowWindow(self.hwnd, 3)  # SW_MAXIMIZE on the destination monitor.
        self.hwnd = None
        self.maximized = False
