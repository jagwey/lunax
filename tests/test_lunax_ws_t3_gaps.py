"""T3 gap features of the Lunax workspace server: session rename/delete, branch list,
project scripts, reasoning effort, image attachments and commit/push for a worktree."""
from __future__ import annotations

import asyncio
import base64
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path
from typing import Any

from fastapi import FastAPI
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[1]
for p in (ROOT, ROOT / "server"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

from lunax_workspace import ProviderAdapter, TurnResult, WorkspaceOrchestrator, create_router  # noqa: E402
from lunax_workspace.extras import ATTACH_MAX_BYTES, ATTACH_MAX_JSON_BYTES  # noqa: E402
from lunax_workspace.turn_options import claude_turn_args, codex_turn_args  # noqa: E402

API = "/api/lunax/workspace"
PNG_1PX = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="
)
_NO_WIN = {"creationflags": getattr(subprocess, "CREATE_NO_WINDOW", 0)} if os.name == "nt" else {}


def _git(cwd: Path, *args: str) -> str:
    res = subprocess.run(["git", *args], cwd=str(cwd), capture_output=True, text=True, check=True, **_NO_WIN)
    return res.stdout.strip()


class RecordingAdapter(ProviderAdapter):
    provider_id = "rec"
    name = "Recording"
    supports_resume = False
    supports_effort = True
    supports_images = True

    def __init__(self) -> None:
        self.seen: list[dict[str, Any]] = []

    async def discover(self) -> dict[str, Any]:
        return {"id": self.provider_id, "name": self.name, "installed": True, "auth_status": "ready", "models": []}

    async def run_turn(self, session, prompt, cwd, emit, cancel_event, resume_id=None, on_handle=None, approval_callback=None):
        self.seen.append({"session": dict(session), "prompt": prompt})
        await emit("assistant_message", "ok", None)
        return TurnResult(duration_ms=1)


class WorkspaceT3GapTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = Path(tempfile.mkdtemp(prefix="lunax-t3gaps-"))
        self.repo = self.tmp / "repo"
        self.repo.mkdir()
        _git(self.repo, "init", "-b", "main")
        _git(self.repo, "config", "user.name", "Lunax Test")
        _git(self.repo, "config", "user.email", "test@lunax.local")
        (self.repo / "a.txt").write_text("one\n", encoding="utf-8")
        _git(self.repo, "add", "-A")
        _git(self.repo, "commit", "-m", "init")
        _git(self.repo, "branch", "release")
        self.orch = WorkspaceOrchestrator(state_dir=self.tmp / "state", providers={})
        self.adapter = RecordingAdapter()
        self.orch.register_provider(self.adapter)
        app = FastAPI()
        app.include_router(create_router(self.orch))
        self.client = TestClient(app)
        self.client.__enter__()
        r = self.client.post(f"{API}/projects", json={"path": str(self.repo), "name": "repo"})
        self.assertEqual(r.status_code, 200, r.text)
        self.pid = r.json()["project"]["id"]

    def tearDown(self) -> None:
        self.client.__exit__(None, None, None)
        asyncio.run(self.orch.shutdown())
        shutil.rmtree(self.tmp, ignore_errors=True)

    def _session(self, use_worktree: bool = True) -> dict[str, Any]:
        r = self.client.post(f"{API}/sessions", json={"project_id": self.pid, "provider_id": "rec", "use_worktree": use_worktree})
        self.assertEqual(r.status_code, 200, r.text)
        return r.json()["session"]

    def _wait_done(self, sid: str) -> None:
        deadline = time.monotonic() + 10
        while time.monotonic() < deadline:
            st = self.client.get(f"{API}/sessions/{sid}").json()["session"]["status"]
            if st in ("completed", "error", "cancelled"):
                return
            time.sleep(0.05)
        self.fail("turn did not finish")

    def test_rename_and_delete_session(self) -> None:
        sess = self._session()
        r = self.client.patch(f"{API}/sessions/{sess['id']}", json={"title": "  Yeni   ad  "})
        self.assertEqual(r.status_code, 200, r.text)
        self.assertEqual(r.json()["session"]["title"], "Yeni ad")
        self.assertEqual(self.client.patch(f"{API}/sessions/{sess['id']}", json={"title": "   "}).status_code, 400)
        wt = Path(sess["worktree_path"])
        self.assertTrue(wt.is_dir())
        r = self.client.delete(f"{API}/sessions/{sess['id']}")
        self.assertEqual(r.status_code, 200, r.text)
        self.assertFalse(wt.exists())
        self.assertEqual(self.client.get(f"{API}/sessions/{sess['id']}").status_code, 404)
        self.assertEqual(self.client.delete(f"{API}/sessions/{sess['id']}").status_code, 404)

    def test_delete_dirty_worktree_needs_force(self) -> None:
        sess = self._session()
        (Path(sess["worktree_path"]) / "new.txt").write_text("x\n", encoding="utf-8")
        r = self.client.delete(f"{API}/sessions/{sess['id']}")
        self.assertEqual(r.status_code, 409, r.text)
        self.assertEqual(r.json()["detail"]["code"], "worktree_dirty")
        r = self.client.delete(f"{API}/sessions/{sess['id']}?force=true")
        self.assertEqual(r.status_code, 200, r.text)

    def test_force_delete_never_removes_main_checkout(self) -> None:
        sess = self._session()
        self.orch.store.update_session(sess["id"], worktree_path=str(self.repo))
        r = self.client.delete(f"{API}/sessions/{sess['id']}?force=true")
        self.assertEqual(r.status_code, 409, r.text)
        self.assertTrue((self.repo / "a.txt").is_file())
        self.assertTrue((self.repo / ".git").is_dir())

    def test_branches_hide_agent_worktrees(self) -> None:
        _git(self.repo, "tag", "main")
        self._session()
        data = self.client.get(f"{API}/projects/{self.pid}/branches").json()
        self.assertEqual(data["current"], "main")
        self.assertIn("release", data["branches"])
        self.assertFalse(any(b.startswith("lunax/agent-") for b in data["branches"]))

    def test_merge_into_branch_in_other_worktree(self) -> None:
        dest = self.tmp / "release checkout"
        _git(self.repo, "worktree", "add", str(dest), "release")
        (self.repo / "local.txt").write_text("keep\n", encoding="utf-8")
        sess = self._session()
        wt = Path(sess["worktree_path"])
        (wt / "new.txt").write_text("release only\n", encoding="utf-8")
        endpoint = f"{API}/sessions/{sess['id']}"
        invalid = self.client.post(f"{endpoint}/merge-request", json={"target_branch": "HEAD~1"})
        self.assertEqual(invalid.status_code, 400, invalid.text)
        diff = self.client.get(f"{endpoint}/diff", params={"target_branch": "release"})
        self.assertEqual(diff.status_code, 200, diff.text)
        self.assertIn("release only", diff.json()["diff"])
        request = self.client.post(f"{endpoint}/merge-request", json={"target_branch": "release"})
        self.assertEqual(request.status_code, 200, request.text)
        approval_id = request.json()["approval"]["id"]
        result = self.client.post(f"{API}/approvals/{approval_id}/decide", json={"decision": "approve"})
        self.assertEqual(result.status_code, 200, result.text)
        self.assertTrue(result.json()["result"]["merged"], result.text)
        self.assertTrue((dest / "new.txt").is_file())
        self.assertFalse((self.repo / "new.txt").exists())
        self.assertEqual((self.repo / "local.txt").read_text(encoding="utf-8"), "keep\n")
        self.assertEqual(self.client.delete(endpoint).status_code, 200)

    def test_merge_into_unchecked_branch(self) -> None:
        _git(self.repo, "tag", "release")
        sess = self._session()
        (Path(sess["worktree_path"]) / "release.txt").write_text("release\n", encoding="utf-8")
        request = self.client.post(f"{API}/sessions/{sess['id']}/merge-request", json={"target_branch": "release"})
        self.assertEqual(request.status_code, 200, request.text)
        approval_id = request.json()["approval"]["id"]
        result = self.client.post(f"{API}/approvals/{approval_id}/decide", json={"decision": "approve"})
        self.assertTrue(result.json()["result"]["merged"], result.text)
        self.assertEqual(_git(self.repo, "show", "refs/heads/release:release.txt"), "release")
        self.assertEqual(_git(self.repo, "symbolic-ref", "--short", "HEAD"), "main")
        self.assertNotIn("branch refs/heads/release", _git(self.repo, "worktree", "list", "--porcelain"))

    def test_project_scripts_are_normalized(self) -> None:
        scripts = [{"name": " test ", "command": "npm test"}, {"name": "TEST", "command": "dup"}, {"name": "", "command": "x"}, "bad"]
        r = self.client.patch(f"{API}/projects/{self.pid}", json={"settings": {"scripts": scripts, "keep": 1}})
        self.assertEqual(r.status_code, 200, r.text)
        settings = r.json()["project"]["settings"]
        self.assertEqual(settings["scripts"], [{"name": "test", "command": "npm test"}])
        self.assertEqual(settings["keep"], 1)

    def test_run_saved_project_script(self) -> None:
        command = "echo lunax-saved-script"
        settings = {"scripts": [{"name": "test", "command": command}]}
        saved = self.client.patch(f"{API}/projects/{self.pid}", json={"settings": settings})
        self.assertEqual(saved.status_code, 200, saved.text)
        sess = self._session()
        result = self.client.post(f"{API}/terminal/run", json={
            "project_id": self.pid, "session_id": sess["id"], "script_name": "test",
            "command": "echo unexpected-override",
        })
        self.assertEqual(result.status_code, 200, result.text)
        run = result.json()["run"]
        deadline = time.monotonic() + 10
        while run["status"] == "running" and time.monotonic() < deadline:
            time.sleep(0.05)
            run = self.orch.store.get_terminal_run(run["id"])
        self.assertEqual(run["status"], "completed", run)
        self.assertEqual(run["stdout"].strip(), "lunax-saved-script")
        self.assertEqual(Path(run["cwd"]), Path(sess["worktree_path"]))

    def test_attachments_and_effort_reach_provider(self) -> None:
        up = self.client.post(f"{API}/attachments", json={"name": "s.png", "mime": "image/png", "data_base64": base64.b64encode(PNG_1PX).decode()})
        self.assertEqual(up.status_code, 200, up.text)
        att = up.json()["attachment"]
        sess = self._session(use_worktree=False)
        r = self.client.post(f"{API}/sessions/{sess['id']}/message", json={"prompt": "bak", "effort": "high", "attachments": [att["id"]]})
        self.assertEqual(r.status_code, 200, r.text)
        self._wait_done(sess["id"])
        seen = self.adapter.seen[-1]["session"]
        self.assertEqual(seen["turn_effort"], "high")
        self.assertEqual(len(seen["turn_images"]), 1)
        self.assertTrue(Path(seen["turn_images"][0]).is_file())
        self.assertNotIn(str(self.repo), seen["turn_images"][0])
        self.assertNotIn("turn_effort", self.client.get(f"{API}/sessions/{sess['id']}").json()["session"])
        bad = self.client.post(f"{API}/sessions/{sess['id']}/message", json={"prompt": "x", "effort": "ultra"})
        self.assertEqual(bad.status_code, 422)
        too_many = self.client.post(f"{API}/sessions/{sess['id']}/message", json={"prompt": "x", "attachments": [att["id"]] * 7})
        self.assertIn(too_many.status_code, (400, 422))
        self.assertEqual(self.client.delete(f"{API}/attachments/{att['id']}").status_code, 200)
        self.assertEqual(self.client.delete(f"{API}/attachments/{att['id']}").status_code, 404)

    def test_attachment_rejects_spoofed_or_unknown_type(self) -> None:
        fake = base64.b64encode(b"<svg></svg>").decode()
        self.assertEqual(self.client.post(f"{API}/attachments", json={"mime": "image/png", "data_base64": fake}).status_code, 400)
        self.assertEqual(self.client.post(f"{API}/attachments", json={"mime": "image/svg+xml", "data_base64": fake}).status_code, 400)
        self.assertEqual(self.client.delete(f"{API}/attachments/..%2Fsecret").status_code, 404)

    def test_attachment_limits_apply_to_body_and_decoded_image(self) -> None:
        oversized = PNG_1PX.ljust(ATTACH_MAX_BYTES + 1, b"\x00")
        payload = {"mime": "image/png", "data_base64": base64.b64encode(oversized).decode()}
        self.assertEqual(self.client.post(f"{API}/attachments", json=payload).status_code, 400)
        body = b" " * (ATTACH_MAX_JSON_BYTES + 1)
        self.assertEqual(self.client.post(f"{API}/attachments", content=body).status_code, 413)

    def test_provider_flags(self) -> None:
        img = str(self.tmp / "x.png")
        Path(img).write_bytes(PNG_1PX)
        args, prompt = claude_turn_args({"turn_effort": "max", "turn_images": [img]}, "hi")
        self.assertEqual(args[:2], ["--effort", "max"])
        self.assertEqual(args[2:], ["--input-format", "stream-json"])
        content = json.loads(prompt)["message"]["content"]
        self.assertEqual(content[0], {"type": "text", "text": "hi"})
        self.assertEqual(content[1]["source"]["media_type"], "image/png")
        self.assertEqual(base64.b64decode(content[1]["source"]["data"]), PNG_1PX)
        cargs = codex_turn_args({"turn_effort": "max", "turn_images": [img]})
        self.assertEqual(cargs[:2], ["-c", "model_reasoning_effort=xhigh"])
        self.assertIn(f"--image={img}", cargs)
        self.assertEqual(codex_turn_args({}), [])
        providers = {p["id"]: p for p in self.client.get(f"{API}/providers?refresh=true").json()["providers"]}
        self.assertTrue(providers["rec"]["supports_effort"])
        self.assertTrue(providers["rec"]["supports_images"])

    def test_commit_and_push_worktree(self) -> None:
        origin = self.tmp / "origin.git"
        _git(self.tmp, "init", "--bare", str(origin))
        _git(self.repo, "remote", "add", "origin", str(origin))
        sess = self._session()
        wt = Path(sess["worktree_path"])
        st = self.client.get(f"{API}/sessions/{sess['id']}/git").json()
        self.assertTrue(st["has_origin"])
        self.assertIsNone(st["upstream"])
        self.assertEqual(self.client.post(f"{API}/sessions/{sess['id']}/git/commit", json={"message": "x"}).status_code, 400)
        (wt / "b.txt").write_text("two\n", encoding="utf-8")
        r = self.client.post(f"{API}/sessions/{sess['id']}/git/commit", json={"message": "add b"})
        self.assertEqual(r.status_code, 200, r.text)
        self.assertTrue(r.json()["sha"])
        push = f"{API}/sessions/{sess['id']}/git/push"
        self.assertEqual(self.client.post(push).status_code, 422)
        self.assertEqual(self.client.post(push, json={"confirmed": False}).status_code, 422)
        r = self.client.post(push, json={"confirmed": True})
        self.assertEqual(r.status_code, 200, r.text)
        self.assertIn(sess["worktree_branch"], _git(origin, "branch", "--list"))
        self.assertTrue(self.client.get(f"{API}/sessions/{sess['id']}/git").json()["upstream"])
        plain = self._session(use_worktree=False)
        self.assertEqual(self.client.post(f"{API}/sessions/{plain['id']}/git/push", json={"confirmed": True}).status_code, 400)


if __name__ == "__main__":
    unittest.main()
