"""One event stream for the UI, the arc reactor, and the desk robot."""
from __future__ import annotations

import threading
import time

STATES = ("idle", "listening", "thinking", "speaking", "gesture", "alert")


class StateBus:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self.state = "idle"
        self.gesture = ""
        self.privacy = {"camera": False, "mic": False, "hard_mute": False}
        self.focus = {"active": False, "total_s": 0, "deadline": 0.0, "remaining_s": 0}
        self.pointer = {"x": 0.5, "y": 0.5}
        self._subs: list = []

    def subscribe(self, fn) -> None:
        self._subs.append(fn)

    def snapshot(self) -> dict:
        with self._lock:
            focus = dict(self.focus)
            if focus.get("active") and focus.get("deadline"):
                remaining = max(0, int(focus["deadline"] - time.time()))
                focus["remaining_s"] = remaining
                if remaining <= 0:
                    focus["active"] = False
                    self.focus = {"active": False, "total_s": 0, "deadline": 0.0, "remaining_s": 0}
                    focus = dict(self.focus)
            return {
                "state": self.state if self.state in STATES else "idle",
                "gesture": self.gesture,
                "privacy": dict(self.privacy),
                "focus": focus,
                "pointer": dict(self.pointer),
            }

    def publish(self, **fields) -> dict:
        with self._lock:
            if "state" in fields and fields["state"]:
                state = str(fields["state"])
                self.state = state if state in STATES else "idle"
            if "gesture" in fields:
                self.gesture = str(fields.get("gesture") or "")
            if "privacy" in fields and isinstance(fields["privacy"], dict):
                self.privacy.update(fields["privacy"])
            if "pointer" in fields and isinstance(fields["pointer"], dict):
                self.pointer.update(fields["pointer"])
            if "focus" in fields and isinstance(fields["focus"], dict):
                self.focus.update(fields["focus"])
        snap = self.snapshot()
        for fn in list(self._subs):
            try:
                fn(snap)
            except Exception:
                continue
        return snap

    def start_focus(self, minutes: float) -> dict:
        total = max(1, int(minutes)) * 60
        with self._lock:
            self.focus = {
                "active": True,
                "total_s": total,
                "deadline": time.time() + total,
                "remaining_s": total,
            }
        return self.publish()

    def stop_focus(self) -> dict:
        with self._lock:
            self.focus = {"active": False, "total_s": 0, "deadline": 0.0, "remaining_s": 0}
        return self.publish()

    def hard_mute(self) -> dict:
        return self.publish(
            state="idle",
            gesture="privacy_mute",
            privacy={"camera": False, "mic": False, "hard_mute": True},
        )

    def clear_mute(self) -> dict:
        return self.publish(privacy={"hard_mute": False})


BUS = StateBus()
