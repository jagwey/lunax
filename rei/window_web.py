"""Spider-Man web grab: move the OS window under the cursor and wrap it in an animated web.

The web is a click-through, topmost, per-pixel-alpha layered window that sits exactly on the
target's visible frame (DWM extended frame bounds, so it never spills onto invisible borders).
Its own thread polls the target rect every few ms, so it tracks moves and resizes from any
source, not only from the gesture. Non-Windows hosts and dry runs only record events.
"""
from __future__ import annotations

import ctypes
import math
import os
import sys
import threading
import time
from ctypes import wintypes

try:  # cv2/numpy ship with the vision stack; without them only the drag works.
    import cv2
    import numpy as np
except Exception:  # pragma: no cover
    cv2 = None
    np = None

_WIN = sys.platform == "win32"

SWP_NOSIZE = 0x0001
SWP_NOMOVE = 0x0002
SWP_NOZORDER = 0x0004
SWP_NOACTIVATE = 0x0010
SWP_SHOWWINDOW = 0x0040
SWP_ASYNCWINDOWPOS = 0x4000
HWND_TOP = 0
HWND_TOPMOST = -1
GW_HWNDNEXT = 2
GWL_EXSTYLE = -20
WS_POPUP = 0x80000000
WS_EX_TOPMOST = 0x00000008
WS_EX_TRANSPARENT = 0x00000020
WS_EX_TOOLWINDOW = 0x00000080
WS_EX_LAYERED = 0x00080000
WS_EX_NOACTIVATE = 0x08000000
SW_HIDE = 0
SW_SHOWNOACTIVATE = 4
SW_RESTORE = 9
ULW_ALPHA = 0x02
AC_SRC_ALPHA = 0x01
PM_REMOVE = 0x0001
DWMWA_EXTENDED_FRAME_BOUNDS = 9
DWMWA_CLOAKED = 14
SM_CXSCREEN = 0
SM_CYSCREEN = 1
SM_XVIRTUALSCREEN = 76
SM_YVIRTUALSCREEN = 77
SM_CXVIRTUALSCREEN = 78
SM_CYVIRTUALSCREEN = 79
_PER_MONITOR_V2 = ctypes.c_void_p(-4)
_SHELL_CLASSES = {"Progman", "WorkerW", "Shell_TrayWnd", "Shell_SecondaryTrayWnd", "LunaxWebOverlay"}

SHOOT_S = 0.22   # strands fly out from the grab point to the frame
WRAP_S = 0.24    # rings spin up and wrap the window
FADE_S = 0.18    # release fade

if _WIN:
    _u32 = ctypes.WinDLL("user32", use_last_error=True)
    _g32 = ctypes.WinDLL("gdi32", use_last_error=True)
    _dwm = ctypes.WinDLL("dwmapi")
    _k32 = ctypes.WinDLL("kernel32", use_last_error=True)

    class _BLEND(ctypes.Structure):
        _fields_ = [("op", ctypes.c_ubyte), ("flags", ctypes.c_ubyte), ("alpha", ctypes.c_ubyte), ("fmt", ctypes.c_ubyte)]

    class _BMIH(ctypes.Structure):
        _fields_ = [
            ("biSize", wintypes.DWORD), ("biWidth", wintypes.LONG), ("biHeight", wintypes.LONG),
            ("biPlanes", wintypes.WORD), ("biBitCount", wintypes.WORD), ("biCompression", wintypes.DWORD),
            ("biSizeImage", wintypes.DWORD), ("biXPelsPerMeter", wintypes.LONG), ("biYPelsPerMeter", wintypes.LONG),
            ("biClrUsed", wintypes.DWORD), ("biClrImportant", wintypes.DWORD),
        ]

    _WNDPROC = ctypes.WINFUNCTYPE(ctypes.c_ssize_t, wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM)

    class _WNDCLASS(ctypes.Structure):
        _fields_ = [
            ("style", wintypes.UINT), ("lpfnWndProc", _WNDPROC), ("cbClsExtra", ctypes.c_int),
            ("cbWndExtra", ctypes.c_int), ("hInstance", wintypes.HINSTANCE), ("hIcon", wintypes.HICON),
            ("hCursor", wintypes.HANDLE), ("hbrBackground", wintypes.HBRUSH), ("lpszMenuName", wintypes.LPCWSTR),
            ("lpszClassName", wintypes.LPCWSTR),
        ]

    _u32.SetThreadDpiAwarenessContext.restype = ctypes.c_void_p
    _u32.SetThreadDpiAwarenessContext.argtypes = (ctypes.c_void_p,)
    _u32.GetTopWindow.restype = wintypes.HWND
    _u32.GetTopWindow.argtypes = (wintypes.HWND,)
    _u32.GetWindow.restype = wintypes.HWND
    _u32.GetWindow.argtypes = (wintypes.HWND, wintypes.UINT)
    _u32.GetWindowLongW.restype = wintypes.LONG
    _u32.GetWindowLongW.argtypes = (wintypes.HWND, ctypes.c_int)
    _u32.GetClassNameW.argtypes = (wintypes.HWND, wintypes.LPWSTR, ctypes.c_int)
    _u32.GetWindowRect.argtypes = (wintypes.HWND, ctypes.POINTER(wintypes.RECT))
    _u32.GetWindowThreadProcessId.argtypes = (wintypes.HWND, ctypes.POINTER(wintypes.DWORD))
    _u32.SetWindowPos.argtypes = (wintypes.HWND, wintypes.HWND, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, wintypes.UINT)
    _u32.ShowWindow.argtypes = (wintypes.HWND, ctypes.c_int)
    _u32.IsWindow.argtypes = (wintypes.HWND,)
    _u32.IsWindowVisible.argtypes = (wintypes.HWND,)
    _u32.IsIconic.argtypes = (wintypes.HWND,)
    _u32.IsZoomed.argtypes = (wintypes.HWND,)
    _u32.GetCursorPos.argtypes = (ctypes.POINTER(wintypes.POINT),)
    _u32.DefWindowProcW.restype = ctypes.c_ssize_t
    _u32.DefWindowProcW.argtypes = (wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM)
    _u32.RegisterClassW.argtypes = (ctypes.POINTER(_WNDCLASS),)
    _u32.CreateWindowExW.restype = wintypes.HWND
    _u32.CreateWindowExW.argtypes = (
        wintypes.DWORD, wintypes.LPCWSTR, wintypes.LPCWSTR, wintypes.DWORD, ctypes.c_int, ctypes.c_int,
        ctypes.c_int, ctypes.c_int, wintypes.HWND, wintypes.HMENU, wintypes.HINSTANCE, wintypes.LPVOID,
    )
    _u32.PeekMessageW.argtypes = (ctypes.POINTER(wintypes.MSG), wintypes.HWND, wintypes.UINT, wintypes.UINT, wintypes.UINT)
    _u32.TranslateMessage.argtypes = (ctypes.POINTER(wintypes.MSG),)
    _u32.DispatchMessageW.argtypes = (ctypes.POINTER(wintypes.MSG),)
    _u32.GetDC.restype = wintypes.HDC
    _u32.GetDC.argtypes = (wintypes.HWND,)
    _u32.ReleaseDC.argtypes = (wintypes.HWND, wintypes.HDC)
    _u32.UpdateLayeredWindow.argtypes = (
        wintypes.HWND, wintypes.HDC, ctypes.POINTER(wintypes.POINT), ctypes.POINTER(wintypes.SIZE), wintypes.HDC,
        ctypes.POINTER(wintypes.POINT), wintypes.DWORD, ctypes.POINTER(_BLEND), wintypes.DWORD,
    )
    _g32.CreateCompatibleDC.restype = wintypes.HDC
    _g32.CreateCompatibleDC.argtypes = (wintypes.HDC,)
    _g32.CreateDIBSection.restype = wintypes.HBITMAP
    _g32.CreateDIBSection.argtypes = (wintypes.HDC, ctypes.c_void_p, wintypes.UINT, ctypes.POINTER(ctypes.c_void_p), wintypes.HANDLE, wintypes.DWORD)
    _g32.SelectObject.restype = wintypes.HGDIOBJ
    _g32.SelectObject.argtypes = (wintypes.HDC, wintypes.HGDIOBJ)
    _g32.DeleteObject.argtypes = (wintypes.HGDIOBJ,)
    _dwm.DwmGetWindowAttribute.argtypes = (wintypes.HWND, wintypes.DWORD, ctypes.c_void_p, wintypes.DWORD)
    _k32.GetModuleHandleW.restype = wintypes.HMODULE
    _k32.GetModuleHandleW.argtypes = (wintypes.LPCWSTR,)


def _dpi_aware() -> None:
    """Physical pixels for this thread, so DWM bounds and window rects share one coordinate space."""
    try:
        _u32.SetThreadDpiAwarenessContext(_PER_MONITOR_V2)
    except Exception:
        pass


def _window_rect(hwnd) -> tuple[int, int, int, int] | None:
    r = wintypes.RECT()
    if not _u32.GetWindowRect(hwnd, ctypes.byref(r)):
        return None
    return r.left, r.top, r.right, r.bottom


def _visible_rect(hwnd) -> tuple[int, int, int, int] | None:
    r = wintypes.RECT()
    if _dwm.DwmGetWindowAttribute(hwnd, DWMWA_EXTENDED_FRAME_BOUNDS, ctypes.byref(r), ctypes.sizeof(r)) == 0:
        return r.left, r.top, r.right, r.bottom
    return _window_rect(hwnd)


def _cloaked(hwnd) -> bool:
    v = wintypes.DWORD(0)
    _dwm.DwmGetWindowAttribute(hwnd, DWMWA_CLOAKED, ctypes.byref(v), ctypes.sizeof(v))
    return bool(v.value)


def _grabbable(hwnd, x: int, y: int) -> bool:
    if not _u32.IsWindowVisible(hwnd) or _u32.IsIconic(hwnd) or _cloaked(hwnd):
        return False
    ex = _u32.GetWindowLongW(hwnd, GWL_EXSTYLE) & 0xFFFFFFFF
    if ex & (WS_EX_TRANSPARENT | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE):
        return False  # click-through HUDs, tooltips, our own web overlay
    buf = ctypes.create_unicode_buffer(64)
    _u32.GetClassNameW(hwnd, buf, 64)
    if buf.value in _SHELL_CLASSES:
        return False
    rc = _visible_rect(hwnd)
    return bool(rc and rc[0] <= x < rc[2] and rc[1] <= y < rc[3] and rc[2] - rc[0] > 40 and rc[3] - rc[1] > 30)


def window_at(x: int, y: int):
    """Topmost real app window under a physical screen point (skips HUDs, desktop, taskbar)."""
    hwnd = _u32.GetTopWindow(None)
    while hwnd:
        if _grabbable(hwnd, x, y):
            return hwnd
        hwnd = _u32.GetWindow(hwnd, GW_HWNDNEXT)
    return None


def abs_to_px(ax: int, ay: int) -> tuple[int, int]:
    """SendInput absolute 0..65535 (primary monitor) to physical pixels."""
    w = _u32.GetSystemMetrics(SM_CXSCREEN)
    h = _u32.GetSystemMetrics(SM_CYSCREEN)
    return int(round(ax * (w - 1) / 65535.0)), int(round(ay * (h - 1) / 65535.0))


# ---------------------------------------------------------------- web drawing

def _anchors(w: int, h: int, ox: float, oy: float, n: int = 14) -> list[tuple[float, float]]:
    """Evenly spaced points on the frame border (corners included), ordered by angle around the hub."""
    per = 2.0 * (w + h)
    pts = []
    for i in range(n):
        d = per * i / n
        if d < w:
            pts.append((d, 0.0))
        elif d < w + h:
            pts.append((w - 1.0, d - w))
        elif d < 2 * w + h:
            pts.append((w - 1.0 - (d - w - h), h - 1.0))
        else:
            pts.append((0.0, h - 1.0 - (d - 2 * w - h)))
    near = 0.06 * min(w, h)  # a corner right next to an anchor makes a tiny knot
    for c in ((0.0, 0.0), (w - 1.0, 0.0), (w - 1.0, h - 1.0), (0.0, h - 1.0)):
        pts = [p for p in pts if math.hypot(p[0] - c[0], p[1] - c[1]) > near] + [c]
    pts.sort(key=lambda p: math.atan2(p[1] - oy, p[0] - ox))
    out = []
    for p in pts:  # spokes closer than ~5 degrees seen from the hub tangle the rings
        a = math.atan2(p[1] - oy, p[0] - ox)
        if out and abs(a - math.atan2(out[-1][1] - oy, out[-1][0] - ox)) < 0.09:
            continue
        out.append(p)
    return out


def _ease(t: float) -> float:
    t = max(0.0, min(1.0, t))
    return 1.0 - (1.0 - t) ** 3


def render_web(w: int, h: int, cx: float, cy: float, t: float, fade: float = 1.0):
    """Premultiplied BGRA web filling exactly w x h. t = seconds since grab, fade 0..1."""
    mask = np.zeros((h, w), np.uint8)
    core = np.zeros((h, w), np.uint8)
    ox, oy = cx * (w - 1), cy * (h - 1)
    anchors = _anchors(w, h, ox, oy)
    shoot = _ease(t / SHOOT_S)
    wrap = _ease((t - SHOOT_S * 0.6) / WRAP_S)
    thin = 1 if min(w, h) < 500 else 2
    sh = 4  # cv2 fixed-point subpixel bits for smooth AA

    def P(x, y):
        return (int(round(x * (1 << sh))), int(round(y * (1 << sh))))

    spokes = []
    for ax, ay in anchors:
        ex, ey = ox + (ax - ox) * shoot, oy + (ay - oy) * shoot
        spokes.append((ex, ey))
        cv2.line(mask, P(ox, oy), P(ex, ey), 70, thin + 4, cv2.LINE_AA, sh)
        cv2.line(core, P(ox, oy), P(ex, ey), 240, thin, cv2.LINE_AA, sh)

    rings = 7
    shown = wrap * rings
    for k in range(1, rings + 1):
        if shown <= k - 1:
            break
        frac = (k / rings) ** 1.15
        part = min(1.0, shown - (k - 1))
        segs = max(1, int(round(len(anchors) * part)))
        pts = [(ox + (ax - ox) * frac, oy + (ay - oy) * frac) for ax, ay in anchors]
        for i in range(segs):
            a, b = pts[i], pts[(i + 1) % len(pts)]
            mx, my = (a[0] + b[0]) / 2.0, (a[1] + b[1]) / 2.0
            sag = 0.10 + 0.04 * (k % 2)  # strands sag toward the hub like real silk
            qx, qy = mx + (ox - mx) * sag, my + (oy - my) * sag
            curve = [P((1 - s) ** 2 * a[0] + 2 * (1 - s) * s * qx + s * s * b[0],
                       (1 - s) ** 2 * a[1] + 2 * (1 - s) * s * qy + s * s * b[1]) for s in (0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875, 1.0)]
            arr = np.array(curve, np.int32).reshape(-1, 1, 2)
            cv2.polylines(mask, [arr], False, 55, thin + 3, cv2.LINE_AA, sh)
            cv2.polylines(core, [arr], False, 215, thin, cv2.LINE_AA, sh)

    if wrap > 0.0:  # silk wrapped tight around the frame edges
        edge = int(170 * wrap)
        cv2.rectangle(core, (0, 0), (w - 1, h - 1), edge, thin + 1, cv2.LINE_AA)
    np.maximum(mask, core, out=mask)
    if fade < 1.0:
        mask = (mask.astype(np.uint16) * int(max(0.0, fade) * 255) // 255).astype(np.uint8)
    out = np.empty((h, w, 4), np.uint8)
    out[..., 3] = mask
    out[..., 0] = mask                                   # premultiplied silver-blue silk
    out[..., 1] = (mask.astype(np.uint16) * 245 >> 8).astype(np.uint8)
    out[..., 2] = (mask.astype(np.uint16) * 232 >> 8).astype(np.uint8)
    return out


# ---------------------------------------------------------------- overlay thread

class _WebOverlay:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._wake = threading.Event()
        self._target = None
        self._grab_frac = (0.5, 0.5)
        self._t0 = 0.0
        self._release_at = 0.0
        self._thread: threading.Thread | None = None
        self.hwnd = None

    def attach(self, hwnd, frac: tuple[float, float]) -> None:
        with self._lock:
            self._target, self._grab_frac = hwnd, frac
            self._t0, self._release_at = time.perf_counter(), 0.0
        if self._thread is None or not self._thread.is_alive():
            self._thread = threading.Thread(target=self._run, daemon=True, name="lunax-web-overlay")
            self._thread.start()
        self._wake.set()

    def release(self) -> None:
        with self._lock:
            if self._target is not None and not self._release_at:
                self._release_at = time.perf_counter()
        self._wake.set()

    def poke(self) -> None:
        self._wake.set()

    def _run(self) -> None:
        _dpi_aware()
        try:  # default 15.6ms timer tick would turn every short wait below into ~16ms of lag
            ctypes.windll.winmm.timeBeginPeriod(1)
        except Exception:
            pass
        hinst = _k32.GetModuleHandleW(None)
        self._proc = _WNDPROC(lambda h, m, w, l: _u32.DefWindowProcW(h, m, w, l))
        wc = _WNDCLASS(lpfnWndProc=self._proc, hInstance=hinst, lpszClassName="LunaxWebOverlay")
        _u32.RegisterClassW(ctypes.byref(wc))
        ex = WS_EX_LAYERED | WS_EX_TRANSPARENT | WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE
        self.hwnd = _u32.CreateWindowExW(ex, "LunaxWebOverlay", "Lunax Web", WS_POPUP, 0, 0, 1, 1, None, None, hinst, None)
        screen = _u32.GetDC(None)
        mem = _g32.CreateCompatibleDC(screen)
        bmp = old = None
        bits = ctypes.c_void_p()
        size = (0, 0)
        last_rect = None
        shown = False
        msg = wintypes.MSG()
        blend = _BLEND(0, 0, 255, AC_SRC_ALPHA)
        while True:
            while _u32.PeekMessageW(ctypes.byref(msg), None, 0, 0, PM_REMOVE):
                _u32.TranslateMessage(ctypes.byref(msg))
                _u32.DispatchMessageW(ctypes.byref(msg))
            with self._lock:
                target, frac, t0, rel = self._target, self._grab_frac, self._t0, self._release_at
            now = time.perf_counter()
            fade = 1.0 if not rel else 1.0 - (now - rel) / FADE_S
            rc = _visible_rect(target) if target and _u32.IsWindow(target) and not _u32.IsIconic(target) else None
            if rc is None or fade <= 0.0:
                if rel or rc is None:
                    with self._lock:
                        if self._target == target and (self._release_at == rel):
                            self._target, self._release_at = None, 0.0
                if shown:
                    _u32.ShowWindow(self.hwnd, SW_HIDE)
                    shown = False
                last_rect = None
                self._wake.wait(0.25)
                self._wake.clear()
                continue
            w, h = max(1, rc[2] - rc[0]), max(1, rc[3] - rc[1])
            animating = (now - t0) < (SHOOT_S + WRAP_S) or rel
            if animating or (w, h) != size or last_rect is None:
                if (w, h) != size:
                    if bmp:
                        _g32.SelectObject(mem, old)
                        _g32.DeleteObject(bmp)
                    bmi = _BMIH(ctypes.sizeof(_BMIH), w, -h, 1, 32, 0, 0, 0, 0, 0, 0)
                    bmp = _g32.CreateDIBSection(screen, ctypes.byref(bmi), 0, ctypes.byref(bits), None, 0)
                    old = _g32.SelectObject(mem, bmp)
                    size = (w, h)
                img = render_web(w, h, frac[0], frac[1], now - t0, fade)
                ctypes.memmove(bits, img.ctypes.data, img.nbytes)
                pt, sz, src = wintypes.POINT(rc[0], rc[1]), wintypes.SIZE(w, h), wintypes.POINT(0, 0)
                _u32.UpdateLayeredWindow(self.hwnd, screen, ctypes.byref(pt), ctypes.byref(sz), mem,
                                         ctypes.byref(src), 0, ctypes.byref(blend), ULW_ALPHA)
            elif rc != last_rect:
                _u32.SetWindowPos(self.hwnd, HWND_TOPMOST, rc[0], rc[1], 0, 0, SWP_NOSIZE | SWP_NOACTIVATE)
            if not shown:
                _u32.SetWindowPos(self.hwnd, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_SHOWWINDOW)
                shown = True
            last_rect = rc
            # ~500 Hz rect polling while attached: follows moves and resizes from any source.
            self._wake.wait(0.002)
            self._wake.clear()


class WebGrab:
    """Gesture-driven window move. begin/update/end take SendInput absolute coords (0..65535)."""

    def __init__(self, dry_run: bool | None = None) -> None:
        if dry_run is None:
            dry_run = (not _WIN) or os.environ.get("REI_TEST") == "1"
        self.dry_run = bool(dry_run)
        self.events: list[dict] = []
        self.hwnd = None
        self._start = (0, 0)
        self._origin = (0, 0)
        self._overlay = _WebOverlay() if (_WIN and not self.dry_run and cv2 is not None) else None

    @property
    def active(self) -> bool:
        return self.hwnd is not None

    def begin(self, ax: int, ay: int) -> bool:
        if self.dry_run:
            self.hwnd = "dry"
            self._start = (ax, ay)
            self.events.append({"kind": "grab", "x": ax, "y": ay})
            return True
        _dpi_aware()
        px, py = abs_to_px(ax, ay)
        hwnd = window_at(px, py)
        if not hwnd:
            return False
        if _u32.IsZoomed(hwnd):
            _u32.ShowWindow(hwnd, SW_RESTORE)
            r = _window_rect(hwnd)
            if r:  # like a title-bar drag: restored window hangs centered under the hand
                _u32.SetWindowPos(hwnd, None, px - (r[2] - r[0]) // 2, py - 16, 0, 0, SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE)
        _u32.SetWindowPos(hwnd, HWND_TOP, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE)
        r = _window_rect(hwnd)
        vr = _visible_rect(hwnd)
        if not r or not vr:
            return False
        self.hwnd, self._start, self._origin = hwnd, (px, py), (r[0], r[1])
        if self._overlay is not None:
            fx = (px - vr[0]) / max(1, vr[2] - vr[0])
            fy = (py - vr[1]) / max(1, vr[3] - vr[1])
            self._overlay.attach(hwnd, (min(0.98, max(0.02, fx)), min(0.98, max(0.02, fy))))
        return True

    def update(self, ax: int, ay: int) -> None:
        if self.hwnd is None:
            return
        if self.dry_run:
            self.events.append({"kind": "move", "dx": ax - self._start[0], "dy": ay - self._start[1]})
            return
        if not _u32.IsWindow(self.hwnd):
            self.end()
            return
        _dpi_aware()
        px, py = abs_to_px(ax, ay)
        vx, vy = _u32.GetSystemMetrics(SM_XVIRTUALSCREEN), _u32.GetSystemMetrics(SM_YVIRTUALSCREEN)
        vw, vh = _u32.GetSystemMetrics(SM_CXVIRTUALSCREEN), _u32.GetSystemMetrics(SM_CYVIRTUALSCREEN)
        x = self._origin[0] + px - self._start[0]
        y = max(vy - 8, min(vy + vh - 60, self._origin[1] + py - self._start[1]))  # title bar stays reachable
        x = max(vx - 4000, min(vx + vw - 80, x))
        # Async so a hung app can never stall the vision thread; the overlay re-reads the real rect.
        _u32.SetWindowPos(self.hwnd, None, int(x), int(y), 0, 0, SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_ASYNCWINDOWPOS)
        if self._overlay is not None:
            self._overlay.poke()

    def end(self) -> None:
        if self.hwnd is None:
            return
        if self.dry_run:
            self.events.append({"kind": "release"})
        elif self._overlay is not None:
            self._overlay.release()
        self.hwnd = None
