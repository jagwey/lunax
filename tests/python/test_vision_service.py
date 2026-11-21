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
    classify_action_hand,
    classify_hand,
    crop_face_112,
    eye_aspect_ratio,
    face_box_from_landmarks,
    hand_near_face,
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

    # Left-hand dedicated action vocabulary (OK pinch, V right-click, Fist double-click, Open ready)
    ok_left = _base_hand()
    _extend(ok_left, "middle", x=0.46, y=0.22)
    _extend(ok_left, "ring", x=0.40, y=0.24)
    _extend(ok_left, "pinky", x=0.34, y=0.28)
    ok_left[6] = {"x": 0.52, "y": 0.50, "z": 0.0}
    ok_left[8] = {"x": 0.54, "y": 0.46, "z": 0.0}
    ok_left[4] = {"x": 0.545, "y": 0.465, "z": 0.0}
    assert classify_action_hand(ok_left)["name"] == "pinch"

    v_left = _base_hand()
    _extend(v_left, "index", x=0.58, y=0.22)
    _extend(v_left, "middle", x=0.48, y=0.22)
    assert classify_action_hand(v_left)["name"] == "vsign"

    fist_touch = _base_hand()
    fist_touch[4] = dict(fist_touch[8])  # thumb resting directly over folded index must STILL be fist!
    assert classify_action_hand(fist_touch)["name"] == "fist"
    assert classify_action_hand(palm)["name"] == "open"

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


def test_spider_pose_grabs_moves_and_drops_window() -> None:
    spider = _base_hand()
    _extend(spider, "index", x=0.45, y=0.30)
    _extend(spider, "pinky", x=0.58, y=0.32)
    assert classify_hand(spider)["name"] == "spider"

    with tempfile.TemporaryDirectory() as tmp:
        os.environ["REI_FACES_DIR"] = tmp
        face_store.reset()
        svc = VisionService(os_input=OsInputController(dry_run=True))
        svc._fg_cache = {"title": "Notepad", "is_rei": False}
        svc._fg_cache_at = 10_000.0
        web = svc._web
        assert web.dry_run

        svc.process_landmarks([spider], None, now_s=1.00, handedness=["Right"])
        assert not web.active  # 120ms hold before grabbing
        st = svc.process_landmarks([spider], None, now_s=1.15, handedness=["Right"])
        assert web.active and st["window_grab"] and web.events[0]["kind"] == "grab"

        moved = _base_hand()
        _extend(moved, "index", x=0.30, y=0.30)
        _extend(moved, "pinky", x=0.43, y=0.32)
        for i in range(4):
            svc.process_landmarks([moved], None, now_s=1.20 + i * 0.03, handedness=["Right"])
        assert any(e["kind"] == "move" and e["dx"] != 0 for e in web.events)

        svc.process_landmarks([], None, now_s=1.35)  # one lost frame keeps the grab
        assert web.active
        svc.process_landmarks([], None, now_s=1.50)
        assert not web.active and web.events[-1]["kind"] == "release"


def test_hand_at_face_fires_no_gesture() -> None:
    spider = _base_hand()  # palm center ~ (0.5, 0.66)
    _extend(spider, "index", x=0.45, y=0.30)
    _extend(spider, "pinky", x=0.58, y=0.32)
    chin_zone = (0.35, 0.30, 0.65, 0.62)  # palm sits just under the chin
    far_zone = (0.05, 0.00, 0.25, 0.20)
    assert hand_near_face(spider, chin_zone)
    assert not hand_near_face(spider, far_zone)
    assert not hand_near_face(spider, None)

    with tempfile.TemporaryDirectory() as tmp:
        os.environ["REI_FACES_DIR"] = tmp
        face_store.reset()
        svc = VisionService(os_input=OsInputController(dry_run=True))
        svc._fg_cache = {"title": "Notepad", "is_rei": False}
        svc._fg_cache_at = 10_000.0

        svc._face_zone, svc._face_zone_at = chin_zone, 1.0
        for i in range(10):
            st = svc.process_landmarks([spider], None, now_s=1.0 + i * 0.04, handedness=["Right"])
        assert not svc._web.active and st["hand_count"] == 0
        assert svc._metrics["face_guard_blocked"] == 1

        svc._face_zone, svc._face_zone_at = far_zone, 1.40  # hand moved away from the face
        svc.process_landmarks([spider], None, now_s=1.45, handedness=["Right"])
        svc.process_landmarks([spider], None, now_s=1.60, handedness=["Right"])
        assert not svc._web.active  # still in the 0.35s cool-down
        for i in range(6):
            svc.process_landmarks([spider], None, now_s=1.80 + i * 0.04, handedness=["Right"])
        assert svc._web.active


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

        # Two-hand mode: right-hand pinch does NOT click accidentally; switching to one-hand triggers 1 click
        ctrl.events.clear()
        pinch = _base_hand()
        _extend(pinch, "index", x=0.50, y=0.45)
        pinch[4] = {"x": 0.51, "y": 0.46, "z": 0.0}
        svc.process_landmarks([pinch], None, now_s=1.40, handedness=["Right"])
        svc.process_landmarks([pinch], None, now_s=1.45, handedness=["Right"])
        assert sum(1 for e in ctrl.events if e["kind"] == "click") == 0

        ctrl.events.clear()
        svc.update_config({"two_hand_mode": False})
        svc.process_landmarks([point], None, now_s=1.48, handedness=["Right"])
        svc.process_landmarks([pinch], None, now_s=1.52, handedness=["Right"])
        svc.process_landmarks([pinch], None, now_s=1.57, handedness=["Right"])
        assert sum(1 for e in ctrl.events if e["kind"] == "click") == 1
        svc.update_config({"two_hand_mode": True})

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

        # Two-hand commands: Right points while Left triggers V-sign right-click, fist double-click, OK pinch click & drag
        palm_idle = _base_hand()
        for f, xf in (("index", 0.40), ("middle", 0.48), ("ring", 0.56), ("pinky", 0.64)):
            _extend(palm_idle, f, x=xf, y=0.22)
        svc.process_landmarks([point, palm_idle], None, now_s=2.20, handedness=["Right", "Left"])
        svc.process_landmarks([point, palm_idle], None, now_s=2.36, handedness=["Right", "Left"])
        svc.process_landmarks([point, palm_idle], None, now_s=2.42, handedness=["Right", "Left"])

        # Left V sign (index + middle up) -> Right Click (needs ~150ms steady hold)
        ctrl.events.clear()
        v_left = _base_hand()
        _extend(v_left, "index", x=0.42, y=0.22)
        _extend(v_left, "middle", x=0.34, y=0.22)
        for t in (2.50, 2.55, 2.60, 2.66):
            st_v = svc.process_landmarks([point, v_left], None, now_s=t, handedness=["Right", "Left"])
        assert st_v["left_pose"] == "left_v", st_v
        assert sum(1 for e in ctrl.events if e["kind"] == "click" and e["button"] == "right") == 1

        # Re-arm cleanly with open palm -> Left Fist -> Double Left Click (one-shot)
        ctrl.events.clear()
        svc.process_landmarks([point, palm_idle], None, now_s=2.80, handedness=["Right", "Left"])
        svc.process_landmarks([point, palm_idle], None, now_s=2.85, handedness=["Right", "Left"])
        left_fist = _base_hand()
        for t in (3.00, 3.06, 3.12, 3.18):
            st_f = svc.process_landmarks([point, left_fist], None, now_s=t, handedness=["Right", "Left"])
        assert st_f["left_pose"] == "left_fist", st_f
        assert sum(1 for e in ctrl.events if e["kind"] == "double_click" and e["button"] == "left") == 1

        # Opening from fist through partial OK shape must NOT misfire a stray click; true open re-arms
        ctrl.events.clear()
        ok_left = _base_hand()
        _extend(ok_left, "middle", x=0.46, y=0.22)
        _extend(ok_left, "ring", x=0.40, y=0.24)
        _extend(ok_left, "pinky", x=0.34, y=0.28)
        ok_left[6] = {"x": 0.52, "y": 0.50, "z": 0.0}
        ok_left[8] = {"x": 0.54, "y": 0.46, "z": 0.0}
        ok_left[4] = {"x": 0.545, "y": 0.465, "z": 0.0}
        svc.process_landmarks([point, ok_left], None, now_s=3.24, handedness=["Right", "Left"])
        svc.process_landmarks([point, ok_left], None, now_s=3.30, handedness=["Right", "Left"])
        assert sum(1 for e in ctrl.events if e["kind"] == "click") == 0

        # Left OK pinch (after open palm) -> Left Click on release; long hold -> drag down/up
        ctrl.events.clear()
        svc.process_landmarks([point, palm_idle], None, now_s=3.70, handedness=["Right", "Left"])
        svc.process_landmarks([point, palm_idle], None, now_s=3.75, handedness=["Right", "Left"])
        for t in (3.85, 3.90, 3.95):
            svc.process_landmarks([point, ok_left], None, now_s=t, handedness=["Right", "Left"])
        svc.process_landmarks([point, palm_idle], None, now_s=4.00, handedness=["Right", "Left"])
        svc.process_landmarks([point, palm_idle], None, now_s=4.05, handedness=["Right", "Left"])
        assert sum(1 for e in ctrl.events if e["kind"] == "click" and e["button"] == "left") == 1

        # Long hold Left OK pinch triggers drag down, brief drop <0.2s preserves drag, open palm releases drag up
        ctrl.events.clear()
        svc.process_landmarks([point, ok_left], None, now_s=4.25, handedness=["Right", "Left"])
        svc.process_landmarks([point, ok_left], None, now_s=4.30, handedness=["Right", "Left"])
        svc.process_landmarks([point, ok_left], None, now_s=4.35, handedness=["Right", "Left"])
        st_drag = svc.process_landmarks([point, ok_left], None, now_s=4.65, handedness=["Right", "Left"])
        assert st_drag["left_dragging"] is True
        assert any(e["kind"] == "down" and e["button"] == "left" for e in ctrl.events)
        st_drop = svc.process_landmarks([point], None, now_s=4.72, handedness=["Right"])
        assert st_drop["left_dragging"] is True  # brief 70ms occlusion must not cancel active drag
        svc.process_landmarks([point, palm_idle], None, now_s=4.78, handedness=["Right", "Left"])
        st_rel = svc.process_landmarks([point, palm_idle], None, now_s=4.84, handedness=["Right", "Left"])
        assert st_rel["left_dragging"] is False
        assert any(e["kind"] == "up" and e["button"] == "left" for e in ctrl.events)

        # Two-hand skeleton preview renders cleanly into JPEG bytes for both OK pinch & V sign
        blank = np.zeros((240, 320, 3), dtype=np.uint8)
        svc._render_preview(blank, [point, v_left], None, frame_bgr=blank)
        assert svc.get_preview_jpeg() and len(svc.get_preview_jpeg()) > 500

        # Two fingers swipe right switches tabs externally (Ctrl+Tab)
        ctrl.events.clear()
        two_a = _base_hand()
        _extend(two_a, "index", x=0.30, y=0.22)
        _extend(two_a, "middle", x=0.36, y=0.22)
        svc.process_landmarks([two_a], None, now_s=5.20, handedness=["Right"])
        two_b = _base_hand()
        _extend(two_b, "index", x=0.72, y=0.22)
        _extend(two_b, "middle", x=0.78, y=0.22)
        svc.process_landmarks([two_b], None, now_s=5.35, handedness=["Right"])
        assert any(e["kind"] == "hotkey" and e["vks"] == [VK_CONTROL, VK_TAB] for e in ctrl.events)

        # Enroll owner, verify absent/unknown blocks non-estop OS control when owner_only=True
        samples = [{"x": 0.4 + 0.02 * (i % 5), "y": 0.5, "ear": 0.08 if i == 5 else 0.31} for i in range(20)]
        vecs = [[1.0] + [0.0] * 511 for _ in range(20)]
        enr = face_store.enroll(vecs, samples, name="Osman")
        assert enr["ok"] is True
        face_store.observe(None)  # absent
        ctrl.events.clear()
        svc.process_landmarks([point], None, now_s=6.2, handedness=["Right"])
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

        # Critical invariant: in Two-Hand mode (default), Left hand ALONE NEVER moves the cursor!
        point_left = _base_hand()
        _extend(point_left, "index", x=0.32, y=0.34)
        st_left = svc.process_landmarks([point_left], None, now_s=1.0, handedness=["Left"], handedness_scores=[0.95])
        assert st_left["pointer"] is None, st_left
        assert not any(e["kind"] == "move" for e in ctrl.events), ctrl.events

        # In One-Hand mode (two_hand_mode=False), any single hand steers OS cursor cleanly
        svc.update_config({"two_hand_mode": False})
        point = _base_hand()
        _extend(point, "index", x=0.64, y=0.34)
        st = svc.process_landmarks([point], None, now_s=1.2, handedness=["Left"], handedness_scores=[0.95])
        assert st["pointer"] is not None
        assert st["right_pose"] == "point"
        assert any(e["kind"] == "move" for e in ctrl.events)

        # Simulated SendInput failure propagates into status()
        ctrl.last_send_ok = False
        ctrl.last_error = 5
        st_blocked = svc.status()
        assert st_blocked["os_input_blocked"] is True
        assert st_blocked["os_input_error"] == 5


def test_anti_false_triggers_scale_and_tracking() -> None:
    """Verify distant-hand pinch scaling, anti-swap tracking, zero cursor rebound, and keyboard guards."""
    with tempfile.TemporaryDirectory() as tmp:
        os.environ["REI_FACES_DIR"] = tmp
        face_store.reset()

        # 1. Distant small hand (palm_scale=0.08): loose gap (0.05, pinch_norm=0.625) must NOT trigger pinch
        small = _base_hand()
        small[0] = {"x": 0.50, "y": 0.60, "z": 0.0}
        small[5] = {"x": 0.48, "y": 0.54, "z": 0.0}
        small[9] = {"x": 0.50, "y": 0.52, "z": 0.0}
        small[17] = {"x": 0.53, "y": 0.54, "z": 0.0}
        small[6] = {"x": 0.48, "y": 0.49, "z": 0.0}
        small[8] = {"x": 0.48, "y": 0.44, "z": 0.0}
        small[4] = {"x": 0.43, "y": 0.46, "z": 0.0}  # dist(4,8)=0.054 -> 0.675 * palm_scale (must NOT pinch!)
        res_small = classify_hand(small)
        assert res_small["name"] == "point", res_small

        # Only close contact (<= 0.30 * palm_scale, i.e. <= 0.024) registers real pinch at desk range
        small[4] = {"x": 0.47, "y": 0.45, "z": 0.0}  # dist(4,8)=0.014 -> 0.175 * palm_scale
        assert classify_hand(small)["name"] == "pinch"

        # 2. Zero cursor overshoot rebound after stopping fast movement
        ctrl = OsInputController(dry_run=True)
        svc = VisionService(os_input=ctrl)
        svc._fg_cache = {"title": "Visual Studio Code", "is_rei": False}
        svc._fg_cache_at = 10_000.0
        p1 = _base_hand(); _extend(p1, "index", x=0.40, y=0.40)
        p2 = _base_hand(); _extend(p2, "index", x=0.65, y=0.40)
        svc.process_landmarks([p1], None, now_s=1.0, handedness=["Right"])
        st_move = svc.process_landmarks([p2], None, now_s=1.02, handedness=["Right"])
        x_at_stop = st_move["pointer"]["x"]
        st_hold = svc.process_landmarks([p2], None, now_s=1.04, handedness=["Right"])
        # Filter converges forward smoothly without swinging backward below initial step
        assert st_hold["pointer"]["x"] >= x_at_stop - 0.001

        # 3. No accidental Ctrl+Tab on slow two-finger drift or vertical scrolling
        ctrl.events.clear()
        two_s1 = _base_hand(); _extend(two_s1, "index", x=0.45, y=0.30); _extend(two_s1, "middle", x=0.51, y=0.30)
        two_s2 = _base_hand(); _extend(two_s2, "index", x=0.55, y=0.30); _extend(two_s2, "middle", x=0.61, y=0.30)
        svc.process_landmarks([two_s1], None, now_s=2.00, handedness=["Right"])
        svc.process_landmarks([two_s2], None, now_s=2.25, handedness=["Right"])  # slow drift dx=0.10
        assert not any(e["kind"] == "hotkey" for e in ctrl.events)

        # 4. Transient single-frame pinch noise never fires click; 250ms thumbs_up never fires VK_RETURN
        ctrl.events.clear()
        svc.process_landmarks([small], None, now_s=3.00, handedness=["Right"])  # 1 noisy frame only
        up = _base_hand()
        up[3] = {"x": 0.45, "y": 0.62, "z": 0.0}
        up[4] = {"x": 0.45, "y": 0.30, "z": 0.0}
        svc.process_landmarks([up], None, now_s=3.10, handedness=["Right"])
        svc.process_landmarks([up], None, now_s=3.35, handedness=["Right"])
        assert not any(e["kind"] in ("click", "double_click", "hotkey") for e in ctrl.events)

        # 5. Track continuity prevents 1-frame handedness swap when both hands are active
        right_h = _base_hand(); _extend(right_h, "index", x=0.72, y=0.35); right_h[0] = {"x": 0.72, "y": 0.78, "z": 0.0}
        left_h = _base_hand(); left_h[0] = {"x": 0.25, "y": 0.78, "z": 0.0}
        for f, xf in (("index", 0.18), ("middle", 0.23), ("ring", 0.28), ("pinky", 0.33)):
            _extend(left_h, f, x=xf, y=0.30)
        svc.process_landmarks([right_h, left_h], None, now_s=4.00, handedness=["Right", "Left"], handedness_scores=[0.95, 0.95])
        # Next frame: low-confidence flipped labels + swapped list order -> continuity keeps true slots!
        st_cont = svc.process_landmarks([left_h, right_h], None, now_s=4.05, handedness=["Right", "Left"], handedness_scores=[0.60, 0.60])
        assert st_cont["right_pose"] == "point" and st_cont["left_pose"] == "left_ready", st_cont

        # 6. Sole hand momentary mislabel as Left fist safely clutches instead of firing random double-click
        ctrl.events.clear()
        sole_r = _base_hand(); sole_r[0] = {"x": 0.68, "y": 0.78, "z": 0.0}
        svc.process_landmarks([sole_r], None, now_s=6.00, handedness=["Left"], handedness_scores=[0.65])
        assert not any(e["kind"] == "double_click" for e in ctrl.events)

        # 7. os_shortcuts=False disables Ctrl+Tab & Enter while keeping mouse cursor/clicks active
        ctrl.events.clear()
        svc.update_config({"os_shortcuts": False})
        t_a = _base_hand(); _extend(t_a, "index", x=0.25, y=0.22); _extend(t_a, "middle", x=0.31, y=0.22)
        t_b = _base_hand(); _extend(t_b, "index", x=0.72, y=0.22); _extend(t_b, "middle", x=0.78, y=0.22)
        svc.process_landmarks([t_a], None, now_s=7.00, handedness=["Right"])
        svc.process_landmarks([t_b], None, now_s=7.15, handedness=["Right"])
        assert not any(e["kind"] == "hotkey" for e in ctrl.events)

        # 8. Sole Left hand moving near center even shortly after Right hand left stays Action-only (never steers cursor)
        ctrl.events.clear()
        svc.process_landmarks([p1], None, now_s=8.00, handedness=["Right"], handedness_scores=[0.95])
        left_solo = _base_hand(); left_solo[0] = {"x": 0.42, "y": 0.78, "z": 0.0}
        _extend(left_solo, "index", x=0.40, y=0.28)
        ctrl.events.clear()
        st_solo_l = svc.process_landmarks([left_solo], None, now_s=8.25, handedness=["Left"], handedness_scores=[0.90])
        assert st_solo_l["pointer"] is None, st_solo_l
        assert not any(e["kind"] == "move" for e in ctrl.events)

        # 9. Left hand alone can STILL click at current cursor position without moving the cursor
        ctrl.events.clear()
        palm_l = _base_hand(); palm_l[0] = {"x": 0.30, "y": 0.78, "z": 0.0}
        for f, xf in (("index", 0.20), ("middle", 0.26), ("ring", 0.32), ("pinky", 0.38)):
            _extend(palm_l, f, x=xf, y=0.22)
        v_l = _base_hand(); v_l[0] = {"x": 0.30, "y": 0.78, "z": 0.0}
        _extend(v_l, "index", x=0.26, y=0.22)
        _extend(v_l, "middle", x=0.34, y=0.22)
        svc.process_landmarks([palm_l], None, now_s=9.00, handedness=["Left"], handedness_scores=[0.95])
        svc.process_landmarks([palm_l], None, now_s=9.15, handedness=["Left"], handedness_scores=[0.95])
        svc.process_landmarks([palm_l], None, now_s=9.21, handedness=["Left"], handedness_scores=[0.95])
        for t in (9.30, 9.36, 9.42, 9.48):
            svc.process_landmarks([v_l], None, now_s=t, handedness=["Left"], handedness_scores=[0.95])
        assert sum(1 for e in ctrl.events if e["kind"] == "click" and e["button"] == "right") == 1
        assert not any(e["kind"] == "move" for e in ctrl.events)


if __name__ == "__main__":
    test_pose_classification_and_hysteresis()
    test_one_euro_and_os_mapping()
    test_face_geometry_and_crop()
    test_global_os_input_and_owner_gate()
    test_vision_api_routes()
    test_single_hand_fallback_and_os_block_status()
    test_anti_false_triggers_scale_and_tracking()
    print("ok   all native vision service tests passed")
