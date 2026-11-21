"""Mount Rei onto the Rei FastAPI app. Public IPs are refused.

REI_REQUIRE_TOKEN=1 (set by REI.bat) also asks for the token on the rest of
the dashboard. /health stays open for the launcher probe from this machine
and the LAN. REI_EXPOSE_PUBLIC=1 is the documented way to drop the LAN gate.
"""
from __future__ import annotations

import os
import sys
from pathlib import Path

_ROOT = Path(__file__).resolve().parents[1]
if str(_ROOT) not in sys.path:
    sys.path.insert(0, str(_ROOT))

from rei import guard  # noqa: E402


def _client_ip(scope) -> str:
    client = scope.get("client")
    if not client:
        return "testclient"
    return client[0] or "testclient"


class LanOnly:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope.get("type") not in ("http", "websocket"):
            await self.app(scope, receive, send)
            return
        client_ip = _client_ip(scope)
        if not guard.client_allowed(client_ip):
            if scope["type"] == "websocket":
                await send({"type": "websocket.close", "code": 1008})
                return
            body = b"Lunax listens on localhost and the LAN only. Set REI_EXPOSE_PUBLIC=1 to change that.\n"
            await send({
                "type": "http.response.start",
                "status": 403,
                "headers": [(b"content-type", b"text/plain; charset=utf-8")],
            })
            await send({"type": "http.response.body", "body": body})
            return
        path = scope.get("path") or ""
        method = str(scope.get("method") or "GET").upper()
        headers = {k.decode("latin1"): v.decode("latin1") for k, v in scope.get("headers") or []}
        query = (scope.get("query_string") or b"").decode("latin1")
        is_pair_or_health = scope["type"] == "http" and (
            path in ("/health", "/rei/health")
            or (path == "/pair" and method == "POST")
        )
        # Non-loopback LAN clients: even when REI_REQUIRE_LOGIN=0 keeps the local PC passwordless,
        # never expose desktop dashboard / vault / arbitrary routes to untrusted LAN peers without
        # either companion pairing authentication or an explicit login gate.
        if not guard.is_loopback(client_ip) and not is_pair_or_health:
            companion_ok = (
                scope["type"] == "http"
                and guard.companion_request_allowed(path, headers, client_ip)
            )
            ws_ok = scope["type"] == "websocket" and guard.token_ok(headers, query)
            if not companion_ok and not ws_ok:
                try:
                    import config as _cfgmod
                    gate_on = bool(_cfgmod.gate_active())
                except Exception:
                    gate_on = False
                if not gate_on and not guard.token_ok(headers, query):
                    if scope["type"] == "websocket":
                        await send({"type": "websocket.close", "code": 1008})
                        return
                    await send({
                        "type": "http.response.start",
                        "status": 401,
                        "headers": [(b"content-type", b"application/json; charset=utf-8")],
                    })
                    await send({
                        "type": "http.response.body",
                        "body": b'{"ok":false,"error":"companion token required"}',
                    })
                    return
        if os.environ.get("REI_REQUIRE_TOKEN") == "1" and scope["type"] == "http":
            if not is_pair_or_health:
                if not guard.token_ok(headers, query):
                    body = b"Lunax token required. Open the URL from REI.bat, or send X-Rei-Token.\n"
                    await send({
                        "type": "http.response.start",
                        "status": 401,
                        "headers": [(b"content-type", b"text/plain; charset=utf-8")],
                    })
                    await send({"type": "http.response.body", "body": body})
                    return
                if "rei_token=" in query:
                    token = guard.token()
                    cookie = ("rei_token=%s; Path=/; SameSite=Lax" % token).encode("latin1")

                    async def send_cookie(message):
                        if message.get("type") == "http.response.start":
                            headers_out = list(message.get("headers") or [])
                            headers_out.append((b"set-cookie", cookie))
                            message = dict(message)
                            message["headers"] = headers_out
                        await send(message)

                    await self.app(scope, receive, send_cookie)
                    return
        await self.app(scope, receive, send)


def mount(app) -> None:
    from devices.api import mount_extras, router, shutdown_vision, startup_vision

    app.include_router(router)
    app.add_middleware(LanOnly)
    app.router.on_startup.append(startup_vision)
    app.router.on_shutdown.append(shutdown_vision)
    mount_extras()
