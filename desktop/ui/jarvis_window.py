"""Native REI command center with an optional desktop-robot presentation."""
import math
import os
from pathlib import Path
from PySide6.QtCore import Qt, QTimer, QRectF, Signal, Slot, QEvent
from PySide6.QtGui import QColor, QPainter, QPen, QFont, QPixmap
from PySide6.QtWidgets import (QMainWindow, QWidget, QFrame, QLabel, QPushButton, QVBoxLayout,
    QHBoxLayout, QGridLayout, QLineEdit, QPlainTextEdit, QCheckBox, QSpinBox, QSlider, QMessageBox,
    QScrollArea, QLayout, QApplication)
from core.config_manager import ConfigManager
from core.resource_manager import ResourceManager
from rei import __version__
from rei.computer_access import set_full_access, set_confirmation_handler

DARK_STYLE = """
QMainWindow, QWidget#CommandCenter {background:#080f1c;color:#e6f0ff;font-family:'Segoe UI';font-size:13px;}
QFrame#Card {background:#101c2d;border:1px solid #20364f;border-radius:14px;}
QLabel {color:#d4e2f3;background:transparent;}
QLabel#Muted {color:#88a1bc;font-size:12px;}
QLabel#Title {color:#ffffff;font-size:26px;font-weight:700;}
QPushButton {background:#172b43;color:#d7f1ff;border:1px solid #294763;border-radius:8px;padding:10px 15px;}
QPushButton:hover {border-color:#40d9ef;background:#1b3852;}
QPushButton#Primary {background:#12718a;border-color:#39d5ef;color:white;font-weight:600;}
QPushButton#Danger {background:#3c2437;border-color:#8b4d69;}
QPushButton:disabled {color:#63758c;background:#111b2a;}
QLineEdit,QPlainTextEdit,QSpinBox {background:#0b1626;color:#e6f0ff;border:1px solid #29415a;border-radius:8px;padding:9px;selection-background-color:#126c80;}
QCheckBox {color:#cfdeee;spacing:8px;} QCheckBox::indicator {width:17px;height:17px;}
QSlider::groove:horizontal {height:5px;background:#29415a;} QSlider::handle:horizontal {width:14px;background:#49d5ed;margin:-5px 0;border-radius:7px;}
"""


class Reactor(QWidget):
    def __init__(self):
        super().__init__()
        self.phase = 0
        self.active = False
        self.setMinimumSize(230, 230)
        self.timer = QTimer(self)
        self.timer.timeout.connect(self.animate)
        self.timer.start(40)

    def animate(self):
        self.phase = (self.phase + (3 if self.active else 1)) % 360
        self.update()

    def paintEvent(self, event):
        painter = QPainter(self)
        painter.setRenderHint(QPainter.Antialiasing)
        center = self.rect().center()
        radius = min(self.width(), self.height()) * .39
        for offset, width, color in ((0, 1, "#28445e"), (12, 2, "#195b71"), (27, 3, "#42d8e9")):
            box = QRectF(center.x()-radius+offset, center.y()-radius+offset,
                         2*(radius-offset), 2*(radius-offset))
            painter.setPen(QPen(QColor(color), width))
            painter.drawArc(box, int((self.phase+offset*5)*16), 245*16)
        painter.setPen(QPen(QColor("#35c4dc"), 2))
        for angle in range(0, 360, 12):
            a = math.radians(angle)
            painter.drawLine(int(center.x()+math.cos(a)*(radius+4)), int(center.y()+math.sin(a)*(radius+4)),
                             int(center.x()+math.cos(a)*(radius+9)), int(center.y()+math.sin(a)*(radius+9)))
        painter.setPen(QColor("#e4fbff"))
        painter.setFont(QFont("Segoe UI", 31, QFont.Bold))
        painter.drawText(self.rect(), Qt.AlignCenter, "REI")


class JarvisWindow(QMainWindow):
    camera_command = Signal(str)
    game_changed = Signal(object)
    presentation_command = Signal(str)
    local_command = Signal(str)

    def __init__(self, ai_assistant, character, *, open_settings=None, open_tasks=None, open_history=None):
        super().__init__()
        self.ai_assistant, self.character = ai_assistant, character
        self.open_settings = open_settings or (lambda: None)
        self.open_tasks = open_tasks or (lambda: None)
        self.open_history = open_history or (lambda: None)
        self.camera = None
        self.drag_outline = None
        self.workers = set()
        self.shutting_down = False
        import threading
        self._speech_lock = threading.Lock()
        QApplication.instance().installEventFilter(self)
        self.camera_command.connect(self.handle_camera_command)
        self.game_changed.connect(self.handle_game_change)
        self.presentation_command.connect(lambda mode: self.show_robot() if mode == "robot" else self.show_center())
        self.local_command.connect(self.handle_local_intent)
        self.build_interface()
        # Construct the confirmation bridge on the GUI thread before any worker uses it.
        from agent.confirmation_manager import get_confirmation_manager
        from agent.safety_checker import SafetyReport, DangerLevel
        manager = get_confirmation_manager()
        from html import escape
        set_confirmation_handler(lambda description: manager.request_confirmation(escape(description),
            SafetyReport(level=DangerLevel.DANGEROUS, summary="Bu işlem mevcut veriyi değiştirebilir veya dışarıya gönderebilir.")))
        from agent.rei_hub import start_services, get_hub
        QTimer.singleShot(0, start_services)
        QApplication.instance().aboutToQuit.connect(get_hub().close)

    def build_interface(self):
        from ui.hud_layout import build_hud
        build_hud(self)

    @staticmethod
    def card():
        card = QFrame()
        card.setObjectName("Card")
        layout = QVBoxLayout(card)
        layout.setContentsMargins(18, 18, 18, 18)
        layout.setSpacing(12)
        return card, layout

    def open_files(self):
        from PySide6.QtCore import QUrl
        from PySide6.QtGui import QDesktopServices
        QDesktopServices.openUrl(QUrl.fromLocalFile(str(Path.home())))

    @Slot(object)
    def handle_game_change(self, payload):
        if isinstance(payload, dict) and type(payload.get("enabled")) is bool:
            enabled = payload["enabled"]
            self.reactor.timer.setInterval(180 if enabled else 50)
            self.game_button.blockSignals(True)
            self.game_button.setChecked(enabled)
            self.game_button.blockSignals(False)
            if enabled:
                self.stop_camera()
                self.camera_status.setText("Oyun modu: kamera ve el kontrolü kapatıldı.")
                if not self.workers:
                    import threading
                    def unload_local():
                        try:
                            from ui.control_hub import unload_ollama
                            unload_ollama()
                        except Exception:
                            pass
                    threading.Thread(target=unload_local, name="REI-Game-Unload", daemon=True).start()
            elif not self.camera or not self.camera.isRunning():
                self.camera_status.setText("Kamera kapalı. İstediğinde Kamerayı aç ile başlat.")

    def toggle_game_mode(self, enabled):
        from core.VoiceCommand import enable_game_mode, disable_game_mode
        (enable_game_mode if enabled else disable_game_mode)()
        self.handle_game_change({"enabled": enabled})

    @Slot(str)
    def handle_camera_command(self, action):
        if action == "stop":
            self.stop_camera()
        elif action in {"open", "hands_on"}:
            self.show_center()
            if not self.camera or not self.camera.isRunning():
                self.toggle_camera()
            if action == "hands_on":
                self.gesture_enabled.setChecked(True)
        elif action == "hands_off":
            self.gesture_enabled.setChecked(False)

    def show_near(self, *args):
        self.show_center()

    def send(self):
        text = self.command.text().strip()
        if not text or self.workers:
            return
        if self.cowork_mode.isChecked():
            from ui.cowork_panel import start_cowork
            start_cowork(self, text)
            return
        from ui.quick_workflow_action import handle_quick_workflow
        if handle_quick_workflow(self, text):
            return
        from ui.shortcut_action import handle_shortcut_request
        if handle_shortcut_request(self, text):
            self.command.clear()
            return
        from rei.local_intents import local_intent
        intent = local_intent(text)
        if intent:
            self.command.clear()
            self.transcript.appendPlainText("Sen: " + text + "\n")
            self.handle_local_intent(intent)
            return
        from ui.text_interface import TextInterfaceThread
        self.command.clear()
        self.transcript.appendPlainText("Sen: " + text + "\n")
        self.send_button.setEnabled(False)
        self.reactor.active = True
        if self.character:
            self.character.thinking_signal.emit(True)
        self.badge.setText("●  Görev yürütülüyor")
        worker = TextInterfaceThread(self.ai_assistant, text)
        self.workers.add(worker)
        worker.response_ready.connect(self.receive_response)
        worker.progress_event.connect(lambda event, info: self.progress.setText("Görev durumu: " + event))
        worker.finished.connect(lambda: self.finished_command(worker))
        worker.start()

    @Slot(str)
    def receive_response(self, response):
        from rei.response_text import display_text
        response = display_text(response)
        self.transcript.appendPlainText("REI: " + response + "\n")
        if not self.read_responses.isChecked() or not response.strip():
            return
        import threading
        def speak():
            with self._speech_lock:
                if self.shutting_down:
                    return
                try:
                    from core.VoiceCommand import text_to_speech
                    text_to_speech(response)
                except Exception:
                    import logging
                    logging.exception('Yanıt sesli okunamadı')
        threading.Thread(target=speak, daemon=True, name='REI-ResponseSpeech').start()

    def finished_command(self, worker):
        self.workers.discard(worker)
        self.send_button.setEnabled(True)
        self.reactor.active = False
        if self.character:
            self.character.thinking_signal.emit(False)
        self.badge.setText("●  Komut bekleniyor")
        self.progress.setText("Görev yanıtı alındı")
        worker.deleteLater()

    def cancel_current(self):
        from ui.cowork_panel import stop_cowork
        stop_cowork(self)
        try:
            from core.VoiceCommand import _state, stop_speaking
            from commands.ai_command import AICommand
            for command in getattr(_state.command_registry, "commands", []):
                if isinstance(command, AICommand):
                    command.cancel_current_response()
            from agent.agent_orchestrator import get_orchestrator
            get_orchestrator().interrupt()
            stop_speaking()
            self.progress.setText("Görevi durdurma isteği iletildi")
        except Exception:
            self.progress.setText("Çalışan görev bulunamadı")

    def toggle_camera(self):
        if self.camera and self.camera.isRunning():
            self.stop_camera()
            return
        from ui.hand_camera import HandCamera
        self.camera = HandCamera(self.camera_index.value())
        self.camera.control_enabled = self.gesture_enabled.isChecked()
        self.camera.controller.smoothing = self.smoothing.value() / 100
        self.apply_gesture_toggles()
        self.apply_presence_toggles()
        self.camera.presence.connect(self.show_presence)
        self.camera.frame_ready.connect(self.show_camera_frame)
        self.camera.status.connect(self.camera_status.setText)
        self.camera.tracking.connect(self.hand_status.setText)
        self.camera.window_outline.connect(self.show_drag_outline)
        self.camera.finished.connect(self.camera_finished)
        self.camera.begin()
        self.camera_button.setText("Kamerayı kapat")

    def show_drag_outline(self, rect):
        if rect is not None and self.drag_outline is None:
            from ui.window_outline import WindowOutline
            self.drag_outline = WindowOutline()
        if self.drag_outline:
            self.drag_outline.show_rect(rect)

    def show_camera_frame(self, image):
        self.preview.setPixmap(QPixmap.fromImage(image).scaled(self.preview.size(), Qt.KeepAspectRatio, Qt.SmoothTransformation))

    def set_gesture_control(self, enabled):
        if self.camera:
            self.camera.control_enabled = enabled

    def apply_gesture_toggles(self):
        if self.camera:
            self.camera.controller.enabled_gestures = {key for key, box in self.gesture_toggles.items() if box.isChecked()}

    def apply_presence_toggles(self):
        toggles = getattr(self, "presence_toggles", {})
        if not toggles:
            return
        focus = toggles["focus"].isChecked()
        self.focus_status.setVisible(focus)
        if not focus:
            self.focus_status.setText("Odak modu kapalı")
        if getattr(self, "camera", None):
            self.camera.face_enabled = toggles["face"].isChecked()
            self.camera.body_enabled = toggles["body"].isChecked()
            self.camera.focus_enabled = focus

    def show_presence(self, info):
        try:
            from agent.rei_hub import connection_module
            connection_module("rei_companion_bridge").set_presence(info)
        except Exception:
            pass
        if not info:
            self.presence_status.setText("Yüz/vücut takibi kapalı.")
            return
        self.presence_status.setText(chr(10).join(info.get("lines", [])))
        focus = info.get("focus")
        if focus:
            minutes, seconds = divmod(focus["focused_seconds"], 60)
            self.focus_status.setText(f"{focus['label']} • {minutes:02d}:{seconds:02d} odak • %{focus['score']} • "
                                      f"{focus['distractions']} dağılma")
        if info.get("alert"):
            self.progress.setText(info["alert"])

    def set_smoothing(self, value):
        if self.camera:
            self.camera.controller.smoothing = value / 100

    def stop_camera(self):
        if self.camera:
            self.camera.stop()
        self.gesture_enabled.setChecked(False)
        self.camera_button.setText("Kamerayı aç")

    def camera_finished(self):
        self.preview.clear()
        self.preview.setText("Kamera kapalı")
        self.camera_button.setText("Kamerayı aç")
        self.gesture_enabled.setChecked(False)
        self.hand_status.setText("El kontrolü kapalı")
        if hasattr(self, "presence_status"):
            self.presence_status.setText("Kamera açıkken seçtiğin takip burada görünür.")

    def handle_local_intent(self, intent):
        actions = {"camera_open": lambda: self.handle_camera_command("open"),
                   "camera_stop": self.stop_camera,
                   "hands_on": lambda: self.handle_camera_command("hands_on"),
                   "hands_off": lambda: self.handle_camera_command("hands_off"),
                   "robot": self.show_robot, "jarvis": self.show_center,
                   "settings": self.open_settings, "files": self.open_files,
                   "history": self.open_history, "tasks": self.open_tasks,
                   "game_on": lambda: self.toggle_game_mode(True),
                   "game_off": lambda: self.toggle_game_mode(False)}
        try:
            if intent in ("notepad", "calculator"):
                import subprocess
                executable = Path(os.environ["WINDIR"]) / "System32" / ("notepad.exe" if intent == "notepad" else "calc.exe")
                subprocess.Popen([str(executable)], shell=False)
            else:
                actions[intent]()
            message = "İstek yerel olarak işlendi. Kamera için gerçek durum sağdaki panelde gösterilir." if intent.startswith(("camera", "hands")) else "Yerel komut işlendi."
            self.transcript.appendPlainText("REI: " + message + "\n")
        except Exception as error:
            self.transcript.appendPlainText("REI: Yerel komut uygulanamadı: " + str(error) + "\n")

    def show_robot(self):
        self.hide()
        if self.character:
            self.character.show()
        ConfigManager.set_value("presentation_mode", "robot")

    def open_control_hub(self):
        from ui.control_hub import ControlHub
        if not hasattr(self, "control_hub"):
            self.control_hub = ControlHub(self)
        self.control_hub.show()
        self.control_hub.raise_()

    def show_center(self):
        if self.character:
            self.character.hide()
        self.show()
        self.raise_()
        self.activateWindow()
        ConfigManager.set_value("presentation_mode", "jarvis")

    def eventFilter(self, watched, event):
        # Qt sends Quit before closing top-level windows. Accept those closes;
        # a normal title-bar close still switches to the desktop robot.
        if watched is QApplication.instance() and event.type() == QEvent.Quit:
            self.shutting_down = True
        return super().eventFilter(watched, event)

    def closeEvent(self, event):
        if not self.shutting_down:
            event.ignore()
            self.show_robot()
        else:
            event.accept()

    def cleanup(self):
        self.shutting_down = True
        if self.drag_outline:
            self.drag_outline.close()
            self.drag_outline = None
        self.reactor.timer.stop()
        self._hud_timer.stop()
        self.stop_camera()
        set_full_access(False)
        if self.workers:
            self.cancel_current()
        for worker in list(self.workers):
            worker.requestInterruption()
            worker.wait(5000)
        self.close()
