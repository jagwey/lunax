import tempfile
import unittest
from pathlib import Path
from rei.workspace_history import WorkspaceHistory


class WorkspaceHistoryTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.path = Path(self.temp.name) / "history.sqlite"
        self.history = WorkspaceHistory(self.path)

    def test_restart_interrupts_active_tasks_without_replaying(self):
        self.history.add("active", "chat")
        self.history.event("active", "started", "running")
        self.history.add("done", "codex")
        self.history.event("done", "agent_completed", "completed")
        after_restart = WorkspaceHistory(self.path)
        rows = {row["id"]: row for row in after_restart.list()}
        self.assertEqual(rows["active"]["state"], "interrupted")
        self.assertEqual(rows["done"]["state"], "completed")
        self.assertFalse(rows["done"]["verified"])

    def test_terminal_status_cannot_be_overwritten_by_late_events(self):
        self.history.add("one", "chat")
        self.history.event("one", "cancelled", "cancelled")
        self.assertFalse(self.history.event("one", "late", "completed"))
        self.assertEqual(self.history.list()[0]["state"], "cancelled")

    def test_history_stores_only_controlled_metadata(self):
        self.history.add("one", "chat")
        self.history.event("one", "token=private password=secret", "running")
        self.assertEqual(self.history.events("one")[0]["kind"], "backend_event")
        self.assertNotIn(b"password", self.path.read_bytes())
        with self.assertRaises(ValueError):
            self.history.event("one", "started", "made_up")

    def test_event_retention_is_bounded(self):
        self.history.add("one", "chat")
        for _ in range(205):
            self.history.event("one", "step_start")
        self.assertEqual(len(self.history.events("one")), 200)


if __name__ == "__main__":
    unittest.main()
