"""Small driver interface. Hardware and mocks implement the same four calls."""
from __future__ import annotations

from typing import Callable


class DeviceDriver:
    id = ""
    kind = ""

    def connect(self) -> dict:
        raise NotImplementedError

    def status(self) -> dict:
        raise NotImplementedError

    def send_command(self, command: str, payload: dict | None = None) -> dict:
        raise NotImplementedError

    def on_event(self, event: dict) -> None:
        raise NotImplementedError


def look_at(x: float, y: float) -> dict:
    """Map a 0..1 camera point to servo degrees. Center is 90."""
    px = min(1.0, max(0.0, float(x)))
    py = min(1.0, max(0.0, float(y)))
    pan = 90.0 + (px - 0.5) * 80.0
    tilt = 90.0 + (0.5 - py) * 60.0
    return {
        "pan": int(min(160, max(20, round(pan)))),
        "tilt": int(min(140, max(40, round(tilt)))),
    }


EXPRESSIONS = {
    "idle": "blink",
    "listening": "wide",
    "thinking": "glance",
    "speaking": "talk",
    "gesture": "follow",
    "alert": "alert",
}


def expression_for(state: str) -> str:
    return EXPRESSIONS.get(state or "idle", "blink")


Listener = Callable[[dict], None]
