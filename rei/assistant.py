"""Small personal hooks: briefing, the dev phrase, phone readout, low power, wake spotting."""
from __future__ import annotations

import re
import shutil


def low_power_profile(enabled: bool) -> dict:
    if enabled:
        return {"fps": 8, "face_fps": 1, "whisper_model": "base", "delegate": "CPU",
                "camera_width": 320, "wake": "vosk"}
    return {"fps": 15, "face_fps": 2, "whisper_model": "small", "delegate": "CPU",
            "camera_width": 640, "wake": "vosk"}


def briefing(part: str, name: str = "Jagwey") -> str:
    if part == "morning":
        return f"Günaydın {name}. Takvim ve bekleyen işler hazır."
    if part == "evening":
        return f"İyi akşamlar {name}. Günün kısa özeti hazır."
    return ""


def dev_action(text: str) -> dict | None:
    raw = str(text or "").lower()
    if "son pr" in raw or "son pull" in raw:
        if not shutil.which("gh"):
            return {"ok": False, "speech": "gh kurulu değil", "cmd": ["gh", "pr", "view"]}
        return {"ok": True, "speech": "Son pull request", "cmd": ["gh", "pr", "view"]}
    return None


def notification_lines(dumpsys: str, limit: int = 5) -> list[str]:
    text = str(dumpsys or "")
    found = re.findall(r"android\.title=String \((.*?)\)", text)
    if not found:
        found = re.findall(r"tickerText=(.+)", text)
    out = []
    for line in found:
        clean = line.strip()
        if clean and clean not in out:
            out.append(clean)
        if len(out) >= limit:
            break
    return out


def readout(dumpsys: str, name: str = "Jagwey") -> str:
    lines = notification_lines(dumpsys)
    if not lines:
        return f"{name}, yeni bildirim yok."
    return f"{name}, " + "; ".join(lines)


def wake_from_text(text: str) -> bool:
    return bool(re.search(r"(?:^|[\s,!.?])(?:lunax|lunaks|luneks|lüneks|lunex|luniks|lunaz|luna\s*x|luna\s*ks|rei)(?:$|[\s,!.?])", str(text or ""), re.I))
