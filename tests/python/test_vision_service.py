"""Unit and FastAPI integration tests for native background vision & global OS control."""
from __future__ import annotations

import os
import sys
import tempfile
from pathlib import Path

os.environ["REI_TEST"] = "1"
os.environ["REI_TOKEN"] = "test-vision-token"
os.environ["REI_DISABLE_CAMERA"] = "1"

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import numpy as np
from fastapi import FastAPI
from fastapi.testclient import TestClient

from devices.api import router
from rei import face_store
from rei.os_input import OsInputController, VK_CONTROL, VK_ESCAPE, VK_SHIFT, VK_TAB, map_normalized_coords
from rei.vision_service import (
    OneEuroFilter,
    VisionService,
    classify_hand,
    crop_face_112,
    eye_aspect_ratio,
    face_box_from_landmarks,
)


def _base_hand() -> list[dict]:
    # Wrist at bottom center (0.5, 0.8), MCP 9 at (0.5, 0.55)
    pts = [{"x": 0.5, "y": 0.8, "z": 0.0} for _ in range(21)]
    pts[9] = {"x": 0.5, "y": 0.55, "z": 0.0}
    # Default curled fingers (tips closer to wrist than PIPs)
    for mcp, pip, tip in ((1, 2, 4), (5, 6, 8), (9, 10, 12), (13, 14, 16), (17, 18, 20)):
        pts[mcp] = {"x": 0.5, "y": 0.65, "z": 0.0}
        pts[pip] = {"x": 0.5, "y": 0.52, "z": 0.0}
        pts[tip] = {"x": 0.5, "y": 0.62, "z": 0.0}
    pts[3] = {"x": 0.44, "y": 0.62, "z": 0.0}
    pts[4] = {"x": 0.47, "y": 0.64, "z": 0.0}
    return pts


def _extend(pts: list[dict], finger: str, x: float = 0.5, y: float = 0.25) -> None:
    idx = {"thumb": (3, 4), "index": (6, 8), "middle": (10, 12), "ring": (14, 16), "pinky": (18, 20)}[finger]
    pts[idx[0]] = {"x": x, "y": 0.50, "z": 0.0}
    pts[idx[1]] = {"x": x, "y": y, "z": 0.0}


def _fake_face(ear_gap: float = 0.06, cx: float = 0.5, cy: float = 0.5) -> list[dict]:
    pts = [{"x": cx, "y": cy, "z": 0.0} for _ in range(468)]
    pts[1] = {"x": cx, "y": cy, "z": 0.0}
    # bounding extremes
    pts[10] = {"x": cx - 0.12, "y": cy - 0.16, "z": 0.0}
    pts[152] = {"x": cx + 0.12, "y": cy + 0.16, "z": 0.0}
    # Left eye [33, 160, 158, 133, 153, 144]
    pts[33] = {"x": cx - 0.08, "y": cy - 0.03, "z": 0.0}
    pts[133] = {"x": cx - 0.02, "y": cy - 0.03, "z": 0.0}
    pts[160] = {"x": cx - 0.06, "y": cy - 0.03 - ear_gap / 2, "z": 0.0}
    pts[158] = {"x": cx - 0.04, "y": cy - 0.03 - ear_gap / 2, "z": 0.0}
    pts[153] = {"x": cx - 0.04, "y": cy - 0.03 + ear_gap / 2, "z": 0.0}
    pts[144] = {"x": cx - 0.06, "y": cy - 0.03 + ear_gap / 2, "z": 0.0}
    # Right eye [362, 385, 387, 263, 373, 380]
    pts[362] = {"x": cx + 0.02, "y": cy - 0.03, "z": 0.0}
    pts[263] = {"x": cx + 0.08, "y": cy - 0.03, "z": 0.0}
    pts[385] = {"x": cx + 0.04, "y": cy - 0.03 - ear_gap / 2, "z": 0.0}
    pts[387] = {"x": cx + 0.06, "y": cy - 0.03 - ear_gap / 2, "z": 0.0}
    pts[373] = {"x": cx + 0.06, "y": cy - 0.03 + ear_gap / 2, "z": 0.0}
    pts[380] = {"x": cx + 0.04, "y": cy - 0.03 + ear_gap / 2, "z": 0.0}
    return pts


def test_pose_classification_and_hysteresis() -> None:
    fist = _base_hand()
    assert classify_hand(fist)["name"] == "fist"

    point = _base_hand()
    _extend(point, "index", x=0.6, y=0.22)
    assert classify_hand(point)["name"] == "point"

    # Relaxed pointing with a slightly loose/half-curled middle finger stays "point"
    point_relaxed = _base_hand()
    _extend(point_relaxed, "index", x=0.55, y=0.20)
    point_relaxed[10] = {"x": 0.50, "y": 0.50, "z": 0.0}
    point_relaxed[12] = {"x": 0.50, "y": 0.42, "z": 0.0}
    assert classify_hand(point_relaxed)["name"] == "point"

    two = _base_hand()
    _extend(two, "index", x=0.45, y=0.22)
    _extend(two, "middle", x=0.55, y=0.22)
    assert classify_hand(two)["name"] == "two"

    palm = _base_hand()
    for f, xf in (("index", 0.40), ("middle", 0.48), ("ring", 0.56), ("pinky", 0.64)):
        _extend(palm, f, x=xf, y=0.22)
    assert classify_hand(palm)["name"] == "open_palm"

    pinch = _base_hand()
    _extend(pinch, "index", x=0.50, y=0.45)
    pinch[4] = {"x": 0.51, "y": 0.46, "z": 0.0}
    assert classify_hand(pinch, prev_pinch=False)["name"] == "pinch"
    # Slight wobble inside hysteresis band stays pinch
    pinch[4] = {"x": 0.57, "y": 0.46, "z": 0.0}
    assert classify_hand(pinch, prev_pinch=True)["name"] == "pinch"

    # Thumb + middle pinch -> middle_pinch (Right Click) & closer-pinch-wins rule
    mp = _base_hand()
    _extend(mp, "middle", x=0.52, y=0.44)
    mp[4] = {"x": 0.525, "y": 0.45, "z": 0.0}
    assert classify_hand(mp)["name"] == "middle_pinch"
    mp[4] = {"x": 0.585, "y": 0.45, "z": 0.0}
    assert classify_hand(mp, prev_middle_pinch=True)["name"] == "middle_pinch"
    # Both tips near thumb: index closer beats middle cleanly
    _extend(mp, "index", x=0.50, y=0.45)
    mp[4] = {"x": 0.502, "y": 0.45, "z": 0.0}
    assert classify_hand(mp)["name"] == "pinch"

    # Curled index-thumb pinch loop with other fingers down stays pinch (not misclassified as fist)
    pinch_relaxed = _base_hand()
    pinch_relaxed[6] = {"x": 0.52, "y": 0.54, "z": 0.0}
    pinch_relaxed[8] = {"x": 0.52, "y": 0.48, "z": 0.0}
    pinch_relaxed[4] = {"x": 0.525, "y": 0.485, "z": 0.0}
    assert classify_hand(pinch_relaxed)["name"] == "pinch"

    up = _base_hand()
    up[3] = {"x": 0.45, "y": 0.62, "z": 0.0}
    up[4] = {"x": 0.45, "y": 0.30, "z": 0.0}
    assert classify_hand(up)["name"] == "thumbs_up"

    down = _base_hand()
    down[3] = {"x": 0.50, "y": 0.88, "z": 0.0}
    down[4] = {"x": 0.50, "y": 1.08, "z": 0.0}
    assert classify_hand(down)["name"] == "thumb_down"


def test_one_euro_and_os_mapping() -> None:
    f = OneEuroFilter(min_cutoff=1.35, beta=0.25)
    x1, y1, _ = f.apply(0.5, 0.5, 1.0)
    x2, y2, _ = f.apply(0.503, 0.502, 1.016)
    assert abs(x2 - x1) < 0.002  # smooths small micro-jitter

    assert map_normalized_coords(0.0, 0.0, margin=0.08) == (0, 0)
    assert map_normalized_coords(1.0, 1.0, margin=0.08) == (65535, 65535)
    mid = map_normalized_coords(0.5, 0.5, margin=0.08)
    assert abs(mid[0] - 32768) <= 2


def test_face_geometry_and_crop() -> None:
    open_face = _fake_face(ear_gap=0.04)
    closed_face = _fake_face(ear_gap=0.004)
    assert eye_aspect_ratio(open_face) > 0.30
    assert eye_aspect_ratio(closed_face) < 0.15

    box = face_box_from_landmarks(open_face, 640, 480)
    assert box is not None
    x1, y1, x2, y2 = box
    assert 0 <= x1 < x2 <= 640 and 0 <= y1 < y2 <= 480

    rgb = np.zeros((480, 640, 3), dtype=np.uint8)
    crop = crop_face_112(rgb, box)
    assert crop is not None and crop.shape == (112, 112, 3)


def test_global_os_input_and_owner_gate() -> None:
    with tempfile.TemporaryDirectory() as tmp:
        os.environ["REI_FACES_DIR"] = tmp
        face_store.reset()

        ctrl = OsInputController(dry_run=True)
        svc = VisionService(os_input=ctrl)
        svc.cfg["hold_ms"] = 180
        svc._fg_cache = {"title": "Google Chrome", "is_rei": False}
        svc._fg_cache_at = 10_000.0

        # Pointing moves global cursor
        point = _base_hand()
        _extend(point, "index", x=0.62, y=0.35)
        svc.process_landmarks([point], None, now_s=1.0)
        assert any(e["kind"] == "move" for e in ctrl.events)

        # Pinch triggers exactly 1 debounced click
        ctrl.events.clear()
        pinch = _base_hand()
        _extend(pinch, "index", x=0.50, y=0.45)
        pinch[4] = {"x": 0.51, "y": 0.46, "z": 0.0}
        svc.process_landmarks([pinch], None, now_s=1.5)
        svc.process_landmarks([pinch], None, now_s=1.55)
        assert sum(1 for e in ctrl.events if e["kind"] == "click") == 1

        # Right-hand fist acts as Debriyaj (clutch): cursor pauses, zero Esc sent
        ctrl.events.clear()
        fist = _base_hand()
        st_clutch = svc.process_landmarks([fist], None, now_s=2.0, handedness=["Right"])
        assert st_clutch["clutch_active"] is True
        assert not any(e["kind"] == "hotkey" and e["vks"] == [VK_ESCAPE] for e in ctrl.events)
        assert not any(e["kind"] == "move" for e in ctrl.events)
        last_locked = st_clutch["pointer"]
        # Re-open point at different camera X after repositioning hand keeps pointer anchored (no snap back)
        point_recenter = _base_hand()
        _extend(point_recenter, "index", x=0.32, y=0.35)
        st_resumed = svc.process_landmarks([point_recenter], None, now_s=2.1, handedness=["Right"])
        assert st_resumed["clutch_active"] is False
        assert abs(st_resumed["pointer"]["x"] - last_locked["x"]) < 0.02

        # Two-hand commands: Right points while Left triggers left click, right click, double click, and drag
        palm_idle = _base_hand()
        for f, xf in (("index", 0.40), ("middle", 0.48), ("ring", 0.56), ("pinky", 0.64)):
            _extend(palm_idle, f, x=xf, y=0.22)
        svc.process_landmarks([point, palm_idle], None, now_s=2.30, handedness=["Right", "Left"])
        svc.process_landmarks([point, palm_idle], None, now_s=2.35, handedness=["Right", "Left"])

        # Left Thumb + Middle -> Right Click
        ctrl.events.clear()
        mp_left = _base_hand()
        _extend(mp_left, "middle", x=0.52, y=0.44)
        mp_left[4] = {"x": 0.525, "y": 0.45, "z": 0.0}
        svc.process_landmarks([point, mp_left], None, now_s=2.45, handedness=["Right", "Left"])
        svc.process_landmarks([point, mp_left], None, now_s=2.50, handedness=["Right", "Left"])
        assert sum(1 for e in ctrl.events if e["kind"] == "click" and e["button"] == "right") == 1

        # Left Fist -> Double Left Click (one-shot on transition)
        ctrl.events.clear()
        svc.process_landmarks([point, palm_idle], None, now_s=2.60, handedness=["Right", "Left"])
        svc.process_landmarks([point, palm_idle], None, now_s=2.65, handedness=["Right", "Left"])
        left_fist = _base_hand()
        svc.process_landmarks([point, left_fist], None, now_s=2.75, handedness=["Right", "Left"])
        svc.process_landmarks([point, left_fist], None, now_s=2.82, handedness=["Right", "Left"])
        svc.process_landmarks([point, left_fist], None, now_s=2.90, handedness=["Right", "Left"])
        assert sum(1 for e in ctrl.events if e["kind"] == "double_click" and e["button"] == "left") == 1

        # Left Thumb + Index quick pinch -> Left Click on release; long hold -> drag down/up
        ctrl.events.clear()
        svc.process_landmarks([point, palm_idle], None, now_s=3.00, handedness=["Right", "Left"])
        svc.process_landmarks([point, palm_idle], None, now_s=3.05, handedness=["Right", "Left"])
        svc.process_landmarks([point, pinch], None, now_s=3.15, handedness=["Right", "Left"])
        svc.process_landmarks([point, pinch], None, now_s=3.20, handedness=["Right", "Left"])
        svc.process_landmarks([point, palm_idle], None, now_s=3.26, handedness=["Right", "Left"])
        svc.process_landmarks([point, palm_idle], None, now_s=3.31, handedness=["Right", "Left"])
        assert sum(1 for e in ctrl.events if e["kind"] == "click" and e["button"] == "left") == 1

        # Long hold Left pinch triggers drag down, then palm releases drag up
        ctrl.events.clear()
        svc.process_landmarks([point, pinch], None, now_s=3.50, handedness=["Right", "Left"])
        svc.process_landmarks([point, pinch], None, now_s=3.55, handedness=["Right", "Left"])
        st_drag = svc.process_landmarks([point, pinch], None, now_s=3.90, handedness=["Right", "Left"])
        assert st_drag["left_dragging"] is True
        assert any(e["kind"] == "down" and e["button"] == "left" for e in ctrl.events)
        svc.process_landmarks([point, palm_idle], None, now_s=3.96, handedness=["Right", "Left"])
        st_rel = svc.process_landmarks([point, palm_idle], None, now_s=4.02, handedness=["Right", "Left"])
        assert st_rel["left_dragging"] is False
        assert any(e["kind"] == "up" and e["button"] == "left" for e in ctrl.events)

        # Two-hand skeleton preview renders cleanly into JPEG bytes
        blank = np.zeros((240, 320, 3), dtype=np.uint8)
        svc._render_preview(blank, [point, mp_left], None, frame_bgr=blank)
        assert svc.get_preview_jpeg() and len(svc.get_preview_jpeg()) > 500

        # Two fingers swipe right switches tabs externally (Ctrl+Tab)
        ctrl.events.clear()
        two_a = _base_hand()
        _extend(two_a, "index", x=0.30, y=0.22)
        _extend(two_a, "middle", x=0.36, y=0.22)
        svc.process_landmarks([two_a], None, now_s=4.50)
        two_b = _base_hand()
        _extend(two_b, "index", x=0.72, y=0.22)
        _extend(two_b, "middle", x=0.78, y=0.22)
        svc.process_landmarks([two_b], None, now_s=4.65)
        assert any(e["kind"] == "hotkey" and e["vks"] == [VK_CONTROL, VK_TAB] for e in ctrl.events)

        # Enroll owner, verify absent/unknown blocks non-estop OS control when owner_only=True
        samples = [{"x": 0.4 + 0.02 * (i % 5), "y": 0.5, "ear": 0.08 if i == 5 else 0.31} for i in range(20)]
        vecs = [[1.0] + [0.0] * 511 for _ in range(20)]
        enr = face_store.enroll(vecs, samples, name="Osman")
        assert enr["ok"] is True
        face_store.observe(None)  # absent
        ctrl.events.clear()
        svc.process_landmarks([point], None, now_s=5.5)
        assert ctrl.events == []


def test_vision_api_routes() -> None:
    app = FastAPI()
    app.include_router(router)
    client = TestClient(app)
    hdrs = {"X-Rei-Token": "test-vision-token"}

    r = client.get("/rei/vision/status", headers=hdrs)
    assert r.status_code == 200
    j = r.json()
    assert j["ok"] is True and j["native"] is True

    r_cfg = client.post("/rei/vision/config", headers=hdrs, json={"os_control": False, "fps": 45})
    assert r_cfg.status_code == 200
    assert r_cfg.json()["os_control"] is False and r_cfg.json()["target_fps"] == 45

    r_mute = client.post("/rei/vision/mute", headers=hdrs)
    assert r_mute.status_code == 200 and r_mute.json()["muted"] is True

    r_enr = client.get("/rei/vision/enroll/status", headers=hdrs)
    assert r_enr.status_code == 200 and r_enr.json()["total"] == 20


def test_single_hand_fallback_and_os_block_status() -> None:
    with tempfile.TemporaryDirectory() as tmp:
        os.environ["REI_FACES_DIR"] = tmp
        face_store.reset()

        ctrl = OsInputController(dry_run=True)
        svc = VisionService(os_input=ctrl)
        svc._fg_cache = {"title": "Google Chrome", "is_rei": False}
        svc._fg_cache_at = 10_000.0

        # Single hand mislabeled as opposite handedness still steers OS cursor
        point = _base_hand()
        _extend(point, "index", x=0.64, y=0.34)
        st = svc.process_landmarks([point], None, now_s=1.0, handedness=["Left"])
        assert st["pointer"] is not None
        assert st["right_pose"] == "point"
        assert any(e["kind"] == "move" for e in ctrl.events)

        # Simulated SendInput failure propagates into status()
        ctrl.last_send_ok = False
        ctrl.last_error = 5
        st_blocked = svc.status()
        assert st_blocked["os_input_blocked"] is True
        assert st_blocked["os_input_error"] == 5


if __name__ == "__main__":
    test_pose_classification_and_hysteresis()
    test_one_euro_and_os_mapping()
    test_face_geometry_and_crop()
    test_global_os_input_and_owner_gate()
    test_vision_api_routes()
    test_single_hand_fallback_and_os_block_status()
    print("ok   all native vision service tests passed")
