"""Source-checkout launcher. Never installs packages or downloads models."""
import importlib.util
import os
from pathlib import Path
import subprocess
import sys


def desktop_root() -> Path:
    return Path(__file__).resolve().parents[1] / "desktop"


def readiness() -> dict:
    required = ("PySide6", "numpy", "httpx", "requests", "psutil", "speech_recognition",
                "pyaudio", "openai", "pyautogui", "pygetwindow", "edge_tts", "win32crypt")
    missing = [name for name in required if importlib.util.find_spec(name) is None]
    return {"platform": sys.platform, "source_present": (desktop_root() / "Main.py").is_file(),
            "missing_modules": missing, "ready_for_startup_check": sys.platform == "win32" and not missing,
            "note": "Kurulum yapılmaz. Bu liste tam bağımlılık veya donanım doğrulaması değildir."}


def launch() -> int:
    if sys.platform != "win32":
        raise RuntimeError("Masaüstü uygulaması Windows 11 gerektirir")
    if readiness()["missing_modules"]:
        raise RuntimeError("Masaüstü bağımlılıkları eksik. Kurulum yapılmadı; desktop --check ile inceleyin.")
    root = desktop_root()
    env = dict(os.environ)
    env["PYTHONPATH"] = os.pathsep.join((str(root.parent), str(root)))
    env["PYTHONUTF8"] = "1"
    return subprocess.call([sys.executable, str(root / "Main.py")], cwd=root, env=env, shell=False)
