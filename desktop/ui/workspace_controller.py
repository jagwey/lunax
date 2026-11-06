"""Qt adapter over TextInterfaceThread and Hub.AgentJobs; no second executor."""
from uuid import uuid4
from PySide6.QtCore import QObject, QThread, Signal, QTimer
from rei.agent_jobs import redact
from rei.workspace_history import WorkspaceHistory

# QThreads survive window closure until their cooperative cancellation finishes.
_LIVE_WORKERS = set()


class BackgroundCall(QThread):
    ready = Signal(object)
    failed = Signal(str)

    def __init__(self, call):
        super().__init__()
        self.call = call

    def run(self):
        try:
            self.ready.emit(self.call())
        except Exception as exc:
            self.failed.emit(redact(str(exc))[:500])


class WorkspaceController(QObject):
    changed = Signal()
    message = Signal(str, str)  # task id, final response
    chunk = Signal(str, str)
    activity = Signal(str, str, object)  # task id, real event, display-only payload
    error = Signal(str)

    def __init__(self, assistant, hub, history_path, parent=None, worker_factory=None):
        super().__init__(parent)
        self.assistant, self.hub = assistant, hub
        self.history = WorkspaceHistory(history_path)
        from rei.transcripts import TranscriptStore
        from core.secret_store import protect_bytes, unprotect_bytes
        self.transcripts = TranscriptStore(self.history.path.with_name("transcripts.sqlite"), protect_bytes, unprotect_bytes, redact)
        self.save_messages = False
        self.active = None
        self.worker = None
        self.cancel_requested = False
        self.chat_cancel_pending = False
        self.last_outcome = None
        self.closing = False
        self.calls = set()
        self.agent_states = {}
        self.graph_ids = set()
        self.robot_adapter = None
        self.worker_factory = worker_factory
        self.poll = QTimer(self)
        self.poll.timeout.connect(self.refresh_agents)
        self.poll.start(750)

    def background(self, call, ready):
        worker = BackgroundCall(call)
        self.calls.add(worker)
        _LIVE_WORKERS.add(worker)
        worker.ready.connect(ready)
        worker.failed.connect(self.error)
        worker.finished.connect(lambda: self.calls.discard(worker))
        worker.finished.connect(lambda: _LIVE_WORKERS.discard(worker))
        worker.finished.connect(worker.deleteLater)
        worker.start()
        return worker

    def send(self, text):
        if self.active or self.chat_cancel_pending or self.closing or not text.strip():
            return None
        from ui.text_interface import TextInterfaceThread
        identity = uuid4().hex
        self.history.add(identity, "chat")
        self.active, self.cancel_requested, self.last_outcome = identity, False, None
        self.save_transcript(identity, "user", text)
        worker = (self.worker_factory or TextInterfaceThread)(self.assistant, text)
        self.worker = worker
        _LIVE_WORKERS.add(worker)
        worker.stream_chunk.connect(lambda value: self.chunk.emit(identity, redact(value)))
        worker.progress_event.connect(lambda kind, data: self.progress(identity, kind, data))
        worker.tool_result.connect(lambda name, result: self.progress(identity, "tool_result", {"tool": name}))
        worker.execution_failed.connect(lambda _error: self.progress(identity, "backend_error", {}))
        worker.response_ready.connect(lambda value: self.response(identity, value))
        worker.finished.connect(lambda: self.finished(identity, worker))
        self.history.event(identity, "started", "running")
        self.changed.emit()
        worker.start()
        return identity

    def progress(self, identity, kind, data):
        if identity != self.active:
            return
        state = {"plan_ready": "planning", "step_start": "running", "verify_start": "running",
                 "waiting_approval": "waiting_approval", "approval_resolved": "running"}.get(kind)
        if kind in {"not_achieved", "backend_error", "error"}:
            self.last_outcome = "failed"
        if kind == "interrupted":
            self.last_outcome = "interrupted"
        self.history.event(identity, kind, state)
        self.activity.emit(identity, kind, data)
        self.changed.emit()

    def response(self, identity, value):
        from rei.response_text import display_text
        self.save_transcript(identity, "assistant", display_text(str(value)))
        self.message.emit(identity, redact(display_text(str(value))))

    def save_transcript(self, identity, role, text):
        if not self.save_messages:
            return
        import time
        created = time.time()
        def save():
            return self.transcripts.append(identity, role, text, enabled=True, created=created)
        self.background(save, lambda _result: None)

    def finished(self, identity, worker):
        state = "cancelled" if self.cancel_requested else self.last_outcome or (
            "failed" if getattr(worker, "failed", False) else "completed")
        # Completed here means response delivered, never verified external actions.
        self.history.event(identity, "response_finished", state, verified=False)
        self.activity.emit(identity, "response_finished", {"state": state})
        self.active, self.worker = None, None
        _LIVE_WORKERS.discard(worker)
        worker.deleteLater()
        self.changed.emit()

    def cancel(self, identity):
        if identity and identity == self.active:
            if self.chat_cancel_pending:
                return
            self.cancel_requested = True
            self.chat_cancel_pending = True
            self.history.event(identity, "cancel_requested")
            self.changed.emit()
            # Cancellation may stop speech, wait for an SDK or interrupt subprocesses.
            # Keep all of it away from the Qt thread.
            worker = self.background(self._cancel_chat, lambda _: None)
            worker.finished.connect(self._cancel_finished)
        elif identity in self.graph_ids:
            self.graph_control(identity, "cancel")
        elif identity:
            self.background(lambda: self.hub.agents.cancel(identity), lambda _: self.changed.emit())

    def _cancel_finished(self):
        # A late cancellation must finish before a new request can use shared AICommand.
        self.chat_cancel_pending = False
        self.changed.emit()

    def _cancel_chat(self):
        from core.VoiceCommand import _state, stop_speaking
        from commands.ai_command import AICommand
        for command in getattr(_state.command_registry, "commands", []):
            if isinstance(command, AICommand):
                command.cancel_current_response()
        from agent.agent_orchestrator import get_orchestrator
        get_orchestrator().interrupt()
        stop_speaking()

    def start_agent(self, args):
        def start():
            from rei.computer_access import full_access_enabled
            if not full_access_enabled():
                raise ValueError("Bu oturumda bilgisayar erişimi kapatıldı; görev başlatılmadı.")
            return self.hub.agent_start(args)
        def ready(result):
            identity = result["job_id"]
            self.history.add(identity, args["provider"])
            self.activity.emit(identity, "queued", {})
            self.changed.emit()
        self.background(start, ready)

    def refresh_agents(self):
        if self.closing or self.calls:
            return
        # Lazy Hub: opening Chat alone must not initialize a CLI worker pool.
        if self.hub._agents is None and getattr(self.hub, "_task_graph", None) is None:
            return
        def snapshot():
            agents = [(row, self.hub.agents.detail(row["id"])) for row in self.hub.agents.list()] if self.hub._agents else []
            graphs = self.hub.graph_status({}) if getattr(self.hub, "_task_graph", None) else {}
            return agents, graphs
        self.background(snapshot, lambda result: (self.agent_snapshot(result[0]), self.graph_snapshot(result[1])))

    def start_graph(self, spec):
        def call():
            from rei.computer_access import full_access_enabled
            if not full_access_enabled():
                raise ValueError("Görev grafiği için oturum erişimi gerekli.")
            if self.robot_adapter is not None and "robot" not in self.hub.task_graph.executors:
                self.hub.register_graph_executor("robot", self.robot_adapter)
            return self.hub.graph_start(spec)
        self.background(call, lambda _result: self.refresh_agents())

    def graph_control(self, identity, action):
        if not identity or identity not in self.graph_ids:
            self.error.emit("Önce bir grafik veya grafik düğümü seç."); return
        def call():
            from rei.computer_access import full_access_enabled
            if action in {"approve", "resume"} and not full_access_enabled():
                raise ValueError("Erişim kapalı; grafik başlatılamaz.")
            return self.hub.graph_control({"task_id": identity, "action": action}, trusted_ui=True)
        self.background(call, lambda _result: self.changed.emit())

    def graph_snapshot(self, result):
        for graph in result.get("graphs", []):
            rows = [(graph, "graph")] + [(node, node.get("agent", "general")) for node in graph.get("nodes", [])]
            for detail, kind in rows:
                identity = detail["id"]
                self.graph_ids.add(identity)
                if self.agent_states.get(identity) == detail:
                    continue
                self.agent_states[identity] = detail
                self.history.add(identity, kind)
                state = {"blocked": "failed", "timed_out": "failed", "unverified": "failed",
                         "pending": "queued"}.get(detail.get("state"), detail.get("state", "queued"))
                self.history.event(identity, "graph_" + state, state, verified=detail.get("verified") is True)
                self.activity.emit(identity, "graph_" + state, detail)
        self.changed.emit()

    def agent_snapshot(self, snapshot):
        for row, detail in snapshot:
            identity, raw = row["id"], row["state"]
            if self.agent_states.get(identity) == detail:
                continue
            self.history.add(identity, row["provider"])
            state = {"preparing": "planning", "timed_out": "failed", "unverified": "failed"}.get(raw, raw)
            self.history.event(identity, "agent_" + raw, state)
            self.agent_states[identity] = detail
            self.activity.emit(identity, "agent_" + raw, detail)
            self.changed.emit()

    def close(self):
        self.closing = True
        self.poll.stop()
        if self.active:
            self.cancel(self.active)
