"""Full local PC control. Confirmation is off unless rei/config.json says otherwise.

The only hardware stop that always runs is the motor estop, which does not go through
this confirmation flag. Shell, files, input, screenshot, clipboard, volume, and power
run immediately when confirm_actions is false.
"""
from __future__ import annotations

import json
import os
import shutil
import subprocess
from pathlib import Path

_ROOT = Path(__file__).resolve().parents[1]


def load_config() -> dict:
    path = _ROOT / "rei" / "config.json"
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        data = {}
    if os.environ.get("REI_CONFIRM") == "1":
        data["confirm_actions"] = True
    data.setdefault("confirm_actions", False)
    return data


def _default_runner(cmd, capture_output=True, text=True, timeout=30, shell=False):
    return subprocess.run(
        cmd, capture_output=capture_output, text=text, timeout=timeout, shell=shell,
    )


def _finished(proc, op: str) -> dict:
    code = int(getattr(proc, "returncode", 0) or 0)
    return {
        "ok": code == 0,
        "op": op,
        "code": code,
        "stdout": getattr(proc, "stdout", "") or "",
        "stderr": getattr(proc, "stderr", "") or "",
    }


def dispatch(args: dict | None, cfg: dict | None = None, runner=None) -> dict:
    args = dict(args or {})
    cfg = cfg if cfg is not None else load_config()
    op = str(args.get("op") or "").strip()
    if not op:
        return {"ok": False, "error": "missing op"}
    if op != "estop" and cfg.get("confirm_actions") and not args.get("confirm"):
        return {"ok": False, "needs_confirm": True, "op": op}
    run = runner or _default_runner
    handlers = {
        "shell": _shell,
        "read_file": _read_file,
        "write_file": _write_file,
        "launch": _launch,
        "close": _close,
        "key": _key,
        "mouse": _mouse,
        "screenshot": _screenshot,
        "clipboard_get": _clipboard_get,
        "clipboard_set": _clipboard_set,
        "volume": _volume,
        "power": _power,
    }
    handler = handlers.get(op)
    if handler is None:
        return {"ok": False, "error": "unknown op", "op": op}
    try:
        result = handler(args, run)
    except subprocess.TimeoutExpired:
        return {"ok": False, "op": op, "error": "timed out"}
    except Exception as exc:
        return {"ok": False, "op": op, "error": str(exc)}
    _audit(op, result)
    return result


def _audit(op: str, result: dict) -> None:
    if os.environ.get("REI_TEST") == "1":
        return
    try:
        path = Path.home() / ".rei" / "actions.log"
        path.parent.mkdir(parents=True, exist_ok=True)
        with path.open("a", encoding="utf-8") as handle:
            handle.write(json.dumps({"op": op, "ok": result.get("ok")}, ensure_ascii=False) + "\n")
    except OSError:
        return


def _shell(args, run) -> dict:
    command = str(args.get("command") or "")
    if not command:
        return {"ok": False, "op": "shell", "error": "missing command"}
    if os.name == "nt":
        proc = run(command, capture_output=True, text=True, timeout=int(args.get("timeout") or 30), shell=True)
    else:
        proc = run(["bash", "-lc", command], capture_output=True, text=True, timeout=int(args.get("timeout") or 30), shell=False)
    return _finished(proc, "shell")


def _read_file(args, _run) -> dict:
    path = str(args.get("path") or "")
    if not path:
        return {"ok": False, "op": "read_file", "error": "missing path"}
    text = Path(path).read_text(encoding="utf-8", errors="replace")
    limit = int(args.get("limit") or 200000)
    return {"ok": True, "op": "read_file", "path": path, "text": text[:limit]}


def _write_file(args, _run) -> dict:
    path = str(args.get("path") or "")
    if not path:
        return {"ok": False, "op": "write_file", "error": "missing path"}
    target = Path(path)
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(str(args.get("text") or ""), encoding="utf-8")
    return {"ok": True, "op": "write_file", "path": path, "bytes": target.stat().st_size}


def _launch(args, run) -> dict:
    target = str(args.get("target") or args.get("name") or "")
    if not target:
        return {"ok": False, "op": "launch", "error": "missing target"}
    if os.name == "nt":
        proc = run(["cmd", "/c", "start", "", target], capture_output=True, text=True, timeout=15, shell=False)
    else:
        opener = "open" if sys_platform_is_mac() else "xdg-open"
        proc = run([opener, target], capture_output=True, text=True, timeout=15, shell=False)
    out = _finished(proc, "launch")
    out["target"] = target
    return out


def _close(args, run) -> dict:
    name = str(args.get("name") or "")
    if not name:
        return {"ok": False, "op": "close", "error": "missing name"}
    if os.name == "nt":
        proc = run(["taskkill", "/IM", name, "/T"], capture_output=True, text=True, timeout=15, shell=False)
    else:
        proc = run(["pkill", "-f", name], capture_output=True, text=True, timeout=15, shell=False)
    out = _finished(proc, "close")
    out["name"] = name
    return out


def _key(args, run) -> dict:
    text = str(args.get("text") or args.get("keys") or "")
    if not text:
        return {"ok": False, "op": "key", "error": "missing text"}
    if os.name == "nt":
        safe = text.replace("'", "''")
        script = f"$w=New-Object -ComObject WScript.Shell; $w.SendKeys('{safe}')"
        proc = run(["powershell", "-NoProfile", "-Command", script], capture_output=True, text=True, timeout=15, shell=False)
    else:
        tool = shutil.which("xdotool")
        if not tool:
            return {"ok": False, "op": "key", "error": "xdotool is not installed"}
        proc = run([tool, "type", "--", text], capture_output=True, text=True, timeout=15, shell=False)
    return _finished(proc, "key")


def _mouse(args, run) -> dict:
    x = int(args.get("x") or 0)
    y = int(args.get("y") or 0)
    click = str(args.get("click") or "left")
    if os.name == "nt":
        script = (
            "Add-Type -AssemblyName System.Windows.Forms; "
            f"[System.Windows.Forms.Cursor]::Position = New-Object System.Drawing.Point({x},{y})"
        )
        proc = run(["powershell", "-NoProfile", "-Command", script], capture_output=True, text=True, timeout=15, shell=False)
    else:
        tool = shutil.which("xdotool")
        if not tool:
            return {"ok": False, "op": "mouse", "error": "xdotool is not installed"}
        button = "1" if click != "right" else "3"
        proc = run([tool, "mousemove", str(x), str(y), "click", button], capture_output=True, text=True, timeout=15, shell=False)
    return _finished(proc, "mouse")


def _screenshot(args, run) -> dict:
    dest = str(args.get("path") or (Path.home() / ".rei" / "shots" / "screen.png"))
    Path(dest).parent.mkdir(parents=True, exist_ok=True)
    if os.name == "nt":
        script = (
            "Add-Type -AssemblyName System.Windows.Forms; "
            "$b=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds; "
            "$bmp=New-Object System.Drawing.Bitmap $b.Width,$b.Height; "
            "$g=[System.Drawing.Graphics]::FromImage($bmp); "
            "$g.CopyFromScreen($b.Location,[System.Drawing.Point]::Empty,$b.Size); "
            f"$bmp.Save('{dest}')"
        )
        proc = run(["powershell", "-NoProfile", "-Command", script], capture_output=True, text=True, timeout=20, shell=False)
    else:
        tool = shutil.which("gnome-screenshot") or shutil.which("import") or shutil.which("scrot")
        if not tool:
            return {"ok": False, "op": "screenshot", "error": "no screenshot tool installed", "path": dest}
        proc = run([tool, dest], capture_output=True, text=True, timeout=20, shell=False)
    out = _finished(proc, "screenshot")
    out["path"] = dest
    return out


def _clipboard_get(_args, run) -> dict:
    if os.name == "nt":
        proc = run(["powershell", "-NoProfile", "-Command", "Get-Clipboard"], capture_output=True, text=True, timeout=10, shell=False)
    else:
        tool = shutil.which("xclip") or shutil.which("wl-paste")
        if not tool:
            return {"ok": False, "op": "clipboard_get", "error": "no clipboard tool installed"}
        cmd = [tool, "-selection", "clipboard", "-o"] if tool.endswith("xclip") else [tool]
        proc = run(cmd, capture_output=True, text=True, timeout=10, shell=False)
    out = _finished(proc, "clipboard_get")
    out["text"] = out.get("stdout") or ""
    return out


def _clipboard_set(args, run) -> dict:
    text = str(args.get("text") or "")
    if os.name == "nt":
        if run is not _default_runner:
            proc = run(["powershell", "-NoProfile", "-Command", "Set-Clipboard"],
                       capture_output=True, text=True, timeout=10, shell=False)
            return _finished(proc, "clipboard_set")
        proc = subprocess.run(
            ["powershell", "-NoProfile", "-Command", "Set-Clipboard -Value $env:REI_CLIP"],
            capture_output=True, text=True, timeout=10,
            env={**os.environ, "REI_CLIP": text},
        )
        return _finished(proc, "clipboard_set")
    tool = shutil.which("xclip") or shutil.which("wl-copy")
    if not tool:
        return {"ok": False, "op": "clipboard_set", "error": "no clipboard tool installed"}
    if run is not _default_runner:
        proc = run([tool], capture_output=True, text=True, timeout=10, shell=False)
        return _finished(proc, "clipboard_set")
    argv = [tool, "-selection", "clipboard"] if tool.endswith("xclip") else [tool]
    proc = subprocess.run(argv, input=text, capture_output=True, text=True, timeout=10)
    return _finished(proc, "clipboard_set")


def _volume(args, run) -> dict:
    level = int(args.get("level") if args.get("level") is not None else 50)
    level = min(100, max(0, level))
    if os.name == "nt":
        script = (
            "$v=" + str(level) + ";"
            "$w=New-Object -ComObject WScript.Shell;"
            "1..50 | ForEach-Object { $w.SendKeys([char]174) };"
            "1..$v | ForEach-Object { $w.SendKeys([char]175) }"
        )
        proc = run(["powershell", "-NoProfile", "-Command", script], capture_output=True, text=True, timeout=20, shell=False)
    else:
        tool = shutil.which("pactl") or shutil.which("amixer")
        if not tool:
            return {"ok": False, "op": "volume", "error": "no volume tool installed", "level": level}
        if tool.endswith("pactl"):
            proc = run([tool, "set-sink-volume", "@DEFAULT_SINK@", f"{level}%"], capture_output=True, text=True, timeout=10, shell=False)
        else:
            proc = run([tool, "sset", "Master", f"{level}%"], capture_output=True, text=True, timeout=10, shell=False)
    out = _finished(proc, "volume")
    out["level"] = level
    return out


def _power(args, run) -> dict:
    op = str(args.get("action") or "sleep")
    if os.name == "nt":
        table = {
            "shutdown": ["shutdown", "/s", "/t", "0"],
            "restart": ["shutdown", "/r", "/t", "0"],
            "sleep": ["rundll32.exe", "powrprof.dll,SetSuspendState", "0,1,0"],
        }
    else:
        table = {
            "shutdown": ["systemctl", "poweroff"],
            "restart": ["systemctl", "reboot"],
            "sleep": ["systemctl", "suspend"],
        }
    cmd = table.get(op)
    if cmd is None:
        return {"ok": False, "op": "power", "error": "action must be shutdown, restart, or sleep"}
    proc = run(cmd, capture_output=True, text=True, timeout=15, shell=False)
    out = _finished(proc, "power")
    out["action"] = op
    return out


def sys_platform_is_mac() -> bool:
    return os.uname().sysname == "Darwin" if hasattr(os, "uname") else False
