import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

from rei.claude import ClaudeCode
from rei.files import Workspace
from rei.github import repository_info
from rei.models import ChatEndpoint, ModelRequest, Router
from rei.perception import GestureFilter
from rei.cli import demo


class AdapterTests(unittest.TestCase):
    def test_cli_outputs_utf8_even_with_legacy_pipe_encoding(self):
        result = subprocess.run([sys.executable, "-m", "rei", "demo"],
                                env={**os.environ, "PYTHONIOENCODING": "ascii"},
                                capture_output=True, timeout=10)
        self.assertEqual(result.returncode, 0, result.stderr)
        output = json.loads(result.stdout.decode("utf-8"))
        self.assertEqual(output["bildirimler"], ["Görev tamamlandı"])

    def test_demo_has_explicit_mock_result(self):
        result = demo()
        self.assertTrue(result["demo"])
        self.assertTrue(result["sonuç"]["demo"])
        self.assertEqual(result["sonra"], "succeeded")

    def test_workspace_blocks_escape_and_reads_utf8(self):
        with tempfile.TemporaryDirectory() as directory:
            base = Path(directory)
            root = base / "allowed"
            root.mkdir()
            (base / "secret.txt").write_text("secret")
            (root / "tr.txt").write_text("Türkçe", encoding="utf-8")
            workspace = Workspace(root)
            self.assertEqual(workspace.read_text({"path": "tr.txt"}), "Türkçe")
            for path in ("../secret.txt", str(base / "secret.txt")):
                with self.assertRaises(PermissionError):
                    workspace.read_text({"path": path})

    def test_workspace_blocks_symlink_escape(self):
        with tempfile.TemporaryDirectory() as directory:
            base = Path(directory)
            root = base / "allowed"
            root.mkdir()
            target = base / "outside.txt"
            target.write_text("private")
            try:
                (root / "link.txt").symlink_to(target)
            except OSError:
                self.skipTest("Bu Windows hesabında symlink yetkisi yok")
            with self.assertRaises(PermissionError):
                Workspace(root).read_text({"path": "link.txt"})

    def test_private_request_never_falls_back_to_cloud(self):
        for gaming, available in ((True, True), (False, False)):
            with self.assertRaises(PermissionError):
                Router().choose(ModelRequest("mail", cloud_consent=True),
                                gaming=gaming, local_available=available)

    def test_routes_local_cloud_and_vision_separately(self):
        router = Router()
        self.assertEqual(router.choose(ModelRequest("selam")), "local")
        request = ModelRequest("public", private=False, cloud_consent=True)
        self.assertEqual(router.choose(request, gaming=True), "cloud")
        vision = ModelRequest("image", private=False, vision=True, cloud_consent=True)
        self.assertEqual(router.choose(vision), "cloud_vision")

    def test_endpoint_validation_and_consent_before_network(self):
        for url in ("http://example.com/v1", "https://example.com/v1", "http://localhost@evil/v1"):
            with self.assertRaises(ValueError):
                ChatEndpoint(url, "qwen")
        endpoint = ChatEndpoint("https://example.com/v1/chat/completions", "api", cloud=True)
        with patch("rei.models.build_opener") as network:
            with self.assertRaises(PermissionError):
                endpoint.complete(ModelRequest("secret"))
            network.assert_not_called()

    def test_local_chat_wire_format_with_mock_transport(self):
        with patch("rei.models.build_opener") as transport:
            response = transport.return_value.open.return_value.__enter__.return_value
            response.read.return_value = b'{"choices":[{"message":{"content":"merhaba"}}]}'
            endpoint = ChatEndpoint("http://127.0.0.1:11434/v1/chat/completions", "qwen3:14b")
            self.assertEqual(endpoint.complete(ModelRequest("selam")), "merhaba")
            request = transport.return_value.open.call_args.args[0]
            self.assertEqual(json.loads(request.data)["model"], "qwen3:14b")
            self.assertNotIn("Authorization", request.headers)

    def test_github_rejects_url_and_path_injection(self):
        for value in ("https://evil.test/a", "a/b?token=secret", "a/b/../../secret"):
            with self.assertRaises(ValueError):
                repository_info({"repository": value})

    def test_pinch_hysteresis_no_repeat_and_game_reset(self):
        hand = GestureFilter()
        self.assertIsNone(hand.update(.5, .5, .01))
        self.assertTrue(hand.update(.5, .5, .01, enabled=True)["click"])
        self.assertFalse(hand.update(.6, .6, .02, enabled=True)["click"])
        hand.update(.6, .6, .1, enabled=True)
        self.assertTrue(hand.update(.6, .6, .01, enabled=True)["click"])
        self.assertIsNone(hand.update(.5, .5, .01, enabled=True, gaming=True))
        self.assertFalse(hand.pinched)

    def test_invalid_landmarks(self):
        with self.assertRaises(ValueError):
            GestureFilter().update(float("nan"), .5, .02, enabled=True)

    def claude(self, base, enabled=True):
        executable = base / "claude.exe"
        executable.touch()
        return ClaudeCode(base, executable, enabled=enabled, timeout=1)

    def test_claude_disabled_never_spawns(self):
        with tempfile.TemporaryDirectory() as directory, patch("rei.claude.subprocess.run") as run:
            with self.assertRaises(PermissionError):
                self.claude(Path(directory), False).run({"prompt": "task"})
            run.assert_not_called()

    def test_claude_structured_success_without_shell(self):
        with tempfile.TemporaryDirectory() as directory, patch("rei.claude.subprocess.run") as run:
            run.return_value = subprocess.CompletedProcess([], 0, json.dumps({
                "type": "result", "subtype": "success", "is_error": False,
                "result": "done", "session_id": "123"}), "")
            result = self.claude(Path(directory)).run({"prompt": "task & echo secret"})
            self.assertEqual(result["session_id"], "123")
            self.assertFalse(run.call_args.kwargs["shell"])
            self.assertEqual(run.call_args.kwargs["input"], "task & echo secret")
            self.assertNotIn("task & echo secret", run.call_args.args[0])
            self.assertIn("--bare", run.call_args.args[0])

    def test_claude_false_completion_rejected(self):
        with tempfile.TemporaryDirectory() as directory, patch("rei.claude.subprocess.run") as run:
            adapter = self.claude(Path(directory))
            for code, output in ((1, "{}"), (0, '{}'), (0, '{"is_error":true}'),
                                 (0, '{"type":"result","subtype":"error_max_turns"}')):
                run.return_value = subprocess.CompletedProcess([], code, output, "")
                with self.assertRaises(RuntimeError):
                    adapter.run({"prompt": "task"})

    def test_claude_timeout_propagates_as_failure(self):
        with tempfile.TemporaryDirectory() as directory, patch("rei.claude.subprocess.run") as run:
            run.side_effect = subprocess.TimeoutExpired("claude", 1)
            with self.assertRaises(subprocess.TimeoutExpired):
                self.claude(Path(directory)).run({"prompt": "task"})
