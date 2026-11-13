"""Arc-reactor ring. Modes follow the Rei state bus. Disconnect falls back to idle."""
from __future__ import annotations

import time

from devices.base import DeviceDriver
from devices.reactor_policy import frame, on_silence


class ArcReactor(DeviceDriver):
    kind = "arc_reactor"

    def __init__(self, device_id: str, transport=None) -> None:
        self.id = device_id
        self.transport = transport
        self.connected = False
        self.last = frame({"state": "idle"})
        self.last_heard = time.time()
        self.motors_stopped = False

    def connect(self) -> dict:
        self.connected = True
        self.last_heard = time.time()
        if self.transport is not None:
            try:
                self.transport.write(self.last)
            except Exception:
                pass
        return self.status()

    def status(self) -> dict:
        silent = on_silence(self.last_heard, time.time())
        if silent == "idle" and self.connected:
            self.last = frame({"state": "idle", "privacy": {"hard_mute": self.last.get("hard_mute")}})
        return {"id": self.id, "kind": self.kind, "connected": self.connected, "frame": dict(self.last),
                "mock": False}

    def send_command(self, command: str, payload: dict | None = None) -> dict:
        payload = payload or {}
        if command == "estop":
            self.motors_stopped = True
            self.last = frame({"state": "idle", "privacy": {"hard_mute": True, "camera": False, "mic": False}})
            self.last["brightness"] = 0
            self._write()
            return {"ok": True, "id": self.id, "command": "estop"}
        if command == "set_mode":
            self.last_heard = time.time()
            self.last = frame({"state": payload.get("mode") or "idle"})
            self._write()
            return {"ok": True, "id": self.id, "frame": self.last}
        return {"ok": False, "error": "unknown command", "command": command}

    def on_event(self, event: dict) -> None:
        if not self.connected:
            return
        self.last_heard = time.time()
        self.motors_stopped = False
        self.last = frame(event)
        self._write()

    def note_silence(self, now: float | None = None) -> str | None:
        mode = on_silence(self.last_heard, now if now is not None else time.time())
        if mode == "idle":
            self.last = frame({"state": "idle"})
        return mode

    def _write(self) -> None:
        if self.transport is None:
            return
        try:
            self.transport.write(self.last)
        except Exception:
            self.connected = False
            self.last = frame({"state": "idle"})
