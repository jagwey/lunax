"""Rei devices, safety gate, phone argv, and the release picker.

    python tests/run.py rei_devices
"""
import os
import sys
from pathlib import Path

os.environ["REI_TEST"] = "1"
os.environ["REI_TOKEN"] = "test-token"
os.environ.pop("REI_AUTO_UPDATE", None)
os.environ.pop("REI_EXPOSE_PUBLIC", None)

_fails = []


def check(name, cond, extra=""):
    print(("ok   " if cond else "FAIL ") + name + (("  [" + str(extra) + "]") if extra and not cond else ""))
    if not cond:
        _fails.append(name)


ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "server"))

from devices.mocks import MockArc, MockRobot  # noqa: E402
from devices.reactor_policy import frame, on_silence  # noqa: E402
from devices.state_bus import BUS  # noqa: E402
from rei.android import install_argv, tap_argv  # noqa: E402
from rei.guard import client_allowed, token_ok  # noqa: E402
from rei.metrics import judge  # noqa: E402
from rei.pc import dispatch  # noqa: E402
from rei.updater import pick  # noqa: E402
from rei.wakeword import estop_ready, phrase_flags  # noqa: E402

calls = []


def runner(cmd, capture_output=True, text=True, timeout=30, shell=False):
    calls.append(list(cmd) if isinstance(cmd, (list, tuple)) else cmd)
    class Proc:
        returncode = 0
        stdout = "ok"
        stderr = ""
    return Proc()


check("public IP blocked", client_allowed("8.8.8.8") is False)
check("LAN allowed", client_allowed("192.168.1.20") is True)
check("loopback allowed", client_allowed("127.0.0.1") is True)
check("token matches", token_ok({"x-rei-token": "test-token"}))
check("token rejects", token_ok({"x-rei-token": "nope"}) is False)

blocked = dispatch({"op": "shell", "command": "echo hi"}, cfg={"confirm_actions": True}, runner=runner)
check("confirm holds the shell", blocked.get("needs_confirm") is True and not calls)
ran = dispatch({"op": "shell", "command": "echo hi"}, cfg={"confirm_actions": False}, runner=runner)
check("shell runs when confirm is off", ran.get("ok") is True and calls)

check("adb install -r", install_argv("SERIAL", "rei.apk") == ["adb", "-s", "SERIAL", "install", "-r", "rei.apk"])
check("adb tap", tap_argv(None, 10, 20)[-3:] == ["tap", "10", "20"])

arc = MockArc("mock-arc")
robot = MockRobot("mock-robot")
arc.connect()
robot.connect()
BUS.subscribe(arc.on_event)
BUS.subscribe(robot.on_event)
snap = BUS.publish(state="listening", privacy={"camera": True, "mic": True, "hard_mute": False})
check("mock arc saw the bus", any(e.get("state") == "listening" for e in arc.seen))
check("mock robot saw the bus", any(e.get("state") == "listening" for e in robot.seen))
painted = frame(snap)
check("live camera forces the privacy color", painted["color"] == "#ff2a2a" and painted["privacy_live"] is True)
check("silence falls back to idle", on_silence(0, 4) == "idle")
check("fresh link stays", on_silence(10, 11) is None)
arc.note_silence(arc.last_heard + 5)
check("reactor driver idles on silence", arc.last["mode"] == "idle")

estop = robot.send_command("estop", {})
check("fist stop centers servos", estop["ok"] and robot.pose["pan"] == 90 and robot.stopped)

flags = phrase_flags("Rei dur motorlar")
check("rei dur is the estop phrase", flags["estop_phrase"] is True)
check("estop needs the fist too", estop_ready("fist") is True)
check("open palm is not estop", estop_ready("open_palm") is False)

chosen = pick([
    {"tag_name": "android-v1.2.0", "assets": [{"name": "rei.apk", "browser_download_url": "https://example/rei.apk"}]},
    {"tag_name": "android-v1.1.0", "assets": [{"name": "old.apk", "browser_download_url": "https://example/old.apk"}]},
    {"tag_name": "v3.1.0", "assets": [{"name": "Rei-Setup.exe", "browser_download_url": "https://example/rei.exe"}]},
    {"tag_name": "v2.0.1", "assets": [{"name": "old.exe", "browser_download_url": "https://example/old.exe"}]},
], android_current=(1, 0, 0), windows_current=(3, 0, 0))
check("newer android apk wins", chosen["android"]["tag"] == "android-v1.2.0" and chosen["android"]["apk"].endswith(".apk"))
check("newer windows tag wins", chosen["windows"]["tag"] == "v3.1.0")

check("latency under 150 is ok", judge(40)["ok"] is True)
check("latency at 150 is late", judge(150)["ok"] is False)

ino = (ROOT / "firmware" / "arc_reactor" / "arc_reactor.ino").read_text(encoding="utf-8")
check("firmware idles when the link is quiet", "idle();" in ino and "SILENCE_MS" in ino)
robot_src = (ROOT / "firmware" / "desk_robot" / "desk_robot.ino").read_text(encoding="utf-8")
check("desk sketch centers on stop", "center();" in robot_src and "PCA9685" in robot_src or "PWMServoDriver" in robot_src)

print()
if _fails:
    print(f"{len(_fails)} FAIL: {', '.join(_fails)}")
    sys.exit(1)
print("rei devices: bus, privacy color, estop, adb, updates")
