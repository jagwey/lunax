import unittest
from unittest.mock import patch
import types


class MouseInputTests(unittest.TestCase):
    def test_non_windows_fallback_delegates(self):
        fake_pyautogui = types.SimpleNamespace(size=lambda: (100, 200))
        with patch("sys.platform", "linux"), patch.dict("sys.modules", {"pyautogui": fake_pyautogui}):
            from desktop.core.mouse_input import MouseInput

            mouse = MouseInput()
            self.assertFalse(mouse.is_native)
            self.assertEqual(mouse.size(), (100, 200))

    def test_performance_snapshot_averages_recorded_stages(self):
        from desktop.core.hand_performance import HandPerformance

        performance = HandPerformance()
        performance.record(
            capture_ms=1,
            inference_ms=2,
            gesture_ms=3,
            input_ms=4,
            ui_ms=5,
            total_ms=15,
        )
        snapshot = performance.snapshot()
        self.assertEqual(snapshot.frames, 1)
        self.assertAlmostEqual(snapshot.total_ms, 15)
        self.assertAlmostEqual(snapshot.inference_ms, 2)


if __name__ == "__main__":
    unittest.main()
