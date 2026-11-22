"""Low-latency background native vision engine (OpenCV + MediaPipe + ArcFace + OS Input).

Runs in dedicated daemon threads decoupled from browser/QtWebEngine throttling:
1. Producer grabber thread pulls MJPG/CAP_MSMF frames into a 1-slot buffer (zero queue lag).
2. Worker thread runs native C++ XNNPACK MediaPipe HandLandmarker + FaceLandmarker on a
   compact mirrored RGB buffer (immune to non-ASCII paths via model_asset_buffer), plus
   direct in-process ArcFace ONNX recognition on full-res face crops.
3. OneEuroFilter smooths normalized coordinates and feeds Win32 SendInput for global
   cursor, click, scroll, and shortcut control even when Rei is minimized or unfocused.
4. On-demand MJPEG preview frames are encoded only while a dashboard stream subscriber is
   actively viewing them.
"""
from __future__ import annotations

import atexit
import json
import math
import os
import threading
import time
from collections import deque
from pathlib import Path
from typing import Any, Callable

from devices import registry
from devices.state_bus import BUS
from rei import face_embed, face_match, face_store, wakeword
from rei.game_guard import GameGuard
from rei.os_input import (
    OsInputController,
    VK_CONTROL,
    VK_ESCAPE,
    VK_RETURN,
    VK_SHIFT,
    VK_TAB,
    foreground_info,
)
from rei.window_web import WebGrab

_ROOT = Path(__file__).resolve().parents[1]
_HAND_TASK = _ROOT / "dashboard" / "vendor" / "mediapipe" / "hand_landmarker.task"
_FACE_TASK = _ROOT / "dashboard" / "vendor" / "mediapipe" / "face_landmarker.task"
_CONFIG_PATH = _ROOT / "rei" / "config.json"

_TIPS = {"thumb": 4, "index": 8, "middle": 12, "ring": 16, "pinky": 20}
_PIPS = {"thumb": 3, "index": 6, "middle": 10, "ring": 14, "pinky": 18}
_LEFT_EYE = (33, 160, 158, 133, 153, 144)
_RIGHT_EYE = (362, 385, 387, 263, 373, 380)
_HAND_CONNECTIONS = (
    (0, 1), (1, 2), (2, 3), (3, 4),
    (0, 5), (5, 6), (6, 7), (7, 8),
    (5, 9), (9, 10), (10, 11), (11, 12),
    (9, 13), (13, 14), (14, 15), (15, 16),
    (13, 17), (17, 18), (18, 19), (19, 20), (0, 17),
)

_POSE_LABELS_TR = {
    "none": "Bekleniyor",
    "open_palm": "Açık Avuç · Dinle",
    "fist": "Yumruk",
    "clutch": "Sağ Yumruk · Debriyaj (İmleç Durdu)",
    "pinch": "Sol OK (Baş+İşaret) · Sol Tık",
    "middle_pinch": "Baş+Orta · Sağ Tık",
    "left_v": "Sol V İşareti (İşaret+Orta) · Sağ Tık",
    "left_fist": "Sol Yumruk · Çift Tık",
    "left_drag": "Sol OK Basılı Tut · Sürükle",
    "left_ready": "Sol El Hazır (Açık Avuç)",
    "left_wait": "Sol El · Avucunu Aç (Hazırla)",
    "point": "İşaret Parmağı · İmleç",
    "two": "İki Parmak · Kaydır / Savur",
    "swipe_left": "Sola Savurma · Önceki Sekme",
    "swipe_right": "Sağa Savurma · Sonraki Sekme",
    "thumbs_up": "Başparmak Yukarı · Onayla",
    "thumb_down": "Başparmak Aşağı · Sustur",
    "spider": "Örümcek Ağı · Pencere Taşı",
}


def _pt_dist(a: dict, b: dict) -> float:
    dx = float(a.get("x", 0.0)) - float(b.get("x", 0.0))
    dy = float(a.get("y", 0.0)) - float(b.get("y", 0.0))
    dz = float(a.get("z", 0.0)) - float(b.get("z", 0.0))
    return math.sqrt(dx * dx + dy * dy + dz * dz)


def _dist2d(a: dict, b: dict) -> float:
    dx = float(a.get("x", 0.0)) - float(b.get("x", 0.0))
    dy = float(a.get("y", 0.0)) - float(b.get("y", 0.0))
    return math.hypot(dx, dy)


def _cos_angle(a: dict, b: dict, c: dict, use_z: bool = False) -> float:
    """Cosine of interior angle at joint `b` (a-b-c): -1.0 is straight (180 deg), +1.0 is folded (0 deg)."""
    v1x = float(a.get("x", 0.0)) - float(b.get("x", 0.0))
    v1y = float(a.get("y", 0.0)) - float(b.get("y", 0.0))
    v2x = float(c.get("x", 0.0)) - float(b.get("x", 0.0))
    v2y = float(c.get("y", 0.0)) - float(b.get("y", 0.0))
    if use_z:
        v1z = float(a.get("z", 0.0)) - float(b.get("z", 0.0))
        v2z = float(c.get("z", 0.0)) - float(b.get("z", 0.0))
        n1 = math.sqrt(v1x * v1x + v1y * v1y + v1z * v1z)
        n2 = math.sqrt(v2x * v2x + v2y * v2y + v2z * v2z)
        dot = v1x * v2x + v1y * v2y + v1z * v2z
    else:
        n1 = math.hypot(v1x, v1y)
        n2 = math.hypot(v2x, v2y)
        dot = v1x * v2x + v1y * v2y
    if n1 <= 1e-6 or n2 <= 1e-6:
        return 0.0
    return max(-1.0, min(1.0, dot / (n1 * n2)))


_JOINTS = {
    "index": (5, 6, 7, 8),
    "middle": (9, 10, 11, 12),
    "ring": (13, 14, 15, 16),
    "pinky": (17, 18, 19, 20),
}


def _extended(landmarks: list[dict], name: str, palm_scale: float | None = None) -> bool:
    ps = palm_scale if palm_scale is not None else max(0.02, _dist2d(landmarks[9], landmarks[0]), _dist2d(landmarks[5], landmarks[17]))
    if name == "thumb":
        tip_w = _dist2d(landmarks[4], landmarks[0])
        ip_w = _dist2d(landmarks[3], landmarks[0])
        away_idx = _dist2d(landmarks[4], landmarks[5]) > ps * 0.48
        away_mid = _dist2d(landmarks[4], landmarks[9]) > ps * 0.44
        away_pnk = _dist2d(landmarks[4], landmarks[17]) > ps * 0.48
        return tip_w > ip_w * 1.08 and away_idx and (away_mid or away_pnk)

    mcp, pip, _dip, tip = _JOINTS[name]
    tip_w = _dist2d(landmarks[tip], landmarks[0])
    pip_w = _dist2d(landmarks[pip], landmarks[0])
    mcp_w = _dist2d(landmarks[mcp], landmarks[0])
    tip_mcp = _dist2d(landmarks[tip], landmarks[mcp])
    pip_mcp = _dist2d(landmarks[pip], landmarks[mcp])
    ang2d = _cos_angle(landmarks[mcp], landmarks[pip], landmarks[tip], use_z=False)
    if tip_w > pip_w * 1.12 and tip_mcp > max(1e-5, pip_mcp) * 1.10 and ang2d < 0.0:
        return True
    # 3D depth-aware foreshortening fallback when real finger points toward camera lens
    dz = abs(float(landmarks[tip].get("z", 0.0)) - float(landmarks[mcp].get("z", 0.0)))
    if dz > 0.015:
        tip_mcp3 = _pt_dist(landmarks[tip], landmarks[mcp])
        pip_mcp3 = _pt_dist(landmarks[pip], landmarks[mcp])
        ang3d = _cos_angle(landmarks[mcp], landmarks[pip], landmarks[tip], use_z=True)
        if tip_mcp3 > max(1e-5, pip_mcp3) * 1.24 and ang3d < -0.35 and tip_w >= mcp_w * 0.88:
            return True
    return False


def classify_hand(
    landmarks: list[dict] | None,
    prev_pinch: bool = False,
    prev_middle_pinch: bool = False,
) -> dict:
    """Classify a 21-landmark hand pose with scale-invariant pinch/fist/thumb disambiguation."""
    if not landmarks or len(landmarks) != 21:
        return {"name": "none", "confidence": 0.0, "pinch_norm": 9.9, "middle_pinch_norm": 9.9}
    palm_scale = max(0.02, _dist2d(landmarks[9], landmarks[0]), _dist2d(landmarks[5], landmarks[17]), _dist2d(landmarks[5], landmarks[0]))
    index = _extended(landmarks, "index", palm_scale)
    middle = _extended(landmarks, "middle", palm_scale)
    ring = _extended(landmarks, "ring", palm_scale)
    pinky = _extended(landmarks, "pinky", palm_scale)
    thumb = _extended(landmarks, "thumb", palm_scale)
    fingers_up = sum((index, middle, ring, pinky))

    pinch_d = _dist2d(landmarks[4], landmarks[8])
    middle_d = _dist2d(landmarks[4], landmarks[12])
    pinch_norm = pinch_d / palm_scale
    mid_norm = middle_d / palm_scale

    # Reject phantom 2D overlap when real 3D thumb and finger tip are far apart along depth axis.
    pinch_dz_ok = abs(float(landmarks[4].get("z", 0.0)) - float(landmarks[8].get("z", 0.0))) < palm_scale * 0.70
    mid_dz_ok = abs(float(landmarks[4].get("z", 0.0)) - float(landmarks[12].get("z", 0.0))) < palm_scale * 0.70

    enter_norm = 0.30
    exit_norm = 0.49
    idx_norm_lim = exit_norm if prev_pinch else enter_norm
    mid_norm_lim = exit_norm if prev_middle_pinch else enter_norm
    idx_open_thresh = palm_scale * idx_norm_lim
    mid_open_thresh = palm_scale * mid_norm_lim

    index_loop_ok = index or (
        _dist2d(landmarks[8], landmarks[5]) > palm_scale * 0.44
        and _dist2d(landmarks[8], landmarks[0]) > _dist2d(landmarks[5], landmarks[0]) * 1.12
    )
    middle_loop_ok = middle or (
        _dist2d(landmarks[12], landmarks[9]) > palm_scale * 0.44
        and _dist2d(landmarks[12], landmarks[0]) > _dist2d(landmarks[9], landmarks[0]) * 1.12
    )
    not_curled_fist_idx = (not (not index and not middle and not ring and not pinky)) or (
        _dist2d(landmarks[8], landmarks[9]) > palm_scale * 0.42
        and _dist2d(landmarks[8], landmarks[0]) > palm_scale * 0.72
    )
    not_curled_fist_mid = (not (not index and not middle and not ring and not pinky)) or (
        _dist2d(landmarks[12], landmarks[5]) > palm_scale * 0.42
        and _dist2d(landmarks[12], landmarks[0]) > palm_scale * 0.72
    )

    index_hit = (
        pinch_dz_ok
        and pinch_norm <= idx_norm_lim
        and _dist2d(landmarks[8], landmarks[0]) > palm_scale * 0.68
        and index_loop_ok
        and not_curled_fist_idx
    )
    middle_hit = (
        mid_dz_ok
        and mid_norm <= mid_norm_lim
        and _dist2d(landmarks[12], landmarks[0]) > palm_scale * 0.68
        and middle_loop_ok
        and not_curled_fist_mid
    )
    if index_hit and middle_hit:
        # Closer thumb-to-finger pair wins deterministically so clicks never flicker between left & right click.
        if pinch_d <= middle_d:
            middle_hit = False
        else:
            index_hit = False

    name = "none"
    confidence = 0.0
    if index_hit:
        name = "pinch"
        confidence = min(0.98, 0.84 + max(0.0, idx_norm_lim - pinch_norm) * 0.60)
    elif middle_hit:
        name = "middle_pinch"
        confidence = min(0.98, 0.84 + max(0.0, mid_norm_lim - mid_norm) * 0.60)
    elif fingers_up == 4 or (fingers_up == 3 and index and middle and ring):
        name = "open_palm"
        confidence = 0.92 if fingers_up == 4 else 0.83
    elif fingers_up == 0 and not thumb:
        name = "fist"
        confidence = 0.90
    elif thumb and fingers_up == 0 and pinch_norm > 0.48 and mid_norm > 0.48:
        dy = float(landmarks[0]["y"]) - float(landmarks[4]["y"])
        tdy = abs(float(landmarks[4]["y"]) - float(landmarks[2]["y"]))
        tdx = abs(float(landmarks[4]["x"]) - float(landmarks[2]["x"]))
        if dy > palm_scale * 0.40 and tdy > max(palm_scale * 0.25, tdx * 1.15):
            name = "thumbs_up"
            confidence = 0.88
        elif (-dy) > palm_scale * 0.44 and tdy > max(palm_scale * 0.25, tdx * 1.25):
            name = "thumb_down"
            confidence = 0.88
    elif index and pinky and not middle and not ring and _folded(landmarks, "middle") and _folded(landmarks, "ring"):
        # Spider-Man web shooter (thumb optional): grabs the window under the cursor and moves it.
        name = "spider"
        confidence = 0.90
    elif index and middle and not ring and not pinky:
        idx_reach = _dist2d(landmarks[8], landmarks[0])
        mid_reach = _dist2d(landmarks[12], landmarks[0])
        mid_len = _dist2d(landmarks[12], landmarks[9])
        if mid_reach < idx_reach * 0.84 or mid_len < palm_scale * 0.56:
            name = "point"
            confidence = 0.86
        else:
            name = "two"
            confidence = 0.87
    elif index and not middle and not ring and not pinky:
        name = "point"
        confidence = 0.88
    return {
        "name": name,
        "confidence": confidence,
        "pinch_norm": round(pinch_norm, 3),
        "middle_pinch_norm": round(mid_norm, 3),
        "palm_scale": round(palm_scale, 4),
    }


def _folded(landmarks: list[dict], name: str) -> bool:
    """Finger tip curled back toward the wrist (tip no farther from wrist than its PIP joint)."""
    _mcp, pip, _dip, tip = _JOINTS[name]
    return _dist2d(landmarks[tip], landmarks[0]) < _dist2d(landmarks[pip], landmarks[0]) * 1.02


def classify_action_hand(landmarks: list[dict] | None, prev_pose: str = "") -> dict:
    """Classify the LEFT/action hand into a small, mutually exclusive click vocabulary.

    pinch  = OK sign (thumb tip on index tip, other fingers NOT folded)  -> left click / hold = drag
    vsign  = V sign (index + middle up, ring + pinky down, thumb away)  -> right click
    fist   = all four fingers folded                                     -> double click
    open   = open palm (ready / re-arm)
    other  = anything in between (never fires)
    """
    if not landmarks or len(landmarks) != 21:
        return {"name": "none", "pinch_norm": 9.9, "palm_scale": 0.0}
    ps = max(0.02, _dist2d(landmarks[9], landmarks[0]), _dist2d(landmarks[5], landmarks[17]), _dist2d(landmarks[5], landmarks[0]))
    ext = {n: _extended(landmarks, n, ps) for n in ("index", "middle", "ring", "pinky")}
    fold = {n: _folded(landmarks, n) for n in ("index", "middle", "ring", "pinky")}
    n_ext = sum(ext.values())
    n_fold = sum(fold.values())

    pinch_norm = _dist2d(landmarks[4], landmarks[8]) / ps
    pinch_dz_ok = abs(float(landmarks[4].get("z", 0.0)) - float(landmarks[8].get("z", 0.0))) < ps * 0.70
    lim = 0.50 if prev_pose == "pinch" else 0.34
    others_free = (sum(1 for n in ("middle", "ring", "pinky") if not fold[n]) >= 2) or (
        not fold["middle"] and ext["middle"] and n_fold <= 2
    )
    index_reach = _dist2d(landmarks[8], landmarks[0]) > _dist2d(landmarks[5], landmarks[0]) * 0.95

    name = "other"
    if pinch_norm <= lim and pinch_dz_ok and others_free and index_reach and not (n_fold >= 3 and n_ext == 0):
        name = "pinch"
    elif n_fold >= 4 or (n_fold == 3 and n_ext == 0):
        name = "fist"
    elif (
        ext["index"] and ext["middle"] and not ext["ring"] and not ext["pinky"]
        and pinch_norm > 0.50
        and _dist2d(landmarks[12], landmarks[0]) >= _dist2d(landmarks[8], landmarks[0]) * 0.78
    ):
        name = "vsign"
    elif n_ext == 4 or (n_ext == 3 and ext["index"] and ext["middle"] and pinch_norm > 0.48):
        name = "open"
    return {
        "name": name,
        "pinch_norm": round(pinch_norm, 3),
        "palm_scale": round(ps, 4),
        "extended": n_ext,
        "folded": n_fold,
    }


def pointer_from_hand(landmarks: list[dict] | None, mirror: bool = False) -> tuple[float, float] | None:
    if not landmarks or len(landmarks) <= 8:
        return None
    x = float(landmarks[8]["x"])
    y = float(landmarks[8]["y"])
    if mirror:
        x = 1.0 - x
    return (max(0.0, min(1.0, x)), max(0.0, min(1.0, y)))


def eye_aspect_ratio(landmarks: list[dict] | None) -> float | None:
    """Compute mean EAR across left & right eyes for blink/liveness checks."""
    if not landmarks or len(landmarks) < 388:
        return None

    def _ear(idx: tuple[int, int, int, int, int, int]) -> float:
        p1, p2, p3, p4, p5, p6 = (landmarks[i] for i in idx)
        horiz = _pt_dist(p1, p4)
        if horiz <= 1e-6:
            return 0.0
        vert = _pt_dist(p2, p6) + _pt_dist(p3, p5)
        return vert / (2.0 * horiz)

    return round((_ear(_LEFT_EYE) + _ear(_RIGHT_EYE)) / 2.0, 4)


def face_box_from_landmarks(landmarks: list[dict] | None, width: int, height: int) -> tuple[int, int, int, int] | None:
    if not landmarks or width <= 0 or height <= 0:
        return None
    xs = [float(p["x"]) for p in landmarks]
    ys = [float(p["y"]) for p in landmarks]
    min_x, max_x = min(xs), max(xs)
    min_y, max_y = min(ys), max(ys)
    pad_x = (max_x - min_x) * 0.25
    pad_y = (max_y - min_y) * 0.25
    x1 = max(0, int((min_x - pad_x) * width))
    y1 = max(0, int((min_y - pad_y) * height))
    x2 = min(width, int((max_x + pad_x) * width))
    y2 = min(height, int((max_y + pad_y) * height))
    if (x2 - x1) < 20 or (y2 - y1) < 20:
        return None
    return (x1, y1, x2, y2)


def face_norm_box(landmarks: list[dict] | None) -> tuple[float, float, float, float] | None:
    """Normalized face box padded 25% per side (same space as hand landmarks)."""
    if not landmarks:
        return None
    xs = [float(p["x"]) for p in landmarks]
    ys = [float(p["y"]) for p in landmarks]
    pad_x, pad_y = (max(xs) - min(xs)) * 0.25, (max(ys) - min(ys)) * 0.25
    return (min(xs) - pad_x, min(ys) - pad_y, max(xs) + pad_x, max(ys) + pad_y)


def hand_near_face(hand: list[dict] | None, box: tuple[float, float, float, float] | None) -> bool:
    """True when a hand rests on the chin/cheek or is at the mouth (eating, drinking, thinking)."""
    if not box or not hand or len(hand) != 21:
        return False
    x1, y1, x2, y2 = box
    def inside(p, bottom):
        return x1 <= float(p["x"]) <= x2 and y1 <= float(p["y"]) <= bottom
    # Palm under the chin counts too, so the zone reaches 30% of the face box below it.
    chin_bottom = y2 + (y2 - y1) * 0.30
    palm = [hand[i] for i in (0, 5, 9, 13, 17)]
    center = {"x": sum(float(p["x"]) for p in palm) / 5.0, "y": sum(float(p["y"]) for p in palm) / 5.0}
    if inside(center, chin_bottom):
        return True
    return sum(1 for i in (4, 8, 12, 16, 20) if inside(hand[i], y2)) >= 2


def crop_face_112(frame_rgb, box: tuple[int, int, int, int]):
    """Crop RGB face box and resize cleanly to 112x112 for ArcFace."""
    import cv2

    x1, y1, x2, y2 = box
    crop = frame_rgb[y1:y2, x1:x2]
    if crop is None or crop.size == 0:
        return None
    return cv2.resize(crop, (112, 112), interpolation=cv2.INTER_AREA if (x2 - x1) > 112 else cv2.INTER_LINEAR)


def crop_mirrored_face_112(frame_bgr, face_landmarks: list[dict] | None):
    """Crop face ROI directly from unflipped BGR frame, mirror & convert only the 112x112 patch."""
    import cv2

    if frame_bgr is None or not face_landmarks:
        return None
    fh, fw = frame_bgr.shape[:2]
    box = face_box_from_landmarks(face_landmarks, fw, fh)
    if box is None:
        return None
    x1, y1, x2, y2 = box
    mx1, mx2 = max(0, fw - x2), min(fw, fw - x1)
    roi = frame_bgr[y1:y2, mx1:mx2]
    if roi is None or roi.size == 0:
        return None
    small = cv2.resize(roi, (112, 112), interpolation=cv2.INTER_AREA if (mx2 - mx1) > 112 else cv2.INTER_LINEAR)
    return cv2.cvtColor(cv2.flip(small, 1), cv2.COLOR_BGR2RGB)


class OneEuroFilter:
    """Adaptive velocity-aware low-pass filter eliminating pointer jitter cleanly."""

    def __init__(self, min_cutoff: float = 1.35, beta: float = 0.25) -> None:
        self.min_cutoff = float(min_cutoff)
        self.beta = float(beta)
        self._px: float | None = None
        self._py: float | None = None
        self._pt: float = 0.0

    def reset(self) -> None:
        self._px = None
        self._py = None
        self._pt = 0.0

    @staticmethod
    def _alpha(cutoff: float, dt: float) -> float:
        tau = 1.0 / (2.0 * math.pi * max(0.05, cutoff))
        return 1.0 / (1.0 + tau / dt)

    def apply(self, x: float, y: float, now_s: float) -> tuple[float, float, float]:
        if self._px is None or self._py is None:
            self._px, self._py, self._pt = x, y, now_s
            return x, y, 0.0
        dt = max(0.001, now_s - self._pt)
        dx = (x - self._px) / dt
        dy = (y - self._py) / dt
        speed = math.hypot(dx, dy)
        cutoff = self.min_cutoff + self.beta * speed
        a = self._alpha(cutoff, dt)
        self._px = self._px + a * (x - self._px)
        self._py = self._py + a * (y - self._py)
        self._pt = now_s
        return self._px, self._py, speed


def cursor_step(
    nx: float,
    ny: float,
    prev_x: float | None,
    prev_y: float | None,
    deadzone: float = 0.004,
    sensitivity: float = 1.35,
) -> tuple[float, float, bool]:
    # Deadzone holds stationary micro-jitter cleanly without recursive gain overshoot feedback.
    if prev_x is None or prev_y is None:
        return max(0.0, min(1.0, float(nx))), max(0.0, min(1.0, float(ny))), True
    dx = nx - prev_x
    dy = ny - prev_y
    d = math.hypot(dx, dy)
    if d < max(0.0, deadzone):
        return prev_x, prev_y, False
    return max(0.0, min(1.0, float(nx))), max(0.0, min(1.0, float(ny))), True


def _load_initial_cfg() -> dict:
    try:
        raw = json.loads(_CONFIG_PATH.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        raw = {}
    return {
        "enabled": bool(raw.get("camera_on", True)),
        "fps": max(15, min(60, int(raw.get("fps") or 60))),
        "hold_ms": max(100, min(800, int(raw.get("hold_ms") or 220))),
        "click_hold_ms": max(150, min(700, int(raw.get("click_hold_ms") or 260))),
        "confidence": max(0.45, min(0.95, float(raw.get("confidence") or 0.72))),
        "sensitivity": 1.35,
        "deadzone": 0.004,
        "extrapolate": True,
        "dominant": "right",
        "two_hand_mode": bool(raw.get("two_hand_mode", True)),
        "os_control": True,
        "os_shortcuts": bool(raw.get("os_shortcuts", True)),
        "edge_margin": 0.10,
        "click_on_pinch": True,
        "scroll_on_two": True,
        "face_guard": bool(raw.get("face_guard", True)),
        "game_guard": bool(raw.get("game_guard", True)),
        "game_guard_override": bool(raw.get("game_guard_override", False)),
        "game_guard_denylist": list(raw.get("game_guard_denylist") or []),
        "camera_index": int(raw.get("camera_index") or 0),
    }


def _mediapipe_available() -> bool:
    try:
        import cv2  # noqa: F401
        import mediapipe  # noqa: F401
        return True
    except ImportError:
        return False


class _CameraGrabber:
    """Dedicated daemon thread pulling fresh camera frames into a 1-slot buffer."""

    def __init__(self, camera_index: int = 0) -> None:
        self.camera_index = camera_index
        self._lock = threading.Lock()
        self._stop_ev = threading.Event()
        self._thread: threading.Thread | None = None
        self._seq = 0
        self._frame = None
        self._frame_ts = 0.0
        self.camera_ok = False
        self.backend_name = ""
        self.error = ""
        self.capture_fps = 0.0

    def start(self) -> None:
        if self._thread and self._thread.is_alive():
            return
        self._stop_ev.clear()
        self._thread = threading.Thread(target=self._run, daemon=True, name="rei-camera-grabber")
        self._thread.start()

    def stop(self) -> None:
        self._stop_ev.set()
        if self._thread and self._thread.is_alive():
            self._thread.join(timeout=1.5)
        self._thread = None
        self.camera_ok = False
        self.capture_fps = 0.0

    def latest(self):
        with self._lock:
            return self._seq, self._frame, self._frame_ts

    def _open_capture(self):
        import cv2

        candidates = []
        if os.name == "nt":
            candidates = [("MSMF", cv2.CAP_MSMF), ("DSHOW", cv2.CAP_DSHOW), ("ANY", cv2.CAP_ANY)]
        else:
            candidates = [("ANY", cv2.CAP_ANY)]
        for label, api in candidates:
            if self._stop_ev.is_set():
                return None, ""
            cap = cv2.VideoCapture(self.camera_index, api)
            if not cap or not cap.isOpened():
                if cap:
                    cap.release()
                continue
            cap.set(cv2.CAP_PROP_FOURCC, cv2.VideoWriter_fourcc(*"MJPG"))
            cap.set(cv2.CAP_PROP_FRAME_WIDTH, 640)
            cap.set(cv2.CAP_PROP_FRAME_HEIGHT, 480)
            cap.set(cv2.CAP_PROP_FPS, 60)
            cap.set(cv2.CAP_PROP_BUFFERSIZE, 1)
            ok, _ = cap.read()
            if ok:
                return cap, label
            cap.release()
        return None, ""

    def _run(self) -> None:
        cap = None
        fps_count = 0
        fps_win = time.monotonic()
        while not self._stop_ev.is_set():
            if cap is None:
                cap, label = self._open_capture()
                if cap is None:
                    self.camera_ok = False
                    self.error = "Kamera açılamadı"
                    time.sleep(1.0)
                    continue
                self.camera_ok = True
                self.backend_name = label
                self.error = ""
            ok, frame = cap.read()
            if not ok or frame is None:
                self.camera_ok = False
                cap.release()
                cap = None
                time.sleep(0.25)
                continue
            now = time.monotonic()
            with self._lock:
                self._seq += 1
                self._frame = frame
                self._frame_ts = now
            fps_count += 1
            if (now - fps_win) >= 1.0:
                self.capture_fps = round(fps_count / (now - fps_win), 1)
                fps_count = 0
                fps_win = now
        if cap is not None:
            cap.release()
        self.camera_ok = False


class VisionService:
    """Background hand & face recognition + system-wide input controller."""

    def __init__(self, os_input: OsInputController | None = None) -> None:
        self.cfg = _load_initial_cfg()
        self.os_input = os_input or OsInputController()
        self._lock = threading.RLock()
        self._stop_ev = threading.Event()
        self._worker: threading.Thread | None = None
        self._face_worker: threading.Thread | None = None
        self._grabber: _CameraGrabber | None = None

        self._hand_landmarker = None
        self._face_landmarker = None
        self._model_error = ""
        self._running = False
        self._muted = False

        self._filter = OneEuroFilter(min_cutoff=1.15, beta=0.35)
        self._last_pt: tuple[float, float] | None = None
        self._hover_anchor: tuple[float, float] | None = None
        self._last_pt_t = 0.0
        self._vx = 0.0
        self._vy = 0.0
        self._missed = 0
        self._prev_pinch = False
        self._prev_mid_pinch = False
        self._pinch_cooldown_until = 0.0
        self._single_pinch_frames = 0
        self._single_pinch_since = 0.0
        self._single_pinch_last_t = 0.0
        self._scroll_ref_y: float | None = None
        self._swipe_start: tuple[float, float, float] | None = None
        self._swipe_lock_until = 0.0
        self._was_clutched = False
        self._clutch_off_x = 0.0
        self._clutch_off_y = 0.0
        self._last_any_hand_at = 0.0
        self._slot_tracks: dict[str, tuple[float, float, float]] = {}
        # Spider-Man web shooter on the pointer hand: grab and move the window under the cursor.
        self._web = WebGrab(dry_run=self.os_input.dry_run)
        self._spider_since = 0.0
        self._spider_last = 0.0

        # Left/action hand state machine (OK pinch = left click / hold drag, V sign = right click, fist = double click)
        self._left_prev_pinch = False
        self._left_prev_mid_pinch = False
        self._left_armed = True
        self._left_enter_t = 0.0
        self._left_fist_exit_until = 0.0
        self._left_wrist: tuple[float, float, float] | None = None
        self._left_speed = 0.0
        self._left_raw_pose = "idle"
        self._left_raw_frames = 0
        self._left_raw_since = 0.0
        self._left_raw_dt = 0.05
        self._left_step_t = 0.0
        self._left_pose = "idle"
        self._left_saw_open = False
        self._left_pinch_since: float | None = None
        self._left_dragging = False
        self._left_last_seen = 0.0
        self._left_action_cooldowns: dict[str, float] = {}
        self._preview_overlay: dict[str, Any] = {"roles": [], "poses": {}, "clutch": False, "dragging": False}

        self._deb_pose = ""
        self._deb_since = 0.0
        self._deb_fired = ""
        self._last_face_check = 0.0
        self._last_detect_ts_ms = 0
        self._last_face_ts_ms = 0
        self._face_present = False
        self._face_norm_box: tuple[float, float, float, float] | None = None
        self._face_box: tuple[int, int, int, int] | None = None
        # Face guard: last known face box (kept briefly when a hand hides the face) + per-hand block timers.
        self._face_zone: tuple[float, float, float, float] | None = None
        self._face_zone_at = 0.0
        self._face_block_until: dict[str, float] = {}
        self._last_hand_landmarks: list[dict] = []

        self._event_seq = 0
        self._events: deque[dict] = deque(maxlen=40)
        self._metrics: dict[str, Any] = {
            "actual_fps": 0.0,
            "hand_latency_ms": 0.0,
            "face_latency_ms": 0.0,
            "extrapolated": 0,
            "hand_count": 0,
            "raw_pose": "none",
            "active_pose": "none",
            "right_pose": "none",
            "left_pose": "none",
            "clutch_active": False,
            "left_dragging": False,
            "raw_confidence": 0,
            "pointer": None,
            "last_action": "",
            "last_action_at": 0.0,
            "in_rei_window": True,
            "active_window": "",
        }

        self._enroll_lock = threading.Lock()
        self._enroll_state: dict[str, Any] = {
            "active": False,
            "done": False,
            "ok": False,
            "name": "",
            "collected": 0,
            "total": 20,
            "blink": False,
            "motion": 0.0,
            "error": "",
            "message": "",
            "keep_images": False,
            "vectors": deque(maxlen=20),
            "samples": deque(maxlen=20),
            "raw_jpegs": deque(maxlen=20),
            "last_sample_at": 0.0,
        }

        self._jpeg_lock = threading.Lock()
        self._latest_jpeg: bytes | None = None
        self._last_stream_req = 0.0
        self._fg_cache_at = 0.0
        self._fg_cache = {"title": "", "is_rei": True}
        self._game_guard = GameGuard(
            enabled=bool(self.cfg.get("game_guard", True)),
            override=bool(self.cfg.get("game_guard_override", False)),
            denylist=self.cfg.get("game_guard_denylist") or (),
            live=not self.os_input.dry_run,
        )
        self._game_guard_cache_at = 0.0
        self._game_guard_state: dict[str, Any] = self._game_guard.state()
        self._game_guard_was_active = False

    def available(self) -> bool:
        return _mediapipe_available() and _HAND_TASK.is_file()

    def is_running(self) -> bool:
        return self._running and not self._muted

    def start(self) -> dict:
        with self._lock:
            self._muted = False
            self.cfg["enabled"] = True
            if self._running and self._worker and self._worker.is_alive():
                return self.status()
            if os.environ.get("REI_DISABLE_CAMERA") == "1":
                return self.status()
            if not _mediapipe_available():
                self._model_error = "OpenCV veya MediaPipe Python paketleri kurulu değil"
                return self.status()
            if not _HAND_TASK.is_file():
                self._model_error = "hand_landmarker.task dosyası bulunamadı"
                return self.status()
            self._stop_ev.clear()
            self._grabber = _CameraGrabber(self.cfg["camera_index"])
            self._grabber.start()
            self._worker = threading.Thread(target=self._run_loop, daemon=True, name="rei-vision-worker")
            self._face_worker = threading.Thread(target=self._run_face_loop, daemon=True, name="rei-face-worker")
            self._worker.start()
            self._face_worker.start()
            self._running = True
            BUS.publish(privacy={"camera": True, "hard_mute": False})
            return self.status()

    def stop(self) -> dict:
        with self._lock:
            self._stop_ev.set()
            if self._grabber is not None:
                self._grabber.stop()
                self._grabber = None
            if self._worker and self._worker.is_alive():
                self._worker.join(timeout=2.0)
            if self._face_worker and self._face_worker.is_alive():
                self._face_worker.join(timeout=2.0)
            self._worker = None
            self._face_worker = None
            self._running = False
            self._release_left_drag()
            self._web.end()
            self._spider_since = 0.0
            self._last_hand_landmarks = []
            self._metrics["hand_count"] = 0
            self._metrics["raw_pose"] = "none"
            self._metrics["active_pose"] = "none"
            self._metrics["right_pose"] = "none"
            self._metrics["left_pose"] = "none"
            self._metrics["clutch_active"] = False
            self._metrics["left_dragging"] = False
            self._metrics["pointer"] = None
            self._filter.reset()
            self._last_pt = None
            BUS.publish(privacy={"camera": False})
            return self.status()

    def _step_spider(self, abs_pt: tuple[int, int] | None, now_s: float, pointer_out, in_rei: bool) -> None:
        """Spider pose held 120ms grabs the window under the cursor; 150ms without it drops (flicker grace)."""
        if abs_pt is not None:
            if not self._spider_since:
                self._spider_since = now_s
            self._spider_last = now_s
            if self._web.active:
                self._web.update(*abs_pt)
            elif (now_s - self._spider_since) >= 0.12 and self._web.begin(*abs_pt):
                self._emit_event("window_grab", "spider", pointer_out, in_rei)
            return
        if self._spider_since and (now_s - self._spider_last) > 0.15:
            self._spider_since = 0.0
            if self._web.active:
                self._web.end()
                self._emit_event("window_drop", "spider", pointer_out, in_rei)

    def _release_left_drag(self) -> None:
        if self._left_dragging:
            self.os_input.mouse_up("left")
        self._left_dragging = False
        self._left_pinch_since = None
        self._left_prev_pinch = False
        self._left_prev_mid_pinch = False
        self._left_raw_pose = "idle"
        self._left_raw_frames = 0
        self._left_pose = "idle"

    def mute(self) -> dict:
        with self._lock:
            self._muted = True
            self.stop()
            BUS.hard_mute()
            return self.status()

    def update_config(self, patch: dict | None) -> dict:
        patch = dict(patch or {})
        with self._lock:
            if "fps" in patch:
                self.cfg["fps"] = max(15, min(60, int(patch["fps"])))
            if "hold_ms" in patch or "holdMs" in patch:
                val = patch.get("hold_ms", patch.get("holdMs"))
                self.cfg["hold_ms"] = max(100, min(800, int(val)))
            if "click_hold_ms" in patch or "clickHoldMs" in patch:
                val = patch.get("click_hold_ms", patch.get("clickHoldMs"))
                self.cfg["click_hold_ms"] = max(150, min(700, int(val)))
            if "confidence" in patch:
                self.cfg["confidence"] = max(0.45, min(0.95, float(patch["confidence"])))
            if "sensitivity" in patch:
                self.cfg["sensitivity"] = max(0.6, min(2.2, float(patch["sensitivity"])))
            if "deadzone" in patch:
                self.cfg["deadzone"] = max(0.0, min(0.02, float(patch["deadzone"])))
            if "extrapolate" in patch:
                self.cfg["extrapolate"] = bool(patch["extrapolate"])
            if patch.get("dominant") in ("left", "right"):
                self.cfg["dominant"] = patch["dominant"]
            if "two_hand_mode" in patch or "twoHandMode" in patch:
                self.cfg["two_hand_mode"] = bool(patch.get("two_hand_mode", patch.get("twoHandMode")))
            if "os_control" in patch or "osControl" in patch:
                self.cfg["os_control"] = bool(patch.get("os_control", patch.get("osControl")))
            if "os_shortcuts" in patch or "osShortcuts" in patch:
                self.cfg["os_shortcuts"] = bool(patch.get("os_shortcuts", patch.get("osShortcuts")))
            if "click_on_pinch" in patch:
                self.cfg["click_on_pinch"] = bool(patch["click_on_pinch"])
            if "scroll_on_two" in patch:
                self.cfg["scroll_on_two"] = bool(patch["scroll_on_two"])
            if "game_guard" in patch or "gameGuard" in patch:
                val = bool(patch.get("game_guard", patch.get("gameGuard")))
                self.cfg["game_guard"] = val
                self._game_guard.enabled = val
                self._game_guard_state = self._game_guard.state()
            if "game_guard_override" in patch or "gameGuardOverride" in patch:
                val = bool(patch.get("game_guard_override", patch.get("gameGuardOverride")))
                self.cfg["game_guard_override"] = val
                self._game_guard.override = val
                self._game_guard_state = self._game_guard.state()
            if "game_guard_denylist" in patch:
                items = list(patch.get("game_guard_denylist") or [])
                self.cfg["game_guard_denylist"] = items
                self._game_guard.set_denylist(items)
                self._game_guard_cache_at = 0.0
            if "enabled" in patch:
                en = bool(patch["enabled"])
                self.cfg["enabled"] = en
                if en:
                    self.start()
                else:
                    self.stop()
            return self.status()

    def start_enroll(self, name: str = "", keep_images: bool = False) -> dict:
        if not self.is_running():
            self.start()
        with self._enroll_lock:
            self._enroll_state["active"] = True
            self._enroll_state["done"] = False
            self._enroll_state["ok"] = False
            self._enroll_state["name"] = (name or "").strip()
            self._enroll_state["collected"] = 0
            self._enroll_state["blink"] = False
            self._enroll_state["motion"] = 0.0
            self._enroll_state["error"] = ""
            self._enroll_state["message"] = "Kameraya bakın, göz kırpıp başınızı hafifçe hareket ettirin..."
            self._enroll_state["keep_images"] = bool(keep_images)
            self._enroll_state["vectors"].clear()
            self._enroll_state["samples"].clear()
            self._enroll_state["raw_jpegs"].clear()
            self._enroll_state["last_sample_at"] = 0.0
        return self.enroll_status()

    def enroll_status(self) -> dict:
        with self._enroll_lock:
            return {
                "ok": True,
                "active": bool(self._enroll_state["active"]),
                "done": bool(self._enroll_state["done"]),
                "enrolled_ok": bool(self._enroll_state["ok"]),
                "name": self._enroll_state["name"],
                "collected": int(self._enroll_state["collected"]),
                "total": int(self._enroll_state["total"]),
                "blink": bool(self._enroll_state["blink"]),
                "motion": round(float(self._enroll_state["motion"]), 4),
                "error": self._enroll_state["error"],
                "message": self._enroll_state["message"],
            }

    def status(self, since_seq: int = 0) -> dict:
        st_face = face_store.status()
        events = [e for e in self._events if e["seq"] > int(since_seq)]
        grab = self._grabber
        return {
            "ok": True,
            "native": True,
            "native_available": _mediapipe_available(),
            "running": self.is_running(),
            "muted": self._muted,
            "camera_ok": bool(grab and grab.camera_ok),
            "camera_backend": grab.backend_name if grab else "",
            "capture_fps": grab.capture_fps if grab else 0.0,
            "model_error": self._model_error or (grab.error if grab and not grab.camera_ok and self._running else ""),
            "target_fps": self.cfg["fps"],
            "actual_fps": self._metrics["actual_fps"],
            "hand_latency_ms": self._metrics["hand_latency_ms"],
            "face_latency_ms": self._metrics["face_latency_ms"],
            "extrapolated": self._metrics["extrapolated"],
            "hand_count": self._metrics["hand_count"],
            "raw_pose": self._metrics["raw_pose"],
            "active_pose": self._metrics["active_pose"],
            "right_pose": self._metrics["right_pose"],
            "left_pose": self._metrics["left_pose"],
            "clutch_active": self._metrics["clutch_active"],
            "left_dragging": self._metrics["left_dragging"],
            "window_grab": bool(self._metrics.get("window_grab")),
            "two_hand_mode": bool(self.cfg.get("two_hand_mode", True)),
            "pose_label": _POSE_LABELS_TR.get(self._metrics["raw_pose"], self._metrics["raw_pose"]),
            "raw_confidence": self._metrics["raw_confidence"],
            "pointer": self._metrics["pointer"],
            "last_action": self._metrics["last_action"],
            "last_action_at": self._metrics["last_action_at"],
            "in_rei_window": self._metrics["in_rei_window"],
            "active_window": self._metrics["active_window"],
            "os_control": self.cfg["os_control"],
            "os_shortcuts": bool(self.cfg.get("os_shortcuts", True)),
            "os_input_blocked": not bool(getattr(self.os_input, "last_send_ok", True)),
            "os_input_error": int(getattr(self.os_input, "last_error", 0) or 0),
            "game_guard": dict(self._game_guard_state),
            "game_guard_paused": bool(self._game_guard_state.get("active")),
            "config": dict(self.cfg),
            "face_present": self._face_present,
            "face": st_face,
            "enroll": self.enroll_status(),
            "events": events,
            "event_seq": self._event_seq,
        }

    def get_preview_jpeg(self) -> bytes | None:
        self._last_stream_req = time.monotonic()
        with self._jpeg_lock:
            return self._latest_jpeg

    def _emit_event(self, action: str, pose: str, pointer: dict | None, in_rei: bool) -> None:
        self._event_seq += 1
        ev = {
            "seq": self._event_seq,
            "ts": time.time(),
            "action": action,
            "pose": pose,
            "pointer": pointer or {},
            "in_rei": in_rei,
        }
        self._events.append(ev)
        self._metrics["last_action"] = pose or action
        self._metrics["last_action_at"] = ev["ts"]
        if pose == "open_palm" or action == "wake":
            BUS.publish(state="listening", gesture="open_palm", pointer=pointer or {})
        elif pose:
            BUS.publish(state="gesture", gesture=pose, pointer=pointer or {})

    def _owner_permits_control(self) -> bool:
        if not face_store.owner_only():
            return True
        st = face_store.status()
        if not st.get("enrolled"):
            return True
        return (st.get("presence") or {}).get("identity") == "owner"

    def _debounce_pose(self, pose_name: str, now_s: float) -> bool:
        if pose_name != self._deb_pose:
            self._deb_pose = pose_name
            self._deb_since = now_s
            if not pose_name or pose_name == "none":
                self._deb_fired = ""
            return False
        if not pose_name or pose_name == "none":
            return False
        held_ms = (now_s - self._deb_since) * 1000.0
        req_ms = max(900.0, float(self.cfg["hold_ms"])) if pose_name == "thumb_down" else float(self.cfg["hold_ms"])
        if held_ms >= req_ms and self._deb_fired != pose_name:
            self._deb_fired = pose_name
            return True
        return False

    def _detect_swipe(self, pose_name: str, x: float, y: float, now_s: float) -> str:
        if pose_name != "two":
            self._swipe_start = None
            return ""
        if now_s < self._swipe_lock_until:
            self._swipe_start = None
            return ""
        if self._swipe_start is None:
            self._swipe_start = (x, y, now_s)
            return ""
        sx, sy, st = self._swipe_start
        dt = now_s - st
        if dt > 0.34:
            self._swipe_start = (x, y, now_s)
            return ""
        dx = x - sx
        dy = y - sy
        speed_x = abs(dx) / max(0.03, dt)
        # Only brisk horizontal whips trigger tab switching; slow drift or vertical scrolling stays clean scroll.
        if abs(dx) < 0.22 or abs(dx) <= abs(dy) * 2.2 or speed_x < 0.85:
            return ""
        self._swipe_start = None
        self._swipe_lock_until = now_s + 0.68
        return "swipe_left" if dx < 0 else "swipe_right"

    def _assign_hands(
        self,
        hands: list[list[dict]],
        handedness: list[str] | None,
        handedness_scores: list[float] | None = None,
        now_s: float | None = None,
    ) -> dict[str, list[dict]]:
        """Map detected hands onto physical Right/Left slots with track continuity & spatial guards."""
        slots: dict[str, list[dict]] = {}
        valid = [(i, lm) for i, lm in enumerate(hands or []) if isinstance(lm, list) and len(lm) == 21]
        if not valid:
            return slots

        t_now = time.monotonic() if now_s is None else float(now_s)
        dom = "left" if self.cfg.get("dominant") == "left" else "right"
        dom_slot = "Left" if dom == "left" else "Right"
        act_slot = "Right" if dom == "left" else "Left"

        parsed: list[tuple[str, float, float, float, list[dict]]] = []
        for idx, lm in valid:
            lbl = ""
            if handedness and idx < len(handedness):
                raw = str(handedness[idx] or "").strip().lower()
                if raw.startswith("r"):
                    lbl = "Right"
                elif raw.startswith("l"):
                    lbl = "Left"
            score = 0.90
            if handedness_scores and idx < len(handedness_scores):
                score = float(handedness_scores[idx] or 0.0)
            wx, wy = float(lm[0]["x"]), float(lm[0]["y"])
            parsed.append((lbl, score, wx, wy, lm))

        if len(parsed) == 2:
            a, b = parsed[0], parsed[1]
            tr_r = self._slot_tracks.get("Right")
            tr_l = self._slot_tracks.get("Left")
            used_track = False
            if tr_r and tr_l and (t_now - tr_r[2]) < 0.45 and (t_now - tr_l[2]) < 0.45:
                d_direct = math.hypot(a[2] - tr_r[0], a[3] - tr_r[1]) + math.hypot(b[2] - tr_l[0], b[3] - tr_l[1])
                d_swap = math.hypot(b[2] - tr_r[0], b[3] - tr_r[1]) + math.hypot(a[2] - tr_l[0], a[3] - tr_l[1])
                high_conf_swap = (
                    a[0] in ("Right", "Left") and b[0] in ("Right", "Left") and a[0] != b[0]
                    and a[1] >= 0.88 and b[1] >= 0.88
                )
                if d_direct < d_swap * 0.65 and d_direct < 0.36 and not high_conf_swap:
                    slots["Right"], slots["Left"] = a[4], b[4]
                    used_track = True
                elif d_swap < d_direct * 0.65 and d_swap < 0.36 and not high_conf_swap:
                    slots["Right"], slots["Left"] = b[4], a[4]
                    used_track = True

            if not used_track:
                distinct = a[0] in ("Right", "Left") and b[0] in ("Right", "Left") and a[0] != b[0]
                if distinct and min(a[1], b[1]) >= 0.65:
                    slots[a[0]] = a[4]
                    slots[b[0]] = b[4]
                else:
                    # In mirrored selfie frames, larger wrist.x belongs to physical Right hand.
                    hi, lo = (a, b) if a[2] >= b[2] else (b, a)
                    slots["Right"] = hi[4]
                    slots["Left"] = lo[4]
        else:
            lbl, score, wx, wy, lm = parsed[0]

            def _near(slot: str) -> tuple[bool, float]:
                tr = self._slot_tracks.get(slot)
                if not tr:
                    return False, 9.9
                age = t_now - tr[2]
                if age >= 0.45:
                    return False, age
                return (math.hypot(wx - tr[0], wy - tr[1]) < 0.14), age

            near_dom, dom_age = _near(dom_slot)
            near_act, act_age = _near(act_slot)
            if near_dom and not near_act and (dom_age < 0.22 or lbl != act_slot or score < 0.82) and not (lbl == act_slot and score >= 0.88):
                # Same hand as last frame: 1-frame chirality flips (palm/back rotation) are ignored.
                slots[dom_slot] = lm
            elif near_act and not near_dom and (act_age < 0.22 or lbl != dom_slot or score < 0.82) and not (lbl == dom_slot and score >= 0.88):
                slots[act_slot] = lm
            elif lbl in ("Right", "Left") and score >= 0.78:
                slots[lbl] = lm
            else:
                # Weak label: mirrored selfie frame puts the physical right hand on the right half.
                pos_lbl = "Right" if wx >= 0.5 else "Left"
                if lbl in ("Right", "Left") and score >= 0.65 and (lbl == pos_lbl or abs(wx - 0.5) < 0.12):
                    slots[lbl] = lm
                else:
                    slots[pos_lbl] = lm

        for sk in ("Right", "Left"):
            hlm = slots.get(sk)
            if hlm is not None:
                self._slot_tracks[sk] = (float(hlm[0]["x"]), float(hlm[0]["y"]), t_now)

        return {
            k: v
            for k, v in (("pointer", slots.get(dom_slot)), ("action", slots.get(act_slot)))
            if v is not None
        }

    def _left_reset(self) -> None:
        self._left_pinch_since = None
        self._left_prev_pinch = False
        self._left_prev_mid_pinch = False
        self._left_raw_pose = "idle"
        self._left_raw_frames = 0
        self._left_raw_since = 0.0
        self._left_step_t = 0.0
        self._left_pose = "idle"
        self._left_saw_open = False
        self._left_armed = True
        self._left_enter_t = 0.0
        self._left_fist_exit_until = 0.0
        self._left_wrist = None
        self._left_speed = 0.0

    def _left_display(self) -> str:
        if self._left_dragging:
            return "left_drag"
        p = self._left_pose
        if p == "pinch":
            return "pinch" if self._left_pinch_since is not None else "left_wait"
        if p == "vsign":
            return "left_v"
        if p == "fist":
            return "left_fist"
        if p == "open":
            return "left_ready"
        if p in ("idle", "none"):
            return "none"
        return "left_ready" if self._left_armed else "left_wait"

    def _step_action_hand(
        self,
        action_lm: list[dict] | None,
        now_s: float,
        permitted: bool,
        os_active: bool,
        pointer_out: dict | None,
        in_rei: bool,
    ) -> str:
        """Left/action hand: NEVER moves the cursor, only clicks.

        OK pinch (thumb+index, others free) = left click on release, hold = drag
        V sign (index+middle up)             = right click
        Fist (all fingers folded)            = double click
        Open palm                            = ready / re-arm
        """
        if action_lm is None:
            # Short dropouts (finger occlusion while pinching) must not drop a drag or reset state.
            if self._left_last_seen > 0 and (now_s - self._left_last_seen) < 0.25:
                return self._left_display()
            if self._left_dragging:
                if os_active:
                    self.os_input.mouse_up("left")
                self._emit_event("mouse_up", "pinch", pointer_out, in_rei)
                self._left_dragging = False
            self._left_reset()
            return "none"

        if self._left_step_t > 0:
            self._left_raw_dt = max(0.005, now_s - self._left_step_t)
        self._left_step_t = now_s
        self._left_last_seen = now_s
        if self._left_enter_t <= 0.0:
            self._left_enter_t = now_s
            self._left_armed = True

        cls = classify_action_hand(action_lm, prev_pose=self._left_pose)
        raw_pose = cls["name"]
        ps = max(0.02, float(cls.get("palm_scale") or 0.02))

        # Wrist speed in palm-lengths per second (scale invariant): fast moving hands are in transition.
        wx, wy = float(action_lm[0]["x"]), float(action_lm[0]["y"])
        if self._left_wrist is not None:
            dt_w = max(0.005, now_s - self._left_wrist[2])
            inst = math.hypot(wx - self._left_wrist[0], wy - self._left_wrist[1]) / ps / dt_w
            self._left_speed = self._left_speed * 0.55 + inst * 0.45
        self._left_wrist = (wx, wy, now_s)

        if raw_pose == self._left_raw_pose:
            self._left_raw_frames += 1
        else:
            self._left_raw_pose = raw_pose
            self._left_raw_frames = 1
            self._left_raw_since = now_s

        high_fps = self._left_raw_dt < 0.032
        need = {
            "pinch": ((3, 0.055) if high_fps else (2, 0.045)),
            "vsign": ((4, 0.140) if high_fps else (3, 0.140)),
            "fist": ((4, 0.160) if high_fps else (3, 0.160)),
            "open": ((2, 0.035) if high_fps else (2, 0.035)),
        }.get(raw_pose, ((2, 0.055) if high_fps else (2, 0.055)))
        max_speed = {"pinch": 6.0, "vsign": 3.5, "fist": 3.5}.get(raw_pose, 99.0)
        if raw_pose != "open" and (self._left_speed > max_speed or (now_s - self._left_enter_t) < 0.14):
            # Let hand settle on entry & ignore fast cross-frame transitions before firing clicks.
            self._left_raw_frames = 1
            self._left_raw_since = now_s

        stable = self._left_raw_frames >= need[0] and (now_s - self._left_raw_since) >= need[1]

        # Clear fist exit guard immediately once fingers are truly open, or hold for 0.36s.
        if raw_pose == "open" and stable:
            self._left_armed = True
            self._left_saw_open = True
            self._left_fist_exit_until = 0.0
        elif (
            raw_pose == "other"
            and self._left_raw_frames >= 2
            and (now_s - self._left_raw_since) >= 0.22
            and self._left_pose != "fist"
            and now_s >= self._left_fist_exit_until
        ):
            self._left_armed = True

        if raw_pose in ("pinch", "vsign") and now_s < self._left_fist_exit_until:
            stable = False

        if stable and raw_pose != self._left_pose:
            old_pose = self._left_pose
            self._left_pose = raw_pose

            if old_pose == "fist" and raw_pose != "open":
                self._left_fist_exit_until = now_s + 0.36

            if old_pose == "pinch":
                if self._left_dragging:
                    if os_active:
                        self.os_input.mouse_up("left")
                    self._emit_event("mouse_up", "pinch", pointer_out, in_rei)
                    self._left_dragging = False
                elif self._left_pinch_since is not None and raw_pose not in ("idle", "fist"):
                    if permitted and self.cfg["click_on_pinch"] and now_s >= self._left_action_cooldowns.get("click", 0.0):
                        self._left_action_cooldowns["click"] = now_s + 0.16
                        if os_active:
                            self.os_input.click("left")
                        self._emit_event("click", "pinch", pointer_out, in_rei)
                self._left_pinch_since = None

            if raw_pose == "pinch":
                self._left_pinch_since = now_s if self._left_armed else None
            elif raw_pose == "vsign":
                if self._left_armed and permitted and now_s >= self._left_action_cooldowns.get("right_click", 0.0):
                    self._left_action_cooldowns["right_click"] = now_s + 0.60
                    self._left_armed = False
                    if os_active:
                        self.os_input.click("right")
                    self._emit_event("right_click", "left_v", pointer_out, in_rei)
            elif raw_pose == "fist":
                if self._left_armed and permitted and now_s >= self._left_action_cooldowns.get("double_click", 0.0):
                    self._left_action_cooldowns["double_click"] = now_s + 0.75
                    self._left_armed = False
                    if os_active:
                        self.os_input.double_click("left")
                    self._emit_event("double_click", "left_fist", pointer_out, in_rei)

        # Promote a held OK pinch to a left-button drag after click_hold_ms.
        click_hold_s = max(0.15, float(self.cfg.get("click_hold_ms", 260)) / 1000.0)
        if (
            self._left_pose == "pinch"
            and raw_pose == "pinch"
            and not self._left_dragging
            and self._left_pinch_since is not None
            and (now_s - self._left_pinch_since) >= click_hold_s
            and permitted
            and self.cfg["click_on_pinch"]
        ):
            self._left_dragging = True
            if os_active:
                self.os_input.mouse_down("left")
            self._emit_event("mouse_down", "left_drag", pointer_out, in_rei)

        return self._left_display()

    def process_landmarks(
        self,
        hands: list[list[dict]],
        face: list[dict] | None,
        now_s: float | None = None,
        frame_rgb=None,
        run_arcface: bool = False,
        face_crop_112=None,
        handedness: list[str] | None = None,
        handedness_scores: list[float] | None = None,
    ) -> dict:
        """Process detected landmarks into smoothed cursor, two-hand OS input, and face/enroll updates."""
        now_s = time.monotonic() if now_s is None else float(now_s)
        if (now_s - self._fg_cache_at) >= 0.25:
            self._fg_cache = foreground_info()
            self._fg_cache_at = now_s
        if self._game_guard_cache_at <= 0.0 or (now_s - self._game_guard_cache_at) >= 0.25:
            self._game_guard_state = self._game_guard.check()
            self._game_guard_cache_at = now_s
        guard_paused = bool(self._game_guard_state.get("active"))
        if guard_paused != self._game_guard_was_active:
            self._game_guard_was_active = guard_paused
            if guard_paused:
                self._release_left_drag()
                self._web.end()
                self._spider_since = 0.0
            BUS.publish(privacy={
                "game_guard": guard_paused,
                "game_guard_reason": str(self._game_guard_state.get("reason") or ""),
            })
        in_rei = bool(self._fg_cache.get("is_rei", True))
        self._metrics["in_rei_window"] = in_rei
        self._metrics["active_window"] = self._fg_cache.get("title") or ""

        # --- 1. Face Presence + ArcFace + Live Enrollment ---
        if face is not None or run_arcface:
            self._face_present = bool(face)
        if face is not None:
            ear = eye_aspect_ratio(face)
            nose = face[1] if len(face) > 1 else face[0]
            fx, fy = float(nose.get("x", 0.5)), float(nose.get("y", 0.5))
            if face_crop_112 is not None:
                enrolling = self._enroll_state["active"]
                if enrolling or run_arcface:
                    t_arc = time.perf_counter()
                    vec = face_embed.embed_rgb(face_crop_112)
                    if vec is not None:
                        self._metrics["face_latency_ms"] = round((time.perf_counter() - t_arc) * 1000.0, 1)
                        if enrolling:
                            self._step_enroll(vec, fx, fy, ear, face_crop_112, now_s)
                        else:
                            face_store.observe(vec, x=fx, y=fy)
            elif frame_rgb is not None:
                h, w = frame_rgb.shape[:2]
                self._face_box = face_box_from_landmarks(face, w, h)
                enrolling = self._enroll_state["active"]
                if (enrolling or run_arcface) and self._face_box is not None:
                    t_arc = time.perf_counter()
                    crop = crop_face_112(frame_rgb, self._face_box)
                    vec = face_embed.embed_rgb(crop) if crop is not None else None
                    if vec is not None:
                        self._metrics["face_latency_ms"] = round((time.perf_counter() - t_arc) * 1000.0, 1)
                        if enrolling:
                            self._step_enroll(vec, fx, fy, ear, crop, now_s)
                        else:
                            face_store.observe(vec, x=fx, y=fy)
        else:
            self._face_box = None
            if run_arcface:
                face_store.observe(None)

        # --- 1b. Face guard: a hand on the chin or at the mouth is not a gesture ---
        if face:
            self._face_zone, self._face_zone_at = face_norm_box(face), now_s
        all_hands = hands
        zone = self._face_zone if (now_s - self._face_zone_at) <= 1.5 else None
        if hands and self.cfg.get("face_guard", True):
            keep = []
            for i, hand_lm in enumerate(hands):
                side = (handedness[i] if handedness and i < len(handedness) else "") or f"#{i}"
                if hand_near_face(hand_lm, zone):
                    # Stay blocked a moment after the hand leaves, so lowering it fires nothing.
                    self._face_block_until[side] = now_s + 0.35
                if now_s >= self._face_block_until.get(side, 0.0):
                    keep.append(i)
            if len(keep) != len(hands):
                hands = [hands[i] for i in keep]
                if handedness:
                    handedness = [handedness[i] for i in keep if i < len(handedness)]
                if handedness_scores:
                    handedness_scores = [handedness_scores[i] for i in keep if i < len(handedness_scores)]
        self._metrics["face_guard_blocked"] = len(all_hands or []) - len(hands or [])

        # --- 2. Two-Hand / Single-Hand Tracking & Global OS Control ---
        self._last_hand_landmarks = hands[0] if hands else []
        self._metrics["hand_count"] = len(hands)
        if not hands:
            self._prev_pinch = False
            self._prev_mid_pinch = False
            self._single_pinch_frames = 0
            self._single_pinch_since = 0.0
            self._single_pinch_last_t = 0.0
            self._metrics["_single_pinch_held"] = False
            self._scroll_ref_y = None
            self._metrics["raw_pose"] = "none"
            self._metrics["active_pose"] = "none"
            self._metrics["right_pose"] = "none"
            self._metrics["left_pose"] = "none"
            self._metrics["clutch_active"] = False
            self._step_action_hand(None, now_s, False, False, None, in_rei)
            self._step_spider(None, now_s, None, in_rei)
            self._metrics["left_dragging"] = False
            self._preview_overlay = {"roles": [], "poses": {}, "clutch": False, "dragging": False}
            if (now_s - self._last_any_hand_at) > 1.5:
                self._was_clutched = False
                self._clutch_off_x = 0.0
                self._clutch_off_y = 0.0
            self._missed += 1
            if self.cfg["extrapolate"] and self._last_pt and self._missed <= 2 and math.hypot(self._vx, self._vy) > 0.35:
                dt = min(0.05, max(0.008, now_s - self._last_pt_t))
                px = max(0.0, min(1.0, self._last_pt[0] + self._vx * dt * 0.82))
                py = max(0.0, min(1.0, self._last_pt[1] + self._vy * dt * 0.82))
                self._last_pt = (px, py)
                self._last_pt_t = now_s
                self._metrics["extrapolated"] += 1
                self._metrics["pointer"] = {"x": round(px, 4), "y": round(py, 4), "predicted": True}
            else:
                self._metrics["pointer"] = None
                self._debounce_pose("none", now_s)
            return self.status()

        permitted = self._owner_permits_control()
        os_active = bool(self.cfg["os_control"] and permitted and not self._muted and not guard_paused)
        shortcuts_on = bool(self.cfg.get("os_shortcuts", True))
        two_hand_on = bool(self.cfg.get("two_hand_mode", True))
        assigned = self._assign_hands(hands, handedness, handedness_scores=handedness_scores, now_s=now_s)
        lm = assigned.get("pointer")
        action_lm = assigned.get("action") if two_hand_on else None
        valid_hands = [h for h in (hands or []) if isinstance(h, list) and len(h) == 21]
        if not two_hand_on and lm is None and assigned.get("action") is not None:
            # One-hand mode: whichever single hand is visible steers and clicks.
            lm = assigned["action"]
            action_lm = None
        # Two-hand mode: the left/action hand NEVER becomes the pointer, even when it is the only hand in view.

        pointer_out = None
        spider_abs = None
        right_pose = "none"
        raw_name = "none"
        eff_name = "none"
        conf = 0.0
        clutch_active = False
        sens = max(0.6, min(2.2, float(self.cfg.get("sensitivity", 1.35))))

        if lm is not None:
            pose = classify_hand(lm, prev_pinch=self._prev_pinch, prev_middle_pinch=self._prev_mid_pinch)
            raw_name = pose["name"]
            conf = float(pose["confidence"])
            eff_name = raw_name if conf >= self.cfg["confidence"] else "none"
            self._prev_pinch = eff_name == "pinch"
            self._prev_mid_pinch = eff_name == "middle_pinch"
            right_pose = "clutch" if eff_name == "fist" else eff_name
            clutch_active = eff_name == "fist"

            if clutch_active:
                # Clutch pauses pointer cleanly without losing pre-clutch anchor or sending Esc.
                self._last_any_hand_at = now_s
                self._was_clutched = True
                self._scroll_ref_y = None
                self._swipe_start = None
                anchor = self._hover_anchor or self._last_pt
                if anchor is not None:
                    self._last_pt = anchor
                    pointer_out = {"x": round(anchor[0], 4), "y": round(anchor[1], 4), "clutch": True}
                if wakeword.estop_ready("fist"):
                    registry.estop_all()
            else:
                pt = pointer_from_hand(lm, mirror=False)
                if pt is not None:
                    self._missed = 0
                    self._last_any_hand_at = now_s
                    # Apply ergonomic sensitivity around screen center before temporal smoothing (no recursive gain overshoot).
                    scaled_x = max(0.0, min(1.0, 0.5 + (pt[0] - 0.5) * sens))
                    scaled_y = max(0.0, min(1.0, 0.5 + (pt[1] - 0.5) * sens))
                    sm_x, sm_y, speed = self._filter.apply(scaled_x, scaled_y, now_s)
                    if self._was_clutched and self._last_pt is not None:
                        self._clutch_off_x = self._last_pt[0] - sm_x
                        self._clutch_off_y = self._last_pt[1] - sm_y
                        self._was_clutched = False
                    adj_x = sm_x + self._clutch_off_x
                    adj_y = sm_y + self._clutch_off_y
                    if adj_x < 0.0:
                        adj_x = 0.0
                        self._clutch_off_x = -sm_x
                    elif adj_x > 1.0:
                        adj_x = 1.0
                        self._clutch_off_x = 1.0 - sm_x
                    if adj_y < 0.0:
                        adj_y = 0.0
                        self._clutch_off_y = -sm_y
                    elif adj_y > 1.0:
                        adj_y = 1.0
                        self._clutch_off_y = 1.0 - sm_y

                    # Pinch-lock: hold pointer anchored during single-hand air-click so finger curl never drifts off target.
                    left_absent_now = (not two_hand_on) and action_lm is None
                    if eff_name == "pinch" and left_absent_now and self._hover_anchor is not None:
                        sx, sy = self._hover_anchor
                        speed = 0.0
                    else:
                        prev_x, prev_y = self._last_pt if self._last_pt else (None, None)
                        sx, sy, moved = cursor_step(adj_x, adj_y, prev_x, prev_y, self.cfg["deadzone"], sens)
                        if eff_name == "point":
                            self._hover_anchor = (sx, sy)
                        elif self._hover_anchor is None:
                            self._hover_anchor = (sx, sy)

                    if self._last_pt and self._last_pt_t > 0:
                        dt = max(0.008, now_s - self._last_pt_t)
                        self._vx = (sx - self._last_pt[0]) / dt
                        self._vy = (sy - self._last_pt[1]) / dt
                    self._last_pt = (sx, sy)
                    self._last_pt_t = now_s
                    pointer_out = {"x": round(sx, 4), "y": round(sy, 4), "speed": round(speed, 2)}

            if os_active and not clutch_active:
                left_recent = action_lm is not None or (self._left_last_seen > 0 and (now_s - self._left_last_seen) < 0.8)
                # Two-hand mode: right-hand pinch is just pointing (clicks belong to the left hand only).
                can_steer = eff_name == "point" or (eff_name == "pinch" and (two_hand_on or not left_recent))
                if pointer_out and can_steer:
                    self.os_input.move_norm(pointer_out["x"], pointer_out["y"], margin=self.cfg["edge_margin"])
                    self._scroll_ref_y = None
                elif eff_name == "spider" and pointer_out and not self._left_dragging and self.cfg.get("window_grab", True):
                    spider_abs = self.os_input.move_norm(pointer_out["x"], pointer_out["y"], margin=self.cfg["edge_margin"])
                    self._scroll_ref_y = None
                elif eff_name == "two" and self.cfg["scroll_on_two"]:
                    cy = float(lm[8]["y"])
                    if self._scroll_ref_y is not None:
                        dy = cy - self._scroll_ref_y
                        if abs(dy) >= 0.014:
                            self.os_input.scroll(-dy * 24.0)
                            self._scroll_ref_y = cy
                            self._swipe_lock_until = max(self._swipe_lock_until, now_s + 0.45)
                    else:
                        self._scroll_ref_y = cy
                else:
                    self._scroll_ref_y = None
            else:
                self._scroll_ref_y = None
        else:
            self._prev_pinch = False
            self._prev_mid_pinch = False
            self._scroll_ref_y = None

        left_pose = self._step_action_hand(action_lm, now_s, permitted, os_active, pointer_out, in_rei)
        self._step_spider(spider_abs, now_s, pointer_out, in_rei)

        # Single-hand pinch click ONLY in one-hand mode (two-hand mode: clicks come from the left hand alone)
        left_present_or_recent = two_hand_on or action_lm is not None
        if not left_present_or_recent and lm is not None and eff_name == "pinch":
            step_dt = (now_s - self._single_pinch_last_t) if self._single_pinch_last_t > 0 else 0.05
            self._single_pinch_last_t = now_s
            if self._single_pinch_frames == 0:
                self._single_pinch_since = now_s
            self._single_pinch_frames += 1
            req_s_frames = 3 if step_dt < 0.032 else 2
            if (
                self._single_pinch_frames >= req_s_frames
                and (now_s - self._single_pinch_since) >= 0.045
                and not self._metrics.get("_single_pinch_held")
            ):
                self._metrics["_single_pinch_held"] = True
                if now_s >= self._pinch_cooldown_until and permitted and self.cfg["click_on_pinch"]:
                    self._pinch_cooldown_until = now_s + 0.34
                    if os_active:
                        self.os_input.click("left")
                    self._emit_event("click", "pinch", pointer_out, in_rei)
        else:
            self._single_pinch_frames = 0
            self._single_pinch_since = 0.0
            self._single_pinch_last_t = 0.0
            self._metrics["_single_pinch_held"] = False

        # Swipes & debounced right-hand wake / mute / confirm
        swipe = self._detect_swipe(
            eff_name,
            pointer_out["x"] if pointer_out else (float(lm[8]["x"]) if lm else 0.5),
            float(lm[8]["y"]) if lm else 0.5,
            now_s,
        )
        debounced = self._debounce_pose(eff_name if lm is not None else "none", now_s)
        trigger = swipe or (eff_name if debounced and eff_name not in ("point", "two", "pinch", "middle_pinch", "fist", "spider") else "")

        if trigger == "open_palm":
            if permitted:
                self._emit_event("wake", "open_palm", pointer_out, in_rei)
        elif trigger == "thumbs_up":
            held_long_enough = (now_s - self._deb_since) >= max(0.58, float(self.cfg["hold_ms"]) * 2.4 / 1000.0)
            if permitted and action_lm is None and shortcuts_on and held_long_enough and conf >= 0.84:
                if os_active and not in_rei and now_s >= self._left_action_cooldowns.get("thumbs_up", 0.0):
                    self._left_action_cooldowns["thumbs_up"] = now_s + 1.2
                    self.os_input.press_key(VK_RETURN)
                self._emit_event("confirm", "thumbs_up", pointer_out, in_rei)
        elif trigger == "thumb_down":
            if (now_s - self._deb_since) >= 1.1:
                self._emit_event("privacy_mute", "thumb_down", pointer_out, in_rei)
                self.mute()
        elif trigger in ("swipe_left", "swipe_right"):
            if permitted:
                if os_active and shortcuts_on and not in_rei:
                    if trigger == "swipe_left":
                        self.os_input.hotkey(VK_CONTROL, VK_SHIFT, VK_TAB)
                    else:
                        self.os_input.hotkey(VK_CONTROL, VK_TAB)
                action = "panel_prev" if trigger == "swipe_left" else "panel_next"
                self._emit_event(action, trigger, pointer_out, in_rei)

        display_pose = "clutch" if clutch_active else (
            left_pose if left_pose in ("pinch", "left_v", "middle_pinch", "left_fist", "left_drag")
            else (left_pose if (lm is None and left_pose != "none") else right_pose)
        )
        if conf <= 0.0 and action_lm is not None and left_pose != "none":
            conf = 0.88
        self._metrics["raw_pose"] = display_pose
        self._metrics["active_pose"] = display_pose if conf >= 0.45 else right_pose
        self._metrics["right_pose"] = right_pose
        self._metrics["left_pose"] = left_pose
        self._metrics["clutch_active"] = clutch_active
        self._metrics["left_dragging"] = self._left_dragging
        self._metrics["window_grab"] = self._web.active
        self._metrics["raw_confidence"] = round(conf * 100)
        self._metrics["pointer"] = pointer_out

        roles = []
        for idx_h, hand_lm in enumerate(all_hands):
            if hand_lm is lm:
                roles.append(("pointer", right_pose))
            elif hand_lm is action_lm:
                roles.append(("action", left_pose))
            else:
                roles.append(("hand", "none"))
        self._preview_overlay = {
            "roles": roles,
            "clutch": clutch_active,
            "dragging": self._left_dragging,
        }

        return self.status()

    def _step_enroll(self, vec: list[float], x: float, y: float, ear: float | None, crop_rgb, now_s: float) -> None:
        with self._enroll_lock:
            st = self._enroll_state
            if not st["active"]:
                return
            if (now_s - st["last_sample_at"]) < 0.06:
                return
            st["last_sample_at"] = now_s
            st["vectors"].append(vec)
            st["samples"].append({"x": x, "y": y, "ear": ear})
            if st["keep_images"] and crop_rgb is not None:
                import cv2
                ok, buf = cv2.imencode(".jpg", cv2.cvtColor(crop_rgb, cv2.COLOR_RGB2BGR), [int(cv2.IMWRITE_JPEG_QUALITY), 85])
                if ok:
                    st["raw_jpegs"].append(bytes(buf))
            vecs = list(st["vectors"])
            samps = list(st["samples"])
            st["collected"] = len(vecs)
            live = face_match.liveness_ok(samps, min_frames=8)
            st["blink"] = bool(live.get("blink"))
            st["motion"] = float(live.get("motion") or 0.0)
            if len(vecs) < 20:
                st["message"] = f"Yüz taranıyor ({len(vecs)}/20) — göz kırpın ve hafifçe başınızı oynatın"
                return
            if not live["ok"]:
                if not st["blink"]:
                    st["message"] = "20 kare hazır — tamamlamak için lütfen bir kez göz kırpın"
                else:
                    st["message"] = "20 kare hazır — tamamlamak için başınızı çok hafif oynatın"
                return
            res = face_store.enroll(
                vecs,
                samps,
                name=st["name"],
                keep_images=st["keep_images"],
                images=list(st["raw_jpegs"]) if st["keep_images"] else None,
            )
            st["active"] = False
            st["done"] = True
            st["ok"] = bool(res.get("ok"))
            st["error"] = str(res.get("error") or "")
            st["message"] = f"Sahip yüzü kaydedildi: {res.get('name', '')}" if res.get("ok") else st["error"]

    def _init_hand_landmarker(self):
        from mediapipe.tasks import python as mp_py
        from mediapipe.tasks.python import vision

        hand_bytes = _HAND_TASK.read_bytes()
        self._hand_landmarker = vision.HandLandmarker.create_from_options(
            vision.HandLandmarkerOptions(
                base_options=mp_py.BaseOptions(model_asset_buffer=hand_bytes),
                running_mode=vision.RunningMode.VIDEO,
                num_hands=2,
                min_hand_detection_confidence=0.55,
                min_hand_presence_confidence=0.55,
                min_tracking_confidence=0.50,
            )
        )
        self._model_error = ""

    def _init_face_landmarker(self):
        from mediapipe.tasks import python as mp_py
        from mediapipe.tasks.python import vision

        if _FACE_TASK.is_file():
            face_bytes = _FACE_TASK.read_bytes()
            self._face_landmarker = vision.FaceLandmarker.create_from_options(
                vision.FaceLandmarkerOptions(
                    base_options=mp_py.BaseOptions(model_asset_buffer=face_bytes),
                    running_mode=vision.RunningMode.VIDEO,
                    num_faces=1,
                    min_face_detection_confidence=0.35,
                    min_face_presence_confidence=0.35,
                    min_tracking_confidence=0.35,
                )
            )

    def _close_obj(self, attr: str) -> None:
        obj = getattr(self, attr, None)
        if obj is not None:
            try:
                obj.close()
            except Exception:
                pass
            setattr(self, attr, None)

    def _run_face_loop(self) -> None:
        import cv2
        import mediapipe as mp

        try:
            self._init_face_landmarker()
        except Exception:
            return
        if self._face_landmarker is None:
            return

        last_seq = -1
        try:
            while not self._stop_ev.is_set():
                enrolling = self._enroll_state["active"]
                interval = 0.04 if enrolling else 0.14
                grab = self._grabber
                if grab is None:
                    break
                seq, frame_bgr, _ts = grab.latest()
                if frame_bgr is None or seq == last_seq:
                    time.sleep(0.02)
                    continue
                last_seq = seq
                now_s = time.monotonic()

                fh, fw = frame_bgr.shape[:2]
                det_w = 320
                det_h = max(180, int(round(fh * (det_w / max(1, fw)))))
                det_bgr = cv2.flip(cv2.resize(frame_bgr, (det_w, det_h), interpolation=cv2.INTER_LINEAR), 1)
                det_rgb = cv2.cvtColor(det_bgr, cv2.COLOR_BGR2RGB)
                mp_img = mp.Image(image_format=mp.ImageFormat.SRGB, data=det_rgb)

                ts_ms = max(self._last_face_ts_ms + 1, int(now_s * 1000))
                self._last_face_ts_ms = ts_ms
                f_res = self._face_landmarker.detect_for_video(mp_img, ts_ms)
                face_lms = [{"x": p.x, "y": p.y, "z": p.z} for p in f_res.face_landmarks[0]] if f_res.face_landmarks else None

                self._face_present = bool(face_lms)
                if face_lms:
                    xs = [p["x"] for p in face_lms]
                    ys = [p["y"] for p in face_lms]
                    pad_x = (max(xs) - min(xs)) * 0.25
                    pad_y = (max(ys) - min(ys)) * 0.25
                    self._face_norm_box = (
                        max(0.0, min(xs) - pad_x),
                        max(0.0, min(ys) - pad_y),
                        min(1.0, max(xs) + pad_x),
                        min(1.0, max(ys) + pad_y),
                    )
                    self._face_zone, self._face_zone_at = face_norm_box(face_lms), now_s
                    arc_interval = 0.06 if enrolling else (0.20 if face_store.presence().get("identity") != "owner" else 0.60)
                    if enrolling or (now_s - self._last_face_check) >= arc_interval:
                        self._last_face_check = now_s
                        crop = crop_mirrored_face_112(frame_bgr, face_lms)
                        if crop is not None:
                            t_arc = time.perf_counter()
                            vec = face_embed.embed_rgb(crop)
                            if vec is not None:
                                self._metrics["face_latency_ms"] = round((time.perf_counter() - t_arc) * 1000.0, 1)
                                ear = eye_aspect_ratio(face_lms)
                                nose = face_lms[1] if len(face_lms) > 1 else face_lms[0]
                                fx, fy = float(nose["x"]), float(nose["y"])
                                if enrolling:
                                    self._step_enroll(vec, fx, fy, ear, crop, now_s)
                                else:
                                    face_store.observe(vec, x=fx, y=fy)
                else:
                    self._face_norm_box = None
                    if (now_s - self._last_face_check) >= 0.5:
                        self._last_face_check = now_s
                        face_store.observe(None)
                time.sleep(interval)
        except RuntimeError:
            pass
        finally:
            self._close_obj("_face_landmarker")

    def _render_preview(self, det_bgr, hand_list: list[list[dict]], face_norm_box, frame_bgr=None) -> None:
        import cv2

        if frame_bgr is not None:
            fh, fw = frame_bgr.shape[:2]
            pv_w = 480
            pv_h = max(270, int(round(fh * (pv_w / max(1, fw)))))
            canvas = cv2.flip(cv2.resize(frame_bgr, (pv_w, pv_h), interpolation=cv2.INTER_LINEAR), 1)
        else:
            canvas = det_bgr.copy() if (face_norm_box is not None or hand_list) else det_bgr
        h, w = canvas.shape[:2]
        if face_norm_box is not None:
            nx1, ny1, nx2, ny2 = face_norm_box
            fx1, fy1, fx2, fy2 = int(nx1 * w), int(ny1 * h), int(nx2 * w), int(ny2 * h)
            is_owner = face_store.presence().get("identity") == "owner"
            color = (155, 232, 16) if is_owner else (44, 158, 255)
            # Biometric L-bracket corners around detected face
            bw = max(10, min(24, (fx2 - fx1) // 4))
            bh = max(10, min(24, (fy2 - fy1) // 4))
            for cx0, cy0, dx, dy in (
                (fx1, fy1, 1, 1), (fx2, fy1, -1, 1),
                (fx1, fy2, 1, -1), (fx2, fy2, -1, -1),
            ):
                cv2.line(canvas, (cx0, cy0), (cx0 + dx * bw, cy0), color, 2, cv2.LINE_AA)
                cv2.line(canvas, (cx0, cy0), (cx0, cy0 + dy * bh), color, 2, cv2.LINE_AA)
            bio_lbl = "BIYOMETRI: SAHIP" if is_owner else "BIYOMETRI: TARAMA"
            cv2.putText(canvas, bio_lbl, (fx1, max(38, fy1 - 6)), cv2.FONT_HERSHEY_SIMPLEX, 0.38, color, 1, cv2.LINE_AA)

        overlay = dict(self._preview_overlay or {})
        roles = overlay.get("roles") or []
        role_tags = []
        _TAG_MAP = {
            "point": "IMLEC",
            "clutch": "DEBRIYAJ",
            "two": "KAYDIR",
            "open_palm": "DINLE",
            "pinch": "SOL TIK",
            "left_drag": "SURUKLE",
            "left_v": "SAG TIK",
            "middle_pinch": "SAG TIK",
            "left_fist": "CIFT TIK",
            "left_ready": "HAZIR",
            "left_wait": "BEKLE",
            "thumbs_up": "ONAY",
            "thumb_down": "SUSTUR",
        }

        dom_left = self.cfg.get("dominant") == "left"
        for idx_i, pts in enumerate(hand_list[:2]):
            role, rpose = roles[idx_i] if idx_i < len(roles) else ("pointer" if idx_i == 0 else "action", "none")
            is_ptr = role == "pointer"
            is_clutch = is_ptr and rpose == "clutch"
            # BGR J.A.R.V.I.S. tones: clutch amber (#ff9e2c -> 44,158,255), pointer arc cyan (#00e5ff -> 255,229,0), action ice-mint
            action_active = rpose in ("pinch", "left_drag", "left_v", "middle_pinch", "left_fist")
            line_col = (44, 158, 255) if is_clutch else ((255, 229, 0) if is_ptr else (155, 232, 16) if action_active else ((248, 189, 56) if rpose == "left_ready" else (180, 140, 80)))
            pxs = [(int(p["x"] * w), int(p["y"] * h)) for p in pts]
            for a, b in _HAND_CONNECTIONS:
                if a < len(pxs) and b < len(pxs):
                    cv2.line(canvas, pxs[a], pxs[b], line_col, 2, cv2.LINE_AA)
            if not is_ptr and len(pxs) > 12:
                if rpose in ("pinch", "left_drag"):
                    cv2.line(canvas, pxs[4], pxs[8], (155, 232, 16), 3, cv2.LINE_AA)
                    cv2.circle(canvas, pxs[8], 7, (155, 232, 16), 2, cv2.LINE_AA)
                elif rpose == "left_v":
                    cv2.circle(canvas, pxs[8], 7, (255, 229, 0), 2, cv2.LINE_AA)
                    cv2.circle(canvas, pxs[12], 7, (255, 229, 0), 2, cv2.LINE_AA)
                elif rpose == "middle_pinch":
                    cv2.line(canvas, pxs[4], pxs[12], (255, 229, 0), 3, cv2.LINE_AA)
                elif rpose == "left_fist" and len(pxs) > 0:
                    cv2.circle(canvas, pxs[0], 12, (155, 232, 16), 2, cv2.LINE_AA)
            for i, (cx, cy) in enumerate(pxs):
                if is_ptr and i == 8:
                    tip_col = (44, 158, 255) if is_clutch else (255, 229, 0)
                    cv2.circle(canvas, (cx, cy), 4, (255, 255, 255), -1, cv2.LINE_AA)
                    cv2.circle(canvas, (cx, cy), 9, tip_col, 1, cv2.LINE_AA)
                    cv2.circle(canvas, (cx, cy), 14, tip_col, 1, cv2.LINE_AA)
                    cv2.line(canvas, (cx - 17, cy), (cx - 11, cy), tip_col, 1, cv2.LINE_AA)
                    cv2.line(canvas, (cx + 11, cy), (cx + 17, cy), tip_col, 1, cv2.LINE_AA)
                    cv2.line(canvas, (cx, cy - 17), (cx, cy - 11), tip_col, 1, cv2.LINE_AA)
                    cv2.line(canvas, (cx, cy + 11), (cx, cy + 17), tip_col, 1, cv2.LINE_AA)
                elif is_clutch and i == 0:
                    cv2.circle(canvas, (cx, cy), 14, (44, 158, 255), 2, cv2.LINE_AA)
                    cv2.circle(canvas, (cx, cy), 4, (44, 158, 255), -1, cv2.LINE_AA)
                elif i in (4, 8, 12, 16, 20):
                    cv2.circle(canvas, (cx, cy), 4, line_col, -1, cv2.LINE_AA)
                else:
                    cv2.circle(canvas, (cx, cy), 2, (235, 248, 255), -1, cv2.LINE_AA)
            if pxs:
                prefix = ("SOL" if is_ptr else "SAG") if dom_left else ("SAG" if is_ptr else "SOL")
                tag_txt = _TAG_MAP.get(rpose, "EL" if rpose in ("none", "other", "") else rpose.upper())
                role_tags.append(f"{prefix}: {tag_txt}")
                lbl_x = max(8, min(w - 110, pxs[0][0] - 28))
                lbl_y = max(38, min(h - 26, pxs[0][1] + 18))
                cv2.putText(canvas, f"{prefix} // {tag_txt}", (lbl_x, lbl_y), cv2.FONT_HERSHEY_SIMPLEX, 0.42, line_col, 1, cv2.LINE_AA)

        banner = "OPTIK // " + (" | ".join(role_tags) if role_tags else "EL BEKLENIYOR")
        cv2.rectangle(canvas, (4, 4), (min(w - 4, 24 + len(banner) * 8), 27), (20, 10, 5), -1)
        cv2.rectangle(canvas, (4, 4), (min(w - 4, 24 + len(banner) * 8), 27), (160, 140, 20), 1)
        dot_col = (155, 232, 16) if hand_list else (248, 189, 56)
        cv2.circle(canvas, (15, 16), 4, dot_col, -1, cv2.LINE_AA)
        cv2.putText(canvas, banner, (25, 20), cv2.FONT_HERSHEY_SIMPLEX, 0.42, (255, 244, 224), 1, cv2.LINE_AA)

        # Bottom subtle FPS / Two-Hand strip
        fps_val = int(round(float(self._metrics.get("actual_fps") or 0)))
        two_hand_on = bool(self.cfg.get("two_hand_mode", True))
        fps_str = f"TAKIP {fps_val} FPS | 2-EL {'ON' if two_hand_on else 'OFF'}"
        cv2.rectangle(canvas, (4, h - 22), (min(w - 4, 20 + len(fps_str) * 7), h - 4), (20, 10, 5), -1)
        cv2.putText(canvas, fps_str, (10, h - 8), cv2.FONT_HERSHEY_SIMPLEX, 0.38, (220, 205, 130), 1, cv2.LINE_AA)

        ok, buf = cv2.imencode(".jpg", canvas, [int(cv2.IMWRITE_JPEG_QUALITY), 76])
        if ok:
            with self._jpeg_lock:
                self._latest_jpeg = bytes(buf)

    def _run_loop(self) -> None:
        import cv2
        import mediapipe as mp

        try:
            self._init_hand_landmarker()
        except Exception as exc:
            self._model_error = f"Model başlatılamadı: {exc}"
            self._running = False
            return

        # Pre-warm preview encoding on startup so the first UI connection gets a frame immediately.
        self._last_stream_req = time.monotonic()
        last_seq = -1
        fps_count = 0
        fps_win = time.monotonic()

        try:
            while not self._stop_ev.is_set():
                grab = self._grabber
                if grab is None:
                    break
                seq, frame_bgr, _ts = grab.latest()
                if frame_bgr is None or seq == last_seq:
                    time.sleep(0.002)
                    continue
                last_seq = seq
                now_s = time.monotonic()
                target_dt = 1.0 / max(15, self.cfg["fps"])
                t_start = time.perf_counter()

                # Higher-res (640px) mirrored RGB costs only ~0.4ms more than 320px while sharpening distant fingertips 4x.
                fh, fw = frame_bgr.shape[:2]
                det_w = 640 if fw >= 640 else fw
                det_h = max(180, int(round(fh * (det_w / max(1, fw)))))
                det_bgr = cv2.flip(cv2.resize(frame_bgr, (det_w, det_h), interpolation=cv2.INTER_LINEAR), 1)
                det_rgb = cv2.cvtColor(det_bgr, cv2.COLOR_BGR2RGB)
                mp_img = mp.Image(image_format=mp.ImageFormat.SRGB, data=det_rgb)

                ts_ms = max(self._last_detect_ts_ms + 1, int(now_s * 1000))
                self._last_detect_ts_ms = ts_ms

                t_h = time.perf_counter()
                h_res = self._hand_landmarker.detect_for_video(mp_img, ts_ms)
                self._metrics["hand_latency_ms"] = round((time.perf_counter() - t_h) * 1000.0, 1)
                hands = [[{"x": p.x, "y": p.y, "z": p.z} for p in h] for h in (h_res.hand_landmarks or [])]
                # MediaPipe HandLandmarker expects unmirrored camera images; on horizontally mirrored det_bgr it outputs
                # inverted chirality ("Left" for physical Right hand). Invert to physical Right/Left right here!
                handed = []
                handed_scores = []
                for cat in (getattr(h_res, "handedness", None) or []):
                    if not cat:
                        handed.append("")
                        handed_scores.append(0.0)
                        continue
                    raw_c = str(cat[0].category_name or "").strip().lower()
                    phys = "Right" if raw_c.startswith("l") else ("Left" if raw_c.startswith("r") else "")
                    handed.append(phys)
                    handed_scores.append(float(getattr(cat[0], "score", 0.0) or 0.0))

                self.process_landmarks(
                    hands,
                    None,
                    now_s=now_s,
                    run_arcface=False,
                    handedness=handed,
                    handedness_scores=handed_scores,
                )

                if (now_s - self._last_stream_req) < 5.0:
                    self._render_preview(det_bgr, hands, self._face_norm_box, frame_bgr=frame_bgr)

                fps_count += 1
                if (now_s - fps_win) >= 1.0:
                    self._metrics["actual_fps"] = round(fps_count / (now_s - fps_win), 1)
                    fps_count = 0
                    fps_win = now_s

                spent = time.perf_counter() - t_start
                if spent < target_dt:
                    time.sleep(min(0.015, target_dt - spent))
        except RuntimeError:
            pass
        finally:
            self._close_obj("_hand_landmarker")


VISION = VisionService()
atexit.register(VISION.stop)
