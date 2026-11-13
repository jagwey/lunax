"""Offline wake word. Text from a local recognizer, or Vosk if that model is installed.

openWakeWord training is not run here. Vosk is the offline spotter: put a small
Turkish or English model in devices/models/vosk-small and install the vosk package.
Until then, local speech text is matched for the word Rei.
"""
from __future__ import annotations

from pathlib import Path

from rei.assistant import wake_from_text

ROOT = Path(__file__).resolve().parents[1]
MODEL = ROOT / "devices" / "models" / "vosk-small"


def status() -> dict:
    try:
        import vosk  # noqa: F401
        installed = True
    except Exception:
        installed = False
    return {"engine": "vosk", "installed": installed, "model": str(MODEL), "model_present": MODEL.is_dir()}


def hear_text(text: str) -> dict:
    return {"wake": wake_from_text(text), "engine": "text"}
