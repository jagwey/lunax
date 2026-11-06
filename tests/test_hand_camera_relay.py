"""Qt relay regression; no capture, MediaPipe import or OS input is started."""
import os
import sys
import threading
import unittest
from pathlib import Path
os.environ.setdefault('QT_QPA_PLATFORM', 'offscreen')
try:
    from PySide6.QtCore import QCoreApplication
except ImportError:
    QCoreApplication = None


@unittest.skipIf(QCoreApplication is None, 'PySide6 unavailable in this test interpreter')
class HandCameraRelayTests(unittest.TestCase):
    def test_worker_backlog_is_one_latest_frame(self):
        sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'desktop'))
        from ui.hand_camera import HandCamera
        app = QCoreApplication.instance() or QCoreApplication([])
        camera = HandCamera()
        received = []
        camera.frame_ready.connect(received.append)
        def produce():
            for i in range(10000):
                if camera.frames.publish(i):
                    camera._frame_available.emit()
        worker = threading.Thread(target=produce)
        worker.start(); worker.join()
        app.processEvents()
        self.assertEqual(received, [9999])
        self.assertEqual(camera.frames.replaced, 9999)
        camera.request_stop()
        self.assertFalse(camera.isRunning())

    def test_stop_discards_late_frame_and_does_not_start_capture(self):
        sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'desktop'))
        from ui.hand_camera import HandCamera
        app = QCoreApplication.instance() or QCoreApplication([])
        camera = HandCamera()
        received = []
        camera.frame_ready.connect(received.append)
        camera.frames.publish('late')
        camera.request_stop()
        camera._deliver_frame()
        self.assertEqual(received, [])
        self.assertFalse(camera.isRunning())
