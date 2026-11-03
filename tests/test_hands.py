import unittest
from rei.hands import HandController


def pointing():
    points = [(.5, .75, 0) for _ in range(21)]
    points[0] = (.5, .9, 0)
    points[4] = (.18, .55, 0)
    for mcp, pip, tip, x in ((5, 6, 8, .35), (9, 10, 12, .45), (13, 14, 16, .55), (17, 18, 20, .65)):
        points[mcp] = (x, .65, 0)
        points[pip] = (x, .5, 0)
        points[tip] = (x, .72, 0)
    points[8] = (.35, .2, 0)
    return points


def pinched():
    points = pointing()
    points[4] = (.37, .2, 0)
    return points


def fist():
    points = pointing()
    points[8] = (.35, .72, 0)
    return points


class HandControlTests(unittest.TestCase):
    def test_disabled_never_moves_or_clicks(self):
        self.assertEqual(HandController().update(pinched(), 1), [])

    def test_pointer_is_smoothed_and_clamped(self):
        control = HandController()
        events = control.update(pointing(), 0, enabled=True)
        pointer = next(e.value for e in events if e.kind == "move")
        self.assertTrue(all(0 < value < 1 for value in pointer))

    def test_short_pinch_clicks_only_on_release(self):
        control = HandController()
        first = control.update(pinched(), 0, enabled=True)
        held = control.update(pinched(), .2, enabled=True)
        self.assertNotIn("click", [e.kind for e in first + held])
        released = control.update(pointing(), .3, enabled=True)
        self.assertIn("click", [e.kind for e in released])

    def test_long_pinch_drags_and_lost_hand_releases(self):
        control = HandController()
        control.update(pinched(), 0, enabled=True)
        self.assertIn("down", [e.kind for e in control.update(pinched(), .8, enabled=True)])
        self.assertEqual(control.update(None, .9, enabled=True), [])  # one dropped frame is tolerated
        self.assertIn("up", [e.kind for e in control.update(None, 1.2, enabled=True)])
        self.assertFalse(control.dragging)

    def test_turning_control_off_releases_drag(self):
        control = HandController()
        control.update(pinched(), 0, enabled=True)
        control.update(pinched(), .8, enabled=True)
        self.assertIn("up", [e.kind for e in control.update(pinched(), .9, enabled=False)])

    def test_long_palm_toggles_pause(self):
        control = HandController()
        palm = pointing()
        for tip in (8, 12, 16, 20):
            palm[tip] = (palm[tip][0], .2, 0)
        control.update(palm, 0, enabled=True)
        control.update(palm, 1.6, enabled=True)
        self.assertTrue(control.paused)
        control.update(fist(), 2, enabled=True)
        control.update(fist(), 3, enabled=True)
        self.assertTrue(control.paused)
        control.update(pointing(), 4, enabled=True)
        control.update(palm, 5, enabled=True)
        control.update(palm, 6.6, enabled=True)
        self.assertFalse(control.paused)

    def test_two_fingers_scroll_and_do_not_click(self):
        control = HandController()
        points = pointing()
        points[12] = (.45, .2, 0)
        control.update(points, 0, enabled=True)
        points[9] = (.45, .6, 0)
        events = control.update(points, .1, enabled=True)
        self.assertTrue(any(e.kind == "scroll" and e.value > 0 for e in events))
        self.assertNotIn("click", [e.kind for e in events])

    def test_bad_landmarks_stop_control(self):
        points = pointing()
        points[8] = (float("nan"), .5, 0)
        self.assertEqual(HandController().update(points, 0, enabled=True), [])

    def test_fist_grabs_window_and_releases_when_hand_is_lost(self):
        control = HandController()
        self.assertNotIn('window_begin', [e.kind for e in control.update(fist(), 1, enabled=True)])
        self.assertIn('window_begin', [e.kind for e in control.update(fist(), 1.2, enabled=True)])
        self.assertIn('window_move', [e.kind for e in control.update(fist(), 1.3, enabled=True)])
        self.assertEqual(control.update(None, 1.4, enabled=True), [])
        self.assertIn('window_end', [e.kind for e in control.update(None, 1.7, enabled=True)])
        self.assertFalse(control.window_dragging)

    def test_fast_fist_throw_flings_to_next_monitor(self):
        control = HandController()
        control.update(fist(), 1, enabled=True)
        control.update(fist(), 1.2, enabled=True)
        for t, x in ((1.3, .55), (1.4, .75)):
            points = fist()
            points[9] = (x, .65, 0)
            control.update(points, t, enabled=True)
        palm = pointing()
        for tip in (8, 12, 16, 20):
            palm[tip] = (palm[tip][0], .2, 0)
        ends = [e for e in control.update(palm, 1.45, enabled=True) if e.kind == 'window_end']
        self.assertEqual(ends[0].value, 1)
