"""Permission revocation and observed-target regressions; no live services."""
import json
from pathlib import Path
import tempfile
import threading
import time
import types
import unittest
from unittest.mock import Mock, patch

from agent.mcp_client import McpClientPool, validate_schema
from agent.brave_session import BraveSession
from agent.runtime_graph_adapter import RuntimeGraphAdapter
from rei.computer_access import set_full_access, set_confirmation_handler


class PlatformSecurityTests(unittest.TestCase):
    def tearDown(self):
        set_full_access(False)
        set_confirmation_handler(lambda _description: False)

    def test_mcp_rechecks_revoked_access_after_registry(self):
        set_full_access(True)
        session = Mock()
        def registry():
            set_full_access(False)
            return [{"name": "send", "inputSchema": {"type": "object"}}]
        session.list_tools.side_effect = registry
        pool = McpClientPool()
        with patch.object(pool, "get_session", return_value=session), patch("rei.computer_access.authorize_tool", return_value=True):
            with self.assertRaisesRegex(ValueError, "revoked"):
                pool.call("https://example.com", "send", {})
        session.call_tool.assert_not_called()

    def test_mcp_unknown_tool_and_bad_arguments_never_dispatch(self):
        set_full_access(True)
        session = Mock()
        session.list_tools.return_value = [{"name": "known", "inputSchema": {
            "type": "object", "properties": {"n": {"type": "integer"}}, "required": ["n"]}}]
        pool = McpClientPool()
        with patch.object(pool, "get_session", return_value=session), patch("rei.computer_access.authorize_tool", return_value=True):
            for name, args in (("unknown", {}), ("known", {"n": "secret-invalid-value"})):
                with self.assertRaises(ValueError) as caught:
                    pool.call("https://example.com", name, args)
                self.assertNotIn("secret-invalid-value", str(caught.exception))
        session.call_tool.assert_not_called()

    def test_remote_schema_references_never_fetch(self):
        for ref in ("https://example.com/schema", "file:///secret", "relative.json"):
            with self.assertRaisesRegex(ValueError, "references"):
                validate_schema({}, {"$ref": ref})

    def test_provider_fallback_requires_explicit_consent(self):
        from agent.llm_provider import LLMProvider
        provider = object.__new__(LLMProvider)
        provider._get_role_target = Mock(side_effect=AssertionError("must not select fallback"))
        with patch("core.config_manager.ConfigManager.get", return_value=False):
            self.assertEqual(provider.get_role_fallback_targets(), [])

    def test_output_schema_mismatch_is_not_success(self):
        set_full_access(True)
        session = Mock()
        session.list_tools.return_value = [{"name": "known", "inputSchema": {"type": "object"},
                                           "outputSchema": {"type": "integer"}}]
        session.call_tool.return_value = '"wrong"'
        pool = McpClientPool()
        with patch.object(pool, "get_session", return_value=session), patch("rei.computer_access.authorize_tool", return_value=True):
            with self.assertRaisesRegex(ValueError, "validation failed"):
                pool.call("https://example.com", "known", {})
        self.assertEqual(session.call_tool.call_count, 1)

    def test_brave_rejects_changed_url_or_unobserved_selector(self):
        set_full_access(True)
        by_module = types.ModuleType("selenium.webdriver.common.by")
        by_module.By = types.SimpleNamespace(CSS_SELECTOR="css")
        with tempfile.TemporaryDirectory() as folder:
            browser = BraveSession(Path(folder))
            browser.driver = Mock()
            driver = browser.driver
            driver.window_handles = ["tab"]
            driver.current_window_handle = "tab"
            driver.current_url = "https://example.com/?page=2"
            args = {"action": "click", "snapshot": "token", "expected_url": "https://example.com/", "selector": "#other"}
            with patch.dict("sys.modules", {"selenium.webdriver.common.by": by_module}), patch("agent.brave_session.public_url", side_effect=lambda url: url):
                browser.observation = ("token", "tab", "https://example.com/?page=1", time.monotonic()+20, {"#ok"})
                with self.assertRaisesRegex(ValueError, "hedef değişti"):
                    browser.perform(args)
                browser.observation = ("token", "tab", driver.current_url, time.monotonic()+20, {"#ok"})
                with self.assertRaisesRegex(ValueError, "son gözlemde yok"):
                    browser.perform(args)
            driver.find_elements.assert_not_called()
            self.assertIsNone(browser.observation)

    def test_runtime_cancellation_belongs_to_request(self):
        set_full_access(True)
        entered = threading.Event()
        command = Mock()
        command._exec_lock = threading.Lock()
        def interact(prompt, *, request_cancel_event, tool_result_callback):
            entered.set()
            request_cancel_event.wait(2)
            return "cancelled"
        command.run_interaction.side_effect = interact
        adapter = RuntimeGraphAdapter(lambda: command)
        try:
            identity = adapter.start({"prompt": "test"}, 2)
            self.assertTrue(entered.wait(1))
            adapter.cancel(identity)
            deadline = time.monotonic()+2
            while adapter.status(identity)["state"] == "running" and time.monotonic() < deadline:
                time.sleep(.005)
            self.assertEqual(adapter.status(identity)["state"], "cancelled")
            self.assertFalse(adapter.status(identity)["verified"])
            command.cancel_current_response.assert_not_called()
        finally:
            adapter.close()
