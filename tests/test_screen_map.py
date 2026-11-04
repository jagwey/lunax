import unittest
from rei.screen_map import physical_to_logical


class ScreenMapTests(unittest.TestCase):
    def test_scaled_screens_keep_native_origin(self):
        screens = [(0, 0, 1280, 720, 1.5), (1920, 0, 1920, 1080, 1.0)]
        self.assertEqual(physical_to_logical((150, 300, 75, 90), screens), (100, 200, 50, 60))
        self.assertEqual(physical_to_logical((2000, 40, 60, 60), screens), (2000, 40, 60, 60))
        self.assertIsNone(physical_to_logical((5000, 0, 10, 10), screens))


if __name__ == "__main__":
    unittest.main()
