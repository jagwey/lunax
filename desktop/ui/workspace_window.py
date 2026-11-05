"""REI 2 workspace: presentation over the existing desktop runtime."""
from pathlib import Path
from types import SimpleNamespace
from datetime import datetime

from PySide6.QtCore import Qt, QTimer, Signal
from PySide6.QtWidgets import (QWidget, QVBoxLayout, QHBoxLayout, QLabel, QPushButton,
    QListWidget, QListWidgetItem, QStackedWidget, QPlainTextEdit, QLineEdit, QSplitter,
    QCheckBox, QComboBox, QFileDialog, QMessageBox, QSlider, QSpinBox, QScrollArea)

from core.config_manager import ConfigManager
from rei.agent_jobs import redact
from rei.computer_access import full_access_enabled, set_full_access
from ui.jarvis_window import JarvisWindow
from ui.workspace_controller import WorkspaceController

STYLE = """
QMainWindow,QWidget {background:#1b1d21;color:#e4e6eb;font-family:'Segoe UI';font-size:13px;}
QWidget#Sidebar {background:#16181c;} QLabel {background:transparent;}
QLabel#Title {font-size:23px;font-weight:600;} QLabel#Muted {color:#959ca8;}
QListWidget {background:#16181c;border:0;border-radius:8px;padding:5px;outline:0;}
QListWidget::item {padding:11px 9px;border-radius:6px;}
QListWidget::item:selected {background:#26383e;color:#7bd3df;}
QPushButton {background:#292d34;border:1px solid #3a4049;border-radius:7px;padding:9px 13px;}
QPushButton:hover {background:#353b44;border-color:#64838c;}
QPushButton#Primary {background:#286875;border-color:#4293a1;color:white;}
QPushButton:disabled {color:#707782;background:#24272c;}
QPlainTextEdit,QLineEdit,QComboBox,QSpinBox {background:#22252b;border:1px solid #3b414b;
border-radius:7px;padding:9px;selection-background-color:#285d68;}
QPlainTextEdit:focus,QLineEdit:focus {border-color:#58a9b7;}
QScrollArea {border:0;} QSplitter::handle {background:#343943;width:1px;}
QScrollBar:vertical {width:8px;background:#1b1d21;}
QScrollBar::handle:vertical {background:#464d57;min-height:30px;border-radius:4px;}
QCheckBox {spacing:8px;} QSlider::groove:horizontal {height:4px;background:#414853;}
QSlider::handle:horizontal {width:14px;background:#73c4d2;margin:-5px 0;border-radius:6px;}
"""

STATE_TEXT = {"queued": "Sırada", "planning": "Hazırlanıyor", "running": "Çalışıyor",
    "waiting_approval": "Onay bekliyor", "paused": "Duraklatıldı", "completed": "Yanıt alındı",
    "failed": "Başarısız / doğrulanamadı", "cancelled": "İptal edildi", "interrupted": "Kesildi"}
EVENT_TEXT = {"started": "Sohbet işçisi başladı", "plan_ready": "Plan alındı", "step_start": "Adım başladı",
    "step_done": "Adım sonucu alındı",
    "step_complete": "Adım sonucu alındı", "step_completed": "Adım sonucu alındı",
    "verify_start": "Sonuç kontrol ediliyor", "achieved": "Ajan hedefe ulaşıldığını bildirdi",
    "not_achieved": "Hedef doğrulanamadı", "backend_error": "İşçi hata bildirdi",
    "tool_result": "Araç sonucu alındı", "waiting_approval": "İşlem onayı bekleniyor",
    "approval_resolved": "İşlem onayı yanıtlandı", "response_finished": "Yanıt işçisi sonlandı",
    "cancel_requested": "İptal istendi; işçinin durması bekleniyor"}


class WorkspaceWindow(JarvisWindow):
    approval_event = Signal(str)

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.approval_event.connect(self._approval_changed)
        from agent.confirmation_manager import get_confirmation_manager
        manager = get_confirmation_manager()
        manager._bridge.approval_status.connect(self.approval_event.emit)

    def build_interface(self):
        from agent.rei_hub import get_hub
        self.hub = get_hub()
        self.controller = WorkspaceController(self.ai_assistant, self.hub,
            self.hub.root / "workspace.sqlite", self)
        self.selected_task = None
        self.responses, self.streams, self.live_events = {}, {}, {}
        self.setWindowTitle("REI 2.0 · Çalışma alanı")
        self.setMinimumSize(980, 650)
        self.resize(1360, 850)
        self.setStyleSheet(STYLE)
        root = QWidget()
        self.setCentralWidget(root)
        outer = QHBoxLayout(root)
        outer.setContentsMargins(0, 0, 0, 0)
        sidebar = QWidget()
        sidebar.setObjectName("Sidebar")
        sidebar.setFixedWidth(210)
        side = QVBoxLayout(sidebar)
        brand = QLabel("REI  /  workspace")
        brand.setObjectName("Title")
        side.addWidget(brand)
        self.navigation = QListWidget()
        self.navigation.setFixedHeight(365)
        self.navigation.addItems(["Chat · Sohbet", "Agents · Ajanlar", "Tasks · Görevler",
            "Computer Control", "Hand Control", "Robot Studio", "Models · Modeller",
            "Memory · Hafıza", "Settings · Ayarlar"])
        side.addWidget(self.navigation)
        side.addWidget(self.label("PROJELER"))
        self.sidebar_project = QComboBox()
        self.sidebar_project.addItems(ConfigManager.get("rei_agent_projects", []))
        self.sidebar_project.currentTextChanged.connect(lambda value: self.agent_project.setCurrentText(value))
        side.addWidget(self.sidebar_project)
        side.addWidget(self.label("SOHBETLER VE GÖREVLER"))
        self.recent = QListWidget()
        self.recent.itemClicked.connect(self.select_recent)
        side.addWidget(self.recent, 1)
        side.addWidget(self.label("Ayarlar ve hesap anahtarları\nmevcut güvenli depoda korunur."))
        outer.addWidget(sidebar)
        center = QVBoxLayout()
        center.setContentsMargins(20, 16, 20, 16)
        outer.addLayout(center, 1)
        header = QHBoxLayout()
        self.heading = QLabel("Chat · Sohbet")
        self.heading.setObjectName("Title")
        header.addWidget(self.heading, 1)
        self.badge = self.label("Hazır")
        header.addWidget(self.badge)
        self.game_button = QPushButton("Oyun modu")
        self.game_button.setCheckable(True)
        self.game_button.toggled.connect(self.toggle_game_mode)
        header.addWidget(self.game_button)
        self.button(header, "Acil durdur", self.emergency)
        center.addLayout(header)
        self.pages = QStackedWidget()
        center.addWidget(self.pages, 1)
        self.chat_page()
        self.agents_page()
        self.tasks_page()
        self.computer_page()
        self.hand_page()
        self.robot_page()
        self.models_page()
        self.memory_page()
        self.settings_page()
        self.navigation.currentRowChanged.connect(self.navigate)
        self.navigation.setCurrentRow(0)
        self.progress = self.label("Gerçek görev olayları sağ panelde görünür. Yüzde ilerleme tahmin edilmez.")
        center.addWidget(self.progress)
        # Compatibility ports for existing camera/game/local-intent methods. No HUD animation.
        self.reactor = SimpleNamespace(timer=QTimer(self), active=False)
        self._hud_timer = QTimer(self)
        self.controller.changed.connect(self.refresh_tasks)
        self.controller.message.connect(self.on_message)
        self.controller.chunk.connect(self.on_chunk)
        self.controller.activity.connect(self.on_activity)
        self.controller.error.connect(self.progress.setText)
        self.refresh_tasks()

    @staticmethod
    def label(text):
        label = QLabel(text)
        label.setObjectName("Muted")
        label.setWordWrap(True)
        return label

    @staticmethod
    def button(layout, text, callback):
        button = QPushButton(text)
        button.clicked.connect(callback)
        layout.addWidget(button)
        return button

    def page(self):
        page = QWidget()
        layout = QVBoxLayout(page)
        layout.setContentsMargins(0, 12, 0, 0)
        scroll = QScrollArea()
        scroll.setWidgetResizable(True)
        scroll.setWidget(page)
        self.pages.addWidget(scroll)
        return layout

    def chat_page(self):
        box = self.page()
        split = QSplitter()
        chat = QWidget()
        chat_box = QVBoxLayout(chat)
        chat_box.setContentsMargins(0, 0, 10, 0)
        self.transcript = QPlainTextEdit()
        self.transcript.setReadOnly(True)
        self.transcript.document().setMaximumBlockCount(1200)
        self.transcript.setPlaceholderText("REI ile çalışmaya başla. Model ve hesap ayarların korunur.\n"
            "Sohbet içeriği bu ekranda oturum boyunca tutulur; görev geçmişine yalnızca durum kaydedilir.")
        chat_box.addWidget(self.transcript, 1)
        self.streaming = QPlainTextEdit()
        self.streaming.setReadOnly(True)
        self.streaming.setMaximumHeight(120)
        self.streaming.setPlaceholderText("Canlı yanıt burada görünür.")
        chat_box.addWidget(self.streaming)
        self.read_responses = QCheckBox("Yanıtları sesli oku")
        self.read_responses.setChecked(ConfigManager.get("tts_read_responses", True) is True)
        self.read_responses.toggled.connect(lambda value: ConfigManager.set_value("tts_read_responses", value))
        chat_box.addWidget(self.read_responses)
        row = QHBoxLayout()
        self.command = QLineEdit()
        self.command.setPlaceholderText("Görevini veya sorunu yaz…")
        self.command.returnPressed.connect(self.send)
        row.addWidget(self.command, 1)
        self.send_button = self.button(row, "Gönder", self.send)
        self.send_button.setObjectName("Primary")
        self.button(row, "İptal", self.cancel_current)
        chat_box.addLayout(row)
        split.addWidget(chat)
        activity = QWidget()
        activity_box = QVBoxLayout(activity)
        activity_box.addWidget(QLabel("Araçlar ve görev adımları"))
        self.events_view = QPlainTextEdit()
        self.events_view.setReadOnly(True)
        activity_box.addWidget(self.events_view)
        activity_box.addWidget(self.label("Tamamlanan yanıt, dış işlemlerin doğrulandığı anlamına gelmez."))
        split.addWidget(activity)
        split.setSizes([760, 300])
        box.addWidget(split)

    def agents_page(self):
        box = self.page()
        box.addWidget(self.label("Coding Agent · mevcut CLI oturumları. Diğer roller sonraki aşamada.\n"
            "Düzenleme Codex/Claude için ayrı çalışma alanındadır; otomatik birleştirme yapılmaz."))
        self.agent_provider = QComboBox()
        for key, label in (("codex", "Codex"), ("claude", "Claude Code"), ("cursor", "Cursor"), ("opencode", "OpenCode")):
            self.agent_provider.addItem(label, key)
        box.addWidget(self.agent_provider)
        self.agent_project = QComboBox()
        self.agent_project.addItems(ConfigManager.get("rei_agent_projects", []))
        box.addWidget(self.agent_project)
        self.button(box, "Proje klasörü ekle", self.add_project)
        self.agent_mode = QComboBox()
        self.agent_mode.addItem("İncele / öneri", "review")
        self.agent_mode.addItem("Ayrı çalışma alanında düzenle · Codex / Claude", "edit")
        box.addWidget(self.agent_mode)
        self.agent_prompt = QPlainTextEdit()
        self.agent_prompt.setPlaceholderText("Seçilen projede yapılacak gerçek görevi yaz…")
        box.addWidget(self.agent_prompt, 1)
        row = QHBoxLayout()
        self.button(row, "Görevi başlat", self.start_agent)
        self.button(row, "CLI program yolları ve bağlantılar", self.open_control_hub)
        self.button(row, "Görevleri göster", lambda: self.navigation.setCurrentRow(2))
        box.addLayout(row)

    def tasks_page(self):
        box = self.page()
        self.tasks = QListWidget()
        self.tasks.itemClicked.connect(self.select_task)
        box.addWidget(self.tasks, 1)
        self.task_detail = QPlainTextEdit()
        self.task_detail.setReadOnly(True)
        box.addWidget(self.task_detail, 2)
        row = QHBoxLayout()
        self.button(row, "Seçili görevi iptal et", lambda: self.controller.cancel(self.selected_task))
        pause = self.button(row, "Duraklat · sonraki aşama", lambda: None)
        pause.setEnabled(False)
        pause.setToolTip("Mevcut CLI süreçleri güvenilir duraklatma sunmuyor; iptal kullanılabilir.")
        box.addLayout(row)

    def computer_page(self):
        box = self.page()
        self.full_access = QCheckBox("Bu oturumda bilgisayar erişimine izin ver")
        self.full_access.setChecked(full_access_enabled())
        self.full_access.toggled.connect(set_full_access)
        box.addWidget(self.full_access)
        box.addWidget(self.label("SAFE / MONITOR / ASK / BLOCK kuralları korunur. "
            "Silme, gönderme ve diğer riskli işlemler somut onay ister.\n"
            "UI Automation ve ayrı profilli Brave araçları sohbet ajanı tarafından kullanılabilir."))
        self.button(box, "Mevcut bilgisayar / tarayıcı ayarları", self.open_control_hub)
        box.addStretch()

    def hand_page(self):
        box = self.page()
        box.addWidget(self.label("Mevcut MediaPipe/OpenCV motoru. Gelişmiş kalibrasyon ve One Euro optimizasyonu Faz 3 kapsamındadır."))
        self.preview = QLabel("Kamera kapalı")
        self.preview.setAlignment(Qt.AlignCenter)
        self.preview.setMinimumSize(420, 240)
        box.addWidget(self.preview, 1)
        row = QHBoxLayout()
        self.camera_index = QSpinBox()
        self.camera_index.setRange(0, 5)
        row.addWidget(self.camera_index)
        self.camera_button = self.button(row, "Kamerayı aç", self.toggle_camera)
        box.addLayout(row)
        self.gesture_enabled = QCheckBox("El hareketleriyle fareyi kontrol et")
        self.gesture_enabled.toggled.connect(self.set_gesture_control)
        box.addWidget(self.gesture_enabled)
        self.smoothing = QSlider(Qt.Horizontal)
        self.smoothing.setRange(10, 65)
        self.smoothing.setValue(30)
        self.smoothing.valueChanged.connect(self.set_smoothing)
        box.addWidget(self.smoothing)
        self.gesture_toggles = {}
        for key, text in (("double_v", "Çift tık V"), ("double_pinch", "Çift çimdik"), ("right_click", "Sağ tık"),
                          ("window", "Pencere taşıma"), ("scroll", "Kaydırma"), ("combo", "İki el")):
            toggle = QCheckBox(text)
            toggle.setChecked(ConfigManager.get("hand_gesture_" + key, True) is True)
            toggle.toggled.connect(self.apply_gesture_toggles)
            self.gesture_toggles[key] = toggle
            box.addWidget(toggle)
        self.camera_status, self.hand_status = self.label("Kamera kapalı"), self.label("El kontrolü kapalı")
        box.addWidget(self.camera_status)
        box.addWidget(self.hand_status)

    def robot_page(self):
        box = self.page()
        box.addWidget(self.label("Robot Studio · Faz 4\nSeri port sürücüsü yüklenmedi; fiziksel hareket aracı henüz eklenmedi.\n"
            "Planlanan sınır: isteğe bağlı JSON komut kimliği / ACK / zaman aşımı / acil durdurma.\n"
            "Mevcut masaüstü karakterini ayrı pencerede kullanabilirsin."))
        self.button(box, "Masaüstü karakterini göster", self.show_robot)
        box.addStretch()

    def models_page(self):
        box = self.page()
        self.model_label = self.label("")
        box.addWidget(self.model_label)
        box.addWidget(self.label("Bağlantı durumu ilk gerçek istekte belirlenir. Ölçülmeyen GPU/RAM veya fiyat gösterilmez.\n"
            "Yeni ücretli sağlayıcıya otomatik geçiş eklenmedi; mevcut yönlendirme ayarların korunur."))
        self.button(box, "Model / ses ayarları", self.open_settings)
        self.button(box, "Gerçek kullanım sayacı ve kaynak ölçümleri", self.open_control_hub)
        box.addStretch()

    def memory_page(self):
        box = self.page()
        box.addWidget(self.label("Mevcut hafıza motoru kullanılır. Yeni bir hafıza veritabanına geçiş yapılmaz."))
        self.button(box, "Hafızayı aç", self.open_memory)
        box.addStretch()

    def settings_page(self):
        box = self.page()
        self.button(box, "Ayarlar · Türkçe / English / model / ses", self.open_settings)
        self.button(box, "Hesap, telefon ve CLI bağlantıları", self.open_control_hub)
        self.button(box, "Zamanlanmış görevler", self.open_tasks)
        self.button(box, "Önceki görev geçmişi", self.open_history)
        box.addWidget(self.label("Mevcut ayar dosyaları ve kimlik bilgileri dönüştürülmez. Kamera ve oturum erişimi kapalı başlar."))
        box.addStretch()

    def navigate(self, index):
        self.pages.setCurrentIndex(index)
        self.heading.setText(self.navigation.item(index).text())
        if index == 6:
            self.model_label.setText("Sağlayıcı: " + str(ConfigManager.get("llm_provider", "yapılandırılmadı")) +
                "\nModel: " + str(ConfigManager.get("llm_model", "yapılandırılmadı")) + "\nBağlantı: henüz sınanmadı")

    def send(self):
        text = self.command.text().strip()
        if not text or self.controller.active or self.controller.chat_cancel_pending:
            return
        from rei.local_intents import local_intent
        intent = local_intent(text)
        self.transcript.appendPlainText("Sen: " + text + "\n")
        self.command.clear()
        if intent:
            self.handle_local_intent(intent)
            return
        identity = self.controller.send(text)
        if identity:
            self.selected_task = identity
            self.send_button.setEnabled(False)
            self.streaming.clear()
            self.events_view.clear()
            self.badge.setText("Çalışıyor")

    def on_chunk(self, identity, value):
        self.streams[identity] = (self.streams.get(identity, "") + value)[-24000:]
        self.streaming.setPlainText(self.streams[identity])

    def on_message(self, identity, text):
        self.responses[identity] = text[-24000:]
        self.streaming.clear()
        self.receive_response(text)

    def on_activity(self, identity, kind, data):
        line = EVENT_TEXT.get(kind, kind)
        if kind == "tool_result":
            line += " · " + str(data.get("tool", ""))[:80]
        if kind == "plan_ready":
            line += " · " + str(len(data.get("steps", []))) + " adım"
            for step in data.get("steps", [])[:30]:
                if isinstance(step, dict):
                    line += "\n  " + str(step.get("step_id", "")) + ". " + redact(str(step.get("description_kr", "")))[:240]
        if kind == "step_start":
            line += " · " + str(data.get("step_id", "")) + " · " + redact(str(data.get("desc", "")))[:240]
        if kind == "step_done":
            line += " · " + str(data.get("step_id", "")) + (" · başarılı" if data.get("success") is True else " · başarısız")
        self.live_events.setdefault(identity, []).append(line)
        self.live_events[identity] = self.live_events[identity][-200:]
        if identity == self.controller.active or identity == self.selected_task:
            self.events_view.setPlainText("\n".join(self.live_events[identity]))
        self.progress.setText(line)
        self.show_task_detail()

    def refresh_tasks(self):
        self.workers = {self.controller.worker} if self.controller.worker else set()
        self.send_button.setEnabled(not (self.controller.active or self.controller.chat_cancel_pending))
        self.badge.setText("İptal tamamlanıyor" if self.controller.chat_cancel_pending else
                           "Çalışıyor" if self.controller.active else "Hazır")
        rows = self.controller.history.list()
        retained = {row["id"] for row in rows}
        for cache in (self.responses, self.streams, self.live_events):
            for identity in set(cache) - retained:
                del cache[identity]
        for widget, limit in ((self.tasks, 220), (self.recent, 12)):
            widget.clear()
            for row in rows[:limit]:
                when = datetime.fromtimestamp(row["created"]).strftime("%d.%m %H:%M")
                item = QListWidgetItem(f'{row["kind"]} · {STATE_TEXT.get(row["state"], row["state"])}\n{when} · {row["id"][:8]}')
                item.setData(Qt.UserRole, row["id"])
                widget.addItem(item)
                if row["id"] == self.selected_task:
                    widget.setCurrentItem(item)
        self.show_task_detail()

    def select_recent(self, item):
        self.select_task(item)
        self.navigation.setCurrentRow(2)

    def select_task(self, item):
        self.selected_task = item.data(Qt.UserRole)
        self.show_task_detail()

    def show_task_detail(self):
        if not self.selected_task:
            return
        detail = self.controller.agent_states.get(self.selected_task, {})
        events = self.controller.history.events(self.selected_task)
        text = "\n".join(self.live_events.get(self.selected_task) or
                         [EVENT_TEXT.get(row["kind"], row["kind"]) for row in events])
        text += "\n\n" + self.responses.get(self.selected_task, "")
        if detail:
            text += "\nÇalışma klasörü: " + detail.get("workspace", "") + "\n\n" + detail.get("untrusted_output", "")
        self.task_detail.setPlainText(text[-32000:])

    def add_project(self):
        folder = QFileDialog.getExistingDirectory(self, "Proje klasörü seç")
        if folder:
            folder = str(Path(folder).resolve())
            projects = list(ConfigManager.get("rei_agent_projects", []))
            if folder not in projects:
                projects.append(folder)
                ConfigManager.set_value("rei_agent_projects", projects)
                self.agent_project.addItem(folder)
                self.sidebar_project.addItem(folder)
            self.agent_project.setCurrentText(folder)

    def start_agent(self):
        if not full_access_enabled():
            self.progress.setText("Önce Computer Control ekranında bu oturum için erişim aç.")
            return
        args = {"provider": self.agent_provider.currentData(), "project": self.agent_project.currentText(),
                "mode": self.agent_mode.currentData(), "prompt": self.agent_prompt.toPlainText().strip()}
        if not args["project"] or not args["prompt"]:
            self.progress.setText("Proje ve görev seç.")
            return
        if QMessageBox.question(self, "Kodlama ajanı", "Ajan: " + args["provider"] + "\nProje: " + args["project"] +
                "\nKip: " + args["mode"] + "\n\n" + args["prompt"][:2000] +
                "\n\nMevcut CLI hesabının kullanım kotası/ücreti geçerlidir. Başlatılsın mı?") != QMessageBox.Yes:
            return
        self.controller.start_agent(args)
        self.navigation.setCurrentRow(2)

    def _approval_changed(self, kind):
        if self.controller.active:
            self.controller.progress(self.controller.active, kind, {})

    def cancel_current(self):
        self.controller.cancel(self.controller.active or self.selected_task)

    def emergency(self):
        self.full_access.setChecked(False)
        set_full_access(False)
        self.stop_camera()
        self.cancel_current()
        def cancel_agents():
            if self.hub._agents:
                for job in self.hub.agents.list():
                    self.hub.agents.cancel(job["id"])
        self.controller.background(cancel_agents, lambda _: None)
        self.progress.setText("Erişim kapatıldı. Çalışan işlere iptal isteği gönderildi.")

    def open_memory(self):
        from ui.memory_panel import MemoryPanel
        from memory.user_context import get_context_manager
        if not hasattr(self, "memory_panel"):
            self.memory_panel = MemoryPanel(get_context_manager(), parent=self)
        self.memory_panel.show()
        self.memory_panel.raise_()

    def cleanup(self):
        self.controller.close()
        super().cleanup()

    def stop_camera(self):
        if self.camera:
            self.camera.request_stop()
        self.gesture_enabled.setChecked(False)
        self.camera_button.setText("Kamerayı aç")

    def handle_local_intent(self, intent):
        if intent in {"notepad", "calculator"}:
            from rei.computer_access import authorize_tool
            if not authorize_tool("launch_app", {"application": intent}):
                self.progress.setText("Uygulama açmak için bu oturumda bilgisayar erişimi gerekli.")
                return
            # Launching an OS app is delegated off the UI thread.
            self.controller.background(lambda: self._launch_local_app(intent),
                                       lambda _: self.progress.setText("Uygulama açma isteği iletildi; pencere sonucu doğrulanmadı."))
            return
        super().handle_local_intent(intent)

    @staticmethod
    def _launch_local_app(intent):
        import os
        import subprocess
        from rei.computer_access import full_access_enabled
        if not full_access_enabled():
            raise ValueError("Bilgisayar erişimi kapatıldı.")
        executable = Path(os.environ["WINDIR"]) / "System32" / ("notepad.exe" if intent == "notepad" else "calc.exe")
        subprocess.Popen([str(executable)], shell=False)

    def toggle_camera(self):
        if self.camera and self.camera.isRunning() and self.camera.stop_event.is_set():
            self.camera_status.setText("Kameranın kapanması bekleniyor.")
            return
        super().toggle_camera()
