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


def palm():
    points = pointing()
    for tip in (8, 12, 16, 20):
        points[tip] = (points[tip][0], .2, 0)
    return points


def rock():
    points = pointing()
    points[20] = (.65, .2, 0)
    return points


def run(control, hands, t, n=4, dt=.05):
    """Feed the same hands for n frames (one debounce window); returns events and the next time."""
    events = []
    for i in range(n):
        events += control.update(hands, t + i * dt, enabled=True)
    return [e.kind for e in events], t + n * dt


class HandControlTests(unittest.TestCase):
    def test_disabled_never_moves_or_clicks(self):
        self.assertEqual(HandController().update({"Right": pointing(), "Left": pinched()}, 1), [])

    def test_right_index_moves_clamped_pointer(self):
        events = HandController().update({"Right": pointing()}, 0, enabled=True)
        pointer = next(e.value for e in events if e.kind == "move")
        self.assertTrue(all(0 < value < 1 for value in pointer))

    def test_right_fist_freezes_cursor(self):
        self.assertEqual(run(HandController(), {"Right": fist()}, 0)[0], [])

    def test_right_two_fingers_scroll_without_moving(self):
        control = HandController()
        points = pointing()
        points[12] = (.45, .2, 0)
        control.update({"Right": points}, 0, enabled=True)
        points[9] = (.45, .6, 0)
        events = control.update({"Right": points}, .1, enabled=True)
        self.assertTrue(any(e.kind == "scroll" and e.value > 0 for e in events))
        self.assertNotIn("move", [e.kind for e in events])

    def test_right_hand_never_clicks(self):
        kinds, _ = run(HandController(), {"Right": pinched()}, 0, n=12)
        self.assertFalse({"click", "down", "right_click"} & set(kinds))

    def test_short_left_pinch_clicks_on_release(self):
        control = HandController()
        kinds, t = run(control, {"Left": pinched()}, 0)
        self.assertNotIn("click", kinds)
        kinds, _ = run(control, {"Left": pointing()}, t)
        self.assertEqual(kinds.count("click"), 1)
        self.assertNotIn("down", kinds)

    def test_long_left_pinch_drags_and_lost_hand_releases(self):
        control = HandController()
        kinds, t = run(control, {"Left": pinched()}, 0, n=10)
        self.assertEqual(kinds.count("down"), 1)
        kinds, _ = run(control, {}, t)
        self.assertEqual(kinds, ["up"])
        self.assertFalse(control.dragging)

    def test_left_fist_right_clicks_once_until_reopened(self):
        control = HandController()
        kinds, t = run(control, {"Left": fist()}, 0, n=12)
        self.assertEqual(kinds.count("right_click"), 1)
        _, t = run(control, {"Left": palm()}, t)
        kinds, _ = run(control, {"Left": fist()}, t)
        self.assertEqual(kinds.count("right_click"), 1)

    def test_left_rock_grabs_window_and_palm_drops_it(self):
        control = HandController()
        kinds, t = run(control, {"Right": pointing(), "Left": rock()}, 0)
        self.assertIn("window_begin", kinds)
        self.assertIn("window_move", kinds)
        kinds, t = run(control, {"Right": pointing(), "Left": fist()}, t)
        self.assertNotIn("window_end", kinds)  # only an open palm releases
        kinds, _ = run(control, {"Right": pointing(), "Left": palm()}, t)
        self.assertIn("window_end", kinds)
        self.assertFalse(control.window_dragging)

    def test_two_palms_pause_and_two_fists_resume(self):
        control = HandController()
        kinds, t = run(control, {"Right": palm(), "Left": palm()}, 0, n=22)
        self.assertTrue(control.paused)
        kinds, t = run(control, {"Right": pointing()}, t)
        self.assertNotIn("move", kinds)
        kinds, t = run(control, {"Right": fist(), "Left": fist()}, t, n=22)
        self.assertFalse(control.paused)
        self.assertNotIn("right_click", kinds)

    def test_pinch_hysteresis(self):
        control = HandController()
        points = pointing()
        points[4] = (.40, .2, 0)  # 0.05 apart: between close and open thresholds
        self.assertEqual(control._left_pose(points), "other")
        control.pinched = True
        self.assertEqual(control._left_pose(points), "pinch")

    def test_left_v_double_clicks_once_until_idle(self):
        control = HandController()
        v = pointing()
        v[8], v[12] = (.3, .2, 0), (.47, .2, 0)
        kinds, t = run(control, {"Left": v}, 0, n=12)
        self.assertEqual(kinds.count("double_click"), 1)
        _, t = run(control, {}, t, n=10)
        kinds, _ = run(control, {"Left": v}, t)
        self.assertEqual(kinds.count("double_click"), 1)

    def test_left_middle_pinch_double_clicks_and_closer_pinch_wins(self):
        control = HandController()
        points = pointing()
        points[4] = (.46, .72, 0)  # touching the middle tip
        kinds, _ = run(control, {"Left": points}, 0)
        self.assertEqual(kinds, ["double_click"])
        points[8] = (.44, .74, 0)  # index also near, but the middle tip is closer
        self.assertEqual(control._left_pose(points), "middle_pinch")
        points[8] = (.46, .725, 0)
        self.assertEqual(control._left_pose(points), "pinch")

    def test_disabled_gesture_does_nothing(self):
        control = HandController()
        control.enabled_gestures -= {"right_click", "double_pinch"}
        points = pointing()
        points[4] = (.46, .72, 0)
        kinds, t = run(control, {"Left": points}, 0)
        kinds += run(control, {"Left": fist()}, t)[0]
        self.assertEqual(kinds, [])

    def test_bad_landmarks_stop_control(self):
        points = pointing()
        points[8] = (float("nan"), .5, 0)
        self.assertEqual(run(HandController(), {"Right": points, "Left": points}, 0)[0], [])

    def test_turning_control_off_releases_drag(self):
        control = HandController()
        run(control, {"Left": pinched()}, 0, n=10)
        self.assertIn("up", [e.kind for e in control.update({"Left": pinched()}, 1, enabled=False)])


if __name__ == "__main__":
    unittest.main()
