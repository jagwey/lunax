"""Gesture-to-action latency log. The acceptance line is under 150 ms."""
from __future__ import annotations

LIMIT_MS = 150
_LOG: list[dict] = []


def judge(ms: float) -> dict:
    value = float(ms)
    row = {"ms": value, "ok": value < LIMIT_MS, "limit_ms": LIMIT_MS}
    _LOG.append(row)
    del _LOG[:-200]
    return row


def recent() -> list[dict]:
    return list(_LOG)
