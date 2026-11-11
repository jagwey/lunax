"""Cowork UI glue: a worker thread that runs the Gemini agent loop and streams each step."""
import threading
from pathlib import Path

from PySide6.QtCore import QThread, Signal
from PySide6.QtWidgets import QFileDialog, QInputDialog

from core.config_manager import ConfigManager
from core.resource_manager import ResourceManager

STEP_LABELS = {"thought": "Düşünce", "tool": "Araç", "result": "Sonuç", "denied": "Reddedildi",
               "final": "Bitti", "error": "Hata", "stopped": "Durduruldu"}


def app_registry():
    from rei.cowork import AppRegistry
    return AppRegistry(ResourceManager.get_runtime_path("cowork_apps.json"))


def _live_dispatch() -> dict:
    import sys
    from commands.ai_command import AICommand
    state = getattr(sys.modules.get("core.VoiceCommand"), "_state", None)
    for command in getattr(getattr(state, "command_registry", None), "commands", ()) or ():
        if isinstance(command, AICommand):
            return dict(command._dispatch)
    return {}


def gemini_model() -> str:
    model = str(ConfigManager.get("llm_model", "") or "")
    if ConfigManager.get("llm_provider", "") == "gemini" and model:
        return model
    from rei.cowork import DEFAULT_MODEL
    return DEFAULT_MODEL


def add_app(window) -> None:
    path, _ = QFileDialog.getOpenFileName(window, "Cowork'e eklenecek uygulamayı seç", str(Path.home()),
                                          "Uygulama (*.exe *.lnk *.bat *.cmd)")
    if not path:
        return
    name, ok = QInputDialog.getText(window, "Uygulama adı", "Cowork'te hangi adla geçsin?", text=Path(path).stem)
    if not ok:
        return
    try:
        entry = app_registry().add(name, path)
        window.progress.setText("Cowork uygulaması eklendi: " + entry["name"])
    except Exception as exc:
        window.progress.setText("Uygulama eklenemedi: " + str(exc))
    refresh_apps_label(window)


def remove_app(window) -> None:
    names = [i["name"] for i in app_registry().list()]
    if not names:
        return
    name, ok = QInputDialog.getItem(window, "Uygulamayı kaldır", "Cowork'ten çıkar:", names, 0, False)
    if ok and app_registry().remove(name):
        refresh_apps_label(window)


def refresh_apps_label(window) -> None:
    names = [i["name"] for i in app_registry().list()]
    window.cowork_apps.setText("Eklenen uygulamalar: " + (", ".join(names) if names else "yok"))


class CoworkThread(QThread):
    step = Signal(str)
    done = Signal(str)

    def __init__(self, goal: str):
        super().__init__()
        self.goal = goal
        self.cancel_event = threading.Event()

    def run(self):
        try:
            from agent.cowork_tools import build_tools
            from rei.cowork import CoworkAgent, gemini_llm
            from rei import openjarvis
            key = str(ConfigManager.get("gemini_api_key", "") or "")
            url = str(ConfigManager.get("openjarvis_url", "") or openjarvis.DEFAULT_URL)
            # "openjarvis" forces the local model; otherwise Gemini, falling back to local when there is no key.
            local = ConfigManager.get("cowork_provider", "") == "openjarvis" or not key
            if local and openjarvis.is_up(url):
                llm = openjarvis.openjarvis_llm(url, str(ConfigManager.get("openjarvis_model", "") or openjarvis.DEFAULT_MODEL))
            elif key and ConfigManager.get("cowork_provider", "") != "openjarvis":
                llm = gemini_llm(key, gemini_model())
            else:
                self.done.emit("Cowork için Gemini API anahtarını gir veya OpenJarvis'i başlat (jarvis gui).")
                return
            tools = build_tools(_live_dispatch(), app_registry())
            agent = CoworkAgent(
                llm=llm, tools=tools,
                on_step=lambda s: self.step.emit(f"[{s.index}] {STEP_LABELS.get(s.kind, s.kind)}"
                                                 + (f" · {s.tool}" if s.tool else "") + ": " + s.text),
                cancelled=self.cancel_event.is_set)
            final = agent.run(self.goal)
            self.done.emit(final or "Cowork görevi tamamlanmadı.")
        except Exception as exc:
            self.done.emit("Cowork hatası: " + str(exc))


def start_cowork(window, text: str) -> None:
    window.command.clear()
    window.transcript.appendPlainText("Sen (Cowork): " + text + "\n")
    window.send_button.setEnabled(False)
    window.badge.setText("●  Cowork çalışıyor")
    thread = CoworkThread(text)
    window.cowork_thread = thread
    window.workers.add(thread)
    thread.step.connect(lambda line: window.transcript.appendPlainText(line))
    thread.done.connect(window.receive_response)
    thread.finished.connect(lambda: window.finished_command(thread))
    thread.start()


def stop_cowork(window) -> None:
    thread = getattr(window, "cowork_thread", None)
    if thread is not None:
        thread.cancel_event.set()
