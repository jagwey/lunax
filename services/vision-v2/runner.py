"""Stdio NDJSON runner for the Lunax Vision v2 sidecar.

Design guarantees:
- Communicates exclusively via newline-delimited JSON on stdin/stdout.
- Probes optional OpenCV / MediaPipe / camera hardware honestly on demand.
- Runs a background daemon OpenCV + MediaPipe capture thread in live mode that
  steps `LunaxGestureFsm` on real camera frames and computes real measured FPS.
- NEVER invents fake FPS or synthetic hand frames when camera/MediaPipe deps or
  models are unavailable; reports explicit error status with fps=0.0 instead.
- Provides `--probe` and `--simulate-stdin` hooks for deterministic testing.
"""
from __future__ import annotations

import argparse
import base64
from collections import deque
import json
import os
import sys
import threading
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable, Protocol, TextIO

_THIS_DIR = Path(__file__).resolve().parent
if str(_THIS_DIR) not in sys.path:
    sys.path.insert(0, str(_THIS_DIR))

from game_guard import GameGuardDetector
from gesture_fsm import LunaxGestureFsm
from protocol import (
    FaceGuardRegion,
    HandFrameInput,
    HandLandmarkPoint,
    TrackedHandInput,
    VisionConfig,
    VisionStatusSnapshot,
    format_error_event,
    format_frame_event,
    format_gesture_event,
    format_pong_event,
    format_status_event,
    now_ms,
    parse_command_line,
)
from win32_control import Win32SpatialController

_MAX_CONSECUTIVE_READ_FAILURES = 15
_STATUS_EMIT_INTERVAL_SEC = 0.1
_PREVIEW_EMIT_INTERVAL_SEC = 0.12
_FACE_DETECT_STRIDE = 3
_AUTO_GAME_GUARD_POLL_INTERVAL_SEC = 1.0
_HAND_SKELETON_CONNECTIONS: tuple[tuple[int, int], ...] = (
    (0, 1),
    (1, 2),
    (2, 3),
    (3, 4),
    (0, 5),
    (5, 6),
    (6, 7),
    (7, 8),
    (5, 9),
    (9, 10),
    (10, 11),
    (11, 12),
    (9, 13),
    (13, 14),
    (14, 15),
    (15, 16),
    (13, 17),
    (0, 17),
    (17, 18),
    (18, 19),
    (19, 20),
)


def detect_runtime_venv_path() -> str | None:
    """Returns the active Python virtual environment root if running inside one."""
    env_venv = os.environ.get("VIRTUAL_ENV", "").strip()
    if env_venv:
        return env_venv
    base_prefix = getattr(sys, "base_prefix", sys.prefix)
    if sys.prefix != base_prefix:
        return str(Path(sys.prefix))
    return None


def _find_mediapipe_model(filename: str, env_var: str) -> Path | None:
    """Locates a MediaPipe `.task` model file across local and user Lunax paths."""
    raw_candidates: list[Path] = []
    env_path = os.environ.get(env_var, "").strip()
    if env_path:
        raw_candidates.append(Path(env_path))

    home = Path.home()
    raw_candidates.extend(
        [
            _THIS_DIR / "models" / filename,
            _THIS_DIR / filename,
            home / ".lunax" / "models" / filename,
            home / ".lunax" / "vision-v2" / filename,
            home / "Lunax" / "dashboard" / "vendor" / "mediapipe" / filename,
            home / "Lunax" / "_internal" / "dashboard" / "vendor" / "mediapipe" / filename,
        ]
    )

    seen: set[Path] = set()
    for candidate in raw_candidates:
        resolved = candidate.expanduser()
        if resolved in seen:
            continue
        seen.add(resolved)
        try:
            if resolved.is_file():
                return resolved
        except OSError:
            continue
    return None


def find_hand_landmarker_model() -> Path | None:
    return _find_mediapipe_model("hand_landmarker.task", "LUNAX_VISION_HAND_MODEL")


def find_face_landmarker_model() -> Path | None:
    return _find_mediapipe_model("face_landmarker.task", "LUNAX_VISION_FACE_MODEL")


def _has_mp_solutions_hands(mp_module: Any) -> bool:
    solutions = getattr(mp_module, "solutions", None)
    return solutions is not None and hasattr(solutions, "hands")


def _has_mp_tasks_hands(mp_module: Any) -> bool:
    tasks = getattr(mp_module, "tasks", None)
    vision = getattr(tasks, "vision", None) if tasks is not None else None
    return (
        tasks is not None
        and hasattr(tasks, "BaseOptions")
        and vision is not None
        and hasattr(vision, "HandLandmarker")
        and hasattr(vision, "RunningMode")
        and hasattr(mp_module, "Image")
        and hasattr(mp_module, "ImageFormat")
    )


@dataclass(frozen=True)
class ProbeResult:
    cv2_available: bool
    mediapipe_available: bool
    camera_available: bool
    camera_index: int
    error: str | None
    venv_path: str | None = None

    def to_dict(self) -> dict[str, object]:
        return {
            "cv2Available": self.cv2_available,
            "mediapipeAvailable": self.mediapipe_available,
            "cameraAvailable": self.camera_available,
            "cameraIndex": self.camera_index,
            "venvPath": self.venv_path,
            "ready": self.cv2_available and self.mediapipe_available and self.camera_available,
            "error": self.error,
        }


def probe_environment(
    camera_index: int = 0,
    *,
    check_camera: bool = True,
) -> ProbeResult:
    """Honest dependency + model + camera probe; never crashes if optional packages are absent."""
    venv_path = detect_runtime_venv_path()
    if os.environ.get("LUNAX_VISION_DISABLE_CAMERA") == "1":
        return ProbeResult(
            cv2_available=False,
            mediapipe_available=False,
            camera_available=False,
            camera_index=camera_index,
            error="Kamera LUNAX_VISION_DISABLE_CAMERA=1 ile devre dışı bırakıldı.",
            venv_path=venv_path,
        )

    cv2_module: Any = None
    mp_module: Any = None
    cv2_ok = False
    mp_ok = False
    mp_error: str | None = None

    try:
        import cv2  # type: ignore[import-not-found]

        cv2_module = cv2
        cv2_ok = True
    except Exception:
        cv2_ok = False

    try:
        import mediapipe  # type: ignore[import-not-found]

        mp_module = mediapipe
        mp_ok = True
    except Exception:
        mp_ok = False

    if mp_ok and mp_module is not None:
        has_solutions = _has_mp_solutions_hands(mp_module)
        has_tasks = _has_mp_tasks_hands(mp_module)
        if not has_solutions:
            if not has_tasks:
                mp_ok = False
                mp_error = "MediaPipe el takip API'si bu kurulumda kullanılamıyor."
            elif find_hand_landmarker_model() is None:
                mp_ok = False
                mp_error = "MediaPipe HandLandmarker model dosyası (hand_landmarker.task) bulunamadı."

    if not cv2_ok or not mp_ok:
        missing: list[str] = []
        if not cv2_ok:
            missing.append("opencv-python")
        if not mp_ok and mp_error is None:
            missing.append("mediapipe")
        error_msg = (
            mp_error
            if (mp_error is not None and not missing)
            else f"Gerekli Python paketleri eksik: {', '.join(missing)}."
            + (f" ({mp_error})" if mp_error is not None else "")
        )
        return ProbeResult(
            cv2_available=cv2_ok,
            mediapipe_available=mp_ok,
            camera_available=False,
            camera_index=camera_index,
            error=error_msg,
            venv_path=venv_path,
        )

    if not check_camera:
        return ProbeResult(
            cv2_available=True,
            mediapipe_available=True,
            camera_available=False,
            camera_index=camera_index,
            error=None,
            venv_path=venv_path,
        )

    cap = None
    try:
        api = cv2_module.CAP_DSHOW if os.name == "nt" else cv2_module.CAP_ANY
        cap = cv2_module.VideoCapture(camera_index, api)
        if not cap or not cap.isOpened():
            return ProbeResult(
                cv2_available=True,
                mediapipe_available=True,
                camera_available=False,
                camera_index=camera_index,
                error=f"Kamera cihazı açılamadı (cameraIndex={camera_index}).",
                venv_path=venv_path,
            )
        ok, _ = cap.read()
        if not ok:
            return ProbeResult(
                cv2_available=True,
                mediapipe_available=True,
                camera_available=False,
                camera_index=camera_index,
                error=f"Kamera görüntüsü okunamadı (cameraIndex={camera_index}).",
                venv_path=venv_path,
            )
        return ProbeResult(
            cv2_available=True,
            mediapipe_available=True,
            camera_available=True,
            camera_index=camera_index,
            error=None,
            venv_path=venv_path,
        )
    except Exception as exc:
        return ProbeResult(
            cv2_available=True,
            mediapipe_available=True,
            camera_available=False,
            camera_index=camera_index,
            error=f"Kamera yoklaması başarısız oldu: {exc}",
            venv_path=venv_path,
        )
    finally:
        if cap is not None:
            try:
                cap.release()
            except Exception:
                pass


class FrameSource(Protocol):
    """Abstract real-time frame source producing `HandFrameInput` snapshots."""

    def read_frame(self) -> HandFrameInput | None: ...

    def close(self) -> None: ...


class OpenCVMediaPipeFrameSource:
    """Real-time OpenCV + MediaPipe hand (and optional face-guard) frame source."""

    def __init__(self, config: VisionConfig) -> None:
        if os.environ.get("LUNAX_VISION_DISABLE_CAMERA") == "1":
            raise RuntimeError("Kamera LUNAX_VISION_DISABLE_CAMERA=1 ile devre dışı bırakıldı.")

        import cv2  # type: ignore[import-not-found]
        import mediapipe as mp  # type: ignore[import-not-found]

        self._cv2 = cv2
        self._mp = mp
        self._config = config
        self._closed = False
        self._consecutive_failures = 0
        self._last_ts_ms = 0
        self._frame_counter = 0
        self._cached_face_box: FaceGuardRegion | None = None
        self._hand_landmarker: Any = None
        self._hands_solution: Any = None
        self._face_landmarker: Any = None
        self._haar_face_cascade: Any = None
        self._cap: Any = None
        self._latest_bgr: Any = None

        try:
            api = cv2.CAP_DSHOW if os.name == "nt" else cv2.CAP_ANY
            cap = cv2.VideoCapture(config.camera_index, api)
            if not cap or not cap.isOpened():
                raise RuntimeError(f"Kamera cihazı açılamadı (cameraIndex={config.camera_index}).")
            self._cap = cap
            try:
                cap.set(cv2.CAP_PROP_FRAME_WIDTH, 640)
                cap.set(cv2.CAP_PROP_FRAME_HEIGHT, 480)
                cap.set(cv2.CAP_PROP_FPS, float(config.target_fps))
            except Exception:
                pass

            ok, first_frame = cap.read()
            if not ok or first_frame is None:
                raise RuntimeError(
                    f"Kamera görüntüsü okunamadı (cameraIndex={config.camera_index})."
                )

            hand_model = find_hand_landmarker_model()
            if hand_model is not None and _has_mp_tasks_hands(mp):
                vision = mp.tasks.vision
                options = vision.HandLandmarkerOptions(
                    base_options=mp.tasks.BaseOptions(model_asset_path=str(hand_model)),
                    running_mode=vision.RunningMode.VIDEO,
                    num_hands=2,
                    min_hand_detection_confidence=float(config.min_detection_confidence),
                    min_hand_presence_confidence=float(config.min_detection_confidence),
                    min_tracking_confidence=float(config.min_tracking_confidence),
                )
                self._hand_landmarker = vision.HandLandmarker.create_from_options(options)
            elif _has_mp_solutions_hands(mp):
                self._hands_solution = mp.solutions.hands.Hands(
                    static_image_mode=False,
                    max_num_hands=2,
                    min_detection_confidence=float(config.min_detection_confidence),
                    min_tracking_confidence=float(config.min_tracking_confidence),
                )
            else:
                raise RuntimeError(
                    "MediaPipe HandLandmarker model dosyası (hand_landmarker.task) bulunamadı."
                )

            # Best-effort optional face-guard detector; absence never blocks hand tracking.
            face_model = find_face_landmarker_model()
            if (
                face_model is not None
                and _has_mp_tasks_hands(mp)
                and hasattr(mp.tasks.vision, "FaceLandmarker")
            ):
                try:
                    vision = mp.tasks.vision
                    face_opts = vision.FaceLandmarkerOptions(
                        base_options=mp.tasks.BaseOptions(model_asset_path=str(face_model)),
                        running_mode=vision.RunningMode.VIDEO,
                        num_faces=1,
                        min_face_detection_confidence=0.5,
                        min_face_presence_confidence=0.5,
                        min_tracking_confidence=0.5,
                    )
                    self._face_landmarker = vision.FaceLandmarker.create_from_options(face_opts)
                except Exception:
                    self._face_landmarker = None

            if self._face_landmarker is None:
                try:
                    cascade_root = getattr(getattr(cv2, "data", None), "haarcascades", "")
                    cascade_path = os.path.join(
                        cascade_root, "haarcascade_frontalface_default.xml"
                    )
                    if cascade_root and os.path.isfile(cascade_path):
                        cascade = cv2.CascadeClassifier(cascade_path)
                        if not cascade.empty():
                            self._haar_face_cascade = cascade
                except Exception:
                    self._haar_face_cascade = None
        except Exception:
            self.close()
            raise

    def update_config(self, config: VisionConfig) -> None:
        self._config = config

    def _map_handedness(self, raw_label: str) -> str:
        normalized = raw_label.strip().lower()
        if normalized not in ("left", "right"):
            return "right"
        # MediaPipe assumes a mirrored selfie image; on unflipped camera frames,
        # invert the label when mirrorX is active so right hand maps to "right".
        if self._config.mirror_x:
            return "right" if normalized == "left" else "left"
        return normalized

    def _detect_face_box(self, rgb: Any, mp_image: Any, ts_ms: int) -> FaceGuardRegion | None:
        if not self._config.face_guard_enabled:
            self._cached_face_box = None
            return None

        self._frame_counter += 1
        if (self._frame_counter - 1) % _FACE_DETECT_STRIDE != 0:
            return self._cached_face_box

        face_box: FaceGuardRegion | None = None
        if self._face_landmarker is not None and mp_image is not None:
            try:
                face_res = self._face_landmarker.detect_for_video(mp_image, ts_ms)
                if face_res.face_landmarks:
                    lms = face_res.face_landmarks[0]
                    xs = [float(p.x) for p in lms]
                    ys = [float(p.y) for p in lms]
                    chin_y = float(lms[152].y) if len(lms) > 152 else None
                    face_box = FaceGuardRegion(
                        x1=min(xs),
                        y1=min(ys),
                        x2=max(xs),
                        y2=max(ys),
                        chin_y=chin_y,
                    )
            except Exception:
                face_box = None
        elif self._haar_face_cascade is not None:
            try:
                h, w = rgb.shape[:2]
                if h > 0 and w > 0:
                    gray = self._cv2.cvtColor(rgb, self._cv2.COLOR_RGB2GRAY)
                    faces = self._haar_face_cascade.detectMultiScale(
                        gray, scaleFactor=1.2, minNeighbors=4, minSize=(48, 48)
                    )
                    if len(faces) > 0:
                        fx, fy, fw, fh = max(faces, key=lambda rect: int(rect[2]) * int(rect[3]))
                        face_box = FaceGuardRegion(
                            x1=float(fx) / float(w),
                            y1=float(fy) / float(h),
                            x2=float(fx + fw) / float(w),
                            y2=float(fy + fh) / float(h),
                        )
            except Exception:
                face_box = None

        self._cached_face_box = face_box
        return face_box

    def read_frame(self) -> HandFrameInput | None:
        if self._closed or self._cap is None:
            return None

        ok, bgr = self._cap.read()
        if not ok or bgr is None:
            self._consecutive_failures += 1
            if self._consecutive_failures >= _MAX_CONSECUTIVE_READ_FAILURES:
                raise RuntimeError(
                    f"Kamera görüntüsü kesildi (cameraIndex={self._config.camera_index})."
                )
            return None

        self._consecutive_failures = 0
        self._latest_bgr = bgr
        rgb = self._cv2.cvtColor(bgr, self._cv2.COLOR_BGR2RGB)
        ts_ms = max(now_ms(), self._last_ts_ms + 1)
        self._last_ts_ms = ts_ms

        hands: list[TrackedHandInput] = []
        mp_image: Any = None

        if self._hand_landmarker is not None:
            mp_image = self._mp.Image(image_format=self._mp.ImageFormat.SRGB, data=rgb)
            result = self._hand_landmarker.detect_for_video(mp_image, ts_ms)
            hand_landmarks_list = result.hand_landmarks or []
            handedness_list = result.handedness or []
            for idx, lm_list in enumerate(hand_landmarks_list):
                raw_label = "Right"
                confidence = 1.0
                if idx < len(handedness_list) and handedness_list[idx]:
                    cat = handedness_list[idx][0]
                    raw_label = str(getattr(cat, "category_name", "Right") or "Right")
                    confidence = float(getattr(cat, "score", 1.0))
                landmarks = tuple(
                    HandLandmarkPoint(float(pt.x), float(pt.y), float(pt.z)) for pt in lm_list
                )
                hands.append(
                    TrackedHandInput(
                        handedness=self._map_handedness(raw_label),
                        landmarks=landmarks,
                        confidence=confidence,
                    )
                )
        elif self._hands_solution is not None:
            result = self._hands_solution.process(rgb)
            multi_lms = result.multi_hand_landmarks or []
            multi_handedness = result.multi_handedness or []
            for idx, hand_lms in enumerate(multi_lms):
                raw_label = "Right"
                confidence = 1.0
                if idx < len(multi_handedness) and multi_handedness[idx].classification:
                    cls = multi_handedness[idx].classification[0]
                    raw_label = str(getattr(cls, "label", "Right") or "Right")
                    confidence = float(getattr(cls, "score", 1.0))
                landmarks = tuple(
                    HandLandmarkPoint(float(pt.x), float(pt.y), float(pt.z))
                    for pt in hand_lms.landmark
                )
                hands.append(
                    TrackedHandInput(
                        handedness=self._map_handedness(raw_label),
                        landmarks=landmarks,
                        confidence=confidence,
                    )
                )

        face_box = self._detect_face_box(rgb, mp_image, ts_ms)
        return HandFrameInput(timestamp_ms=ts_ms, hands=tuple(hands), face_box=face_box)

    def close(self) -> None:
        if self._closed:
            return
        self._closed = True
        for resource in (self._hand_landmarker, self._hands_solution, self._face_landmarker):
            if resource is not None:
                try:
                    resource.close()
                except Exception:
                    pass
        self._hand_landmarker = None
        self._hands_solution = None
        self._face_landmarker = None
        self._latest_bgr = None
        if self._cap is not None:
            try:
                self._cap.release()
            except Exception:
                pass
            self._cap = None

    def render_preview_jpeg(
        self,
        frame_input: HandFrameInput,
        *,
        mirror_x: bool,
        max_width: int = 480,
        quality: int = 68,
    ) -> tuple[str, int, int] | None:
        bgr = self._latest_bgr
        if self._closed or bgr is None:
            return None
        h, w = bgr.shape[:2]
        if h <= 0 or w <= 0:
            return None
        scale = min(1.0, float(max_width) / float(w))
        out_w = max(2, int(round(w * scale)))
        out_h = max(2, int(round(h * scale)))
        canvas = self._cv2.resize(bgr, (out_w, out_h))
        if mirror_x:
            canvas = self._cv2.flip(canvas, 1)

        def map_x(nx: float) -> int:
            vx = 1.0 - nx if mirror_x else nx
            return max(0, min(out_w - 1, int(round(vx * out_w))))

        def map_y(ny: float) -> int:
            return max(0, min(out_h - 1, int(round(ny * out_h))))

        if frame_input.face_box is not None:
            fb = frame_input.face_box
            fx1, fx2 = map_x(fb.x1), map_x(fb.x2)
            fy1, fy2 = map_y(fb.y1), map_y(fb.y2)
            self._cv2.rectangle(
                canvas,
                (min(fx1, fx2), min(fy1, fy2)),
                (max(fx1, fx2), max(fy1, fy2)),
                (120, 120, 140),
                1,
            )

        for hand in frame_input.hands:
            pts = [(map_x(lm.x), map_y(lm.y)) for lm in hand.landmarks]
            for start_idx, end_idx in _HAND_SKELETON_CONNECTIONS:
                if start_idx < len(pts) and end_idx < len(pts):
                    self._cv2.line(canvas, pts[start_idx], pts[end_idx], (68, 42, 232), 2)
            for idx, pt in enumerate(pts):
                if idx in (4, 8):
                    self._cv2.circle(canvas, pt, 5, (68, 42, 232), -1)
                    self._cv2.circle(canvas, pt, 5, (255, 255, 255), 1)
                else:
                    self._cv2.circle(canvas, pt, 3, (255, 255, 255), -1)
                    self._cv2.circle(canvas, pt, 3, (68, 42, 232), 1)

        ok, encoded = self._cv2.imencode(
            ".jpg", canvas, [int(self._cv2.IMWRITE_JPEG_QUALITY), int(quality)]
        )
        if not ok or encoded is None:
            return None
        b64 = base64.b64encode(encoded.tobytes()).decode("ascii")
        return b64, out_w, out_h


class VisionSidecarSession:
    """Stateful NDJSON command session wrapping `LunaxGestureFsm` and optional live capture."""

    def __init__(
        self,
        *,
        simulate_mode: bool = False,
        probe_fn: Callable[[int], ProbeResult] | None = None,
        emit_fn: Callable[[str], None] | None = None,
        capture_factory: Callable[[VisionConfig], FrameSource] | None = None,
        os_controller: Win32SpatialController | None = None,
        game_guard_detector: GameGuardDetector | None = None,
        auto_game_guard_poll_interval_sec: float = _AUTO_GAME_GUARD_POLL_INTERVAL_SEC,
        monotonic_fn: Callable[[], float] | None = None,
    ) -> None:
        self.simulate_mode = simulate_mode
        self._custom_probe_fn = probe_fn
        self._probe_fn = probe_fn or (lambda idx: probe_environment(idx, check_camera=True))
        self._emit_fn = emit_fn
        self._capture_factory = capture_factory
        self._monotonic = monotonic_fn or time.monotonic
        self._venv_path = detect_runtime_venv_path()
        self.os_controller = (
            os_controller
            if os_controller is not None
            else Win32SpatialController(dry_run=(simulate_mode or sys.platform != "win32"))
        )
        self.game_guard_detector = (
            game_guard_detector
            if game_guard_detector is not None
            else (
                None
                if simulate_mode
                else GameGuardDetector(min_poll_interval_sec=auto_game_guard_poll_interval_sec)
            )
        )
        self.config = VisionConfig()
        self.fsm = LunaxGestureFsm(self.config)
        self.status = VisionStatusSnapshot(
            state="stopped",
            hand_mode=self.config.hand_mode,
            sidecar_connected=True,
            os_control_enabled=self.config.os_control_enabled,
            auto_game_guard=self.config.auto_game_guard,
            venv_path=self._venv_path,
            updated_at_ms=now_ms(),
        )
        self._lock = threading.RLock()
        self._running = False
        self._manual_game_guard_active = False
        self._manual_game_guard_reason: str | None = None
        self._auto_game_guard_active = False
        self._auto_game_guard_reason: str | None = None
        self._last_frame_ms: int | None = None
        self._capture_thread: threading.Thread | None = None
        self._capture_stop: threading.Event | None = None
        self._capture_source: FrameSource | None = None

    def _sync_state(self) -> None:
        self.status.os_control_enabled = self.config.os_control_enabled
        self.status.auto_game_guard = self.config.auto_game_guard
        if not self._running:
            if self.status.state != "error":
                self.status.state = "stopped"
            self.status.fps = 0.0
            self.status.hand_count = 0
            return
        if self.status.muted:
            self.status.state = "muted"
        elif self.status.game_guard_paused:
            self.status.state = "paused_game_guard"
        else:
            self.status.state = "running"

    def _recompute_game_guard_locked(self) -> bool:
        prev_paused = self.status.game_guard_paused
        prev_reason = self.status.game_guard_reason

        guard_allowed = self.config.game_guard_enabled and not self.config.game_guard_override
        if guard_allowed and self._manual_game_guard_active:
            active = True
            reason = self._manual_game_guard_reason
        elif guard_allowed and self.config.auto_game_guard and self._auto_game_guard_active:
            active = True
            reason = self._auto_game_guard_reason
        else:
            active = False
            reason = None

        self.fsm.set_game_guard(active)
        self.status.game_guard_paused = active
        self.status.game_guard_reason = reason if active else None
        if active:
            self.status.active_gesture = "none"
            self.status.pinch_frozen = False
            self.os_controller.release_active_inputs()
        self._sync_state()
        return active != prev_paused or self.status.game_guard_reason != prev_reason

    def _poll_auto_game_guard(self, *, force: bool = False) -> bool:
        with self._lock:
            detector = self.game_guard_detector
            auto_enabled = (
                detector is not None
                and self.config.auto_game_guard
                and self.config.game_guard_enabled
                and not self.config.game_guard_override
            )
            denylist = tuple(self.config.game_guard_denylist)
            if not auto_enabled:
                if self._auto_game_guard_active or self._auto_game_guard_reason is not None:
                    self._auto_game_guard_active = False
                    self._auto_game_guard_reason = None
                    changed = self._recompute_game_guard_locked()
                    if changed:
                        self.status.updated_at_ms = now_ms()
                    return changed
                return False

        decision = detector.poll(
            self._monotonic(),
            extra_blocklist=denylist,
            force=force,
        )
        with self._lock:
            self._auto_game_guard_active = decision.paused
            self._auto_game_guard_reason = decision.reason if decision.paused else None
            changed = self._recompute_game_guard_locked()
            if changed:
                self.status.updated_at_ms = now_ms()
            return changed

    def _emit_async(self, lines: list[str]) -> None:
        if self._emit_fn is None:
            return
        for line in lines:
            try:
                self._emit_fn(line)
            except Exception:
                break

    def _stop_capture_worker(self) -> None:
        with self._lock:
            stop_event = self._capture_stop
            thread = self._capture_thread
            self._capture_stop = None
            self._capture_thread = None
            self._capture_source = None
        if stop_event is not None:
            stop_event.set()
        if thread is not None and thread is not threading.current_thread():
            thread.join(timeout=2.0)

    def _fail_start(self, error_message: str, *, code: str = "vision_backend_unavailable") -> list[str]:
        with self._lock:
            self._running = False
            self.status.state = "error"
            self.status.fps = 0.0
            self.status.hand_count = 0
            self.status.clutch_active = False
            self.status.face_guard_suppressed = False
            self.status.pinch_frozen = False
            self.status.active_gesture = "none"
            self.status.pointer = None
            self.status.last_error = error_message
            self.status.updated_at_ms = now_ms()
            return [
                format_error_event(
                    code,
                    error_message,
                    recoverable=False,
                    timestamp_ms=self.status.updated_at_ms,
                ),
                format_status_event(self.status),
            ]

    def _capture_loop(self, source: FrameSource, stop_event: threading.Event) -> None:
        fps_samples: deque[float] = deque(maxlen=30)
        last_status_emit = 0.0
        last_preview_emit = 0.0
        prev_summary: tuple[object, ...] | None = None

        try:
            while not stop_event.is_set():
                loop_start = time.monotonic()
                guard_changed = self._poll_auto_game_guard()
                frame = source.read_frame()
                if stop_event.is_set():
                    break
                if frame is None:
                    if guard_changed:
                        with self._lock:
                            if not stop_event.is_set() and self._running:
                                status_line = format_status_event(self.status)
                                last_status_emit = time.monotonic()
                                prev_summary = None
                            else:
                                status_line = None
                        if status_line is not None:
                            self._emit_async([status_line])
                    stop_event.wait(0.005)
                    continue

                now_mono = time.monotonic()
                fps_samples.append(now_mono)
                if len(fps_samples) >= 2:
                    elapsed = fps_samples[-1] - fps_samples[0]
                    measured_fps = (
                        round(min(120.0, (len(fps_samples) - 1) / elapsed), 1)
                        if elapsed > 0.0
                        else 0.0
                    )
                else:
                    measured_fps = 0.0

                lines_to_emit: list[str] = []
                with self._lock:
                    if stop_event.is_set() or not self._running:
                        break
                    result = self.fsm.step(frame)
                    self.os_controller.apply_step_result(
                        result,
                        config=self.config,
                        muted=self.status.muted,
                        game_guard_paused=self.status.game_guard_paused,
                    )
                    self._last_frame_ms = frame.timestamp_ms
                    self.status.fps = measured_fps
                    self.status.hand_count = result.hand_count
                    self.status.active_gesture = result.active_gesture
                    self.status.pointer = result.pointer
                    self.status.clutch_active = result.clutch_active
                    self.status.pinch_frozen = result.pinch_frozen
                    self.status.face_guard_suppressed = result.face_guard_suppressed
                    self.status.updated_at_ms = frame.timestamp_ms
                    self._sync_state()

                    for event in result.events:
                        self.status.last_event_at_ms = event.timestamp_ms
                        lines_to_emit.append(format_gesture_event(event))

                    summary = (
                        self.status.state,
                        self.status.hand_count,
                        self.status.active_gesture,
                        self.status.clutch_active,
                        self.status.pinch_frozen,
                        self.status.face_guard_suppressed,
                        self.status.muted,
                        self.status.game_guard_paused,
                        self.status.game_guard_reason,
                        self.status.os_control_enabled,
                        self.status.auto_game_guard,
                    )
                    if (
                        guard_changed
                        or result.events
                        or summary != prev_summary
                        or (now_mono - last_status_emit) >= _STATUS_EMIT_INTERVAL_SEC
                    ):
                        lines_to_emit.append(format_status_event(self.status))
                        prev_summary = summary
                        last_status_emit = now_mono

                    target_fps = max(1, int(self.config.target_fps))
                    should_emit_preview = (
                        not self.status.muted
                        and (now_mono - last_preview_emit) >= _PREVIEW_EMIT_INTERVAL_SEC
                        and hasattr(source, "render_preview_jpeg")
                    )
                    preview_mirror_x = self.config.mirror_x

                if should_emit_preview:
                    preview = source.render_preview_jpeg(  # type: ignore[attr-defined]
                        frame,
                        mirror_x=preview_mirror_x,
                    )
                    if preview is not None:
                        b64, out_w, out_h = preview
                        lines_to_emit.append(
                            format_frame_event(
                                b64,
                                out_w,
                                out_h,
                                timestamp_ms=frame.timestamp_ms,
                            )
                        )
                        last_preview_emit = now_mono

                if lines_to_emit:
                    self._emit_async(lines_to_emit)

                budget = 1.0 / float(target_fps)
                remaining = budget - (time.monotonic() - loop_start)
                if remaining > 0.001:
                    stop_event.wait(remaining)
        except Exception as exc:
            error_lines: list[str] = []
            with self._lock:
                if not stop_event.is_set():
                    self._running = False
                    self._last_frame_ms = None
                    self.fsm.reset()
                    self.status.state = "error"
                    self.status.fps = 0.0
                    self.status.hand_count = 0
                    self.status.camera_available = False
                    self.status.clutch_active = False
                    self.status.face_guard_suppressed = False
                    self.status.pinch_frozen = False
                    self.status.active_gesture = "none"
                    self.status.pointer = None
                    self.status.last_error = (
                        str(exc) or "Kamera yakalama döngüsü beklenmedik şekilde sonlandı."
                    )
                    self.status.updated_at_ms = now_ms()
                    error_lines = [
                        format_error_event(
                            "camera_lost",
                            self.status.last_error,
                            recoverable=False,
                            timestamp_ms=self.status.updated_at_ms,
                        ),
                        format_status_event(self.status),
                    ]
            if error_lines:
                self._emit_async(error_lines)
        finally:
            try:
                source.close()
            except Exception:
                pass
            with self._lock:
                if self._capture_source is source:
                    self._capture_source = None
                    self._capture_thread = None
                    self._capture_stop = None

    def _start_live_capture(self) -> list[str]:
        should_spawn_worker = self._capture_factory is not None or self._emit_fn is not None

        if self._custom_probe_fn is not None:
            probe = self._custom_probe_fn(self.config.camera_index)
            with self._lock:
                self.status.camera_available = probe.camera_available
                self.status.mediapipe_available = probe.mediapipe_available
            if not (probe.cv2_available and probe.mediapipe_available and probe.camera_available):
                return self._fail_start(
                    probe.error or "Kamera veya MediaPipe çalışma ortamı hazır değil."
                )
        elif should_spawn_worker:
            # Verify packages + MediaPipe model first, then open the camera once in the frame source.
            dep_probe = probe_environment(self.config.camera_index, check_camera=False)
            with self._lock:
                self.status.camera_available = False
                self.status.mediapipe_available = dep_probe.mediapipe_available
            if not (dep_probe.cv2_available and dep_probe.mediapipe_available):
                return self._fail_start(
                    dep_probe.error or "Kamera veya MediaPipe çalışma ortamı hazır değil."
                )
        else:
            probe = self._probe_fn(self.config.camera_index)
            with self._lock:
                self.status.camera_available = probe.camera_available
                self.status.mediapipe_available = probe.mediapipe_available
            if not (probe.cv2_available and probe.mediapipe_available and probe.camera_available):
                return self._fail_start(
                    probe.error or "Kamera veya MediaPipe çalışma ortamı hazır değil."
                )

        if not should_spawn_worker:
            with self._lock:
                self._running = True
                self.status.last_error = None
                self.status.fps = 0.0
                self._sync_state()
                self.status.updated_at_ms = now_ms()
                return [format_status_event(self.status)]

        factory = self._capture_factory or OpenCVMediaPipeFrameSource
        try:
            source = factory(self.config)
        except Exception as exc:
            with self._lock:
                self.status.camera_available = False
            return self._fail_start(
                str(exc) or f"Kamera cihazı açılamadı (cameraIndex={self.config.camera_index})."
            )

        stop_event = threading.Event()
        thread = threading.Thread(
            target=self._capture_loop,
            args=(source, stop_event),
            name="lunax-vision-capture",
            daemon=True,
        )
        with self._lock:
            self._running = True
            self._last_frame_ms = None
            self.status.camera_available = True
            self.status.mediapipe_available = True
            self.status.last_error = None
            self.status.fps = 0.0
            self._sync_state()
            self.status.updated_at_ms = now_ms()
            self._capture_source = source
            self._capture_stop = stop_event
            self._capture_thread = thread

        self._poll_auto_game_guard(force=True)
        with self._lock:
            status_line = format_status_event(self.status)

        thread.start()
        return [status_line]

    def close(self) -> None:
        with self._lock:
            self._running = False
            self.os_controller.release_active_inputs()
        self._stop_capture_worker()

    def handle_line(self, line: str) -> list[str]:
        stripped = line.strip()
        if not stripped:
            return []

        try:
            cmd = parse_command_line(stripped)
        except Exception as exc:
            return [
                format_error_event(
                    "invalid_command",
                    f"Geçersiz NDJSON komutu: {exc}",
                    recoverable=True,
                )
            ]

        cmd_type = cmd["type"]
        outputs: list[str] = []

        if cmd_type == "ping":
            with self._lock:
                live_active = (
                    self._running
                    and self._capture_thread is not None
                    and self._capture_thread.is_alive()
                )
                if live_active:
                    cam_ok = self.status.camera_available
                    mp_ok = self.status.mediapipe_available
                    self.status.updated_at_ms = now_ms()
                    req_id = str(cmd["id"]) if cmd.get("id") is not None else None
                    outputs.append(
                        format_pong_event(
                            req_id=req_id,
                            camera_available=cam_ok,
                            mediapipe_available=mp_ok,
                            venv_path=self._venv_path,
                        )
                    )
                    return outputs
                cam_index = self.config.camera_index

            probe = (
                ProbeResult(
                    cv2_available=False,
                    mediapipe_available=False,
                    camera_available=False,
                    camera_index=cam_index,
                    error=None,
                    venv_path=self._venv_path,
                )
                if self.simulate_mode
                else self._probe_fn(cam_index)
            )
            with self._lock:
                self.status.camera_available = probe.camera_available
                self.status.mediapipe_available = probe.mediapipe_available
                if probe.venv_path is not None:
                    self.status.venv_path = probe.venv_path
                self.status.updated_at_ms = now_ms()
            req_id = str(cmd["id"]) if cmd.get("id") is not None else None
            outputs.append(
                format_pong_event(
                    req_id=req_id,
                    camera_available=probe.camera_available,
                    mediapipe_available=probe.mediapipe_available,
                    venv_path=self.status.venv_path,
                )
            )
            return outputs

        if cmd_type == "config":
            raw_cfg = cmd.get("config")
            if not isinstance(raw_cfg, dict):
                return [
                    format_error_event(
                        "invalid_config",
                        "'config' komutu bir JSON nesnesi gerektirir.",
                        recoverable=True,
                    )
                ]
            restart_capture = False
            with self._lock:
                prev_camera_index = self.config.camera_index
                try:
                    self.config = VisionConfig.from_dict(raw_cfg, base=self.config)
                except Exception as exc:
                    return [
                        format_error_event(
                            "invalid_config",
                            f"Yapılandırma doğrulanamadı: {exc}",
                            recoverable=True,
                        )
                    ]
                self.fsm.update_config(self.config)
                self.status.hand_mode = self.config.hand_mode
                self.status.os_control_enabled = self.config.os_control_enabled
                self.status.auto_game_guard = self.config.auto_game_guard
                if not self.config.os_control_enabled:
                    self.os_controller.release_active_inputs()
                if self.game_guard_detector is not None:
                    self.game_guard_detector.reset()
                self._recompute_game_guard_locked()
                self.status.updated_at_ms = now_ms()
                if self._capture_source is not None and hasattr(
                    self._capture_source, "update_config"
                ):
                    try:
                        self._capture_source.update_config(self.config)  # type: ignore[attr-defined]
                    except Exception:
                        pass
                restart_capture = (
                    not self.simulate_mode
                    and self._running
                    and self._capture_thread is not None
                    and self.config.camera_index != prev_camera_index
                )
                should_poll_now = self._running and self.game_guard_detector is not None

            if should_poll_now and not restart_capture:
                self._poll_auto_game_guard(force=True)

            if restart_capture:
                self._stop_capture_worker()
                return self._start_live_capture()
            with self._lock:
                status_line = format_status_event(self.status)
            outputs.append(status_line)
            return outputs

        if cmd_type == "start":
            raw_cfg = cmd.get("config")
            with self._lock:
                if isinstance(raw_cfg, dict):
                    try:
                        self.config = VisionConfig.from_dict(raw_cfg, base=self.config)
                        self.fsm.update_config(self.config)
                        self.status.hand_mode = self.config.hand_mode
                    except Exception as exc:
                        outputs.append(
                            format_error_event(
                                "invalid_config",
                                f"Başlatma yapılandırması geçersiz: {exc}",
                                recoverable=False,
                            )
                        )
                        self.status.state = "error"
                        self.status.fps = 0.0
                        self.status.last_error = str(exc)
                        self.status.updated_at_ms = now_ms()
                        outputs.append(format_status_event(self.status))
                        return outputs

                if self.simulate_mode:
                    self._running = True
                    self.status.last_error = None
                    self.status.camera_available = False
                    self.status.mediapipe_available = False
                    self.status.fps = 0.0
                    self._sync_state()
                    self.status.updated_at_ms = now_ms()
                    run_sim_guard = self.game_guard_detector is not None
                else:
                    run_sim_guard = False
                    if (
                        self._running
                        and self._capture_thread is not None
                        and self._capture_thread.is_alive()
                    ):
                        self.status.updated_at_ms = now_ms()
                        outputs.append(format_status_event(self.status))
                        return outputs

            if self.simulate_mode:
                if run_sim_guard:
                    self._poll_auto_game_guard(force=True)
                with self._lock:
                    outputs.append(format_status_event(self.status))
                return outputs

            self._stop_capture_worker()
            return self._start_live_capture()

        if cmd_type == "stop":
            with self._lock:
                self._running = False
                self.os_controller.release_active_inputs()
            self._stop_capture_worker()
            with self._lock:
                self._last_frame_ms = None
                self.fsm.reset()
                self.status.state = "stopped"
                self.status.fps = 0.0
                self.status.hand_count = 0
                self.status.clutch_active = False
                self.status.face_guard_suppressed = False
                self.status.pinch_frozen = False
                self.status.active_gesture = "none"
                self.status.pointer = None
                self.status.updated_at_ms = now_ms()
                outputs.append(format_status_event(self.status))
            return outputs

        if cmd_type == "mute":
            muted = bool(cmd.get("muted", False))
            with self._lock:
                self.fsm.set_muted(muted)
                self.status.muted = muted
                if muted:
                    self.status.active_gesture = "none"
                    self.status.pinch_frozen = False
                    self.os_controller.release_active_inputs()
                self._sync_state()
                self.status.updated_at_ms = now_ms()
                outputs.append(format_status_event(self.status))
            return outputs

        if cmd_type == "game_guard":
            active = bool(cmd.get("active", False))
            reason = cmd.get("reason")
            with self._lock:
                self._manual_game_guard_active = active
                self._manual_game_guard_reason = (
                    str(reason) if active and reason is not None else None
                )
                self._recompute_game_guard_locked()
                self.status.updated_at_ms = now_ms()
                outputs.append(format_status_event(self.status))
            return outputs

        if cmd_type == "frame":
            if not self.simulate_mode:
                return [
                    format_error_event(
                        "simulation_disabled",
                        "'frame' enjeksiyonu yalnızca --simulate-stdin modunda etkindir.",
                        recoverable=True,
                    )
                ]
            raw_frame = cmd.get("frame")
            if not isinstance(raw_frame, dict):
                return [
                    format_error_event(
                        "invalid_frame",
                        "'frame' komutu geçerli bir HandFrameInput nesnesi gerektirir.",
                        recoverable=True,
                    )
                ]
            try:
                frame = HandFrameInput.from_dict(raw_frame)
            except Exception as exc:
                return [
                    format_error_event(
                        "invalid_frame",
                        f"Geçersiz HandFrameInput verisi: {exc}",
                        recoverable=True,
                    )
                ]
            if self.game_guard_detector is not None:
                self._poll_auto_game_guard()
            with self._lock:
                result = self.fsm.step(frame)
                self.os_controller.apply_step_result(
                    result,
                    config=self.config,
                    muted=self.status.muted,
                    game_guard_paused=self.status.game_guard_paused,
                )
                if self._last_frame_ms is not None and frame.timestamp_ms > self._last_frame_ms:
                    dt_s = (frame.timestamp_ms - self._last_frame_ms) / 1000.0
                    self.status.fps = round(min(120.0, 1.0 / dt_s), 1)
                self._last_frame_ms = frame.timestamp_ms
                self.status.hand_count = result.hand_count
                self.status.active_gesture = result.active_gesture
                self.status.pointer = result.pointer
                self.status.clutch_active = result.clutch_active
                self.status.pinch_frozen = result.pinch_frozen
                self.status.face_guard_suppressed = result.face_guard_suppressed
                self.status.updated_at_ms = frame.timestamp_ms
                self._sync_state()
                for event in result.events:
                    self.status.last_event_at_ms = event.timestamp_ms
                    outputs.append(format_gesture_event(event))
                outputs.append(format_status_event(self.status))
            return outputs

        return outputs


def run_stdio_loop(
    stdin: TextIO,
    stdout: TextIO,
    *,
    simulate_mode: bool = False,
) -> int:
    stdout_lock = threading.Lock()

    def emit(line: str) -> None:
        with stdout_lock:
            stdout.write(line + "\n")
            stdout.flush()

    session = VisionSidecarSession(
        simulate_mode=simulate_mode,
        emit_fn=None if simulate_mode else emit,
    )
    try:
        for raw_line in stdin:
            for out_line in session.handle_line(raw_line):
                emit(out_line)
    finally:
        session.close()
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Lunax Vision v2 NDJSON sidecar")
    parser.add_argument(
        "--probe",
        action="store_true",
        help="OpenCV, MediaPipe ve kamera erişimini kontrol edip JSON sonucu döndürür.",
    )
    parser.add_argument(
        "--camera-index",
        type=int,
        default=0,
        help="Yoklanacak kamera indeksi (varsayılan: 0).",
    )
    parser.add_argument(
        "--no-camera-check",
        action="store_true",
        help="--probe sırasında kamera açma testini atlar, yalnızca paketleri kontrol eder.",
    )
    parser.add_argument(
        "--simulate-stdin",
        action="store_true",
        help="Test amaçlı deterministik NDJSON frame/komut enjeksiyon modunu açar.",
    )
    args = parser.parse_args(argv)

    if args.probe:
        result = probe_environment(
            camera_index=args.camera_index,
            check_camera=not args.no_camera_check,
        )
        sys.stdout.write(json.dumps(result.to_dict(), ensure_ascii=False) + "\n")
        sys.stdout.flush()
        return 0

    return run_stdio_loop(sys.stdin, sys.stdout, simulate_mode=args.simulate_stdin)


if __name__ == "__main__":
    raise SystemExit(main())
