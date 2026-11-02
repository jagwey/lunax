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

    def __init__(self, ai_assistant, character, *, open_settings=None, open_tasks=None, open_history=None):
        super().__init__()
        self.ai_assistant, self.character = ai_assistant, character
        self.open_settings = open_settings or (lambda: None)
        self.open_tasks = open_tasks or (lambda: None)
        self.open_history = open_history or (lambda: None)
        self.camera = None
        self.workers = set()
        self.shutting_down = False
        QApplication.instance().installEventFilter(self)
        self.camera_command.connect(self.handle_camera_command)
        self.game_changed.connect(self.handle_game_change)
        self.presentation_command.connect(lambda mode: self.show_robot() if mode == "robot" else self.show_center())
        self.setWindowTitle("REI • Kişisel Asistan")
        self.resize(1180, 790)
        self.setMinimumSize(960, 680)
        self.setStyleSheet(DARK_STYLE)
        central = QWidget()
        central.setObjectName("CommandCenter")
        self.setCentralWidget(central)
        layout = QVBoxLayout(central)
        layout.setContentsMargins(24, 22, 24, 22)
        layout.setSpacing(16)
        header = QHBoxLayout()
        title = QLabel("REI  /  Kişisel Asistan")
        title.setObjectName("Title")
        header.addWidget(title)
        header.addStretch()
        self.badge = QLabel("●  Komut bekleniyor")
        self.badge.setStyleSheet("color:#46d7c3")
        header.addWidget(self.badge)
        game = QPushButton("Oyun modu")
        game.setCheckable(True)
        game.toggled.connect(self.toggle_game_mode)
        header.addWidget(game)
        robot = QPushButton("Robot görünümü")
        robot.clicked.connect(self.show_robot)
        header.addWidget(robot)
        settings = QPushButton("Ayarlar")
        settings.clicked.connect(self.open_settings)
        header.addWidget(settings)
        layout.addLayout(header)
        columns = QHBoxLayout()
        columns.setSpacing(16)
        layout.addLayout(columns, 1)
        left, left_layout = self.card()
        left.setMaximumWidth(310)
        self.reactor = Reactor()
        left_layout.addWidget(self.reactor)
        sub = QLabel("Kontrol sende.")
        sub.setAlignment(Qt.AlignCenter)
        sub.setStyleSheet("font-size:20px;font-weight:600;color:#d8f6ff")
        left_layout.addWidget(sub)
        model = QLabel(f"Model: {ConfigManager.get('llm_provider', 'ollama')}\n{ConfigManager.get('llm_model', 'qwen3:14b')}")
        model.setWordWrap(True)
        model.setObjectName("Muted")
        left_layout.addWidget(model)
        for label, callback in (("Dosyalarımı aç", self.open_files), ("Zamanlanmış görevler", self.open_tasks),
                                ("Görev geçmişi", self.open_history)):
            button = QPushButton(label)
            button.clicked.connect(callback)
            left_layout.addWidget(button)
        self.full_access = QCheckBox("Tam bilgisayar erişimi")
        self.full_access.setToolTip("Bu oturumda Windows hesabının erişebildiği dosya ve uygulama araçlarını açar. Geri alınamaz işlemler ayrıca onay ister.")
        self.full_access.toggled.connect(set_full_access)
        left_layout.addWidget(self.full_access)
        note = QLabel("Dosyalar • Uygulamalar • Ekran\nWindows hesabının izinleri geçerlidir.")
        note.setObjectName("Muted")
        note.setWordWrap(True)
        left_layout.addWidget(note)
        left_layout.addStretch()
        left_layout.addWidget(QLabel(f"REI {__version__}"))
        columns.addWidget(left)
        center, center_layout = self.card()
        center_layout.addWidget(QLabel("KOMUT MERKEZİ"))
        self.transcript = QPlainTextEdit()
        self.transcript.setReadOnly(True)
        self.transcript.setPlaceholderText("REI ile Türkçe konuş.\n\nÖrnek: Açık uygulamalarımı göster.\nÖrnek: Belgeler klasörümdeki dosyaları listele.\n\nBaşlamak için Ayarlar'dan yerel modelini veya API sağlayıcını bağla.")
        center_layout.addWidget(self.transcript, 1)
        self.progress = QLabel("Zekâ servisi: bağlantı henüz doğrulanmadı")
        self.progress.setObjectName("Muted")
        self.progress.setWordWrap(True)
        center_layout.addWidget(self.progress)
        input_row = QHBoxLayout()
        self.command = QLineEdit()
        self.command.setPlaceholderText("REI, ne yapmanı istediğimi yazıyorum…")
        self.command.returnPressed.connect(self.send)
        input_row.addWidget(self.command, 1)
        self.send_button = QPushButton("Gönder")
        self.send_button.setObjectName("Primary")
        self.send_button.clicked.connect(self.send)
        input_row.addWidget(self.send_button)
        cancel = QPushButton("Durdur")
        cancel.clicked.connect(self.cancel_current)
        input_row.addWidget(cancel)
        center_layout.addLayout(input_row)
        columns.addWidget(center, 1)
        right, right_layout = self.card()
        right_layout.setSizeConstraint(QLayout.SetMinimumSize)
        right_layout.addWidget(QLabel("KAMERA VE EL KONTROLÜ"))
        self.preview = QLabel("Kamera kapalı\n\nGörüntü kaydedilmez veya yüklenmez.")
        self.preview.setAlignment(Qt.AlignCenter)
        self.preview.setMinimumSize(280, 215)
        self.preview.setStyleSheet("background:#091322;border:1px dashed #31546c;border-radius:10px;color:#7896b2")
        right_layout.addWidget(self.preview)
        camera_row = QHBoxLayout()
        camera_row.addWidget(QLabel("Kamera"))
        self.camera_index = QSpinBox()
        self.camera_index.setRange(0, 5)
        camera_row.addWidget(self.camera_index)
        self.camera_button = QPushButton("Kamerayı aç")
        self.camera_button.clicked.connect(self.toggle_camera)
        camera_row.addWidget(self.camera_button)
        right_layout.addLayout(camera_row)
        self.gesture_enabled = QCheckBox("El hareketleriyle fareyi kontrol et")
        self.gesture_enabled.toggled.connect(self.set_gesture_control)
        right_layout.addWidget(self.gesture_enabled)
        right_layout.addWidget(QLabel("İmleç tepkisi"))
        self.smoothing = QSlider(Qt.Horizontal)
        self.smoothing.setRange(10, 65)
        self.smoothing.setValue(30)
        self.smoothing.valueChanged.connect(self.set_smoothing)
        right_layout.addWidget(self.smoothing)
        self.camera_status = QLabel("Kamera isteğinle açılır. F8: acil durdur.")
        self.camera_status.setObjectName("Muted")
        self.camera_status.setWordWrap(True)
        right_layout.addWidget(self.camera_status)
        self.hand_status = QLabel("El kontrolü kapalı")
        self.hand_status.setObjectName("Muted")
        right_layout.addWidget(self.hand_status)
        guide = QLabel("İşaret parmağı: imleç\nBaşparmak + işaret: sol tık\nKıstırıp tut: sürükle\nİki hızlı kıstırma: çift tık\nBaşparmak + orta: sağ tık\nİki parmak: kaydır\nAçık avuç tut: duraklat\nYumruk tut: devam et\nF8: kamera ve kontrolü kapat")
        guide.setWordWrap(True)
        guide.setObjectName("Muted")
        right_layout.addWidget(guide)
        stop = QPushButton("Kamera ve el kontrolünü durdur")
        stop.setObjectName("Danger")
        stop.clicked.connect(self.stop_camera)
        right_layout.addWidget(stop)
        right_layout.addStretch()
        self.camera_scroll = QScrollArea()
        self.camera_scroll.setWidgetResizable(True)
        self.camera_scroll.setHorizontalScrollBarPolicy(Qt.ScrollBarAlwaysOff)
        self.camera_scroll.setMinimumWidth(336)
        self.camera_scroll.setMaximumWidth(360)
        self.camera_scroll.setStyleSheet("QScrollArea {background:transparent;border:0;} QScrollBar:vertical {width:12px;background:#101c2d;} QScrollBar::handle:vertical {background:#294763;min-height:25px;border-radius:5px;}")
        self.camera_scroll.setWidget(right)
        columns.addWidget(self.camera_scroll)
        footer = QLabel("Görünümünü değiştir; görevlerin devam etsin.  •  Kamera varsayılan kapalıdır.  •  Oyun modunda kamera durdurulur.")
        footer.setObjectName("Muted")
        layout.addWidget(footer)
        # Construct the confirmation bridge on the GUI thread before any worker uses it.
        from agent.confirmation_manager import get_confirmation_manager
        from agent.safety_checker import SafetyReport, DangerLevel
        manager = get_confirmation_manager()
        from html import escape
        set_confirmation_handler(lambda description: manager.request_confirmation(escape(description),
            SafetyReport(level=DangerLevel.DANGEROUS, summary="Bu işlem mevcut veriyi değiştirebilir veya dışarıya gönderebilir.")))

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
        if isinstance(payload, dict) and payload.get("enabled") is True:
            self.stop_camera()
            self.camera_status.setText("Oyun modu: kamera ve el kontrolü kapatıldı.")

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
        self.badge.setText("●  Görev yürütülüyor")
        worker = TextInterfaceThread(self.ai_assistant, text)
        self.workers.add(worker)
        worker.response_ready.connect(lambda response: self.transcript.appendPlainText("REI: " + response + "\n"))
        worker.progress_event.connect(lambda event, info: self.progress.setText("Görev durumu: " + event))
        worker.finished.connect(lambda: self.finished_command(worker))
        worker.start()

    def finished_command(self, worker):
        self.workers.discard(worker)
        self.send_button.setEnabled(True)
        self.reactor.active = False
        self.badge.setText("●  Komut bekleniyor")
        self.progress.setText("Görev yanıtı alındı")
        worker.deleteLater()

    def cancel_current(self):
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
        self.camera.frame_ready.connect(self.show_camera_frame)
        self.camera.status.connect(self.camera_status.setText)
        self.camera.tracking.connect(self.hand_status.setText)
        self.camera.finished.connect(self.camera_finished)
        self.camera.begin()
        self.camera_button.setText("Kamerayı kapat")

    def show_camera_frame(self, image):
        self.preview.setPixmap(QPixmap.fromImage(image).scaled(self.preview.size(), Qt.KeepAspectRatio, Qt.SmoothTransformation))

    def set_gesture_control(self, enabled):
        if self.camera:
            self.camera.control_enabled = enabled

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
        self.reactor.timer.stop()
        self.stop_camera()
        set_full_access(False)
        if self.workers:
            self.cancel_current()
        for worker in list(self.workers):
            worker.requestInterruption()
            worker.wait(5000)
        self.close()
