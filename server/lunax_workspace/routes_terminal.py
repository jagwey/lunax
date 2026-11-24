"""Interactive PTY terminal routes for workspace sessions.

HTTP routes (list, spawn, ticket, restart, kill) sit behind the normal workspace auth AND a
stricter owner check: a valid login cookie, or the master token from a direct loopback
request, or a direct loopback request while the login gate is off. API bearer tokens and
companion devices (which hold the master token but connect over the LAN) never get a shell.

Browsers cannot set headers on a WebSocket, so the socket authenticates with a single-use
ticket (about 30 s) sent as the FIRST message, never in the URL. Cross-origin handshakes are
refused before accept.
"""
from __future__ import annotations

import asyncio
import contextlib
from pathlib import Path
from typing import Any, Callable
from urllib.parse import urlsplit

from fastapi import APIRouter, HTTPException, Request, WebSocket, WebSocketDisconnect
from pydantic import BaseModel, Field

from .errors import ConflictError
from .extras import chu
from .pty_manager import PtyLimitError, PtyUnavailableError

AUTH_TIMEOUT = 5.0
MAX_INPUT_CHARS = 64_000
_FORWARD_HEADERS = ("x-forwarded-for", "x-forwarded-host", "x-real-ip", "forwarded", "cf-connecting-ip")


class TerminalSpawnRequest(BaseModel):
    rows: int = Field(default=24, ge=2, le=500)
    cols: int = Field(default=80, ge=10, le=1000)


def _direct_loopback(conn: Any) -> bool:
    host = conn.client.host if conn.client else ""
    try:
        target = urlsplit("//" + conn.headers.get("host", "")).hostname
    except ValueError:
        return False
    if not host or target not in ("127.0.0.1", "::1", "localhost"):
        return False
    try:
        from rei import guard as rei_guard

        if not rei_guard.is_loopback(host):
            return False
        return not rei_guard.has_forwarding_headers(conn.headers)
    except Exception:
        if host not in ("127.0.0.1", "::1", "localhost", "testclient"):
            return False
        return not any(conn.headers.get(h) for h in _FORWARD_HEADERS)


def default_owner_check(conn: Any) -> bool:
    """True only for the owner: login cookie, or loopback master token, or loopback with no gate."""
    try:
        import config as cfgmod
    except Exception:
        cfgmod = None
    gate = bool(cfgmod.gate_active()) if cfgmod is not None else True
    if gate and cfgmod is not None:
        try:
            if cfgmod.valid_session(conn.cookies.get("rei_session", "")):
                return True
        except Exception:
            pass
    if not _direct_loopback(conn):
        return False
    if not gate:
        return True
    try:
        from rei import guard as rei_guard

        return bool(rei_guard.token_ok(conn.headers, ""))
    except Exception:
        return False


def origin_ok(conn: Any) -> bool:
    """A browser handshake must be same-origin; a client without Origin still needs auth."""
    origin = conn.headers.get("origin")
    if not origin:
        return True
    try:
        source = urlsplit(origin)
    except ValueError:
        return False
    scheme = getattr(conn, "scope", {}).get("scheme")
    expected_scheme = {"ws": "http", "wss": "https"}.get(scheme, scheme)
    return (
        source.scheme in ("http", "https")
        and (expected_scheme is None or source.scheme == expected_scheme)
        and bool(source.netloc)
        and source.netloc.lower() == conn.headers.get("host", "").lower()
        and not (source.path or source.query or source.fragment)
        and source.username is None
    )


def register_terminal_routes(
    api: APIRouter,
    orch: Callable[[], Any],
    owner_check: Callable[[Any], bool] | None = None,
) -> None:
    def _owner(request: Request) -> None:
        check = getattr(api, "lunax_terminal_owner_check", None) or owner_check or default_owner_check
        if not origin_ok(request) or not check(request):
            raise HTTPException(status_code=403, detail={
                "code": "terminal_owner_only",
                "message": chu("Chỉ chủ máy mới mở được terminal.", "Only the owner can open a terminal."),
            })

    def _session_cwd(session_id: str) -> str:
        workspace = orch()
        sess = workspace.store.get_session(session_id)
        if not sess:
            raise HTTPException(status_code=404, detail=chu("Không tìm thấy phiên: {session}", "Session not found: {session}", session=session_id))
        folder = sess.get("worktree_path")
        if not folder:
            project = workspace.store.get_project(sess["project_id"])
            folder = project["path"] if project else None
        if not folder or not Path(folder).is_dir():
            raise HTTPException(status_code=409, detail=chu("Thư mục của phiên không còn.", "The session folder is gone."))
        return str(Path(folder).resolve())

    def _listing(session_id: str) -> dict[str, Any]:
        mgr = orch().pty_manager
        return {
            "availability": mgr.availability(),
            "terminals": [t.public() for t in mgr.list_for_session(session_id)],
        }

    def _spawn(session_id: str, cwd: str, rows: int, cols: int, restart_id: str | None = None) -> Any:
        mgr = orch().pty_manager
        try:
            if restart_id:
                return mgr.restart(restart_id, session_id, cwd)
            return mgr.spawn(session_id, cwd, rows, cols)
        except PtyUnavailableError as exc:
            raise HTTPException(status_code=503, detail={"code": str(exc) or "unsupported", "message": chu(
                "Máy chủ chưa có backend PTY (Windows cần pywinpty).", "No PTY backend on the server (Windows needs pywinpty).")}) from exc
        except PtyLimitError as exc:
            raise HTTPException(status_code=429, detail={"code": "terminal_limit", "message": chu(
                "Đã đạt giới hạn {n} terminal.", "The limit of {n} terminals is reached.", n=str(exc))}) from exc
        except FileNotFoundError as exc:
            raise HTTPException(status_code=409, detail=chu("Thư mục của phiên không còn.", "The session folder is gone.")) from exc

    @api.get("/sessions/{session_id}/terminals")
    async def list_terminals(session_id: str, request: Request) -> dict[str, Any]:
        _owner(request)
        _session_cwd(session_id)
        return _listing(session_id)

    @api.post("/sessions/{session_id}/terminals")
    async def spawn_terminal(session_id: str, request: Request, body: TerminalSpawnRequest | None = None) -> dict[str, Any]:
        _owner(request)
        spec = body or TerminalSpawnRequest()
        try:
            with orch().session_operation(session_id, allow_running=True):
                cwd = _session_cwd(session_id)
                term = await asyncio.to_thread(_spawn, session_id, cwd, spec.rows, spec.cols)
        except ConflictError as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from exc
        return {"terminal": term.public(), **_listing(session_id)}

    @api.post("/sessions/{session_id}/terminals/{terminal_id}/ticket")
    async def terminal_ticket(session_id: str, terminal_id: str, request: Request) -> dict[str, Any]:
        _owner(request)
        mgr = orch().pty_manager
        if mgr.get(terminal_id, session_id) is None:
            raise HTTPException(status_code=404, detail=chu("Không tìm thấy terminal.", "Terminal not found."))
        return {"ticket": mgr.issue_ticket(session_id, terminal_id), "ttl": 30}

    @api.post("/sessions/{session_id}/terminals/{terminal_id}/restart")
    async def restart_terminal(session_id: str, terminal_id: str, request: Request) -> dict[str, Any]:
        _owner(request)
        try:
            with orch().session_operation(session_id, allow_running=True):
                cwd = _session_cwd(session_id)
                if orch().pty_manager.get(terminal_id, session_id) is None:
                    raise HTTPException(status_code=404, detail=chu("Không tìm thấy terminal.", "Terminal not found."))
                term = await asyncio.to_thread(_spawn, session_id, cwd, 24, 80, terminal_id)
        except ConflictError as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from exc
        return {"terminal": term.public(), **_listing(session_id)}

    @api.delete("/sessions/{session_id}/terminals/{terminal_id}")
    async def kill_terminal(session_id: str, terminal_id: str, request: Request) -> dict[str, Any]:
        _owner(request)
        mgr = orch().pty_manager
        if mgr.get(terminal_id, session_id) is None:
            raise HTTPException(status_code=404, detail=chu("Không tìm thấy terminal.", "Terminal not found."))
        await asyncio.to_thread(mgr.kill, terminal_id)
        return {"ok": True, **_listing(session_id)}

    @api.websocket("/sessions/{session_id}/terminals/{terminal_id}/ws")
    async def terminal_socket(websocket: WebSocket, session_id: str, terminal_id: str) -> None:
        if not origin_ok(websocket):
            await websocket.close(code=4403)
            return
        await websocket.accept()
        mgr = orch().pty_manager
        try:
            first = await asyncio.wait_for(websocket.receive_json(), timeout=AUTH_TIMEOUT)
        except Exception:
            first = None
        ticket = first.get("ticket") if isinstance(first, dict) and first.get("type") == "auth" else None
        if not mgr.redeem_ticket(ticket, session_id, terminal_id):
            with contextlib.suppress(Exception):
                await websocket.send_json({"type": "error", "code": "auth"})
                await websocket.close(code=4401)
            return
        loop = asyncio.get_running_loop()
        queue: asyncio.Queue = asyncio.Queue()

        def _on_event(kind: str, data: Any) -> None:
            with contextlib.suppress(RuntimeError):
                loop.call_soon_threadsafe(queue.put_nowait, (kind, data))

        attached = mgr.attach(terminal_id, session_id, _on_event)
        if attached is None:
            with contextlib.suppress(Exception):
                await websocket.send_json({"type": "error", "code": "gone"})
                await websocket.close(code=4404)
            return
        term, snapshot = attached

        async def _sender() -> None:
            while True:
                kind, data = await queue.get()
                if kind == "out":
                    parts = [data]
                    while not queue.empty() and sum(len(p) for p in parts) < 65_536:
                        nxt = queue.get_nowait()
                        if nxt[0] != "out":
                            await websocket.send_json({"type": "out", "data": "".join(parts)})
                            parts = []
                            kind, data = nxt
                            break
                        parts.append(nxt[1])
                    if parts:
                        await websocket.send_json({"type": "out", "data": "".join(parts)})
                        continue
                if kind == "exit":
                    await websocket.send_json({"type": "exit", "code": data})

        sender = asyncio.create_task(_sender())
        try:
            await websocket.send_json({"type": "hello", "terminal": term.public(), "scrollback": snapshot})
            if term.exited:
                await websocket.send_json({"type": "exit", "code": term.exit_code})
            while True:
                msg = await websocket.receive_json()
                if not isinstance(msg, dict):
                    continue
                kind = msg.get("type")
                if kind == "in":
                    data = str(msg.get("data") or "")[:MAX_INPUT_CHARS]
                    if data and not term.exited:
                        await asyncio.to_thread(term.write, data)
                elif kind == "resize":
                    term.resize(msg.get("rows"), msg.get("cols"))
                elif kind == "ping":
                    await websocket.send_json({"type": "pong"})
        except (WebSocketDisconnect, RuntimeError, ValueError):
            pass
        finally:
            term.detach(_on_event, mgr.clock())
            sender.cancel()
            with contextlib.suppress(BaseException):
                await sender
