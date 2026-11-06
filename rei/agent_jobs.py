"""Bounded external CLI jobs; no permission bypass flags or automatic replay."""
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from dataclasses import dataclass, field
import codecs
import json
import os
from pathlib import Path
import re
import shutil
import sqlite3
import subprocess
import threading
import time
from uuid import uuid4

TERMINAL = {"completed", "failed", "cancelled", "timed_out", "unverified", "interrupted"}


def redact(text):
    text = re.sub(r"(?i)(bearer\s+)[\w.\-]+", r"\1[gizli]", text)
    text = re.sub(r"(?i)((?:api[_-]?key|token|password|secret)[\"']?\s*[=:]\s*)(?:\"[^\"]*\"|'[^']*'|[^\s,;}]+)", r"\1[gizli]", text)
    return re.sub(r"\b(?:sk-|gsk_|AIza)[A-Za-z0-9_\-]{16,}", "[gizli]", text)


def protocol_summary(output):
    """Recognize transport completion, not correctness of the requested task."""
    values = []
    for text in [output, *output.splitlines()]:
        try:
            value = json.loads(text)
            if isinstance(value, dict) and value not in values:
                values.append(value)
        except ValueError:
            pass
    complete, usage = False, None
    for value in values:
        success = value.get("type") == "turn.completed" or (
            value.get("type") == "result" and value.get("subtype") == "success" and not value.get("is_error"))
        complete |= success
        counts = value.get("usage")
        if success and isinstance(counts, dict):
            measured = [counts.get(k) for k in ("input_tokens", "output_tokens", "cache_creation_input_tokens", "cache_read_input_tokens")]
            if any(type(n) is int and n >= 0 for n in measured):
                usage = sum(n for n in measured if type(n) is int and n >= 0)
    return complete, usage


def inspect_changes(workspace):
    """Inspect isolated edits without invoking project hooks or running tests."""
    git = shutil.which("git")
    def run(*args):
        return subprocess.run([git, "-c", "core.fsmonitor=false", "-C", str(workspace), *args], capture_output=True,
                              timeout=15, shell=False, creationflags=hidden())
    if not git:
        return [], "", None
    status = run("status", "--porcelain=v1", "-z", "--untracked-files=all")
    if status.returncode:
        return [], "", None
    paths = status.stdout.decode("utf-8", "replace").split("\0")
    changes = [redact(path)[:400] for path in paths if path][:200]
    diff = run("diff", "--no-ext-diff", "--no-textconv", "--", ".")
    check = run("diff", "--no-ext-diff", "--no-textconv", "--check", "--", ".")
    return changes, redact(diff.stdout[:48000].decode("utf-8", "replace")), check.returncode == 0


def discover(paths=None):
    names = {"codex": ("codex.exe", "codex"), "claude": ("claude.exe", "claude"),
             "cursor": ("agent.exe", "cursor-agent.exe", "agent", "cursor-agent"),
             "opencode": ("opencode.exe", "opencode")}
    result = {}
    for provider, candidates in names.items():
        selected = (paths or {}).get(provider, "")
        path = str(Path(selected).expanduser().resolve()) if selected and Path(selected).expanduser().is_file() else None
        if not path:
            path = next((shutil.which(n) for n in candidates if shutil.which(n)), None)
        if not path:
            home = Path.home()
            local = Path(os.environ.get("LOCALAPPDATA", str(home / "AppData/Local")))
            fallbacks = {
                "claude": [home / ".local/bin/claude.exe"],
                "codex": sorted((local / "OpenAI/Codex/bin").glob("*/codex.exe"),
                                key=lambda p: p.stat().st_mtime, reverse=True),
                "cursor": [home / ".local/bin/agent.exe", home / ".local/bin/cursor-agent.exe"],
                "opencode": [home / ".opencode/bin/opencode.exe", home / ".local/bin/opencode.exe"],
            }
            path = next((str(p) for p in fallbacks[provider] if p.is_file()), None)
        result[provider] = {"available": bool(path and Path(path).suffix.lower() not in {".cmd", ".bat", ".ps1"}),
                            "path": path or ""}
    return result


def command(provider, executable, workspace, prompt, mode="review"):
    if mode not in {"review", "edit"}:
        raise ValueError("Görev modu geçersiz")
    if provider == "codex":
        return [str(executable), "exec", "--ignore-user-config", "--ephemeral", "--json", "--sandbox",
                "read-only" if mode == "review" else "workspace-write", "-C", str(workspace), "-"], prompt
    if provider == "claude":
        tools = "Read,Glob,Grep" if mode == "review" else "Read,Glob,Grep,Edit,Write"
        return [str(executable), "--bare", "-p", "--output-format", "json", "--tools", tools,
                "--allowedTools", tools, "--permission-mode", "default"], prompt
    if provider == "cursor":
        if mode != "review":
            raise ValueError("Cursor için bu adaptörde yalnızca öneri/inceleme modu var")
        return [str(executable), "-p", "--output-format", "json", prompt], None
    if provider == "opencode":
        if mode != "review":
            raise ValueError("OpenCode için bu adaptörde yalnızca plan modu var")
        return [str(executable), "run", "--agent", "plan", "--format", "json", prompt], None
    raise ValueError("Desteklenmeyen ajan")


@dataclass
class Job:
    id: str
    provider: str
    project: str
    prompt: str = field(repr=False)
    mode: str = "review"
    state: str = "queued"
    output: str = ""
    workspace: str = ""
    verification: dict = field(default_factory=dict)
    changed_files: list = field(default_factory=list)
    diff_preview: str = ""
    usage_tokens: object = None
    created: float = field(default_factory=time.time)
    cancel: threading.Event = field(default_factory=threading.Event, repr=False)
    process: object = field(default=None, repr=False)


class AgentJobs:
    def __init__(self, root: Path, notify=lambda *args: None, executable_paths=lambda: {}):
        self.root, self.notify = root, notify
        self.executable_paths = executable_paths
        root.mkdir(parents=True, exist_ok=True)
        self.lock = threading.RLock()
        self.jobs = {}
        self.pool = ThreadPoolExecutor(max_workers=2, thread_name_prefix="REI-Agent")
        with self.db() as db:
            db.execute("CREATE TABLE IF NOT EXISTS jobs (id TEXT PRIMARY KEY, provider TEXT, project TEXT, "
                       "mode TEXT, state TEXT, workspace TEXT, created REAL)")
            db.execute("UPDATE jobs SET state='interrupted' WHERE state NOT IN "
                       "('completed','failed','cancelled','timed_out','unverified','interrupted')")

    @contextmanager
    def db(self):
        db = sqlite3.connect(self.root / "jobs.sqlite", timeout=10)
        try:
            with db:
                yield db
        finally:
            db.close()

    def save(self, job):
        with self.lock, self.db() as db:
            db.execute("INSERT OR REPLACE INTO jobs VALUES(?,?,?,?,?,?,?)", (
                job.id, job.provider, job.project, job.mode, job.state, job.workspace, job.created))

    def submit(self, provider, project, prompt, *, mode="review", timeout=900):
        project = Path(project).resolve(strict=True)
        if not project.is_dir() or not isinstance(prompt, str) or not 1 <= len(prompt.strip()) <= 16000:
            raise ValueError("Proje veya görev geçersiz")
        available = discover(self.executable_paths()).get(provider, {})
        if not available.get("available"):
            raise ValueError("Ajanın doğrudan çalıştırılabilir dosyası bulunamadı; kurulum/oturum gerekli")
        command(provider, available["path"], project, prompt, mode)  # Validate before queuing.
        timeout = max(30, min(int(timeout), 3600))
        with self.lock:
            finished = [key for key, item in self.jobs.items() if item.state in TERMINAL]
            for key in finished[:-40]:
                del self.jobs[key]
            if sum(j.state not in TERMINAL for j in self.jobs.values()) >= 8:
                raise ValueError("Görev kuyruğu dolu")
            job = Job(uuid4().hex, provider, str(project), prompt, mode)
            self.jobs[job.id] = job
            self.save(job)
            self.pool.submit(self.run, job, available["path"], timeout)
        return job.id

    def run(self, job, executable, timeout):
        try:
            if job.cancel.is_set():
                job.state = "cancelled"
                return
            job.state = "preparing"
            self.save(job)
            target = Path(job.project)
            if job.mode == "edit":
                # Detached worktree preserves dirty/untracked files in the user's checkout.
                git = shutil.which("git")
                if not git:
                    raise ValueError("Düzenleme için Git gerekli")
                target = self.root / "workspaces" / job.id
                target.parent.mkdir(exist_ok=True)
                hooks = self.root / "disabled-hooks"
                hooks.mkdir(exist_ok=True)
                result = subprocess.run([git, "-c", "core.hooksPath=" + str(hooks.resolve()), "-c", "core.fsmonitor=false", "-C", job.project, "worktree", "add", "--detach", str(target), "HEAD"],
                                        capture_output=True, timeout=30, shell=False, creationflags=hidden())
                if result.returncode:
                    raise ValueError("Ayrı çalışma alanı oluşturulamadı; proje değiştirilmedi")
            job.workspace = str(target)
            if job.cancel.is_set():
                job.state = "cancelled"
                return
            argv, stdin = command(job.provider, executable, target, job.prompt, job.mode)
            env = {k: v for k, v in os.environ.items() if not any(s in k.upper() for s in ("API_KEY", "API_TOKEN", "BOT_TOKEN", "CLIENT_SECRET"))}
            # CLI uses its own existing login; REI does not forward its provider keys.
            job.process = subprocess.Popen(argv, cwd=target, env=env, shell=False, stdin=subprocess.PIPE,
                                           stdout=subprocess.PIPE, stderr=subprocess.STDOUT, creationflags=hidden())
            job.state = "running"
            self.save(job)
            def read():
                decoder = codecs.getincrementaldecoder("utf-8")(errors="replace")
                while True:
                    # Buffered read(n) can hide short progress events until n bytes/EOF.
                    block = job.process.stdout.read1(4096)
                    with self.lock:
                        text = decoder.decode(block, final=not block)
                        job.output = redact(job.output + text)[-262144:]
                    if not block:
                        break
            reader = threading.Thread(target=read, daemon=True)
            reader.start()
            if stdin:
                job.process.stdin.write(stdin.encode("utf-8"))
            job.process.stdin.close()
            deadline = time.monotonic() + timeout
            while job.process.poll() is None:
                if job.cancel.wait(.2) or time.monotonic() >= deadline:
                    terminal_state = "cancelled" if job.cancel.is_set() else "timed_out"
                    terminate(job.process)
                    job.state = terminal_state
                    break
            reader.join(3)
            if job.state not in TERMINAL:
                confirmed, job.usage_tokens = protocol_summary(job.output)
                job.state = "failed" if job.process.returncode else "completed" if confirmed else "unverified"
                job.verification = {"protocol_complete": confirmed, "process_exit_code": job.process.returncode,
                                    "task_success": False, "tests": "not_run", "diff_check": None}
                if job.mode == "edit":
                    job.changed_files, job.diff_preview, checked = inspect_changes(target)
                    job.verification["diff_check"] = checked

        except Exception as error:
            job.state = "failed"
            job.output += "\nGörev başlatılamadı: " + type(error).__name__
        finally:
            if job.process is not None and job.process.poll() is None:
                terminate(job.process)
            if job.process is not None:
                for stream in (job.process.stdin, job.process.stdout):
                    if stream is not None and not stream.closed:
                        stream.close()
            job.prompt = ""
            self.save(job)
            self.notify("agent_" + job.state, "Kodlama ajanı: " + job.provider + " · " + job.state)

    def list(self):
        with self.lock, self.db() as db:
            db.row_factory = sqlite3.Row
            return [dict(row) for row in db.execute("SELECT * FROM jobs ORDER BY created DESC LIMIT 50")]

    def detail(self, identity):
        with self.lock:
            job = self.jobs.get(identity)
            if job is None:
                return next((j for j in self.list() if j["id"] == identity), {})
            return {"id": job.id, "state": job.state, "workspace": job.workspace,
                    "untrusted_output": redact(job.output)[-24000:], "verified": False,
                    "verification": dict(job.verification), "changed_files": list(job.changed_files),
                    "untrusted_diff": job.diff_preview, "usage_tokens": job.usage_tokens}

    def cancel(self, identity):
        with self.lock:
            job = self.jobs.get(identity)
            if job is None or job.state in TERMINAL:
                return False
            job.cancel.set()
            return True

    def close(self):
        with self.lock:
            for job in self.jobs.values():
                job.cancel.set()
        self.pool.shutdown(wait=False, cancel_futures=False)


def hidden():
    return subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0


def terminate(process):
    if os.name == "nt":
        killer = Path(os.environ.get("WINDIR", "C:/Windows")) / "System32/taskkill.exe"
        subprocess.run([str(killer), "/PID", str(process.pid), "/T", "/F"], capture_output=True,
                       timeout=10, shell=False, creationflags=hidden())
    else:
        process.terminate()
    try:
        process.wait(timeout=5)
    except subprocess.TimeoutExpired:
        process.kill()
