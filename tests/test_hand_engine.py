import unittest
from rei.hand_filters import OneEuro, LatestFrame
from rei.hands import HandController
from rei.hand_calibration import sample_bounds, validate_bounds
from tests.test_hands import pointing, pinched, rock, run


class HandSafetyTests(unittest.TestCase):
    def test_missing_hand_cancels_short_pinch_without_click(self):
        c = HandController()
        _, t = run(c, {'Left': pinched()}, 0)
        self.assertEqual(c.update({}, t, enabled=True), [])
        self.assertIsNone(c.pinch_started)

    def test_dropout_never_starts_drag_and_reappearance_reconfirms(self):
        c = HandController()
        _, t = run(c, {'Left': pinched()}, 0)
        self.assertEqual(c.update({}, t+1, enabled=True), [])
        events = c.update({'Left': pinched()}, t+1.1, enabled=True)
        self.assertNotIn('down', [e.kind for e in events])

    def test_first_lost_frame_releases_drag(self):
        c = HandController()
        _, t = run(c, {'Left': pinched()}, 0, n=10)
        self.assertEqual([e.kind for e in c.update({}, t, enabled=True)], ['up'])

    def test_lost_pointer_hand_releases_window_immediately(self):
        c = HandController()
        _, t = run(c, {'Left': rock(), 'Right': pointing()}, 0)
        self.assertEqual([e.kind for e in c.update({'Left': rock()}, t, enabled=True)], ['window_end'])

    def test_confidence_is_fail_closed(self):
        c = HandController()
        self.assertEqual(c.update({'Right': pointing()}, 0, enabled=True, confidences={'Right': .4}), [])
        self.assertEqual(c.update({'Right': pointing()}, .1, enabled=True, confidences={}), [])

    def test_malformed_landmarks_are_not_actions(self):
        for points in ([None]*21, [()] *21, ['bad']*21, [(None, 1)]*21, [(1e300, 0)]*21):
            self.assertEqual(HandController().update({'Left':points,'Right':points}, 0, enabled=True), [])

    def test_temporal_confirmation_rejects_fast_burst(self):
        c = HandController()
        kinds, _ = run(c, {'Left': pinched()}, 0, n=10, dt=.001)
        self.assertEqual(kinds, [])
        self.assertIsNone(c.pinch_started)

    def test_left_dominant_swaps_pointer_hand(self):
        c = HandController(); c.dominant_hand = 'Left'
        self.assertIn('move', [e.kind for e in c.update({'Left': pointing()}, 0, enabled=True)])

    def test_profile_switch_releases_drag_and_validates(self):
        c = HandController(); run(c, {'Left':pinched()}, 0, n=10)
        self.assertEqual([e.kind for e in c.set_profile('precision')], ['up'])
        with self.assertRaises(ValueError): c.set_profile('unknown')

    def test_calibration_ignores_malformed_samples(self):
        valid = [(.2,.3),(.8,.9)]*30
        self.assertEqual(sample_bounds(valid+[None, (), ('bad', 1), (float('nan'), 0)]), (.2,.3,.8,.9))
        self.assertIsNone(validate_bounds((False,0,1,1)))


class FilterAndMailboxTests(unittest.TestCase):
    def test_stationary_jitter_reduced(self):
        f = OneEuro(min_cutoff=1, beta=.1)
        values = [f.update(.5 + (.01 if i % 2 else -.01), i/30) for i in range(180)]
        self.assertLess(max(values[60:])-min(values[60:]), .004)

    def test_fast_motion_adapts_and_filter_handles_timestamp_reset(self):
        slow, adaptive = OneEuro(beta=0), OneEuro(beta=20)
        for i in range(30): slow.update(0, i/30); adaptive.update(0, i/30)
        self.assertGreater(adaptive.update(1, 1), slow.update(1, 1))
        self.assertEqual(adaptive.update(0, .9), adaptive.value)
        self.assertEqual(adaptive.update(.7, 2), .7)
        with self.assertRaises(ValueError): adaptive.update(float('nan'), 3)

    def test_mailbox_retains_one_latest_and_one_notification(self):
        box = LatestFrame()
        self.assertTrue(box.publish(0))
        for i in range(1, 10000): self.assertFalse(box.publish(i))
        self.assertEqual(box.take(), 9999)
        self.assertEqual(box.replaced, 9999)
        self.assertIsNone(box.take())
        self.assertTrue(box.publish('next'))
