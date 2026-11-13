"""Watch jagwey/rei-releases.

android-v*  -> download the APK and `adb install -r` on the connected phone.
v*          -> the Windows build. REI.bat turns the check on with REI_AUTO_UPDATE=1.
Tests never start the background thread.
"""
from __future__ import annotations

import json
import os
import re
import threading
import urllib.request
from pathlib import Path

ANDROID_RE = re.compile(r"^android-v(\d+)\.(\d+)\.(\d+)$")
WINDOWS_RE = re.compile(r"^v(\d+)\.(\d+)\.(\d+)$")
REPO = "jagwey/rei-releases"


def _tuple(match: re.Match | None):
    if not match:
        return None
    return tuple(int(x) for x in match.groups())


def parse_version(tag: str):
    tag = str(tag or "")
    android = _tuple(ANDROID_RE.match(tag))
    if android:
        return "android", android
    windows = _tuple(WINDOWS_RE.match(tag))
    if windows:
        return "windows", windows
    return "", None


def _asset(release: dict, suffix: str) -> str:
    for asset in release.get("assets") or []:
        name = str(asset.get("name") or "")
        url = str(asset.get("browser_download_url") or "")
        if name.lower().endswith(suffix) and url:
            return url
    return ""


def pick(releases: list, android_current=(0, 0, 0), windows_current=(0, 0, 0)) -> dict:
    best_a = None
    best_w = None
    for release in releases or []:
        kind, ver = parse_version(release.get("tag_name") or "")
        if kind == "android" and ver and ver > tuple(android_current):
            if best_a is None or ver > best_a["version"]:
                best_a = {"tag": release.get("tag_name"), "version": ver, "apk": _asset(release, ".apk")}
        elif kind == "windows" and ver and ver > tuple(windows_current):
            if best_w is None or ver > best_w["version"]:
                url = _asset(release, ".exe") or _asset(release, ".zip")
                best_w = {"tag": release.get("tag_name"), "version": ver, "url": url}
    return {"android": best_a, "windows": best_w}


def read_local_version(root: Path | None = None) -> tuple:
    root = root or Path(__file__).resolve().parents[1]
    text = (root / "VERSION").read_text(encoding="utf-8").strip()
    parts = text.split(".")
    return tuple(int(p) for p in parts[:3])


def download(url: str, dest: Path) -> Path:
    dest.parent.mkdir(parents=True, exist_ok=True)
    urllib.request.urlretrieve(url, dest)
    return dest


def apply_android(apk: Path, serial: str | None = None, runner=None) -> dict:
    from rei.android import dispatch
    return dispatch({"op": "install", "apk": str(apk), "serial": serial or ""}, runner=runner)


def maybe_start(fetch=None, on_android=None, on_windows=None) -> bool:
    if os.environ.get("REI_AUTO_UPDATE") != "1":
        return False
    if os.environ.get("REI_TEST") == "1":
        return False

    def _loop():
        try:
            payload = fetch() if fetch else _github()
            chosen = pick(payload, windows_current=read_local_version())
            state = Path.home() / ".rei" / "update-state.json"
            seen = {}
            if state.is_file():
                try:
                    seen = json.loads(state.read_text(encoding="utf-8"))
                except ValueError:
                    seen = {}
            android = chosen.get("android")
            if android and android.get("apk") and seen.get("android") != android["tag"]:
                dest = Path.home() / ".rei" / "apk" / (android["tag"] + ".apk")
                download(android["apk"], dest)
                result = on_android(dest) if on_android else apply_android(dest)
                if result.get("ok"):
                    seen["android"] = android["tag"]
            windows = chosen.get("windows")
            if windows and windows.get("url") and seen.get("windows") != windows["tag"]:
                suffix = ".exe" if windows["url"].lower().endswith(".exe") else ".zip"
                dest = Path.home() / ".rei" / "windows" / (windows["tag"] + suffix)
                download(windows["url"], dest)
                if on_windows:
                    on_windows(dest)
                seen["windows"] = windows["tag"]
            state.parent.mkdir(parents=True, exist_ok=True)
            state.write_text(json.dumps(seen), encoding="utf-8")
        except Exception:
            return

    threading.Thread(target=_loop, name="rei-update", daemon=True).start()
    return True


def _github() -> list:
    req = urllib.request.Request(
        f"https://api.github.com/repos/{REPO}/releases",
        headers={"Accept": "application/vnd.github+json", "User-Agent": "rei"},
    )
    with urllib.request.urlopen(req, timeout=20) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    return data if isinstance(data, list) else []
