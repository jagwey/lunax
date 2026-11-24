"""Lunax Workspace kalıcı SQLite deposu (WAL modu + seri yazma kilidi + çökme kurtarma)."""
from __future__ import annotations

import json
import sqlite3
import threading
from pathlib import Path
from typing import Any

from .models import new_id, redact_data, redact_secrets, resolve_state_dir, utc_now_iso

RESTART_INTERRUPTED_ERROR = "Uygulama yeniden başlatıldığı için kesildi"

_SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS workspace_projects (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    path TEXT NOT NULL UNIQUE,
    default_provider TEXT,
    default_model TEXT,
    settings_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    last_opened_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS agent_sessions (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    title TEXT NOT NULL,
    provider_id TEXT NOT NULL,
    model TEXT,
    status TEXT NOT NULL,
    cwd TEXT NOT NULL,
    worktree_path TEXT,
    worktree_branch TEXT,
    base_branch TEXT,
    provider_session_id TEXT,
    permission_mode TEXT NOT NULL DEFAULT 'supervised',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    last_error TEXT,
    usage_json TEXT NOT NULL DEFAULT '{}',
    duration_ms INTEGER NOT NULL DEFAULT 0,
    FOREIGN KEY (project_id) REFERENCES workspace_projects(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_agent_sessions_project ON agent_sessions(project_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_agent_sessions_status ON agent_sessions(status);

CREATE TABLE IF NOT EXISTS session_events (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    text TEXT NOT NULL DEFAULT '',
    data_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    FOREIGN KEY (session_id) REFERENCES agent_sessions(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_session_events_session_seq ON session_events(session_id, seq);

CREATE TABLE IF NOT EXISTS approval_requests (
    id TEXT PRIMARY KEY,
    session_id TEXT,
    kind TEXT NOT NULL,
    target TEXT NOT NULL,
    summary TEXT NOT NULL,
    diff_preview TEXT NOT NULL DEFAULT '',
    risk_level TEXT NOT NULL DEFAULT 'medium',
    status TEXT NOT NULL DEFAULT 'pending',
    metadata_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    decided_at TEXT,
    decided_by TEXT,
    decision_note TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_approvals_status ON approval_requests(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_approvals_session ON approval_requests(session_id, created_at DESC);

CREATE TABLE IF NOT EXISTS orchestration_plans (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    instruction TEXT NOT NULL,
    status TEXT NOT NULL,
    steps_json TEXT NOT NULL DEFAULT '[]',
    report TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_plans_project ON orchestration_plans(project_id, created_at DESC);

CREATE TABLE IF NOT EXISTS terminal_runs (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    session_id TEXT,
    command TEXT NOT NULL,
    cwd TEXT NOT NULL,
    is_test INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL,
    exit_code INTEGER,
    stdout TEXT NOT NULL DEFAULT '',
    stderr TEXT NOT NULL DEFAULT '',
    duration_ms INTEGER NOT NULL DEFAULT 0,
    approval_id TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_terminal_runs_project ON terminal_runs(project_id, created_at DESC);
"""


def _loads_json(raw: str | None, fallback: Any) -> Any:
    if not raw:
        return fallback
    try:
        return json.loads(raw)
    except Exception:
        return fallback


def _dumps_json(value: Any) -> str:
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


class WorkspaceStore:
    """Paralel ajanların güvenle kullanabileceği WAL tabanlı SQLite deposu."""

    def __init__(self, db_path: str | Path | None = None, *, recover: bool = True) -> None:
        if db_path is None:
            resolved = resolve_state_dir() / "lunax_workspace.sqlite3"
        else:
            resolved = Path(db_path)
            resolved.parent.mkdir(parents=True, exist_ok=True)
        self.db_path = resolved
        self._lock = threading.RLock()
        self._conn = sqlite3.connect(
            str(self.db_path),
            timeout=30.0,
            check_same_thread=False,
        )
        self._conn.row_factory = sqlite3.Row
        with self._lock:
            self._conn.execute("PRAGMA journal_mode=WAL")
            self._conn.execute("PRAGMA synchronous=NORMAL")
            self._conn.execute("PRAGMA busy_timeout=15000")
            self._conn.execute("PRAGMA foreign_keys=ON")
            self._conn.executescript(_SCHEMA_SQL)
            self._conn.commit()
        if recover:
            self.recover_interrupted_state()

    def close(self) -> None:
        with self._lock:
            try:
                self._conn.close()
            except Exception:
                pass

    def recover_interrupted_state(self) -> dict[str, int]:
        """Yeniden başlatma sonrası yarım kalan oturum ve terminal işlerini kurtarır."""
        now = utc_now_iso()
        recovered_sessions = 0
        recovered_runs = 0
        recovered_plans = 0
        with self._lock:
            # A parked tool approval has no turn left to resume after a restart: deny it.
            apr_rows = self._conn.execute(
                "SELECT id, session_id FROM approval_requests "
                "WHERE status = 'pending' AND kind IN ('tool_permission', 'acp_permission')"
            ).fetchall()
            denied_sessions = {r["session_id"] for r in apr_rows if r["session_id"]}
            if apr_rows:
                self._conn.execute(
                    "UPDATE approval_requests SET status = 'denied', decided_at = ?, "
                    "decided_by = 'restart', decision_note = 'auto-deny: restart' "
                    "WHERE status = 'pending' AND kind IN ('tool_permission', 'acp_permission')",
                    (now,),
                )
            rows = self._conn.execute(
                "SELECT id, status FROM agent_sessions WHERE status IN ('running', 'planning', 'awaiting_approval')"
            ).fetchall()
            rows = [r for r in rows if r["status"] != "awaiting_approval" or r["id"] in denied_sessions]
            for row in rows:
                sid = row["id"]
                self._conn.execute(
                    """
                    UPDATE agent_sessions
                    SET status = 'error', last_error = ?, updated_at = ?
                    WHERE id = ?
                    """,
                    (RESTART_INTERRUPTED_ERROR, now, sid),
                )
                self._conn.execute(
                    """
                    INSERT INTO session_events (session_id, kind, text, data_json, created_at)
                    VALUES (?, ?, ?, ?, ?)
                    """,
                    (
                        sid,
                        "session_error",
                        RESTART_INTERRUPTED_ERROR,
                        _dumps_json({"recovered_on_startup": True}),
                        now,
                    ),
                )
                recovered_sessions += 1

            cur_runs = self._conn.execute(
                """
                UPDATE terminal_runs
                SET status = 'cancelled', updated_at = ?
                WHERE status = 'running'
                """,
                (now,),
            )
            recovered_runs = cur_runs.rowcount

            plan_rows = self._conn.execute(
                "SELECT id, steps_json FROM orchestration_plans WHERE status = 'running'"
            ).fetchall()
            for prow in plan_rows:
                steps = _loads_json(prow["steps_json"], [])
                for step in steps:
                    if isinstance(step, dict) and step.get("status") == "running":
                        step["status"] = "error"
                self._conn.execute(
                    """
                    UPDATE orchestration_plans
                    SET status = 'error', steps_json = ?, updated_at = ?
                    WHERE id = ?
                    """,
                    (_dumps_json(steps), now, prow["id"]),
                )
                recovered_plans += 1

            self._conn.commit()
        return {
            "recovered_sessions": recovered_sessions,
            "recovered_runs": recovered_runs,
            "recovered_plans": recovered_plans,
        }

    # ------------------------------------------------------------------
    # Projects
    # ------------------------------------------------------------------

    @staticmethod
    def _row_to_project(row: sqlite3.Row) -> dict[str, Any]:
        return {
            "id": row["id"],
            "name": row["name"],
            "path": row["path"],
            "default_provider": row["default_provider"],
            "default_model": row["default_model"],
            "settings": _loads_json(row["settings_json"], {}),
            "created_at": row["created_at"],
            "last_opened_at": row["last_opened_at"],
        }

    def list_projects(self) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM workspace_projects ORDER BY last_opened_at DESC, name ASC"
            ).fetchall()
            return [self._row_to_project(r) for r in rows]

    def get_project(self, project_id: str) -> dict[str, Any] | None:
        with self._lock:
            row = self._conn.execute(
                "SELECT * FROM workspace_projects WHERE id = ?",
                (project_id,),
            ).fetchone()
            return self._row_to_project(row) if row else None

    def get_project_by_path(self, path: str) -> dict[str, Any] | None:
        with self._lock:
            row = self._conn.execute(
                "SELECT * FROM workspace_projects WHERE path = ?",
                (path,),
            ).fetchone()
            return self._row_to_project(row) if row else None

    def create_or_open_project(
        self,
        *,
        path: str,
        name: str | None = None,
        default_provider: str | None = None,
        default_model: str | None = None,
        settings: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        now = utc_now_iso()
        with self._lock:
            existing = self._conn.execute(
                "SELECT * FROM workspace_projects WHERE path = ?",
                (path,),
            ).fetchone()
            if existing:
                merged_settings = _loads_json(existing["settings_json"], {})
                if settings:
                    merged_settings.update(redact_data(settings))
                new_name = (name or "").strip() or existing["name"]
                new_provider = default_provider if default_provider is not None else existing["default_provider"]
                new_model = default_model if default_model is not None else existing["default_model"]
                self._conn.execute(
                    """
                    UPDATE workspace_projects
                    SET name = ?, default_provider = ?, default_model = ?, settings_json = ?, last_opened_at = ?
                    WHERE id = ?
                    """,
                    (new_name, new_provider, new_model, _dumps_json(merged_settings), now, existing["id"]),
                )
                self._conn.commit()
                updated = self._conn.execute(
                    "SELECT * FROM workspace_projects WHERE id = ?",
                    (existing["id"],),
                ).fetchone()
                return self._row_to_project(updated)

            pid = new_id("prj")
            proj_name = (name or "").strip() or Path(path).name or path
            clean_settings = redact_data(settings or {})
            self._conn.execute(
                """
                INSERT INTO workspace_projects
                    (id, name, path, default_provider, default_model, settings_json, created_at, last_opened_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    pid,
                    proj_name,
                    path,
                    default_provider,
                    default_model,
                    _dumps_json(clean_settings),
                    now,
                    now,
                ),
            )
            self._conn.commit()
            row = self._conn.execute("SELECT * FROM workspace_projects WHERE id = ?", (pid,)).fetchone()
            return self._row_to_project(row)

    def update_project(
        self,
        project_id: str,
        *,
        name: str | None = None,
        default_provider: str | None = None,
        default_model: str | None = None,
        settings: dict[str, Any] | None = None,
    ) -> dict[str, Any] | None:
        now = utc_now_iso()
        with self._lock:
            row = self._conn.execute(
                "SELECT * FROM workspace_projects WHERE id = ?",
                (project_id,),
            ).fetchone()
            if not row:
                return None
            new_name = name.strip() if isinstance(name, str) and name.strip() else row["name"]
            new_provider = default_provider if default_provider is not None else row["default_provider"]
            new_model = default_model if default_model is not None else row["default_model"]
            new_settings = _loads_json(row["settings_json"], {})
            if settings is not None:
                new_settings = redact_data(settings)
            self._conn.execute(
                """
                UPDATE workspace_projects
                SET name = ?, default_provider = ?, default_model = ?, settings_json = ?, last_opened_at = ?
                WHERE id = ?
                """,
                (new_name, new_provider, new_model, _dumps_json(new_settings), now, project_id),
            )
            self._conn.commit()
            updated = self._conn.execute(
                "SELECT * FROM workspace_projects WHERE id = ?",
                (project_id,),
            ).fetchone()
            return self._row_to_project(updated)

    def delete_project(self, project_id: str) -> bool:
        with self._lock:
            cur = self._conn.execute("DELETE FROM workspace_projects WHERE id = ?", (project_id,))
            self._conn.commit()
            return cur.rowcount > 0

    # ------------------------------------------------------------------
    # Sessions
    # ------------------------------------------------------------------

    @staticmethod
    def _row_to_session(row: sqlite3.Row) -> dict[str, Any]:
        return {
            "id": row["id"],
            "project_id": row["project_id"],
            "title": row["title"],
            "provider_id": row["provider_id"],
            "model": row["model"],
            "status": row["status"],
            "cwd": row["cwd"],
            "worktree_path": row["worktree_path"],
            "worktree_branch": row["worktree_branch"],
            "base_branch": row["base_branch"],
            "provider_session_id": row["provider_session_id"],
            "permission_mode": row["permission_mode"],
            "created_at": row["created_at"],
            "updated_at": row["updated_at"],
            "last_error": row["last_error"],
            "usage": _loads_json(row["usage_json"], {}),
            "duration_ms": int(row["duration_ms"] or 0),
        }

    def create_session(
        self,
        *,
        project_id: str,
        title: str,
        provider_id: str,
        cwd: str,
        model: str | None = None,
        status: str = "waiting",
        worktree_path: str | None = None,
        worktree_branch: str | None = None,
        base_branch: str | None = None,
        permission_mode: str = "supervised",
        session_id: str | None = None,
    ) -> dict[str, Any]:
        now = utc_now_iso()
        sid = session_id or new_id("ses")
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO agent_sessions (
                    id, project_id, title, provider_id, model, status, cwd,
                    worktree_path, worktree_branch, base_branch, provider_session_id,
                    permission_mode, created_at, updated_at, last_error, usage_json, duration_ms
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, NULL, '{}', 0)
                """,
                (
                    sid,
                    project_id,
                    title,
                    provider_id,
                    model,
                    status,
                    cwd,
                    worktree_path,
                    worktree_branch,
                    base_branch,
                    permission_mode,
                    now,
                    now,
                ),
            )
            self._conn.commit()
            row = self._conn.execute("SELECT * FROM agent_sessions WHERE id = ?", (sid,)).fetchone()
            return self._row_to_session(row)

    def get_session(self, session_id: str) -> dict[str, Any] | None:
        with self._lock:
            row = self._conn.execute("SELECT * FROM agent_sessions WHERE id = ?", (session_id,)).fetchone()
            return self._row_to_session(row) if row else None

    def list_sessions(self, project_id: str | None = None) -> list[dict[str, Any]]:
        with self._lock:
            if project_id:
                rows = self._conn.execute(
                    "SELECT * FROM agent_sessions WHERE project_id = ? ORDER BY updated_at DESC",
                    (project_id,),
                ).fetchall()
            else:
                rows = self._conn.execute(
                    "SELECT * FROM agent_sessions ORDER BY updated_at DESC"
                ).fetchall()
            return [self._row_to_session(r) for r in rows]

    def count_active_sessions(self, project_id: str | None = None) -> int:
        with self._lock:
            if project_id:
                row = self._conn.execute(
                    "SELECT COUNT(*) AS c FROM agent_sessions WHERE project_id = ? AND status IN ('running', 'planning')",
                    (project_id,),
                ).fetchone()
            else:
                row = self._conn.execute(
                    "SELECT COUNT(*) AS c FROM agent_sessions WHERE status IN ('running', 'planning')"
                ).fetchone()
            return int(row["c"] if row else 0)

    def delete_session(self, session_id: str) -> bool:
        """Drops a session with its events and approvals; terminal runs keep a NULL link."""
        with self._lock, self._conn:
            self._conn.execute("DELETE FROM approval_requests WHERE session_id = ?", (session_id,))
            self._conn.execute(
                "UPDATE terminal_runs SET status = 'cancelled' WHERE session_id = ? AND status = 'awaiting_approval'",
                (session_id,),
            )
            self._conn.execute("UPDATE terminal_runs SET session_id = NULL WHERE session_id = ?", (session_id,))
            self._conn.execute("DELETE FROM session_events WHERE session_id = ?", (session_id,))
            cur = self._conn.execute("DELETE FROM agent_sessions WHERE id = ?", (session_id,))
            return cur.rowcount > 0

    def session_has_running_terminal(self, session_id: str) -> bool:
        with self._lock:
            return self._conn.execute(
                "SELECT 1 FROM terminal_runs WHERE session_id = ? AND status = 'running' LIMIT 1", (session_id,),
            ).fetchone() is not None

    def update_session(self, session_id: str, **fields: Any) -> dict[str, Any] | None:
        allowed = {
            "title",
            "model",
            "status",
            "cwd",
            "worktree_path",
            "worktree_branch",
            "base_branch",
            "provider_session_id",
            "permission_mode",
            "last_error",
            "usage",
            "duration_ms",
        }
        updates: list[str] = []
        params: list[Any] = []
        for k, v in fields.items():
            if k not in allowed:
                continue
            if k == "usage":
                updates.append("usage_json = ?")
                params.append(_dumps_json(redact_data(v or {})))
            elif k == "last_error":
                updates.append("last_error = ?")
                params.append(redact_secrets(v) if isinstance(v, str) else v)
            else:
                updates.append(f"{k} = ?")
                params.append(v)
        if not updates:
            return self.get_session(session_id)
        updates.append("updated_at = ?")
        params.append(utc_now_iso())
        params.append(session_id)
        with self._lock:
            self._conn.execute(
                f"UPDATE agent_sessions SET {', '.join(updates)} WHERE id = ?",
                params,
            )
            self._conn.commit()
            row = self._conn.execute("SELECT * FROM agent_sessions WHERE id = ?", (session_id,)).fetchone()
            return self._row_to_session(row) if row else None

    # ------------------------------------------------------------------
    # Session Events
    # ------------------------------------------------------------------

    @staticmethod
    def _row_to_event(row: sqlite3.Row) -> dict[str, Any]:
        return {
            "seq": int(row["seq"]),
            "session_id": row["session_id"],
            "kind": row["kind"],
            "text": row["text"],
            "data": _loads_json(row["data_json"], {}),
            "created_at": row["created_at"],
        }

    def append_event(
        self,
        session_id: str,
        kind: str,
        text: str = "",
        data: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        now = utc_now_iso()
        safe_text = redact_secrets(text or "")
        safe_data = redact_data(data or {})
        with self._lock:
            cur = self._conn.execute(
                """
                INSERT INTO session_events (session_id, kind, text, data_json, created_at)
                VALUES (?, ?, ?, ?, ?)
                """,
                (session_id, kind, safe_text, _dumps_json(safe_data), now),
            )
            seq = int(cur.lastrowid)
            self._conn.commit()
            return {
                "seq": seq,
                "session_id": session_id,
                "kind": kind,
                "text": safe_text,
                "data": safe_data,
                "created_at": now,
            }

    def count_events(self, session_id: str, kind: str) -> int:
        with self._lock:
            row = self._conn.execute(
                "SELECT COUNT(*) FROM session_events WHERE session_id = ? AND kind = ?",
                (session_id, kind),
            ).fetchone()
            return int(row[0] if row else 0)

    def list_events(self, session_id: str, since: int = 0, limit: int = 1000) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                """
                SELECT * FROM session_events
                WHERE session_id = ? AND seq > ?
                ORDER BY seq ASC
                LIMIT ?
                """,
                (session_id, int(since), int(limit)),
            ).fetchall()
            return [self._row_to_event(r) for r in rows]

    # ------------------------------------------------------------------
    # Approvals
    # ------------------------------------------------------------------

    @staticmethod
    def _row_to_approval(row: sqlite3.Row, include_meta: bool = False) -> dict[str, Any]:
        out = {
            "id": row["id"],
            "session_id": row["session_id"],
            "kind": row["kind"],
            "target": row["target"],
            "summary": row["summary"],
            "diff_preview": row["diff_preview"],
            "risk_level": row["risk_level"],
            "status": row["status"],
            "created_at": row["created_at"],
            "decided_at": row["decided_at"],
            "decided_by": row["decided_by"],
            "decision_note": row["decision_note"],
        }
        meta = _loads_json(row["metadata_json"], {}) if row["metadata_json"] else {}
        if row["kind"] in ("tool_permission", "acp_permission") and isinstance(meta, dict):
            # The approval card needs these three; the rest of the metadata stays server side.
            out["tool"] = {k: str(meta.get(k) or "") for k in ("tool_name", "scope", "preview_kind")}
        if include_meta:
            out["metadata"] = meta if isinstance(meta, dict) else {}
        return out

    def create_approval(
        self,
        *,
        session_id: str | None,
        kind: str,
        target: str,
        summary: str,
        diff_preview: str = "",
        risk_level: str = "medium",
        metadata: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        aid = new_id("apr")
        now = utc_now_iso()
        safe_diff = redact_secrets(diff_preview or "")[:24000]
        safe_summary = redact_secrets(summary or "")
        safe_meta = redact_data(metadata or {})
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO approval_requests (
                    id, session_id, kind, target, summary, diff_preview,
                    risk_level, status, metadata_json, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)
                """,
                (
                    aid,
                    session_id,
                    kind,
                    target,
                    safe_summary,
                    safe_diff,
                    risk_level,
                    _dumps_json(safe_meta),
                    now,
                ),
            )
            self._conn.commit()
            row = self._conn.execute("SELECT * FROM approval_requests WHERE id = ?", (aid,)).fetchone()
            return self._row_to_approval(row)

    def get_approval(self, approval_id: str, *, include_meta: bool = False) -> dict[str, Any] | None:
        with self._lock:
            row = self._conn.execute(
                "SELECT * FROM approval_requests WHERE id = ?",
                (approval_id,),
            ).fetchone()
            return self._row_to_approval(row, include_meta=include_meta) if row else None

    def list_approvals(
        self,
        *,
        status: str | None = "pending",
        session_id: str | None = None,
    ) -> list[dict[str, Any]]:
        clauses: list[str] = []
        params: list[Any] = []
        if status and status != "all":
            clauses.append("status = ?")
            params.append(status)
        if session_id:
            clauses.append("session_id = ?")
            params.append(session_id)
        where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        with self._lock:
            rows = self._conn.execute(
                f"SELECT * FROM approval_requests {where} ORDER BY created_at DESC",
                params,
            ).fetchall()
            return [self._row_to_approval(r) for r in rows]

    def count_pending_approvals(self) -> int:
        with self._lock:
            row = self._conn.execute(
                "SELECT COUNT(*) AS c FROM approval_requests WHERE status = 'pending'"
            ).fetchone()
            return int(row["c"] if row else 0)

    def update_approval_decision(
        self,
        approval_id: str,
        *,
        status: str,
        decided_by: str = "user",
        decision_note: str = "",
    ) -> dict[str, Any] | None:
        now = utc_now_iso()
        safe_note = redact_secrets(decision_note or "")
        with self._lock:
            self._conn.execute(
                """
                UPDATE approval_requests
                SET status = ?, decided_at = ?, decided_by = ?, decision_note = ?
                WHERE id = ?
                """,
                (status, now, decided_by, safe_note, approval_id),
            )
            self._conn.commit()
            row = self._conn.execute(
                "SELECT * FROM approval_requests WHERE id = ?",
                (approval_id,),
            ).fetchone()
            return self._row_to_approval(row) if row else None

    # ------------------------------------------------------------------
    # Orchestration Plans
    # ------------------------------------------------------------------

    @staticmethod
    def _row_to_plan(row: sqlite3.Row) -> dict[str, Any]:
        return {
            "id": row["id"],
            "project_id": row["project_id"],
            "instruction": row["instruction"],
            "status": row["status"],
            "steps": _loads_json(row["steps_json"], []),
            "report": row["report"],
            "created_at": row["created_at"],
            "updated_at": row["updated_at"],
        }

    def create_plan(
        self,
        *,
        project_id: str,
        instruction: str,
        steps: list[dict[str, Any]],
        status: str = "planned",
        report: str = "",
    ) -> dict[str, Any]:
        pid = new_id("pln")
        now = utc_now_iso()
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO orchestration_plans
                    (id, project_id, instruction, status, steps_json, report, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    pid,
                    project_id,
                    redact_secrets(instruction),
                    status,
                    _dumps_json(redact_data(steps)),
                    redact_secrets(report),
                    now,
                    now,
                ),
            )
            self._conn.commit()
            row = self._conn.execute("SELECT * FROM orchestration_plans WHERE id = ?", (pid,)).fetchone()
            return self._row_to_plan(row)

    def get_plan(self, plan_id: str) -> dict[str, Any] | None:
        with self._lock:
            row = self._conn.execute("SELECT * FROM orchestration_plans WHERE id = ?", (plan_id,)).fetchone()
            return self._row_to_plan(row) if row else None

    def list_plans(self, project_id: str | None = None) -> list[dict[str, Any]]:
        with self._lock:
            if project_id:
                rows = self._conn.execute(
                    "SELECT * FROM orchestration_plans WHERE project_id = ? ORDER BY created_at DESC",
                    (project_id,),
                ).fetchall()
            else:
                rows = self._conn.execute(
                    "SELECT * FROM orchestration_plans ORDER BY created_at DESC"
                ).fetchall()
            return [self._row_to_plan(r) for r in rows]

    def update_plan(
        self,
        plan_id: str,
        *,
        status: str | None = None,
        steps: list[dict[str, Any]] | None = None,
        report: str | None = None,
    ) -> dict[str, Any] | None:
        updates: list[str] = []
        params: list[Any] = []
        if status is not None:
            updates.append("status = ?")
            params.append(status)
        if steps is not None:
            updates.append("steps_json = ?")
            params.append(_dumps_json(redact_data(steps)))
        if report is not None:
            updates.append("report = ?")
            params.append(redact_secrets(report))
        if not updates:
            return self.get_plan(plan_id)
        updates.append("updated_at = ?")
        params.append(utc_now_iso())
        params.append(plan_id)
        with self._lock:
            self._conn.execute(
                f"UPDATE orchestration_plans SET {', '.join(updates)} WHERE id = ?",
                params,
            )
            self._conn.commit()
            row = self._conn.execute("SELECT * FROM orchestration_plans WHERE id = ?", (plan_id,)).fetchone()
            return self._row_to_plan(row) if row else None

    # ------------------------------------------------------------------
    # Terminal Runs
    # ------------------------------------------------------------------

    @staticmethod
    def _row_to_terminal_run(row: sqlite3.Row) -> dict[str, Any]:
        return {
            "id": row["id"],
            "project_id": row["project_id"],
            "session_id": row["session_id"],
            "command": row["command"],
            "cwd": row["cwd"],
            "is_test": bool(row["is_test"]),
            "status": row["status"],
            "exit_code": row["exit_code"],
            "stdout": row["stdout"],
            "stderr": row["stderr"],
            "duration_ms": int(row["duration_ms"] or 0),
            "approval_id": row["approval_id"],
            "created_at": row["created_at"],
            "updated_at": row["updated_at"],
        }

    def create_terminal_run(
        self,
        *,
        project_id: str,
        command: str,
        cwd: str,
        session_id: str | None = None,
        is_test: bool = False,
        status: str = "running",
        approval_id: str | None = None,
    ) -> dict[str, Any]:
        rid = new_id("run")
        now = utc_now_iso()
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO terminal_runs (
                    id, project_id, session_id, command, cwd, is_test,
                    status, exit_code, stdout, stderr, duration_ms, approval_id,
                    created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, '', '', 0, ?, ?, ?)
                """,
                (
                    rid,
                    project_id,
                    session_id,
                    redact_secrets(command),
                    cwd,
                    1 if is_test else 0,
                    status,
                    approval_id,
                    now,
                    now,
                ),
            )
            self._conn.commit()
            row = self._conn.execute("SELECT * FROM terminal_runs WHERE id = ?", (rid,)).fetchone()
            return self._row_to_terminal_run(row)

    def get_terminal_run(self, run_id: str) -> dict[str, Any] | None:
        with self._lock:
            row = self._conn.execute("SELECT * FROM terminal_runs WHERE id = ?", (run_id,)).fetchone()
            return self._row_to_terminal_run(row) if row else None

    def list_terminal_runs(self, project_id: str | None = None, limit: int = 100) -> list[dict[str, Any]]:
        with self._lock:
            if project_id:
                rows = self._conn.execute(
                    "SELECT * FROM terminal_runs WHERE project_id = ? ORDER BY created_at DESC LIMIT ?",
                    (project_id, int(limit)),
                ).fetchall()
            else:
                rows = self._conn.execute(
                    "SELECT * FROM terminal_runs ORDER BY created_at DESC LIMIT ?",
                    (int(limit),),
                ).fetchall()
            return [self._row_to_terminal_run(r) for r in rows]

    def update_terminal_run(
        self,
        run_id: str,
        *,
        status: str | None = None,
        exit_code: int | None = None,
        stdout: str | None = None,
        stderr: str | None = None,
        duration_ms: int | None = None,
        approval_id: str | None = None,
    ) -> dict[str, Any] | None:
        updates: list[str] = []
        params: list[Any] = []
        if status is not None:
            updates.append("status = ?")
            params.append(status)
        if exit_code is not None:
            updates.append("exit_code = ?")
            params.append(int(exit_code))
        if stdout is not None:
            updates.append("stdout = ?")
            params.append(redact_secrets(stdout)[-200000:])
        if stderr is not None:
            updates.append("stderr = ?")
            params.append(redact_secrets(stderr)[-200000:])
        if duration_ms is not None:
            updates.append("duration_ms = ?")
            params.append(int(duration_ms))
        if approval_id is not None:
            updates.append("approval_id = ?")
            params.append(approval_id)
        if not updates:
            return self.get_terminal_run(run_id)
        updates.append("updated_at = ?")
        params.append(utc_now_iso())
        params.append(run_id)
        with self._lock:
            self._conn.execute(
                f"UPDATE terminal_runs SET {', '.join(updates)} WHERE id = ?",
                params,
            )
            self._conn.commit()
            row = self._conn.execute("SELECT * FROM terminal_runs WHERE id = ?", (run_id,)).fetchone()
            return self._row_to_terminal_run(row) if row else None
