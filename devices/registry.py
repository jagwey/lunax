"""Connected drivers. Only ids on the allowlist accept hardware commands."""
from __future__ import annotations

import json
from pathlib import Path

from devices.mocks import MockArc, MockRobot
from devices.state_bus import BUS

_ROOT = Path(__file__).resolve().parents[1]
_DRIVERS: dict = {}
_BOOTED = False


def allowlist() -> list[str]:
    path = _ROOT / "rei" / "config.json"
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        data = {}
    ids = data.get("allowlist") or ["mock-arc", "mock-robot"]
    return [str(i) for i in ids]


def boot() -> None:
    global _BOOTED
    if _BOOTED:
        return
    _BOOTED = True
    for driver in (MockArc("mock-arc"), MockRobot("mock-robot")):
        add(driver)
        driver.connect()


def add(driver) -> None:
    _DRIVERS[driver.id] = driver
    BUS.subscribe(driver.on_event)


def get(device_id: str):
    boot()
    return _DRIVERS.get(device_id)


def all_status() -> list[dict]:
    boot()
    return [d.status() for d in _DRIVERS.values()]


def command(device_id: str, command_name: str, payload: dict | None = None) -> dict:
    boot()
    if device_id not in allowlist():
        return {"ok": False, "error": "device id is not on the allowlist", "id": device_id}
    driver = _DRIVERS.get(device_id)
    if driver is None:
        return {"ok": False, "error": "device is not connected", "id": device_id}
    return driver.send_command(command_name, payload or {})


def estop_all() -> dict:
    boot()
    results = []
    for device_id, driver in _DRIVERS.items():
        if device_id not in allowlist():
            continue
        results.append(driver.send_command("estop", {}))
    BUS.publish(state="idle", gesture="estop", privacy={"camera": False, "mic": False, "hard_mute": True})
    return {"ok": True, "results": results}
