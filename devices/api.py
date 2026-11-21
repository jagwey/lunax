"""HTTP and WebSocket surface for Rei devices, the phone, and the PC."""
from __future__ import annotations

import asyncio
import base64
import hashlib
import io
import json
import os
import re
import secrets
import socket
import subprocess
import sys
from pathlib import Path
from urllib.parse import quote

from fastapi import APIRouter, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import JSONResponse, Response, StreamingResponse

from devices import registry
from devices.reactor_policy import frame
from devices.state_bus import BUS
from devices.transports import decode, encode
from rei import android, assistant, face_embed, face_store, guard, metrics, pc, updater, wakeword
from rei.vision_service import VISION

router = APIRouter()


def _ip(request: Request) -> str:
    if request.client is None:
        return "testclient"
    return request.client.host or "testclient"


def _deny(request: Request):
    ip = _ip(request)
    if not guard.client_allowed(ip):
        return JSONResponse({"ok": False, "error": "localhost and LAN only"}, status_code=403)
    if not guard.token_ok(request.headers, request.url.query):
        return JSONResponse({"ok": False, "error": "token required"}, status_code=401)
    return None


def _lan_host() -> str:
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        sock.connect(("192.0.2.1", 9))
        return sock.getsockname()[0]
    except OSError:
        return "127.0.0.1"
    finally:
        sock.close()


def _all_lan_hosts() -> list[str]:
    primary = _lan_host()
    candidates: list[str] = []
    if primary and primary != "127.0.0.1":
        candidates.append(primary)
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            ip = info[4][0]
            if not ip or ip.startswith("127.") or ip.startswith("169.254."):
                continue
            if ip not in candidates:
                candidates.append(ip)
    except OSError:
        pass
    def _rank(ip: str) -> tuple[int, str]:
        if ip == primary:
            return (0, ip)
        if ip.startswith("192.168.") or ip.startswith("10."):
            return (1, ip)
        return (2, ip)
    candidates.sort(key=_rank)
    return candidates or [primary]


def _netsh_tcp_port_allowed(port: int) -> bool:
    """Fast non-admin check via netsh whether an inbound TCP Allow rule covers `port`."""
    try:
        proc = subprocess.run(
            ["netsh", "advfirewall", "firewall", "show", "rule", f"name=Lunax TCP {int(port)}"],
            capture_output=True, text=True, timeout=2.0,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
        out = proc.stdout or ""
        if proc.returncode == 0 and f"{int(port)}" in out and ("Allow" in out or "İzin Ver" in out):
            return True
    except Exception:
        pass
    try:
        proc = subprocess.run(
            ["netsh", "advfirewall", "firewall", "show", "rule", "name=all"],
            capture_output=True, text=True, timeout=3.0,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
        blocks = re.split(r"\r?\n\s*\r?\n", proc.stdout or "")
        port_s = str(int(port))
        for blk in blocks:
            if not re.search(r"Protocol:\s*TCP", blk, re.I):
                continue
            if not re.search(r"Direction:\s*In", blk, re.I):
                continue
            if not re.search(r"Action:\s*(Allow|İzin Ver)", blk, re.I):
                continue
            m = re.search(r"LocalPort:\s*([^\r\n]+)", blk, re.I)
            if not m:
                continue
            ports = [p.strip() for p in m.group(1).split(",")]
            if port_s in ports:
                return True
    except Exception:
        pass
    return False


def _network_diag(port: int = 7777) -> dict:
    """Fast read-only Windows firewall / network-profile check for phone LAN pairing."""
    if os.environ.get("REI_TEST") == "1" or sys.platform != "win32":
        return {"wifi_public": False, "firewall_ok": True, "profiles": [], "firewall_cmd": ""}
    fw_cmd = (
        f"New-NetFirewallRule -DisplayName 'Lunax TCP {int(port)}' "
        f"-Direction Inbound -Protocol TCP -LocalPort {int(port)} -Action Allow -Profile Any"
    )
    ps_script = (
        "$ErrorActionPreference='SilentlyContinue';"
        "$profs=@(Get-NetConnectionProfile | Select-Object Name,NetworkCategory);"
        "@{profiles=$profs} | ConvertTo-Json -Compress"
    )
    profs: list = []
    try:
        proc = subprocess.run(
            ["powershell", "-NoProfile", "-Command", ps_script],
            capture_output=True, text=True, timeout=2.5,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
        raw = (proc.stdout or "").strip()
        data = json.loads(raw) if raw.startswith("{") else {}
        profs = data.get("profiles") or []
    except Exception:
        profs = []
    if isinstance(profs, dict):
        profs = [profs]
    wifi_public = any(str(p.get("NetworkCategory", "")).lower() == "public" for p in profs if isinstance(p, dict))
    firewall_ok = _netsh_tcp_port_allowed(port)
    return {
        "wifi_public": wifi_public,
        "firewall_ok": firewall_ok,
        "profiles": profs,
        "firewall_cmd": fw_cmd,
    }


_COMPANION_JOBS: list[dict] = []


def _pair_pin() -> str:
    digest = hashlib.sha256(("rei-pin:" + guard.token()).encode("utf-8")).digest()
    return "%06d" % (int.from_bytes(digest[:4], "big") % 1000000)


@router.get("/rei/pair")
def rei_pair(request: Request):
    """QR payload for the phone. The dashboard on this PC asks for it."""
    denied = _deny(request)
    if denied:
        return denied
    host = _lan_host()
    hosts = _all_lan_hosts()
    port = request.url.port or 7777
    hosts_param = ("&hosts=" + quote(",".join(hosts[:4]), safe="")) if len(hosts) > 1 else ""
    payload = "rei://pair?host=%s&port=%s&token=%s%s" % (host, port, quote(guard.token(), safe=""), hosts_param)
    try:
        import segno
        buf = io.BytesIO()
        segno.make(payload, error="m").save(buf, kind="svg", scale=6, border=2)
        svg = buf.getvalue().decode("utf-8")
    except Exception:
        svg = ""
    return {
        "ok": True,
        "payload": payload,
        "host": host,
        "hosts": hosts,
        "port": port,
        "code": _pair_pin(),
        "svg": svg,
        "network": _network_diag(port),
    }


@router.post("/rei/firewall")
async def rei_open_firewall(request: Request):
    """Open inbound TCP port for LAN phone companion (Windows UAC elevation if needed)."""
    denied = _deny(request)
    if denied:
        return denied
    if not guard.is_loopback(_ip(request)):
        return JSONResponse({"ok": False, "error": "localhost only"}, status_code=403)
    port = int(request.url.port or os.getenv("REI_PORT", "7777") or 7777)
    if sys.platform != "win32":
        return {"ok": True, "firewall_ok": True, "port": port}
    if _netsh_tcp_port_allowed(port):
        return {"ok": True, "firewall_ok": True, "port": port, "note": "already allowed"}
    flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
    rule_name = f"Lunax TCP {port}"
    # Try direct netsh first (succeeds when already elevated).
    direct = subprocess.run(
        [
            "netsh", "advfirewall", "firewall", "add", "rule",
            f"name={rule_name}", "dir=in", "action=allow", "protocol=TCP",
            f"localport={port}", "profile=any",
        ],
        capture_output=True, text=True, timeout=6, creationflags=flags,
    )
    if direct.returncode == 0 and _netsh_tcp_port_allowed(port):
        return {"ok": True, "firewall_ok": True, "port": port}
    # Prompt user once with UAC elevation so Windows opens TCP 7777 across all Wi-Fi profiles.
    inner = (
        f"netsh advfirewall firewall delete rule name='{rule_name}' | Out-Null; "
        f"netsh advfirewall firewall add rule name='{rule_name}' dir=in action=allow "
        f"protocol=TCP localport={port} profile=any"
    )
    elev = subprocess.run(
        [
            "powershell", "-NoProfile", "-Command",
            f"Start-Process -FilePath powershell -Verb RunAs -Wait -ArgumentList '-NoProfile -WindowStyle Hidden -Command {inner.replace(chr(39), chr(39)*2)}'",
        ],
        capture_output=True, text=True, timeout=45, creationflags=flags,
    )
    ok = _netsh_tcp_port_allowed(port)
    return {
        "ok": ok,
        "firewall_ok": ok,
        "port": port,
        "error": "" if ok else ((elev.stderr or elev.stdout or direct.stderr or "Yönetici izni verilmedi").strip()),
    }


@router.post("/pair")
async def rei_pair_code(request: Request):
    """Exchange the 6-digit pairing PIN shown on the PC dashboard for the companion token."""
    if not guard.client_allowed(_ip(request)):
        return JSONResponse({"ok": False, "error": "localhost and LAN only"}, status_code=403)
    try:
        body = await request.json()
    except Exception:
        body = {}
    code = re.sub(r"\s+", "", str((body or {}).get("code") or ""))
    if not code or not secrets.compare_digest(code, _pair_pin()):
        return JSONResponse({"ok": False, "error": "invalid pairing code"}, status_code=401)
    return {
        "ok": True,
        "token": guard.token(),
        "host": _lan_host(),
        "port": request.url.port or 7777,
    }


@router.get("/rei/health")
def rei_health():
    root = Path(__file__).resolve().parents[1]
    version = (root / "VERSION").read_text(encoding="utf-8").strip()
    return {"ok": True, "name": "Lunax", "version": version}


@router.get("/rei/token")
def rei_token(request: Request):
    ip = _ip(request)
    if not guard.client_allowed(ip):
        return JSONResponse({"ok": False, "error": "localhost and LAN only"}, status_code=403)
    if not guard.is_loopback(ip):
        return JSONResponse({"ok": False, "error": "token is handed to localhost only"}, status_code=403)
    return {"ok": True, "token": guard.token()}


@router.get("/rei/state")
def rei_state(request: Request):
    denied = _deny(request)
    if denied:
        return denied
    snap = BUS.snapshot()
    snap["reactor"] = frame(snap)
    snap["wake"] = wakeword.engine_status()
    return snap


@router.post("/rei/state")
async def rei_state_post(request: Request):
    denied = _deny(request)
    if denied:
        return denied
    body = await request.json()
    snap = BUS.publish(**(body or {}))
    snap["reactor"] = frame(snap)
    return snap


@router.post("/rei/metrics")
async def rei_metrics(request: Request):
    denied = _deny(request)
    if denied:
        return denied
    body = await request.json()
    return metrics.judge(float((body or {}).get("ms") or 0))


@router.get("/rei/metrics")
def rei_metrics_get(request: Request):
    denied = _deny(request)
    if denied:
        return denied
    return {"limit_ms": metrics.LIMIT_MS, "recent": metrics.recent()}


@router.get("/rei/devices")
def rei_devices(request: Request):
    denied = _deny(request)
    if denied:
        return denied
    return {"ok": True, "devices": registry.all_status(), "allowlist": registry.allowlist()}


@router.post("/rei/devices/{device_id}/command")
async def rei_device_command(device_id: str, request: Request):
    denied = _deny(request)
    if denied:
        return denied
    body = await request.json()
    name = str((body or {}).get("command") or "")
    payload = (body or {}).get("payload") or {}
    if name != "estop":
        blocked = face_store.gate("device")
        if blocked:
            return blocked
    return registry.command(device_id, name, payload)


@router.post("/rei/estop")
def rei_estop(request: Request):
    denied = _deny(request)
    if denied:
        return denied
    return registry.estop_all()


@router.post("/rei/focus")
async def rei_focus(request: Request):
    denied = _deny(request)
    if denied:
        return denied
    body = await request.json()
    if (body or {}).get("stop"):
        return BUS.stop_focus()
    return BUS.start_focus(float((body or {}).get("minutes") or 25))


@router.post("/rei/privacy/mute")
def rei_mute(request: Request):
    denied = _deny(request)
    if denied:
        return denied
    VISION.mute()
    return BUS.hard_mute()


@router.post("/rei/wake")
async def rei_wake(request: Request):
    denied = _deny(request)
    if denied:
        return denied
    body = await request.json()
    flags = wakeword.phrase_flags(str((body or {}).get("text") or ""))
    gesture = str((body or {}).get("gesture") or "")
    if wakeword.estop_ready(gesture):
        registry.estop_all()
        flags["estop"] = True
    return flags


@router.get("/rei/wake")
def rei_wake_get(request: Request):
    denied = _deny(request)
    if denied:
        return denied
    return wakeword.engine_status()


@router.post("/rei/pc")
async def rei_pc(request: Request):
    denied = _deny(request)
    if denied:
        return denied
    body = await request.json()
    blocked = face_store.gate(str((body or {}).get("op") or ""))
    if blocked:
        return blocked
    return pc.dispatch(body or {})


@router.post("/rei/phone")
async def rei_phone(request: Request):
    denied = _deny(request)
    if denied:
        return denied
    body = await request.json()
    blocked = face_store.gate("phone")
    if blocked:
        return blocked
    from starlette.concurrency import run_in_threadpool
    return await run_in_threadpool(android.dispatch, body or {})


@router.post("/rei/update/check")
async def rei_update(request: Request):
    denied = _deny(request)
    if denied:
        return denied
    body = {}
    if request.headers.get("content-type", "").startswith("application/json"):
        try:
            body = await request.json()
        except Exception:
            body = {}
    releases = (body or {}).get("releases")
    if releases is None:
        return {"ok": False, "error": "pass releases or run from REI.bat with REI_AUTO_UPDATE=1"}
    chosen = updater.pick(releases, windows_current=updater.read_local_version())
    return {"ok": True, "pick": _public_pick(chosen)}


@router.websocket("/rei/devices/ws")
async def rei_device_ws(socket: WebSocket):
    await socket.accept()
    ip = socket.client.host if socket.client else "testclient"
    query = socket.url.query if socket.url else ""
    if not guard.client_allowed(ip) or not guard.token_ok(socket.headers, query):
        await socket.close(code=1008)
        return
    device_id = ""
    try:
        while True:
            raw = await socket.receive_text()
            msg = decode(raw)
            if msg.get("type") == "hello":
                device_id = str(msg.get("id") or "")
                if device_id not in registry.allowlist():
                    await socket.send_text(encode({"type": "error", "error": "not on the allowlist"}).decode())
                    continue
            snap = BUS.snapshot()
            await socket.send_text(encode(frame(snap)).decode())
    except WebSocketDisconnect:
        return
    except Exception:
        return


@router.get("/rei/assistant/profile")
def rei_profile(request: Request):
    denied = _deny(request)
    if denied:
        return denied
    low = request.query_params.get("low") == "1"
    return assistant.low_power_profile(low)


@router.post("/rei/assistant/hear")
async def rei_hear(request: Request):
    denied = _deny(request)
    if denied:
        return denied
    body = await request.json()
    text = str((body or {}).get("text") or "")
    flags = wakeword.phrase_flags(text)
    dev = assistant.dev_action(text)
    part = "morning" if "günaydın" in text.lower() or "gunaydin" in text.lower() else ""
    if "iyi akşam" in text.lower() or "iyi aksam" in text.lower():
        part = "evening"
    briefing = assistant.briefing(part) if part else ""
    reply_text = briefing or (dev.get("text") if isinstance(dev, dict) and dev.get("text") else "")
    if not reply_text:
        reply_text = "Dinliyorum." if flags["wake"] else ("Durdu." if flags["estop_phrase"] else f"Lunax aldı: {text}")
    job_id = f"job-{len(_COMPANION_JOBS) + 1}"
    _COMPANION_JOBS.append({
        "id": job_id,
        "prompt": text,
        "state": "completed",
        "reply": reply_text,
        "steps": ["Tamamlandı"],
    })
    if len(_COMPANION_JOBS) > 30:
        del _COMPANION_JOBS[:-30]
    return {
        "ok": True,
        "job_id": job_id,
        "wake": flags["wake"],
        "estop_phrase": flags["estop_phrase"],
        "dev": dev,
        "briefing": briefing,
    }


@router.get("/jobs")
def rei_jobs(request: Request):
    denied = _deny(request)
    if denied:
        return denied
    return {"ok": True, "jobs": list(reversed(_COMPANION_JOBS))}


@router.get("/jobs/{job_id}")
def rei_job_detail(job_id: str, request: Request):
    denied = _deny(request)
    if denied:
        return denied
    for item in _COMPANION_JOBS:
        if item.get("id") == job_id:
            return item
    return JSONResponse({"ok": False, "error": "not found"}, status_code=404)


@router.post("/approvals/{approval_id}")
async def rei_approval(approval_id: str, request: Request):
    denied = _deny(request)
    if denied:
        return denied
    return {"ok": True, "id": approval_id}


@router.get("/status")
def rei_companion_status(request: Request):
    denied = _deny(request)
    if denied:
        return denied
    root = Path(__file__).resolve().parents[1]
    version = (root / "VERSION").read_text(encoding="utf-8").strip()
    return {"ok": True, "status": "online", "version": version}


@router.post("/phone/results/{cmd_id}")
async def rei_phone_result(cmd_id: str, request: Request):
    denied = _deny(request)
    if denied:
        return denied
    return {"ok": True, "id": cmd_id}


@router.post("/rei/assistant/notifications")
async def rei_notes(request: Request):
    denied = _deny(request)
    if denied:
        return denied
    body = await request.json()
    dump = str((body or {}).get("dumpsys") or "")
    if not dump:
        blocked = face_store.gate("phone")
        if blocked:
            return blocked
        found = android.dispatch({"op": "notifications", "serial": (body or {}).get("serial") or ""})
        dump = found.get("stdout") or ""
    return {"ok": True, "speech": assistant.readout(dump)}


def _publish_face(found: dict) -> dict:
    privacy = {"identity": found.get("identity") or "absent", "owner": found.get("identity") == "owner"}
    fields = {"privacy": privacy}
    if found.get("identity") == "owner" and found.get("x") is not None:
        fields["pointer"] = {"x": found["x"], "y": found["y"]}
    try:
        snap = BUS.publish(**fields)
        found["reactor"] = frame(snap)
    except Exception:
        pass
    return found


@router.get("/rei/face")
def rei_face_status(request: Request):
    denied = _deny(request)
    if denied:
        return denied
    out = face_store.status()
    out["engine"] = face_embed.engine_status()
    return out


@router.post("/rei/face/reset")
def rei_face_reset(request: Request):
    denied = _deny(request)
    if denied:
        return denied
    return face_store.reset()


@router.post("/rei/face/enroll")
async def rei_face_enroll(request: Request):
    denied = _deny(request)
    if denied:
        return denied
    body = await request.json()
    samples = (body or {}).get("samples") or []
    embeddings = (body or {}).get("embeddings") or []
    images = []
    if not embeddings:
        for frame_in in (body or {}).get("frames") or []:
            jpeg = str(frame_in.get("jpeg") or "")
            vector = face_embed.embed_jpeg(jpeg)
            if vector is None:
                return {"ok": False, "error": "arcface model is not loaded", "engine": face_embed.engine_status()}
            embeddings.append(vector)
            samples.append({"x": frame_in.get("x"), "y": frame_in.get("y"), "ear": frame_in.get("ear")})
            if (body or {}).get("keep_images") and jpeg:
                images.append(base64.b64decode(jpeg))
    return face_store.enroll(
        embeddings, samples, name=str((body or {}).get("name") or ""),
        keep_images=bool((body or {}).get("keep_images")), images=images or None,
    )


@router.post("/rei/face/identify")
async def rei_face_identify(request: Request):
    denied = _deny(request)
    if denied:
        return denied
    body = await request.json()
    vector = (body or {}).get("embedding")
    if vector is None and (body or {}).get("jpeg"):
        vector = face_embed.embed_jpeg(str(body.get("jpeg")))
        if vector is None:
            return {"ok": False, "error": "arcface model is not loaded", "engine": face_embed.engine_status()}
    if (body or {}).get("absent"):
        vector = None
    found = face_store.observe(
        vector,
        x=(body or {}).get("x"),
        y=(body or {}).get("y"),
    )
    found["ok"] = True
    return _publish_face(found)


@router.get("/rei/vision/status")
def rei_vision_status(request: Request, since: int = 0):
    denied = _deny(request)
    if denied:
        return denied
    return VISION.status(since_seq=since)


@router.post("/rei/vision/start")
def rei_vision_start(request: Request):
    denied = _deny(request)
    if denied:
        return denied
    return VISION.start()


@router.post("/rei/vision/stop")
def rei_vision_stop(request: Request):
    denied = _deny(request)
    if denied:
        return denied
    return VISION.stop()


@router.post("/rei/vision/mute")
def rei_vision_mute(request: Request):
    denied = _deny(request)
    if denied:
        return denied
    return VISION.mute()


@router.post("/rei/vision/config")
async def rei_vision_config(request: Request):
    denied = _deny(request)
    if denied:
        return denied
    body = await request.json()
    return VISION.update_config(body or {})


@router.post("/rei/vision/enroll")
async def rei_vision_enroll(request: Request):
    denied = _deny(request)
    if denied:
        return denied
    try:
        body = await request.json()
    except Exception:
        body = {}
    return VISION.start_enroll(
        name=str((body or {}).get("name") or ""),
        keep_images=bool((body or {}).get("keep_images")),
    )


@router.get("/rei/vision/enroll/status")
def rei_vision_enroll_status(request: Request):
    denied = _deny(request)
    if denied:
        return denied
    return VISION.enroll_status()


@router.get("/rei/vision/frame")
def rei_vision_frame(request: Request):
    denied = _deny(request)
    if denied:
        return denied
    jpg = VISION.get_preview_jpeg()
    if not jpg:
        return Response(status_code=204)
    return Response(content=jpg, media_type="image/jpeg", headers={"Cache-Control": "no-store"})


@router.get("/rei/vision/stream")
async def rei_vision_stream(request: Request):
    denied = _deny(request)
    if denied:
        return denied

    async def _gen():
        last_sent = b""
        while VISION.is_running():
            if await request.is_disconnected():
                break
            jpg = VISION.get_preview_jpeg()
            if jpg and jpg != last_sent:
                last_sent = jpg
                yield (
                    b"--frame\r\n"
                    b"Content-Type: image/jpeg\r\n"
                    + f"Content-Length: {len(jpg)}\r\n\r\n".encode("ascii")
                    + jpg
                    + b"\r\n"
                )
            await asyncio.sleep(0.035)

    return StreamingResponse(
        _gen(),
        media_type="multipart/x-mixed-replace; boundary=frame",
        headers={"Cache-Control": "no-store, no-cache"},
    )


def _public_pick(chosen: dict) -> dict:
    out = {}
    for key in ("android", "windows"):
        item = chosen.get(key)
        if not item:
            out[key] = None
            continue
        out[key] = {"tag": item.get("tag"), "version": list(item.get("version") or [])}
    return out


def mount_extras() -> None:
    registry.boot()
    updater.maybe_start()


def startup_vision() -> None:
    if os.environ.get("REI_TEST") != "1" and os.environ.get("REI_DISABLE_CAMERA") != "1":
        if VISION.cfg.get("enabled", True):
            VISION.start()


def shutdown_vision() -> None:
    VISION.stop()
