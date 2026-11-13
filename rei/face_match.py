"""Owner-face matching, liveness, and the command gate.

Embeddings are plain lists of floats. Raw camera frames never enter this module.
"""
from __future__ import annotations

import math

# ArcFace cosine on normalized vectors. Same person usually sits above this.
DEFAULT_THRESHOLD = 0.42
LIMITED_OPS = frozenset({
    "shell", "read_file", "write_file", "launch", "close", "key", "mouse",
    "screenshot", "clipboard_get", "clipboard_set", "volume", "power",
    "phone", "device", "install", "uninstall", "tap", "swipe", "text",
    "scrcpy", "push", "pull",
})


def normalize(vector: list[float]) -> list[float]:
    norm = math.sqrt(sum(float(x) * float(x) for x in vector))
    if norm <= 0:
        return [0.0 for _ in vector]
    return [float(x) / norm for x in vector]


def cosine(a: list[float], b: list[float]) -> float:
    if not a or not b or len(a) != len(b):
        return 0.0
    return sum(float(x) * float(y) for x, y in zip(a, b))


def best_score(embedding: list[float], gallery: list[list[float]]) -> float:
    probe = normalize(embedding)
    if not gallery:
        return 0.0
    return max(cosine(probe, normalize(item)) for item in gallery)


def identify(embedding: list[float], gallery: list[list[float]], threshold: float = DEFAULT_THRESHOLD) -> dict:
    score = best_score(embedding, gallery)
    if gallery and score >= float(threshold):
        return {"identity": "owner", "score": score}
    if not gallery:
        return {"identity": "absent", "score": 0.0}
    return {"identity": "unknown", "score": score}


def _std(values: list[float]) -> float:
    if len(values) < 2:
        return 0.0
    mean = sum(values) / len(values)
    return math.sqrt(sum((v - mean) ** 2 for v in values) / len(values))


def liveness_ok(samples: list[dict], min_frames: int = 8) -> dict:
    """Blink plus a little motion. A flat printed photo fails both."""
    if len(samples or []) < min_frames:
        return {"ok": False, "reason": "need more frames", "motion": 0.0, "blink": False}
    xs = [float(s.get("x") or 0) for s in samples]
    ys = [float(s.get("y") or 0) for s in samples]
    ears = [float(s["ear"]) for s in samples if s.get("ear") is not None]
    motion = _std(xs) + _std(ys)
    blink = False
    if len(ears) >= 4:
        blink = (max(ears) - min(ears)) >= 0.08 and min(ears) < 0.22
    ok = bool(blink and motion >= 0.008)
    return {"ok": ok, "reason": "ok" if ok else "not live", "motion": motion, "blink": blink}


def look_target(owner_xy: dict | None, hand_xy: dict | None) -> dict | None:
    """The desk robot follows the owner when that face is the one we trust."""
    if owner_xy and owner_xy.get("x") is not None and owner_xy.get("y") is not None:
        return {"x": float(owner_xy["x"]), "y": float(owner_xy["y"])}
    if hand_xy and hand_xy.get("x") is not None:
        return {"x": float(hand_xy["x"]), "y": float(hand_xy["y"])}
    return None


def command_allowed(op: str, identity: str, enrolled: bool, owner_only: bool) -> bool:
    if op == "estop":
        return True
    if op not in LIMITED_OPS:
        return True
    if not owner_only or not enrolled:
        return True
    return identity == "owner"
