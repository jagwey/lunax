"""Trusted desktop event adapter; private upstream prompts are never journaled here."""
import re
from .core import Action, Engine, Journal, Status, Task


class DesktopEvents:
    def __init__(self, journal: Journal):
        self.engine = Engine({}, journal)

    def completed(self, payload: dict) -> bool:
        run_id = payload.get("run_id")
        if not isinstance(run_id, str) or not re.fullmatch(r"[a-f0-9]{32}", run_id):
            return False
        status = Status.SUCCEEDED if payload.get("achieved") is True else Status.FAILED
        task = Task(Action("desktop.agent"), id=run_id, status=status)
        # Ignore duplicate delivery, including contradictory later events.
        if self.engine.journal.db.execute("SELECT 1 FROM tasks WHERE id=?", (run_id,)).fetchone():
            return False
        self.engine.journal.save(task, terminal=True)
        return True

    def game_mode(self, payload: dict):
        self.engine.gaming = payload.get("enabled") is True
