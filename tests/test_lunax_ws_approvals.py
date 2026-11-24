"""Tool approval flow for Lunax workspace "Güvenli" sessions (T3 Code style).

A fake provider asks for permission through the same callback the Claude adapter uses, so the
whole park, decide, resume path runs without a CLI. The Claude adapter itself is driven by a fake
subprocess that speaks the stream-json control protocol.
"""
from __future__ import annotations

import asyncio
import json
import shutil
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path
from typing import Any
from unittest import mock

from fastapi import FastAPI
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[1]
for p in (ROOT, ROOT / "server"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

from lunax_workspace import ProviderAdapter, TurnResult, WorkspaceOrchestrator, create_router  # noqa: E402
from lunax_workspace import tool_approvals as ta  # noqa: E402
from lunax_workspace.providers.claude_code import ClaudeCodeAdapter  # noqa: E402
from lunax_workspace.providers.codex import CodexAdapter  # noqa: E402

API = "/api/lunax/workspace"
_NO_WIN = {"creationflags": 0x08000000} if sys.platform == "win32" else {}


def _git(cwd: Path, *args: str) -> None:
    subprocess.run(["git", *args], cwd=str(cwd), capture_output=True, text=True, check=True, **_NO_WIN)


class ToolAdapter(ProviderAdapter):
    """Asks for each planned tool call through approval_callback, records the answers."""

    provider_id = "toolfake"
    name = "Tool fake"
    supports_resume = False

    def __init__(self) -> None:
        self.plan: list[list[tuple[str, dict[str, Any]]]] = []
        self.answers: list[tuple[str, bool]] = []

    async def discover(self) -> dict[str, Any]:
        return {"id": self.provider_id, "name": self.name, "installed": True, "auth_status": "ready", "models": []}

    async def run_turn(self, session, prompt, cwd, emit, cancel_event, resume_id=None, on_handle=None, approval_callback=None):
        calls = self.plan.pop(0) if self.plan else []
        for tool, tool_input in calls:
            info = ta.describe_tool_call(tool, tool_input)
            meta = ta.tool_approval_metadata(tool, tool_input, info)
            ok = await approval_callback(ta.TOOL_KIND, info["target"], tool, info["risk_level"], meta)
            self.answers.append((tool, bool(ok)))
        await emit("assistant_message", "ok", None)
        return TurnResult(duration_ms=1)


class ApprovalFlowTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = Path(tempfile.mkdtemp(prefix="lunax-appr-"))
        self.repo = self.tmp / "repo"
        self.repo.mkdir()
        _git(self.repo, "init", "-b", "main")
        _git(self.repo, "config", "user.name", "Lunax Test")
        _git(self.repo, "config", "user.email", "test@lunax.local")
        (self.repo / "a.txt").write_text("one\n", encoding="utf-8")
        _git(self.repo, "add", "-A")
        _git(self.repo, "commit", "-m", "init")
        self.orch = WorkspaceOrchestrator(state_dir=self.tmp / "state", providers={})
        self.adapter = ToolAdapter()
        self.orch.register_provider(self.adapter)
        self.owner_ok = True
        router = create_router(self.orch)
        router.lunax_owner_check = lambda req: self.owner_ok
        app = FastAPI()
        app.include_router(router)
        self.client = TestClient(app)
        self.client.__enter__()
        r = self.client.post(f"{API}/projects", json={"path": str(self.repo), "name": "repo"})
        self.assertEqual(r.status_code, 200, r.text)
        self.pid = r.json()["project"]["id"]

    def tearDown(self) -> None:
        self.client.__exit__(None, None, None)
        asyncio.run(self.orch.shutdown())
        shutil.rmtree(self.tmp, ignore_errors=True)

    # helpers -------------------------------------------------------------
    def _session(self) -> str:
        r = self.client.post(f"{API}/sessions", json={
            "project_id": self.pid, "provider_id": "toolfake", "use_worktree": False, "permission_mode": "supervised",
        })
        self.assertEqual(r.status_code, 200, r.text)
        return r.json()["session"]["id"]

    def _send(self, sid: str, calls: list[tuple[str, dict[str, Any]]]) -> None:
        self.adapter.plan.append(calls)
        r = self.client.post(f"{API}/sessions/{sid}/message", json={"prompt": "go"})
        self.assertEqual(r.status_code, 200, r.text)

    def _pending(self, sid: str, n: int = 1, timeout: float = 10.0) -> list[dict[str, Any]]:
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            aps = self.client.get(f"{API}/approvals", params={"status": "pending", "session_id": sid}).json()["approvals"]
            if len(aps) >= n:
                return aps
            time.sleep(0.03)
        self.fail(f"no {n} pending approval(s)")

    def _wait_done(self, sid: str) -> dict[str, Any]:
        deadline = time.monotonic() + 15
        while time.monotonic() < deadline:
            sess = self.client.get(f"{API}/sessions/{sid}").json()["session"]
            if sess["status"] in ("completed", "error", "cancelled"):
                return sess
            time.sleep(0.03)
        self.fail("turn did not finish")

    def _decide(self, ap_id: str, decision: str, **extra: Any):
        return self.client.post(f"{API}/approvals/{ap_id}/decide", json={"decision": decision, **extra})

    def _approval(self, ap_id: str) -> dict[str, Any]:
        got = self.orch.store.get_approval(ap_id)
        self.assertIsNotNone(got)
        return got

    # tests ---------------------------------------------------------------
    def test_approve_resumes_turn_and_card_fields(self) -> None:
        sid = self._session()
        self._send(sid, [("Bash", {"command": "rm -rf build <x>"})])
        ap = self._pending(sid)[0]
        self.assertEqual(ap["kind"], "tool_permission")
        self.assertEqual(ap["tool"]["tool_name"], "Bash")
        self.assertEqual(ap["tool"]["scope"], "command")
        self.assertIn("rm -rf build", ap["target"])
        sess = self.client.get(f"{API}/sessions/{sid}").json()["session"]
        self.assertEqual(sess["status"], "awaiting_approval")
        r = self._decide(ap["id"], "approve")
        self.assertEqual(r.status_code, 200, r.text)
        self.assertEqual(self._wait_done(sid)["status"], "completed")
        self.assertEqual(self.adapter.answers, [("Bash", True)])
        self.assertEqual(self._approval(ap["id"])["status"], "approved")

    def test_deny_returns_false_and_turn_still_completes(self) -> None:
        sid = self._session()
        self._send(sid, [("Write", {"file_path": "a.txt", "content": "two\n"})])
        ap = self._pending(sid)[0]
        self.assertEqual(ap["tool"]["preview_kind"], "diff")
        self.assertEqual(self._decide(ap["id"], "deny", note="no").status_code, 200)
        self.assertEqual(self._wait_done(sid)["status"], "completed")
        self.assertEqual(self.adapter.answers, [("Write", False)])
        self.assertEqual(self._approval(ap["id"])["status"], "denied")

    def test_timeout_denies(self) -> None:
        self.orch.approval_timeout_s = 0.3
        sid = self._session()
        self._send(sid, [("Bash", {"command": "ls"})])
        ap = self._pending(sid)[0]
        self._wait_done(sid)
        self.assertEqual(self.adapter.answers, [("Bash", False)])
        got = self._approval(ap["id"])
        self.assertEqual(got["status"], "denied")
        self.assertEqual(got["decided_by"], "timeout")

    def test_always_allow_is_session_scoped(self) -> None:
        sid = self._session()
        self._send(sid, [("Bash", {"command": "ls"}), ("Bash", {"command": "pwd"}), ("Edit", {"file_path": "a.txt", "old_string": "one", "new_string": "two"})])
        ap = self._pending(sid)[0]
        r = self._decide(ap["id"], "approve_always")
        self.assertEqual(r.status_code, 200, r.text)
        self.assertTrue(r.json()["result"]["remembered"])
        # The second Bash is auto-allowed; the Edit is another scope and still asks.
        edit = self._pending(sid)[0]
        self.assertEqual(edit["tool"]["scope"], "edit")
        self._decide(edit["id"], "deny")
        self._wait_done(sid)
        self.assertEqual(self.adapter.answers, [("Bash", True), ("Bash", True), ("Edit", False)])
        self.assertEqual(self.orch.approval_scopes(sid), ["command"])
        # Another session is not affected.
        other = self._session()
        self._send(other, [("Bash", {"command": "ls"})])
        ap2 = self._pending(other)[0]
        self._decide(ap2["id"], "deny")
        self._wait_done(other)
        self.assertEqual(self.adapter.answers[-1], ("Bash", False))
        self.assertEqual(self.orch.approval_scopes(other), [])

    def test_always_allow_is_limited_to_the_specific_mcp_tool(self) -> None:
        sid = self._session()
        first, second = "mcp__files__list", "mcp__files__delete"
        self._send(sid, [(first, {}), (first, {}), (second, {})])
        pending = self._pending(sid)[0]
        self.assertEqual(self._decide(pending["id"], "approve", remember=True).status_code, 200)
        pending = self._pending(sid)[0]
        self.assertEqual(pending["tool"]["tool_name"], second)
        self._decide(pending["id"], "deny")
        self._wait_done(sid)
        self.assertEqual(self.adapter.answers, [(first, True), (first, True), (second, False)])

    def test_only_owner_can_decide(self) -> None:
        sid = self._session()
        self._send(sid, [("Bash", {"command": "ls"})])
        ap = self._pending(sid)[0]
        self.owner_ok = False
        r = self._decide(ap["id"], "approve")
        self.assertEqual(r.status_code, 403)
        self.assertIn("approval_owner_only", r.text)
        self.assertEqual(self._approval(ap["id"])["status"], "pending")
        self.owner_ok = True
        self._decide(ap["id"], "deny")
        self._wait_done(sid)

    def test_real_owner_check_refuses_lan_without_master_token(self) -> None:
        sid = self._session()
        self._send(sid, [("Bash", {"command": "ls"})])
        ap = self._pending(sid)[0]
        app = FastAPI()
        app.include_router(create_router(self.orch))  # no override: the real check runs
        with TestClient(app, client=("192.168.1.50", 50000)) as lan:
            url = f"{API}/approvals/{ap['id']}/decide"
            self.assertEqual(lan.post(url, json={"decision": "approve"}).status_code, 403)
            bad = lan.post(url, json={"decision": "approve"}, headers={"X-Lunax-Token": "wrong"})
            self.assertEqual(bad.status_code, 403)
        self.assertEqual(self._approval(ap["id"])["status"], "pending")
        self._decide(ap["id"], "deny")
        self._wait_done(sid)

    def test_orphaned_request_cannot_be_approved_or_remembered(self) -> None:
        sid = self._session()
        approval = self.orch.store.create_approval(
            session_id=sid, kind="tool_permission", target="echo hello", summary="Bash", metadata={"scope": "command"},
        )
        r = self._decide(approval["id"], "approve", remember=True)
        self.assertEqual(r.status_code, 409)
        self.assertEqual(self._approval(approval["id"])["status"], "denied")
        self.assertEqual(self.orch.approval_scopes(sid), [])

    def test_restart_denies_pending(self) -> None:
        sid = self._session()
        self._send(sid, [("Bash", {"command": "ls"})])
        ap = self._pending(sid)[0]
        self.orch.store.recover_interrupted_state()
        got = self._approval(ap["id"])
        self.assertEqual(got["status"], "denied")
        self.assertEqual(got["decided_by"], "restart")


class ToolDescribeTests(unittest.TestCase):
    def test_scopes(self) -> None:
        self.assertEqual(ta.tool_scope("Bash"), "command")
        self.assertEqual(ta.tool_scope("MultiEdit"), "edit")
        self.assertEqual(ta.tool_scope("WebFetch"), "web")
        self.assertEqual(ta.tool_scope("mcp__github__create_issue"), "mcp:github__create_issue")
        self.assertEqual(ta.tool_scope("Glob"), "tool:Glob")

    def test_edit_preview_is_a_diff(self) -> None:
        info = ta.describe_tool_call("Edit", {"file_path": "x.py", "old_string": "a = 1", "new_string": "a = 2"})
        self.assertEqual(info["preview_kind"], "diff")
        self.assertIn("-a = 1", info["preview"])
        self.assertIn("+a = 2", info["preview"])
        self.assertEqual(info["target"], "x.py")

    def test_reply_builders(self) -> None:
        ok = ta.claude_permission_reply("r1", True, {"command": "ls"})
        self.assertEqual(ok["response"]["response"], {"behavior": "allow", "updatedInput": {"command": "ls"}})
        no = ta.claude_permission_reply("r1", False, {})
        self.assertEqual(no["response"]["response"]["behavior"], "deny")
        err = ta.claude_control_error("r2", "nope")
        self.assertEqual(err["response"]["subtype"], "error")
        ev = {"type": "control_request", "request_id": "r3", "request": {"subtype": "can_use_tool", "tool_name": "Bash", "input": {"command": "ls"}, "tool_use_id": "t1"}}
        self.assertEqual(ta.parse_can_use_tool(ev)["tool_name"], "Bash")
        self.assertIsNone(ta.parse_can_use_tool({"type": "control_request", "request_id": "x", "request": {"subtype": "interrupt"}}))


class _FakeStdin:
    def __init__(self, on_line) -> None:
        self.lines: list[dict[str, Any]] = []
        self._buf = b""
        self._closed = False
        self._on_line = on_line

    def write(self, data: bytes) -> None:
        self._buf += data
        while b"\n" in self._buf:
            raw, self._buf = self._buf.split(b"\n", 1)
            obj = json.loads(raw.decode("utf-8"))
            self.lines.append(obj)
            self._on_line(obj)

    async def drain(self) -> None:
        return None

    def is_closing(self) -> bool:
        return self._closed

    def can_write_eof(self) -> bool:
        return True

    def write_eof(self) -> None:
        self._closed = True

    def close(self) -> None:
        self._closed = True


class _FakeClaudeProc:
    """Emits one can_use_tool request, then the result once the host answers it."""

    def __init__(self, argv: list[str], interactive: bool) -> None:
        self.argv = argv
        self.pid = 999
        self.returncode: int | None = None
        self.stdout = asyncio.StreamReader()
        self.stderr = asyncio.StreamReader()
        self.stderr.feed_eof()
        self.stdin = _FakeStdin(self._on_stdin)
        self.reply: dict[str, Any] | None = None
        if interactive:
            self._out({"type": "control_request", "request_id": "req-1", "request": {
                "subtype": "can_use_tool", "tool_name": "Bash", "input": {"command": "echo hi"}, "tool_use_id": "tu-1"}})
        else:
            self._finish()

    def _out(self, obj: dict[str, Any]) -> None:
        self.stdout.feed_data((json.dumps(obj) + "\n").encode("utf-8"))

    def _finish(self) -> None:
        self._out({"type": "result", "result": "done", "session_id": "s-1"})
        self.stdout.feed_eof()
        self.returncode = 0

    def _on_stdin(self, obj: dict[str, Any]) -> None:
        if obj.get("type") == "control_response":
            self.reply = obj
            self._finish()

    async def wait(self) -> int:
        return self.returncode or 0


class ProviderArgvTests(unittest.TestCase):
    def _run_claude(self, mode: str, decision: bool) -> tuple[_FakeClaudeProc, list[tuple]]:
        procs: list[_FakeClaudeProc] = []
        calls: list[tuple] = []

        async def fake_exec(*argv, **kw):
            proc = _FakeClaudeProc(list(argv), "--permission-prompt-tool" in argv)
            procs.append(proc)
            return proc

        async def cb(kind, target, summary, risk, meta):
            calls.append((kind, target, meta.get("scope"), meta.get("tool_use_id")))
            return decision

        async def emit(*a, **k):
            return None

        async def main() -> None:
            adapter = ClaudeCodeAdapter()
            with mock.patch.object(ClaudeCodeAdapter, "find_binary", return_value="claude"), \
                    mock.patch("asyncio.create_subprocess_exec", side_effect=fake_exec):
                res = await adapter.run_turn({"permission_mode": mode}, "hi", str(ROOT), emit, asyncio.Event(), approval_callback=cb)
            self.assertIsNone(res.error)

        asyncio.run(main())
        return procs[0], calls

    def test_claude_supervised_uses_permission_prompt_tool(self) -> None:
        proc, calls = self._run_claude("supervised", True)
        argv = proc.argv
        self.assertIn("--permission-prompt-tool", argv)
        self.assertEqual(argv[argv.index("--permission-prompt-tool") + 1], "stdio")
        self.assertEqual(argv[argv.index("--permission-mode") + 1], "default")
        self.assertEqual(argv[argv.index("--input-format") + 1], "stream-json")
        self.assertEqual(calls, [("tool_permission", "echo hi", "command", "tu-1")])
        self.assertEqual(proc.reply["response"]["response"]["behavior"], "allow")

    def test_claude_supervised_deny_reply(self) -> None:
        proc, _ = self._run_claude("supervised", False)
        self.assertEqual(proc.reply["response"]["request_id"], "req-1")
        self.assertEqual(proc.reply["response"]["response"]["behavior"], "deny")

    def test_claude_autonomous_has_no_prompt_flags(self) -> None:
        proc, calls = self._run_claude("autonomous", True)
        self.assertNotIn("--permission-prompt-tool", proc.argv)
        self.assertEqual(proc.argv[proc.argv.index("--permission-mode") + 1], "bypassPermissions")
        self.assertEqual(calls, [])

    def test_codex_supervised_is_read_only(self) -> None:
        self.assertEqual(CodexAdapter._map_sandbox("supervised"), "read-only")
        self.assertEqual(CodexAdapter._map_sandbox(None), "read-only")
        self.assertEqual(CodexAdapter._map_sandbox("autonomous"), "danger-full-access")
        seen: list[list[str]] = []

        async def fake_exec(*argv, **kw):
            seen.append(list(argv))
            raise RuntimeError("stop")

        async def emit(*a, **k):
            return None

        async def main() -> None:
            with mock.patch.object(CodexAdapter, "find_binary", return_value="codex"), \
                    mock.patch("asyncio.create_subprocess_exec", side_effect=fake_exec):
                with self.assertRaises(RuntimeError):
                    await CodexAdapter().run_turn({"permission_mode": "supervised"}, "hi", str(ROOT), emit, asyncio.Event(), resume_id="thread-1")

        asyncio.run(main())
        self.assertIn("sandbox_mode=read-only", seen[0])


if __name__ == "__main__":
    unittest.main()
