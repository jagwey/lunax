"""NDJSON wire protocol and schema types for Lunax Vision v2.

Matches `packages/shared/src/lunaxVision.ts` field-for-field in camelCase JSON
so the Effect server (`LunaxVisionService.ts`) and Python sidecar (`runner.py`)
communicate cleanly over stdio without translation drift.
"""
from __future__ import annotations

import json
import math
import time
from dataclasses import dataclass, field
from typing import Any

VISION_BACKEND_STATES = frozenset(
    {"stopped", "starting", "running", "muted", "paused_game_guard", "error"}
)

GESTURE_KINDS = frozenset(
    {
        "none",
        "point",
        "pinch_click",
        "pinch_drag",
        "right_click",
        "double_click",
        "clutch_pause",
        "scroll",
        "swipe_left",
        "swipe_right",
        "window_grab",
        "window_fling",
        "radial_menu",
        "open_palm_wake",
        "estop",
    }
)

HAND_MODES = frozenset({"single_hand", "two_hand"})
HANDEDNESS_VALUES = frozenset({"left", "right"})
HAND_SCOPES = frozenset({"single_hand", "two_hand", "both"})


def now_ms() -> int:
    return int(time.time() * 1000)


def _finite_float(raw: Any, name: str) -> float:
    if isinstance(raw, bool) or not isinstance(raw, (int, float)):
        raise ValueError(f"{name} must be a finite number.")
    value = float(raw)
    if not math.isfinite(value):
        raise ValueError(f"{name} must be finite.")
    return value


def _positive_float(raw: Any, name: str) -> float:
    value = _finite_float(raw, name)
    if value <= 0.0:
        raise ValueError(f"{name} must be > 0.")
    return value


def _non_negative_float(raw: Any, name: str) -> float:
    value = _finite_float(raw, name)
    if value < 0.0:
        raise ValueError(f"{name} must be >= 0.")
    return value


def _unit_float(raw: Any, name: str) -> float:
    value = _finite_float(raw, name)
    if value < 0.0 or value > 1.0:
        raise ValueError(f"{name} must be between 0 and 1.")
    return value


def _non_negative_int(raw: Any, name: str) -> int:
    if isinstance(raw, bool) or not isinstance(raw, int):
        raise ValueError(f"{name} must be an integer >= 0.")
    if raw < 0:
        raise ValueError(f"{name} must be >= 0.")
    return int(raw)


@dataclass(frozen=True)
class GestureBinding:
    gesture: str
    enabled: bool
    hand_mode: str
    label_tr: str
    description_tr: str
    action: str
    cooldown_ms: int = 0
    requires_hold_ms: int = 0

    def to_dict(self) -> dict[str, Any]:
        return {
            "gesture": self.gesture,
            "enabled": self.enabled,
            "handMode": self.hand_mode,
            "labelTr": self.label_tr,
            "descriptionTr": self.description_tr,
            "action": self.action,
            "cooldownMs": self.cooldown_ms,
            "requiresHoldMs": self.requires_hold_ms,
        }

    @classmethod
    def from_dict(cls, raw: dict[str, Any]) -> GestureBinding:
        if not isinstance(raw, dict):
            raise ValueError("Gesture binding must be a JSON object.")
        gesture = str(raw.get("gesture", "none"))
        if gesture not in GESTURE_KINDS:
            raise ValueError(f"Unsupported gesture kind: {gesture}")
        hand_mode = str(raw.get("handMode", "both"))
        if hand_mode not in HAND_SCOPES:
            raise ValueError(f"Unsupported binding handMode: {hand_mode}")
        cooldown_ms = int(_non_negative_float(raw.get("cooldownMs", 0), "cooldownMs"))
        requires_hold_ms = int(
            _non_negative_float(raw.get("requiresHoldMs", 0), "requiresHoldMs")
        )
        return cls(
            gesture=gesture,
            enabled=bool(raw.get("enabled", True)),
            hand_mode=hand_mode,
            label_tr=str(raw.get("labelTr", gesture)),
            description_tr=str(raw.get("descriptionTr", "")),
            action=str(raw.get("action", "")),
            cooldown_ms=cooldown_ms,
            requires_hold_ms=requires_hold_ms,
        )


DEFAULT_LUNAX_GESTURE_BINDINGS: tuple[GestureBinding, ...] = (
    GestureBinding(
        gesture="point",
        enabled=True,
        hand_mode="both",
        label_tr="İşaret İmleci",
        description_tr="İşaret parmağıyla ekranda akıcı ve titreşimsiz imleç kontrolü sağlar.",
        action="cursor.move",
        cooldown_ms=0,
        requires_hold_ms=0,
    ),
    GestureBinding(
        gesture="pinch_click",
        enabled=True,
        hand_mode="both",
        label_tr="Çimdik Sol Tık",
        description_tr="Başparmak ve işaret parmağını birleştirerek imleç sabitlenmişken hatasız sol tık yapar.",
        action="mouse.left_click",
        cooldown_ms=140,
        requires_hold_ms=0,
    ),
    GestureBinding(
        gesture="pinch_drag",
        enabled=True,
        hand_mode="both",
        label_tr="Çimdik Sürükle",
        description_tr="Çimdik hareketini basılı tutarak öğeleri, sekmeleri veya metin seçimini sürükler.",
        action="mouse.left_drag",
        cooldown_ms=0,
        requires_hold_ms=260,
    ),
    GestureBinding(
        gesture="right_click",
        enabled=True,
        hand_mode="both",
        label_tr="Sağ Tık",
        description_tr="Tek elde başparmak+orta parmak çimdiği, çift elde yardımcı el V işaretiyle bağlam menüsünü açar.",
        action="mouse.right_click",
        cooldown_ms=320,
        requires_hold_ms=0,
    ),
    GestureBinding(
        gesture="double_click",
        enabled=True,
        hand_mode="two_hand",
        label_tr="Çift Tık",
        description_tr="Çift el modunda yardımcı el yumruğu ile hızlı çift tık tetikler.",
        action="mouse.double_click",
        cooldown_ms=380,
        requires_hold_ms=0,
    ),
    GestureBinding(
        gesture="clutch_pause",
        enabled=True,
        hand_mode="both",
        label_tr="Debriyaj Duraklatma",
        description_tr="Baskın elde kısa yumruk tutuşuyla imleci kilitler; elinizi yorulmadan yeniden konumlandırmanızı sağlar.",
        action="cursor.clutch_toggle",
        cooldown_ms=350,
        requires_hold_ms=240,
    ),
    GestureBinding(
        gesture="scroll",
        enabled=True,
        hand_mode="both",
        label_tr="İki Parmak Kaydırma",
        description_tr="İşaret ve orta parmağı yukarı kaldırıp dikey hareketle sayfa kaydırır.",
        action="mouse.scroll",
        cooldown_ms=60,
        requires_hold_ms=0,
    ),
    GestureBinding(
        gesture="swipe_left",
        enabled=True,
        hand_mode="both",
        label_tr="Sola Savurma",
        description_tr="İki parmakla hızlı sola savurarak önceki sekmeye veya görünüme geçer.",
        action="nav.previous_tab",
        cooldown_ms=550,
        requires_hold_ms=0,
    ),
    GestureBinding(
        gesture="swipe_right",
        enabled=True,
        hand_mode="both",
        label_tr="Sağa Savurma",
        description_tr="İki parmakla hızlı sağa savurarak sonraki sekmeye veya görünüme geçer.",
        action="nav.next_tab",
        cooldown_ms=550,
        requires_hold_ms=0,
    ),
    GestureBinding(
        gesture="window_grab",
        enabled=True,
        hand_mode="both",
        label_tr="Pencere Yakala",
        description_tr="Örümcek ağı pozuyla imleç altındaki pencereyi tutup serbestçe taşır.",
        action="window.grab",
        cooldown_ms=120,
        requires_hold_ms=0,
    ),
    GestureBinding(
        gesture="window_fling",
        enabled=True,
        hand_mode="both",
        label_tr="Pencereyi Monitöre Savur",
        description_tr="Pencereyi yakaladıktan sonra hızlı yatay ivmeyle yan monitöre gönderir.",
        action="window.fling_monitor",
        cooldown_ms=650,
        requires_hold_ms=0,
    ),
    GestureBinding(
        gesture="radial_menu",
        enabled=True,
        hand_mode="two_hand",
        label_tr="Radyal Komut Menüsü",
        description_tr="Çift elde yardımcı el açık avuç tutulduğunda hızlı radyal menüyü açar.",
        action="ui.radial_menu",
        cooldown_ms=600,
        requires_hold_ms=360,
    ),
    GestureBinding(
        gesture="open_palm_wake",
        enabled=True,
        hand_mode="both",
        label_tr="Açık Avuç Uyandır",
        description_tr="Baskın el açık avuç tutulduğunda Lunax komut dinleme modunu uyandırır.",
        action="lunax.wake",
        cooldown_ms=900,
        requires_hold_ms=450,
    ),
    GestureBinding(
        gesture="estop",
        enabled=True,
        hand_mode="both",
        label_tr="Acil Durdurma (E-Stop)",
        description_tr="İki el açık avuç veya başparmak aşağı tutuşuyla tüm aktif girişleri anında durdurur.",
        action="vision.estop",
        cooldown_ms=800,
        requires_hold_ms=260,
    ),
)


@dataclass
class VisionConfig:
    enabled: bool = False
    hand_mode: str = "two_hand"
    dominant_hand: str = "right"
    camera_index: int = 0
    target_fps: int = 60
    mirror_x: bool = True
    min_detection_confidence: float = 0.72
    min_tracking_confidence: float = 0.65
    sensitivity: float = 1.35
    deadzone: float = 0.004
    one_euro_min_cutoff: float = 1.2
    one_euro_beta: float = 0.25
    one_euro_d_cutoff: float = 1.0
    pinch_enter_threshold: float = 0.30
    pinch_exit_threshold: float = 0.48
    pinch_drag_hold_ms: int = 260
    clutch_dwell_ms: int = 240
    scroll_cooldown_ms: int = 60
    scroll_sensitivity: float = 18.0
    swipe_velocity_threshold: float = 1.4
    swipe_cooldown_ms: int = 550
    window_fling_velocity_threshold: float = 1.8
    face_guard_enabled: bool = True
    game_guard_enabled: bool = True
    auto_game_guard: bool = True
    game_guard_override: bool = False
    game_guard_denylist: list[str] = field(default_factory=list)
    os_control_enabled: bool = False
    bindings: list[GestureBinding] = field(
        default_factory=lambda: list(DEFAULT_LUNAX_GESTURE_BINDINGS)
    )

    def to_dict(self) -> dict[str, Any]:
        return {
            "enabled": self.enabled,
            "handMode": self.hand_mode,
            "dominantHand": self.dominant_hand,
            "cameraIndex": self.camera_index,
            "targetFps": self.target_fps,
            "mirrorX": self.mirror_x,
            "minDetectionConfidence": self.min_detection_confidence,
            "minTrackingConfidence": self.min_tracking_confidence,
            "sensitivity": self.sensitivity,
            "deadzone": self.deadzone,
            "oneEuroMinCutoff": self.one_euro_min_cutoff,
            "oneEuroBeta": self.one_euro_beta,
            "oneEuroDCutoff": self.one_euro_d_cutoff,
            "pinchEnterThreshold": self.pinch_enter_threshold,
            "pinchExitThreshold": self.pinch_exit_threshold,
            "pinchDragHoldMs": self.pinch_drag_hold_ms,
            "clutchDwellMs": self.clutch_dwell_ms,
            "scrollCooldownMs": self.scroll_cooldown_ms,
            "scrollSensitivity": self.scroll_sensitivity,
            "swipeVelocityThreshold": self.swipe_velocity_threshold,
            "swipeCooldownMs": self.swipe_cooldown_ms,
            "windowFlingVelocityThreshold": self.window_fling_velocity_threshold,
            "faceGuardEnabled": self.face_guard_enabled,
            "gameGuardEnabled": self.game_guard_enabled,
            "autoGameGuard": self.auto_game_guard,
            "gameGuardOverride": self.game_guard_override,
            "gameGuardDenylist": list(self.game_guard_denylist),
            "osControlEnabled": self.os_control_enabled,
            "bindings": [binding.to_dict() for binding in self.bindings],
        }

    @classmethod
    def from_dict(cls, raw: dict[str, Any], base: VisionConfig | None = None) -> VisionConfig:
        cfg = VisionConfig(**base.__dict__) if base is not None else cls()
        if base is not None:
            cfg.game_guard_denylist = list(base.game_guard_denylist)
            cfg.bindings = list(base.bindings)

        if "enabled" in raw:
            cfg.enabled = bool(raw["enabled"])
        if "handMode" in raw:
            hm = str(raw["handMode"])
            if hm not in HAND_MODES:
                raise ValueError(f"Unsupported handMode: {hm}")
            cfg.hand_mode = hm
        if "dominantHand" in raw:
            dh = str(raw["dominantHand"])
            if dh not in HANDEDNESS_VALUES:
                raise ValueError(f"Unsupported dominantHand: {dh}")
            cfg.dominant_hand = dh
        if "cameraIndex" in raw:
            cfg.camera_index = _non_negative_int(raw["cameraIndex"], "cameraIndex")
        if "targetFps" in raw:
            target_fps = _positive_float(raw["targetFps"], "targetFps")
            if target_fps > 240.0:
                raise ValueError("targetFps must be <= 240.")
            cfg.target_fps = max(1, int(round(target_fps)))
        if "mirrorX" in raw:
            cfg.mirror_x = bool(raw["mirrorX"])
        if "minDetectionConfidence" in raw:
            cfg.min_detection_confidence = _unit_float(
                raw["minDetectionConfidence"], "minDetectionConfidence"
            )
        if "minTrackingConfidence" in raw:
            cfg.min_tracking_confidence = _unit_float(
                raw["minTrackingConfidence"], "minTrackingConfidence"
            )
        if "sensitivity" in raw:
            cfg.sensitivity = _positive_float(raw["sensitivity"], "sensitivity")
        if "deadzone" in raw:
            cfg.deadzone = _non_negative_float(raw["deadzone"], "deadzone")
        if "oneEuroMinCutoff" in raw:
            cfg.one_euro_min_cutoff = _positive_float(raw["oneEuroMinCutoff"], "oneEuroMinCutoff")
        if "oneEuroBeta" in raw:
            cfg.one_euro_beta = _non_negative_float(raw["oneEuroBeta"], "oneEuroBeta")
        if "oneEuroDCutoff" in raw:
            cfg.one_euro_d_cutoff = _positive_float(raw["oneEuroDCutoff"], "oneEuroDCutoff")
        if "pinchEnterThreshold" in raw:
            cfg.pinch_enter_threshold = _positive_float(
                raw["pinchEnterThreshold"], "pinchEnterThreshold"
            )
        if "pinchExitThreshold" in raw:
            cfg.pinch_exit_threshold = _positive_float(
                raw["pinchExitThreshold"], "pinchExitThreshold"
            )
        if cfg.pinch_exit_threshold <= cfg.pinch_enter_threshold:
            cfg.pinch_exit_threshold = cfg.pinch_enter_threshold + 0.08
        if "pinchDragHoldMs" in raw:
            cfg.pinch_drag_hold_ms = int(
                _non_negative_float(raw["pinchDragHoldMs"], "pinchDragHoldMs")
            )
        if "clutchDwellMs" in raw:
            cfg.clutch_dwell_ms = int(_non_negative_float(raw["clutchDwellMs"], "clutchDwellMs"))
        if "scrollCooldownMs" in raw:
            cfg.scroll_cooldown_ms = int(
                _non_negative_float(raw["scrollCooldownMs"], "scrollCooldownMs")
            )
        if "scrollSensitivity" in raw:
            cfg.scroll_sensitivity = _positive_float(raw["scrollSensitivity"], "scrollSensitivity")
        if "swipeVelocityThreshold" in raw:
            cfg.swipe_velocity_threshold = _positive_float(
                raw["swipeVelocityThreshold"], "swipeVelocityThreshold"
            )
        if "swipeCooldownMs" in raw:
            cfg.swipe_cooldown_ms = int(
                _non_negative_float(raw["swipeCooldownMs"], "swipeCooldownMs")
            )
        if "windowFlingVelocityThreshold" in raw:
            cfg.window_fling_velocity_threshold = _positive_float(
                raw["windowFlingVelocityThreshold"], "windowFlingVelocityThreshold"
            )
        if "faceGuardEnabled" in raw:
            cfg.face_guard_enabled = bool(raw["faceGuardEnabled"])
        if "gameGuardEnabled" in raw:
            cfg.game_guard_enabled = bool(raw["gameGuardEnabled"])
        if "autoGameGuard" in raw:
            cfg.auto_game_guard = bool(raw["autoGameGuard"])
        if "gameGuardOverride" in raw:
            cfg.game_guard_override = bool(raw["gameGuardOverride"])
        if "gameGuardDenylist" in raw:
            if not isinstance(raw["gameGuardDenylist"], list):
                raise ValueError("gameGuardDenylist must be a list of strings.")
            cfg.game_guard_denylist = [str(item) for item in raw["gameGuardDenylist"]]
        if "osControlEnabled" in raw:
            cfg.os_control_enabled = bool(raw["osControlEnabled"])
        if "bindings" in raw:
            if not isinstance(raw["bindings"], list):
                raise ValueError("bindings must be a list of gesture bindings.")
            cfg.bindings = [GestureBinding.from_dict(item) for item in raw["bindings"]]
        return cfg


@dataclass(frozen=True)
class PointerCoordinate:
    x: float
    y: float
    frozen: bool = False

    def to_dict(self) -> dict[str, Any]:
        return {"x": self.x, "y": self.y, "frozen": self.frozen}


@dataclass(frozen=True)
class FaceGuardRegion:
    x1: float
    y1: float
    x2: float
    y2: float
    chin_y: float | None = None

    @classmethod
    def from_dict(cls, raw: dict[str, Any]) -> FaceGuardRegion:
        chin = raw.get("chinY")
        return cls(
            x1=float(raw["x1"]),
            y1=float(raw["y1"]),
            x2=float(raw["x2"]),
            y2=float(raw["y2"]),
            chin_y=float(chin) if chin is not None else None,
        )


@dataclass(frozen=True)
class HandLandmarkPoint:
    x: float
    y: float
    z: float = 0.0

    @classmethod
    def from_dict(cls, raw: dict[str, Any]) -> HandLandmarkPoint:
        return cls(
            x=float(raw.get("x", 0.0)),
            y=float(raw.get("y", 0.0)),
            z=float(raw.get("z", 0.0)),
        )


@dataclass(frozen=True)
class TrackedHandInput:
    handedness: str
    landmarks: tuple[HandLandmarkPoint, ...]
    confidence: float = 1.0

    @classmethod
    def from_dict(cls, raw: dict[str, Any]) -> TrackedHandInput:
        handedness = str(raw.get("handedness", "right"))
        if handedness not in HANDEDNESS_VALUES:
            handedness = "right"
        raw_lms = raw.get("landmarks") or []
        landmarks = tuple(HandLandmarkPoint.from_dict(pt) for pt in raw_lms)
        return cls(
            handedness=handedness,
            landmarks=landmarks,
            confidence=float(raw.get("confidence", 1.0)),
        )


@dataclass(frozen=True)
class HandFrameInput:
    timestamp_ms: int
    hands: tuple[TrackedHandInput, ...] = ()
    face_box: FaceGuardRegion | None = None
    game_guard_active: bool = False
    game_guard_reason: str | None = None
    muted: bool = False
    active_monitor_index: int | None = None

    @classmethod
    def from_dict(cls, raw: dict[str, Any]) -> HandFrameInput:
        raw_face = raw.get("faceBox")
        face_box = FaceGuardRegion.from_dict(raw_face) if isinstance(raw_face, dict) else None
        raw_hands = raw.get("hands") or []
        hands = tuple(TrackedHandInput.from_dict(h) for h in raw_hands)
        monitor = raw.get("activeMonitorIndex")
        return cls(
            timestamp_ms=int(raw.get("timestampMs", now_ms())),
            hands=hands,
            face_box=face_box,
            game_guard_active=bool(raw.get("gameGuardActive", False)),
            game_guard_reason=(
                str(raw["gameGuardReason"]) if raw.get("gameGuardReason") is not None else None
            ),
            muted=bool(raw.get("muted", False)),
            active_monitor_index=int(monitor) if monitor is not None else None,
        )


@dataclass(frozen=True)
class GestureDispatchEvent:
    id: str
    timestamp_ms: int
    gesture: str
    phase: str
    hand: str | None
    confidence: float
    pointer: PointerCoordinate | None
    delta_x: float | None = None
    delta_y: float | None = None
    velocity_x: float | None = None
    velocity_y: float | None = None
    target_direction: str | None = None
    suppressed_by: str | None = None
    action: str | None = None

    def to_dict(self) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "id": self.id,
            "timestampMs": self.timestamp_ms,
            "gesture": self.gesture,
            "phase": self.phase,
            "hand": self.hand,
            "confidence": self.confidence,
            "pointer": self.pointer.to_dict() if self.pointer is not None else None,
        }
        if self.delta_x is not None:
            payload["deltaX"] = self.delta_x
        if self.delta_y is not None:
            payload["deltaY"] = self.delta_y
        if self.velocity_x is not None:
            payload["velocityX"] = self.velocity_x
        if self.velocity_y is not None:
            payload["velocityY"] = self.velocity_y
        if self.target_direction is not None:
            payload["targetDirection"] = self.target_direction
        if self.suppressed_by is not None:
            payload["suppressedBy"] = self.suppressed_by
        if self.action is not None:
            payload["action"] = self.action
        return payload


@dataclass
class VisionStatusSnapshot:
    state: str = "stopped"
    hand_mode: str = "two_hand"
    muted: bool = False
    game_guard_paused: bool = False
    game_guard_reason: str | None = None
    clutch_active: bool = False
    face_guard_suppressed: bool = False
    pinch_frozen: bool = False
    active_gesture: str = "none"
    hand_count: int = 0
    fps: float = 0.0
    camera_available: bool = False
    mediapipe_available: bool = False
    sidecar_connected: bool = True
    os_control_enabled: bool = False
    auto_game_guard: bool = True
    venv_path: str | None = None
    pointer: PointerCoordinate | None = None
    last_error: str | None = None
    last_event_at_ms: int | None = None
    updated_at_ms: int = field(default_factory=now_ms)

    def to_dict(self) -> dict[str, Any]:
        return {
            "state": self.state,
            "handMode": self.hand_mode,
            "muted": self.muted,
            "gameGuardPaused": self.game_guard_paused,
            "gameGuardReason": self.game_guard_reason,
            "clutchActive": self.clutch_active,
            "faceGuardSuppressed": self.face_guard_suppressed,
            "pinchFrozen": self.pinch_frozen,
            "activeGesture": self.active_gesture,
            "handCount": self.hand_count,
            "fps": self.fps,
            "cameraAvailable": self.camera_available,
            "mediapipeAvailable": self.mediapipe_available,
            "sidecarConnected": self.sidecar_connected,
            "osControlEnabled": self.os_control_enabled,
            "autoGameGuard": self.auto_game_guard,
            "venvPath": self.venv_path,
            "pointer": self.pointer.to_dict() if self.pointer is not None else None,
            "lastError": self.last_error,
            "lastEventAtMs": self.last_event_at_ms,
            "updatedAtMs": self.updated_at_ms,
        }


VALID_COMMANDS = frozenset({"start", "stop", "mute", "config", "game_guard", "ping", "frame"})


def parse_command_line(line: str) -> dict[str, Any]:
    """Parses one NDJSON stdin command line and validates its `type` discriminator."""
    raw = json.loads(line)
    if not isinstance(raw, dict):
        raise ValueError("Command payload must be a JSON object.")
    cmd_type = raw.get("type")
    if not isinstance(cmd_type, str) or cmd_type not in VALID_COMMANDS:
        raise ValueError(f"Unsupported command type: {cmd_type!r}")
    return raw


def dumps_ndjson(payload: dict[str, Any]) -> str:
    return json.dumps(payload, ensure_ascii=False, separators=(",", ":"))


def format_status_event(snapshot: VisionStatusSnapshot) -> str:
    return dumps_ndjson({"type": "status", "snapshot": snapshot.to_dict()})


def format_gesture_event(event: GestureDispatchEvent) -> str:
    return dumps_ndjson({"type": "gesture", "event": event.to_dict()})


def format_error_event(
    code: str,
    message: str,
    *,
    recoverable: bool = False,
    timestamp_ms: int | None = None,
) -> str:
    return dumps_ndjson(
        {
            "type": "error",
            "code": code,
            "message": message,
            "recoverable": recoverable,
            "timestampMs": timestamp_ms if timestamp_ms is not None else now_ms(),
        }
    )


def format_frame_event(
    jpeg_base64: str,
    width: int,
    height: int,
    *,
    timestamp_ms: int | None = None,
) -> str:
    return dumps_ndjson(
        {
            "type": "frame",
            "jpegBase64": jpeg_base64,
            "width": int(width),
            "height": int(height),
            "timestampMs": timestamp_ms if timestamp_ms is not None else now_ms(),
        }
    )


def format_pong_event(
    *,
    req_id: str | None = None,
    timestamp_ms: int | None = None,
    camera_available: bool | None = None,
    mediapipe_available: bool | None = None,
    venv_path: str | None = None,
) -> str:
    payload: dict[str, Any] = {
        "type": "pong",
        "timestampMs": timestamp_ms if timestamp_ms is not None else now_ms(),
    }
    if req_id is not None:
        payload["id"] = req_id
    if camera_available is not None:
        payload["cameraAvailable"] = camera_available
    if mediapipe_available is not None:
        payload["mediapipeAvailable"] = mediapipe_available
    if venv_path is not None:
        payload["venvPath"] = venv_path
    return dumps_ndjson(payload)
