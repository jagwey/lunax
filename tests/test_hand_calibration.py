import unittest
from rei.hand_calibration import validate_bounds,sample_bounds
from rei.hands import HandController

class CalibrationTests(unittest.TestCase):
    def test_invalid_and_small_ranges_are_rejected(self):
        for value in (None,[0,0,0,0],[0,0,1,float('nan')],[0,0,2,1]):
            self.assertIsNone(validate_bounds(value))
        self.assertIsNone(sample_bounds([(0,0)]*10))
    def test_mapping_uses_calibrated_camera_area(self):
        controller=HandController()
        controller.calibration=(.2,.3,.8,.9)
        x,y=controller.map_point((.5,.6))
        self.assertAlmostEqual(x,.5);self.assertAlmostEqual(y,.5)
        self.assertEqual(controller.map_point((0,1)),(.005,.995))
    def test_samples_ignore_single_outliers(self):
        points=[(.2,.3),(.8,.9)]*30+[(0,0),(1,1)]
        self.assertEqual(sample_bounds(points),(.2,.3,.8,.9))
