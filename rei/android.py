"""ADB control for the phone plugged into this PC (USB or Wi-Fi), plus scrcpy."""
from __future__ import annotations

import os
import re
import shutil
import subprocess
from pathlib import Path

_PACKAGE_RE = re.compile(r"^[A-Za-z0-9_.]+$")
_SHELL_META_RE = re.compile(r"[;&|$`()<>\\\"'\r\n]")


def validate_package(package: str) -> str:
    """Strictly validate an Android package identifier before passing to adb shell."""
    pkg = str(package or "").strip()
    if not pkg or not _PACKAGE_RE.fullmatch(pkg):
        raise ValueError(f"invalid android package name: {package!r}")
    return pkg


def sanitize_adb_text(text: str) -> str:
    """Validate and encode text for `adb shell input text`, rejecting shell metacharacters."""
    raw = str(text or "")
    if _SHELL_META_RE.search(raw):
        raise ValueError("unsafe shell metacharacters in text input")
    return raw.replace(" ", "%s")


def adb_argv(serial: str | None, args: list[str]) -> list[str]:
    cmd = ["adb"]
    if serial:
        cmd += ["-s", str(serial)]
    cmd += list(args)
    return cmd


def connect_argv(host: str) -> list[str]:
    target = host if ":" in host else host + ":5555"
    return ["adb", "connect", target]


def install_argv(serial: str | None, apk: str) -> list[str]:
    return adb_argv(serial, ["install", "-r", apk])


def uninstall_argv(serial: str | None, package: str) -> list[str]:
    pkg = validate_package(package)
    return adb_argv(serial, ["uninstall", pkg])


def tap_argv(serial: str | None, x: int, y: int) -> list[str]:
    return adb_argv(serial, ["shell", "input", "tap", str(int(x)), str(int(y))])


def swipe_argv(serial: str | None, x1: int, y1: int, x2: int, y2: int, ms: int = 300) -> list[str]:
    return adb_argv(serial, ["shell", "input", "swipe", str(x1), str(y1), str(x2), str(y2), str(ms)])


def text_argv(serial: str | None, text: str) -> list[str]:
    safe = sanitize_adb_text(text)
    return adb_argv(serial, ["shell", "input", "text", safe])


def launch_argv(serial: str | None, package: str) -> list[str]:
    pkg = validate_package(package)
    return adb_argv(serial, ["shell", "monkey", "-p", pkg, "-c", "android.intent.category.LAUNCHER", "1"])


def notifications_argv(serial: str | None) -> list[str]:
    return adb_argv(serial, ["shell", "dumpsys", "notification", "--noredact"])


def info_argv(serial: str | None) -> list[str]:
    script = "getprop ro.product.model; getprop ro.build.version.release; getprop ro.serialno"
    return adb_argv(serial, ["shell", script])


def push_argv(serial: str | None, src: str, dest: str) -> list[str]:
    return adb_argv(serial, ["push", src, dest])


def pull_argv(serial: str | None, src: str, dest: str) -> list[str]:
    return adb_argv(serial, ["pull", src, dest])


def screenshot_argv(serial: str | None) -> list[str]:
    return adb_argv(serial, ["exec-out", "screencap", "-p"])


def reverse_argv(serial: str | None, port: int = 7777) -> list[str]:
    p = int(port or 7777)
    return adb_argv(serial, ["reverse", f"tcp:{p}", f"tcp:{p}"])


def _default_runner(cmd, capture_output=True, text=True, timeout=60, shell=False):
    if cmd and cmd[0] == "adb":
        tool = which_adb()
        if not tool:
            return subprocess.CompletedProcess(cmd, 127, "", "ADB bulunamadı. Android platform-tools kurulmalı.")
        cmd = [tool, *cmd[1:]]
    try:
        return subprocess.run(cmd, capture_output=capture_output, text=text, timeout=timeout, shell=shell,
                              creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    except subprocess.TimeoutExpired:
        return subprocess.CompletedProcess(cmd, 124, "", "Telefon yanıt vermedi. USB bağlantısını ve telefon iznini kontrol et.")


def _done(proc, op: str, extra: dict | None = None) -> dict:
    code = int(getattr(proc, "returncode", 1) if proc is not None else 1)
    out = {
        "ok": code == 0,
        "op": op,
        "code": code,
        "stdout": getattr(proc, "stdout", "") or "",
        "stderr": getattr(proc, "stderr", "") or "",
    }
    if extra:
        out.update(extra)
    return out


def dispatch(args: dict | None, runner=None) -> dict:
    args = dict(args or {})
    op = str(args.get("op") or "devices").strip()
    serial = str(args.get("serial") or "") or None
    run = runner or _default_runner
    if op == "devices":
        return _done(run(["adb", "devices", "-l"], capture_output=True, text=True, timeout=20, shell=False), "devices")
    if op == "connect":
        host = str(args.get("host") or "")
        if not host:
            return {"ok": False, "op": "connect", "error": "missing host"}
        return _done(run(connect_argv(host), capture_output=True, text=True, timeout=20, shell=False), "connect")
    if op == "reverse":
        port = int(args.get("port") or 7777)
        return _done(run(reverse_argv(serial, port), capture_output=True, text=True, timeout=10, shell=False), "reverse", {"port": port})
    if op == "info":
        return _done(run(info_argv(serial), capture_output=True, text=True, timeout=20, shell=False), "info")
    if op == "tap":
        return _done(run(tap_argv(serial, int(args.get("x") or 0), int(args.get("y") or 0)),
                         capture_output=True, text=True, timeout=20, shell=False), "tap")
    if op == "swipe":
        cmd = swipe_argv(serial, int(args.get("x1") or 0), int(args.get("y1") or 0),
                         int(args.get("x2") or 0), int(args.get("y2") or 0), int(args.get("ms") or 300))
        return _done(run(cmd, capture_output=True, text=True, timeout=20, shell=False), "swipe")
    if op == "text":
        try:
            argv = text_argv(serial, str(args.get("text") or ""))
        except ValueError as exc:
            return {"ok": False, "op": "text", "error": str(exc)}
        return _done(run(argv, capture_output=True, text=True, timeout=20, shell=False), "text")
    if op == "launch":
        package = str(args.get("package") or "")
        if not package:
            return {"ok": False, "op": "launch", "error": "missing package"}
        try:
            argv = launch_argv(serial, package)
        except ValueError as exc:
            return {"ok": False, "op": "launch", "error": str(exc)}
        return _done(run(argv, capture_output=True, text=True, timeout=20, shell=False), "launch")
    if op == "notifications":
        return _done(run(notifications_argv(serial), capture_output=True, text=True, timeout=30, shell=False), "notifications")
    if op == "push":
        return _done(run(push_argv(serial, str(args.get("src") or ""), str(args.get("dest") or "")),
                         capture_output=True, text=True, timeout=120, shell=False), "push")
    if op == "pull":
        return _done(run(pull_argv(serial, str(args.get("src") or ""), str(args.get("dest") or "")),
                         capture_output=True, text=True, timeout=120, shell=False), "pull")
    if op == "install":
        apk = str(args.get("apk") or "")
        if not apk:
            return {"ok": False, "op": "install", "error": "missing apk"}
        return _done(run(install_argv(serial, apk), capture_output=True, text=True, timeout=180, shell=False), "install")
    if op == "uninstall":
        package = str(args.get("package") or "")
        if not package:
            return {"ok": False, "op": "uninstall", "error": "missing package"}
        try:
            argv = uninstall_argv(serial, package)
        except ValueError as exc:
            return {"ok": False, "op": "uninstall", "error": str(exc)}
        return _done(run(argv, capture_output=True, text=True, timeout=60, shell=False), "uninstall")
    if op == "screenshot":
        dest = str(args.get("path") or (Path.home() / ".lunax" / "shots" / "phone.png"))
        Path(dest).parent.mkdir(parents=True, exist_ok=True)
        if runner is not None and runner is not _default_runner:
            proc = run(screenshot_argv(serial), capture_output=True, text=False, timeout=30, shell=False)
            data = getattr(proc, "stdout", b"") or b""
            if isinstance(data, str):
                data = data.encode("utf-8")
            Path(dest).write_bytes(data)
            out = _done(proc, "screenshot", {"path": dest})
            return out
        proc = _default_runner(screenshot_argv(serial), capture_output=True, text=False, timeout=30)
        Path(dest).write_bytes(proc.stdout or b"")
        return {"ok": proc.returncode == 0 and bool(proc.stdout), "op": "screenshot", "path": dest,
                "code": proc.returncode, "stderr": (proc.stderr or b"").decode("utf-8", "replace")}
    if op == "scrcpy":
        tool = shutil.which("scrcpy")
        if not tool:
            return {"ok": False, "op": "scrcpy", "error": "scrcpy is not installed"}
        cmd = [tool] if not serial else [tool, "-s", serial]
        if runner is not None and runner is not _default_runner:
            proc = run(cmd, capture_output=True, text=True, timeout=5, shell=False)
            return _done(proc, "scrcpy")
        subprocess.Popen(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        return {"ok": True, "op": "scrcpy", "started": True}
    return {"ok": False, "error": "unknown phone op", "op": op}


def which_adb() -> str:
    found = shutil.which("adb")
    if found:
        return found
    appdata = os.environ.get("APPDATA", "")
    localappdata = os.environ.get("LOCALAPPDATA", str(Path.home()))
    roots = [
        os.environ.get("ANDROID_SDK_ROOT"),
        os.environ.get("ANDROID_HOME"),
        str(Path(localappdata) / "Android" / "Sdk"),
        r"C:\Program Files (x86)\Android\android-sdk",
        r"C:\Program Files\Android\android-sdk",
        str(Path(appdata) / "lunax" / "connections") if appdata else "",
        str(Path(appdata) / "rei" / "connections") if appdata else "",
    ]
    exe = "adb.exe" if os.name == "nt" else "adb"
    for root in roots:
        if not root:
            continue
        base = Path(root)
        for candidate in (base / "platform-tools" / exe, base / exe):
            if candidate.is_file():
                return str(candidate)
    return ""
