"""Account-free Qt integration checks; no models, camera or external API calls."""
from pathlib import Path
import os
import sys
import tempfile
import threading
import time
import unittest
from types import SimpleNamespace, ModuleType
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT), str(ROOT / "desktop")]
os.environ["QT_QPA_PLATFORM"] = "offscreen"
_data = tempfile.TemporaryDirectory()
os.environ["REI_APP_DATA_DIR"] = _data.name

from PySide6.QtCore import QThread, QTimer, Signal
from PySide6.QtGui import QFont, QFontDatabase
from PySide6.QtWidgets import QApplication
from ui.workspace_controller import WorkspaceController
from ui.workspace_window import WorkspaceWindow
from rei.agent_jobs import AgentJobs
from rei.computer_access import set_full_access, full_access_enabled, authorize_tool

app = QApplication([])
app.setQuitOnLastWindowClosed(False)
font_path = Path(os.environ.get("WINDIR", "C:/Windows")) / "Fonts/segoeui.ttf"
if font_path.exists():
    font_id = QFontDatabase.addApplicationFont(str(font_path))
    app.setFont(QFont(QFontDatabase.applicationFontFamilies(font_id)[0], 10))


def until(condition, seconds=4):
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        app.processEvents()
        if condition():
            return True
        time.sleep(.005)
    return False


class ChatWorker(QThread):
    stream_chunk = Signal(str)
    progress_event = Signal(str, dict)
    tool_result = Signal(str, object)
    execution_failed = Signal(str)
    response_ready = Signal(str)

    def __init__(self, assistant, query):
        super().__init__()
        self.query, self.stop = query, assistant
        self.failed = False

    def run(self):
        self.progress_event.emit("plan_ready", {"steps": [{"step_id": 1, "description_kr": "Saat okunacak"}]})
        self.progress_event.emit("step_start", {"step_id": 1, "desc": "Saat okunuyor"})
        self.stream_chunk.emit("Merhaba")
        if self.query == "wait":
            self.stop.wait(2)
        elif self.query == "fail":
            self.failed = True
            self.execution_failed.emit("ExampleError")
        else:
            time.sleep(.08)
            self.tool_result.emit("get_current_time", "12:00")
            self.progress_event.emit("step_done", {"step_id": 1, "success": True})
        self.response_ready.emit("Yanıt")


class WorkspaceSmoke(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.stop = threading.Event()
        self.hub = SimpleNamespace(_agents=None)
        self.controller = WorkspaceController(self.stop, self.hub,
            Path(self.tmp.name) / "history.sqlite", worker_factory=ChatWorker)

    def tearDown(self):
        self.stop.set()
        until(lambda: not self.controller.active and not self.controller.calls)
        self.controller.close()
        graph = getattr(self.controller.hub, "_task_graph", None)
        if graph is not None:
            graph.close()
        self.controller.deleteLater()
        app.processEvents()
        self.tmp.cleanup()

    def test_stream_events_response_and_error_states(self):
        chunks, events, messages = [], [], []
        self.controller.chunk.connect(lambda identity, value: chunks.append(value))
        self.controller.activity.connect(lambda identity, kind, data: events.append(kind))
        self.controller.message.connect(lambda identity, value: messages.append(value))
        self.controller.send("hello")
        self.assertTrue(until(lambda: not self.controller.active))
        self.assertEqual(chunks, ["Merhaba"])
        self.assertEqual(messages, ["Yanıt"])
        self.assertIn("tool_result", events)
        self.assertEqual(self.controller.history.list()[0]["state"], "completed")
        self.assertFalse(self.controller.history.list()[0]["verified"])
        self.controller.send("fail")
        self.assertTrue(until(lambda: not self.controller.active))
        self.assertEqual(self.controller.history.list()[0]["state"], "failed")

    def test_cooperative_cancel_keeps_qt_responsive(self):
        self.controller.cancel(None)
        self.assertFalse(self.controller.calls)
        release_cancel = threading.Event()
        def delayed_cancel():
            self.stop.set()
            release_cancel.wait(2)
        self.addCleanup(release_cancel.set)
        self.controller._cancel_chat = delayed_cancel
        ticks = []
        timer = QTimer()
        timer.timeout.connect(lambda: ticks.append(1))
        timer.start(10)
        identity = self.controller.send("wait")
        self.assertIsNone(self.controller.send("second request"))
        self.assertTrue(until(lambda: len(ticks) >= 5))
        self.controller.cancel(identity)
        self.assertTrue(until(lambda: not self.controller.active))
        self.assertIsNone(self.controller.send("must not race a late cancel"))
        release_cancel.set()
        self.assertTrue(until(lambda: not self.controller.chat_cancel_pending))
        timer.stop()
        self.assertEqual(self.controller.history.list()[0]["state"], "cancelled")

    def test_agent_start_rechecks_revoked_access(self):
        set_full_access(False)
        errors = []
        self.controller.error.connect(errors.append)
        self.controller.start_agent({"provider": "codex"})
        self.assertTrue(until(lambda: bool(errors)))
        self.assertIn("erişimi kapatıldı", errors[0])

    def test_existing_chat_worker_streams_registered_command_and_never_replays_failure(self):
        from ui.text_interface import TextInterfaceThread
        class RegisteredCommand:
            def run_interaction(self, query, stream_callback, tool_result_callback):
                if query == "fail":
                    raise RuntimeError("fixture error")
                stream_callback("real worker chunk")
                tool_result_callback("fixture_tool", {"ok": True})
                return "registered response"
        voice = ModuleType("core.VoiceCommand")
        voice._state = SimpleNamespace(command_registry=SimpleNamespace(commands=[RegisteredCommand()]))
        command_module = ModuleType("commands.ai_command")
        command_module.AICommand = RegisteredCommand
        assistant = SimpleNamespace(chat=lambda *a, **kw: self.fail("Failed command was replayed"))
        with patch.dict(sys.modules, {"core.VoiceCommand": voice, "commands.ai_command": command_module}), \
             patch.object(TextInterfaceThread, "_attach_progress_callback"), \
             patch.object(TextInterfaceThread, "_detach_progress_callback"):
            self.controller.worker_factory = TextInterfaceThread
            self.controller.assistant = assistant
            chunks, tools = [], []
            self.controller.chunk.connect(lambda _, text: chunks.append(text))
            self.controller.activity.connect(lambda _, kind, data: tools.append(kind))
            self.controller.send("hello")
            self.assertTrue(until(lambda: not self.controller.active))
            self.assertEqual(chunks, ["real worker chunk"])
            self.assertIn("tool_result", tools)
            self.controller.send("fail")
            self.assertTrue(until(lambda: not self.controller.active))
            self.assertEqual(self.controller.history.list()[0]["state"], "failed")

    def test_agents_page_uses_existing_hub_and_cli_with_registered_project(self):
        from agent.rei_hub import Hub
        from core.config_manager import ConfigManager
        root = str(Path(self.tmp.name).resolve())
        ConfigManager.set_value("rei_agent_projects", [root])
        hub = Hub()
        hub._agents = AgentJobs(Path(root) / "jobs")
        self.addCleanup(hub._agents.close)
        self.controller.hub = hub
        set_full_access(True)
        self.addCleanup(set_full_access, False)
        script = 'import time; print("agent started", flush=True); time.sleep(10)'
        with patch("rei.agent_jobs.discover", return_value={"codex": {"available": True, "path": sys.executable}}), \
             patch("rei.agent_jobs.command", return_value=([sys.executable, "-u", "-c", script], "")):
            self.controller.start_agent({"provider": "codex", "project": root, "prompt": "fixture", "mode": "review"})
            self.assertTrue(until(lambda: bool(self.controller.history.list())))
            identity = self.controller.history.list()[0]["id"]
            self.assertTrue(until(lambda: "agent started" in self.controller.agent_states.get(identity, {}).get("untrusted_output", "")))
            self.controller.cancel(identity)
            self.assertTrue(until(lambda: self.controller.history.list()[0]["state"] == "cancelled", 8))

    def test_real_cli_output_arrives_before_process_exit_and_cancel_stops_it(self):
        root = Path(self.tmp.name)
        jobs = AgentJobs(root / "agents")
        self.addCleanup(jobs.close)
        script = ('import sys,time; data="first event · Türkçe".encode(); n=data.index(195)+1; '
                  'sys.stdout.buffer.write(data[:n]); sys.stdout.buffer.flush(); time.sleep(.1); '
                  'sys.stdout.buffer.write(data[n:]); sys.stdout.buffer.flush(); time.sleep(10)')
        with patch("rei.agent_jobs.discover", return_value={"codex": {"available": True, "path": sys.executable}}), \
             patch("rei.agent_jobs.command", return_value=([sys.executable, "-u", "-c", script], "")):
            identity = jobs.submit("codex", root, "local fixture")
            self.assertTrue(until(lambda: "first event · Türkçe" in jobs.detail(identity).get("untrusted_output", "")))
            self.assertEqual(jobs.detail(identity)["state"], "running")
            jobs.cancel(identity)
            self.assertTrue(until(lambda: jobs.detail(identity)["state"] == "cancelled" and
                                  jobs.jobs[identity].process.poll() is not None, 8))
            self.assertIsNotNone(jobs.jobs[identity].process.poll())
        jobs.close()

    def test_graph_approval_is_per_node_and_cancel_remains_responsive(self):
        from agent.rei_hub import Hub
        from rei.task_graph import TaskGraph
        class Executor:
            retry_safe = False
            def __init__(self): self.started = False; self.cancelled = False
            def permission(self, payload): return "ASK"
            def start(self, payload, timeout): self.started = True; return "fixture"
            def status(self, identity): return {"state": "cancelled" if self.cancelled else "running"}
            def cancel(self, identity): self.cancelled = True
        executor = Executor()
        hub = Hub()
        hub._task_graph = TaskGraph(Path(self.tmp.name) / "graphs", {"general": executor}, auto_start=True)
        self.controller.hub = hub
        set_full_access(True)
        self.addCleanup(set_full_access, False)
        self.controller.start_graph({"nodes": [{"agent": "general", "payload": {"prompt": "local fixture"}}]})
        self.assertTrue(until(lambda: any(v.get("state") == "waiting_approval" and "nodes" not in v for v in self.controller.agent_states.values())))
        graph_id = hub.task_graph.list()[0]["id"]
        node = hub.graph_status({"task_id": graph_id})["nodes"][0]
        self.assertIn("local fixture", node["approval_request"])
        self.assertFalse(executor.started)
        with self.assertRaises(ValueError): hub.graph_control({"task_id": graph_id, "action": "approve"}, trusted_ui=True)
        with self.assertRaises(ValueError): hub.graph_control({"task_id": node["id"], "action": "approve"})
        self.controller.graph_control(node["id"], "approve")
        self.assertTrue(until(lambda: executor.started))
        self.controller.graph_control(graph_id, "cancel")
        self.assertTrue(until(lambda: hub.task_graph.detail(graph_id)["state"] == "cancelled"))

    def test_new_window_navigation_and_existing_settings_preserved(self):
        from core.config_manager import ConfigManager
        ConfigManager.set_value("llm_provider", "example_existing_provider")
        ConfigManager.set_value("tts_read_responses", False)
        ConfigManager.set_value("rei_agent_projects", [])
        with patch("agent.rei_hub.start_services"):
            window = WorkspaceWindow(None, None)
            window.show()
            for index in range(9):
                window.navigation.setCurrentRow(index)
                app.processEvents()
                self.assertEqual(window.pages.currentIndex(), index)
            self.assertEqual(ConfigManager.get("llm_provider"), "example_existing_provider")
            self.assertFalse(full_access_enabled())
            self.assertFalse(authorize_tool("shell", {"command": "anything"}))
            window.controller.worker_factory = ChatWorker
            window.controller.assistant = self.stop
            window.command.setText("hello")
            window.send()
            self.assertTrue(until(lambda: not window.controller.active))
            self.assertIn("REI: Yanıt", window.transcript.toPlainText())
            self.assertIn("Saat okunacak", window.events_view.toPlainText())
            self.assertIn("başarılı", window.task_detail.toPlainText())
            window.navigation.setCurrentRow(0)
            window.full_access.setChecked(True)
            window.emergency()
            self.assertFalse(full_access_enabled())
            self.assertTrue(until(lambda: not window.controller.calls))
            screenshot = os.environ.get("REI_WORKSPACE_SCREENSHOT")
            if screenshot:
                window.grab().save(screenshot)
            window.cleanup()
            window.deleteLater()
            app.processEvents()


if __name__ == "__main__":
    unittest.main()
