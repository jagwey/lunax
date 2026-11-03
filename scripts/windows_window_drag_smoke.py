"""Exercise Win32 dragging on a window created only for this CI test."""
import ctypes
from ctypes import wintypes
from pathlib import Path
import sys

root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root / 'desktop'))
sys.path.insert(0, str(root))
from PySide6.QtCore import Qt
from PySide6.QtWidgets import QApplication, QWidget
from rei.window_drag import WindowsWindowDrag
from ui.window_outline import WindowOutline

app = QApplication([])
window = QWidget(None, Qt.Window | Qt.WindowStaysOnTopHint)
window.setWindowTitle('REI automated window drag test')
window.setGeometry(180, 160, 400, 300)
window.show()
window.raise_()
window.activateWindow()
app.processEvents()
drag = WindowsWindowDrag()
rect = wintypes.RECT()
assert drag.user.GetWindowRect(int(window.winId()), ctypes.byref(rect))
x, y = (rect.left + rect.right) // 2, (rect.top + rect.bottom) // 2
hit = drag.user.GetAncestor(drag.user.WindowFromPoint(wintypes.POINT(x, y)), 2)
if int(hit or 0) != int(window.winId()):
    print('Win32 desktop hit testing unavailable on this runner; simulated tests cover logic.')
else:
    left, top, width, height = (drag.user.GetSystemMetrics(i) for i in (76, 77, 78, 79))
    initial = ((x-left)/max(1,width-1), (y-top)/max(1,height-1))
    selected = drag.begin(initial)
    assert selected and drag.hwnd
    outline = WindowOutline()
    outline.show_rect(selected)
    app.processEvents()
    assert outline.isVisible(), 'Window outline did not appear'
    moved = drag.move(((x+50-left)/max(1,width-1), (y+40-top)/max(1,height-1)))
    assert moved and abs(moved[0] - selected[0] - 50) <= 2
    assert abs(moved[1] - selected[1] - 40) <= 2
    drag.finish()
    outline.show_rect(None)
    assert not outline.isVisible() and drag.hwnd is None
    outline.close()
    print('Win32 window selection, movement and visual outline: OK')
window.close()
app.quit()
