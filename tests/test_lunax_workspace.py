"""Lunax Workspace arka uç motoru kapsamlı otomatik test paketi."""
from __future__ import annotations

import asyncio
import json
import os
import shutil
import subprocess
import sys
import tempfile
import textwrap
import time
import unittest
from pathlib import Path
from typing import Any, Callable

from fastapi import FastAPI
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
if str(ROOT / "server") not in sys.path:
    sys.path.insert(0, str(ROOT / "server"))

from lunax_workspace import (  # noqa: E402
    RESTART_INTERRUPTED_ERROR,
    AcpProviderAdapter,
    ProviderAdapter,
    TurnHandle,
    TurnResult,
    WorkspaceOrchestrator,
    WorkspaceStore,
    create_router,
    register_custom_acp_provider,
)
from lunax_workspace.providers.base import (  # noqa: E402
    ApprovalCallback,
    EmitFn,
    clean_subprocess_env,
    kill_process_tree,
    subprocess_kwargs,
)

CREATE_NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)


def _git_sync(cwd: Path, *args: str) -> str:
    kwargs = {"creationflags": CREATE_NO_WINDOW} if os.name == "nt" else {}
    res = subprocess.run(
        ["git", "-c", "core.quotepath=false", *args],
        cwd=str(cwd),
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        check=True,
        **kwargs,
    )
    return res.stdout.strip()


def _init_temp_git_repo(base_dir: Path, name: str = "demo_repo") -> Path:
    repo = base_dir / name
    repo.mkdir(parents=True, exist_ok=True)
    _git_sync(repo, "init", "-b", "main")
    _git_sync(repo, "config", "user.name", "Lunax Test")
    _git_sync(repo, "config", "user.email", "test@lunax.local")
    (repo / "README.md").write_text("# Lunax Demo Repo\nline-2\n", encoding="utf-8")
    (repo / "src").mkdir(exist_ok=True)
    (repo / "src" / "app.py").write_text("def greet():\n    return 'merhaba'\n", encoding="utf-8")
    _git_sync(repo, "add", "-A")
    _git_sync(repo, "commit", "-m", "initial commit")
    return repo


# ---------------------------------------------------------------------------
# Deterministik gerçek alt-süreç test adaptörü (API kredisi harcamaz)
# ---------------------------------------------------------------------------

_FAKE_WORKER_SCRIPT = textwrap.dedent(
    """
    import json, os, sys, time
    from pathlib import Path

    prompt = sys.stdin.read()
    cwd = Path(os.getcwd())
    cfg = json.loads(os.environ.get("LUNAX_FAKE_CFG", "{}"))
    delay = float(cfg.get("delay", 0.05))
    write_file = cfg.get("write_file")
    write_content = cfg.get("write_content", "hello")
    emit_secret = cfg.get("emit_secret", "")

    print(json.dumps({"event": "start", "cwd": str(cwd), "prompt_len": len(prompt)}), flush=True)
    steps = max(1, int(cfg.get("steps", 3)))
    for i in range(steps):
        time.sleep(delay)
        print(json.dumps({"event": "delta", "text": f"chunk-{i+1} "}), flush=True)

    if write_file:
        target = cwd / write_file
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(write_content, encoding="utf-8")
        print(json.dumps({"event": "wrote", "path": write_file}), flush=True)

    if emit_secret:
        print(json.dumps({"event": "delta", "text": f"secret={emit_secret}"}), flush=True)

    print(json.dumps({
        "event": "done",
        "text": f"Tamamlandı ({cfg.get('label', 'fake')}): {prompt[:40]}",
        "usage": {"input_tokens": 12, "output_tokens": 24},
    }), flush=True)
    """
).strip()


class DeterministicSubprocessAdapter(ProviderAdapter):
    """Gerçek Windows Python alt-süreci çalıştıran deterministik test sağlayıcısı."""

    supports_acp = False
    supports_resume = True

    def __init__(
        self,
        provider_id: str,
        *,
        delay: float = 0.05,
        steps: int = 3,
        write_file: str | None = None,
        write_content: str = "changed by agent\n",
        emit_secret: str = "",
    ) -> None:
        self.provider_id = provider_id
        self.name = f"Test Provider ({provider_id})"
        self.delay = delay
        self.steps = steps
        self.write_file = write_file
        self.write_content = write_content
        self.emit_secret = emit_secret

    async def discover(self) -> dict[str, Any]:
        return {
            "id": self.provider_id,
            "name": self.name,
            "installed": True,
            "binary_path": sys.executable,
            "version": "test-1.0",
            "auth_status": "ready",
            "auth_detail": "Deterministik test adaptörü hazır",
            "models": ["test-model"],
            "default_model": "test-model",
            "supports_acp": False,
            "supports_resume": True,
            "install_hint": "",
            "usage_info": {"metered_source": "test"},
            "note": "Yalnızca otomatik test içindir.",
        }

    async def run_turn(
        self,
        session: dict[str, Any],
        prompt: str,
        cwd: str,
        emit: EmitFn,
        cancel_event: asyncio.Event,
        resume_id: str | None = None,
        on_handle: Callable[[TurnHandle], None] | None = None,
        approval_callback: ApprovalCallback | None = None,
    ) -> TurnResult:
        started = time.monotonic()
        # Prompt içinde özel direktif varsa dosya adını/gecikmeyi özelleştirebiliriz
        write_file = self.write_file
        write_content = self.write_content
        delay = self.delay
        steps = self.steps
        for token in prompt.split():
            if token.startswith("WRITE_FILE="):
                write_file = token.split("=", 1)[1]
            elif token.startswith("WRITE_TEXT="):
                write_content = token.split("=", 1)[1] + "\n"
            elif token.startswith("DELAY="):
                delay = float(token.split("=", 1)[1])
            elif token.startswith("STEPS="):
                steps = int(token.split("=", 1)[1])

        if session.get("permission_mode") == "read_only":
            write_file = None

        cfg = {
            "label": self.provider_id,
            "delay": delay,
            "steps": steps,
            "write_file": write_file,
            "write_content": write_content,
            "emit_secret": self.emit_secret,
        }
        env = clean_subprocess_env({"LUNAX_FAKE_CFG": json.dumps(cfg)})
        proc = await asyncio.create_subprocess_exec(
            sys.executable,
            "-u",
            "-c",
            _FAKE_WORKER_SCRIPT,
            cwd=cwd,
            stdin=asyncio.subprocess.PIPE,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
            env=env,
            **subprocess_kwargs(new_group=True),
        )
        handle = TurnHandle(proc=proc, pid=proc.pid)
        if on_handle:
            on_handle(handle)

        if proc.stdin is not None:
            proc.stdin.write(prompt.encode("utf-8"))
            await proc.stdin.drain()
            if proc.stdin.can_write_eof():
                proc.stdin.write_eof()
            proc.stdin.close()

        async def _watch_cancel() -> None:
            await cancel_event.wait()
            if proc.returncode is None:
                await kill_process_tree(proc.pid)

        cancel_task = asyncio.create_task(_watch_cancel())
        chunks: list[str] = []
        final_text = ""
        usage: dict[str, Any] = {}

        try:
            assert proc.stdout is not None
            while True:
                raw = await proc.stdout.readline()
                if not raw:
                    break
                if cancel_event.is_set():
                    break
                line = raw.decode("utf-8", errors="replace").strip()
                if not line:
                    continue
                ev = json.loads(line)
                etype = ev.get("event")
                if etype == "start":
                    await emit("provider_init", f"started in {ev.get('cwd')}", ev)
                elif etype == "delta":
                    txt = str(ev.get("text") or "")
                    chunks.append(txt)
                    await emit("assistant_delta", txt, None)
                elif etype == "wrote":
                    await emit("tool_result", f"wrote {ev.get('path')}", ev)
                elif etype == "done":
                    final_text = str(ev.get("text") or "")
                    usage = dict(ev.get("usage") or {})
            await proc.wait()
        finally:
            cancel_task.cancel()
            try:
                await cancel_task
            except asyncio.CancelledError:
                pass

        elapsed = int((time.monotonic() - started) * 1000)
        if cancel_event.is_set():
            return TurnResult(text="".join(chunks), usage=usage, duration_ms=elapsed, cancelled=True)
        return TurnResult(
            text=final_text or "".join(chunks),
            provider_session_id=resume_id or f"ps_{self.provider_id}_1",
            usage=usage,
            duration_ms=elapsed,
            error=None if proc.returncode == 0 else f"exit={proc.returncode}",
        )


# ---------------------------------------------------------------------------
# Mock JSON-RPC 2.0 ACP Stdio Sunucusu (gerçek stdio protokolü testi için)
# ---------------------------------------------------------------------------

_MOCK_ACP_SERVER_SCRIPT = textwrap.dedent(
    """
    import json, sys

    def send(obj):
        sys.stdout.write(json.dumps(obj, ensure_ascii=False) + "\\n")
        sys.stdout.flush()

    pending_perm_id = None
    active_prompt_req = None

    for raw in sys.stdin:
        raw = raw.strip()
        if not raw:
            continue
        msg = json.loads(raw)
        if "method" in msg:
            method = msg["method"]
            req_id = msg.get("id")
            if method == "initialize":
                send({
                    "jsonrpc": "2.0",
                    "id": req_id,
                    "result": {
                        "protocolVersion": 1,
                        "agentInfo": {"name": "MockAcpAgent", "version": "0.1.0"},
                    },
                })
            elif method == "session/new":
                send({"jsonrpc": "2.0", "id": req_id, "result": {"sessionId": "acp-sess-42"}})
            elif method == "session/prompt":
                active_prompt_req = req_id
                send({
                    "jsonrpc": "2.0",
                    "method": "session/update",
                    "params": {
                        "sessionId": "acp-sess-42",
                        "update": {
                            "sessionUpdate": "agent_message_chunk",
                            "content": {"type": "text", "text": "ACP merhaba! "},
                        },
                    },
                })
                pending_perm_id = 9001
                send({
                    "jsonrpc": "2.0",
                    "id": pending_perm_id,
                    "method": "session/request_permission",
                    "params": {
                        "sessionId": "acp-sess-42",
                        "toolCall": {"title": "Dosya yazma izni"},
                        "options": [
                            {"optionId": "allow_once", "kind": "allow_once", "name": "İzin Ver"},
                            {"optionId": "reject_once", "kind": "reject_once", "name": "Reddet"},
                        ],
                    },
                })
        elif msg.get("id") == pending_perm_id and active_prompt_req is not None:
            outcome = (msg.get("result") or {}).get("outcome") or {}
            chosen = outcome.get("optionId") or outcome.get("outcome")
            send({
                "jsonrpc": "2.0",
                "method": "session/update",
                "params": {
                    "sessionId": "acp-sess-42",
                    "update": {
                        "sessionUpdate": "agent_message_chunk",
                        "content": {"type": "text", "text": f"izin={chosen}"},
                    },
                },
            })
            send({
                "jsonrpc": "2.0",
                "id": active_prompt_req,
                "result": {"stopReason": "end_turn", "usage": {"input_tokens": 5, "output_tokens": 9}},
            })
            active_prompt_req = None
            pending_perm_id = None
    """
).strip()


# ---------------------------------------------------------------------------
# Ana Test Suite
# ---------------------------------------------------------------------------


class LunaxWorkspaceApiTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp_dir = Path(tempfile.mkdtemp(prefix="lunax-ws-test-"))
        self.repo_dir = _init_temp_git_repo(self.tmp_dir, "my_project")
        self.state_dir = self.tmp_dir / "state"
        self.orch = WorkspaceOrchestrator(state_dir=self.state_dir)
        self.orch.register_provider(
            DeterministicSubprocessAdapter("fake-a", delay=0.05, steps=3, write_file="agent_a.txt", write_content="from A\n")
        )
        self.orch.register_provider(
            DeterministicSubprocessAdapter("fake-b", delay=0.05, steps=3, write_file="agent_b.txt", write_content="from B\n")
        )
        self.app = FastAPI()
        self.app.include_router(create_router(self.orch))
        self.client = TestClient(self.app)
        self.client.__enter__()

    def tearDown(self) -> None:
        self.client.__exit__(None, None, None)
        asyncio.run(self.orch.shutdown())
        shutil.rmtree(self.tmp_dir, ignore_errors=True)

    def _wait_session_done(self, session_id: str, timeout: float = 10.0) -> dict[str, Any]:
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            r = self.client.get(f"/api/lunax/workspace/sessions/{session_id}")
            self.assertEqual(r.status_code, 200, r.text)
            sess = r.json()["session"]
            if sess["status"] in ("completed", "error", "cancelled"):
                return r.json()
            time.sleep(0.05)
        self.fail(f"Oturum zamanında bitmedi: {session_id}")

    def test_01_health_system_and_project_crud_tree_file_git(self) -> None:
        h = self.client.get("/api/lunax/workspace/health")
        self.assertEqual(h.status_code, 200)
        hdata = h.json()
        self.assertTrue(hdata["ok"])
        self.assertEqual(hdata["app"], "Lunax")
        self.assertIn("version", hdata)

        sys_res = self.client.get("/api/lunax/workspace/system")
        self.assertEqual(sys_res.status_code, 200)
        sdata = sys_res.json()
        self.assertIn("memory_total_gb", sdata)
        self.assertIn("disk_percent", sdata)
        self.assertGreater(sdata["memory_total_gb"], 0)
        self.assertGreaterEqual(sdata["disk_percent"], 0)

        # Add project
        add = self.client.post(
            "/api/lunax/workspace/projects",
            json={"path": str(self.repo_dir), "name": "Demo Lunax", "default_provider": "claude-code"},
        )
        self.assertEqual(add.status_code, 200, add.text)
        proj = add.json()["project"]
        pid = proj["id"]
        self.assertEqual(proj["name"], "Demo Lunax")
        self.assertTrue(proj["is_git_repo"])
        self.assertEqual(proj["git_branch"], "main")
        self.assertFalse(proj["git_dirty"])

        # List & Update
        lst = self.client.get("/api/lunax/workspace/projects").json()["projects"]
        self.assertEqual(len(lst), 1)
        upd = self.client.patch(
            f"/api/lunax/workspace/projects/{pid}",
            json={"name": "Demo Updated", "default_model": "sonnet", "settings": {"auto_test": True}},
        )
        self.assertEqual(upd.status_code, 200)
        self.assertEqual(upd.json()["project"]["name"], "Demo Updated")
        self.assertEqual(upd.json()["project"]["default_model"], "sonnet")

        # Tree & File & Path traversal protection
        tree = self.client.get(f"/api/lunax/workspace/projects/{pid}/tree?depth=2")
        self.assertEqual(tree.status_code, 200)
        paths = [e["path"] for e in tree.json()["entries"]]
        self.assertIn("README.md", paths)
        self.assertIn("src/app.py", paths)

        fres = self.client.get(f"/api/lunax/workspace/projects/{pid}/file", params={"path": "src/app.py"})
        self.assertEqual(fres.status_code, 200)
        self.assertIn("merhaba", fres.json()["content"])
        self.assertFalse(fres.json()["truncated"])

        bad_f = self.client.get(f"/api/lunax/workspace/projects/{pid}/file", params={"path": "../../Windows/win.ini"})
        self.assertEqual(bad_f.status_code, 400)

        # Git inspect
        gres = self.client.get(f"/api/lunax/workspace/projects/{pid}/git")
        self.assertEqual(gres.status_code, 200)
        gdata = gres.json()
        self.assertTrue(gdata["is_git_repo"])
        self.assertEqual(gdata["branch"], "main")
        self.assertFalse(gdata["dirty"])
        self.assertEqual(len(gdata["recent_commits"]), 1)

        # Delete project (disk dosyalarına dokunmaz)
        dres = self.client.delete(f"/api/lunax/workspace/projects/{pid}")
        self.assertEqual(dres.status_code, 200)
        self.assertTrue(dres.json()["ok"])
        self.assertTrue((self.repo_dir / "README.md").is_file())
        self.assertEqual(len(self.client.get("/api/lunax/workspace/projects").json()["projects"]), 0)

    def test_02_real_local_provider_discovery_honest_reporting(self) -> None:
        resp = self.client.get("/api/lunax/workspace/providers?refresh=true")
        self.assertEqual(resp.status_code, 200, resp.text)
        providers = {p["id"]: p for p in resp.json()["providers"]}

        for expected_id in ("claude-code", "codex", "gemini-cli", "opencode", "ollama", "antigravity-acp"):
            self.assertIn(expected_id, providers)

        # Bu makinede kurulu gerçek Claude Code ve Codex doğrulanır
        claude = providers["claude-code"]
        self.assertTrue(claude["installed"], f"Claude Code algılanamadı: {claude}")
        self.assertTrue(claude["binary_path"])
        self.assertTrue(claude["version"])
        self.assertEqual(claude["auth_status"], "authenticated")
        self.assertIn("CLI (/usage)", claude["usage_info"].get("quota_note", ""))

        codex = providers["codex"]
        self.assertTrue(codex["installed"], f"Codex CLI algılanamadı: {codex}")
        self.assertTrue(codex["binary_path"])
        self.assertTrue(codex["version"])
        self.assertEqual(codex["auth_status"], "authenticated")

        # Kurulu olmayan araçlar ASLA sahte pozitif raporlamaz
        for missing_id, bin_name in (("gemini-cli", "gemini"), ("opencode", "opencode")):
            p = providers[missing_id]
            if shutil.which(bin_name) is None:
                self.assertFalse(p["installed"], f"{missing_id} kurulu değilken installed=True döndü!")
                self.assertEqual(p["auth_status"], "not_installed")
                self.assertTrue(p["install_hint"])
                self.assertEqual(p["models"], [])

        # Ollama: ikili kurulu; daemon kapalıysa dürüstçe offline raporlar
        ollama = providers["ollama"]
        self.assertIn(ollama["auth_status"], ("ready", "offline", "not_installed"))
        if ollama["auth_status"] == "offline":
            self.assertIn("ollama serve", ollama["note"])
            self.assertEqual(ollama["models"], [])

        # Antigravity ACP: IDE otomasyonu olmadığını açıkça belirtir
        agy = providers["antigravity-acp"]
        self.assertIn("IDE otomasyonu DEĞİLDİR", agy["note"])

    def test_03_parallel_worktree_sessions_sse_and_main_repo_isolation(self) -> None:
        # Ana depoda kullanıcının kaydetmediği bir dosya oluştur — ajanlar buna ASLA dokunmamalı!
        user_scratch = self.repo_dir / "user_untracked_notes.txt"
        user_scratch.write_text("kullanıcı notu\n", encoding="utf-8")

        pid = self.client.post("/api/lunax/workspace/projects", json={"path": str(self.repo_dir)}).json()["project"]["id"]

        s1 = self.client.post(
            "/api/lunax/workspace/sessions",
            json={
                "project_id": pid,
                "provider_id": "fake-a",
                "title": "Agent Alpha",
                "prompt": "WRITE_FILE=alpha.txt WRITE_TEXT=alpha_data DELAY=0.06 STEPS=3",
                "use_worktree": True,
            },
        ).json()["session"]

        s2 = self.client.post(
            "/api/lunax/workspace/sessions",
            json={
                "project_id": pid,
                "provider_id": "fake-b",
                "title": "Agent Beta",
                "prompt": "WRITE_FILE=beta.txt WRITE_TEXT=beta_data DELAY=0.06 STEPS=3",
                "use_worktree": True,
            },
        ).json()["session"]

        self.assertTrue(s1["worktree_branch"].startswith("lunax/agent-"))
        self.assertTrue(s2["worktree_branch"].startswith("lunax/agent-"))
        self.assertNotEqual(s1["worktree_path"], s2["worktree_path"])

        # Canlı SSE akışını test et
        sse_events: list[dict[str, Any]] = []
        with self.client.stream("GET", f"/api/lunax/workspace/sessions/{s1['id']}/stream?since=0&once=true") as resp:
            self.assertEqual(resp.status_code, 200)
            for line in resp.iter_lines():
                if line.startswith("data: "):
                    ev = json.loads(line[6:])
                    sse_events.append(ev)
                    if ev["kind"] == "turn_completed":
                        break

        self.assertTrue(any(e["kind"] == "assistant_delta" for e in sse_events))
        self.assertTrue(any(e["kind"] == "turn_completed" for e in sse_events))

        d1 = self._wait_session_done(s1["id"])
        d2 = self._wait_session_done(s2["id"])
        self.assertEqual(d1["session"]["status"], "completed")
        self.assertEqual(d2["session"]["status"], "completed")

        # İzolasyon doğrulaması: her worktree yalnızca kendi dosyasını görür, ana depo temiz kalır
        self.assertTrue((Path(s1["worktree_path"]) / "alpha.txt").is_file())
        self.assertFalse((Path(s1["worktree_path"]) / "beta.txt").is_file())
        self.assertTrue((Path(s2["worktree_path"]) / "beta.txt").is_file())
        self.assertFalse((Path(s2["worktree_path"]) / "alpha.txt").is_file())
        self.assertFalse((self.repo_dir / "alpha.txt").exists())
        self.assertFalse((self.repo_dir / "beta.txt").exists())
        self.assertEqual(user_scratch.read_text(encoding="utf-8"), "kullanıcı notu\n")

    def test_04_cancel_agent_a_without_affecting_agent_b(self) -> None:
        pid = self.client.post("/api/lunax/workspace/projects", json={"path": str(self.repo_dir)}).json()["project"]["id"]

        # A uzun çalışır, B hızlı biter — A iptal edilince B etkilenmez
        sa = self.client.post(
            "/api/lunax/workspace/sessions",
            json={
                "project_id": pid,
                "provider_id": "fake-a",
                "title": "Long Runner A",
                "prompt": "DELAY=0.4 STEPS=30",
                "use_worktree": True,
            },
        ).json()["session"]
        sb = self.client.post(
            "/api/lunax/workspace/sessions",
            json={
                "project_id": pid,
                "provider_id": "fake-b",
                "title": "Healthy Runner B",
                "prompt": "WRITE_FILE=b_ok.txt WRITE_TEXT=survivor DELAY=0.08 STEPS=4",
                "use_worktree": True,
            },
        ).json()["session"]

        time.sleep(0.12)
        cres = self.client.post(f"/api/lunax/workspace/sessions/{sa['id']}/cancel")
        self.assertEqual(cres.status_code, 200, cres.text)
        self.assertEqual(cres.json()["session"]["status"], "cancelled")

        det_b = self._wait_session_done(sb["id"])
        self.assertEqual(det_b["session"]["status"], "completed")
        self.assertTrue((Path(sb["worktree_path"]) / "b_ok.txt").is_file())

        det_a = self.client.get(f"/api/lunax/workspace/sessions/{sa['id']}").json()
        self.assertEqual(det_a["session"]["status"], "cancelled")

    def test_05_diff_merge_approval_dirty_guard_conflict_and_cleanup(self) -> None:
        pid = self.client.post("/api/lunax/workspace/projects", json={"path": str(self.repo_dir)}).json()["project"]["id"]

        # 1) Temiz değişiklik yapan oturum
        s_clean = self.client.post(
            "/api/lunax/workspace/sessions",
            json={
                "project_id": pid,
                "provider_id": "fake-a",
                "title": "Clean Feature",
                "prompt": "WRITE_FILE=feature.py WRITE_TEXT=VALUE=42 DELAY=0.02 STEPS=2",
                "use_worktree": True,
            },
        ).json()["session"]
        self._wait_session_done(s_clean["id"])

        # Diff inceleme
        diff_res = self.client.get(f"/api/lunax/workspace/sessions/{s_clean['id']}/diff").json()
        self.assertTrue(diff_res["has_changes"])
        self.assertTrue(diff_res["conflict_check"]["can_merge_cleanly"])
        self.assertTrue(any(f["path"] == "feature.py" for f in diff_res["files"]))
        self.assertIn("VALUE=42", diff_res["diff"])

        # Birleştirilmemiş değişiklik varken force=False temizlik reddedilmeli
        bad_clean = self.client.post(
            f"/api/lunax/workspace/sessions/{s_clean['id']}/worktree/cleanup",
            json={"force": False},
        )
        self.assertEqual(bad_clean.status_code, 409)

        # Merge isteği onay oluşturur ama ASLA otomatik birleştirmez
        mr = self.client.post(f"/api/lunax/workspace/sessions/{s_clean['id']}/merge-request", json={})
        self.assertEqual(mr.status_code, 200, mr.text)
        apr = mr.json()["approval"]
        self.assertEqual(apr["kind"], "git_merge")
        self.assertEqual(apr["status"], "pending")
        self.assertFalse((self.repo_dir / "feature.py").exists(), "Onaylanmadan otomatik birleştirme yapılmamalı!")

        # Ana depoda kaydedilmemiş kullanıcı değişikliği varsa onay güvenli şekilde reddetmeli
        dirty_file = self.repo_dir / "README.md"
        orig_readme = dirty_file.read_text(encoding="utf-8")
        dirty_file.write_text(orig_readme + "uncommitted user edit\n", encoding="utf-8")

        dirty_decide = self.client.post(
            f"/api/lunax/workspace/approvals/{apr['id']}/decide",
            json={"decision": "approve", "note": "kirli depo testi"},
        )
        self.assertEqual(dirty_decide.status_code, 200)
        self.assertFalse(dirty_decide.json()["result"]["merged"])
        self.assertIn("kaydedilmemiş", dirty_decide.json()["result"]["error"])
        self.assertIn("uncommitted user edit", dirty_file.read_text(encoding="utf-8"))

        # Ana depoyu temizle, yeni merge isteği aç ve onayla -> temiz birleşir
        dirty_file.write_text(orig_readme, encoding="utf-8")
        mr2 = self.client.post(f"/api/lunax/workspace/sessions/{s_clean['id']}/merge-request", json={}).json()
        apr2_id = mr2["approval"]["id"]
        dec2 = self.client.post(
            f"/api/lunax/workspace/approvals/{apr2_id}/decide",
            json={"decision": "approve", "note": "onaylandı"},
        )
        self.assertEqual(dec2.status_code, 200, dec2.text)
        self.assertEqual(dec2.json()["approval"]["status"], "approved")
        self.assertTrue(dec2.json()["result"]["merged"])
        self.assertTrue((self.repo_dir / "feature.py").is_file())
        self.assertIn("VALUE=42", (self.repo_dir / "feature.py").read_text(encoding="utf-8"))

        # Birleştirildikten sonra force=False worktree temizliği başarılı olmalı
        ok_clean = self.client.post(
            f"/api/lunax/workspace/sessions/{s_clean['id']}/worktree/cleanup",
            json={"force": False},
        )
        self.assertEqual(ok_clean.status_code, 200, ok_clean.text)

        # 2) Çakışma testi: hem worktree hem main aynı satırı değiştirir
        s_conf = self.client.post(
            "/api/lunax/workspace/sessions",
            json={
                "project_id": pid,
                "provider_id": "fake-b",
                "title": "Conflict Branch",
                "prompt": "WRITE_FILE=README.md WRITE_TEXT=worktree-line DELAY=0.02 STEPS=1",
                "use_worktree": True,
            },
        ).json()["session"]
        self._wait_session_done(s_conf["id"])

        # Ana dalda aynı dosyada farklı değişiklik commit et
        (self.repo_dir / "README.md").write_text("main-conflicting-line\n", encoding="utf-8")
        _git_sync(self.repo_dir, "add", "README.md")
        _git_sync(self.repo_dir, "commit", "-m", "main edit causing conflict")

        cdiff = self.client.get(f"/api/lunax/workspace/sessions/{s_conf['id']}/diff").json()
        self.assertFalse(cdiff["conflict_check"]["can_merge_cleanly"])
        self.assertTrue(any("README.md" in c for c in cdiff["conflict_check"]["conflicts"]))

        cmr = self.client.post(f"/api/lunax/workspace/sessions/{s_conf['id']}/merge-request", json={}).json()
        self.assertEqual(cmr["approval"]["risk_level"], "high")
        cdec = self.client.post(
            f"/api/lunax/workspace/approvals/{cmr['approval']['id']}/decide",
            json={"decision": "approve"},
        ).json()
        self.assertFalse(cdec["result"]["merged"])
        self.assertIn("README.md", cdec["result"]["conflicts"])
        # Ana depo bozulmamış ve worktree korunmuş olmalı
        self.assertEqual((self.repo_dir / "README.md").read_text(encoding="utf-8"), "main-conflicting-line\n")
        self.assertTrue(Path(s_conf["worktree_path"]).is_dir())

    def test_06_persistence_crash_recovery_and_secret_masking(self) -> None:
        db_file = self.tmp_dir / "restart_test.sqlite3"
        store1 = WorkspaceStore(db_path=db_file)
        proj = store1.create_or_open_project(path=str(self.repo_dir), name="PersistProj")
        sess = store1.create_session(
            project_id=proj["id"],
            title="Running Before Crash",
            provider_id="claude-code",
            cwd=str(self.repo_dir),
            status="running",
        )
        store1.append_event(
            sess["id"],
            "assistant_delta",
            "Token: sk-ant-api03-1234567890ABCDEFGHIJKLMNOP ve ghp_1234567890abcdefghij1234567890",
            {"api_key": "sk-proj-secretvalue9876543210"},
        )
        apr = store1.create_approval(
            session_id=sess["id"],
            kind="git_merge",
            target="lunax/agent-x -> main",
            summary="Denetim kaydı",
        )
        store1.update_approval_decision(apr["id"], status="denied", decided_by="osman", decision_note="sonra")
        trun = store1.create_terminal_run(
            project_id=proj["id"],
            command="pytest",
            cwd=str(self.repo_dir),
            status="running",
        )
        store1.close()

        # Yeniden başlatmayı simüle et (aynı SQLite üzerinde yeni WorkspaceOrchestrator)
        orch2 = WorkspaceOrchestrator(state_dir=self.tmp_dir / "state2", db_path=db_file)
        try:
            recovered_proj = orch2.store.get_project(proj["id"])
            self.assertIsNotNone(recovered_proj)
            self.assertEqual(recovered_proj["name"], "PersistProj")

            recovered_sess = orch2.store.get_session(sess["id"])
            self.assertEqual(recovered_sess["status"], "error")
            self.assertEqual(recovered_sess["last_error"], RESTART_INTERRUPTED_ERROR)

            events = orch2.store.list_events(sess["id"])
            self.assertGreaterEqual(len(events), 2)
            # Gizli anahtarlar maskelenmiş olmalı
            self.assertNotIn("1234567890ABCDEFGHIJKLMNOP", events[0]["text"])
            self.assertNotIn("1234567890abcdefghij1234567890", events[0]["text"])
            self.assertNotIn("secretvalue9876543210", json.dumps(events[0]["data"]))
            # Kurtarma olayı kaydedilmiş olmalı
            self.assertEqual(events[-1]["kind"], "session_error")

            # Onay denetim kaydı korunmuş olmalı
            recovered_apr = orch2.store.get_approval(apr["id"])
            self.assertEqual(recovered_apr["status"], "denied")
            self.assertEqual(recovered_apr["decided_by"], "osman")
            self.assertEqual(recovered_apr["decision_note"], "sonra")

            # Yarım kalan terminal işi cancelled olarak işaretlenmiş olmalı
            recovered_run = orch2.store.get_terminal_run(trun["id"])
            self.assertEqual(recovered_run["status"], "cancelled")
        finally:
            asyncio.run(orch2.shutdown())

    def test_07_terminal_runner_guardrail_cancel_and_emergency_stop(self) -> None:
        pid = self.client.post("/api/lunax/workspace/projects", json={"path": str(self.repo_dir)}).json()["project"]["id"]

        # Normal stdout + stderr + exit_code + duration_ms testi
        py_cmd = f'"{sys.executable}" -c "import sys; print(\'OUT_OK\'); print(\'ERR_OK\', file=sys.stderr)"'
        r1 = self.client.post(
            "/api/lunax/workspace/terminal/run",
            json={"project_id": pid, "command": py_cmd, "is_test": True},
        )
        self.assertEqual(r1.status_code, 200, r1.text)
        run_id = r1.json()["run"]["id"]

        deadline = time.monotonic() + 8.0
        final_run = None
        while time.monotonic() < deadline:
            runs = self.client.get(f"/api/lunax/workspace/terminal/runs?project_id={pid}").json()["runs"]
            found = next((x for x in runs if x["id"] == run_id), None)
            if found and found["status"] in ("completed", "error", "cancelled"):
                final_run = found
                break
            time.sleep(0.05)
        self.assertIsNotNone(final_run)
        self.assertEqual(final_run["status"], "completed")
        self.assertEqual(final_run["exit_code"], 0)
        self.assertIn("OUT_OK", final_run["stdout"])
        self.assertIn("ERR_OK", final_run["stderr"])
        self.assertTrue(final_run["is_test"])

        # Tehlikeli komut kalkanı: onay beklemeden çalışmamalı!
        danger = self.client.post(
            "/api/lunax/workspace/terminal/run",
            json={"project_id": pid, "command": "git push --force origin main"},
        )
        self.assertEqual(danger.status_code, 200)
        drun = danger.json()["run"]
        self.assertEqual(drun["status"], "awaiting_approval")
        self.assertTrue(drun["approval_id"])

        # Uzun süren komut + çalışan oturum -> Emergency Stop ikisini de anında durdurur
        long_cmd = f'"{sys.executable}" -c "import time; time.sleep(30)"'
        r_long = self.client.post(
            "/api/lunax/workspace/terminal/run",
            json={"project_id": pid, "command": long_cmd},
        ).json()["run"]
        s_long = self.client.post(
            "/api/lunax/workspace/sessions",
            json={
                "project_id": pid,
                "provider_id": "fake-a",
                "title": "Estop Victim",
                "prompt": "DELAY=0.5 STEPS=40",
                "use_worktree": False,
            },
        ).json()["session"]

        time.sleep(0.15)
        estop = self.client.post("/api/lunax/workspace/estop")
        self.assertEqual(estop.status_code, 200, estop.text)
        edata = estop.json()
        self.assertTrue(edata["ok"])
        self.assertGreaterEqual(edata["cancelled_sessions"], 1)
        self.assertGreaterEqual(edata["cancelled_runs"], 1)

        self.assertEqual(
            self.client.get(f"/api/lunax/workspace/sessions/{s_long['id']}").json()["session"]["status"],
            "cancelled",
        )
        runs_after = self.client.get(f"/api/lunax/workspace/terminal/runs?project_id={pid}").json()["runs"]
        long_after = next(x for x in runs_after if x["id"] == r_long["id"])
        self.assertEqual(long_after["status"], "cancelled")

    def test_08_multi_agent_coordinator_plan_and_execute(self) -> None:
        pid = self.client.post("/api/lunax/workspace/projects", json={"path": str(self.repo_dir)}).json()["project"]["id"]

        # 1) Plan oluştur (henüz çalıştırmaz!)
        plan_res = self.client.post(
            "/api/lunax/workspace/coordinator/plan",
            json={
                "project_id": pid,
                "instruction": "Yeni yardımcı fonksiyonu uygula, test ekle ve incele",
                "preferred_providers": ["fake-a", "fake-b"],
            },
        )
        self.assertEqual(plan_res.status_code, 200, plan_res.text)
        plan = plan_res.json()["plan"]
        self.assertEqual(plan["status"], "planned")
        self.assertGreaterEqual(len(plan["steps"]), 3)
        self.assertEqual(plan["steps"][0]["depends_on"], [])
        self.assertEqual(plan["steps"][1]["depends_on"], [])
        self.assertEqual(plan["steps"][2]["depends_on"], ["step_1", "step_2"])

        # 2) Planı yürüt
        exec_res = self.client.post(
            "/api/lunax/workspace/coordinator/execute",
            json={"plan_id": plan["id"], "wait": True},
        )
        self.assertEqual(exec_res.status_code, 200, exec_res.text)
        done_plan = exec_res.json()["plan"]
        self.assertEqual(done_plan["status"], "completed")
        self.assertTrue(all(s["status"] == "completed" for s in done_plan["steps"]))
        self.assertIn("Lunax Koordinatör Raporu", done_plan["report"])

        # Değişiklikler otomatik birleştirilmemiş, bekleyen onaylar oluşturulmuş olmalı
        self.assertFalse((self.repo_dir / "agent_a.txt").exists())
        self.assertFalse((self.repo_dir / "agent_b.txt").exists())
        pending = self.client.get("/api/lunax/workspace/approvals?status=pending").json()["approvals"]
        git_merges = [a for a in pending if a["kind"] == "git_merge"]
        self.assertGreaterEqual(len(git_merges), 2)

        # GET /coordinator/plans listelemeyi doğrula
        listed = self.client.get(f"/api/lunax/workspace/coordinator/plans?project_id={pid}").json()["plans"]
        self.assertEqual(len(listed), 1)
        self.assertEqual(listed[0]["id"], plan["id"])

    def test_09_live_mind_graph_and_sse_stream(self) -> None:
        pid = self.client.post("/api/lunax/workspace/projects", json={"path": str(self.repo_dir)}).json()["project"]["id"]
        exec_plan = self.client.post(
            "/api/lunax/workspace/coordinator/plan",
            json={
                "project_id": pid,
                "instruction": "Zihin Ağı alt-ajan testi",
                "preferred_providers": ["fake-a", "fake-b"],
            },
        ).json()["plan"]
        self.client.post(
            "/api/lunax/workspace/coordinator/execute",
            json={"plan_id": exec_plan["id"], "wait": True},
        )

        mg = self.client.get(f"/api/lunax/workspace/mind-graph?project_id={pid}")
        self.assertEqual(mg.status_code, 200, mg.text)
        data = mg.json()
        node_ids = {n["id"]: n for n in data["nodes"]}
        self.assertIn("core:lunax", node_ids)
        self.assertIn(f"proj:{pid}", node_ids)
        self.assertIn(f"plan:{exec_plan['id']}", node_ids)
        subagents = [n for n in data["nodes"] if n["kind"] == "subagent"]
        self.assertGreaterEqual(len(subagents), 3)
        dep_edges = [e for e in data["edges"] if e["kind"] == "depends_on"]
        self.assertGreaterEqual(len(dep_edges), 1)
        self.assertTrue(isinstance(data.get("recent_feed"), list) and len(data["recent_feed"]) >= 1)
        self.assertGreaterEqual(data["summary"]["total_nodes"], len(data["nodes"]))

        with self.client.stream("GET", f"/api/lunax/workspace/mind-stream?project_id={pid}&once=true") as resp:
            self.assertEqual(resp.status_code, 200)
            body = "".join(resp.iter_text())
        self.assertIn("event: mind_snapshot", body)
        self.assertIn("core:lunax", body)


class LunaxAcpProtocolTests(unittest.IsolatedAsyncioTestCase):
    """Gerçek JSON-RPC 2.0 ACP stdio istemcisi + etkileşimli izin onayı testi."""

    async def test_acp_stdio_roundtrip_and_interactive_permission_broker(self) -> None:
        tmp = Path(tempfile.mkdtemp(prefix="lunax-acp-test-"))
        try:
            script_path = tmp / "mock_acp_server.py"
            script_path.write_text(_MOCK_ACP_SERVER_SCRIPT, encoding="utf-8")

            orch = WorkspaceOrchestrator(state_dir=tmp / "state")
            custom = register_custom_acp_provider(
                provider_id="custom-acp-test",
                name="Mock ACP Agent",
                binary=sys.executable,
                acp_args=["-u", str(script_path)],
                registry=orch.providers,
            )
            self.assertIsInstance(custom, AcpProviderAdapter)

            proj = await orch.add_project(path=str(tmp), name="ACP Project")
            sess = await orch.create_session(
                project_id=proj["id"],
                provider_id="custom-acp-test",
                prompt="ACP ile merhaba de",
                use_worktree=False,
                permission_mode="supervised",
            )

            # ACP sunucusunun session/request_permission göndermesini bekle
            approval_id = None
            deadline = time.monotonic() + 8.0
            while time.monotonic() < deadline:
                pending = orch.list_approvals(status="pending", session_id=sess["id"])
                if pending:
                    approval_id = pending[0]["id"]
                    break
                await asyncio.sleep(0.05)

            self.assertIsNotNone(approval_id, "ACP session/request_permission onay isteği oluşturmadı!")
            decision = await orch.decide_approval(approval_id, decision="approve", note="test onayı")
            self.assertEqual(decision["approval"]["status"], "approved")

            final_sess = await orch.wait_for_session(sess["id"], timeout=8.0)
            self.assertEqual(final_sess["status"], "completed")
            self.assertEqual(final_sess["provider_session_id"], "acp-sess-42")
            self.assertEqual(final_sess["usage"].get("output_tokens"), 9)

            events = orch.store.list_events(sess["id"])
            combined = "".join(ev["text"] for ev in events if ev["kind"] == "assistant_delta")
            self.assertIn("ACP merhaba!", combined)
            self.assertIn("izin=allow_once", combined)
            await orch.shutdown()
        finally:
            shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    unittest.main()
