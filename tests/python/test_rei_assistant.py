"""Briefing, dev phrase, phone readout, low power, and Turkish-first whisper hook."""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))

from rei.assistant import briefing, dev_action, low_power_profile, notification_lines, readout, wake_from_text

_fails = []


def check(name, cond, extra=""):
    print(("ok   " if cond else "FAIL ") + name + (("  [" + extra + "]") if extra and not cond else ""))
    if not cond:
        _fails.append(name)


check("morning briefing names Jagwey", "Jagwey" in briefing("morning") and briefing("morning").startswith("Günaydın"))
check("evening briefing", briefing("evening").startswith("İyi akşamlar"))
check("unknown part is empty", briefing("noon") == "")
dev = dev_action("Rei, son PR")
check("dev phrase builds a gh command", dev and dev["cmd"][:3] == ["gh", "pr", "view"], str(dev))
check("other speech is not a dev command", dev_action("merhaba") is None)
dump = "android.title=String (Ali)\nandroid.title=String (Banka)\ntickerText=ignored"
check("notification titles are read", notification_lines(dump) == ["Ali", "Banka"])
check("readout is a sentence", readout(dump).startswith("Jagwey, Ali"))
check("empty inbox", "yok" in readout(""))
check("wake word in text", wake_from_text("hey rei"))
check("low power drops fps and model", low_power_profile(True)["fps"] == 8 and low_power_profile(True)["whisper_model"] == "base")
check("full profile is 15 fps", low_power_profile(False)["fps"] == 15)
worker = (ROOT / "server" / "offline_ear" / "worker.py").read_text(encoding="utf-8")
check("whisper tries CUDA int8 then CPU", 'device="cuda"' in worker and 'compute_type="int8"' in worker and 'language=lang or "tr"' in worker)
body = (ROOT / "server" / "main.py").read_text(encoding="utf-8")
start = body.index("async def _load_community_announcements")
chunk = body[start:start + 900]
check("announcements are not fetched", "httpx" not in chunk and "raw.githubusercontent.com" not in chunk)

print()
if _fails:
    print(len(_fails), "FAIL")
    sys.exit(1)
print("rei assistant: briefing, dev, phone, low power, whisper")
