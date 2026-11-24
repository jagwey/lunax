"""Interactive PTY terminals for Lunax workspace sessions (T3 Code style).

The manager tests run on a fake backend so they pass on every machine. The real-shell test
skips when there is no PTY backend (Windows without pywinpty).
"""
from __future__ import annotations

import asyncio
import concurrent.futures
import queue
import shutil
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path
from types import SimpleNamespace
from typing import Any

from fastapi import FastAPI
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

ROOT = Path(__file__).resolve().parents[1]
for p in (ROOT, ROOT / "server"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

from lunax_workspace import ProviderAdapter, TurnResult, WorkspaceOrchestrator, create_router  # noqa: E402
from lunax_workspace import pty_manager as pm  # noqa: E402
from lunax_workspace import routes_terminal as rt  # noqa: E402

API = "/api/lunax/workspace"


class FakeProc:
    """A tiny echo shell: `echo X` prints X, everything is line based."""

    def __init__(self, argv, cwd, env, rows, cols) -> None:
        self.argv, self.cwd, self.env = argv, cwd, env
        self.size = (rows, cols)
        self.pid = 4242
        self._q: queue.Queue = queue.Queue()
        self._alive = True
        self._line = ""
        self._q.put("PS> ")

    def read(self):
        try:
            item = self._q.get(timeout=0.2)
        except queue.Empty:
            return "" if self._alive else None
        return item

    def write(self, data: str) -> None:
        for ch in data:
            if ch in "\r\n":
                cmd, self._line = self._line.strip(), ""
                if cmd.startswith("echo "):
                    self._q.put(cmd[5:] + "\r\n")
                if cmd == "exit":
                    self.kill()
                    return
                self._q.put("PS> ")
            else:
                self._line += ch

    def resize(self, rows: int, cols: int) -> None:
        self.size = (rows, cols)

    def alive(self) -> bool:
        return self._alive

    def exit_code(self):
        return None if self._alive else 0

    def kill(self) -> None:
        if self._alive:
            self._alive = False
            self._q.put(None)


class IdleAdapter(ProviderAdapter):
    provider_id = "idle"
    name = "Idle"
    supports_resume = False

    async def discover(self) -> dict[str, Any]:
        return {"id": self.provider_id, "name": self.name, "installed": True, "auth_status": "ready", "models": []}

    async def run_turn(self, session, prompt, cwd, emit, cancel_event, resume_id=None, on_handle=None, approval_callback=None):
        return TurnResult(duration_ms=1)


class Clock:
    def __init__(self) -> None:
        self.now = 1000.0

    def __call__(self) -> float:
        return self.now


def _wait_for(pred, timeout: float = 5.0) -> bool:
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        if pred():
            return True
        time.sleep(0.02)
    return False


class PtyManagerTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = Path(tempfile.mkdtemp(prefix="lunax-pty-"))
        self.clock = Clock()
        self.mgr = pm.PtyManager(max_terminals=2, idle_seconds=60, clock=self.clock, factory=FakeProc)

    def tearDown(self) -> None:
        self.mgr.shutdown()
        shutil.rmtree(self.tmp, ignore_errors=True)

    def test_spawn_write_read_resize_kill(self) -> None:
        term = self.mgr.spawn("s1", str(self.tmp), 30, 100)
        self.assertEqual(term.proc.cwd, str(self.tmp))
        self.assertEqual(term.proc.env.get("TERM"), "xterm-256color")
        self.assertTrue(term.proc.argv)
        term.write("echo hi\r")
        self.assertTrue(_wait_for(lambda: "hi\r\n" in term.scrollback()), term.scrollback())
        term.resize(40, 120)
        self.assertEqual(term.proc.size, (40, 120))
        term.resize("bad", 99999)
        self.assertEqual(term.proc.size, (24, 1000))
        self.assertTrue(self.mgr.kill(term.id))
        self.assertTrue(term.exited)
        self.assertIsNone(self.mgr.get(term.id))
        self.assertFalse(self.mgr.kill(term.id))

    def test_attach_gets_scrollback_and_live_output(self) -> None:
        term = self.mgr.spawn("s1", str(self.tmp))
        term.write("echo one\r")
        self.assertTrue(_wait_for(lambda: "one" in term.scrollback()))
        got: list[tuple[str, Any]] = []
        snap = term.attach(lambda kind, data: got.append((kind, data)))
        self.assertIn("one", snap)
        term.write("echo two\r")
        self.assertTrue(_wait_for(lambda: any(k == "out" and "two" in d for k, d in got)))
        term.write("exit\r")
        self.assertTrue(_wait_for(lambda: any(k == "exit" for k, _ in got)))

    def test_scrollback_is_capped(self) -> None:
        term = self.mgr.spawn("s1", str(self.tmp))
        big = "x" * 1000
        for _ in range(pm.SCROLLBACK_CHARS // 1000 + 20):
            term.proc._q.put(big)
        self.assertTrue(_wait_for(lambda: len(term.scrollback()) >= pm.SCROLLBACK_CHARS))
        time.sleep(0.2)
        self.assertLessEqual(len(term.scrollback()), pm.SCROLLBACK_CHARS)

    def test_cap_counts_live_terminals_only(self) -> None:
        a = self.mgr.spawn("s1", str(self.tmp))
        self.mgr.spawn("s2", str(self.tmp))
        with self.assertRaises(pm.PtyLimitError):
            self.mgr.spawn("s3", str(self.tmp))
        self.mgr.kill(a.id)
        self.mgr.spawn("s3", str(self.tmp))
        self.assertEqual(self.mgr.live_count(), 2)

    def test_concurrent_spawns_respect_the_cap(self) -> None:
        start = threading.Barrier(5)

        def slow_proc(*args):
            time.sleep(0.05)
            return FakeProc(*args)

        def spawn(i: int) -> bool:
            start.wait(timeout=5)
            try:
                manager.spawn(f"ses_{i}", str(self.tmp))
            except pm.PtyLimitError:
                return False
            return True

        manager = pm.PtyManager(max_terminals=2, factory=slow_proc)
        try:
            with concurrent.futures.ThreadPoolExecutor(max_workers=5) as pool:
                self.assertEqual(sum(pool.map(spawn, range(5))), 2)
        finally:
            manager.shutdown()

    def test_idle_reap_skips_attached(self) -> None:
        idle = self.mgr.spawn("s1", str(self.tmp))
        watched = self.mgr.spawn("s1", str(self.tmp))
        self.assertEqual([idle.index, watched.index], [1, 2])
        watched.attach(lambda *_: None)
        self.clock.now += 59
        self.assertEqual(self.mgr.reap(), [])
        self.clock.now += 2
        self.assertEqual(self.mgr.reap(), [idle.id])
        self.assertIsNotNone(self.mgr.get(watched.id))

    def test_stopping_shell_still_counts_toward_cap(self) -> None:
        started, release = threading.Event(), threading.Event()

        class SlowStop(FakeProc):
            def kill(self) -> None:
                started.set()
                release.wait(timeout=5)
                super().kill()

        manager = pm.PtyManager(max_terminals=1, factory=SlowStop)
        try:
            terminal = manager.spawn("s1", str(self.tmp))
            with concurrent.futures.ThreadPoolExecutor(max_workers=1) as pool:
                killing = pool.submit(manager.kill, terminal.id)
                try:
                    self.assertTrue(started.wait(timeout=5))
                    with self.assertRaises(pm.PtyLimitError):
                        manager.spawn("s2", str(self.tmp))
                finally:
                    release.set()
                self.assertTrue(killing.result(timeout=5))
            manager.spawn("s2", str(self.tmp))
        finally:
            manager.shutdown()

    def test_kill_session_and_restart(self) -> None:
        a = self.mgr.spawn("s1", str(self.tmp))
        b = self.mgr.restart(a.id, "s1", str(self.tmp))
        self.assertNotEqual(a.id, b.id)
        self.assertTrue(a.exited)
        self.assertEqual(self.mgr.kill_session("s1"), 1)
        self.assertEqual(self.mgr.list_for_session("s1"), [])

    def test_tickets_single_use_bound_and_expiring(self) -> None:
        t = self.mgr.issue_ticket("s1", "t1")
        self.assertFalse(self.mgr.redeem_ticket(t, "s1", "other"))
        t = self.mgr.issue_ticket("s1", "t1")
        self.assertTrue(self.mgr.redeem_ticket(t, "s1", "t1"))
        self.assertFalse(self.mgr.redeem_ticket(t, "s1", "t1"))
        t = self.mgr.issue_ticket("s1", "t1", ttl=5)
        self.clock.now += 6
        self.assertFalse(self.mgr.redeem_ticket(t, "s1", "t1"))
        self.assertFalse(self.mgr.redeem_ticket(None, "s1", "t1"))

    def test_unavailable_backend(self) -> None:
        mgr = pm.PtyManager(backend=(None, "pywinpty_missing"))
        info = mgr.availability()
        self.assertFalse(info["available"])
        self.assertEqual(info["reason"], "pywinpty_missing")
        with self.assertRaises(pm.PtyUnavailableError):
            mgr.spawn("s1", str(self.tmp))


@unittest.skipUnless(pm.detect_backend()[0], "no PTY backend (Windows needs pywinpty)")
class RealShellTests(unittest.TestCase):
    def test_echo_hi_in_real_shell(self) -> None:
        tmp = Path(tempfile.mkdtemp(prefix="lunax-pty-real-"))
        mgr = pm.PtyManager()
        try:
            term = mgr.spawn("s1", str(tmp), 24, 80)
            term.write("echo lunax_hi_42\r")
            self.assertTrue(_wait_for(lambda: term.scrollback().count("lunax_hi_42") >= 2, 15), term.scrollback()[-500:])
            term.resize(30, 100)
            mgr.kill(term.id)
            self.assertTrue(term.exited)
        finally:
            mgr.shutdown()
            shutil.rmtree(tmp, ignore_errors=True)


class TerminalRouteTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = Path(tempfile.mkdtemp(prefix="lunax-pty-api-"))
        self.repo = self.tmp / "repo"
        self.repo.mkdir()
        self.orch = WorkspaceOrchestrator(state_dir=self.tmp / "state", providers={})
        self.orch.register_provider(IdleAdapter())
        self.orch._pty_manager_obj = pm.PtyManager(max_terminals=3, factory=FakeProc)
        self.allow = True
        self.router = create_router(self.orch)
        self.router.lunax_terminal_owner_check = lambda conn: self.allow
        app = FastAPI()
        app.include_router(self.router)
        self.client = TestClient(app)
        self.client.__enter__()
        r = self.client.post(f"{API}/projects", json={"path": str(self.repo), "name": "repo"})
        self.assertEqual(r.status_code, 200, r.text)
        pid = r.json()["project"]["id"]
        r = self.client.post(f"{API}/sessions", json={"project_id": pid, "provider_id": "idle", "use_worktree": False})
        self.assertEqual(r.status_code, 200, r.text)
        self.sid = r.json()["session"]["id"]

    def tearDown(self) -> None:
        self.client.__exit__(None, None, None)
        asyncio.run(self.orch.shutdown())
        shutil.rmtree(self.tmp, ignore_errors=True)

    def _spawn(self) -> str:
        r = self.client.post(f"{API}/sessions/{self.sid}/terminals", json={"rows": 20, "cols": 90})
        self.assertEqual(r.status_code, 200, r.text)
        body = r.json()
        self.assertTrue(body["availability"]["available"])
        return body["terminal"]["id"]

    def _ws(self, tid: str, **kw):
        return self.client.websocket_connect(f"{API}/sessions/{self.sid}/terminals/{tid}/ws", **kw)

    def test_owner_check_blocks_http(self) -> None:
        self.allow = False
        r = self.client.get(f"{API}/sessions/{self.sid}/terminals")
        self.assertEqual(r.status_code, 403)
        self.assertEqual(r.json()["detail"]["code"], "terminal_owner_only")
        r = self.client.post(f"{API}/sessions/{self.sid}/terminals", json={})
        self.assertEqual(r.status_code, 403)

    def test_missing_worktree_never_opens_a_shell_in_project_root(self) -> None:
        self.orch.store.update_session(self.sid, worktree_path=str(self.tmp / "missing worktree"))
        response = self.client.post(f"{API}/sessions/{self.sid}/terminals", json={})
        self.assertEqual(response.status_code, 409)
        self.assertEqual(self.orch.pty_manager.live_count(), 0)

    def test_ws_rejects_missing_bad_and_reused_ticket(self) -> None:
        tid = self._spawn()
        with self._ws(tid) as ws:
            ws.send_json({"type": "auth", "ticket": "nope"})
            self.assertEqual(ws.receive_json()["code"], "auth")
            with self.assertRaises(WebSocketDisconnect) as ctx:
                ws.receive_json()
            self.assertEqual(ctx.exception.code, 4401)
        ticket = self.client.post(f"{API}/sessions/{self.sid}/terminals/{tid}/ticket").json()["ticket"]
        with self._ws(tid) as ws:
            ws.send_json({"type": "in", "data": ticket})
            self.assertEqual(ws.receive_json()["code"], "auth")
        with self._ws(tid) as ws:
            ws.send_json({"type": "auth", "ticket": ticket})
            self.assertEqual(ws.receive_json()["type"], "hello")
        with self._ws(tid) as ws:
            ws.send_json({"type": "auth", "ticket": ticket})
            self.assertEqual(ws.receive_json()["code"], "auth")

    def test_ws_rejects_cross_origin(self) -> None:
        tid = self._spawn()
        with self.assertRaises(WebSocketDisconnect) as ctx:
            with self._ws(tid, headers={"origin": "http://evil.example"}) as ws:
                ws.receive_json()
        self.assertEqual(ctx.exception.code, 4403)

    def test_ws_session_roundtrip_and_reconnect(self) -> None:
        tid = self._spawn()
        ticket = self.client.post(f"{API}/sessions/{self.sid}/terminals/{tid}/ticket").json()["ticket"]
        with self._ws(tid, headers={"origin": "http://testserver"}) as ws:
            ws.send_json({"type": "auth", "ticket": ticket})
            hello = ws.receive_json()
            self.assertEqual(hello["type"], "hello")
            ws.send_json({"type": "resize", "rows": 33, "cols": 111})
            ws.send_json({"type": "in", "data": "echo hi\r"})
            seen = ""
            while "hi\r\n" not in seen:
                msg = ws.receive_json()
                if msg["type"] == "out":
                    seen += msg["data"]
        term = self.orch.pty_manager.get(tid)
        self.assertEqual(term.proc.size, (33, 111))
        self.assertTrue(_wait_for(lambda: term.clients == 0))
        ticket = self.client.post(f"{API}/sessions/{self.sid}/terminals/{tid}/ticket").json()["ticket"]
        with self._ws(tid) as ws:
            ws.send_json({"type": "auth", "ticket": ticket})
            self.assertIn("hi\r\n", ws.receive_json()["scrollback"])

    def test_restart_kill_cap_and_session_delete(self) -> None:
        tid = self._spawn()
        r = self.client.post(f"{API}/sessions/{self.sid}/terminals/{tid}/restart")
        self.assertEqual(r.status_code, 200, r.text)
        new_id = r.json()["terminal"]["id"]
        self.assertNotEqual(new_id, tid)
        self._spawn()
        self._spawn()
        r = self.client.post(f"{API}/sessions/{self.sid}/terminals", json={})
        self.assertEqual(r.status_code, 429)
        r = self.client.delete(f"{API}/sessions/{self.sid}/terminals/{new_id}")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(len(r.json()["terminals"]), 2)
        r = self.client.delete(f"{API}/sessions/{self.sid}")
        self.assertEqual(r.status_code, 200, r.text)
        self.assertEqual(self.orch.pty_manager.live_count(), 0)

    def test_unavailable_backend_reports_reason(self) -> None:
        self.orch._pty_manager_obj = pm.PtyManager(backend=(None, "pywinpty_missing"))
        r = self.client.get(f"{API}/sessions/{self.sid}/terminals")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json()["availability"]["reason"], "pywinpty_missing")
        r = self.client.post(f"{API}/sessions/{self.sid}/terminals", json={})
        self.assertEqual(r.status_code, 503)
        self.assertEqual(r.json()["detail"]["code"], "pywinpty_missing")


class OwnerCheckTests(unittest.TestCase):
    def _conn(self, host: str, headers: dict[str, str] | None = None) -> Any:
        return SimpleNamespace(client=SimpleNamespace(host=host), headers=headers or {}, cookies={})

    def test_forwarded_or_lan_never_owner_without_cookie(self) -> None:
        self.assertFalse(rt.default_owner_check(self._conn("127.0.0.1", {"x-forwarded-for": "8.8.8.8"})))
        self.assertFalse(rt.default_owner_check(self._conn("192.168.1.50", {"x-lunax-token": "anything"})))

    def test_origin_check(self) -> None:
        ok = SimpleNamespace(headers={"origin": "http://127.0.0.1:8000", "host": "127.0.0.1:8000"})
        bad = SimpleNamespace(headers={"origin": "http://evil.example", "host": "127.0.0.1:8000"})
        none = SimpleNamespace(headers={"host": "127.0.0.1:8000"})
        self.assertTrue(rt.origin_ok(ok))
        self.assertFalse(rt.origin_ok(bad))
        self.assertTrue(rt.origin_ok(none))
        bad.headers["x-forwarded-host"] = "evil.example"
        self.assertFalse(rt.origin_ok(bad))
        ok.scope = {"scheme": "wss"}
        self.assertFalse(rt.origin_ok(ok))

    def test_loopback_requires_a_local_target_host(self) -> None:
        self.assertFalse(rt._direct_loopback(self._conn("127.0.0.1", {"host": "example.test:8000"})))
        self.assertTrue(rt._direct_loopback(self._conn("127.0.0.1", {"host": "[::1]:8000"})))


if __name__ == "__main__":
    unittest.main()
