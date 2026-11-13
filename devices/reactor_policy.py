"""Colors the arc reactor shows. The firmware does not invent a second policy.

Privacy (camera or mic live, and not hard-muted) is a fixed color.
Focus mode replaces the mode color with one that tracks remaining time.
If the link goes quiet, the firmware returns to idle.
"""
from __future__ import annotations

PRIVACY_COLOR = "#ff2a2a"
UNKNOWN_COLOR = "#e0a106"
DISCONNECT_S = 3.0

MODES = {
    "idle": ("#143042", 0.18),
    "listening": ("#1f8a4c", 0.75),
    "thinking": ("#e0a106", 0.65),
    "speaking": ("#2f7de1", 0.85),
    "gesture": ("#7a5cff", 0.55),
    "alert": ("#e23b3b", 1.0),
}


def focus_color(remaining_s: float, total_s: float) -> str:
    ratio = 0.0 if total_s <= 0 else max(0.0, remaining_s) / float(total_s)
    if ratio > 0.5:
        return "#1f8a4c"
    if ratio > 0.2:
        return "#e0a106"
    return "#e23b3b"


def frame(snap: dict) -> dict:
    snap = snap or {}
    privacy = snap.get("privacy") or {}
    live = bool(privacy.get("camera") or privacy.get("mic")) and not privacy.get("hard_mute")
    focus = snap.get("focus") or {}
    state = str(snap.get("state") or "idle")
    if state not in MODES:
        state = "idle"
    if privacy.get("identity") == "unknown":
        color, brightness, reason = UNKNOWN_COLOR, 0.85, "unknown"
    elif live:
        color, brightness, reason = PRIVACY_COLOR, 0.9, "privacy"
    elif focus.get("active"):
        color = focus_color(float(focus.get("remaining_s") or 0), float(focus.get("total_s") or 1))
        brightness, reason = 0.7, "focus"
    else:
        color, brightness = MODES[state]
        reason = state
    return {
        "v": 1,
        "type": "state",
        "mode": state,
        "color": color,
        "brightness": brightness,
        "reason": reason,
        "privacy_live": live,
        "focus_remaining_s": int(focus.get("remaining_s") or 0),
        "hard_mute": bool(privacy.get("hard_mute")),
    }


def on_silence(last_heard: float, now: float, timeout: float = DISCONNECT_S):
    if now - last_heard > timeout:
        return "idle"
    return None
