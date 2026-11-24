"""Checkpoints and turn revert for Lunax workspace sessions (T3 Code style)."""
from __future__ import annotations

import asyncio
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
from lunax_workspace import checkpoints as cp  # noqa: E402
from lunax_workspace.errors import ValidationError  # noqa: E402

API = "/api/lunax/workspace"
_NO_WIN = {"creationflags": getattr(subprocess, "CREATE_NO_WINDOW", 0)} if os.name == "nt" else {}


def _git(cwd: Path, *args: str) -> str:
    res = subprocess.run(["git", *args], cwd=str(cwd), capture_output=True, text=True, check=True, **_NO_WIN)
    return res.stdout.strip()


class EditingAdapter(ProviderAdapter):
    """Applies the file edits queued in `plan` to the turn cwd, like an agent would."""

    provider_id = "edit"
    name = "Editing"
    supports_resume = False

    def __init__(self) -> None:
        self.plan: list[dict[str, str | None]] = []
        self.hold: asyncio.Event | None = None

    async def discover(self) -> dict[str, Any]:
        return {"id": self.provider_id, "name": self.name, "installed": True, "auth_status": "ready", "models": []}

    async def run_turn(self, session, prompt, cwd, emit, cancel_event, resume_id=None, on_handle=None, approval_callback=None):
        if prompt == "ask first":
            await approval_callback("tool_permission", "echo hello", "Bash", "medium", {"scope": "command"})
        edits = self.plan.pop(0) if self.plan else {}
        for rel, text in edits.items():
            target = Path(cwd) / rel
            if text is None:
                target.unlink()
            else:
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_text(text, encoding="utf-8")
        if self.hold is not None:
            await self.hold.wait()
        await emit("assistant_message", "ok", None)
        return TurnResult(duration_ms=1)


def _tree(root: Path) -> dict[str, str]:
    out: dict[str, str] = {}
    for path in sorted(root.rglob("*")):
        rel = path.relative_to(root).as_posix()
        if rel == ".git" or rel.startswith(".git/") or not path.is_file():
            continue
        out[rel] = path.read_text(encoding="utf-8")
    return out


class WorkspaceCheckpointTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = Path(tempfile.mkdtemp(prefix="lunax-cp-"))
        self.repo = self.tmp / "repo"
        self.repo.mkdir()
        _git(self.repo, "init", "-b", "main")
        _git(self.repo, "config", "user.name", "Lunax Test")
        _git(self.repo, "config", "user.email", "test@lunax.local")
        (self.repo / "a.txt").write_text("one\n", encoding="utf-8")
        (self.repo / "keep.txt").write_text("keep\n", encoding="utf-8")
        (self.repo / ".gitignore").write_text("node_modules/\n.env\n", encoding="utf-8")
        _git(self.repo, "add", "-A")
        _git(self.repo, "commit", "-m", "init")
        self.orch = WorkspaceOrchestrator(state_dir=self.tmp / "state", providers={})
        self.adapter = EditingAdapter()
        self.orch.register_provider(self.adapter)
        app = FastAPI()
        app.include_router(create_router(self.orch))
        self.client = TestClient(app)
        self.client.__enter__()
        r = self.client.post(f"{API}/projects", json={"path": str(self.repo), "name": "repo"})
        self.assertEqual(r.status_code, 200, r.text)
        self.pid = r.json()["project"]["id"]

    def tearDown(self) -> None:
        if self.adapter.hold is not None:
            self.adapter.hold.set()
        self.client.__exit__(None, None, None)
        asyncio.run(self.orch.shutdown())
        shutil.rmtree(self.tmp, ignore_errors=True)

    def _session(self, use_worktree: bool = True) -> dict[str, Any]:
        r = self.client.post(f"{API}/sessions", json={"project_id": self.pid, "provider_id": "edit", "use_worktree": use_worktree})
        self.assertEqual(r.status_code, 200, r.text)
        return r.json()["session"]

    def _wait_done(self, sid: str) -> None:
        deadline = time.monotonic() + 15
        while time.monotonic() < deadline:
            st = self.client.get(f"{API}/sessions/{sid}").json()["session"]["status"]
            if st in ("completed", "error", "cancelled"):
                return
            time.sleep(0.05)
        self.fail("turn did not finish")

    def _turn(self, sid: str, edits: dict[str, str | None]) -> None:
        self.adapter.plan.append(edits)
        r = self.client.post(f"{API}/sessions/{sid}/message", json={"prompt": "do it"})
        self.assertEqual(r.status_code, 200, r.text)
        self._wait_done(sid)

    def _restore(self, sid: str, turn: int):
        return self.client.post(f"{API}/sessions/{sid}/checkpoints/{turn}/restore", json={"confirmed": True})

    def test_restore_is_exact_and_keeps_ignored_files(self) -> None:
        sess = self._session()
        sid, wt = sess["id"], Path(sess["worktree_path"])
        (wt / "draft.txt").write_text("untracked before\n", encoding="utf-8")
        before = _tree(wt)
        self._turn(sid, {"a.txt": "changed\n", "new/deep/file.txt": "created\n", "keep.txt": None})
        (wt / "node_modules").mkdir()
        (wt / "node_modules" / "pkg.js").write_text("ignored\n", encoding="utf-8")
        (wt / ".env").write_text("SECRET=1\n", encoding="utf-8")
        self._turn(sid, {"a.txt": "changed again\n", "draft.txt": None})
        listing = self.client.get(f"{API}/sessions/{sid}/checkpoints").json()
        self.assertTrue(listing["supported"])
        self.assertEqual([c["turn"] for c in listing["checkpoints"]], [1, 2])
        preview = self.client.get(f"{API}/sessions/{sid}/checkpoints/1/preview")
        self.assertEqual(preview.status_code, 200, preview.text)
        paths = {f["path"] for f in preview.json()["files"]}
        self.assertTrue({"a.txt", "keep.txt", "draft.txt", "new/deep/file.txt"} <= paths)
        self.assertNotIn("node_modules/pkg.js", paths)
        head_before = _git(wt, "rev-parse", "HEAD")
        r = self._restore(sid, 1)
        self.assertEqual(r.status_code, 200, r.text)
        self.assertEqual(r.json()["dropped"], [1, 2])
        after = {k: v for k, v in _tree(wt).items() if not k.startswith("node_modules/") and k != ".env"}
        self.assertEqual(after, before)
        self.assertFalse((wt / "new").exists())
        self.assertEqual((wt / "node_modules" / "pkg.js").read_text(encoding="utf-8"), "ignored\n")
        self.assertEqual((wt / ".env").read_text(encoding="utf-8"), "SECRET=1\n")
        self.assertEqual(_git(wt, "rev-parse", "HEAD"), head_before)
        self.assertEqual(self.client.get(f"{API}/sessions/{sid}/checkpoints").json()["checkpoints"], [])
        events = self.client.get(f"{API}/sessions/{sid}").json()["events"]
        self.assertTrue(any(e.get("kind") == "checkpoint_restored" for e in events))
        self.assertEqual(self._restore(sid, 1).status_code, 404)

    def test_diff_between_checkpoints(self) -> None:
        sess = self._session()
        sid = sess["id"]
        self._turn(sid, {"a.txt": "two\n"})
        self._turn(sid, {"a.txt": "three\n"})
        r = self.client.get(f"{API}/sessions/{sid}/checkpoints/1/diff")
        self.assertEqual(r.status_code, 200, r.text)
        self.assertIn("+two", r.json()["diff"])
        r = self.client.get(f"{API}/sessions/{sid}/checkpoints/1/diff", params={"to": "2"})
        self.assertIn("+two", r.json()["diff"])
        r = self.client.get(f"{API}/sessions/{sid}/checkpoints/2/diff")
        self.assertIn("+three", r.json()["diff"])

    def test_restore_keeps_a_path_ignored_since_checkpoint(self) -> None:
        sess = self._session()
        sid, wt = sess["id"], Path(sess["worktree_path"])
        draft = wt / "taslak-ş.txt"
        draft.write_text("before\n", encoding="utf-8")
        self._turn(sid, {".gitignore": "taslak-ş.txt\n", draft.name: "ignored now\n", "new.txt": "new\n"})
        response = self._restore(sid, 1)
        self.assertEqual(response.status_code, 409, response.text)
        self.assertEqual(draft.read_text(encoding="utf-8"), "ignored now\n")
        self.assertTrue((wt / "new.txt").exists())
        listing = self.client.get(f"{API}/sessions/{sid}/checkpoints").json()
        self.assertEqual([item["turn"] for item in listing["checkpoints"]], [1])

    def test_restore_preserves_crlf_and_the_real_index(self) -> None:
        sess = self._session()
        sid, wt = sess["id"], Path(sess["worktree_path"])
        _git(wt, "config", "core.autocrlf", "true")
        name = "örnek dosya.txt"
        (wt / name).write_bytes(b"before\r\n")
        _git(wt, "add", "--", name)
        gitdir = _git(wt, "rev-parse", "--absolute-git-dir")
        index = Path(gitdir) / "index"
        before = index.read_bytes()
        self._turn(sid, {name: "after\n"})
        response = self._restore(sid, 1)
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual((wt / name).read_bytes(), b"before\r\n")
        self.assertEqual(index.read_bytes(), before)

    def test_restore_refused_with_pending_script_approval(self) -> None:
        sid = self._session()["id"]
        self._turn(sid, {"a.txt": "changed\n"})
        self.orch.store.create_approval(session_id=sid, kind="terminal_command", target="test", summary="test")
        listing = self.client.get(f"{API}/sessions/{sid}/checkpoints").json()
        self.assertTrue(listing["running"])
        self.assertEqual(self._restore(sid, 1).status_code, 409)

    def test_checkpoint_exists_before_provider_requests_approval(self) -> None:
        sid = self._session()["id"]
        response = self.client.post(f"{API}/sessions/{sid}/message", json={"prompt": "ask first"})
        self.assertEqual(response.status_code, 200, response.text)
        deadline = time.monotonic() + 15
        while not self.orch.store.list_approvals(status="pending", session_id=sid):
            if time.monotonic() >= deadline:
                self.fail("provider did not request approval")
            time.sleep(0.05)
        listing = self.client.get(f"{API}/sessions/{sid}/checkpoints").json()
        self.assertEqual([item["turn"] for item in listing["checkpoints"]], [1])
        self.assertTrue(listing["running"])
        self.assertEqual(self._restore(sid, 1).status_code, 409)
        self.assertEqual(self.client.post(f"{API}/sessions/{sid}/cancel").status_code, 200)

    def test_restore_refused_while_running(self) -> None:
        sess = self._session()
        sid = sess["id"]
        self._turn(sid, {"a.txt": "x\n"})
        self.adapter.hold = asyncio.Event()
        self.adapter.plan.append({"a.txt": "y\n"})
        self.assertEqual(self.client.post(f"{API}/sessions/{sid}/message", json={"prompt": "go"}).status_code, 200)
        deadline = time.monotonic() + 5
        while not self.client.get(f"{API}/sessions/{sid}/checkpoints").json()["running"]:
            if time.monotonic() > deadline:
                self.fail("session never ran")
            time.sleep(0.02)
        r = self._restore(sid, 1)
        self.assertEqual(r.status_code, 409, r.text)
        self.assertEqual(self.client.post(f"{API}/sessions/{sid}/cancel").status_code, 200)

    def test_main_checkout_is_refused(self) -> None:
        plain = self._session(use_worktree=False)
        self._turn(plain["id"], {"a.txt": "edited in main\n"})
        listing = self.client.get(f"{API}/sessions/{plain['id']}/checkpoints").json()
        self.assertFalse(listing["supported"])
        self.assertEqual(self._restore(plain["id"], 1).status_code, 400)
        sess = self._session()
        self._turn(sess["id"], {"a.txt": "wt\n"})
        self.orch.store.update_session(sess["id"], worktree_path=str(self.repo))
        self.assertEqual(self._restore(sess["id"], 1).status_code, 400)
        self.assertEqual((self.repo / "a.txt").read_text(encoding="utf-8"), "edited in main\n")

    def test_invalid_ids_and_confirm(self) -> None:
        sess = self._session()
        sid = sess["id"]
        self.assertEqual(self.client.get(f"{API}/sessions/{sid}/checkpoints/0/preview").status_code, 400)
        self.assertEqual(self.client.get(f"{API}/sessions/{sid}/checkpoints/abc/preview").status_code, 400)
        self.assertEqual(self.client.post(f"{API}/sessions/{sid}/checkpoints/1/restore", json={}).status_code, 422)
        with self.assertRaises(ValidationError):
            cp.valid_session_id("../ses_x")
        with self.assertRaises(ValidationError):
            cp.valid_turn("01")

    def test_prune_and_delete_drop_refs(self) -> None:
        sess = self._session()
        sid, wt = sess["id"], Path(sess["worktree_path"])

        async def make() -> None:
            for turn in range(1, 56):
                (wt / "a.txt").write_text(f"v{turn}\n", encoding="utf-8")
                await cp.create_checkpoint(wt, sid, turn)
            await cp.prune_checkpoints(wt, sid, keep=cp.MAX_CHECKPOINTS)

        asyncio.run(make())
        turns = [c["turn"] for c in asyncio.run(cp.list_checkpoints(wt, sid))]
        self.assertEqual(len(turns), 50)
        self.assertEqual(turns[0], 6)
        self.assertEqual(turns[-1], 55)
        self.assertEqual(self.client.delete(f"{API}/sessions/{sid}?force=true").status_code, 200)
        refs = _git(self.repo, "for-each-ref", f"{cp.REF_ROOT}/{sid}")
        self.assertEqual(refs, "")


if __name__ == "__main__":
    unittest.main()
