"""Metadata-only workspace history. This observes existing executors, never runs tasks."""
from contextlib import contextmanager
from pathlib import Path
import sqlite3
import time

STATES = frozenset({"queued", "planning", "running", "waiting_approval", "paused",
                    "completed", "failed", "cancelled", "interrupted"})
TERMINAL = frozenset({"completed", "failed", "cancelled", "interrupted"})


class WorkspaceHistory:
    def __init__(self, path):
        self.path = Path(path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with self.db() as db:
            db.execute("CREATE TABLE IF NOT EXISTS tasks (id TEXT PRIMARY KEY, kind TEXT, "
                       "state TEXT, created REAL, updated REAL, verified INTEGER DEFAULT 0)")
            db.execute("CREATE TABLE IF NOT EXISTS events (seq INTEGER PRIMARY KEY AUTOINCREMENT, "
                       "task_id TEXT, kind TEXT, created REAL)")
            unfinished = db.execute("SELECT id FROM tasks WHERE state NOT IN "
                                    "('completed','failed','cancelled','interrupted')").fetchall()
            for row in unfinished:
                db.execute("UPDATE tasks SET state='interrupted',updated=? WHERE id=?", (time.time(), row[0]))
                db.execute("INSERT INTO events(task_id,kind,created) VALUES(?,?,?)",
                           (row[0], "interrupted", time.time()))

    @contextmanager
    def db(self):
        db = sqlite3.connect(self.path, timeout=3)
        db.row_factory = sqlite3.Row
        try:
            with db:
                yield db
        finally:
            db.close()

    def add(self, identity, kind):
        if kind not in {"chat", "codex", "claude", "cursor", "opencode", "graph",
                        "general", "coding", "browser", "computer", "research", "robot"}:
            raise ValueError("Unknown task kind")
        with self.db() as db:
            db.execute("INSERT OR IGNORE INTO tasks VALUES(?,?,?,?,?,0)",
                       (identity, kind, "queued", time.time(), time.time()))
            # Bounded retention; never delete active work.
            db.execute("DELETE FROM tasks WHERE id IN (SELECT id FROM tasks WHERE state IN "
                       "('completed','failed','cancelled','interrupted') ORDER BY created DESC LIMIT -1 OFFSET 200)")
            db.execute("DELETE FROM events WHERE task_id NOT IN (SELECT id FROM tasks)")

    def event(self, identity, kind, state=None, *, verified=False):
        # Only controlled event codes reach disk. No prompts, outputs, URLs or tool arguments.
        if not kind or len(kind) > 64 or not all(c.isascii() and (c.isalnum() or c == '_') for c in kind):
            kind = "backend_event"
        if state is not None and state not in STATES:
            raise ValueError("Unknown state")
        with self.db() as db:
            row = db.execute("SELECT state FROM tasks WHERE id=?", (identity,)).fetchone()
            if row is None or row["state"] in TERMINAL:
                return False
            if state:
                db.execute("UPDATE tasks SET state=?,updated=?,verified=? WHERE id=?",
                           (state, time.time(), int(verified), identity))
            db.execute("INSERT INTO events(task_id,kind,created) VALUES(?,?,?)", (identity, kind, time.time()))
            db.execute("DELETE FROM events WHERE task_id=? AND seq NOT IN "
                       "(SELECT seq FROM events WHERE task_id=? ORDER BY seq DESC LIMIT 200)", (identity, identity))
            return True

    def list(self):
        with self.db() as db:
            return [dict(row) for row in db.execute("SELECT * FROM tasks ORDER BY created DESC LIMIT 220")]

    def events(self, identity):
        with self.db() as db:
            return [dict(row) for row in db.execute("SELECT * FROM events WHERE task_id=? ORDER BY seq", (identity,))]
