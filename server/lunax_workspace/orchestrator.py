"""Lunax Workspace ana orkestratörü: paralel oturumlar, onay aracısı, koordinatör, terminal ve telemetri."""
from __future__ import annotations

import asyncio
import ctypes
import hashlib
import json
import os
import re
import shutil
import subprocess
import tempfile
import time
from pathlib import Path
from typing import Any, AsyncIterator

from . import git_service
from .models import (
    APP_NAME,
    get_app_version,
    new_id,
    redact_secrets,
    resolve_state_dir,
    utc_now_iso,
)
from .providers import (
    ProviderAdapter,
    TurnHandle,
    TurnResult,
    create_default_providers,
    kill_process_tree,
    subprocess_creationflags,
    subprocess_kwargs,
)
from .providers.base import clean_subprocess_env
from .errors import ConflictError, NotFoundError, ValidationError, WorkspaceError
from .checkpoints import WorkspaceCheckpointsMixin
from .extras import WorkspaceExtrasMixin, normalize_scripts
from .store import WorkspaceStore
from .tool_approvals import APPROVAL_TIMEOUT_S, INTERACTIVE_KINDS, SessionAllowList

CREATE_NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)
_MAX_FILE_READ_BYTES = 262_144
_MAX_TREE_ENTRIES = 500
_SKIP_RECURSION_DIRS = {".git", "node_modules", "__pycache__", ".venv", "venv", ".mypy_cache", ".pytest_cache"}

_DANGEROUS_COMMAND_PATTERNS: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"\brm\s+-[^\n]*r[^\n]*f[^\n]*\s+(/|\\|[A-Za-z]:\\|\*)", re.IGNORECASE), "Kök/geniş kapsamlı zorla silme (rm -rf)"),
    (re.compile(r"\b(del|erase)\s+[^\n]*/[sqf]", re.IGNORECASE), "Yinelemeli/sessiz Windows dosya silme (del /s /q)"),
    (re.compile(r"\b(rd|rmdir)\s+[^\n]*/s", re.IGNORECASE), "Yinelemeli klasör silme (rd/rmdir /s)"),
    (re.compile(r"\bremove-item\b[^\n]*-recurse[^\n]*-force", re.IGNORECASE), "PowerShell zorla yinelemeli silme"),
    (re.compile(r"\b(format|diskpart|bcdedit)\b", re.IGNORECASE), "Disk veya önyükleme düzenleme komutu"),
    (re.compile(r"\b(shutdown|reboot|restart-computer|stop-computer)\b", re.IGNORECASE), "Sistemi kapatma/yeniden başlatma komutu"),
    (re.compile(r"\bgit\s+push\b[^\n]*(--force|-f\b|--force-with-lease)", re.IGNORECASE), "Zorla uzak depo güncellemesi (git push --force)"),
    (re.compile(r"\bgit\s+reset\s+--hard\b", re.IGNORECASE), "Geri alınamaz git reset --hard işlemi"),
    (re.compile(r"\bgit\s+clean\s+-[^\n]*[fd]", re.IGNORECASE), "İzlenmeyen dosyaları kalıcı silme (git clean)"),
    (re.compile(r"\bdrop\s+(database|table|schema)\b", re.IGNORECASE), "Veritabanı nesnesi silme (DROP)"),
]


def check_dangerous_command(command: str) -> tuple[bool, str]:
    """Yıkıcı veya yüksek riskli terminal komutlarını tespit eder."""
    cmd = (command or "").strip()
    for pattern, reason in _DANGEROUS_COMMAND_PATTERNS:
        if pattern.search(cmd):
            return True, reason
    return False, ""


def _safe_resolve_under(root: Path, rel_path: str) -> Path:
    root_resolved = root.resolve()
    rel = (rel_path or "").strip()
    if not rel or rel in (".", "./", ".\\"):
        return root_resolved
    if Path(rel).is_absolute():
        raise ValidationError("Mutlak dosya yollarına izin verilmez; proje köküne göre göreli yol verin.")
    target = (root_resolved / rel).resolve()
    try:
        target.relative_to(root_resolved)
    except ValueError as exc:
        raise ValidationError("Proje klasörü dışındaki yollara erişilemez.") from exc
    return target


# ---------------------------------------------------------------------------
# Gerçek Windows / sistem telemetrisi (psutil opsiyonel, sahte sayı yok)
# ---------------------------------------------------------------------------


class _MEMORYSTATUSEX(ctypes.Structure):
    _fields_ = [
        ("dwLength", ctypes.c_ulong),
        ("dwMemoryLoad", ctypes.c_ulong),
        ("ullTotalPhys", ctypes.c_ulonglong),
        ("ullAvailPhys", ctypes.c_ulonglong),
        ("ullTotalPageFile", ctypes.c_ulonglong),
        ("ullAvailPageFile", ctypes.c_ulonglong),
        ("ullTotalVirtual", ctypes.c_ulonglong),
        ("ullAvailVirtual", ctypes.c_ulonglong),
        ("ullAvailExtendedVirtual", ctypes.c_ulonglong),
    ]


class _FILETIME(ctypes.Structure):
    _fields_ = [
        ("dwLowDateTime", ctypes.c_uint32),
        ("dwHighDateTime", ctypes.c_uint32),
    ]


def _filetime_to_int(ft: _FILETIME) -> int:
    return (int(ft.dwHighDateTime) << 32) | int(ft.dwLowDateTime)


def _read_win32_system_times() -> tuple[int, int, int] | None:
    if os.name != "nt":
        return None
    try:
        idle = _FILETIME()
        kernel = _FILETIME()
        user = _FILETIME()
        ok = ctypes.windll.kernel32.GetSystemTimes(
            ctypes.byref(idle),
            ctypes.byref(kernel),
            ctypes.byref(user),
        )
        if not ok:
            return None
        return _filetime_to_int(idle), _filetime_to_int(kernel), _filetime_to_int(user)
    except Exception:
        return None


def _read_win32_memory() -> tuple[float | None, float | None, float | None]:
    if os.name != "nt":
        return None, None, None
    try:
        stat = _MEMORYSTATUSEX()
        stat.dwLength = ctypes.sizeof(_MEMORYSTATUSEX)
        if not ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(stat)):
            return None, None, None
        total_gb = round(stat.ullTotalPhys / (1024 ** 3), 2)
        used_gb = round((stat.ullTotalPhys - stat.ullAvailPhys) / (1024 ** 3), 2)
        percent = round(((stat.ullTotalPhys - stat.ullAvailPhys) / stat.ullTotalPhys) * 100.0, 1) if stat.ullTotalPhys else None
        return percent, used_gb, total_gb
    except Exception:
        return None, None, None


class WorkspaceOrchestrator(WorkspaceCheckpointsMixin, WorkspaceExtrasMixin):
    """Lunax çoklu ajan çalışma alanı orkestratörü."""

    def __init__(
        self,
        *,
        state_dir: str | Path | None = None,
        db_path: str | Path | None = None,
        providers: dict[str, ProviderAdapter] | None = None,
    ) -> None:
        self.state_dir = resolve_state_dir(state_dir)
        self.worktrees_dir = self.state_dir / "lunax_worktrees"
        self.worktrees_dir.mkdir(parents=True, exist_ok=True)
        resolved_db = Path(db_path) if db_path is not None else (self.state_dir / "lunax_workspace.sqlite3")
        self.store = WorkspaceStore(db_path=resolved_db, recover=True)
        self.providers: dict[str, ProviderAdapter] = (
            dict(providers) if providers is not None else create_default_providers()
        )

        self._provider_cache: list[dict[str, Any]] | None = None
        self._provider_cache_ts: float = 0.0
        self._provider_cache_ttl: float = 60.0

        self._session_tasks: dict[str, asyncio.Task[Any]] = {}
        self._session_operations: set[str] = set()
        self._merge_lock = asyncio.Lock()
        self._session_cancels: dict[str, asyncio.Event] = {}
        self._session_handles: dict[str, TurnHandle] = {}
        self._subscribers: dict[str, set[asyncio.Queue[dict[str, Any]]]] = {}

        self._terminal_tasks: dict[str, asyncio.Task[Any]] = {}
        self._terminal_procs: dict[str, asyncio.subprocess.Process] = {}

        self._plan_tasks: dict[str, asyncio.Task[Any]] = {}
        self._approval_waiters: dict[str, asyncio.Future[bool]] = {}
        self._approval_allow = SessionAllowList()
        self.approval_timeout_s: float = APPROVAL_TIMEOUT_S

        self._last_win_cpu_times: tuple[int, int, int] | None = _read_win32_system_times()
        self._gpu_cache: tuple[float, dict[str, Any] | None] = (0.0, None)

    def register_provider(self, adapter: ProviderAdapter) -> None:
        self.providers[adapter.provider_id] = adapter
        self._provider_cache = None

    async def shutdown(self) -> None:
        await self.emergency_stop()
        await self.close_all_terminals()
        for waiter in list(self._approval_waiters.values()):
            if not waiter.done():
                waiter.set_result(False)
        self._approval_waiters.clear()
        self.store.close()

    # ------------------------------------------------------------------
    # Sağlık ve Sistem Telemetrisi
    # ------------------------------------------------------------------

    def health(self) -> dict[str, Any]:
        active = len([t for t in self._session_tasks.values() if not t.done()])
        return {
            "ok": True,
            "app": APP_NAME,
            "version": get_app_version(),
            "active_sessions": active,
            "pending_approvals": self.store.count_pending_approvals(),
        }

    async def _probe_gpu(self) -> dict[str, Any] | None:
        now = time.monotonic()
        cached_ts, cached_val = self._gpu_cache
        if now - cached_ts < 5.0:
            return cached_val
        smi = shutil.which("nvidia-smi")
        if not smi:
            self._gpu_cache = (now, None)
            return None
        try:
            gpu_kwargs = {"creationflags": CREATE_NO_WINDOW} if os.name == "nt" else {}
            proc = await asyncio.create_subprocess_exec(
                smi,
                "--query-gpu=name,utilization.gpu,memory.used,memory.total,temperature.gpu",
                "--format=csv,noheader,nounits",
                stdin=asyncio.subprocess.DEVNULL,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
                **gpu_kwargs,
            )
            out_b, _ = await asyncio.wait_for(proc.communicate(), timeout=2.0)
            if proc.returncode != 0:
                self._gpu_cache = (now, None)
                return None
            line = out_b.decode("utf-8", errors="replace").strip().splitlines()[0]
            parts = [p.strip() for p in line.split(",")]
            if len(parts) < 5:
                self._gpu_cache = (now, None)
                return None

            def _num(val: str) -> float | None:
                try:
                    return float(val)
                except ValueError:
                    return None

            gpu_info = {
                "name": parts[0],
                "utilization_percent": _num(parts[1]),
                "memory_used_mb": _num(parts[2]),
                "memory_total_mb": _num(parts[3]),
                "temperature_c": _num(parts[4]),
            }
            self._gpu_cache = (now, gpu_info)
            return gpu_info
        except Exception:
            self._gpu_cache = (now, None)
            return None

    async def get_system_metrics(self) -> dict[str, Any]:
        cpu_percent: float | None = None
        mem_percent: float | None = None
        mem_used_gb: float | None = None
        mem_total_gb: float | None = None
        disk_percent: float | None = None

        try:
            import psutil  # type: ignore

            cpu_percent = round(float(psutil.cpu_percent(interval=None)), 1)
            vm = psutil.virtual_memory()
            mem_percent = round(float(vm.percent), 1)
            mem_used_gb = round(float(vm.used) / (1024 ** 3), 2)
            mem_total_gb = round(float(vm.total) / (1024 ** 3), 2)
        except ImportError:
            mem_percent, mem_used_gb, mem_total_gb = _read_win32_memory()
            if os.name == "nt":
                prev = self._last_win_cpu_times
                curr = _read_win32_system_times()
                if prev is None or curr == prev:
                    await asyncio.sleep(0.08)
                    prev = curr or _read_win32_system_times()
                    await asyncio.sleep(0.08)
                    curr = _read_win32_system_times()
                if prev is not None and curr is not None:
                    idle_d = curr[0] - prev[0]
                    kernel_d = curr[1] - prev[1]
                    user_d = curr[2] - prev[2]
                    total_d = kernel_d + user_d
                    if total_d > 0:
                        busy = max(0, total_d - idle_d)
                        cpu_percent = round((busy / total_d) * 100.0, 1)
                    self._last_win_cpu_times = curr

        try:
            anchor = self.state_dir.anchor or str(self.state_dir)
            du = shutil.disk_usage(anchor)
            if du.total > 0:
                disk_percent = round((du.used / du.total) * 100.0, 1)
        except Exception:
            disk_percent = None

        gpu = await self._probe_gpu()
        active_agents = len([t for t in self._session_tasks.values() if not t.done()])
        running_commands = len([t for t in self._terminal_tasks.values() if not t.done()])

        return {
            "cpu_percent": cpu_percent,
            "memory_percent": mem_percent,
            "memory_used_gb": mem_used_gb,
            "memory_total_gb": mem_total_gb,
            "disk_percent": disk_percent,
            "gpu": gpu,
            "active_agents": active_agents,
            "running_commands": running_commands,
        }

    # ------------------------------------------------------------------
    # Canlı Alt-Ajan Zihin Ağı (Live Sub-Agent Mind Graph & SSE)
    # ------------------------------------------------------------------

    @staticmethod
    def _summarize_event_activity(ev: dict[str, Any]) -> str:
        kind = str(ev.get("kind") or "")
        data = ev.get("data") if isinstance(ev.get("data"), dict) else {}
        text = str(ev.get("text") or "").strip()
        if kind in ("tool_call", "tool_use", "tool_result"):
            tool_name = str(data.get("tool") or text or kind).strip()
            snippet = f"⚡ {tool_name}"
        elif kind == "approval_requested":
            snippet = f"Onay bekliyor: {text or data.get('kind') or 'işlem'}"
        elif kind == "worktree_ready":
            snippet = f"Worktree hazır: {data.get('branch') or text}"
        elif text:
            snippet = re.sub(r"\s+", " ", text)
        else:
            snippet = kind
        return redact_secrets(snippet)[:90]

    async def get_mind_graph(self, *, project_id: str | None = None) -> dict[str, Any]:
        """Gerçek zamanlı proje, sağlayıcı, alt-ajan, terminal, onay ve cihaz topolojisi üretir."""
        pid_filter = project_id.strip() if project_id else None
        projects_all = await self.list_projects()
        projects = [p for p in projects_all if (not pid_filter or p["id"] == pid_filter)]
        project_ids = {p["id"] for p in projects}

        providers = await self.discover_providers(refresh=False)
        plans = self.store.list_plans(project_id=pid_filter)[:12]
        sessions_raw = self.store.list_sessions(project_id=pid_filter)
        active_statuses = {"running", "planning", "awaiting_approval"}
        sessions_sorted = sorted(
            sessions_raw,
            key=lambda s: (0 if s.get("status") in active_statuses else 1, s.get("updated_at") or ""),
        )
        # Active first, then newest first within each group
        active_group = [s for s in sessions_raw if s.get("status") in active_statuses]
        idle_group = [s for s in sessions_raw if s.get("status") not in active_statuses]
        sessions = (active_group + idle_group)[:30]
        session_ids = {s["id"] for s in sessions}

        pending_approvals_all = self.store.list_approvals(status="pending")
        if pid_filter:
            all_proj_sids = {s["id"] for s in sessions_raw}
            pending_approvals = [
                a for a in pending_approvals_all
                if not a.get("session_id") or a["session_id"] in all_proj_sids
            ]
        else:
            pending_approvals = pending_approvals_all

        runs_raw = self.store.list_terminal_runs(project_id=pid_filter, limit=24)
        active_runs = [r for r in runs_raw if r.get("status") in ("running", "queued", "awaiting_approval")]
        recent_done_runs = [r for r in runs_raw if r.get("status") not in ("running", "queued", "awaiting_approval")][:6]
        runs = active_runs + recent_done_runs

        metrics = await self.get_system_metrics()

        # Real paired non-mock devices only (no boot(), no mocks)
        real_devices: list[dict[str, Any]] = []
        try:
            from devices import registry as dev_reg

            for dev_id, driver in list(getattr(dev_reg, "_DRIVERS", {}).items()):
                if str(dev_id).startswith("mock-"):
                    continue
                st = driver.status() if hasattr(driver, "status") else {"id": dev_id}
                if str(st.get("kind") or "").lower() == "mock":
                    continue
                real_devices.append(st)
        except Exception:
            real_devices = []

        # Map coordinator plan steps <-> session ids
        step_by_session: dict[str, tuple[dict[str, Any], dict[str, Any]]] = {}
        session_by_plan_step: dict[tuple[str, str], str] = {}
        for pl in plans:
            for step in pl.get("steps") or []:
                sid = step.get("session_id")
                if sid:
                    step_by_session[sid] = (pl, step)
                    session_by_plan_step[(pl["id"], str(step.get("id") or ""))] = sid

        pending_by_session: dict[str, int] = {}
        for ap in pending_approvals:
            sid = ap.get("session_id")
            if sid:
                pending_by_session[sid] = pending_by_session.get(sid, 0) + 1

        active_sessions_by_prov: dict[str, int] = {}
        for s in sessions:
            if s.get("status") in active_statuses and s.get("provider_id"):
                pv = s["provider_id"]
                active_sessions_by_prov[pv] = active_sessions_by_prov.get(pv, 0) + 1

        nodes: list[dict[str, Any]] = []
        edges: list[dict[str, Any]] = []
        recent_feed: list[dict[str, Any]] = []

        core_status = (
            "active"
            if (active_group or [r for r in active_runs if r.get("status") == "running"])
            else ("approval" if pending_approvals else "idle")
        )
        nodes.append(
            {
                "id": "core:lunax",
                "kind": "core",
                "label": "LUNAX CORE",
                "status": core_status,
                "version": get_app_version(),
                "active_agents": len(active_group),
                "pending_approvals": len(pending_approvals),
                "running_commands": metrics.get("running_commands", 0),
                "metrics": metrics,
            }
        )

        for p in projects:
            proj_active = int(p.get("active_agents") or 0) > 0 or any(
                r.get("project_id") == p["id"] and r.get("status") == "running" for r in active_runs
            )
            nodes.append(
                {
                    "id": f"proj:{p['id']}",
                    "kind": "project",
                    "raw_id": p["id"],
                    "label": p.get("name") or p["id"],
                    "path": p.get("path") or "",
                    "git_branch": p.get("git_branch") or "",
                    "git_dirty": bool(p.get("git_dirty")),
                    "is_git_repo": bool(p.get("is_git_repo")),
                    "active_agents": int(p.get("active_agents") or 0),
                    "status": "active" if proj_active else "idle",
                }
            )
            edges.append(
                {
                    "id": f"edge:core->proj:{p['id']}",
                    "source": "core:lunax",
                    "target": f"proj:{p['id']}",
                    "kind": "owns_project",
                    "active": proj_active,
                    "label": p.get("git_branch") or "",
                }
            )

        ready_providers = 0
        for pv in providers:
            pvid = str(pv.get("id") or "")
            auth = str(pv.get("auth_status") or "").lower()
            installed = bool(pv.get("installed"))
            ready = installed and auth in ("authenticated", "ready", "logged_in", "ok", "local", "available", "connected")
            if ready:
                ready_providers += 1
            active_cnt = active_sessions_by_prov.get(pvid, 0)
            pv_status = "running" if active_cnt > 0 else ("ready" if ready else ("needs_auth" if installed else "uninstalled"))
            nodes.append(
                {
                    "id": f"prov:{pvid}",
                    "kind": "provider",
                    "raw_id": pvid,
                    "label": pv.get("name") or pvid,
                    "installed": installed,
                    "auth_status": pv.get("auth_status") or "",
                    "active_sessions": active_cnt,
                    "status": pv_status,
                }
            )
            edges.append(
                {
                    "id": f"edge:core->prov:{pvid}",
                    "source": "core:lunax",
                    "target": f"prov:{pvid}",
                    "kind": "provider_link",
                    "active": active_cnt > 0,
                    "label": f"{active_cnt} aktif" if active_cnt > 0 else "",
                }
            )

        plan_ids: set[str] = set()
        for pl in plans:
            pl_id = pl["id"]
            plan_ids.add(pl_id)
            steps = pl.get("steps") or []
            completed_cnt = sum(1 for st in steps if st.get("status") == "completed")
            pl_active = pl.get("status") == "running"
            nodes.append(
                {
                    "id": f"plan:{pl_id}",
                    "kind": "plan",
                    "raw_id": pl_id,
                    "project_id": pl.get("project_id") or "",
                    "label": (pl.get("instruction") or "Koordinatör Planı")[:48],
                    "instruction": pl.get("instruction") or "",
                    "status": pl.get("status") or "planned",
                    "step_total": len(steps),
                    "step_completed": completed_cnt,
                    "steps": [
                        {
                            "id": st.get("id"),
                            "title": st.get("title"),
                            "role": st.get("role"),
                            "provider_id": st.get("provider_id"),
                            "status": st.get("status"),
                            "session_id": st.get("session_id"),
                            "depends_on": st.get("depends_on") or [],
                        }
                        for st in steps
                    ],
                    "updated_at": pl.get("updated_at") or "",
                }
            )
            if pl.get("project_id") in project_ids:
                edges.append(
                    {
                        "id": f"edge:proj:{pl['project_id']}->plan:{pl_id}",
                        "source": f"proj:{pl['project_id']}",
                        "target": f"plan:{pl_id}",
                        "kind": "orchestrates",
                        "active": pl_active,
                        "label": f"{completed_cnt}/{len(steps)}",
                    }
                )

        known_provider_ids = {str(pv.get("id") or "") for pv in providers}
        for s in sessions:
            sid = s["id"]
            ev_list = self.store.list_events(sid, since=0, limit=200)
            tail_events = ev_list[-3:] if ev_list else []
            current_activity = ""
            last_event_kind = ""
            last_event_at = s.get("updated_at") or ""
            for ev in reversed(tail_events):
                summary_line = self._summarize_event_activity(ev)
                if summary_line:
                    current_activity = summary_line
                    last_event_kind = str(ev.get("kind") or "")
                    last_event_at = str(ev.get("created_at") or last_event_at)
                    break

            parent_info = step_by_session.get(sid)
            parent_plan_id = parent_info[0]["id"] if parent_info else None
            step_meta = parent_info[1] if parent_info else None
            is_subagent = parent_plan_id is not None
            is_active = s.get("status") in active_statuses

            nodes.append(
                {
                    "id": f"sess:{sid}",
                    "kind": "subagent" if is_subagent else "session",
                    "raw_id": sid,
                    "session_id": sid,
                    "project_id": s.get("project_id") or "",
                    "provider_id": s.get("provider_id") or "",
                    "model": s.get("model") or "",
                    "label": (s.get("title") or "Ajan Oturumu")[:44],
                    "title": s.get("title") or "Ajan Oturumu",
                    "status": s.get("status") or "waiting",
                    "role": (step_meta.get("role") if step_meta else "agent") or "agent",
                    "parent_plan_id": parent_plan_id,
                    "step_id": step_meta.get("id") if step_meta else None,
                    "depends_on": list(step_meta.get("depends_on") or []) if step_meta else [],
                    "worktree_branch": s.get("worktree_branch") or "",
                    "cwd": s.get("cwd") or "",
                    "permission_mode": s.get("permission_mode") or "supervised",
                    "usage": s.get("usage") or {},
                    "duration_ms": int(s.get("duration_ms") or 0),
                    "pending_approvals": pending_by_session.get(sid, 0),
                    "last_error": s.get("last_error") or "",
                    "current_activity": current_activity,
                    "last_event_kind": last_event_kind,
                    "last_event_at": last_event_at,
                    "updated_at": s.get("updated_at") or "",
                }
            )

            if parent_plan_id and parent_plan_id in plan_ids:
                edges.append(
                    {
                        "id": f"edge:plan:{parent_plan_id}->sess:{sid}",
                        "source": f"plan:{parent_plan_id}",
                        "target": f"sess:{sid}",
                        "kind": "subagent",
                        "active": is_active,
                        "label": str(step_meta.get("role") or "") if step_meta else "",
                    }
                )
                for dep_step_id in (step_meta.get("depends_on") or []) if step_meta else []:
                    dep_sid = session_by_plan_step.get((parent_plan_id, str(dep_step_id)))
                    if dep_sid and dep_sid in session_ids:
                        edges.append(
                            {
                                "id": f"edge:dep:{dep_sid}->sess:{sid}",
                                "source": f"sess:{dep_sid}",
                                "target": f"sess:{sid}",
                                "kind": "depends_on",
                                "active": is_active,
                                "label": "bağımlılık",
                            }
                        )
            elif s.get("project_id") in project_ids:
                edges.append(
                    {
                        "id": f"edge:proj:{s['project_id']}->sess:{sid}",
                        "source": f"proj:{s['project_id']}",
                        "target": f"sess:{sid}",
                        "kind": "session_link",
                        "active": is_active,
                        "label": s.get("worktree_branch") or "",
                    }
                )

            pvid = str(s.get("provider_id") or "")
            if pvid and pvid in known_provider_ids:
                edges.append(
                    {
                        "id": f"edge:sess:{sid}->prov:{pvid}",
                        "source": f"sess:{sid}",
                        "target": f"prov:{pvid}",
                        "kind": "uses_provider",
                        "active": is_active,
                        "label": "",
                    }
                )

            if tail_events:
                latest = tail_events[-1]
                recent_feed.append(
                    {
                        "ts": str(latest.get("created_at") or s.get("updated_at") or ""),
                        "node_id": f"sess:{sid}",
                        "session_id": sid,
                        "kind": str(latest.get("kind") or s.get("status") or "event"),
                        "title": (s.get("title") or sid)[:42],
                        "detail": current_activity or str(s.get("status") or ""),
                        "tone": "cyan" if is_active else ("crimson" if s.get("status") == "error" else "emerald"),
                    }
                )

        for r in runs:
            rid = r["id"]
            r_active = r.get("status") in ("running", "queued", "awaiting_approval")
            nodes.append(
                {
                    "id": f"term:{rid}",
                    "kind": "terminal",
                    "raw_id": rid,
                    "project_id": r.get("project_id") or "",
                    "session_id": r.get("session_id"),
                    "label": (r.get("command") or "terminal")[:36],
                    "command": r.get("command") or "",
                    "status": r.get("status") or "completed",
                    "is_test": bool(r.get("is_test")),
                    "exit_code": r.get("exit_code"),
                    "duration_ms": int(r.get("duration_ms") or 0),
                    "updated_at": r.get("updated_at") or "",
                }
            )
            if r.get("session_id") and r["session_id"] in session_ids:
                edges.append(
                    {
                        "id": f"edge:sess:{r['session_id']}->term:{rid}",
                        "source": f"sess:{r['session_id']}",
                        "target": f"term:{rid}",
                        "kind": "terminal",
                        "active": r_active,
                        "label": "test" if r.get("is_test") else "cmd",
                    }
                )
            elif r.get("project_id") in project_ids:
                edges.append(
                    {
                        "id": f"edge:proj:{r['project_id']}->term:{rid}",
                        "source": f"proj:{r['project_id']}",
                        "target": f"term:{rid}",
                        "kind": "terminal",
                        "active": r_active,
                        "label": "test" if r.get("is_test") else "cmd",
                    }
                )
            recent_feed.append(
                {
                    "ts": str(r.get("updated_at") or r.get("created_at") or ""),
                    "node_id": f"term:{rid}",
                    "session_id": r.get("session_id") or "",
                    "kind": "terminal",
                    "title": (r.get("command") or "")[:40],
                    "detail": f"durum={r.get('status')}" + (f" ({r.get('exit_code')})" if r.get("exit_code") is not None else ""),
                    "tone": "cyan" if r_active else ("emerald" if r.get("exit_code") == 0 else "crimson"),
                }
            )

        for ap in pending_approvals:
            aid = ap["id"]
            nodes.append(
                {
                    "id": f"appr:{aid}",
                    "kind": "approval",
                    "raw_id": aid,
                    "session_id": ap.get("session_id"),
                    "label": (ap.get("target") or ap.get("kind") or "Onay")[:36],
                    "approval_kind": ap.get("kind") or "",
                    "risk_level": ap.get("risk_level") or "medium",
                    "summary": ap.get("summary") or "",
                    "status": "pending",
                    "created_at": ap.get("created_at") or "",
                }
            )
            parent_ref = (
                f"sess:{ap['session_id']}"
                if ap.get("session_id") and ap["session_id"] in session_ids
                else "core:lunax"
            )
            edges.append(
                {
                    "id": f"edge:{parent_ref}->appr:{aid}",
                    "source": parent_ref,
                    "target": f"appr:{aid}",
                    "kind": "approval",
                    "active": True,
                    "label": ap.get("risk_level") or "onay",
                }
            )
            recent_feed.append(
                {
                    "ts": str(ap.get("created_at") or ""),
                    "node_id": f"appr:{aid}",
                    "session_id": ap.get("session_id") or "",
                    "kind": "approval",
                    "title": f"Onay: {(ap.get('target') or ap.get('kind') or '')[:32]}",
                    "detail": (ap.get("summary") or "")[:72],
                    "tone": "amber",
                }
            )

        for dev in real_devices:
            did = str(dev.get("id") or dev.get("name") or "device")
            connected = bool(dev.get("connected"))
            nodes.append(
                {
                    "id": f"dev:{did}",
                    "kind": "device",
                    "raw_id": did,
                    "label": str(dev.get("name") or did)[:32],
                    "status": "ready" if connected else "idle",
                    "connected": connected,
                    "device_type": dev.get("kind") or dev.get("platform") or "device",
                }
            )
            edges.append(
                {
                    "id": f"edge:core->dev:{did}",
                    "source": "core:lunax",
                    "target": f"dev:{did}",
                    "kind": "device",
                    "active": connected,
                    "label": "bağlı" if connected else "",
                }
            )

        recent_feed.sort(key=lambda item: item.get("ts") or "", reverse=True)
        return {
            "nodes": nodes,
            "edges": edges,
            "recent_feed": recent_feed[:15],
            "summary": {
                "total_nodes": len(nodes),
                "total_edges": len(edges),
                "active_agents": len(active_group),
                "running_commands": metrics.get("running_commands", 0),
                "pending_approvals": len(pending_approvals),
                "ready_providers": ready_providers,
                "total_providers": len(providers),
                "generated_at": utc_now_iso(),
            },
        }

    async def stream_mind_graph(
        self,
        *,
        project_id: str | None = None,
        interval_s: float = 1.5,
        once: bool = False,
    ) -> AsyncIterator[dict[str, Any]]:
        """Zihin Ağı topoloji anlık görüntülerini SSE akışı olarak yayınlar."""

        def _sig(snap: dict[str, Any]) -> str:
            payload = {
                "nodes": [
                    (n.get("id"), n.get("status"), n.get("current_activity"), n.get("step_completed"), n.get("pending_approvals"))
                    for n in snap.get("nodes") or []
                ],
                "edges": [(e.get("id"), e.get("active")) for e in snap.get("edges") or []],
                "summary": {
                    k: (snap.get("summary") or {}).get(k)
                    for k in ("active_agents", "running_commands", "pending_approvals", "ready_providers")
                },
            }
            return hashlib.sha256(json.dumps(payload, sort_keys=True, ensure_ascii=False).encode("utf-8")).hexdigest()

        first = await self.get_mind_graph(project_id=project_id)
        last_sig = _sig(first)
        last_emit = time.monotonic()
        yield first
        if once:
            return

        step = max(0.5, float(interval_s))
        while True:
            await asyncio.sleep(step)
            snap = await self.get_mind_graph(project_id=project_id)
            cur_sig = _sig(snap)
            now = time.monotonic()
            if cur_sig != last_sig or (now - last_emit) >= 4.5:
                last_sig = cur_sig
                last_emit = now
                yield snap

    # ------------------------------------------------------------------
    # Projeler, Dosya Ağacı ve Git İnceleme
    # ------------------------------------------------------------------

    async def _enrich_project(self, proj: dict[str, Any]) -> dict[str, Any]:
        git_info = await git_service.inspect_repo(proj["path"])
        active = sum(
            1
            for sid, task in self._session_tasks.items()
            if not task.done() and (self.store.get_session(sid) or {}).get("project_id") == proj["id"]
        )
        return {
            "id": proj["id"],
            "name": proj["name"],
            "path": proj["path"],
            "git_branch": git_info["branch"],
            "git_dirty": bool(git_info["dirty"]),
            "is_git_repo": bool(git_info["is_git_repo"]),
            "default_provider": proj["default_provider"],
            "default_model": proj["default_model"],
            "settings": proj["settings"],
            "last_opened_at": proj["last_opened_at"],
            "active_agents": active,
        }

    async def list_projects(self) -> list[dict[str, Any]]:
        rows = self.store.list_projects()
        return list(await asyncio.gather(*(self._enrich_project(r) for r in rows)))

    async def add_project(
        self,
        *,
        path: str,
        name: str | None = None,
        default_provider: str | None = None,
        default_model: str | None = None,
        settings: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        raw_path = (path or "").strip()
        if not raw_path:
            raise ValidationError("Proje klasör yolu boş olamaz.")
        resolved = Path(raw_path).expanduser().resolve()
        if not resolved.exists() or not resolved.is_dir():
            raise ValidationError(f"Proje klasörü bulunamadı: {resolved}")
        proj = self.store.create_or_open_project(
            path=str(resolved),
            name=name,
            default_provider=default_provider,
            default_model=default_model,
            settings=self.normalize_project_settings(settings),
        )
        return await self._enrich_project(proj)

    async def update_project(
        self,
        project_id: str,
        *,
        name: str | None = None,
        default_provider: str | None = None,
        default_model: str | None = None,
        settings: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        updated = self.store.update_project(
            project_id,
            name=name,
            default_provider=default_provider,
            default_model=default_model,
            settings=self.normalize_project_settings(settings),
        )
        if not updated:
            raise NotFoundError(f"Proje bulunamadı: {project_id}")
        return await self._enrich_project(updated)

    def delete_project(self, project_id: str) -> None:
        if not self.store.delete_project(project_id):
            raise NotFoundError(f"Proje bulunamadı: {project_id}")

    def _require_project(self, project_id: str) -> dict[str, Any]:
        proj = self.store.get_project(project_id)
        if not proj:
            raise NotFoundError(f"Proje bulunamadı: {project_id}")
        return proj

    def get_project_tree(self, project_id: str, *, subpath: str = "", depth: int = 2) -> dict[str, Any]:
        proj = self._require_project(project_id)
        root = Path(proj["path"]).resolve()
        start = _safe_resolve_under(root, subpath)
        if not start.is_dir():
            raise ValidationError(f"Klasör bulunamadı: {subpath or '.'}")

        max_depth = max(1, min(int(depth), 6))
        entries: list[dict[str, Any]] = []

        def _walk(cur: Path, level: int) -> None:
            if len(entries) >= _MAX_TREE_ENTRIES:
                return
            try:
                children = sorted(cur.iterdir(), key=lambda p: (not p.is_dir(), p.name.lower()))
            except OSError:
                return
            for child in children:
                if len(entries) >= _MAX_TREE_ENTRIES:
                    break
                if child.name == ".git":
                    continue
                is_dir = child.is_dir()
                size = 0
                if not is_dir:
                    try:
                        size = int(child.stat().st_size)
                    except OSError:
                        size = 0
                rel = child.relative_to(root).as_posix()
                entries.append(
                    {
                        "name": child.name,
                        "path": rel,
                        "is_dir": is_dir,
                        "size": size,
                    }
                )
                if is_dir and level < max_depth and child.name not in _SKIP_RECURSION_DIRS:
                    _walk(child, level + 1)

        _walk(start, 1)
        return {"root": str(root), "entries": entries}

    def read_project_file(self, project_id: str, rel_path: str) -> dict[str, Any]:
        proj = self._require_project(project_id)
        root = Path(proj["path"]).resolve()
        target = _safe_resolve_under(root, rel_path)
        if not target.exists() or not target.is_file():
            raise NotFoundError(f"Dosya bulunamadı: {rel_path}")
        size = int(target.stat().st_size)
        truncated = size > _MAX_FILE_READ_BYTES
        with target.open("rb") as fh:
            raw = fh.read(_MAX_FILE_READ_BYTES)
        if b"\x00" in raw[:4096]:
            content = f"[İkili dosya önizlenemiyor - boyut: {size} bayt]"
        else:
            content = raw.decode("utf-8", errors="replace")
        return {
            "path": target.relative_to(root).as_posix(),
            "content": content,
            "size": size,
            "truncated": truncated,
        }

    async def get_project_git(self, project_id: str) -> dict[str, Any]:
        proj = self._require_project(project_id)
        return await git_service.inspect_repo(proj["path"])

    # ------------------------------------------------------------------
    # Sağlayıcı Keşfi
    # ------------------------------------------------------------------

    async def discover_providers(self, *, refresh: bool = False) -> list[dict[str, Any]]:
        now = time.monotonic()
        if not refresh and self._provider_cache is not None and (now - self._provider_cache_ts) < self._provider_cache_ttl:
            return list(self._provider_cache)

        async def _safe_discover(adapter: ProviderAdapter) -> dict[str, Any]:
            try:
                return await adapter.discover()
            except Exception as exc:
                return {
                    "id": adapter.provider_id,
                    "name": adapter.name,
                    "installed": False,
                    "binary_path": None,
                    "version": None,
                    "auth_status": "error",
                    "auth_detail": f"Keşif sırasında hata oluştu: {exc}",
                    "models": [],
                    "default_model": None,
                    "supports_acp": adapter.supports_acp,
                    "supports_resume": adapter.supports_resume,
                    "install_hint": adapter.install_hint,
                    "usage_info": {},
                    "note": str(exc),
                }

        adapters = list(self.providers.values())
        results = list(await asyncio.gather(*(_safe_discover(a) for a in adapters)))
        for adapter, info in zip(adapters, results):
            if isinstance(info, dict):
                info.setdefault("supports_effort", bool(getattr(adapter, "supports_effort", False)))
                info.setdefault("supports_images", bool(getattr(adapter, "supports_images", False)))
        self._provider_cache = results
        self._provider_cache_ts = now
        return list(results)

    # ------------------------------------------------------------------
    # Olay Yayınlama ve SSE Akışı
    # ------------------------------------------------------------------

    async def _emit_event(
        self,
        session_id: str,
        kind: str,
        text: str = "",
        data: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        event = self.store.append_event(session_id, kind, text, data)
        subs = list(self._subscribers.get(session_id, set()))
        for q in subs:
            if q.full():
                try:
                    q.get_nowait()
                except asyncio.QueueEmpty:
                    pass
            try:
                q.put_nowait(event)
            except asyncio.QueueFull:
                pass
        return event

    def get_events(self, session_id: str, *, since: int = 0) -> dict[str, Any]:
        if not self.store.get_session(session_id):
            raise NotFoundError(f"Oturum bulunamadı: {session_id}")
        events = self.store.list_events(session_id, since=since)
        last_seq = events[-1]["seq"] if events else int(since)
        return {"events": events, "last_seq": last_seq}

    async def stream_events(self, session_id: str, *, since: int = 0) -> AsyncIterator[dict[str, Any]]:
        if not self.store.get_session(session_id):
            raise NotFoundError(f"Oturum bulunamadı: {session_id}")
        queue: asyncio.Queue[dict[str, Any]] = asyncio.Queue(maxsize=500)
        self._subscribers.setdefault(session_id, set()).add(queue)
        last_seq = int(since)
        try:
            for ev in self.store.list_events(session_id, since=since):
                last_seq = max(last_seq, int(ev["seq"]))
                yield ev
            while True:
                ev = await queue.get()
                if int(ev["seq"]) <= last_seq:
                    continue
                last_seq = int(ev["seq"])
                yield ev
        finally:
            subs = self._subscribers.get(session_id)
            if subs is not None:
                subs.discard(queue)
                if not subs:
                    self._subscribers.pop(session_id, None)

    # ------------------------------------------------------------------
    # Oturum Yaşam Döngüsü ve Paralel Ajan Çalıştırma
    # ------------------------------------------------------------------

    def list_sessions(self, *, project_id: str | None = None) -> list[dict[str, Any]]:
        return self.store.list_sessions(project_id=project_id)

    def get_session_detail(self, session_id: str) -> dict[str, Any]:
        session = self.store.get_session(session_id)
        if not session:
            raise NotFoundError(f"Oturum bulunamadı: {session_id}")
        events = self.store.list_events(session_id, since=0)
        approvals = self.store.list_approvals(status="all", session_id=session_id)
        return {"session": session, "events": events, "approvals": approvals}

    async def create_session(
        self,
        *,
        project_id: str = "",
        provider_id: str = "auto",
        model: str | None = None,
        title: str | None = None,
        prompt: str | None = None,
        use_worktree: bool = True,
        permission_mode: str = "supervised",
        effort: str | None = None,
        attachments: list[str] | None = None,
    ) -> dict[str, Any]:
        turn_opts = self.build_turn_options(effort=effort, attachments=attachments)
        pid = (project_id or "").strip()
        if not pid:
            recent = self.store.list_projects()
            if not recent:
                raise ValidationError("Önce bir proje ekleyin.")
            proj = recent[0]
            pid = proj["id"]
        else:
            proj = self._require_project(pid)

        resolved_provider = (provider_id or "").strip() or "auto"
        if resolved_provider == "auto":
            proj_default = (proj.get("default_provider") or "").strip()
            if proj_default and proj_default in self.providers:
                resolved_provider = proj_default
            elif "claude-code" in self.providers:
                resolved_provider = "claude-code"
            elif self.providers:
                resolved_provider = next(iter(self.providers))
        if resolved_provider not in self.providers:
            raise ValidationError(f"Bilinmeyen sağlayıcı: {resolved_provider}")

        sid = new_id("ses")
        resolved_title = (title or "").strip() or (
            (prompt or "").strip().splitlines()[0][:64] if (prompt or "").strip() else f"{resolved_provider} oturumu"
        )
        cwd = proj["path"]
        worktree_path: str | None = None
        worktree_branch: str | None = None
        base_branch: str | None = None

        if use_worktree:
            git_info = await git_service.inspect_repo(proj["path"])
            if git_info["is_git_repo"] and await git_service.has_commits(proj["path"]):
                wt = await git_service.create_worktree(
                    repo_path=proj["path"],
                    base_dir=self.worktrees_dir,
                    session_id=sid,
                    provider_id=resolved_provider,
                    slug=resolved_title,
                )
                worktree_path = wt["worktree_path"]
                worktree_branch = wt["worktree_branch"]
                base_branch = wt["base_branch"]
                cwd = worktree_path

        initial_status = "running" if (prompt or "").strip() else "waiting"
        session = self.store.create_session(
            session_id=sid,
            project_id=pid,
            title=resolved_title,
            provider_id=resolved_provider,
            model=model or proj.get("default_model"),
            status=initial_status,
            cwd=cwd,
            worktree_path=worktree_path,
            worktree_branch=worktree_branch,
            base_branch=base_branch,
            permission_mode=permission_mode,
        )
        await self._emit_event(
            sid,
            "session_created",
            f"Oturum oluşturuldu ({resolved_provider})",
            {
                "provider_id": resolved_provider,
                "cwd": cwd,
                "worktree_branch": worktree_branch,
                "base_branch": base_branch,
            },
        )

        if (prompt or "").strip():
            session = await self._start_turn_task(session, prompt.strip(), turn_opts)
        return session

    async def send_message(
        self,
        session_id: str,
        *,
        prompt: str,
        model: str | None = None,
        permission_mode: str | None = None,
        effort: str | None = None,
        attachments: list[str] | None = None,
    ) -> dict[str, Any]:
        session = self.store.get_session(session_id)
        if not session:
            raise NotFoundError(f"Oturum bulunamadı: {session_id}")
        turn_opts = self.build_turn_options(effort=effort, attachments=attachments)
        existing_task = self._session_tasks.get(session_id)
        if session_id in self._session_operations or (existing_task is not None and not existing_task.done()):
            raise ConflictError("Bu oturumda zaten aktif çalışan bir tur var.")

        updates: dict[str, Any] = {"last_error": None}
        if model is not None:
            updates["model"] = model
        if permission_mode is not None:
            updates["permission_mode"] = permission_mode
        session = self.store.update_session(session_id, **updates) or session
        return await self._start_turn_task(session, prompt.strip(), turn_opts)

    async def _start_turn_task(
        self,
        session: dict[str, Any],
        prompt: str,
        turn_opts: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        sid = session["id"]
        adapter = self.providers.get(session["provider_id"])
        if not adapter:
            raise ValidationError(f"Sağlayıcı kayıtlı değil: {session['provider_id']}")

        cancel_event = asyncio.Event()
        self._session_cancels[sid] = cancel_event
        updated = self.store.update_session(sid, status="running", last_error=None) or session
        opts = dict(turn_opts or {})
        turn_index = self.next_turn_index(sid)
        msg_data: dict[str, Any] = {"model": updated.get("model"), "turn": turn_index}
        if opts.get("turn_effort"):
            msg_data["effort"] = opts["turn_effort"]
        if opts.get("turn_images"):
            msg_data["attachments"] = len(opts["turn_images"])
        await self._emit_event(sid, "user_message", prompt, msg_data)
        turn_session = {**updated, **opts}

        async def _runner() -> None:
            started = time.monotonic()

            async def _emit(kind: str, text: str = "", data: dict[str, Any] | None = None) -> None:
                await self._emit_event(sid, kind, text, data)

            def _on_handle(handle: TurnHandle) -> None:
                self._session_handles[sid] = handle

            async def _acp_approval_cb(
                kind: str,
                target: str,
                summary: str,
                risk_level: str,
                metadata: dict[str, Any],
            ) -> bool:
                return await self._request_interactive_approval(
                    session_id=sid,
                    kind=kind,
                    target=target,
                    summary=summary,
                    risk_level=risk_level,
                    metadata=metadata,
                )

            try:
                await self.checkpoint_before_turn(updated, turn_index)
                result: TurnResult = await adapter.run_turn(
                    session=turn_session,
                    prompt=prompt,
                    cwd=updated["cwd"],
                    emit=_emit,
                    cancel_event=cancel_event,
                    resume_id=updated.get("provider_session_id") if adapter.supports_resume else None,
                    on_handle=_on_handle,
                    approval_callback=_acp_approval_cb,
                )
            except asyncio.CancelledError:
                elapsed = int((time.monotonic() - started) * 1000)
                cur = self.store.get_session(sid) or updated
                self.store.update_session(
                    sid,
                    status="cancelled",
                    duration_ms=int(cur.get("duration_ms") or 0) + elapsed,
                )
                await self._emit_event(sid, "session_cancelled", "Oturum kullanıcı tarafından iptal edildi.", None)
                raise
            except Exception as exc:
                elapsed = int((time.monotonic() - started) * 1000)
                cur = self.store.get_session(sid) or updated
                err_txt = str(exc)
                self.store.update_session(
                    sid,
                    status="error",
                    last_error=err_txt,
                    duration_ms=int(cur.get("duration_ms") or 0) + elapsed,
                )
                await self._emit_event(sid, "session_error", err_txt, None)
                return
            finally:
                self._session_handles.pop(sid, None)
                self._session_cancels.pop(sid, None)
                if self._session_tasks.get(sid) is asyncio.current_task():
                    self._session_tasks.pop(sid, None)

            cur = self.store.get_session(sid) or updated
            merged_usage = dict(cur.get("usage") or {})
            for k, v in (result.usage or {}).items():
                if isinstance(v, (int, float)) and k in (
                    "input_tokens",
                    "output_tokens",
                    "cached_input_tokens",
                    "cache_read_input_tokens",
                    "cache_creation_input_tokens",
                    "total_cost_usd",
                    "prompt_eval_count",
                    "eval_count",
                ):
                    merged_usage[k] = round(float(merged_usage.get(k, 0)) + float(v), 6) if isinstance(v, float) else int(merged_usage.get(k, 0)) + int(v)
                else:
                    merged_usage[k] = v
            total_dur = int(cur.get("duration_ms") or 0) + int(result.duration_ms or 0)
            psid = result.provider_session_id or cur.get("provider_session_id")

            if result.cancelled or cancel_event.is_set():
                self.store.update_session(
                    sid,
                    status="cancelled",
                    provider_session_id=psid,
                    usage=merged_usage,
                    duration_ms=total_dur,
                )
                await self._emit_event(sid, "session_cancelled", "Oturum iptal edildi.", {"duration_ms": result.duration_ms})
            elif result.error:
                self.store.update_session(
                    sid,
                    status="error",
                    last_error=result.error,
                    provider_session_id=psid,
                    usage=merged_usage,
                    duration_ms=total_dur,
                )
                await self._emit_event(sid, "session_error", result.error, {"usage": result.usage, "duration_ms": result.duration_ms})
            else:
                self.store.update_session(
                    sid,
                    status="completed",
                    last_error=None,
                    provider_session_id=psid,
                    usage=merged_usage,
                    duration_ms=total_dur,
                )
                await self._emit_event(
                    sid,
                    "turn_completed",
                    result.text,
                    {
                        "provider_session_id": psid,
                        "usage": result.usage,
                        "duration_ms": result.duration_ms,
                    },
                )

        task = asyncio.create_task(_runner(), name=f"lunax-session-{sid}")
        self._session_tasks[sid] = task
        return updated

    async def wait_for_session(self, session_id: str, *, timeout: float = 30.0) -> dict[str, Any]:
        task = self._session_tasks.get(session_id)
        if task is not None:
            try:
                await asyncio.wait_for(asyncio.shield(task), timeout=timeout)
            except asyncio.CancelledError:
                pass
        session = self.store.get_session(session_id)
        if not session:
            raise NotFoundError(f"Oturum bulunamadı: {session_id}")
        return session

    async def cancel_session(self, session_id: str) -> dict[str, Any]:
        session = self.store.get_session(session_id)
        if not session:
            raise NotFoundError(f"Oturum bulunamadı: {session_id}")

        ev = self._session_cancels.get(session_id)
        if ev is not None:
            ev.set()

        handle = self._session_handles.get(session_id)
        adapter = self.providers.get(session["provider_id"])
        if handle is not None and adapter is not None:
            await adapter.cancel(handle)

        task = self._session_tasks.get(session_id)
        if task is not None and not task.done():
            task.cancel()
            try:
                await asyncio.wait_for(task, timeout=5.0)
            except (asyncio.CancelledError, asyncio.TimeoutError):
                pass

        # Oturum bekleyen ACP izni varsa reddedip çöz
        for aid, fut in list(self._approval_waiters.items()):
            apr = self.store.get_approval(aid)
            if apr and apr.get("session_id") == session_id and not fut.done():
                fut.set_result(False)

        updated = self.store.update_session(session_id, status="cancelled") or session
        events = self.store.list_events(session_id, since=0)
        if not events or events[-1]["kind"] != "session_cancelled":
            await self._emit_event(session_id, "session_cancelled", "Oturum durduruldu.", None)
        return updated

    # ------------------------------------------------------------------
    # Diff, Merge İsteği ve Worktree Temizliği
    # ------------------------------------------------------------------

    async def get_session_diff(self, session_id: str, *, target_branch: str | None = None) -> dict[str, Any]:
        session = self.store.get_session(session_id)
        if not session:
            raise NotFoundError(f"Oturum bulunamadı: {session_id}")
        wt_path = session.get("worktree_path") or session["cwd"]
        base_ref = session.get("base_branch")
        if target_branch:
            project = self._require_project(session["project_id"])
            try:
                base_ref = await git_service.local_branch_ref(project["path"], target_branch)
            except git_service.GitError as exc:
                raise ValidationError(str(exc)) from exc
        diff = await git_service.get_diff(wt_path, base_branch=base_ref)
        if target_branch:
            diff["base_branch"] = target_branch
        return diff

    async def create_merge_request(
        self,
        session_id: str,
        *,
        target_branch: str | None = None,
    ) -> dict[str, Any]:
        session = self.store.get_session(session_id)
        if not session:
            raise NotFoundError(f"Oturum bulunamadı: {session_id}")
        if not session.get("worktree_path") or not session.get("worktree_branch"):
            raise ValidationError("Bu oturum izole bir Git worktree üzerinde çalışmıyor.")
        proj = self._require_project(session["project_id"])
        dest = target_branch or session.get("base_branch")
        if not dest or dest == "HEAD":
            rc, current, _ = await git_service._run_git(proj["path"], "symbolic-ref", "--quiet", "HEAD")
            dest = current.strip().removeprefix("refs/heads/") if rc == 0 else ""
        if dest == session["worktree_branch"]:
            raise ValidationError("Select a different target branch.")
        try:
            dest_ref = await git_service.local_branch_ref(proj["path"], dest)
        except git_service.GitError as exc:
            raise ValidationError(str(exc)) from exc
        diff_info = await git_service.get_diff(
            session["worktree_path"],
            base_branch=dest_ref,
        )
        if not diff_info["has_changes"]:
            raise ValidationError("Birleştirilecek yeni bir değişiklik bulunamadı.")

        conflict_check = diff_info["conflict_check"]
        risk = "high" if not conflict_check["can_merge_cleanly"] else "medium"
        file_count = len(diff_info["files"])
        summary = (
            f"'{session['worktree_branch']}' dalını '{dest}' dalına birleştir "
            f"({file_count} dosya değişti"
            + (
                f", {len(conflict_check['conflicts'])} çakışma uyarısı!)"
                if not conflict_check["can_merge_cleanly"]
                else ", temiz birleştirme)"
            )
        )
        approval = self.store.create_approval(
            session_id=session_id,
            kind="git_merge",
            target=f"{session['worktree_branch']} -> {dest}",
            summary=summary,
            diff_preview=diff_info["diff"][:16000],
            risk_level=risk,
            metadata={
                "repo_path": proj["path"],
                "worktree_path": session["worktree_path"],
                "worktree_branch": session["worktree_branch"],
                "target_branch": dest,
                "files": diff_info["files"],
                "conflict_check": conflict_check,
            },
        )
        if session["status"] not in ("running", "planning"):
            self.store.update_session(session_id, status="awaiting_approval")
        await self._emit_event(
            session_id,
            "approval_requested",
            summary,
            {"approval_id": approval["id"], "kind": "git_merge", "risk_level": risk},
        )
        return {
            "approval": approval,
            "diff_summary": {
                "file_count": file_count,
                "files": diff_info["files"],
                "branch": session["worktree_branch"],
                "target_branch": dest,
            },
            "conflict_check": conflict_check,
        }

    async def cleanup_worktree(self, session_id: str, *, force: bool = False) -> dict[str, Any]:
        session = self.store.get_session(session_id)
        if not session:
            raise NotFoundError(f"Oturum bulunamadı: {session_id}")
        task = self._session_tasks.get(session_id)
        if task is not None and not task.done():
            raise ConflictError("Çalışan bir oturumun worktree'si temizlenemez; önce oturumu iptal edin.")
        if not session.get("worktree_path") and not session.get("worktree_branch"):
            return {"ok": True}
        proj = self._require_project(session["project_id"])
        await self.close_session_terminals(session_id)
        try:
            await git_service.cleanup_worktree(
                repo_path=proj["path"],
                worktree_path=session.get("worktree_path"),
                branch=session.get("worktree_branch"),
                force=force,
            )
        except git_service.GitError as exc:
            raise ConflictError(str(exc)) from exc
        await self.drop_session_checkpoints(session)
        self.store.update_session(
            session_id,
            worktree_path=None,
            worktree_branch=None,
            cwd=proj["path"],
        )
        await self._emit_event(session_id, "worktree_cleaned", "Worktree temizlendi.", {"force": force})
        return {"ok": True}

    # ------------------------------------------------------------------
    # Etkileşimli Onay Aracısı (Approval Broker)
    # ------------------------------------------------------------------

    async def _request_interactive_approval(
        self,
        *,
        session_id: str,
        kind: str,
        target: str,
        summary: str,
        risk_level: str,
        metadata: dict[str, Any],
    ) -> bool:
        """Park the turn until the owner decides. Timeout, cancel or restart all mean deny."""
        meta = dict(metadata or {})
        scope = str(meta.get("scope") or "")
        if scope and self._approval_allow.allowed(session_id, scope):
            await self._emit_event(
                session_id,
                "approval_auto_allowed",
                summary,
                {"kind": kind, "target": target, "scope": scope},
            )
            return True
        preview = str(meta.pop("preview", "") or "")
        approval = self.store.create_approval(
            session_id=session_id,
            kind=kind,
            target=target,
            summary=summary,
            diff_preview=preview,
            risk_level=risk_level,
            metadata=meta,
        )
        aid = approval["id"]
        loop = asyncio.get_running_loop()
        fut: asyncio.Future[bool] = loop.create_future()
        self._approval_waiters[aid] = fut
        approved = False
        reason = "cancelled"
        try:
            self.store.update_session(session_id, status="awaiting_approval")
            await self._emit_event(
                session_id,
                "approval_requested",
                summary,
                {"approval_id": aid, "kind": kind, "target": target, "scope": scope},
            )
            approved = bool(await asyncio.wait_for(fut, timeout=self.approval_timeout_s))
            reason = ""
        except asyncio.TimeoutError:
            reason = "timeout"
        finally:
            self._approval_waiters.pop(aid, None)
            cur_apr = self.store.get_approval(aid)
            if cur_apr and cur_apr.get("status") == "pending":
                # Nobody decided (timeout, cancel, shutdown): record it as a deny.
                self.store.update_approval_decision(
                    aid,
                    status="denied",
                    decided_by=reason or "system",
                    decision_note="auto-deny: " + (reason or "no decision"),
                )
                try:
                    await self._emit_event(
                        session_id,
                        "approval_decided",
                        "Onay zaman aşımı, reddedildi." if reason == "timeout" else "Onay iptal edildi.",
                        {"approval_id": aid, "decision": "deny", "reason": reason or "system"},
                    )
                except Exception:  # noqa: BLE001 - never mask the turn's own outcome
                    pass
            cur = self.store.get_session(session_id)
            if cur and cur["status"] == "awaiting_approval" and not self._session_has_waiter(session_id):
                self.store.update_session(session_id, status="running")
        return approved

    def _session_has_waiter(self, session_id: str) -> bool:
        for aid in list(self._approval_waiters):
            apr = self.store.get_approval(aid)
            if apr and apr.get("session_id") == session_id:
                return True
        return False

    def approval_scopes(self, session_id: str) -> list[str]:
        return self._approval_allow.scopes(session_id)

    def forget_approval_scopes(self, session_id: str) -> None:
        self._approval_allow.clear(session_id)

    def _resolve_same_scope(self, session_id: str, scope: str, decided_by: str) -> list[str]:
        """After "always allow", approve the other parked requests of that scope in the session."""
        done: list[str] = []
        for apr in self.store.list_approvals(status="pending", session_id=session_id):
            if apr.get("kind") not in INTERACTIVE_KINDS:
                continue
            full = self.store.get_approval(apr["id"], include_meta=True) or {}
            if str((full.get("metadata") or {}).get("scope") or "") != scope:
                continue
            waiter = self._approval_waiters.get(apr["id"])
            if not waiter or waiter.done():
                continue
            self.store.update_approval_decision(
                apr["id"], status="approved", decided_by=decided_by, decision_note="always: " + scope
            )
            waiter.set_result(True)
            done.append(apr["id"])
        return done

    def list_approvals(
        self,
        *,
        status: str | None = "pending",
        session_id: str | None = None,
    ) -> list[dict[str, Any]]:
        return self.store.list_approvals(status=status, session_id=session_id)

    async def decide_approval(
        self,
        approval_id: str,
        *,
        decision: str,
        note: str = "",
        decided_by: str = "user",
        remember: bool = False,
    ) -> dict[str, Any]:
        if decision not in ("approve", "deny"):
            raise ValidationError("Karar yalnızca 'approve' veya 'deny' olabilir.")
        apr = self.store.get_approval(approval_id, include_meta=True)
        if not apr:
            raise NotFoundError(f"Onay kaydı bulunamadı: {approval_id}")
        if apr["status"] != "pending":
            raise ConflictError(f"Bu onay kaydı zaten sonuçlandırılmış ({apr['status']}).")

        meta = apr.get("metadata") or {}
        kind = apr["kind"]
        session_id = apr.get("session_id")

        if decision == "deny":
            updated_apr = self.store.update_approval_decision(
                approval_id,
                status="denied",
                decided_by=decided_by,
                decision_note=note,
            )
            if kind == "terminal_command" and meta.get("run_id"):
                self.store.update_terminal_run(meta["run_id"], status="cancelled")
            waiter = self._approval_waiters.get(approval_id)
            if waiter and not waiter.done():
                waiter.set_result(False)
            if session_id:
                cur = self.store.get_session(session_id)
                # An interactive deny only refuses one tool call; the turn keeps running.
                if cur and cur["status"] == "awaiting_approval" and kind not in INTERACTIVE_KINDS:
                    self.store.update_session(session_id, status="completed")
                await self._emit_event(
                    session_id,
                    "approval_decided",
                    f"Onay reddedildi: {apr['target']}",
                    {"approval_id": approval_id, "decision": "deny", "note": note},
                )
            return {"approval": updated_apr, "result": {"ok": True, "denied": True}}

        # decision == "approve"
        if kind == "git_merge":
            with self.session_operation(session_id):
                async with self._merge_lock:
                    merge_res = await git_service.merge_worktree(
                        repo_path=meta["repo_path"],
                        worktree_path=meta["worktree_path"],
                        worktree_branch=meta["worktree_branch"],
                        target_branch=meta.get("target_branch"),
                    )
            if merge_res.get("ok"):
                updated_apr = self.store.update_approval_decision(
                    approval_id,
                    status="approved",
                    decided_by=decided_by,
                    decision_note=note,
                )
                if session_id:
                    cur = self.store.get_session(session_id)
                    if cur and cur["status"] == "awaiting_approval":
                        self.store.update_session(session_id, status="completed")
                    await self._emit_event(
                        session_id,
                        "git_merged",
                        f"Birleştirme tamamlandı: {apr['target']}",
                        {"approval_id": approval_id, "merge": merge_res},
                    )
                return {"approval": updated_apr, "result": merge_res}

            err_note = f"{note} | {merge_res.get('error', '')}".strip(" |")
            updated_apr = self.store.update_approval_decision(
                approval_id,
                status="failed",
                decided_by=decided_by,
                decision_note=err_note,
            )
            if session_id:
                await self._emit_event(
                    session_id,
                    "git_merge_failed",
                    merge_res.get("error") or "Git birleştirme başarısız oldu.",
                    {"approval_id": approval_id, "conflicts": merge_res.get("conflicts") or []},
                )
            return {"approval": updated_apr, "result": merge_res}

        if kind == "terminal_command":
            run_id = meta.get("run_id")
            run = await self._launch_existing_terminal_run(run_id, saved_script=bool(meta.get("saved_script"))) if run_id else None
            updated_apr = self.store.update_approval_decision(
                approval_id,
                status="approved",
                decided_by=decided_by,
                decision_note=note,
            )
            if run is not None:
                return {"approval": updated_apr, "result": {"ok": True, "run": run}}
            return {"approval": updated_apr, "result": {"ok": True}}

        waiter = self._approval_waiters.get(approval_id)
        if kind in INTERACTIVE_KINDS and (waiter is None or waiter.done()):
            self.store.update_approval_decision(
                approval_id, status="denied", decided_by="system", decision_note="auto-deny: no active request",
            )
            raise ConflictError("Bu onay isteği artık etkin değil.")

        # acp_permission veya genel onay türü
        updated_apr = self.store.update_approval_decision(
            approval_id,
            status="approved",
            decided_by=decided_by,
            decision_note=note,
        )
        if waiter and not waiter.done():
            waiter.set_result(True)
        scope = str(meta.get("scope") or "")
        remembered = bool(remember and session_id and scope and kind in INTERACTIVE_KINDS)
        also: list[str] = []
        if remembered:
            # Session only, never global: the list is keyed by this session id and lives in memory.
            self._approval_allow.allow(session_id, scope)
            also = self._resolve_same_scope(session_id, scope, decided_by)
        if session_id:
            await self._emit_event(
                session_id,
                "approval_decided",
                f"Onay verildi: {apr['target']}",
                {
                    "approval_id": approval_id,
                    "decision": "approve",
                    "note": note,
                    "remember": remembered,
                    "scope": scope if remembered else "",
                    "also_approved": also,
                },
            )
        return {
            "approval": updated_apr,
            "result": {"ok": True, "approved": True, "remembered": remembered, "also_approved": also},
        }

    # ------------------------------------------------------------------
    # Çoklu Ajan Koordinatörü (Plan + Paralel DAG Yürütme)
    # ------------------------------------------------------------------

    async def create_coordinator_plan(
        self,
        *,
        project_id: str,
        instruction: str,
        preferred_providers: list[str] | None = None,
    ) -> dict[str, Any]:
        proj = self._require_project(project_id)
        instr = (instruction or "").strip()
        if not instr:
            raise ValidationError("Koordinatör talimatı boş olamaz.")

        preferred = [p for p in (preferred_providers or []) if p in self.providers]
        if preferred:
            chosen = preferred
        else:
            discovered = await self.discover_providers(refresh=False)
            ready = [
                d["id"]
                for d in discovered
                if d.get("installed") and d.get("auth_status") in ("authenticated", "ready", "api_key", "installed")
            ]
            installed = [d["id"] for d in discovered if d.get("installed")]
            chosen = ready or installed or list(self.providers.keys())[:2]
        if not chosen:
            raise ValidationError("Koordinatör için kullanılabilir sağlayıcı bulunamadı.")

        primary = chosen[0]
        secondary = chosen[1] if len(chosen) > 1 else primary

        lower = instr.lower()
        read_only_hints = ("sadece incele", "yalnızca analiz", "read only", "only review", "sadece raporla")
        write_hints = (
            "düzelt", "ekle", "yaz", "uygula", "geliştir", "refactor", "fix", "implement", "create",
            "build", "update", "değiştir", "test", "kodla",
        )
        is_readonly = any(h in lower for h in read_only_hints) or (
            any(k in lower for k in ("incele", "analiz", "review", "audit", "özetle"))
            and not any(w in lower for w in write_hints)
        )

        git_info = await git_service.inspect_repo(proj["path"])
        can_wt = bool(git_info["is_git_repo"]) and await git_service.has_commits(proj["path"])

        if is_readonly:
            steps = [
                {
                    "id": "step_1",
                    "title": "Mimari ve Kod Tabanı Analizi",
                    "provider_id": primary,
                    "role": "analyst",
                    "prompt": f"Proje kodunu salt-okunur incele ve şu görev için mimari bulguları çıkar:\n{instr}",
                    "depends_on": [],
                    "use_worktree": False,
                    "session_id": None,
                    "status": "pending",
                },
                {
                    "id": "step_2",
                    "title": "Risk, Hata ve Test Kapsamı İncelemesi",
                    "provider_id": secondary,
                    "role": "reviewer",
                    "prompt": f"Projedeki potansiyel hataları, güvenlik risklerini ve test eksiklerini analiz et:\n{instr}",
                    "depends_on": [],
                    "use_worktree": False,
                    "session_id": None,
                    "status": "pending",
                },
                {
                    "id": "step_3",
                    "title": "Birleşik Öneri ve Eylem Raporu",
                    "provider_id": primary,
                    "role": "synthesizer",
                    "prompt": f"Önceki adımların bulgularını birleştirerek net Türkçe eylem planı oluştur:\n{instr}",
                    "depends_on": ["step_1", "step_2"],
                    "use_worktree": False,
                    "session_id": None,
                    "status": "pending",
                },
            ]
        else:
            steps = [
                {
                    "id": "step_1",
                    "title": "Çekirdek Uygulama / Kod Değişikliği",
                    "provider_id": primary,
                    "role": "implementer",
                    "prompt": f"Aşağıdaki talimatın ana kod değişikliğini izole worktree içinde uygula:\n{instr}",
                    "depends_on": [],
                    "use_worktree": can_wt,
                    "session_id": None,
                    "status": "pending",
                },
                {
                    "id": "step_2",
                    "title": "Test ve Doğrulama Senaryoları",
                    "provider_id": secondary,
                    "role": "tester",
                    "prompt": f"Aşağıdaki talimat için doğrulama testleri ve kenar durum kontrollerini hazırla:\n{instr}",
                    "depends_on": [],
                    "use_worktree": can_wt,
                    "session_id": None,
                    "status": "pending",
                },
                {
                    "id": "step_3",
                    "title": "Çapraz Kod İncelemesi ve Özet Rapor",
                    "provider_id": primary,
                    "role": "reviewer",
                    "prompt": (
                        f"Önceki paralel adımların çıktıları ve diff özetlerini incele, çakışma veya eksikleri "
                        f"raporla (otomatik birleştirme yapma):\n{instr}"
                    ),
                    "depends_on": ["step_1", "step_2"],
                    "use_worktree": False,
                    "session_id": None,
                    "status": "pending",
                },
            ]

        return self.store.create_plan(
            project_id=project_id,
            instruction=instr,
            steps=steps,
            status="planned",
            report="",
        )

    def list_coordinator_plans(self, *, project_id: str | None = None) -> list[dict[str, Any]]:
        return self.store.list_plans(project_id=project_id)

    async def execute_coordinator_plan(self, plan_id: str, *, wait: bool = False) -> dict[str, Any]:
        plan = self.store.get_plan(plan_id)
        if not plan:
            raise NotFoundError(f"Koordinatör planı bulunamadı: {plan_id}")
        if plan["status"] == "running":
            raise ConflictError("Bu koordinatör planı zaten çalışıyor.")
        if plan["status"] == "completed":
            raise ConflictError("Bu koordinatör planı zaten tamamlandı.")

        plan = self.store.update_plan(plan_id, status="running") or plan

        async def _run_plan() -> None:
            steps: list[dict[str, Any]] = [dict(s) for s in plan["steps"]]
            step_outputs: dict[str, str] = {}
            merge_approvals: list[dict[str, Any]] = []
            had_error = False
            cancelled = False

            async def _execute_step(step: dict[str, Any]) -> None:
                nonlocal had_error
                dep_context_parts: list[str] = []
                for dep_id in step.get("depends_on") or []:
                    if dep_id in step_outputs and step_outputs[dep_id]:
                        dep_context_parts.append(f"[{dep_id} çıktısı]:\n{step_outputs[dep_id][:2000]}")
                full_prompt = step["prompt"]
                if dep_context_parts:
                    full_prompt = f"{full_prompt}\n\n---\nÖnceki adım özetleri:\n" + "\n\n".join(dep_context_parts)

                step["status"] = "running"
                self.store.update_plan(plan_id, steps=steps)
                try:
                    perm_mode = "read_only" if step.get("role") in ("analyst", "reviewer", "synthesizer") else "supervised"
                    sess = await self.create_session(
                        project_id=plan["project_id"],
                        provider_id=step["provider_id"],
                        title=f"Plan: {step['title']}",
                        prompt=full_prompt,
                        use_worktree=bool(step.get("use_worktree")),
                        permission_mode=perm_mode,
                    )
                    step["session_id"] = sess["id"]
                    self.store.update_plan(plan_id, steps=steps)

                    final_sess = await self.wait_for_session(sess["id"], timeout=1800.0)
                    events = self.store.list_events(sess["id"], since=0)
                    out_text = ""
                    for ev in reversed(events):
                        if ev["kind"] == "turn_completed" and ev["text"]:
                            out_text = ev["text"]
                            break
                    if not out_text:
                        out_text = "".join(ev["text"] for ev in events if ev["kind"] == "assistant_delta")
                    step_outputs[step["id"]] = out_text

                    if final_sess["status"] == "completed":
                        step["status"] = "completed"
                        # Worktree'de değişiklik varsa ASLA otomatik birleştirme; onay kuyruğuna ekle!
                        if final_sess.get("worktree_path") and final_sess.get("worktree_branch"):
                            diff = await self.get_session_diff(sess["id"])
                            if diff["has_changes"]:
                                mr = await self.create_merge_request(sess["id"])
                                merge_approvals.append(
                                    {
                                        "step_id": step["id"],
                                        "session_id": sess["id"],
                                        "approval_id": mr["approval"]["id"],
                                        "target": mr["approval"]["target"],
                                        "file_count": mr["diff_summary"]["file_count"],
                                        "can_merge_cleanly": mr["conflict_check"]["can_merge_cleanly"],
                                    }
                                )
                    elif final_sess["status"] == "cancelled":
                        step["status"] = "cancelled"
                    else:
                        step["status"] = "error"
                        had_error = True
                except asyncio.CancelledError:
                    step["status"] = "cancelled"
                    raise
                except Exception as exc:
                    step["status"] = "error"
                    step_outputs[step["id"]] = f"Hata: {exc}"
                    had_error = True
                finally:
                    self.store.update_plan(plan_id, steps=steps)

            try:
                while True:
                    status_by_id = {s["id"]: s["status"] for s in steps}
                    ready = [
                        s
                        for s in steps
                        if s["status"] == "pending"
                        and all(status_by_id.get(dep) == "completed" for dep in (s.get("depends_on") or []))
                    ]
                    if not ready:
                        # Bağımlılığı başarısız olan adımları atla
                        for s in steps:
                            if s["status"] == "pending":
                                s["status"] = "skipped"
                        break
                    await asyncio.gather(*(_execute_step(s) for s in ready))
            except asyncio.CancelledError:
                cancelled = True
                for s in steps:
                    if s["status"] in ("pending", "running"):
                        s["status"] = "cancelled"
            finally:
                if self._plan_tasks.get(plan_id) is asyncio.current_task():
                    self._plan_tasks.pop(plan_id, None)

            lines = [
                f"# Lunax Koordinatör Raporu ({plan_id})",
                f"Talimat: {plan['instruction']}",
                "",
                "## Adım Sonuçları",
            ]
            for s in steps:
                excerpt = (step_outputs.get(s["id"]) or "").strip().replace("\n", " ")[:240]
                lines.append(
                    f"- **{s['id']} - {s['title']}** (`{s['provider_id']}` / {s['role']}): "
                    f"durum=`{s['status']}`" + (f", oturum=`{s['session_id']}`" if s.get("session_id") else "")
                    + (f" - {excerpt}" if excerpt else "")
                )
            if merge_approvals:
                lines.append("")
                lines.append("## Onay Bekleyen Birleştirme İstekleri (Otomatik Birleştirilmedi)")
                for ma in merge_approvals:
                    clean_txt = "temiz" if ma["can_merge_cleanly"] else "çakışma uyarısı var"
                    lines.append(
                        f"- Onay `{ma['approval_id']}` ({ma['target']}, {ma['file_count']} dosya, {clean_txt})"
                    )

            final_status = "cancelled" if cancelled else ("error" if had_error else "completed")
            self.store.update_plan(
                plan_id,
                status=final_status,
                steps=steps,
                report="\n".join(lines),
            )

        task = asyncio.create_task(_run_plan(), name=f"lunax-plan-{plan_id}")
        self._plan_tasks[plan_id] = task
        if wait:
            await task
        return self.store.get_plan(plan_id) or plan

    # ------------------------------------------------------------------
    # Asenkron Proje Terminali ve Test Çalıştırıcısı
    # ------------------------------------------------------------------

    async def run_terminal_command(
        self,
        *,
        project_id: str,
        command: str | None = None,
        script_name: str | None = None,
        cwd: str | None = None,
        session_id: str | None = None,
        is_test: bool = False,
    ) -> dict[str, Any]:
        proj = self._require_project(project_id)
        if script_name is not None:
            script = next((item for item in normalize_scripts((proj.get("settings") or {}).get("scripts"))
                           if item["name"] == script_name), None)
            if script is None:
                raise NotFoundError("Project script not found.")
            command = script["command"]
        cmd = (command or "").strip()
        if not cmd:
            raise ValidationError("Çalıştırılacak komut boş olamaz.")

        base_root = Path(proj["path"]).resolve()
        if session_id:
            sess = self.store.get_session(session_id)
            if not sess:
                raise NotFoundError(f"Oturum bulunamadı: {session_id}")
            if sess["project_id"] != project_id:
                raise ValidationError("The session belongs to a different project.")
            if session_id in self._session_operations:
                raise ConflictError("A session operation is already in progress.")
            if sess.get("worktree_path"):
                base_root = Path(sess["worktree_path"]).resolve()

        resolved_cwd = _safe_resolve_under(base_root, cwd) if cwd else base_root
        if not resolved_cwd.is_dir():
            raise ValidationError(f"Çalışma klasörü bulunamadı: {resolved_cwd}")

        dangerous, reason = check_dangerous_command(cmd)
        if dangerous:
            run = self.store.create_terminal_run(
                project_id=project_id,
                session_id=session_id,
                command=cmd,
                cwd=str(resolved_cwd),
                is_test=is_test,
                status="awaiting_approval",
            )
            approval = self.store.create_approval(
                session_id=session_id,
                kind="terminal_command",
                target=cmd[:160],
                summary=f"Yüksek riskli komut onayı gerekli ({reason}): {cmd[:200]}",
                risk_level="high",
                metadata={"run_id": run["id"], "command": cmd, "cwd": str(resolved_cwd), "reason": reason,
                          "saved_script": script_name is not None},
            )
            run = self.store.update_terminal_run(run["id"], approval_id=approval["id"]) or run
            return run

        run = self.store.create_terminal_run(
            project_id=project_id,
            session_id=session_id,
            command=cmd,
            cwd=str(resolved_cwd),
            is_test=is_test,
            status="running",
        )
        return await self._spawn_terminal_task(run, script=cmd if script_name is not None else None)

    async def _launch_existing_terminal_run(self, run_id: str, *, saved_script: bool = False) -> dict[str, Any]:
        run = self.store.get_terminal_run(run_id)
        if not run:
            raise NotFoundError(f"Terminal kaydı bulunamadı: {run_id}")
        if run.get("session_id") in self._session_operations:
            raise ConflictError("A session operation is already in progress.")
        run = self.store.update_terminal_run(run_id, status="running") or run
        return await self._spawn_terminal_task(run, script=run["command"] if saved_script else None)

    async def _spawn_terminal_task(self, run: dict[str, Any], *, script: str | None = None) -> dict[str, Any]:
        rid = run["id"]
        cmd = run["command"]
        cwd = run["cwd"]

        async def _runner() -> None:
            started = time.monotonic()
            stdout_chunks: list[str] = []
            stderr_chunks: list[str] = []
            script_dir = None
            try:
                options = dict(
                    cwd=cwd,
                    stdin=asyncio.subprocess.DEVNULL,
                    stdout=asyncio.subprocess.PIPE,
                    stderr=asyncio.subprocess.PIPE,
                    env=clean_subprocess_env(),
                    limit=4 * 1024 * 1024,
                    **subprocess_kwargs(new_group=True),
                )
                if script is not None:
                    script_dir = tempfile.TemporaryDirectory(prefix="lunax-script-")
                    script_path = Path(script_dir.name) / ("run.cmd" if os.name == "nt" else "run.sh")
                    if os.name == "nt":
                        script_path.write_text("@echo off\nchcp 65001 >nul\n" + script + "\n", encoding="utf-8", newline="\r\n")
                        options["env"]["LUNAX_TERMINAL_SCRIPT"] = f'"{script_path}"'
                        argv = [os.environ.get("COMSPEC") or "cmd.exe", "/d", "/v:off", "/c", "%LUNAX_TERMINAL_SCRIPT%"]
                    else:
                        script_path.write_text(script + "\n", encoding="utf-8")
                        argv = ["/bin/sh", str(script_path)]
                    proc = await asyncio.create_subprocess_exec(*argv, **options)
                else:
                    proc = await asyncio.create_subprocess_shell(cmd, **options)
                self._terminal_procs[rid] = proc

                async def _pump(stream: asyncio.StreamReader | None, bucket: list[str], is_err: bool) -> None:
                    if stream is None:
                        return
                    while True:
                        chunk = await stream.read(4096)
                        if not chunk:
                            break
                        bucket.append(chunk.decode("utf-8", errors="replace"))
                        if is_err:
                            self.store.update_terminal_run(rid, stderr="".join(bucket))
                        else:
                            self.store.update_terminal_run(rid, stdout="".join(bucket))

                await asyncio.gather(
                    _pump(proc.stdout, stdout_chunks, False),
                    _pump(proc.stderr, stderr_chunks, True),
                )
                rc = await proc.wait()
                elapsed = int((time.monotonic() - started) * 1000)
                cur = self.store.get_terminal_run(rid)
                if cur and cur["status"] == "cancelled":
                    self.store.update_terminal_run(
                        rid,
                        exit_code=rc,
                        stdout="".join(stdout_chunks),
                        stderr="".join(stderr_chunks),
                        duration_ms=elapsed,
                    )
                else:
                    self.store.update_terminal_run(
                        rid,
                        status="completed" if rc == 0 else "error",
                        exit_code=rc,
                        stdout="".join(stdout_chunks),
                        stderr="".join(stderr_chunks),
                        duration_ms=elapsed,
                    )
            except asyncio.CancelledError:
                elapsed = int((time.monotonic() - started) * 1000)
                proc = self._terminal_procs.get(rid)
                if proc is not None and proc.returncode is None:
                    await kill_process_tree(proc.pid)
                self.store.update_terminal_run(
                    rid,
                    status="cancelled",
                    stdout="".join(stdout_chunks),
                    stderr="".join(stderr_chunks),
                    duration_ms=elapsed,
                )
                raise
            except Exception as exc:
                elapsed = int((time.monotonic() - started) * 1000)
                stderr_chunks.append(f"\n[Lunax Terminal Hatası] {exc}")
                self.store.update_terminal_run(
                    rid,
                    status="error",
                    exit_code=-1,
                    stdout="".join(stdout_chunks),
                    stderr="".join(stderr_chunks),
                    duration_ms=elapsed,
                )
            finally:
                self._terminal_procs.pop(rid, None)
                if self._terminal_tasks.get(rid) is asyncio.current_task():
                    self._terminal_tasks.pop(rid, None)
                if script_dir is not None:
                    script_dir.cleanup()

        task = asyncio.create_task(_runner(), name=f"lunax-term-{rid}")
        self._terminal_tasks[rid] = task
        return run

    def list_terminal_runs(self, *, project_id: str | None = None) -> list[dict[str, Any]]:
        return self.store.list_terminal_runs(project_id=project_id)

    async def cancel_terminal_run(self, run_id: str) -> dict[str, Any]:
        run = self.store.get_terminal_run(run_id)
        if not run:
            raise NotFoundError(f"Terminal kaydı bulunamadı: {run_id}")
        self.store.update_terminal_run(run_id, status="cancelled")
        proc = self._terminal_procs.get(run_id)
        if proc is not None and proc.returncode is None:
            await kill_process_tree(proc.pid)
        task = self._terminal_tasks.get(run_id)
        if task is not None and not task.done():
            task.cancel()
            try:
                await asyncio.wait_for(task, timeout=5.0)
            except (asyncio.CancelledError, asyncio.TimeoutError):
                pass
        return self.store.get_terminal_run(run_id) or run

    # ------------------------------------------------------------------
    # Acil Durdurma (Emergency Stop)
    # ------------------------------------------------------------------

    async def emergency_stop(self) -> dict[str, Any]:
        active_plan_ids = [pid for pid, t in list(self._plan_tasks.items()) if not t.done()]
        for pid in active_plan_ids:
            t = self._plan_tasks.get(pid)
            if t and not t.done():
                t.cancel()

        active_session_ids = [sid for sid, t in list(self._session_tasks.items()) if not t.done()]
        active_run_ids = [rid for rid, t in list(self._terminal_tasks.items()) if not t.done()]

        await asyncio.gather(
            *(self.cancel_session(sid) for sid in active_session_ids),
            *(self.cancel_terminal_run(rid) for rid in active_run_ids),
            return_exceptions=True,
        )

        for pid in active_plan_ids:
            t = self._plan_tasks.get(pid)
            if t is not None:
                try:
                    await asyncio.wait_for(t, timeout=3.0)
                except (asyncio.CancelledError, asyncio.TimeoutError, Exception):
                    pass

        return {
            "ok": True,
            "cancelled_sessions": len(active_session_ids),
            "cancelled_runs": len(active_run_ids),
            "cancelled_session_ids": active_session_ids,
            "cancelled_run_ids": active_run_ids,
        }


# ---------------------------------------------------------------------------
# Singleton erişimcisi
# ---------------------------------------------------------------------------

_ORCHESTRATOR_SINGLETON: WorkspaceOrchestrator | None = None


def get_orchestrator(state_dir: str | Path | None = None) -> WorkspaceOrchestrator:
    global _ORCHESTRATOR_SINGLETON
    if _ORCHESTRATOR_SINGLETON is None:
        _ORCHESTRATOR_SINGLETON = WorkspaceOrchestrator(state_dir=state_dir)
    return _ORCHESTRATOR_SINGLETON


def reset_orchestrator() -> None:
    global _ORCHESTRATOR_SINGLETON
    if _ORCHESTRATOR_SINGLETON is not None:
        _ORCHESTRATOR_SINGLETON.store.close()
        _ORCHESTRATOR_SINGLETON = None
