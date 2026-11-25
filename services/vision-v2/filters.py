"""Pure Python signal filtering and hand-geometry primitives for Lunax Vision v2.

Mirrors `packages/shared/src/lunaxVision.ts` so desktop sidecar inference and
TypeScript unit tests agree deterministically.
"""
from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Any, Sequence

try:
    from protocol import FaceGuardRegion, HandLandmarkPoint
except ImportError:
    from .protocol import FaceGuardRegion, HandLandmarkPoint


def clamp01(value: float) -> float:
    if not math.isfinite(value):
        return 0.0
    return max(0.0, min(1.0, float(value)))


def _smoothing_factor(dt_sec: float, cutoff_hz: float) -> float:
    r = 2.0 * math.pi * max(0.01, cutoff_hz) * dt_sec
    return r / (r + 1.0)


class OneEuroFilter1D:
    """Adaptive 1D One-Euro filter eliminating jitter while preserving fast motion."""

    def __init__(
        self,
        min_cutoff: float = 1.2,
        beta: float = 0.25,
        d_cutoff: float = 1.0,
    ) -> None:
        self.min_cutoff = max(0.01, float(min_cutoff))
        self.beta = max(0.0, float(beta))
        self.d_cutoff = max(0.01, float(d_cutoff))
        self._x_prev: float | None = None
        self._dx_prev: float = 0.0
        self._t_prev_sec: float | None = None

    def configure(
        self,
        min_cutoff: float,
        beta: float,
        d_cutoff: float | None = None,
    ) -> None:
        self.min_cutoff = max(0.01, float(min_cutoff))
        self.beta = max(0.0, float(beta))
        if d_cutoff is not None:
            self.d_cutoff = max(0.01, float(d_cutoff))

    def reset(self) -> None:
        self._x_prev = None
        self._dx_prev = 0.0
        self._t_prev_sec = None

    @property
    def last_value(self) -> float | None:
        return self._x_prev

    def filter(self, value: float, timestamp_sec: float) -> float:
        value = float(value)
        timestamp_sec = float(timestamp_sec)
        if self._x_prev is None or self._t_prev_sec is None:
            self._x_prev = value
            self._dx_prev = 0.0
            self._t_prev_sec = timestamp_sec
            return value

        raw_dt = timestamp_sec - self._t_prev_sec
        dt = raw_dt if raw_dt > 1e-4 else (1.0 / 60.0)
        a_d = _smoothing_factor(dt, self.d_cutoff)
        dx = (value - self._x_prev) / dt
        dx_hat = a_d * dx + (1.0 - a_d) * self._dx_prev

        cutoff = self.min_cutoff + self.beta * abs(dx_hat)
        a = _smoothing_factor(dt, cutoff)
        x_hat = a * value + (1.0 - a) * self._x_prev

        self._x_prev = x_hat
        self._dx_prev = dx_hat
        self._t_prev_sec = timestamp_sec
        return x_hat


def _xyz(point: HandLandmarkPoint | dict[str, Any]) -> tuple[float, float, float]:
    if isinstance(point, HandLandmarkPoint):
        return point.x, point.y, point.z
    return (
        float(point.get("x", 0.0)),
        float(point.get("y", 0.0)),
        float(point.get("z", 0.0)),
    )


def dist2d(
    a: HandLandmarkPoint | dict[str, Any],
    b: HandLandmarkPoint | dict[str, Any],
) -> float:
    ax, ay, _ = _xyz(a)
    bx, by, _ = _xyz(b)
    return math.hypot(ax - bx, ay - by)


def dist3d(
    a: HandLandmarkPoint | dict[str, Any],
    b: HandLandmarkPoint | dict[str, Any],
) -> float:
    ax, ay, az = _xyz(a)
    bx, by, bz = _xyz(b)
    dx = ax - bx
    dy = ay - by
    dz = az - bz
    return math.sqrt(dx * dx + dy * dy + dz * dz)


def cos_angle(
    a: HandLandmarkPoint | dict[str, Any],
    b: HandLandmarkPoint | dict[str, Any],
    c: HandLandmarkPoint | dict[str, Any],
    use_z: bool = False,
) -> float:
    ax, ay, az = _xyz(a)
    bx, by, bz = _xyz(b)
    cx, cy, cz = _xyz(c)
    v1x, v1y = ax - bx, ay - by
    v2x, v2y = cx - bx, cy - by
    if use_z:
        v1z, v2z = az - bz, cz - bz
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


def compute_palm_scale(landmarks: Sequence[HandLandmarkPoint | dict[str, Any]]) -> float:
    """Computes 3D palm scale from wrist (0), index MCP (5), middle MCP (9), pinky MCP (17)."""
    if len(landmarks) < 18:
        return 0.0
    return max(
        dist3d(landmarks[0], landmarks[9]),
        dist3d(landmarks[5], landmarks[17]),
        dist3d(landmarks[0], landmarks[5]),
    )


_PALM_INDICES = (0, 5, 9, 13, 17)
_FINGERTIP_INDICES = (4, 8, 12, 16, 20)


def is_hand_near_face_guard(
    hand: Sequence[HandLandmarkPoint | dict[str, Any]] | None,
    face_box_or_chin: (
        FaceGuardRegion
        | tuple[float, float, float, float]
        | list[float]
        | dict[str, Any]
        | None
    ),
) -> bool:
    """Returns True when the hand rests near the face, cheek, chin, or mouth zone."""
    if not hand or len(hand) < 21 or face_box_or_chin is None:
        return False

    palm_pts = [_xyz(hand[idx]) for idx in _PALM_INDICES]
    palm_cx = sum(pt[0] for pt in palm_pts) / len(palm_pts)
    palm_cy = sum(pt[1] for pt in palm_pts) / len(palm_pts)

    if (
        isinstance(face_box_or_chin, dict)
        and "x" in face_box_or_chin
        and "y" in face_box_or_chin
    ):
        cx = float(face_box_or_chin["x"])
        cy = float(face_box_or_chin["y"])
        radius = max(0.02, float(face_box_or_chin.get("radius", 0.14)))
        if math.hypot(palm_cx - cx, palm_cy - cy) <= radius:
            return True
        tips_near = 0
        for idx in _FINGERTIP_INDICES:
            tx, ty, _ = _xyz(hand[idx])
            if math.hypot(tx - cx, ty - cy) <= radius:
                tips_near += 1
        return tips_near >= 2

    explicit_chin_y: float | None = None
    if isinstance(face_box_or_chin, FaceGuardRegion):
        raw_x1, raw_y1, raw_x2, raw_y2 = (
            face_box_or_chin.x1,
            face_box_or_chin.y1,
            face_box_or_chin.x2,
            face_box_or_chin.y2,
        )
        explicit_chin_y = face_box_or_chin.chin_y
    elif isinstance(face_box_or_chin, dict):
        raw_x1 = float(face_box_or_chin["x1"])
        raw_y1 = float(face_box_or_chin["y1"])
        raw_x2 = float(face_box_or_chin["x2"])
        raw_y2 = float(face_box_or_chin["y2"])
        chin_val = face_box_or_chin.get("chinY", face_box_or_chin.get("chin_y"))
        explicit_chin_y = float(chin_val) if chin_val is not None else None
    elif isinstance(face_box_or_chin, (tuple, list)) and len(face_box_or_chin) == 4:
        raw_x1, raw_y1, raw_x2, raw_y2 = (float(v) for v in face_box_or_chin)
    else:
        return False

    x1, x2 = min(raw_x1, raw_x2), max(raw_x1, raw_x2)
    y1, y2 = min(raw_y1, raw_y2), max(raw_y1, raw_y2)
    chin_bottom = (
        max(y2, explicit_chin_y) if explicit_chin_y is not None else y2 + (y2 - y1) * 0.30
    )

    def _inside(px: float, py: float, bottom: float) -> bool:
        return x1 <= px <= x2 and y1 <= py <= bottom

    if _inside(palm_cx, palm_cy, chin_bottom):
        return True

    tips_inside = 0
    for idx in _FINGERTIP_INDICES:
        tx, ty, _ = _xyz(hand[idx])
        if _inside(tx, ty, y2):
            tips_inside += 1
    return tips_inside >= 2


_FINGER_JOINTS: dict[str, tuple[int, int, int, int]] = {
    "index": (5, 6, 7, 8),
    "middle": (9, 10, 11, 12),
    "ring": (13, 14, 15, 16),
    "pinky": (17, 18, 19, 20),
}


def is_finger_extended(
    landmarks: Sequence[HandLandmarkPoint | dict[str, Any]],
    name: str,
    palm_scale: float,
) -> bool:
    wrist = landmarks[0]
    if name == "thumb":
        tip = landmarks[4]
        ip = landmarks[3]
        tip_w = dist2d(tip, wrist)
        ip_w = dist2d(ip, wrist)
        away_idx = dist2d(tip, landmarks[5]) > palm_scale * 0.45
        away_mid = dist2d(tip, landmarks[9]) > palm_scale * 0.42
        away_pinky = dist2d(tip, landmarks[17]) > palm_scale * 0.45
        return tip_w > ip_w * 1.06 and away_idx and (away_mid or away_pinky)

    mcp_idx, pip_idx, _dip_idx, tip_idx = _FINGER_JOINTS[name]
    mcp = landmarks[mcp_idx]
    pip = landmarks[pip_idx]
    tip = landmarks[tip_idx]
    tip_w = dist2d(tip, wrist)
    pip_w = dist2d(pip, wrist)
    mcp_w = dist2d(mcp, wrist)
    tip_mcp = dist2d(tip, mcp)
    pip_mcp = dist2d(pip, mcp)
    ang2d = cos_angle(mcp, pip, tip, use_z=False)
    if tip_w > pip_w * 1.10 and tip_mcp > max(1e-5, pip_mcp) * 1.08 and ang2d < 0.0:
        return True

    _, _, tip_z = _xyz(tip)
    _, _, mcp_z = _xyz(mcp)
    if abs(tip_z - mcp_z) > 0.015:
        tip_mcp3 = dist3d(tip, mcp)
        pip_mcp3 = dist3d(pip, mcp)
        ang3d = cos_angle(mcp, pip, tip, use_z=True)
        if tip_mcp3 > max(1e-5, pip_mcp3) * 1.22 and ang3d < -0.35 and tip_w >= mcp_w * 0.88:
            return True
    return False


def is_finger_folded(
    landmarks: Sequence[HandLandmarkPoint | dict[str, Any]],
    name: str,
) -> bool:
    _, pip_idx, _, tip_idx = _FINGER_JOINTS[name]
    return dist2d(landmarks[tip_idx], landmarks[0]) < dist2d(landmarks[pip_idx], landmarks[0]) * 1.04


@dataclass(frozen=True)
class ClassifiedHandPose:
    pose: str
    confidence: float
    palm_scale: float
    pinch_norm: float
    middle_pinch_norm: float
    index_extended: bool
    middle_extended: bool
    ring_extended: bool
    pinky_extended: bool
    thumb_extended: bool


def classify_hand_pose(
    landmarks: Sequence[HandLandmarkPoint | dict[str, Any]],
    *,
    prev_pinch: bool = False,
    prev_middle_pinch: bool = False,
    enter_threshold: float = 0.30,
    exit_threshold: float = 0.48,
) -> ClassifiedHandPose:
    if len(landmarks) < 21:
        return ClassifiedHandPose(
            pose="none",
            confidence=0.0,
            palm_scale=0.0,
            pinch_norm=9.9,
            middle_pinch_norm=9.9,
            index_extended=False,
            middle_extended=False,
            ring_extended=False,
            pinky_extended=False,
            thumb_extended=False,
        )

    raw_palm_scale = compute_palm_scale(landmarks)
    palm_scale = max(0.02, raw_palm_scale)
    index_ext = is_finger_extended(landmarks, "index", palm_scale)
    middle_ext = is_finger_extended(landmarks, "middle", palm_scale)
    ring_ext = is_finger_extended(landmarks, "ring", palm_scale)
    pinky_ext = is_finger_extended(landmarks, "pinky", palm_scale)
    thumb_ext = is_finger_extended(landmarks, "thumb", palm_scale)
    fingers_up = int(index_ext) + int(middle_ext) + int(ring_ext) + int(pinky_ext)

    wrist = landmarks[0]
    thumb_tip = landmarks[4]
    thumb_mcp = landmarks[2]
    index_mcp = landmarks[5]
    index_tip = landmarks[8]
    middle_mcp = landmarks[9]
    middle_tip = landmarks[12]

    pinch_dist = dist2d(thumb_tip, index_tip)
    middle_dist = dist2d(thumb_tip, middle_tip)
    pinch_norm = pinch_dist / palm_scale
    mid_norm = middle_dist / palm_scale

    _, _, thumb_z = _xyz(thumb_tip)
    _, _, idx_z = _xyz(index_tip)
    _, _, mid_z = _xyz(middle_tip)
    pinch_dz_ok = abs(thumb_z - idx_z) < palm_scale * 0.70
    mid_dz_ok = abs(thumb_z - mid_z) < palm_scale * 0.70

    eff_exit = max(enter_threshold + 0.05, exit_threshold)
    idx_lim = eff_exit if prev_pinch else enter_threshold
    mid_lim = eff_exit if prev_middle_pinch else enter_threshold

    all_folded = (
        not index_ext
        and not middle_ext
        and not ring_ext
        and not pinky_ext
        and is_finger_folded(landmarks, "index")
        and is_finger_folded(landmarks, "middle")
        and is_finger_folded(landmarks, "ring")
        and is_finger_folded(landmarks, "pinky")
    )

    index_loop_ok = index_ext or (
        dist2d(index_tip, index_mcp) > palm_scale * 0.40
        and dist2d(index_tip, wrist) > dist2d(index_mcp, wrist) * 1.05
    )
    middle_loop_ok = middle_ext or (
        dist2d(middle_tip, middle_mcp) > palm_scale * 0.40
        and dist2d(middle_tip, wrist) > dist2d(middle_mcp, wrist) * 1.05
    )

    index_hit = pinch_dz_ok and pinch_norm <= idx_lim and index_loop_ok and not all_folded
    middle_hit = mid_dz_ok and mid_norm <= mid_lim and middle_loop_ok and not all_folded
    if index_hit and middle_hit:
        if pinch_dist <= middle_dist:
            middle_hit = False
        else:
            index_hit = False

    pose = "none"
    confidence = 0.0

    if index_hit:
        pose = "pinch"
        confidence = min(0.98, 0.84 + max(0.0, idx_lim - pinch_norm) * 0.50)
    elif middle_hit:
        pose = "middle_pinch"
        confidence = min(0.98, 0.84 + max(0.0, mid_lim - mid_norm) * 0.50)
    elif fingers_up == 4 or (fingers_up == 3 and index_ext and middle_ext and ring_ext):
        pose = "open_palm"
        confidence = 0.92 if fingers_up == 4 else 0.84
    elif (
        index_ext
        and pinky_ext
        and not middle_ext
        and not ring_ext
        and is_finger_folded(landmarks, "middle")
        and is_finger_folded(landmarks, "ring")
    ):
        pose = "spider"
        confidence = 0.90
    elif thumb_ext and fingers_up == 0 and pinch_norm > 0.48 and mid_norm > 0.48:
        tx, ty, _ = _xyz(thumb_tip)
        mx, my, _ = _xyz(thumb_mcp)
        _, wy, _ = _xyz(wrist)
        dy = ty - wy
        tdy = abs(ty - my)
        tdx = abs(tx - mx)
        if dy > palm_scale * 0.38 and tdy > max(palm_scale * 0.22, tdx * 1.15):
            pose = "thumb_down"
            confidence = 0.88
        else:
            pose = "fist"
            confidence = 0.86
    elif fingers_up == 0:
        pose = "fist"
        confidence = 0.90
    elif index_ext and middle_ext and not ring_ext and not pinky_ext:
        pose = "two"
        confidence = 0.88
    elif index_ext and not middle_ext and not ring_ext and not pinky_ext:
        pose = "point"
        confidence = 0.89

    return ClassifiedHandPose(
        pose=pose,
        confidence=confidence,
        palm_scale=raw_palm_scale,
        pinch_norm=pinch_norm,
        middle_pinch_norm=mid_norm,
        index_extended=index_ext,
        middle_extended=middle_ext,
        ring_extended=ring_ext,
        pinky_extended=pinky_ext,
        thumb_extended=thumb_ext,
    )
