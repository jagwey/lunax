"""Click-through, theme-contrasting feedback around a grabbed window."""
import ctypes
from ctypes import wintypes
import re
from PySide6.QtCore import Qt, QRect
from PySide6.QtGui import QColor, QPainter, QPen
from PySide6.QtWidgets import QWidget
from core.config_manager import ConfigManager
from ui.theme import load_theme_palette


def outline_color(background):
    match = re.match(r'rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)', background or '')
    color = QColor(*(int(value) for value in match.groups())) if match else QColor(background or '')
    if not color.isValid():
        color = QColor('#101820')
    light = .2126 * color.red() + .7152 * color.green() + .0722 * color.blue()
    return QColor('#0053bf' if light > 140 else '#00f0ff')


class WindowOutline(QWidget):
    def __init__(self):
        super().__init__(None, Qt.Tool | Qt.FramelessWindowHint | Qt.WindowStaysOnTopHint | Qt.WindowTransparentForInput)
        self.setAttribute(Qt.WA_TranslucentBackground)
        self.setAttribute(Qt.WA_ShowWithoutActivating)
        self.color = outline_color(load_theme_palette(ConfigManager.get('ui_theme_preset', 'default')).colors.get('bg_main', ''))

    def show_rect(self, rect):
        if rect is None:
            self.hide()
            return
        left, top, right, bottom = rect
        if right <= left or bottom <= top:
            self.hide()
            return
        if not self.isVisible():
            self.show()
        # Native window and hand coordinates share Windows' virtual-screen space.
        set_pos = ctypes.windll.user32.SetWindowPos
        set_pos.argtypes = [wintypes.HWND, wintypes.HWND, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, wintypes.UINT]
        set_pos.restype = wintypes.BOOL
        if not set_pos(int(self.winId()), wintypes.HWND(-1), left, top, right-left, bottom-top, 0x0010):
            self.hide()
            return
        self.update()

    def paintEvent(self, event):
        painter = QPainter(self)
        painter.setPen(QPen(QColor('#000000'), 7))
        painter.drawRect(self.rect().adjusted(4, 4, -5, -5))
        painter.setPen(QPen(self.color, 3))
        painter.drawRect(self.rect().adjusted(4, 4, -5, -5))

        badge = QRect(10, 10, min(360, self.width()-20), 30)
        painter.fillRect(badge, QColor('#071d25'))
        painter.setPen(self.color)
        painter.drawText(badge, Qt.AlignCenter, 'PENCERE TUTULDU • Sol avucu aç: bırak')
