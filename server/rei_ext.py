"""Mount Lunax (and legacy Rei) device/companion routes onto the FastAPI app.

Public IPs are refused unless LUNAX_EXPOSE_PUBLIC=1 / REI_EXPOSE_PUBLIC=1.
Non-loopback LAN clients are strictly confined to companion routes (HTTP) and
/rei/devices/ws or /lunax/devices/ws (WebSocket), regardless of dashboard gate_on,
and any request carrying reverse-proxy forwarding headers is disqualified from
LAN-only companion/pair routes.
"""
from __future__ import annotations

import os
import sys
from pathlib import Path

_ROOT = Path(__file__).resolve().parents[1]
if str(_ROOT) not in sys.path:
    sys.path.insert(0, str(_ROOT))

from rei import guard  # noqa: E402

_PAIR_OR_TOKEN_PATHS = frozenset({
    "/pair",
    "/lunax/pair",
    "/rei/pair",
    "/rei/token",
    "/lunax/token",
    "/lunax/login-pair",
    "/rei/firewall",
    "/lunax/firewall",
})
_HEALTH_PATHS = frozenset({"/health", "/rei/health", "/lunax/health"})


def _client_ip(scope) -> str:
    client = scope.get("client")
    if not client:
        return "testclient"
    return client[0] or "testclient"


async def _send_response(send, status: int, content_type: bytes, body: bytes) -> None:
    await send({
        "type": "http.response.start",
        "status": status,
        "headers": [(b"content-type", content_type)],
    })
    await send({"type": "http.response.body", "body": body})


class LanOnly:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope.get("type") not in ("http", "websocket"):
            await self.app(scope, receive, send)
            return
        client_ip = _client_ip(scope)
        expose_public = (
            os.environ.get("LUNAX_EXPOSE_PUBLIC") == "1"
            or os.environ.get("REI_EXPOSE_PUBLIC") == "1"
        )
        if not guard.client_allowed(client_ip, expose_public=expose_public):
            if scope["type"] == "websocket":
                await send({"type": "websocket.close", "code": 1008})
                return
            await _send_response(
                send,
                403,
                b"text/plain; charset=utf-8",
                b"Lunax listens on localhost and the LAN only. Set LUNAX_EXPOSE_PUBLIC=1 to change that.\n",
            )
            return

        path = scope.get("path") or ""
        method = str(scope.get("method") or "GET").upper()
        headers = {k.decode("latin1").lower(): v.decode("latin1") for k, v in scope.get("headers") or []}
        query = (scope.get("query_string") or b"").decode("latin1")

        is_health = scope["type"] == "http" and path in _HEALTH_PATHS
        is_pair = scope["type"] == "http" and path in ("/pair", "/lunax/pair") and method == "POST"
        is_pair_or_health = is_health or is_pair
        is_loopback = guard.is_loopback(client_ip)
        has_fwd = guard.has_forwarding_headers(headers)

        # Reject requests carrying proxy forwarding headers on LAN-only / companion / pair routes.
        if has_fwd:
            if not is_loopback:
                if scope["type"] == "websocket":
                    await send({"type": "websocket.close", "code": 1008})
                    return
                await _send_response(
                    send,
                    403,
                    b"application/json; charset=utf-8",
                    b'{"ok":false,"error":"proxied requests are not allowed on LAN-only routes"}',
                )
                return
            if is_pair or path in _PAIR_OR_TOKEN_PATHS:
                await _send_response(
                    send,
                    403,
                    b"application/json; charset=utf-8",
                    b'{"ok":false,"error":"proxied pairing or local token requests are forbidden"}',
                )
                return

        # Non-loopback clients: ALWAYS enforce companion allowlist on HTTP and device-only WS
        # regardless of gate_on. A companion token MUST NEVER unlock full dashboard routes
        # (/settings, /files/*, /auth/setup, /rei/face/reset) or /ws / /ws/terminal.
        if not is_loopback and not is_pair_or_health:
            presented = bool(guard.presented_token(headers, query))
            if scope["type"] == "websocket":
                if not guard.companion_ws_allowed(path, headers, client_ip, query):
                    if presented or not expose_public:
                        await send({"type": "websocket.close", "code": 1008})
                        return
                    try:
                        import config as _cfgmod
                        gate_on = bool(_cfgmod.gate_active())
                    except Exception:
                        gate_on = False
                    if not gate_on:
                        await send({"type": "websocket.close", "code": 1008})
                        return
            else:
                if not guard.companion_request_allowed(path, headers, client_ip):
                    if presented or not expose_public:
                        has_session = "rei_session=" in headers.get("cookie", "")
                        status = 403 if (presented or has_session) else 401
                        body = (
                            b'{"ok":false,"error":"companion token is not permitted on this route"}'
                            if status == 403
                            else b'{"ok":false,"error":"companion token required"}'
                        )
                        await _send_response(send, status, b"application/json; charset=utf-8", body)
                        return
                    try:
                        import config as _cfgmod
                        gate_on = bool(_cfgmod.gate_active())
                    except Exception:
                        gate_on = False
                    if not gate_on:
                        await _send_response(
                            send,
                            401,
                            b"application/json; charset=utf-8",
                            b'{"ok":false,"error":"companion token required"}',
                        )
                        return

        require_token = (
            os.environ.get("LUNAX_REQUIRE_TOKEN") == "1"
            or os.environ.get("REI_REQUIRE_TOKEN") == "1"
        )
        if require_token and scope["type"] == "http" and not is_pair_or_health:
            if not guard.token_ok(headers, query):
                await _send_response(
                    send,
                    401,
                    b"text/plain; charset=utf-8",
                    b"Lunax token required. Open the URL from Lunax, or send X-Lunax-Token / X-Rei-Token.\n",
                )
                return
            if "rei_token=" in query or "lunax_token=" in query:
                tok = guard.token()
                cookie_lunax = ("lunax_token=%s; Path=/; HttpOnly; SameSite=Strict" % tok).encode("latin1")
                cookie_rei = ("rei_token=%s; Path=/; HttpOnly; SameSite=Strict" % tok).encode("latin1")

                async def send_cookie(message):
                    if message.get("type") == "http.response.start":
                        headers_out = list(message.get("headers") or [])
                        headers_out.append((b"set-cookie", cookie_lunax))
                        headers_out.append((b"set-cookie", cookie_rei))
                        message = dict(message)
                        message["headers"] = headers_out
                    await send(message)

                await self.app(scope, receive, send_cookie)
                return

        await self.app(scope, receive, send)


def mount(app) -> None:
    from devices.api import mount_extras, router, shutdown_vision, startup_vision

    app.include_router(router)
    try:
        from lunax_workspace.routes import create_router as create_workspace_router
    except ImportError:
        from server.lunax_workspace.routes import create_router as create_workspace_router

    app.include_router(create_workspace_router(prefix="/api/lunax/workspace"))
    app.include_router(create_workspace_router(prefix="/lunax/workspace"))

    async def _shutdown_workspace() -> None:
        try:
            try:
                import lunax_workspace.orchestrator as _ws_orch
            except ImportError:
                import server.lunax_workspace.orchestrator as _ws_orch
            inst = getattr(_ws_orch, "_ORCHESTRATOR_SINGLETON", None)
            if inst is not None:
                await inst.shutdown()
        except Exception:
            pass

    app.add_middleware(LanOnly)
    app.router.on_startup.append(startup_vision)
    app.router.on_shutdown.append(shutdown_vision)
    app.router.on_shutdown.append(_shutdown_workspace)
    mount_extras()
