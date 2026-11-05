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

    def test_normalize_absolute_supports_negative_virtual_screen_origin(self):
        from desktop.core.mouse_input import MouseInput

        self.assertEqual(
            MouseInput.normalize_absolute(
                -1920,
                -1080,
                left=-1920,
                top=-1080,
                width=3840,
                height=2160,
            ),
            (0, 0),
        )
        self.assertEqual(
            MouseInput.normalize_absolute(
                1919,
                1079,
                left=-1920,
                top=-1080,
                width=3840,
                height=2160,
            ),
            (65535, 65535),
        )

    def test_performance_window_uses_recent_samples(self):
        from desktop.core.hand_performance import HandPerformance

        performance = HandPerformance(window=2)
        for value in (10, 20, 40):
            performance.record(
                capture_ms=value,
                inference_ms=value,
                gesture_ms=0,
                input_ms=0,
                ui_ms=0,
                total_ms=value,
            )
        snapshot = performance.snapshot()
        self.assertEqual(snapshot.frames, 3)
        self.assertAlmostEqual(snapshot.capture_ms, 30)


if __name__ == "__main__":
    unittest.main()
