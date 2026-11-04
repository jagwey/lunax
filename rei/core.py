"""Single-worker task lifecycle with per-action, single-use consent."""
from __future__ import annotations

from dataclasses import dataclass, field
from enum import StrEnum
import json
import sqlite3
from typing import Callable
from uuid import uuid4


class Status(StrEnum):
    QUEUED = "queued"
    WAITING = "waiting_approval"
    RUNNING = "running"
    SUCCEEDED = "succeeded"
    FAILED = "failed"
    CANCELLED = "cancelled"
    INTERRUPTED = "interrupted"
    BLOCKED = "blocked"


class Permission(StrEnum):
    SAFE = "safe"
    MONITOR = "monitor"
    ASK = "ask"
    BLOCK = "block"


@dataclass(frozen=True)
class Action:
    tool: str
    arguments_json: str = "{}"

    def __post_init__(self):
        args = json.loads(self.arguments_json)
        if not isinstance(args, dict):
            raise ValueError("Araç argümanları nesne olmalı")
        object.__setattr__(self, "arguments_json", json.dumps(args, sort_keys=True))

    @property
    def arguments(self) -> dict:
        return json.loads(self.arguments_json)


@dataclass(frozen=True)
class Tool:
    handler: Callable[[dict], object]
    consent: bool = True
    resource: str = "light"
    permission: Permission | None = None

    def __post_init__(self):
        if self.permission is not None:
            object.__setattr__(self, "permission", Permission(self.permission))

    @property
    def policy(self) -> Permission:
        # Host registration owns policy. Legacy consent=True remains ASK.
        if self.permission is not None:
            return Permission(self.permission)
        return Permission.ASK if self.consent else Permission.SAFE


@dataclass
class Task:
    action: Action
    id: str = field(default_factory=lambda: uuid4().hex)
    status: Status = Status.QUEUED
    result: object = None
    error: str | None = None


class Journal:
    """Metadata only. Payloads, mail, prompts and model output are not persisted."""

    def __init__(self, path: str = ":memory:"):
        self.db = sqlite3.connect(path)
        self.db.executescript("""
            CREATE TABLE IF NOT EXISTS tasks (
                id TEXT PRIMARY KEY, tool TEXT NOT NULL, status TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS notifications (
                task_id TEXT PRIMARY KEY, message TEXT NOT NULL, delivered INTEGER DEFAULT 0
            );
        """)
        # Payloads are intentionally not durable: never resume side effects blindly.
        with self.db:
            self.db.execute("UPDATE tasks SET status='interrupted' WHERE status IN "
                            "('queued','waiting_approval','running')")

    def save(self, task: Task, terminal: bool = False):
        with self.db:
            self.db.execute("INSERT INTO tasks VALUES(?,?,?) ON CONFLICT(id) DO UPDATE "
                            "SET status=excluded.status", (task.id, task.action.tool, task.status))
            if terminal:
                message = {Status.SUCCEEDED: "Görev tamamlandı", Status.FAILED: "Görev başarısız",
                           Status.BLOCKED: "Görev engellendi",
                           Status.CANCELLED: "Görev iptal edildi"}[task.status]
                self.db.execute("INSERT OR IGNORE INTO notifications(task_id,message) VALUES(?,?)",
                                (task.id, message))

    def deliver(self, notify: Callable[[str, str], None]):
        # At-least-once delivery: a crash after notify can repeat it. IDs allow UI deduplication.
        for task_id, message in self.db.execute(
                "SELECT task_id,message FROM notifications WHERE delivered=0").fetchall():
            notify(task_id, message)
            with self.db:
                self.db.execute("UPDATE notifications SET delivered=1 WHERE task_id=?", (task_id,))

    def close(self):
        self.db.close()


class Engine:
    def __init__(self, tools: dict[str, Tool], journal: Journal | None = None):
        self._tools = dict(tools)
        self.journal = journal or Journal()
        self._tasks: dict[str, Task] = {}
        self._grants: set[tuple[str, Action]] = set()
        self.gaming = False
        self.stopped = False

    def submit(self, action: Action) -> Task:
        if action.tool not in self._tools:
            raise ValueError("Bilinmeyen araç")
        task = Task(action)
        self._tasks[task.id] = task
        self.journal.save(task)
        return task

    def approve(self, task_id: str):
        """Trusted UI only; never register this method as an LLM tool."""
        task = self._tasks[task_id]
        if task.status != Status.WAITING:
            raise ValueError("Görev onay beklemiyor")
        self._grants.add((task.id, task.action))

    def cancel(self, task_id: str):
        task = self._tasks[task_id]
        if task.status not in (Status.QUEUED, Status.WAITING):
            raise ValueError("Yalnızca bekleyen görev iptal edilebilir")
        task.status = Status.CANCELLED
        self._grants.discard((task.id, task.action))
        self.journal.save(task, terminal=True)

    def run(self, task_id: str) -> Task:
        task = self._tasks[task_id]
        if task.status not in (Status.QUEUED, Status.WAITING):
            return task
        if self.stopped:
            return task
        tool = self._tools[task.action.tool]
        if tool.policy == Permission.BLOCK:
            self._grants.discard((task.id, task.action))
            task.status = Status.BLOCKED
            self.journal.save(task, terminal=True)
            return task
        if self.gaming and tool.resource in {"camera", "screen", "local_model", "voice"}:
            return task
        grant = (task.id, task.action)
        if tool.policy == Permission.ASK and grant not in self._grants:
            task.status = Status.WAITING
            self.journal.save(task)
            return task
        self._grants.discard(grant)
        task.status = Status.RUNNING
        self.journal.save(task)
        try:
            task.result = tool.handler(task.action.arguments)
            task.status = Status.SUCCEEDED
        except Exception as exc:
            # Exception text can contain credentials or private mail. Keep only the type.
            task.error = type(exc).__name__
            task.status = Status.FAILED
        self.journal.save(task, terminal=True)
        return task

    def tick(self):
        """One serial pass over the queue; no background process is installed."""
        for task_id in list(self._tasks):
            self.run(task_id)
