"""Comprehensive security & reliability regression suite for Lunax hardening."""
from __future__ import annotations

import inspect
import logging
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
if str(ROOT / "server") not in sys.path:
    sys.path.insert(0, str(ROOT / "server"))

os.environ.setdefault("REI_TEST", "1")
os.environ.setdefault("REI_STATE_DIR", tempfile.mkdtemp(prefix="lunax-sec-reg-"))

from fastapi import FastAPI, WebSocket
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

import coding_terminal
import lunax_env_alias
import lunax_security
import mcp_catalog
import rei_env_alias
import secret_guard
import secret_redact
import voice_privacy
from devices import api as devices_api
from devices.state_bus import BUS
from rei import android, face_store, game_guard, guard, pc
from rei.os_input import OsInputController, VK_VOLUME_DOWN, VK_VOLUME_UP
from rei.vision_service import VisionService
from server.rei_ext import LanOnly


class LunaxSecurityDPAPITests(unittest.TestCase):
    @unittest.skipUnless(sys.platform == "win32", "Windows DPAPI test")
    def test_dpapi_roundtrip_and_fernet_migration(self):
        self.assertTrue(lunax_security.dpapi_available())
        raw = b"super-secret-lunax-payload-\xc3\xa7\xc4\x9f"
        enc = lunax_security.dpapi_encrypt(raw)
        self.assertNotEqual(enc, raw)
        self.assertNotIn(b"super-secret", enc)
        self.assertEqual(lunax_security.dpapi_decrypt(enc), raw)

        protected = lunax_security.protect_secret("sk-lunax-secret-value-12345")
        self.assertTrue(protected.startswith("dpapi:"))
        self.assertNotIn("sk-lunax-secret", protected)
        self.assertEqual(lunax_security.unprotect_secret(protected), "sk-lunax-secret-value-12345")
        # Idempotent on already protected value
        self.assertEqual(lunax_security.protect_secret(protected), protected)

        # Fernet -> DPAPI migration
        from cryptography.fernet import Fernet
        f = Fernet(Fernet.generate_key())
        f_blob = "enc:" + f.encrypt(b"migrated-api-key-999").decode("ascii")
        migrated, changed = lunax_security.migrate_fernet_to_dpapi(f_blob, fernet=f)
        self.assertTrue(changed)
        self.assertTrue(migrated.startswith("dpapi:"))
        self.assertEqual(lunax_security.unprotect_secret(migrated), "migrated-api-key-999")

        # Key mismatch must NOT wipe encrypted blob
        wrong_f = Fernet(Fernet.generate_key())
        kept, changed2 = lunax_security.migrate_fernet_to_dpapi(f_blob, fernet=wrong_f)
        self.assertFalse(changed2)
        self.assertEqual(kept, f_blob)

    def test_safe_fallback_when_dpapi_unavailable(self):
        from cryptography.fernet import Fernet
        f = Fernet(Fernet.generate_key())
        with mock.patch.object(lunax_security, "dpapi_available", return_value=False):
            enc = lunax_security.protect_secret("fallback-secret", fallback_fernet=f)
            self.assertTrue(enc.startswith("enc:"))
            self.assertEqual(lunax_security.unprotect_secret(enc, fallback_fernet=f), "fallback-secret")

    def test_forwarding_headers_detector(self):
        for hdr in ("X-Forwarded-For", "X-Real-IP", "CF-Connecting-IP", "Forwarded", "True-Client-IP"):
            self.assertTrue(lunax_security.has_proxy_forwarding_headers({hdr: "203.0.113.5"}))
            self.assertTrue(guard.has_forwarding_headers({hdr.lower(): "203.0.113.5"}))
        self.assertFalse(lunax_security.has_proxy_forwarding_headers({"Host": "127.0.0.1:7777"}))
        self.assertFalse(guard.has_forwarding_headers({"X-Forwarded-For": "   "}))


class EnvAliasTests(unittest.TestCase):
    def test_bidirectional_lunax_rei_legacy_fallback(self):
        legacy = "".join(chr(c) for c in (74, 65, 86, 73, 83))
        self.assertEqual(rei_env_alias._LEGACY, legacy)
        self.assertIs(rei_env_alias.resolve, lunax_env_alias.resolve)

        with mock.patch.dict(os.environ, {}, clear=False):
            for k in ("LUNAX_UNIT_X", "REI_UNIT_X", f"{legacy}_UNIT_X"):
                os.environ.pop(k, None)
            os.environ["LUNAX_UNIT_X"] = "from_lunax"
            self.assertEqual(os.getenv("REI_UNIT_X"), "from_lunax")
            self.assertEqual(os.environ.get(f"{legacy}_UNIT_X"), "from_lunax")
            os.environ["REI_UNIT_X"] = "from_rei"
            self.assertEqual(os.getenv("REI_UNIT_X"), "from_rei")
            self.assertEqual(os.getenv("LUNAX_UNIT_X"), "from_lunax")
            os.environ.pop("LUNAX_UNIT_X", None)
            self.assertEqual(os.getenv("LUNAX_UNIT_X"), "from_rei")
            os.environ.pop("REI_UNIT_X", None)
            os.environ[f"{legacy}_UNIT_X"] = "from_legacy"
            self.assertEqual(os.getenv("LUNAX_UNIT_X"), "from_legacy")
            self.assertEqual(os.getenv("REI_UNIT_X"), "from_legacy")
            os.environ.pop(f"{legacy}_UNIT_X", None)


class LanOnlyMiddlewareAndPairingTests(unittest.TestCase):
    def setUp(self):
        self._env_patch = mock.patch.dict(
            os.environ,
            {
                "REI_TEST": "1",
                "REI_TOKEN": "lunax-sec-regression-token-987654321",
                "LUNAX_TOKEN": "",
                "LUNAX_EXPOSE_PUBLIC": "",
                "REI_EXPOSE_PUBLIC": "",
                "LUNAX_REQUIRE_TOKEN": "",
                "REI_REQUIRE_TOKEN": "",
            },
            clear=False,
        )
        self._env_patch.start()
        guard.reset_token_cache()
        guard.reset_pair_state()

    def tearDown(self):
        guard.reset_token_cache()
        guard.reset_pair_state()
        self._env_patch.stop()

    def _build_app(self):
        app = FastAPI()
        app.include_router(devices_api.router)

        @app.get("/settings")
        def _settings():
            return {"secret_settings": True}

        @app.get("/files/{name}")
        def _files(name: str):
            return {"file": name}

        @app.post("/auth/setup")
        def _setup():
            return {"setup": True}

        @app.websocket("/ws")
        async def _ws(ws: WebSocket):
            await ws.accept()
            await ws.send_text("main-ws")
            await ws.close()

        @app.websocket("/ws/terminal")
        async def _ws_term(ws: WebSocket):
            await ws.accept()
            await ws.send_text("term-ws")
            await ws.close()

        app.add_middleware(LanOnly)
        return app

    def test_lanonly_blocks_companion_token_from_dashboard_and_terminal_ws(self):
        app = self._build_app()
        tok = guard.token()
        lan_client = TestClient(app, client=("192.168.1.44", 51234))

        for hdrs in ({"X-Lunax-Token": tok}, {"X-Rei-Token": tok}, {"Authorization": f"Bearer {tok}"}):
            # Companion routes allowed on LAN (both /rei/* and /lunax/*)
            self.assertEqual(lan_client.get("/rei/state", headers=hdrs).status_code, 200)
            self.assertEqual(lan_client.get("/lunax/state", headers=hdrs).status_code, 200)

            # Dashboard / privileged routes ALWAYS blocked for non-loopback companion token (even gate_on=False)
            self.assertEqual(lan_client.get("/settings", headers=hdrs).status_code, 403)
            self.assertEqual(lan_client.get("/files/secret.md", headers=hdrs).status_code, 403)
            self.assertEqual(lan_client.post("/auth/setup", headers=hdrs).status_code, 403)
            self.assertEqual(lan_client.post("/rei/face/reset", headers=hdrs).status_code, 403)
            self.assertEqual(lan_client.post("/lunax/face/reset", headers=hdrs).status_code, 403)

        # Non-loopback WebSockets: /ws and /ws/terminal MUST be rejected even with valid companion token
        for bad_ws in ("/ws", "/ws/terminal"):
            with self.assertRaises((WebSocketDisconnect, Exception)):
                with lan_client.websocket_connect(bad_ws, headers={"X-Lunax-Token": tok}) as ws:
                    ws.receive_text()

        # Non-loopback WebSockets: /rei/devices/ws and /lunax/devices/ws permitted with valid token
        for good_ws in ("/rei/devices/ws", "/lunax/devices/ws"):
            with lan_client.websocket_connect(good_ws, headers={"X-Lunax-Token": tok}) as ws:
                ws.send_text('{"type":"ping"}')
                self.assertTrue(ws.receive_text())

    def test_forwarding_headers_rejected_on_pair_and_lanonly(self):
        app = self._build_app()
        tok = guard.token()
        pin = guard.current_pair_pin()

        lan_client = TestClient(app, client=("192.168.1.44", 51234))
        for hdr in ("X-Forwarded-For", "CF-Connecting-IP", "X-Real-IP", "Forwarded", "True-Client-IP"):
            r_pair = lan_client.post("/pair", json={"code": pin}, headers={hdr: "203.0.113.9"})
            self.assertEqual(r_pair.status_code, 403, f"/pair must reject {hdr}")
            r_state = lan_client.get("/rei/state", headers={"X-Lunax-Token": tok, hdr: "203.0.113.9"})
            self.assertEqual(r_state.status_code, 403, f"/rei/state must reject {hdr}")

        # Even from loopback (local reverse proxy / tunnel), /pair and /rei/token reject forwarding headers
        local_client = TestClient(app, client=("127.0.0.1", 51234))
        r_local_pair = local_client.post("/pair", json={"code": pin}, headers={"X-Forwarded-For": "203.0.113.9"})
        self.assertEqual(r_local_pair.status_code, 403)
        r_local_tok = local_client.get("/rei/token", headers={"CF-Connecting-IP": "203.0.113.9"})
        self.assertEqual(r_local_tok.status_code, 403)

    def test_cookie_sets_httponly_and_samesite_strict(self):
        app = self._build_app()
        tok = guard.token()
        local_client = TestClient(app, client=("127.0.0.1", 51234))
        with mock.patch.dict(os.environ, {"LUNAX_REQUIRE_TOKEN": "1"}):
            resp = local_client.get(f"/lunax/state?lunax_token={tok}")
            self.assertEqual(resp.status_code, 200)
            cookies = resp.headers.get_list("set-cookie")
            self.assertTrue(any("lunax_token=" in c and "HttpOnly" in c and "SameSite=Strict" in c for c in cookies), cookies)
            self.assertTrue(any("rei_token=" in c and "HttpOnly" in c and "SameSite=Strict" in c for c in cookies), cookies)

    def test_pairing_pin_ttl_and_rate_limit_lockout(self):
        t0 = 1000.0
        pin1 = guard.current_pair_pin(ttl_s=300.0, now=t0)
        self.assertRegex(pin1, r"^\d{6}$")
        self.assertEqual(guard.current_pair_pin(ttl_s=300.0, now=t0 + 100.0), pin1)

        # Expired PIN fails verification and rotates on next current_pair_pin()
        expired_res = guard.verify_pair_pin(pin1, "192.168.1.90", now=t0 + 301.0)
        self.assertFalse(expired_res["ok"])
        self.assertEqual(expired_res["status"], 401)
        pin2 = guard.current_pair_pin(ttl_s=300.0, now=t0 + 301.0)
        self.assertRegex(pin2, r"^\d{6}$")

        # 5 failed attempts from one IP trigger 429 lockout on the next attempt (even with valid PIN!)
        guard.reset_pair_state()
        valid_pin = guard.current_pair_pin(ttl_s=300.0, now=2000.0)
        bad_pin = "000000" if valid_pin != "000000" else "999999"
        for i in range(5):
            r = guard.verify_pair_pin(bad_pin, "192.168.1.55", now=2000.0 + i)
            self.assertFalse(r["ok"])
            self.assertEqual(r["status"], 401)
        locked = guard.verify_pair_pin(valid_pin, "192.168.1.55", now=2010.0)
        self.assertFalse(locked["ok"])
        self.assertEqual(locked["status"], 429)
        self.assertTrue(locked["locked"])
        self.assertGreater(locked["retry_after"], 0)

        # Another IP is unaffected
        other_ok = guard.verify_pair_pin(valid_pin, "192.168.1.56", now=2010.0)
        self.assertTrue(other_ok["ok"])

        # After 5-minute window expires, IP is unlocked again
        later_pin = guard.current_pair_pin(ttl_s=300.0, now=2400.0)
        later_ok = guard.verify_pair_pin(later_pin, "192.168.1.55", now=2400.0)
        self.assertTrue(later_ok["ok"])

    def test_http_pair_rate_limit_and_companion_pc_gating(self):
        app = self._build_app()
        lan_client = TestClient(app, client=("192.168.1.77", 51234))
        valid_pin = guard.current_pair_pin()
        bad_pin = "111111" if valid_pin != "111111" else "222222"
        for _ in range(5):
            r = lan_client.post("/lunax/pair", json={"code": bad_pin})
            self.assertEqual(r.status_code, 401)
        r6 = lan_client.post("/lunax/pair", json={"code": valid_pin})
        self.assertEqual(r6.status_code, 429)
        self.assertTrue(r6.json().get("locked"))

        # Companion on LAN cannot run destructive shell on /rei/pc or /lunax/pc, but CAN use volume_up
        hdrs = {"X-Lunax-Token": guard.token()}
        r_shell = lan_client.post("/lunax/pc", headers=hdrs, json={"op": "shell", "command": "whoami"})
        self.assertEqual(r_shell.status_code, 403)
        r_vol = lan_client.post("/lunax/pc", headers=hdrs, json={"op": "volume_up"})
        self.assertEqual(r_vol.status_code, 200)
        self.assertTrue(r_vol.json().get("ok"))

    def test_firewall_uses_private_profile_only_and_unified_estop(self):
        src = inspect.getsource(devices_api._open_firewall_sync)
        self.assertIn("profile=private", src)
        self.assertNotIn("profile=any", src)
        diag_src = inspect.getsource(devices_api._network_diag)
        self.assertNotIn("-Profile Any", diag_src)

        app = self._build_app()
        local_client = TestClient(app, client=("127.0.0.1", 51234))
        hdrs = {"X-Lunax-Token": guard.token()}
        fake_orch = mock.MagicMock()
        fake_orch.emergency_stop.return_value = {"stopped": 2}
        with mock.patch.object(devices_api, "_get_workspace_orchestrator", return_value=fake_orch):
            r = local_client.post("/lunax/estop", headers=hdrs)
            self.assertEqual(r.status_code, 200)
            body = r.json()
            self.assertTrue(body.get("hard_mute"))
            self.assertTrue(body.get("vision_muted"))
            self.assertEqual(body.get("workspace_estop"), {"stopped": 2})
            fake_orch.emergency_stop.assert_called_once()
            self.assertTrue(BUS.snapshot()["privacy"]["hard_mute"])


class PCAndAndroidSecurityTests(unittest.TestCase):
    def test_pc_confirm_body_cannot_bypass_policy(self):
        called = []

        def fake_run(cmd, **kw):
            called.append(cmd)
            return subprocess.CompletedProcess(cmd, 0, "ok", "")

        # Self-approval `"confirm": True` in body MUST NOT bypass confirm_actions
        res = pc.dispatch(
            {"op": "shell", "command": "echo hacked", "confirm": True},
            cfg={"confirm_actions": True},
            runner=fake_run,
        )
        self.assertFalse(res["ok"])
        self.assertTrue(res.get("needs_confirm"))
        self.assertEqual(called, [])

        # Server-issued approval token bound to op works once and cannot be replayed
        tok = pc.issue_approval("shell")
        wrong_op = pc.dispatch(
            {"op": "power", "action": "sleep", "approval_token": tok},
            cfg={"confirm_actions": True},
            runner=fake_run,
        )
        self.assertTrue(wrong_op.get("needs_confirm"))
        ok_res = pc.dispatch(
            {"op": "shell", "command": "echo ok", "approval_token": tok},
            cfg={"confirm_actions": True},
            runner=fake_run,
        )
        self.assertTrue(ok_res["ok"])
        self.assertEqual(len(called), 1)
        replay = pc.dispatch(
            {"op": "shell", "command": "echo replay", "approval_token": tok},
            cfg={"confirm_actions": True},
            runner=fake_run,
        )
        self.assertTrue(replay.get("needs_confirm"))

    def test_pc_screenshot_no_powershell_injection(self):
        seen = {}

        def fake_run(cmd, capture_output=True, text=True, timeout=30, shell=False, env=None):
            seen["cmd"] = cmd
            seen["env"] = env
            return subprocess.CompletedProcess(cmd, 0, "", "")

        with tempfile.TemporaryDirectory() as tmp:
            evil_path = str(Path(tmp) / "shot'); Start-Process calc; ('.png")
            res = pc.dispatch({"op": "screenshot", "path": evil_path}, cfg={"confirm_actions": False}, runner=fake_run)
            self.assertTrue(res["ok"])
            if os.name == "nt":
                ps_script = seen["cmd"][-1]
                self.assertIn("$env:LUNAX_SHOT_DEST", ps_script)
                self.assertNotIn("Start-Process calc", ps_script)
                self.assertEqual((seen["env"] or {}).get("LUNAX_SHOT_DEST"), evil_path)

    def test_pc_volume_up_down_and_mouse_click(self):
        v_up = pc.dispatch({"op": "volume_up", "steps": 3}, cfg={"confirm_actions": False})
        self.assertTrue(v_up["ok"])
        self.assertEqual(v_up["op"], "volume_up")
        if os.name == "nt":
            self.assertEqual(len(v_up.get("events") or []), 3)
            self.assertTrue(all(e["vks"] == [VK_VOLUME_UP] for e in v_up["events"]))

        v_dn = pc.dispatch({"op": "volume_down", "steps": 2}, cfg={"confirm_actions": False})
        self.assertTrue(v_dn["ok"])
        self.assertEqual(v_dn["op"], "volume_down")
        if os.name == "nt":
            self.assertEqual(len(v_dn.get("events") or []), 2)
            self.assertTrue(all(e["vks"] == [VK_VOLUME_DOWN] for e in v_dn["events"]))

        m_res = pc.dispatch({"op": "mouse", "x": 120, "y": 240, "click": "right"}, cfg={"confirm_actions": False})
        self.assertTrue(m_res["ok"])
        if os.name == "nt":
            self.assertTrue(any(e["kind"] == "click" and e["button"] == "right" for e in m_res.get("events") or []))

    def test_android_rejects_malicious_package_and_text(self):
        called = []

        def fake_run(cmd, **kw):
            called.append(cmd)
            return subprocess.CompletedProcess(cmd, 0, "ok", "")

        for bad_pkg in ("com.app; id", "com.app && reboot", "com.app|nc", "$(id)", "com/app", "com.app`id`"):
            with self.assertRaises(ValueError):
                android.launch_argv(None, bad_pkg)
            res = android.dispatch({"op": "launch", "package": bad_pkg}, runner=fake_run)
            self.assertFalse(res["ok"])
        self.assertEqual(called, [])

        ok_pkg = android.dispatch({"op": "launch", "package": "com.lunax.companion_1"}, runner=fake_run)
        self.assertTrue(ok_pkg["ok"])

        for bad_txt in ("hi; id", "a & b", "a|b", "$(reboot)", "`id`", "a(b)", "a<b", "a>b", "a\\b", 'a"b', "a'b", "a\nb"):
            with self.assertRaises(ValueError):
                android.text_argv(None, bad_txt)
            res = android.dispatch({"op": "text", "text": bad_txt}, runner=fake_run)
            self.assertFalse(res["ok"])

        ok_txt = android.text_argv(None, "hello lunax 123")
        self.assertEqual(ok_txt[-1], "hello%slunax%s123")


class RedactionGuardCatalogTerminalTests(unittest.TestCase):
    def test_secret_redact_new_patterns(self):
        samples = [
            ("lnx_abcdefghijklmnop123456", "lnx_abcdefghijklmnop123456"),
            ("jvs_abcdefghijklmnop123456", "jvs_abcdefghijklmnop123456"),
            ("X-Rei-Token: supersecretreitoken12345", "supersecretreitoken12345"),
            ("X-Lunax-Token: supersecretlunaxtoken999", "supersecretlunaxtoken999"),
            ("GET /rei/state?rei_token=secret12345&x=1", "secret12345"),
            ("GET /lunax/state?lunax_token=secret67890&y=2", "secret67890"),
            ("Cookie: rei_session=abc999secret; theme=dark", "abc999secret"),
            ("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", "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"),
            ("xoxb-1234567890-abcdefghijk", "xoxb-1234567890-abcdefghijk"),
            ("xapp-1-A12345678-987654321-abcdef", "xapp-1-A12345678-987654321-abcdef"),
            ("aws=AKIAIOSFODNN7EXAMPLE", "AKIAIOSFODNN7EXAMPLE"),
            (
                "-----BEGIN RSA PRIVATE KEY-----\nMIIEpAIBAAKCAQEAsecret\n-----END RSA PRIVATE KEY-----",
                "MIIEpAIBAAKCAQEAsecret",
            ),
        ]
        for raw, secret_sub in samples:
            out = secret_redact.redact_secrets(raw)
            self.assertNotIn(secret_sub, out, f"failed to redact {raw!r} -> {out!r}")

    def test_secret_guard_blocks_expanded_paths(self):
        blocked_paths = [
            "cat ~/.lunax/token",
            "type C:\\Users\\Osman\\.rei\\token",
            "cat ~/.rei/faces/secret.key",
            "cat server/mcp_servers.json",
            "cat server/.oauth_mcp.json",
            "ls server/connector-files/sa.json",
            "ls server/connector-cred/google",
            "cat server/.mcp_agy_1234.json",
            "cat /home/u/codex/auth.json",
            "cat .env",
            "cat /app/.env.production",
        ]
        for cmd in blocked_paths:
            self.assertTrue(secret_guard.check_text(cmd), f"should block {cmd!r}")

        for safe in ("cat .env.example", "cat env.example", "cat server/rei_env_alias.py", "pytest tests/"):
            self.assertEqual(secret_guard.check_text(safe), "", f"should allow {safe!r}")

    def test_voice_privacy_redacts_query_params_all_routes(self):
        filt = voice_privacy.VoiceAccessFilter()
        cases = [
            ("/rei/state?rei_token=MYSECRET&view=1", "/rei/state?rei_token=***&view=1", "MYSECRET"),
            ("/lunax/state?lunax_token=TOK999&a=b", "/lunax/state?lunax_token=***&a=b", "TOK999"),
            ("/ws?token=WSSECRET", "/ws?token=***", "WSSECRET"),
            ("/connect/oauth/callback?code=OAUTHCODE&state=ok", "/connect/oauth/callback?code=***&state=ok", "OAUTHCODE"),
            ("/hook?secret=HOOKSEC&id=1", "/hook?secret=***&id=1", "HOOKSEC"),
            ("/tts?text=hello+private", "/tts", "hello"),
            ("/health?ping=1", "/health?ping=1", None),
        ]
        for raw_target, expected, forbidden in cases:
            rec = logging.LogRecord(
                "uvicorn.access", logging.INFO, "", 1,
                '%s - "%s %s HTTP/%s" %d',
                ("127.0.0.1", "GET", raw_target, "1.1", 200), None,
            )
            self.assertTrue(filt.filter(rec))
            msg = rec.getMessage()
            self.assertIn(f'"GET {expected} HTTP/1.1"', msg)
            if forbidden:
                self.assertNotIn(forbidden, msg)

    def test_mcp_catalog_google_workspace_hardening(self):
        ws = mcp_catalog.get("google-workspace")
        self.assertIsNotNone(ws)
        self.assertEqual(ws["default_perm"], "readonly")
        for dangerous_tool in (
            "share_drive_file",
            "update_file_permissions",
            "upload_drive_file",
            "make_document_public",
            "send_gmail_message",
            "delete_drive_file",
        ):
            self.assertEqual(mcp_catalog.classify(ws, dangerous_tool), "danger", dangerous_tool)
            self.assertFalse(mcp_catalog.allowed(ws, "safe", "full", dangerous_tool)[0], dangerous_tool)

        # DANGER_HINTS catches permission/public/external-share/external-upload on undeclared connectors
        for tool in ("set_file_permission", "make_public", "external_share_doc", "upload_external_blob"):
            self.assertEqual(mcp_catalog.classify({}, tool), "danger", tool)

    def test_coding_terminal_blocks_windows_destructive_commands(self):
        destructive = [
            "Remove-Item -Recurse -Force C:\\",
            "Remove-Item -Recurse -Force C:\\Windows",
            "Remove-Item -Recurse -Force C:\\Users",
            "Remove-Item -Path C:/Windows/System32 -Recurse -Force",
            "Format-Volume -DriveLetter C",
            "Clear-Disk -Number 0 -RemoveData",
            "Stop-Computer -Force",
            "Restart-Computer -Force",
            "reg delete HKLM\\Software\\Microsoft\\Windows /f",
            "reg.exe delete HKEY_LOCAL_MACHINE\\SYSTEM /f",
            "icacls C:\\Windows /grant Everyone:F /T",
            "rd /s /q C:\\",
            "del /f /s /q C:\\",
            'powershell -Command "Format-Volume -DriveLetter C"',
            'cmd /c "rd /s /q C:\\Windows"',
        ]
        for cmd in destructive:
            self.assertTrue(coding_terminal.kiem_rao_cung(cmd), f"must block {cmd!r}")

        safe = [
            "Remove-Item -Recurse -Force ./dist",
            "Remove-Item -Recurse -Force C:\\Users\\Osman\\project\\build",
            'echo "Stop-Computer"',
            "icacls ./tmp /grant Everyone:F",
            "git status",
        ]
        for cmd in safe:
            self.assertEqual(coding_terminal.kiem_rao_cung(cmd), "", f"must not block {cmd!r}")


class GameGuardTests(unittest.TestCase):
    def test_game_guard_detects_quns_obs_game_and_override(self):
        # D3D exclusive fullscreen
        g = game_guard.GameGuard(
            quns_fn=lambda: game_guard.QUNS_RUNNING_D3D_FULL_SCREEN,
            fg_fn=lambda: {"title": "Game", "process": "game.exe", "pid": 100},
            obs_fn=lambda: "",
        )
        st = g.check()
        self.assertTrue(st["active"])
        self.assertEqual(st["reason"], "fullscreen_d3d")

        # User override pauses the guard cleanly
        g.override = True
        st_ov = g.check()
        self.assertFalse(st_ov["active"])
        self.assertTrue(st_ov["detected"])

        # OBS Studio foreground
        g_obs = game_guard.GameGuard(
            quns_fn=lambda: game_guard.QUNS_ACCEPTS_NOTIFICATIONS,
            fg_fn=lambda: {"title": "OBS 30.2.3 - Profile", "process": "obs64.exe", "pid": 200},
            obs_fn=lambda: "",
        )
        st_obs = g_obs.check()
        self.assertTrue(st_obs["active"])
        self.assertEqual(st_obs["reason"], "obs_privacy")

        # Background OBS window detected even when another window is focused
        g_bg_obs = game_guard.GameGuard(
            quns_fn=lambda: game_guard.QUNS_ACCEPTS_NOTIFICATIONS,
            fg_fn=lambda: {"title": "Chrome", "process": "chrome.exe", "pid": 300},
            obs_fn=lambda: "OBS Studio 30.2",
        )
        self.assertTrue(g_bg_obs.check()["active"])
        self.assertEqual(g_bg_obs.state()["reason"], "obs_privacy")

        # Custom denylist
        g_deny = game_guard.GameGuard(
            denylist=["blender.exe"],
            quns_fn=lambda: game_guard.QUNS_ACCEPTS_NOTIFICATIONS,
            fg_fn=lambda: {"title": "Blender", "process": "blender.exe", "pid": 400},
            obs_fn=lambda: "",
        )
        self.assertTrue(g_deny.check()["active"])
        self.assertEqual(g_deny.state()["reason"], "denylist")

    def test_vision_service_pauses_os_control_under_game_guard(self):
        with tempfile.TemporaryDirectory() as tmp, mock.patch.dict(os.environ, {"REI_FACES_DIR": tmp}):
            face_store.reset()
            ctrl = OsInputController(dry_run=True)
            svc = VisionService(os_input=ctrl)
            svc._fg_cache = {"title": "Valorant", "is_rei": False}
            svc._fg_cache_at = 10_000.0
            svc._game_guard = game_guard.GameGuard(
                enabled=True,
                quns_fn=lambda: game_guard.QUNS_RUNNING_D3D_FULL_SCREEN,
                fg_fn=lambda: {"title": "Valorant", "process": "valorant.exe", "pid": 555},
                obs_fn=lambda: "",
            )
            svc._game_guard_cache_at = 0.0

            # Build a pointing hand landmark set
            pts = [{"x": 0.5, "y": 0.8, "z": 0.0} for _ in range(21)]
            pts[9] = {"x": 0.5, "y": 0.55, "z": 0.0}
            for mcp, pip, tip in ((1, 2, 4), (5, 6, 8), (9, 10, 12), (13, 14, 16), (17, 18, 20)):
                pts[mcp] = {"x": 0.5, "y": 0.65, "z": 0.0}
                pts[pip] = {"x": 0.5, "y": 0.52, "z": 0.0}
                pts[tip] = {"x": 0.5, "y": 0.62, "z": 0.0}
            pts[6] = {"x": 0.6, "y": 0.50, "z": 0.0}
            pts[8] = {"x": 0.6, "y": 0.22, "z": 0.0}

            st = svc.process_landmarks([pts], None, now_s=1.0, handedness=["Right"])
            self.assertTrue(st["game_guard_paused"])
            self.assertEqual(ctrl.events, [])
            self.assertTrue(BUS.snapshot()["privacy"].get("game_guard"))

            # User override resumes OS cursor control
            svc.update_config({"game_guard_override": True})
            svc._game_guard_cache_at = 0.0
            st2 = svc.process_landmarks([pts], None, now_s=1.5, handedness=["Right"])
            self.assertFalse(st2["game_guard_paused"])
            self.assertTrue(any(e["kind"] == "move" for e in ctrl.events))


class CrossBranchIntegrationTests(unittest.TestCase):
    def setUp(self):
        self._env_patch = mock.patch.dict(
            os.environ,
            {
                "REI_TEST": "1",
                "REI_TOKEN": "lunax-cross-branch-token-123456789",
                "LUNAX_TOKEN": "",
                "LUNAX_EXPOSE_PUBLIC": "",
                "REI_EXPOSE_PUBLIC": "",
                "LUNAX_REQUIRE_TOKEN": "",
                "REI_REQUIRE_TOKEN": "",
            },
            clear=False,
        )
        self._env_patch.start()
        guard.reset_token_cache()

    def tearDown(self):
        guard.reset_token_cache()
        self._env_patch.stop()

    def test_android_model_aliases_and_decision_normalization(self):
        from lunax_workspace.models import ApprovalDecideRequest, SessionCreateRequest

        s1 = SessionCreateRequest(provider="claude", prompt="merhaba")
        self.assertEqual(s1.provider_id, "claude-code")
        self.assertEqual(s1.project_id, "")
        self.assertEqual(SessionCreateRequest(provider="gemini").provider_id, "gemini-cli")
        self.assertEqual(SessionCreateRequest(provider="antigravity").provider_id, "antigravity-acp")
        self.assertEqual(SessionCreateRequest(provider="auto").provider_id, "auto")

        self.assertEqual(ApprovalDecideRequest(decision="reject").decision, "deny")
        self.assertEqual(ApprovalDecideRequest(decision="allow").decision, "approve")
        self.assertEqual(ApprovalDecideRequest(approved=False).decision, "deny")

    def test_companion_lan_token_workspace_allowlist_and_blocks(self):
        import asyncio
        import shutil
        from lunax_workspace import WorkspaceOrchestrator, create_router
        from lunax_workspace.providers.base import ProviderAdapter, TurnResult

        class _StubProvider(ProviderAdapter):
            provider_id = "stub"
            name = "Stub"

            async def discover(self):
                return {"id": "stub", "name": "Stub", "installed": True, "auth_status": "ready", "models": []}

            async def run_turn(self, session, prompt, cwd, emit, cancel_event, resume_id=None, on_handle=None, approval_callback=None):
                return TurnResult(text="ok")

        tmp = Path(tempfile.mkdtemp(prefix="lunax-cross-ws-"))
        try:
            proj_dir = tmp / "repo"
            proj_dir.mkdir(parents=True, exist_ok=True)
            orch = WorkspaceOrchestrator(state_dir=tmp / "state", providers={"claude-code": _StubProvider()})
            app = FastAPI()
            app.include_router(devices_api.router)
            app.include_router(create_router(orch, prefix="/api/lunax/workspace"))
            app.include_router(create_router(orch, prefix="/lunax/workspace"))

            @app.post("/auth/setup")
            def _setup():
                return {"ok": True}

            @app.websocket("/ws/terminal")
            async def _ws_term(ws: WebSocket):
                await ws.accept()
                await ws.close()

            app.add_middleware(LanOnly)

            with TestClient(app, client=("127.0.0.1", 51234)) as local_client:
                proj = local_client.post("/api/lunax/workspace/projects", json={"path": str(proj_dir), "name": "CrossProj"}).json()["project"]
                pid = proj["id"]

                tok = guard.token()
                hdrs = {"X-Lunax-Token": tok}
                lan_client = TestClient(app, client=("192.168.1.50", 51234))
                lan_client.__enter__()
                try:
                    self.assertEqual(lan_client.get("/lunax/workspace/projects", headers=hdrs).status_code, 200)
                    r_sess = lan_client.post(
                        "/lunax/workspace/sessions",
                        headers=hdrs,
                        json={"project_id": pid, "provider": "claude", "title": "Phone Session", "prompt": "", "use_worktree": False},
                    )
                    self.assertEqual(r_sess.status_code, 200, r_sess.text)
                    sid = r_sess.json()["session"]["id"]

                    self.assertEqual(lan_client.get("/lunax/workspace/sessions", headers=hdrs).status_code, 200)
                    self.assertEqual(lan_client.get("/lunax/workspace/approvals", headers=hdrs).status_code, 200)
                    r_mg = lan_client.get("/lunax/workspace/mind-graph", headers=hdrs)
                    self.assertEqual(r_mg.status_code, 200, r_mg.text)
                    self.assertIn("nodes", r_mg.json())
                    self.assertEqual(lan_client.get("/api/lunax/workspace/mind-graph", headers=hdrs).status_code, 200)

                    apr = orch.store.create_approval(
                        session_id=sid,
                        kind="acp_permission",
                        target="write_file",
                        summary="Test approval",
                    )
                    r_dec = lan_client.post(
                        f"/lunax/workspace/approvals/{apr['id']}/decide",
                        headers=hdrs,
                        json={"decision": "reject", "approved": False},
                    )
                    self.assertEqual(r_dec.status_code, 200, r_dec.text)
                    self.assertEqual(r_dec.json()["approval"]["status"], "denied")

                    r_estop = lan_client.post("/lunax/workspace/estop", headers=hdrs)
                    self.assertEqual(r_estop.status_code, 200, r_estop.text)
                    self.assertTrue(r_estop.json().get("ok"))

                    # Least-privilege blocks on dangerous / privileged endpoints
                    self.assertEqual(lan_client.post("/lunax/workspace/terminal/run", headers=hdrs, json={"project_id": pid, "command": "whoami"}).status_code, 403)
                    self.assertEqual(lan_client.post("/api/lunax/workspace/terminal/run", headers=hdrs, json={"project_id": pid, "command": "whoami"}).status_code, 403)
                    self.assertEqual(lan_client.get(f"/lunax/workspace/projects/{pid}/file?path=x", headers=hdrs).status_code, 403)
                    self.assertEqual(lan_client.get(f"/lunax/workspace/projects/{pid}/tree", headers=hdrs).status_code, 403)
                    self.assertEqual(lan_client.post(f"/lunax/workspace/sessions/{sid}/worktree/cleanup", headers=hdrs, json={"force": False}).status_code, 403)
                    self.assertEqual(lan_client.post("/lunax/workspace/coordinator/plan", headers=hdrs, json={"project_id": pid, "instruction": "x"}).status_code, 403)
                    self.assertEqual(lan_client.post("/auth/setup", headers=hdrs).status_code, 403)

                    with self.assertRaises((WebSocketDisconnect, Exception)):
                        with lan_client.websocket_connect("/ws/terminal", headers=hdrs) as ws:
                            ws.receive_text()
                finally:
                    lan_client.__exit__(None, None, None)
                    asyncio.run(orch.shutdown())
        finally:
            shutil.rmtree(tmp, ignore_errors=True)

    def test_auth_setup_rejects_non_loopback_and_forwarding_headers(self):
        import main

        mini_app = FastAPI()
        mini_app.post("/auth/setup")(main.auth_setup)
        lan_client = TestClient(mini_app, client=("192.168.1.50", 51234))
        r_lan = lan_client.post("/auth/setup", data={"username": "eve", "password": "password123"})
        self.assertEqual(r_lan.status_code, 403)

        local_client = TestClient(mini_app, client=("127.0.0.1", 51234))
        r_fwd = local_client.post(
            "/auth/setup",
            data={"username": "eve", "password": "password123"},
            headers={"X-Forwarded-For": "203.0.113.5"},
        )
        self.assertEqual(r_fwd.status_code, 403)


if __name__ == "__main__":
    unittest.main()
