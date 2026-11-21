"""Local wake word. openWakeWord is used when a Rei model file is present.

Browser speech (Turkish and English) is the always-on path. This module is the
on-machine listener. It does not start a microphone during tests.
"""
from __future__ import annotations

import re
import time
from pathlib import Path

_ROOT = Path(__file__).resolve().parents[1]
MODEL = _ROOT / "devices" / "models" / "rei.onnx"
_HEARD = {"at": 0.0, "phrase": ""}
_ESTOP = {"at": 0.0}

_WAKE = re.compile(r"(?:^|[\s,!.?])(?:lunax|lunaks|luneks|lüneks|lunex|luniks|lunaz|luna\s*x|luna\s*ks|rei)(?:$|[\s,!.?])", re.I)
_STOP = re.compile(r"(?:lunax|lunaks|luneks|lüneks|lunex|luniks|lunaz|luna\s*x|luna\s*ks|rei)\s+dur", re.I)


def phrase_flags(text: str) -> dict:
    raw = str(text or "")
    wake = bool(_WAKE.search(raw))
    estop = bool(_STOP.search(raw))
    now = time.time()
    if wake:
        _HEARD["at"] = now
        _HEARD["phrase"] = "lunax"
    if estop:
        _ESTOP["at"] = now
    return {"wake": wake, "estop_phrase": estop, "text": raw}


def recent_wake(window_s: float = 4.0, now: float | None = None) -> bool:
    now = time.time() if now is None else now
    return (now - float(_HEARD["at"])) <= window_s and bool(_HEARD["phrase"])


def recent_estop(window_s: float = 4.0, now: float | None = None) -> bool:
    now = time.time() if now is None else now
    return (now - float(_ESTOP["at"])) <= window_s


def engine_status() -> dict:
    try:
        import openwakeword  # noqa: F401
        available = True
    except Exception:
        available = False
    return {
        "engine": "openwakeword",
        "available": available,
        "model": str(MODEL),
        "model_present": MODEL.is_file(),
        "phrase": "lunax",
        "legacy_phrase": "rei",
        "heard": recent_wake(),
        "estop_phrase": recent_estop(),
    }


def estop_ready(gesture: str, text: str = "") -> bool:
    if text:
        phrase_flags(text)
    return gesture == "fist" and recent_estop()
