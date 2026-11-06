"""Bounded graph adapter over the existing AICommand instance, not another model."""
from concurrent.futures import ThreadPoolExecutor
import threading
from uuid import uuid4
from rei.agent_jobs import redact


class RuntimeGraphAdapter:
    retry_safe = False

    def __init__(self, command_getter=None):
        self.getter = command_getter or self._registered_command
        self.pool = ThreadPoolExecutor(max_workers=1, thread_name_prefix="REI-runtime-graph")
        self.lock = threading.RLock()
        self.jobs = {}

    @staticmethod
    def _registered_command():
        from core.VoiceCommand import _state
        from commands.ai_command import AICommand
        for command in getattr(_state.command_registry, "commands", []):
            if isinstance(command, AICommand):
                return command
        raise ValueError("Mevcut sohbet motoru henüz hazır değil")

    def permission(self, payload):
        # A graph can call configured providers; never auto-approve that cost.
        return "ASK"

    def start(self, payload, timeout):
        from rei.computer_access import full_access_enabled
        if not full_access_enabled():
            raise ValueError("Oturum erişimi gerekli")
        prompt = payload.get("prompt")
        if not isinstance(prompt, str) or not 1 <= len(prompt.strip()) <= 16000:
            raise ValueError("prompt gerekli (en fazla 16000 karakter)")
        with self.lock:
            if any(not item["future"].done() for item in self.jobs.values()):
                raise ValueError("Mevcut sohbet motorunda grafik görevi çalışıyor")
            for key in list(self.jobs)[:-40]:
                del self.jobs[key]
            identity, cancel = uuid4().hex, threading.Event()
            record = {"cancel": cancel, "output": "", "events": []}
            record["future"] = self.pool.submit(self._run, prompt, record)
            self.jobs[identity] = record
            return identity

    def _run(self, prompt, record):
        from rei.computer_access import full_access_enabled
        if record["cancel"].is_set() or not full_access_enabled():
            raise ValueError("Görev başlamadan erişim iptal edildi")
        command = self.getter()
        if command._exec_lock.locked():
            raise ValueError("Sohbet motoru başka görevde; otomatik tekrar yapılmadı")
        result = command.run_interaction(prompt, request_cancel_event=record["cancel"],
            tool_result_callback=lambda name, _result: record["events"].append(str(name)[:128]))
        record["output"] = redact(str(result))[-24000:]
        return result

    def status(self, identity):
        with self.lock:
            record = self.jobs[identity]
            future = record["future"]
            if not future.done():
                return {"state": "running", "usage_tokens": None}
            state = "cancelled" if record["cancel"].is_set() or future.cancelled() else "failed" if future.exception() else "completed"
            return {"state": state, "verified": False, "usage_tokens": None,
                    "verification": "response_only", "untrusted_output": record["output"],
                    "tools": record["events"][-100:]}

    def cancel(self, identity):
        with self.lock:
            item = self.jobs[identity]
            item["cancel"].set()
            item["future"].cancel()

    def close(self):
        with self.lock:
            for identity in self.jobs:
                self.cancel(identity)
        self.pool.shutdown(wait=False, cancel_futures=True)
