"""Read-only desktop icon bounds via UI Automation, off the GUI thread."""
import time
from PySide6.QtCore import QThread, Signal, QTimer, QRect, QPoint

_ACTIVE = set()

class IconScan(QThread):
    ready = Signal(object)
    def run(self):
        bounds = []
        try:
            import ctypes
            from ctypes import wintypes
            import comtypes
            from comtypes.client import CreateObject, GetModule
            comtypes.CoInitialize()
            try:
                GetModule('UIAutomationCore.dll')
                from comtypes.gen.UIAutomationClient import IUIAutomation
                automation = CreateObject('{FF48DBA4-60EF-4201-AA87-54103EEF594E}', interface=IUIAutomation)
                user = ctypes.WinDLL('user32')
                user.FindWindowExW.argtypes = [wintypes.HWND,wintypes.HWND,wintypes.LPCWSTR,wintypes.LPCWSTR]
                user.FindWindowExW.restype = wintypes.HWND
                callback = ctypes.WINFUNCTYPE(wintypes.BOOL,wintypes.HWND,wintypes.LPARAM)
                user.EnumWindows.argtypes = [callback,wintypes.LPARAM]
                views = []
                def visit(hwnd, unused):
                    shell = user.FindWindowExW(hwnd,None,'SHELLDLL_DefView',None)
                    view = user.FindWindowExW(shell,None,'SysListView32',None) if shell else None
                    if view: views.append(view)
                    return True
                user.EnumWindows(callback(visit),0)
                user.WindowFromPoint.argtypes = [wintypes.POINT]
                user.WindowFromPoint.restype = wintypes.HWND
                for view in views:
                    root = automation.ElementFromHandle(view)
                    items = root.FindAll(2, automation.CreatePropertyCondition(30003,50007))
                    for i in range(min(items.Length,256)):
                        r = items.GetElement(i).CurrentBoundingRectangle
                        if r.right > r.left and r.bottom > r.top and user.WindowFromPoint(wintypes.POINT((r.left+r.right)//2,(r.top+r.bottom)//2)) == view:
                            bounds.append((r.left,r.top,r.right-r.left,r.bottom-r.top))
            finally:
                comtypes.CoUninitialize()
        except Exception:
            pass  # Unsupported desktop/accessibility: ordinary floor remains available.
        self.ready.emit(bounds)

class IconPerches:
    def __init__(self, character):
        self.character = character
        self.rects = []
        self.updated = 0
        self.worker = None
        self.timer = QTimer(character)
        self.timer.timeout.connect(self.scan)
        self.timer.start(4000)
    def scan(self):
        if not self.character.isVisible() or (self.worker and self.worker.isRunning()): return
        self.worker = IconScan()
        worker = self.worker
        _ACTIVE.add(worker)
        worker.finished.connect(lambda: _ACTIVE.discard(worker))
        self.worker.ready.connect(self.accept)
        self.worker.finished.connect(self.worker.deleteLater)
        self.worker.finished.connect(lambda: setattr(self,'worker',None))
        self.worker.start()
    def accept(self, bounds):
        from PySide6.QtGui import QGuiApplication
        from rei.screen_map import physical_to_logical
        screens = [(*s.geometry().getRect(), s.devicePixelRatio()) for s in QGuiApplication.screens()]
        self.rects = [QRect(*r) for r in (physical_to_logical(b, screens) for b in bounds) if r]
        self.updated = time.monotonic()
    def ground(self, height, fallback):
        if time.monotonic()-self.updated > 8: return fallback
        c = self.character
        feet = c.y()+height-c.ground_offset
        tops = [r.top()-height+c.ground_offset for r in self.rects
                if r.left() <= c.x()+c.width()//2 <= r.right() and feet <= r.top()+12]
        return min([fallback]+tops)
