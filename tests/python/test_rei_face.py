"""Owner face match, liveness, encrypted gallery, and the command gate.

    python tests/python/test_rei_face.py
"""
import json
import os
import sys
import tempfile
from pathlib import Path

os.environ["REI_TEST"] = "1"
os.environ["REI_TOKEN"] = "test-token"
os.environ["REI_FACES_DIR"] = tempfile.mkdtemp(prefix="rei-faces-")

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))

from devices.reactor_policy import frame  # noqa: E402
from rei.face_match import (  # noqa: E402
    command_allowed, identify, liveness_ok, look_target, normalize,
)
from rei.face_store import enroll, gallery, observe, reset, status  # noqa: E402

_fails = []


def check(name, cond, extra=""):
    print(("ok   " if cond else "FAIL ") + name + (("  [" + str(extra) + "]") if extra and not cond else ""))
    if not cond:
        _fails.append(name)


def owner_vec():
    base = [0.0] * 8
    base[0] = 1.0
    return base


def other_vec():
    base = [0.0] * 8
    base[1] = 1.0
    return base


def live_samples():
    out = []
    for i in range(20):
        ear = 0.12 if i in (5, 6) else 0.31
        out.append({"x": 0.40 + i * 0.004, "y": 0.45 + (i % 3) * 0.004, "ear": ear})
    return out


reset()
same = identify(owner_vec(), [owner_vec()], 0.42)
check("same embedding is the owner", same["identity"] == "owner" and same["score"] > 0.99, same)
other = identify(other_vec(), [owner_vec()], 0.42)
check("orthogonal embedding is unknown", other["identity"] == "unknown" and other["score"] < 0.1, other)
check("empty gallery is not a person", identify(owner_vec(), [], 0.42)["identity"] == "absent")
check("threshold blocks a weak match", identify([0.8, 0.6], [[1, 0]], 0.99)["identity"] == "unknown")

flat = [{"x": 0.5, "y": 0.5, "ear": 0.3} for _ in range(12)]
check("a still photo is not live", liveness_ok(flat)["ok"] is False)
check("blink plus motion is live", liveness_ok(live_samples())["ok"] is True)

saved = enroll([owner_vec() for _ in range(20)], live_samples(), name="Jagwey", keep_images=False)
check("enrollment stores 20 vectors", saved.get("ok") is True and saved.get("count") == 20, saved)
raw = Path(os.environ["REI_FACES_DIR"], "owner.json").read_text(encoding="utf-8")
check("gallery file is not plaintext floats", "0.0, 0.0" not in raw and "Jagwey" in raw)
loaded = gallery()
check("decrypted vector matches", len(loaded) == 20 and abs(normalize(loaded[0])[0] - 1) < 1e-6)

seen = observe(owner_vec(), x=0.4, y=0.3)
check("runtime greets Jagwey", seen["identity"] == "owner" and seen["greet"] == "Jagwey", seen)
again = observe(owner_vec(), x=0.4, y=0.3)
check("greeting does not repeat", again["greet"] == "")
unknown = observe(other_vec(), x=0.2, y=0.2)
check("unknown is logged once", unknown["identity"] == "unknown")
log = (Path(os.environ["REI_FACES_DIR"]) / "events.log").read_text(encoding="utf-8")
check("unknown event has no image", "unknown_person" in log and "jpeg" not in log)

check("shell blocked for unknown", command_allowed("shell", "unknown", True, True) is False)
check("shell allowed for owner", command_allowed("shell", "owner", True, True) is True)
check("estop always allowed", command_allowed("estop", "unknown", True, True) is True)
check("unenrolled machine stays open", command_allowed("shell", "absent", False, True) is True)
check("owner_only off allows unknown", command_allowed("phone", "unknown", True, False) is True)

check("robot prefers the owner face", look_target({"x": 0.2, "y": 0.3}, {"x": 0.9, "y": 0.9}) == {"x": 0.2, "y": 0.3})
check("hand is used when the owner is absent", look_target(None, {"x": 0.7, "y": 0.4})["x"] == 0.7)

painted = frame({"state": "listening", "privacy": {"camera": True, "mic": True, "identity": "unknown"}})
check("unknown face turns the reactor amber", painted["color"] == "#e0a106" and painted["reason"] == "unknown", painted)
owner_paint = frame({"state": "listening", "privacy": {"camera": True, "identity": "owner"}})
check("owner keeps the live-camera color", owner_paint["reason"] == "privacy")

opt = Path(os.environ["REI_FACES_DIR"])
check("opt-in image folder was not created", not (opt / "opt-in").exists())
check("status reports the enrollment", status()["enrolled"] is True and status()["name"] == "Jagwey")

print()
if _fails:
    print(f"{len(_fails)} FAIL")
    sys.exit(1)
print("rei face: threshold, liveness, encrypted gallery, gate")
