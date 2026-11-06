"""Qt Robot Studio integration smoke; simulation only, no serial discovery."""
import json
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "desktop"))

from PySide6.QtCore import QTimer
from PySide6.QtWidgets import QApplication
from ui.robot_studio import RobotStudio


def main():
    app = QApplication.instance() or QApplication([])
    studio = RobotStudio()
    heartbeats = []
    timer = QTimer()
    timer.timeout.connect(lambda: heartbeats.append(time.monotonic()))
    timer.start(10)

    def until(predicate, seconds=3):
        deadline = time.monotonic() + seconds
        while not predicate():
            app.processEvents()
            if time.monotonic() >= deadline:
                raise AssertionError("Qt simulation result timed out")
            time.sleep(.005)

    try:
        studio.show()
        assert not studio.controller.snapshot()["connected"]
        studio._post("connect_simulation")
        until(lambda: studio._connected)
        studio._failed("Test: movement rejected / ACK missing")
        studio._updated({"snapshot": studio.controller.snapshot()})
        assert "movement rejected" in studio.status.text()
        studio._command("servo", channel=0, angle=45)
        until(lambda: studio.controller.snapshot()["state"].get("servos", {}).get("0") == 45)
        until(lambda: studio._last_error is None)
        for state in ("idle", "listening", "thinking", "speaking", "error", "sleeping"):
            studio._command("face", state=state)
            until(lambda: studio.face.state == state)
            assert not studio.face.grab().isNull()
        studio._open_face_display()
        app.processEvents()
        assert studio.face_display.isVisible()
        studio._close_face_display()
        studio.emergency_stop()
        until(lambda: studio.controller.snapshot()["estopped"])
        started = time.monotonic()
        studio.shutdown()
        shutdown_seconds = time.monotonic() - started
        assert shutdown_seconds < .2, shutdown_seconds
        until(lambda: not studio.worker.isRunning())
        assert len(heartbeats) >= 3
        print(json.dumps({"result": "PASS", "mode": "simulation", "face_states": 6,
                          "servo_angle": 45, "estop": True,
                          "shutdown_seconds": round(shutdown_seconds, 4),
                          "ui_heartbeats": len(heartbeats), "hardware": "SKIP"}))
    finally:
        studio.shutdown()
        until(lambda: not studio.worker.isRunning())
        studio.close()
        timer.stop()
        app.processEvents()


if __name__ == "__main__":
    main()
