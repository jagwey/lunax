"""Simulators so the dashboard can show both devices with no hardware attached."""
from __future__ import annotations

from devices.arc_reactor import ArcReactor
from devices.desk_robot import DeskRobot


class MockArc(ArcReactor):
    def __init__(self, device_id: str = "mock-arc") -> None:
        super().__init__(device_id, transport=None)
        self.seen: list[dict] = []

    def connect(self) -> dict:
        result = super().connect()
        result["mock"] = True
        return result

    def status(self) -> dict:
        result = super().status()
        result["mock"] = True
        return result

    def on_event(self, event: dict) -> None:
        self.seen.append(dict(event))
        super().on_event(event)


class MockRobot(DeskRobot):
    def __init__(self, device_id: str = "mock-robot") -> None:
        super().__init__(device_id, transport=None)
        self.seen: list[dict] = []

    def connect(self) -> dict:
        result = super().connect()
        result["mock"] = True
        return result

    def status(self) -> dict:
        result = super().status()
        result["mock"] = True
        return result

    def on_event(self, event: dict) -> None:
        self.seen.append(dict(event))
        super().on_event(event)
