"""Desk robot: pan/tilt, a face expression, and look-at from the camera point."""
from __future__ import annotations

from devices.base import DeviceDriver, expression_for, look_at


class DeskRobot(DeviceDriver):
    kind = "desk_robot"

    def __init__(self, device_id: str, transport=None) -> None:
        self.id = device_id
        self.transport = transport
        self.connected = False
        self.stopped = False
        self.pose = {"pan": 90, "tilt": 90, "expression": "blink"}

    def connect(self) -> dict:
        self.connected = True
        self.stopped = False
        return self.status()

    def status(self) -> dict:
        return {"id": self.id, "kind": self.kind, "connected": self.connected,
                "stopped": self.stopped, "pose": dict(self.pose), "mock": False}

    def send_command(self, command: str, payload: dict | None = None) -> dict:
        payload = payload or {}
        if command == "estop":
            return self._estop()
        if command == "look_at":
            if self.stopped:
                return {"ok": False, "error": "motors stopped"}
            self.pose.update(look_at(payload.get("x", 0.5), payload.get("y", 0.5)))
            self._write()
            return {"ok": True, "pose": dict(self.pose)}
        if command == "expression":
            self.pose["expression"] = str(payload.get("expression") or "blink")
            self._write()
            return {"ok": True, "pose": dict(self.pose)}
        return {"ok": False, "error": "unknown command", "command": command}

    def on_event(self, event: dict) -> None:
        if not self.connected or self.stopped:
            return
        pointer = event.get("pointer") or {}
        if "x" in pointer and "y" in pointer:
            self.pose.update(look_at(pointer.get("x", 0.5), pointer.get("y", 0.5)))
        self.pose["expression"] = expression_for(str(event.get("state") or "idle"))
        self._write()

    def _estop(self) -> dict:
        self.stopped = True
        self.pose = {"pan": 90, "tilt": 90, "expression": "blink"}
        self._write()
        return {"ok": True, "id": self.id, "command": "estop", "pose": dict(self.pose)}

    def _write(self) -> None:
        if self.transport is None:
            return
        try:
            self.transport.write({"type": "command", "id": self.id, "pose": self.pose, "stopped": self.stopped})
        except Exception:
            self.connected = False
