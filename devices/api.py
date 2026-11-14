"""HTTP and WebSocket surface for Rei devices, the phone, and the PC."""
from __future__ import annotations

import base64
import io
import json
import socket
from pathlib import Path
from urllib.parse import quote

from fastapi import APIRouter, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import JSONResponse

from devices import registry
from devices.reactor_policy import frame
from devices.state_bus import BUS
from devices.transports import decode, encode
from rei import android, assistant, face_embed, face_store, guard, metrics, pc, updater, wakeword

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


@router.get("/rei/pair")
def rei_pair(request: Request):
    """QR payload for the phone. The dashboard on this PC asks for it."""
    denied = _deny(request)
    if denied:
        return denied
    host = _lan_host()
    port = request.url.port or 7777
    payload = "rei://pair?host=%s&port=%s&token=%s" % (host, port, quote(guard.token(), safe=""))
    try:
        import segno
        buf = io.BytesIO()
        segno.make(payload, error="m").save(buf, kind="svg", scale=6, border=2)
        svg = buf.getvalue().decode("utf-8")
    except Exception:
        svg = ""
    return {"ok": True, "payload": payload, "host": host, "port": port, "svg": svg}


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
    return {
        "ok": True,
        "wake": flags["wake"],
        "estop_phrase": flags["estop_phrase"],
        "dev": dev,
        "briefing": assistant.briefing(part) if part else "",
    }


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
