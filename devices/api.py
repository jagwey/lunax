"""HTTP and WebSocket surface for Lunax (and legacy Rei) devices, the phone, and the PC."""
from __future__ import annotations

import asyncio
import base64
import inspect
import io
import json
import os
import re
import socket
import subprocess
import sys
from dataclasses import asdict, is_dataclass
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
    if not guard.is_loopback(ip) and guard.has_forwarding_headers(request.headers):
        return JSONResponse({"ok": False, "error": "proxied requests are not allowed"}, status_code=403)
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
    if os.environ.get("REI_TEST") == "1" or os.environ.get("LUNAX_TEST") == "1" or sys.platform != "win32":
        return {"wifi_public": False, "firewall_ok": True, "profiles": [], "firewall_cmd": ""}
    fw_cmd = (
        f"New-NetFirewallRule -DisplayName 'Lunax TCP {int(port)}' "
        f"-Direction Inbound -Protocol TCP -LocalPort {int(port)} -Action Allow -Profile Private"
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


def _open_firewall_sync(port: int) -> dict:
    """Open inbound TCP port ONLY on Private network profile (never Public Wi-Fi)."""
    if sys.platform != "win32":
        return {"ok": True, "firewall_ok": True, "port": port, "profile": "private"}
    if _netsh_tcp_port_allowed(port):
        return {"ok": True, "firewall_ok": True, "port": port, "profile": "private", "note": "already allowed"}
    flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
    rule_name = f"Lunax TCP {port}"
    # Try direct netsh first (succeeds when already elevated). Always profile=private.
    direct = subprocess.run(
        [
            "netsh", "advfirewall", "firewall", "add", "rule",
            f"name={rule_name}", "dir=in", "action=allow", "protocol=TCP",
            f"localport={port}", "profile=private",
        ],
        capture_output=True, text=True, timeout=6, creationflags=flags,
    )
    if direct.returncode == 0 and _netsh_tcp_port_allowed(port):
        return {"ok": True, "firewall_ok": True, "port": port, "profile": "private"}
    # Prompt user once with UAC elevation so Windows opens TCP port on Private profile ONLY.
    inner = (
        f"netsh advfirewall firewall delete rule name='{rule_name}' | Out-Null; "
        f"netsh advfirewall firewall add rule name='{rule_name}' dir=in action=allow "
        f"protocol=TCP localport={port} profile=private"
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
        "profile": "private",
        "error": "" if ok else ((elev.stderr or elev.stdout or direct.stderr or "Yönetici izni verilmedi").strip()),
    }


def _get_workspace_orchestrator():
    """Return optional lunax_workspace orchestrator singleton if available, else None."""
    for mod_name in ("lunax_workspace.orchestrator", "server.lunax_workspace.orchestrator"):
        try:
            mod = __import__(mod_name, fromlist=["get_orchestrator"])
            fn = getattr(mod, "get_orchestrator", None)
            if callable(fn):
                return fn()
        except Exception:
            continue
    return None


def _to_jsonable(obj):
    if obj is None or isinstance(obj, (str, int, float, bool)):
        return obj
    if is_dataclass(obj):
        return asdict(obj)
    if hasattr(obj, "to_dict") and callable(obj.to_dict):
        try:
            return obj.to_dict()
        except Exception:
            pass
    if isinstance(obj, dict):
        return {str(k): _to_jsonable(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [_to_jsonable(x) for x in obj]
    return str(obj)


async def _maybe_await(val):
    if inspect.isawaitable(val):
        return await val
    return val


_COMPANION_JOBS: list[dict] = []


def _pair_pin() -> str:
    return guard.current_pair_pin()


@router.get("/rei/pair")
@router.get("/lunax/pair")
async def rei_pair(request: Request):
    """QR payload and CSPRNG rotating PIN for the phone. Dashboard on this PC asks for it."""
    if guard.has_forwarding_headers(request.headers):
        return JSONResponse({"ok": False, "error": "proxied pairing requests are forbidden"}, status_code=403)
    denied = _deny(request)
    if denied:
        return denied
    return await _pair_body(request)


@router.get("/lunax/login-pair")
async def lunax_login_pair(request: Request):
    """Phone pairing QR for the login screen, which has no session yet.

    The QR carries the access token, so only a browser on this machine gets it. The same token is
    already handed to direct loopback requests by /lunax/token; LAN, public and proxied or
    tunnelled clients (which also connect from 127.0.0.1 but add a forwarding header) get no QR.
    """
    ip = _ip(request)
    if (
        not guard.is_loopback(ip)
        or guard.has_forwarding_headers(request.headers)
        or request.headers.get("sec-fetch-site") == "cross-site"
        or not _loopback_host(request.headers.get("host", ""))
    ):
        return JSONResponse({"ok": False, "available": False}, status_code=403)
    # rotate=1 is for the signed-in Devices panel; a session-less caller must not churn the PIN.
    body = await _pair_body(request, allow_rotate=False)
    body["available"] = True
    return body


def _loopback_host(host_header: str) -> bool:
    """The Host header names this machine (localhost, 127.0.0.1, [::1]), with or without a port.

    With login on, web_security skips its Host check, so a DNS-rebinding page (attacker domain
    resolved to 127.0.0.1) would reach this route same-origin from 127.0.0.1 with no forwarding
    header. Its Host is the attacker's domain, which this check refuses.
    """
    h = (host_header or "").strip().lower()
    if h.startswith("["):
        h = h[1:].split("]", 1)[0]
    elif h.count(":") == 1:
        h = h.split(":", 1)[0]
    return h in ("localhost", "127.0.0.1", "::1")


async def _pair_body(request: Request, allow_rotate: bool = True) -> dict:
    host = _lan_host()
    hosts = _all_lan_hosts()
    port = request.url.port or 7777
    hosts_param = ("&hosts=" + quote(",".join(hosts[:4]), safe="")) if len(hosts) > 1 else ""
    payload = "rei://pair?host=%s&port=%s&token=%s%s" % (host, port, quote(guard.token(), safe=""), hosts_param)
    rotate = allow_rotate and request.query_params.get("rotate") == "1"
    pin = guard.current_pair_pin(rotate=rotate)
    try:
        import segno
        buf = io.BytesIO()
        segno.make(payload, error="m").save(buf, kind="svg", scale=6, border=2)
        svg = buf.getvalue().decode("utf-8")
    except Exception:
        svg = ""
    network = await asyncio.to_thread(_network_diag, port)
    return {
        "ok": True,
        "payload": payload,
        "host": host,
        "hosts": hosts,
        "port": port,
        "code": pin,
        "code_ttl": guard.pair_pin_ttl_remaining(),
        "svg": svg,
        "network": network,
    }


@router.post("/rei/firewall")
@router.post("/lunax/firewall")
async def rei_open_firewall(request: Request):
    """Open inbound TCP port on Private Wi-Fi profile only (Windows UAC elevation if needed)."""
    if guard.has_forwarding_headers(request.headers):
        return JSONResponse({"ok": False, "error": "proxied requests are forbidden"}, status_code=403)
    denied = _deny(request)
    if denied:
        return denied
    if not guard.is_loopback(_ip(request)):
        return JSONResponse({"ok": False, "error": "localhost only"}, status_code=403)
    port = int(request.url.port or os.getenv("LUNAX_PORT") or os.getenv("REI_PORT", "7777") or 7777)
    return await asyncio.to_thread(_open_firewall_sync, port)


@router.post("/pair")
@router.post("/lunax/pair")
async def rei_pair_code(request: Request):
    """Exchange the rotating CSPRNG 6-digit pairing PIN for the companion token (rate-limited)."""
    ip = _ip(request)
    if not guard.client_allowed(ip):
        return JSONResponse({"ok": False, "error": "localhost and LAN only"}, status_code=403)
    if guard.has_forwarding_headers(request.headers):
        return JSONResponse({"ok": False, "error": "proxied pairing requests are forbidden"}, status_code=403)
    try:
        body = await request.json()
    except Exception:
        body = {}
    code = str((body or {}).get("code") or "")
    res = guard.verify_pair_pin(code, ip)
    if not res["ok"]:
        headers = {"Retry-After": str(res["retry_after"])} if res.get("retry_after") else {}
        return JSONResponse(
            {
                "ok": False,
                "error": res["error"],
                "locked": bool(res.get("locked")),
                "retry_after": int(res.get("retry_after") or 0),
            },
            status_code=int(res["status"]),
            headers=headers,
        )
    return {
        "ok": True,
        "token": guard.token(),
        "host": _lan_host(),
        "port": request.url.port or 7777,
    }


@router.get("/rei/health")
@router.get("/lunax/health")
def rei_health():
    root = Path(__file__).resolve().parents[1]
    version = (root / "VERSION").read_text(encoding="utf-8").strip()
    return {"ok": True, "name": "Lunax", "version": version}


@router.get("/rei/token")
@router.get("/lunax/token")
def rei_token(request: Request):
    ip = _ip(request)
    if not guard.client_allowed(ip):
        return JSONResponse({"ok": False, "error": "localhost and LAN only"}, status_code=403)
    if not guard.is_loopback(ip) or guard.has_forwarding_headers(request.headers):
        return JSONResponse({"ok": False, "error": "token is handed to localhost only"}, status_code=403)
    # DNS rebinding: an attacker domain resolved to 127.0.0.1 reaches here same-origin from
    # loopback with no forwarding header; only its Host gives it away (see _loopback_host).
    if not _loopback_host(request.headers.get("host", "")):
        return JSONResponse({"ok": False, "error": "token is handed to localhost only"}, status_code=403)
    return {"ok": True, "token": guard.token()}


@router.get("/rei/state")
@router.get("/lunax/state")
def rei_state(request: Request):
    denied = _deny(request)
    if denied:
        return denied
    snap = BUS.snapshot()
    snap["reactor"] = frame(snap)
    snap["wake"] = wakeword.engine_status()
    return snap


@router.post("/rei/state")
@router.post("/lunax/state")
async def rei_state_post(request: Request):
    denied = _deny(request)
    if denied:
        return denied
    body = await request.json()
    snap = BUS.publish(**(body or {}))
    snap["reactor"] = frame(snap)
    return snap


@router.post("/rei/metrics")
@router.post("/lunax/metrics")
async def rei_metrics(request: Request):
    denied = _deny(request)
    if denied:
        return denied
    body = await request.json()
    return metrics.judge(float((body or {}).get("ms") or 0))


@router.get("/rei/metrics")
@router.get("/lunax/metrics")
def rei_metrics_get(request: Request):
    denied = _deny(request)
    if denied:
        return denied
    return {"limit_ms": metrics.LIMIT_MS, "recent": metrics.recent()}


@router.get("/rei/devices")
@router.get("/lunax/devices")
def rei_devices(request: Request):
    denied = _deny(request)
    if denied:
        return denied
    return {"ok": True, "devices": registry.all_status(), "allowlist": registry.allowlist()}


@router.post("/rei/devices/{device_id}/command")
@router.post("/lunax/devices/{device_id}/command")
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


async def _unified_estop() -> dict:
    """Stop hardware, mute vision, publish hard_mute=True, and invoke workspace estop if available."""
    hw = registry.estop_all()
    vision_muted = False
    try:
        VISION.mute()
        vision_muted = True
    except Exception:
        vision_muted = False
    snap = BUS.hard_mute()
    workspace_estop = None
    orch = _get_workspace_orchestrator()
    if orch is not None:
        stop_fn = getattr(orch, "emergency_stop", None)
        if callable(stop_fn):
            try:
                workspace_estop = _to_jsonable(await _maybe_await(stop_fn()))
            except Exception as exc:
                workspace_estop = {"ok": False, "error": str(exc)}
    out = dict(hw) if isinstance(hw, dict) else {"ok": True, "hardware": hw}
    out["hard_mute"] = bool((snap.get("privacy") or {}).get("hard_mute", True))
    out["vision_muted"] = vision_muted
    if workspace_estop is not None:
        out["workspace_estop"] = workspace_estop
    return out


@router.post("/rei/estop")
@router.post("/lunax/estop")
async def rei_estop(request: Request):
    denied = _deny(request)
    if denied:
        return denied
    return await _unified_estop()


@router.post("/rei/focus")
@router.post("/lunax/focus")
async def rei_focus(request: Request):
    denied = _deny(request)
    if denied:
        return denied
    body = await request.json()
    if (body or {}).get("stop"):
        return BUS.stop_focus()
    return BUS.start_focus(float((body or {}).get("minutes") or 25))


@router.post("/rei/privacy/mute")
@router.post("/lunax/privacy/mute")
def rei_mute(request: Request):
    denied = _deny(request)
    if denied:
        return denied
    VISION.mute()
    return BUS.hard_mute()


@router.post("/rei/wake")
@router.post("/lunax/wake")
async def rei_wake(request: Request):
    denied = _deny(request)
    if denied:
        return denied
    body = await request.json()
    flags = wakeword.phrase_flags(str((body or {}).get("text") or ""))
    gesture = str((body or {}).get("gesture") or "")
    if wakeword.estop_ready(gesture):
        await _unified_estop()
        flags["estop"] = True
    return flags


@router.get("/rei/wake")
@router.get("/lunax/wake")
def rei_wake_get(request: Request):
    denied = _deny(request)
    if denied:
        return denied
    return wakeword.engine_status()


@router.post("/rei/pc")
@router.post("/lunax/pc")
async def rei_pc(request: Request):
    denied = _deny(request)
    if denied:
        return denied
    body = await request.json()
    op = str((body or {}).get("op") or "")
    if not guard.companion_pc_op_allowed(op, _ip(request)):
        return JSONResponse(
            {"ok": False, "error": "destructive pc operation requires localhost", "op": op},
            status_code=403,
        )
    blocked = face_store.gate(op)
    if blocked:
        return blocked
    return await asyncio.to_thread(pc.dispatch, body or {})


@router.post("/rei/phone")
@router.post("/lunax/phone")
async def rei_phone(request: Request):
    denied = _deny(request)
    if denied:
        return denied
    body = await request.json()
    blocked = face_store.gate("phone")
    if blocked:
        return blocked
    return await asyncio.to_thread(android.dispatch, body or {})


@router.post("/rei/update/check")
@router.post("/lunax/update/check")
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
        return {"ok": False, "error": "pass releases or run from Lunax with LUNAX_AUTO_UPDATE=1"}
    chosen = updater.pick(releases, windows_current=updater.read_local_version())
    return {"ok": True, "pick": _public_pick(chosen)}


@router.websocket("/rei/devices/ws")
@router.websocket("/lunax/devices/ws")
async def rei_device_ws(socket: WebSocket):
    await socket.accept()
    ip = socket.client.host if socket.client else "testclient"
    query = socket.url.query if socket.url else ""
    if (
        not guard.client_allowed(ip)
        or (not guard.is_loopback(ip) and guard.has_forwarding_headers(socket.headers))
        or not guard.token_ok(socket.headers, query)
    ):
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
@router.get("/lunax/assistant/profile")
def rei_profile(request: Request):
    denied = _deny(request)
    if denied:
        return denied
    low = request.query_params.get("low") == "1"
    return assistant.low_power_profile(low)


@router.post("/rei/assistant/hear")
@router.post("/lunax/assistant/hear")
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


def _workspace_jobs(orch) -> list[dict]:
    if orch is None:
        return []
    raw_items = None
    for attr in ("list_sessions", "list_jobs", "get_sessions"):
        fn = getattr(orch, attr, None)
        if callable(fn):
            try:
                raw_items = fn()
                break
            except Exception:
                continue
    if raw_items is None and hasattr(orch, "sessions"):
        sess = getattr(orch, "sessions")
        raw_items = list(sess.values()) if isinstance(sess, dict) else sess
    if not isinstance(raw_items, (list, tuple)):
        return []
    out = []
    for item in raw_items:
        d = _to_jsonable(item)
        if isinstance(d, dict):
            if "id" not in d and "session_id" in d:
                d["id"] = d["session_id"]
            if "state" not in d and "status" in d:
                d["state"] = d["status"]
            out.append(d)
    return out


@router.get("/jobs")
def rei_jobs(request: Request):
    denied = _deny(request)
    if denied:
        return denied
    jobs = list(reversed(_COMPANION_JOBS))
    seen = {str(j.get("id")) for j in jobs if j.get("id")}
    orch = _get_workspace_orchestrator()
    for item in _workspace_jobs(orch):
        jid = str(item.get("id") or "")
        if jid and jid not in seen:
            seen.add(jid)
            jobs.append(item)
    return {"ok": True, "jobs": jobs}


@router.get("/jobs/{job_id}")
def rei_job_detail(job_id: str, request: Request):
    denied = _deny(request)
    if denied:
        return denied
    for item in _COMPANION_JOBS:
        if item.get("id") == job_id:
            return item
    orch = _get_workspace_orchestrator()
    if orch is not None:
        for attr in ("get_session", "get_job"):
            fn = getattr(orch, attr, None)
            if callable(fn):
                try:
                    found = fn(job_id)
                    if found is not None:
                        return _to_jsonable(found)
                except Exception:
                    continue
        for item in _workspace_jobs(orch):
            if str(item.get("id") or "") == job_id:
                return item
    return JSONResponse({"ok": False, "error": "not found"}, status_code=404)


@router.post("/approvals/{approval_id}")
async def rei_approval(approval_id: str, request: Request):
    denied = _deny(request)
    if denied:
        return denied
    try:
        body = await request.json()
    except Exception:
        body = {}
    body = body or {}
    approved = bool(body.get("approved", True))
    note = str(body.get("note") or "")
    orch = _get_workspace_orchestrator()
    if orch is not None:
        for attr in ("decide_approval", "resolve_approval", "handle_approval"):
            fn = getattr(orch, attr, None)
            if callable(fn):
                try:
                    sig = inspect.signature(fn)
                    kwargs = {}
                    if "approved" in sig.parameters:
                        kwargs["approved"] = approved
                    elif "decision" in sig.parameters:
                        kwargs["decision"] = "approve" if approved else "deny"
                    if "note" in sig.parameters:
                        kwargs["note"] = note
                    res = await _maybe_await(fn(approval_id, **kwargs) if kwargs else fn(approval_id, approved))
                    if isinstance(res, dict):
                        out = dict(res)
                        out.setdefault("ok", True)
                        out.setdefault("id", approval_id)
                        return out
                    if res is not None:
                        return {"ok": True, "id": approval_id, "approved": approved, "result": _to_jsonable(res)}
                except Exception:
                    pass
                break
        else:
            alt_fn = getattr(orch, "approve" if approved else "deny", None)
            if callable(alt_fn):
                try:
                    res = await _maybe_await(alt_fn(approval_id))
                    if isinstance(res, dict):
                        out = dict(res)
                        out.setdefault("ok", True)
                        out.setdefault("id", approval_id)
                        return out
                except Exception:
                    pass
    return {"ok": True, "id": approval_id, "approved": approved}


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
@router.post("/lunax/assistant/notifications")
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
        found = await asyncio.to_thread(
            android.dispatch,
            {"op": "notifications", "serial": (body or {}).get("serial") or ""},
        )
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


def _face_enroll_sync(body: dict) -> dict:
    samples = body.get("samples") or []
    embeddings = body.get("embeddings") or []
    images = []
    if not embeddings:
        for frame_in in body.get("frames") or []:
            jpeg = str(frame_in.get("jpeg") or "")
            vector = face_embed.embed_jpeg(jpeg)
            if vector is None:
                return {"ok": False, "error": "arcface model is not loaded", "engine": face_embed.engine_status()}
            embeddings.append(vector)
            samples.append({"x": frame_in.get("x"), "y": frame_in.get("y"), "ear": frame_in.get("ear")})
            if body.get("keep_images") and jpeg:
                images.append(base64.b64decode(jpeg))
    return face_store.enroll(
        embeddings,
        samples,
        name=str(body.get("name") or ""),
        keep_images=bool(body.get("keep_images")),
        images=images or None,
    )


def _face_identify_sync(body: dict) -> dict:
    vector = body.get("embedding")
    if vector is None and body.get("jpeg"):
        vector = face_embed.embed_jpeg(str(body.get("jpeg")))
        if vector is None:
            return {"ok": False, "error": "arcface model is not loaded", "engine": face_embed.engine_status()}
    if body.get("absent"):
        vector = None
    found = face_store.observe(
        vector,
        x=body.get("x"),
        y=body.get("y"),
    )
    found["ok"] = True
    return _publish_face(found)


@router.get("/rei/face")
@router.get("/lunax/face")
def rei_face_status(request: Request):
    denied = _deny(request)
    if denied:
        return denied
    out = face_store.status()
    out["engine"] = face_embed.engine_status()
    return out


@router.post("/rei/face/reset")
@router.post("/lunax/face/reset")
def rei_face_reset(request: Request):
    denied = _deny(request)
    if denied:
        return denied
    return face_store.reset()


@router.post("/rei/face/enroll")
@router.post("/lunax/face/enroll")
async def rei_face_enroll(request: Request):
    denied = _deny(request)
    if denied:
        return denied
    body = await request.json()
    return await asyncio.to_thread(_face_enroll_sync, body or {})


@router.post("/rei/face/identify")
@router.post("/lunax/face/identify")
async def rei_face_identify(request: Request):
    denied = _deny(request)
    if denied:
        return denied
    body = await request.json()
    return await asyncio.to_thread(_face_identify_sync, body or {})


@router.get("/rei/vision/status")
@router.get("/lunax/vision/status")
def rei_vision_status(request: Request, since: int = 0):
    denied = _deny(request)
    if denied:
        return denied
    return VISION.status(since_seq=since)


@router.post("/rei/vision/start")
@router.post("/lunax/vision/start")
def rei_vision_start(request: Request):
    denied = _deny(request)
    if denied:
        return denied
    return VISION.start()


@router.post("/rei/vision/stop")
@router.post("/lunax/vision/stop")
def rei_vision_stop(request: Request):
    denied = _deny(request)
    if denied:
        return denied
    return VISION.stop()


@router.post("/rei/vision/mute")
@router.post("/lunax/vision/mute")
def rei_vision_mute(request: Request):
    denied = _deny(request)
    if denied:
        return denied
    return VISION.mute()


@router.post("/rei/vision/config")
@router.post("/lunax/vision/config")
async def rei_vision_config(request: Request):
    denied = _deny(request)
    if denied:
        return denied
    body = await request.json()
    return VISION.update_config(body or {})


@router.post("/rei/vision/enroll")
@router.post("/lunax/vision/enroll")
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
@router.get("/lunax/vision/enroll/status")
def rei_vision_enroll_status(request: Request):
    denied = _deny(request)
    if denied:
        return denied
    return VISION.enroll_status()


@router.get("/rei/vision/frame")
@router.get("/lunax/vision/frame")
def rei_vision_frame(request: Request):
    denied = _deny(request)
    if denied:
        return denied
    jpg = VISION.get_preview_jpeg()
    if not jpg:
        return Response(status_code=204)
    return Response(content=jpg, media_type="image/jpeg", headers={"Cache-Control": "no-store"})


@router.get("/rei/vision/stream")
@router.get("/lunax/vision/stream")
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
    if (
        os.environ.get("REI_TEST") != "1"
        and os.environ.get("LUNAX_TEST") != "1"
        and os.environ.get("REI_DISABLE_CAMERA") != "1"
        and os.environ.get("LUNAX_DISABLE_CAMERA") != "1"
    ):
        if VISION.cfg.get("enabled", True):
            VISION.start()


def shutdown_vision() -> None:
    VISION.stop()
