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
QMainWindow,QWidget {background:#000000;color:#e4e4e7;font-family:'Geist','Segoe UI';font-size:13px;}
QWidget#Sidebar {background:#0a0a0a;border-right:1px solid rgba(255,255,255,13);} QLabel {background:transparent;}
QLabel#Title {font-size:23px;font-weight:500;color:#f4f4f5;letter-spacing:0.5px;} QLabel#Muted {color:#9a9aa0;}
QListWidget {background:#0a0a0a;border:0;border-radius:12px;padding:6px;outline:0;}
QListWidget::item {padding:11px 12px;border-radius:10px;color:#9a9aa0;}
QListWidget::item:hover {background:rgba(255,255,255,13);color:#e4e4e7;}
QListWidget::item:selected {background:rgba(255,255,255,20);color:#ffffff;}
QPushButton {background:#141414;border:1px solid rgba(255,255,255,26);border-radius:12px;padding:9px 16px;color:#e4e4e7;}
QPushButton:hover {background:#1c1c1c;border-color:rgba(255,255,255,64);}
QPushButton#Primary {background:#ffffff;border-color:#ffffff;color:#000000;font-weight:500;}
QPushButton#Primary:hover {background:#d4d4d8;border-color:#d4d4d8;}
QPushButton:disabled {color:#71717a;background:#0a0a0a;border-color:rgba(255,255,255,13);}
QPlainTextEdit,QLineEdit,QComboBox,QSpinBox {background:#141415;border:1px solid rgba(255,255,255,26);
border-radius:16px;padding:10px 14px;color:#f4f4f5;selection-background-color:rgba(255,255,255,64);}
QPlainTextEdit:focus,QLineEdit:focus {border-color:rgba(255,255,255,64);}
QComboBox QAbstractItemView {background:#0a0a0a;border:1px solid rgba(255,255,255,26);selection-background-color:rgba(255,255,255,20);}
QScrollArea {border:0;} QSplitter::handle {background:rgba(255,255,255,13);width:1px;}
QScrollBar:vertical {width:8px;background:transparent;}
QScrollBar::handle:vertical {background:rgba(255,255,255,40);min-height:30px;border-radius:4px;}
QScrollBar::add-line:vertical,QScrollBar::sub-line:vertical {height:0;}
QCheckBox {spacing:8px;} QSlider::groove:horizontal {height:4px;background:rgba(255,255,255,26);border-radius:2px;}
QSlider::handle:horizontal {width:14px;background:#ffffff;margin:-5px 0;border-radius:7px;}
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
        self.saved_transcripts = {}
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
        sidebar.setMinimumWidth(190)
        sidebar.setMaximumWidth(380)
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
        workspace_split = QSplitter()
        workspace_split.addWidget(sidebar)
        center_widget = QWidget()
        center = QVBoxLayout(center_widget)
        center.setContentsMargins(20, 16, 20, 16)
        workspace_split.addWidget(center_widget)
        workspace_split.setSizes([210, 1150])
        outer.addWidget(workspace_split)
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
        self.transcript.setPlaceholderText("REI ile çalışmaya başla. Sohbet kaydı isteğe bağlıdır; görev geçmişi yalnızca durum tutar.")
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
        voice_row = QHBoxLayout()
        self.mic_muted = QCheckBox("Mikrofonu bu oturumda kapat")
        self.mic_muted.setChecked(True)
        self.mic_muted.toggled.connect(self.set_mic_muted)
        voice_row.addWidget(self.mic_muted)
        talk = QPushButton("Basılı tut ve konuş")
        talk.pressed.connect(self.begin_talk)
        talk.released.connect(self.end_talk)
        voice_row.addWidget(talk)
        self.button(voice_row, "Sesi kes", self.stop_voice_output)
        chat_box.addLayout(voice_row)
        self.set_mic_muted(True)
        self.save_chats = QCheckBox("Bu oturumdaki yeni mesajları Windows hesabıma bağlı şifreli geçmişe kaydet")
        self.save_chats.toggled.connect(lambda enabled: setattr(self.controller, "save_messages", enabled))
        chat_box.addWidget(self.save_chats)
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
        box.addWidget(self.label("Coding Agent · mevcut CLI oturumları ve bağımlı görev grafiği.\n"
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

        self.graph_spec = QPlainTextEdit()
        self.graph_spec.setMaximumHeight(140)
        self.graph_spec.setPlaceholderText('İsteğe bağlı görev grafiği JSON: {"nodes":[{"id":"review","agent":"coding","permission":"ASK","payload":{"provider":"codex","project":"…","prompt":"…","mode":"review"}}]}')
        box.addWidget(self.graph_spec)
        self.button(box, "Görev grafiğini onay için hazırla", self.start_graph)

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
        pause = self.button(row, "Grafiği duraklat", lambda: self.controller.graph_control(self.selected_task, "pause"))
        pause.setToolTip("Yeni düğümlerin başlamasını durdurur. Çalışan CLI işlemi devam eder; onu iptal edebilirsin.")
        self.button(row, "Devam et", lambda: self.controller.graph_control(self.selected_task, "resume"))
        self.button(row, "Düğümü onayla", self.approve_graph_node)
        self.button(row, "Reddet", lambda: self.controller.graph_control(self.selected_task, "reject"))
        self.button(row, "Seçili sohbet kaydını sil", self.delete_transcript)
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
        from ui.computer_panel import ComputerPanel
        self.computer_controls = ComputerPanel(self.hub, self.controller, self)
        box.addWidget(self.computer_controls, 1)

    def hand_page(self):
        box = self.page()
        box.addWidget(self.label("MediaPipe/OpenCV · uyarlanır One Euro filtresi, izleme kaybında güvenli bırakma."))
        row = QHBoxLayout()
        self.hand_profile = QComboBox()
        self.hand_profile.addItems(["balanced", "precision", "responsive"])
        self.hand_profile.setCurrentText(ConfigManager.get("hand_profile", "balanced"))
        self.dominant_hand = QComboBox()
        self.dominant_hand.addItems(["Right", "Left"])
        self.dominant_hand.setCurrentText(ConfigManager.get("hand_dominant", "Right"))
        self.hand_profile.currentTextChanged.connect(self.apply_hand_profile)
        self.dominant_hand.currentTextChanged.connect(self.apply_hand_profile)
        row.addWidget(self.hand_profile); row.addWidget(self.dominant_hand)
        box.addLayout(row)
        self.button(box, "Ekran kalibrasyonunu başlat", self.calibrate_hands)
        self.hand_metrics = self.label("FPS ve işlem gecikmesi kamera açılınca ölçülür. Fiziksel jest doğruluğu ölçülmedi.")
        box.addWidget(self.hand_metrics)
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
        from ui.robot_studio import RobotStudio
        from rei.computer_access import confirm_action
        self.robot_studio = RobotStudio(approve=lambda description:
            full_access_enabled() and confirm_action(description), parent=self)
        from rei.robot import RobotGraphAdapter
        self.controller.robot_adapter = RobotGraphAdapter(self.robot_studio.controller)
        box.addWidget(self.robot_studio, 1)
        self.button(box, "Masaüstü karakterini göster", self.show_robot)

    def models_page(self):
        box = self.page()
        self.model_label = self.label("")
        box.addWidget(self.model_label)
        box.addWidget(self.label("Bağlantı durumu ilk gerçek istekte belirlenir. Ölçülmeyen GPU/RAM veya fiyat gösterilmez.\n"
            "Yeni ücretli sağlayıcıya otomatik geçiş eklenmedi; mevcut yönlendirme ayarların korunur."))
        self.button(box, "Model / ses ayarları", self.open_settings)
        fallback = QCheckBox("Hata halinde diğer yapılandırılmış sağlayıcıları kullanmayı onaylıyorum (veri aktarımı ve ücret doğabilir)")
        fallback.setChecked(ConfigManager.get("allow_provider_fallback", False) is True)
        fallback.toggled.connect(lambda enabled: ConfigManager.set_value("allow_provider_fallback", enabled))
        box.addWidget(fallback)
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
        identity = self.selected_task
        def ready(messages):
            if self.selected_task == identity and messages:
                self.saved_transcripts[identity] = messages
                for key in list(self.saved_transcripts)[:-20]:
                    self.saved_transcripts.pop(key, None)
                self.show_task_detail()
        self.controller.background(lambda: self.controller.transcripts.read(identity), ready)

    def delete_transcript(self):
        identity = self.selected_task
        if not identity:
            return
        if QMessageBox.question(self, "Sohbet kaydını sil", "Seçili görevin şifreli mesaj kaydı silinsin mi?") == QMessageBox.Yes:
            def deleted(_result):
                self.saved_transcripts.pop(identity, None)
                self.show_task_detail()
            self.controller.background(lambda: self.controller.transcripts.delete(identity), deleted)

    def show_task_detail(self):
        if not self.selected_task:
            return
        detail = self.controller.agent_states.get(self.selected_task, {})
        events = self.controller.history.events(self.selected_task)
        text = "\n".join(self.live_events.get(self.selected_task) or
                         [EVENT_TEXT.get(row["kind"], row["kind"]) for row in events])
        text += "\n\n" + self.responses.get(self.selected_task, "")
        if self.selected_task in self.saved_transcripts:
            text += "\nŞifreli sohbet geçmişi:\n" + "\n\n".join(("Sen: " if row["role"] == "user" else "REI: ") + row["text"]
                for row in self.saved_transcripts[self.selected_task])
        if detail:
            import json
            text += "\n\n" + redact(json.dumps(detail, ensure_ascii=False, indent=2))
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

    def set_mic_muted(self, muted):
        thread = getattr(self.character, "voice_thread", None)
        if thread is not None and hasattr(thread, "set_muted"):
            thread.set_muted(muted)

    def begin_talk(self):
        thread = getattr(self.character, "voice_thread", None)
        if self.mic_muted.isChecked():
            self.progress.setText("Konuşmak için önce mikrofon kapatma kutusunu kaldır.")
        elif thread is None or not thread.request_listening(push_to_talk=True):
            self.progress.setText("Mikrofon hazır değil veya başka bir ses isteği çalışıyor.")

    def end_talk(self):
        thread = getattr(self.character, "voice_thread", None)
        if thread is not None:
            thread.release_listening()

    def stop_voice_output(self):
        def stop():
            from core.VoiceCommand import stop_speaking
            stop_speaking()
        self.controller.background(stop, lambda _result: None)

    def start_graph(self):
        import json
        try:
            spec = json.loads(self.graph_spec.toPlainText())
            if not isinstance(spec, dict) or not isinstance(spec.get("nodes"), list):
                raise ValueError("nodes listesi gerekli")
        except (ValueError, TypeError) as exc:
            self.progress.setText("Görev grafiği geçersiz: " + str(exc)[:200]); return
        if not full_access_enabled():
            self.progress.setText("Önce bu oturum için bilgisayar erişimini aç."); return
        if QMessageBox.question(self, "Görev grafiği", "Bu grafik hazırlanacak; ASK düğümleri ayrıca hedef bazında onay bekler.\n"
                "Kodlama sağlayıcısının mevcut kotası/ücreti geçerlidir.\n\n" + redact(json.dumps(spec, ensure_ascii=False))[:6000]) != QMessageBox.Yes:
            return
        self.controller.start_graph(spec)
        self.navigation.setCurrentRow(2)

    def approve_graph_node(self):
        import json
        detail = self.controller.agent_states.get(self.selected_task, {})
        if not detail or "nodes" in detail or detail.get("state") != "waiting_approval":
            self.progress.setText("Önce onay bekleyen grafik düğümünü seç."); return
        if not detail.get("approval_request"):
            self.progress.setText("Somut işlem girdileri alınamadı; onay verilmedi."); return
        if QMessageBox.question(self, "Somut görev onayı", redact(json.dumps(detail, ensure_ascii=False, indent=2))[:12000] +
                "\n\nBu düğümün çalışmasını onaylıyor musun?") == QMessageBox.Yes:
            self.controller.graph_control(self.selected_task, "approve")

    def cancel_current(self):
        self.controller.cancel(self.controller.active or self.selected_task)

    def emergency(self):
        self.full_access.setChecked(False)
        self.mic_muted.setChecked(True)
        set_full_access(False)
        self.stop_camera()
        self.robot_studio.emergency_stop()
        self.cancel_current()
        def cancel_agents():
            if getattr(self.hub, "_task_graph", None):
                for graph in self.hub.graph_status({}).get("graphs", []):
                    self.hub.graph_control({"task_id": graph["id"], "action": "cancel"}, trusted_ui=True)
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
        self.robot_studio.shutdown()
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
        if self.camera and self.camera.isRunning():
            self.apply_hand_profile()
            try:
                self.camera.metrics.disconnect(self.show_hand_metrics)
            except RuntimeError:
                pass
            self.camera.metrics.connect(self.show_hand_metrics)

    def apply_hand_profile(self, *_args):
        profile = self.hand_profile.currentText()
        ConfigManager.set_value("hand_profile", profile)
        ConfigManager.set_value("hand_dominant", self.dominant_hand.currentText())
        if hasattr(self, "smoothing"):
            self.smoothing.blockSignals(True)
            self.smoothing.setValue({"balanced": 30, "precision": 15, "responsive": 65}[profile])
            self.smoothing.blockSignals(False)
        if self.camera:
            self.camera.set_profile(profile, self.dominant_hand.currentText())

    def calibrate_hands(self):
        if not self.camera or not self.camera.isRunning():
            self.camera_status.setText("Kalibrasyon için önce kamerayı aç."); return
        self.gesture_enabled.setChecked(False)
        self.camera.calibration_requested.set()

    def show_hand_metrics(self, values):
        self.hand_metrics.setText(f"FPS: {values.get('fps', 0):.1f} · işlem P95: {values.get('processing_p95_ms', 0):.1f} ms · "
            f"jest: {values.get('gesture', '—')} · atlanan önizleme: {values.get('ui_frames_replaced', 0)}\n"
            "Gecikme: kare okuma → yayın; kamera sensörü/ekran dahil değil.")
