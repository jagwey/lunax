"""Opt-in encrypted workspace messages, separate from metadata-only task history."""
from contextlib import contextmanager
from pathlib import Path
import sqlite3
import time


class TranscriptStore:
    def __init__(self, path, protect, unprotect, redact):
        self.path = Path(path)
        self.protect, self.unprotect, self.redact = protect, unprotect, redact

    @contextmanager
    def db(self):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        db = sqlite3.connect(self.path, timeout=3)
        try:
            with db:
                db.execute("CREATE TABLE IF NOT EXISTS messages (seq INTEGER PRIMARY KEY AUTOINCREMENT, task_id TEXT, role TEXT, body BLOB, created REAL)")
                yield db
        finally:
            db.close()

    def append(self, identity, role, text, *, enabled=False, created=None):
        if enabled is not True:
            return False
        if role not in {"user", "assistant"} or not isinstance(identity, str) or not 1 <= len(identity) <= 64:
            raise ValueError("Invalid transcript message")
        safe = self.redact(str(text))[-24000:].encode("utf-8")
        encrypted = self.protect(safe)
        if self.unprotect(encrypted) != safe or encrypted == safe:
            raise ValueError("Transcript encryption verification failed")
        with self.db() as db:
            db.execute("INSERT INTO messages(task_id,role,body,created) VALUES(?,?,?,?)", (identity, role, encrypted, created if created is not None else time.time()))
            db.execute("DELETE FROM messages WHERE seq NOT IN (SELECT seq FROM messages ORDER BY seq DESC LIMIT 400)")
        return True

    def read(self, identity):
        if not self.path.exists():
            return []
        with self.db() as db:
            return [{"role": role, "text": self.unprotect(body).decode("utf-8")} for role, body in
                    db.execute("SELECT role,body FROM messages WHERE task_id=? ORDER BY created,seq", (identity,))]

    def delete(self, identity):
        if self.path.exists():
            with self.db() as db:
                db.execute("PRAGMA secure_delete=ON")
                db.execute("DELETE FROM messages WHERE task_id=?", (identity,))
