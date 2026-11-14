"""Offline regression checks for mascot timing and motion. No accounts needed."""
import os
os.environ.setdefault('QT_QPA_PLATFORM', 'offscreen')
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from rei_desktop import QApplication, KazuhaSpriteBank, KazuhaDesktopOverlay, load_desktop_config, resolve_app_root


class MotionTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.app = QApplication.instance() or QApplication([])
        cls.bank = KazuhaSpriteBank(resolve_app_root() / 'dashboard' / 'mascot')

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        path = Path(self.tmp.name) / 'settings.json'
        self.pet = KazuhaDesktopOverlay(self.bank, load_desktop_config(path), path)
        self.pet._autonomous = False
        self.pet._tick_timer.stop()

    def tearDown(self):
        self.pet.close()
        self.tmp.cleanup()

    def test_original_frames_used(self):
        self.assertGreater(self.bank.get_frame('idle', 0).width(), 128)

    def test_fall_is_bounded_and_lands_at_different_tick_rates(self):
        for dt in (1/30, 1/60, 1/120):
            p = self.pet
            floor = p.ground_y()
            p.move(p.x(), floor - 400)
            p.play_action('fall')
            elapsed = 0
            while p.phys_mode == 'fall' and elapsed < 5:
                previous = p.y()
                p.step_physics(dt)
                self.assertLessEqual(p.y() - previous, 300 * dt + 1)
                self.assertLessEqual(p.y(), floor)
                elapsed += dt
            self.assertEqual(p.y(), floor)
            self.assertGreater(elapsed, 1)
            self.assertLess(elapsed, 3)

    def test_jump_does_not_teleport_from_midair(self):
        p = self.pet
        p.move(p.x(), p.ground_y() - 200)
        p.play_action('wind_jump')
        for _ in range(90):
            old = p.y()
            p.step_physics(1/60)
            self.assertLessEqual(p.y() - old, 12)
        self.assertEqual(p.phys_mode, 'fall')

    def test_idle_timer_keeps_elapsed_time(self):
        p = self.pet
        p.set_animation('idle')
        p._last_tick = 10
        with patch('rei_desktop.time.monotonic', return_value=10.25):
            p._on_tick()
        self.assertEqual(p.frame_elapsed_ms, 250)

    def test_jump_duration_matches_animation(self):
        self.assertEqual(sum(self.bank.animations['wind_jump']['duration_ms']), 1420)


if __name__ == '__main__':
    unittest.main()
