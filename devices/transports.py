"""USB serial and Wi-Fi WebSocket framing. Both carry the same JSON objects."""
from __future__ import annotations

import json


def encode(message: dict) -> bytes:
    body = dict(message or {})
    body.setdefault("v", 1)
    return (json.dumps(body, separators=(",", ":")) + "\n").encode("utf-8")


def decode(line: bytes | str) -> dict:
    if isinstance(line, bytes):
        line = line.decode("utf-8", "replace")
    text = line.strip()
    if not text:
        return {}
    data = json.loads(text)
    if not isinstance(data, dict):
        raise ValueError("device message must be a JSON object")
    return data


class MemoryTransport:
    """Test double and the in-process side of a WebSocket device."""

    def __init__(self) -> None:
        self.sent: list[dict] = []

    def write(self, message: dict) -> None:
        self.sent.append(dict(message))


def open_serial(port: str, baud: int = 115200):
    try:
        import serial
    except ImportError:
        return None, "pyserial is not installed"
    try:
        handle = serial.Serial(port, int(baud), timeout=0.2)
    except Exception as exc:
        return None, str(exc)
    return handle, ""
