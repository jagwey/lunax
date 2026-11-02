from pathlib import Path
import tempfile
import unittest

from rei.core import Action, Status
from rei.models import ChatEndpoint
from rei.runtime import create_engine


class RuntimeTests(unittest.TestCase):
    def test_live_tools_absent_by_default(self):
        with tempfile.TemporaryDirectory() as directory:
            engine = create_engine(Path(directory))
            self.addCleanup(engine.journal.close)
            for tool in ("github.info", "windows.foreground", "claude.delegate", "model.cloud"):
                with self.assertRaises(ValueError):
                    engine.submit(Action(tool))

    def test_host_registered_local_model_is_gated_by_game_mode(self):
        with tempfile.TemporaryDirectory() as directory:
            endpoint = ChatEndpoint("http://127.0.0.1:11434/v1/chat/completions", "qwen3:14b")
            engine = create_engine(Path(directory), live=True, local_model=endpoint)
            self.addCleanup(engine.journal.close)
            task = engine.submit(Action("model.local", '{"text":"merhaba"}'))
            engine.gaming = True
            engine.run(task.id)
            self.assertEqual(task.status, Status.QUEUED)

    def test_cloud_route_rejects_private_data_even_after_task_consent(self):
        with tempfile.TemporaryDirectory() as directory:
            endpoint = ChatEndpoint("https://example.com/v1/chat/completions", "provider", cloud=True)
            engine = create_engine(Path(directory), live=True, cloud_model=endpoint)
            self.addCleanup(engine.journal.close)
            task = engine.submit(Action("model.cloud", '{"text":"secret","cloud_consent":true}'))
            engine.run(task.id)
            engine.approve(task.id)
            engine.run(task.id)
            self.assertEqual(task.status, Status.FAILED)
            self.assertEqual(task.error, "PermissionError")
