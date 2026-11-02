import json
from pathlib import Path
import tempfile
import unittest

from rei.core import Action, Engine, Journal, Status, Tool


class CoreTests(unittest.TestCase):
    def setUp(self):
        self.calls = []
        self.journal = Journal()
        self.addCleanup(self.journal.close)
        self.engine = Engine({"write": Tool(lambda args: self.calls.append(args)),
                              "read": Tool(lambda args: 42, consent=False),
                              "camera": Tool(lambda args: 1, resource="camera")}, self.journal)

    def test_consent_once_and_no_replay(self):
        task = self.engine.submit(Action("write", '{"path":"a"}'))
        self.assertEqual(self.engine.run(task.id).status, Status.WAITING)
        self.assertEqual(self.calls, [])
        self.engine.approve(task.id)
        self.assertEqual(self.engine.run(task.id).status, Status.SUCCEEDED)
        self.engine.run(task.id)
        self.assertEqual(self.calls, [{"path": "a"}])
        second = self.engine.submit(task.action)
        self.assertEqual(self.engine.run(second.id).status, Status.WAITING)

    def test_argument_change_invalidates_grant(self):
        task = self.engine.submit(Action("write", '{"path":"a"}'))
        self.engine.run(task.id)
        self.engine.approve(task.id)
        task.action = Action("write", '{"path":"b"}')
        self.assertEqual(self.engine.run(task.id).status, Status.WAITING)
        self.assertFalse(self.calls)

    def test_unknown_tool_cannot_self_approve(self):
        with self.assertRaises(ValueError):
            self.engine.submit(Action("approve"))

    def test_routine_read_no_approval(self):
        task = self.engine.submit(Action("read"))
        self.engine.tick()
        self.assertEqual(task.result, 42)

    def test_cancel_discards_grant(self):
        task = self.engine.submit(Action("write"))
        self.engine.run(task.id)
        self.engine.approve(task.id)
        self.engine.cancel(task.id)
        self.assertEqual(self.engine.run(task.id).status, Status.CANCELLED)
        self.assertFalse(self.calls)

    def test_game_pauses_heavy_but_allows_light(self):
        camera = self.engine.submit(Action("camera"))
        read = self.engine.submit(Action("read"))
        self.engine.gaming = True
        self.engine.tick()
        self.assertEqual(camera.status, Status.QUEUED)
        self.assertEqual(read.status, Status.SUCCEEDED)
        self.engine.gaming = False
        self.assertEqual(self.engine.run(camera.id).status, Status.WAITING)

    def test_stop_blocks_new_execution(self):
        task = self.engine.submit(Action("read"))
        self.engine.stopped = True
        self.engine.run(task.id)
        self.assertEqual(task.status, Status.QUEUED)

    def test_failure_never_reports_success_or_leaks_exception(self):
        def fail(args):
            raise ValueError("PRIVATE_SECRET")
        engine = Engine({"fail": Tool(fail, consent=False)}, self.journal)
        task = engine.submit(Action("fail"))
        engine.run(task.id)
        messages = []
        self.journal.deliver(lambda i, msg: messages.append(msg))
        self.assertEqual(task.status, Status.FAILED)
        self.assertEqual(task.error, "ValueError")
        self.assertEqual(messages, ["Görev başarısız"])
        self.assertNotIn("PRIVATE_SECRET", "\n".join(self.journal.db.iterdump()))

    def test_outbox_retry_and_no_duplicate_after_delivery(self):
        task = self.engine.submit(Action("read"))
        self.engine.run(task.id)
        def unavailable(*args):
            raise OSError()
        with self.assertRaises(OSError):
            self.journal.deliver(unavailable)
        delivered = []
        self.journal.deliver(lambda i, text: delivered.append(i))
        self.journal.deliver(lambda i, text: delivered.append(i))
        self.assertEqual(delivered, [task.id])

    def test_restart_interrupts_without_resuming_private_payload(self):
        with tempfile.TemporaryDirectory() as directory:
            path = str(Path(directory) / "journal.db")
            journal = Journal(path)
            engine = Engine({"x": Tool(lambda a: 1)}, journal)
            task = engine.submit(Action("x", json.dumps({"prompt": "PRIVATE_SECRET"})))
            journal.close()
            journal = Journal(path)
            try:
                self.assertEqual(journal.db.execute("SELECT status FROM tasks").fetchone()[0],
                                 Status.INTERRUPTED)
                self.assertNotIn("PRIVATE_SECRET", "\n".join(journal.db.iterdump()))
            finally:
                journal.close()
