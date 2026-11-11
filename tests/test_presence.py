import unittest

from rei.presence import (EYE_A, EYE_B, NOSE, CHIN, CHEEK_A, CHEEK_B, FOREHEAD, SH_L, SH_R, EL_L, EL_R,
                          WR_L, WR_R, P_NOSE, FocusTracker, read_body, read_face, describe)


def face(open_=.3, nose_x=.5, iris_shift=0., nose_y=.5):
    pts = [(.5, .5, 0.)] * 478
    pts = list(pts)
    for eye, cx in ((EYE_A, .4), (EYE_B, .6)):
        pts[eye["outer"]] = (cx - .05, .4, 0.)
        pts[eye["inner"]] = (cx + .05, .4, 0.)
        pts[eye["top"]] = (cx, .4 - open_ * .05, 0.)
        pts[eye["bottom"]] = (cx, .4 + open_ * .05, 0.)
        pts[eye["iris"]] = (cx + iris_shift * .1, .4, 0.)
    pts[CHEEK_A], pts[CHEEK_B] = (.3, .5, 0.), (.7, .5, 0.)
    pts[NOSE] = (nose_x, nose_y, 0.)
    pts[FOREHEAD], pts[CHIN] = (.5, .2, 0.), (.5, .8, 0.)
    return pts


def body(nose_y=.2, left_wrist_y=.8):
    pts = [(.5, .5, 0.)] * 33
    pts = list(pts)
    pts[SH_L], pts[SH_R] = (.6, .5, 0.), (.4, .5, 0.)
    pts[EL_L], pts[EL_R] = (.65, .6, 0.), (.35, .6, 0.)
    pts[WR_L], pts[WR_R] = (.65, left_wrist_y, 0.), (.35, .8, 0.)
    pts[P_NOSE] = (.5, nose_y, 0.)
    return pts


class FaceTests(unittest.TestCase):
    def test_open_eyes_facing_screen(self):
        r = read_face(face())
        self.assertFalse(r.eyes_closed)
        self.assertTrue(r.looking_at_screen)

    def test_closed_eyes(self):
        r = read_face(face(open_=.05))
        self.assertTrue(r.eyes_closed)
        self.assertFalse(r.looking_at_screen)

    def test_head_turned_is_not_looking(self):
        self.assertFalse(read_face(face(nose_x=.62)).looking_at_screen)

    def test_eyes_sideways_is_not_looking(self):
        self.assertFalse(read_face(face(iris_shift=.35)).looking_at_screen)

    def test_too_few_points(self):
        self.assertIsNone(read_face([(0, 0, 0)] * 468))


class BodyTests(unittest.TestCase):
    def test_arm_up_and_level_shoulders(self):
        r = read_body(body(left_wrist_y=.3))
        self.assertEqual(r.arms_up, (True, False))
        self.assertLess(abs(r.shoulder_tilt_deg), 1)
        self.assertIn("sol kol yukarıda", describe(None, r)[1])

    def test_hidden_shoulders(self):
        vis = [1.] * 33
        vis[SH_L] = .1
        self.assertIsNone(read_body(body(), vis))


class FocusTests(unittest.TestCase):
    def run_for(self, tracker, seconds, f, b=None, start=0.):
        alerts = []
        t = start
        while t <= start + seconds:
            _, alert = tracker.update(f, b, t)
            if alert:
                alerts.append(alert)
            t += .1
        return t, alerts

    def test_counts_focused_time(self):
        t = FocusTracker()
        self.run_for(t, 10, read_face(face()))
        self.assertEqual(t.state, "focused")
        self.assertGreaterEqual(t.summary()["focused_seconds"], 9)

    def test_distraction_alert_once(self):
        t = FocusTracker()
        end, _ = self.run_for(t, 2, read_face(face()))
        _, alerts = self.run_for(t, 8, read_face(face(nose_x=.65)), start=end)
        self.assertEqual(t.state, "distracted")
        self.assertEqual(len(alerts), 1)
        self.assertEqual(t.distractions, 1)

    def test_away_and_drowsy(self):
        t = FocusTracker()
        self.run_for(t, 7, None)
        self.assertEqual(t.state, "away")
        t2 = FocusTracker()
        self.run_for(t2, 2, read_face(face(open_=.05)))
        self.assertEqual(t2.state, "drowsy")

    def test_slouch_against_own_baseline(self):
        t = FocusTracker()
        f = read_face(face())
        end, _ = self.run_for(t, 4, f, read_body(body(nose_y=.2)))
        _, alerts = self.run_for(t, 14, f, read_body(body(nose_y=.4)), start=end)
        self.assertTrue(any("Dik otur" in a for a in alerts))

    def test_break_reminder(self):
        t = FocusTracker(break_every=5)
        _, alerts = self.run_for(t, 6, read_face(face()))
        self.assertTrue(any("mola" in a for a in alerts))


if __name__ == "__main__":
    unittest.main()
