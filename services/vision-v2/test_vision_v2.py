"""Unit and stdio protocol tests for Lunax Vision v2."""
from __future__ import annotations

import json
import subprocess
import sys
import threading
import time
import unittest
from pathlib import Path

_VISION_DIR = Path(__file__).resolve().parent
if str(_VISION_DIR) not in sys.path:
    sys.path.insert(0, str(_VISION_DIR))

from filters import OneEuroFilter1D, classify_hand_pose, compute_palm_scale, is_hand_near_face_guard
from gesture_fsm import LunaxGestureFsm
from protocol import (
    FaceGuardRegion,
    HandFrameInput,
    HandLandmarkPoint,
    TrackedHandInput,
    VisionConfig,
)
from runner import ProbeResult, VisionSidecarSession


def make_hand_landmarks(
    *,
    cx: float = 0.5,
    cy: float = 0.5,
    scale: float = 0.12,
    index_up: bool = False,
    middle_up: bool = False,
    ring_up: bool = False,
    pinky_up: bool = False,
    thumb_out: bool = False,
    thumb_down: bool = False,
    pinch_norm: float | None = None,
    middle_pinch_norm: float | None = None,
    index_tip_dx: float = 0.0,
    index_tip_dy: float = 0.0,
    pinch_z_gap: float = 0.0,
) -> tuple[HandLandmarkPoint, ...]:
    pts = [HandLandmarkPoint(cx, cy, 0.0) for _ in range(21)]
    pts[0] = HandLandmarkPoint(cx, cy + scale, 0.0)
    pts[1] = HandLandmarkPoint(cx - 0.32 * scale, cy + 0.72 * scale, 0.0)
    pts[2] = HandLandmarkPoint(cx - 0.48 * scale, cy + 0.45 * scale, 0.0)

    if thumb_down:
        pts[3] = HandLandmarkPoint(cx - 0.55 * scale, cy + 1.18 * scale, 0.0)
        pts[4] = HandLandmarkPoint(cx - 0.58 * scale, cy + 1.65 * scale, 0.0)
    elif thumb_out:
        pts[3] = HandLandmarkPoint(cx - 0.72 * scale, cy + 0.20 * scale, 0.0)
        pts[4] = HandLandmarkPoint(cx - 0.96 * scale, cy - 0.05 * scale, 0.0)
    else:
        pts[3] = HandLandmarkPoint(cx - 0.36 * scale, cy + 0.35 * scale, 0.0)
        pts[4] = HandLandmarkPoint(cx - 0.26 * scale, cy + 0.32 * scale, 0.0)

    def place_finger(indices: tuple[int, int, int, int], x_off: float, extended: bool) -> None:
        mcp, pip, dip, tip = indices
        bx = cx + x_off * scale
        pts[mcp] = HandLandmarkPoint(bx, cy, 0.0)
        if extended:
            pts[pip] = HandLandmarkPoint(bx, cy - 0.45 * scale, 0.0)
            pts[dip] = HandLandmarkPoint(bx, cy - 0.80 * scale, 0.0)
            pts[tip] = HandLandmarkPoint(bx, cy - 1.12 * scale, 0.0)
        else:
            pts[pip] = HandLandmarkPoint(bx, cy - 0.25 * scale, 0.0)
            pts[dip] = HandLandmarkPoint(bx, cy + 0.08 * scale, 0.0)
            pts[tip] = HandLandmarkPoint(bx, cy + 0.24 * scale, 0.0)

    place_finger((5, 6, 7, 8), -0.32, index_up)
    place_finger((9, 10, 11, 12), 0.0, middle_up)
    place_finger((13, 14, 15, 16), 0.30, ring_up)
    place_finger((17, 18, 19, 20), 0.58, pinky_up)

    if index_tip_dx != 0.0 or index_tip_dy != 0.0:
        t = pts[8]
        pts[8] = HandLandmarkPoint(t.x + index_tip_dx, t.y + index_tip_dy, t.z)

    if pinch_norm is not None:
        t = pts[8]
        pts[4] = HandLandmarkPoint(t.x - pinch_norm * scale, t.y, pinch_z_gap)

    if middle_pinch_norm is not None:
        t = pts[12]
        pts[4] = HandLandmarkPoint(t.x - middle_pinch_norm * scale, t.y, pinch_z_gap)

    return tuple(pts)


def tracked_hand(handedness: str, **kwargs: object) -> TrackedHandInput:
    return TrackedHandInput(
        handedness=handedness,
        landmarks=make_hand_landmarks(**kwargs),  # type: ignore[arg-type]
        confidence=0.95,
    )


class TestFiltersAndGeometry(unittest.TestCase):
    def test_one_euro_filter_damps_jitter_and_tracks_ramp(self) -> None:
        flt = OneEuroFilter1D(min_cutoff=1.0, beta=0.25, d_cutoff=1.0)
        samples = [
            flt.filter(0.5 + (0.015 if i % 2 == 0 else -0.015), i / 60.0) for i in range(30)
        ]
        max_dev = max(abs(v - 0.5) for v in samples[10:])
        self.assertLess(max_dev, 0.008)

        flt.reset()
        self.assertIsNone(flt.last_value)
        fixed = OneEuroFilter1D(min_cutoff=1.0, beta=0.0, d_cutoff=1.0)
        flt.filter(0.1, 0.0)
        fixed.filter(0.1, 0.0)
        last = 0.1
        fixed_last = 0.1
        for i in range(1, 11):
            sample = 0.1 + i * 0.07
            last = flt.filter(sample, i / 60.0)
            fixed_last = fixed.filter(sample, i / 60.0)
        self.assertGreater(last, 0.55)
        self.assertGreater(last, fixed_last + 0.10)

    def test_compute_palm_scale_and_face_guard(self) -> None:
        self.assertEqual(compute_palm_scale([]), 0.0)
        small = compute_palm_scale(make_hand_landmarks(scale=0.10))
        large = compute_palm_scale(make_hand_landmarks(scale=0.20))
        self.assertAlmostEqual(large / small, 2.0, places=4)

        face = FaceGuardRegion(0.35, 0.15, 0.65, 0.45)
        at_mouth = make_hand_landmarks(cx=0.50, cy=0.35, scale=0.08, index_up=True)
        at_chin = make_hand_landmarks(cx=0.50, cy=0.49, scale=0.08, index_up=True)
        far_hand = make_hand_landmarks(cx=0.85, cy=0.80, scale=0.08, index_up=True)

        self.assertTrue(is_hand_near_face_guard(at_mouth, face))
        self.assertTrue(is_hand_near_face_guard(at_chin, face))
        self.assertFalse(is_hand_near_face_guard(far_hand, face))
        self.assertTrue(is_hand_near_face_guard(at_chin, {"x": 0.50, "y": 0.50, "radius": 0.12}))
        self.assertFalse(is_hand_near_face_guard(far_hand, {"x": 0.50, "y": 0.50, "radius": 0.12}))

    def test_rejects_phantom_z_depth_pinch(self) -> None:
        res = classify_hand_pose(make_hand_landmarks(index_up=True, pinch_norm=0.15, pinch_z_gap=0.2))
        self.assertNotEqual(res.pose, "pinch")


class TestGestureFsm(unittest.TestCase):
    def test_pinch_freeze_and_hysteresis_prevent_click_drift(self) -> None:
        fsm = LunaxGestureFsm(
            VisionConfig(
                hand_mode="single_hand",
                mirror_x=False,
                pinch_enter_threshold=0.30,
                pinch_exit_threshold=0.48,
                pinch_drag_hold_ms=260,
                deadzone=0.0,
            )
        )

        aim = fsm.step(
            HandFrameInput(timestamp_ms=100, hands=(tracked_hand("right", index_up=True),))
        )
        self.assertIsNotNone(aim.pointer)
        assert aim.pointer is not None
        aimed_x, aimed_y = aim.pointer.x, aim.pointer.y

        # Enter pinch with slight curl offset -> pointer MUST stay frozen at aimed coords.
        pinch_on = fsm.step(
            HandFrameInput(
                timestamp_ms=140,
                hands=(
                    tracked_hand(
                        "right",
                        index_up=True,
                        pinch_norm=0.22,
                        index_tip_dx=0.03,
                        index_tip_dy=0.025,
                    ),
                ),
            )
        )
        self.assertTrue(pinch_on.pinch_frozen)
        assert pinch_on.pointer is not None
        self.assertEqual((pinch_on.pointer.x, pinch_on.pointer.y), (aimed_x, aimed_y))
        self.assertEqual(len(pinch_on.events), 0)

        # Hysteresis band (0.38 between 0.30 and 0.48) stays latched.
        mid = fsm.step(
            HandFrameInput(
                timestamp_ms=190,
                hands=(tracked_hand("right", index_up=True, pinch_norm=0.38, index_tip_dx=0.04),),
            )
        )
        self.assertTrue(mid.pinch_frozen)
        self.assertEqual(len(mid.events), 0)

        # Release past 0.48 -> click fires at exact frozen coordinates.
        release = fsm.step(
            HandFrameInput(
                timestamp_ms=240,
                hands=(tracked_hand("right", index_up=True, pinch_norm=0.62, index_tip_dx=0.05),),
            )
        )
        self.assertFalse(release.pinch_frozen)
        self.assertEqual(len(release.events), 1)
        self.assertEqual(release.events[0].gesture, "pinch_click")
        assert release.events[0].pointer is not None
        self.assertEqual(
            (release.events[0].pointer.x, release.events[0].pointer.y),
            (aimed_x, aimed_y),
        )

    def test_clutch_dwell_window_fling_and_guards(self) -> None:
        fsm = LunaxGestureFsm(
            VisionConfig(
                hand_mode="single_hand",
                mirror_x=False,
                clutch_dwell_ms=200,
                window_fling_velocity_threshold=1.5,
                face_guard_enabled=True,
                game_guard_enabled=True,
            )
        )

        # Clutch dwell toggle ON and OFF.
        fsm.step(HandFrameInput(timestamp_ms=100, hands=(tracked_hand("right"),)))
        on = fsm.step(HandFrameInput(timestamp_ms=320, hands=(tracked_hand("right"),)))
        self.assertTrue(on.clutch_active)
        self.assertEqual(on.suppressed_by, "clutch")

        fsm.step(HandFrameInput(timestamp_ms=700, hands=(tracked_hand("right", index_up=True),)))
        fsm.step(HandFrameInput(timestamp_ms=800, hands=(tracked_hand("right"),)))
        off = fsm.step(HandFrameInput(timestamp_ms=1050, hands=(tracked_hand("right"),)))
        self.assertFalse(off.clutch_active)

        # Window grab + fling.
        grab = fsm.step(
            HandFrameInput(
                timestamp_ms=1200,
                hands=(tracked_hand("right", cx=0.40, cy=0.50, index_up=True, pinky_up=True),),
            )
        )
        self.assertEqual(grab.events[0].gesture, "window_grab")
        self.assertEqual(grab.events[0].phase, "start")

        fling = fsm.step(
            HandFrameInput(
                timestamp_ms=1250,
                hands=(tracked_hand("right", cx=0.60, cy=0.50, index_up=True, pinky_up=True),),
            )
        )
        self.assertEqual(fling.events[0].gesture, "window_fling")
        self.assertEqual(fling.events[0].target_direction, "right")

        # Face guard suppresses hand near face.
        face_blocked = fsm.step(
            HandFrameInput(
                timestamp_ms=1400,
                hands=(tracked_hand("right", cx=0.50, cy=0.35, index_up=True, pinch_norm=0.2),),
                face_box=FaceGuardRegion(0.35, 0.15, 0.65, 0.45),
            )
        )
        self.assertTrue(face_blocked.face_guard_suppressed)
        self.assertEqual(face_blocked.suppressed_by, "face_guard")

        # Game guard & mute suppress everything.
        game_blocked = fsm.step(
            HandFrameInput(
                timestamp_ms=1450,
                hands=(tracked_hand("right", cx=0.80, cy=0.70, index_up=True, pinch_norm=0.2),),
                game_guard_active=True,
                game_guard_reason="cs2.exe",
            )
        )
        self.assertEqual(game_blocked.suppressed_by, "game_guard")

        mute_blocked = fsm.step(
            HandFrameInput(
                timestamp_ms=1500,
                hands=(tracked_hand("right", cx=0.80, cy=0.70, index_up=True, pinch_norm=0.2),),
                muted=True,
            )
        )
        self.assertEqual(mute_blocked.suppressed_by, "muted")


class TestRunnerStdioProtocol(unittest.TestCase):
    def test_honest_unavailable_error_with_zero_fake_fps(self) -> None:
        session = VisionSidecarSession(
            simulate_mode=False,
            probe_fn=lambda idx: ProbeResult(
                cv2_available=False,
                mediapipe_available=False,
                camera_available=False,
                camera_index=idx,
                error="Kamera veya MediaPipe mevcut değil.",
            ),
        )
        lines = session.handle_line(json.dumps({"type": "start"}))
        messages = [json.loads(line) for line in lines]
        self.assertEqual([m["type"] for m in messages], ["error", "status"])
        self.assertEqual(messages[1]["snapshot"]["state"], "error")
        self.assertEqual(messages[1]["snapshot"]["fps"], 0.0)
        self.assertFalse(messages[1]["snapshot"]["cameraAvailable"])

    def test_runner_cli_probe_and_simulate_stdin(self) -> None:
        runner_py = _VISION_DIR / "runner.py"

        probe_proc = subprocess.run(
            [sys.executable, str(runner_py), "--probe", "--no-camera-check"],
            capture_output=True,
            text=True,
            check=True,
            timeout=15,
        )
        probe_json = json.loads(probe_proc.stdout.strip())
        self.assertIn("cv2Available", probe_json)
        self.assertIn("mediapipeAvailable", probe_json)
        self.assertIn("cameraAvailable", probe_json)

        aim_lms = [
            {"x": p.x, "y": p.y, "z": p.z}
            for p in make_hand_landmarks(cx=0.5, cy=0.5, index_up=True)
        ]
        pinch_lms = [
            {"x": p.x, "y": p.y, "z": p.z}
            for p in make_hand_landmarks(cx=0.5, cy=0.5, index_up=True, pinch_norm=0.22)
        ]
        release_lms = [
            {"x": p.x, "y": p.y, "z": p.z}
            for p in make_hand_landmarks(cx=0.5, cy=0.5, index_up=True, pinch_norm=0.65)
        ]

        stdin_lines = [
            json.dumps({"type": "ping", "id": "p-1"}),
            json.dumps({"type": "config", "config": {"handMode": "single_hand", "mirrorX": False}}),
            json.dumps({"type": "start"}),
            json.dumps(
                {
                    "type": "frame",
                    "frame": {
                        "timestampMs": 1000,
                        "hands": [{"handedness": "right", "landmarks": aim_lms}],
                    },
                }
            ),
            json.dumps(
                {
                    "type": "frame",
                    "frame": {
                        "timestampMs": 1040,
                        "hands": [{"handedness": "right", "landmarks": pinch_lms}],
                    },
                }
            ),
            json.dumps(
                {
                    "type": "frame",
                    "frame": {
                        "timestampMs": 1090,
                        "hands": [{"handedness": "right", "landmarks": release_lms}],
                    },
                }
            ),
            json.dumps({"type": "mute", "muted": True}),
            json.dumps({"type": "stop"}),
            "{broken-json",
        ]

        sim_proc = subprocess.run(
            [sys.executable, str(runner_py), "--simulate-stdin"],
            input="\n".join(stdin_lines) + "\n",
            capture_output=True,
            text=True,
            check=True,
            timeout=15,
        )
        events = [json.loads(line) for line in sim_proc.stdout.splitlines() if line.strip()]
        types = [ev["type"] for ev in events]
        self.assertIn("pong", types)
        self.assertIn("gesture", types)
        self.assertIn("error", types)
        gesture_events = [ev["event"] for ev in events if ev["type"] == "gesture"]
        self.assertEqual(gesture_events[0]["gesture"], "pinch_click")
        self.assertEqual(gesture_events[0]["phase"], "trigger")
        status_states = [ev["snapshot"]["state"] for ev in events if ev["type"] == "status"]
        self.assertIn("running", status_states)
        self.assertIn("muted", status_states)
        self.assertEqual(status_states[-1], "stopped")

    def test_live_capture_loop_emits_gestures_real_fps_and_closes_cleanly(self) -> None:
        frames = [
            HandFrameInput(
                timestamp_ms=1000,
                hands=(tracked_hand("right", cx=0.5, cy=0.5, index_up=True),),
            ),
            HandFrameInput(
                timestamp_ms=1030,
                hands=(tracked_hand("right", cx=0.5, cy=0.5, index_up=True, pinch_norm=0.22),),
            ),
            HandFrameInput(
                timestamp_ms=1060,
                hands=(tracked_hand("right", cx=0.5, cy=0.5, index_up=True, pinch_norm=0.65),),
            ),
        ]

        class FakeFrameSource:
            def __init__(self) -> None:
                self.index = 0
                self.closed = False

            def read_frame(self) -> HandFrameInput | None:
                if self.index < len(frames):
                    frame = frames[self.index]
                    self.index += 1
                    time.sleep(0.015)
                    return frame
                time.sleep(0.01)
                return None

            def close(self) -> None:
                self.closed = True

        emitted: list[dict[str, object]] = []
        emitted_event = threading.Event()
        source_holder: list[FakeFrameSource] = []
        probe_calls = 0

        def probe_ok(idx: int) -> ProbeResult:
            nonlocal probe_calls
            probe_calls += 1
            return ProbeResult(
                cv2_available=True,
                mediapipe_available=True,
                camera_available=True,
                camera_index=idx,
                error=None,
            )

        def emit_fn(line: str) -> None:
            parsed = json.loads(line)
            emitted.append(parsed)
            if parsed.get("type") == "gesture":
                emitted_event.set()

        def factory(_cfg: VisionConfig) -> FakeFrameSource:
            src = FakeFrameSource()
            source_holder.append(src)
            return src

        session = VisionSidecarSession(
            simulate_mode=False,
            probe_fn=probe_ok,
            emit_fn=emit_fn,
            capture_factory=factory,
        )
        try:
            session.handle_line(
                json.dumps({"type": "config", "config": {"handMode": "single_hand", "mirrorX": False}})
            )
            start_out = [json.loads(line) for line in session.handle_line(json.dumps({"type": "start"}))]
            self.assertEqual(start_out[0]["type"], "status")
            self.assertEqual(start_out[0]["snapshot"]["state"], "running")
            self.assertEqual(start_out[0]["snapshot"]["fps"], 0.0)

            self.assertTrue(emitted_event.wait(timeout=3.0), "Expected live pinch_click gesture")

            # Ping while live capture is running must not re-probe / steal the camera handle.
            calls_before_ping = probe_calls
            pong_out = [
                json.loads(line)
                for line in session.handle_line(json.dumps({"type": "ping", "id": "live-1"}))
            ]
            self.assertEqual(pong_out[0]["type"], "pong")
            self.assertTrue(pong_out[0]["cameraAvailable"])
            self.assertEqual(probe_calls, calls_before_ping)

            gestures = [m["event"] for m in emitted if m.get("type") == "gesture"]
            self.assertTrue(any(g["gesture"] == "pinch_click" for g in gestures))
            status_fps = [
                m["snapshot"]["fps"]
                for m in emitted
                if m.get("type") == "status" and m["snapshot"]["fps"] > 0
            ]
            self.assertTrue(len(status_fps) > 0, "Expected real measured FPS > 0 from live frames")

            stop_out = [json.loads(line) for line in session.handle_line(json.dumps({"type": "stop"}))]
            self.assertEqual(stop_out[0]["snapshot"]["state"], "stopped")
            self.assertEqual(stop_out[0]["snapshot"]["fps"], 0.0)
            self.assertTrue(source_holder[0].closed)
        finally:
            session.close()

    def test_live_capture_reports_honest_zero_fps_error_on_camera_disconnect(self) -> None:
        class FailingFrameSource:
            def __init__(self) -> None:
                self.closed = False

            def read_frame(self) -> HandFrameInput | None:
                raise RuntimeError("Kamera bağlantısı kesildi.")

            def close(self) -> None:
                self.closed = True

        emitted: list[dict[str, object]] = []
        error_seen = threading.Event()
        source_holder: list[FailingFrameSource] = []

        def emit_fn(line: str) -> None:
            parsed = json.loads(line)
            emitted.append(parsed)
            if parsed.get("type") == "status" and parsed["snapshot"]["state"] == "error":
                error_seen.set()

        def factory(_cfg: VisionConfig) -> FailingFrameSource:
            src = FailingFrameSource()
            source_holder.append(src)
            return src

        session = VisionSidecarSession(
            simulate_mode=False,
            probe_fn=lambda idx: ProbeResult(True, True, True, idx, None),
            emit_fn=emit_fn,
            capture_factory=factory,
        )
        try:
            session.handle_line(json.dumps({"type": "start"}))
            self.assertTrue(error_seen.wait(timeout=3.0), "Expected camera_lost error status")
            error_msgs = [m for m in emitted if m.get("type") == "error"]
            self.assertEqual(error_msgs[0]["code"], "camera_lost")
            self.assertFalse(error_msgs[0]["recoverable"])
            status_msgs = [m["snapshot"] for m in emitted if m.get("type") == "status"]
            self.assertEqual(status_msgs[-1]["state"], "error")
            self.assertEqual(status_msgs[-1]["fps"], 0.0)
            self.assertFalse(status_msgs[-1]["cameraAvailable"])
            self.assertTrue(source_holder[0].closed)
        finally:
            session.close()

    def test_malformed_frame_and_invalid_config_return_recoverable_errors(self) -> None:
        session = VisionSidecarSession(simulate_mode=True)
        bad_cfg = [
            json.loads(line)
            for line in session.handle_line(
                json.dumps({"type": "config", "config": {"cameraIndex": -1, "targetFps": 0}})
            )
        ]
        self.assertEqual(bad_cfg[0]["type"], "error")
        self.assertEqual(bad_cfg[0]["code"], "invalid_config")
        self.assertTrue(bad_cfg[0]["recoverable"])

        bad_frame = [
            json.loads(line)
            for line in session.handle_line(
                json.dumps(
                    {
                        "type": "frame",
                        "frame": {"timestampMs": "not-a-number", "faceBox": {"x1": "bad"}},
                    }
                )
            )
        ]
        self.assertEqual(bad_frame[0]["type"], "error")
        self.assertEqual(bad_frame[0]["code"], "invalid_frame")
        self.assertTrue(bad_frame[0]["recoverable"])


if __name__ == "__main__":
    unittest.main()
