import unittest
from rei.window_drag import WindowsWindowDrag


class Function:
    def __init__(self, function):
        self.function = function
    def __call__(self, *args):
        return self.function(*args)


class FakeWindows:
    def __init__(self, maximized=False):
        self.rect = [100, 100, 500, 400]
        self.moves = []
        self.shows = []
        self.maximized = maximized
        self.valid = True
        self.GetSystemMetrics = Function(lambda code: {76: -1920, 77: 0, 78: 3840, 79: 1080}[code])
        self.WindowFromPoint = Function(lambda point: 17)
        self.GetAncestor = Function(lambda hwnd, kind: hwnd)
        self.GetWindowLongW = Function(lambda hwnd, index: 0x00C00000)
        self.GetWindowRect = Function(self.get_rect)
        self.IsZoomed = Function(lambda hwnd: self.maximized)
        self.ShowWindow = Function(self.show)
        self.SetWindowPos = Function(self.move)
        self.IsWindow = Function(lambda hwnd: self.valid)
        # Monitor 1 left of monitor 2 (primary); nothing to the right.
        self.monitors = {1: (-1920, 0, 0, 1080), 2: (0, 0, 1920, 1080)}
        self.MonitorFromWindow = Function(lambda hwnd, flags: 2)
        self.MonitorFromPoint = Function(lambda point, flags: 1 if point.x < 0 else 2 if point.x < 1920 else 0)
        self.GetMonitorInfoW = Function(self.monitor_info)

    def monitor_info(self, monitor, pointer):
        left, top, right, bottom = self.monitors[monitor]
        info = pointer._obj
        info.rcMonitor.left, info.rcMonitor.top, info.rcMonitor.right, info.rcMonitor.bottom = left, top, right, bottom
        info.rcWork.left, info.rcWork.top, info.rcWork.right, info.rcWork.bottom = left, top, right, 1040
        return True

    def get_rect(self, hwnd, pointer):
        pointer._obj.left, pointer._obj.top, pointer._obj.right, pointer._obj.bottom = self.rect
        return True

    def show(self, hwnd, command):
        self.shows.append(command)
        return True

    def move(self, hwnd, after, x, y, width, height, flags):
        w, h = self.rect[2]-self.rect[0], self.rect[3]-self.rect[1]
        self.rect = [x, y, x+w, y+h]
        self.moves.append((x, y))
        return True


class WindowDragTests(unittest.TestCase):
    def test_grabbing_maximized_content_does_not_drop_title_bar_to_pointer(self):
        api = FakeWindows(maximized=True)
        api.rect = [0, 0, 1920, 1080]
        def restore(hwnd, command):
            api.shows.append(command)
            if command == 9:
                api.rect = [100, 100, 900, 700]
        api.ShowWindow = Function(restore)
        drag = WindowsWindowDrag(api)
        point = ((960+1920)/3839, 810/1079)
        rect = drag.begin(point)
        self.assertEqual(rect[:2], (560, 360))
        self.assertEqual(drag.move(point), rect)

    def test_moves_across_virtual_screens_and_keeps_pointer_offset(self):
        api = FakeWindows()
        drag = WindowsWindowDrag(api)
        start = ((200+1920)/3839, 200/1079)
        self.assertEqual(drag.begin(start), (100, 100, 500, 400))
        result = drag.move((100/3839, 300/1079))
        self.assertLess(result[0], -1700)
        self.assertEqual(result[1], 200)
        drag.finish()
        self.assertIsNone(drag.hwnd)

    def test_maximized_window_is_restored_then_remaximized(self):
        api = FakeWindows(maximized=True)
        drag = WindowsWindowDrag(api)
        drag.begin(((200+1920)/3839, 200/1079))
        self.assertEqual(api.shows, [9])
        drag.move((.1, .4))
        drag.finish()
        self.assertEqual(api.shows, [9, 3])

    def test_fling_moves_window_to_neighbor_monitor(self):
        api = FakeWindows()
        drag = WindowsWindowDrag(api)
        drag.begin(((200+1920)/3839, 200/1079))
        drag.finish(-1)
        self.assertEqual(api.rect[:2], [-1820, 100])

    def test_fling_without_neighbor_keeps_window(self):
        api = FakeWindows()
        drag = WindowsWindowDrag(api)
        drag.begin(((200+1920)/3839, 200/1079))
        drag.finish(1)
        self.assertEqual(api.rect[:2], [100, 100])

    def test_closed_window_is_released(self):
        api = FakeWindows()
        drag = WindowsWindowDrag(api)
        drag.begin(((200+1920)/3839, 200/1079))
        api.valid = False
        self.assertIsNone(drag.move((.4, .4)))
        self.assertIsNone(drag.hwnd)
