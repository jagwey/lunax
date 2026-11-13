"""HTTP and WebSocket surface for Rei devices, the phone, and the PC."""
from __future__ import annotations

import json
from pathlib import Path

from fastapi import APIRouter, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import JSONResponse

from devices import registry
from devices.reactor_policy import frame
from devices.state_bus import BUS
from devices.transports import decode, encode
from rei import android, guard, metrics, pc, updater, wakeword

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


@router.get("/rei/health")
def rei_health():
    root = Path(__file__).resolve().parents[1]
    version = (root / "VERSION").read_text(encoding="utf-8").strip()
    return {"ok": True, "name": "Rei", "version": version}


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
    return pc.dispatch(body or {})


@router.post("/rei/phone")
async def rei_phone(request: Request):
    denied = _deny(request)
    if denied:
        return denied
    body = await request.json()
    return android.dispatch(body or {})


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
