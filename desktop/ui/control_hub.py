"""REI management panel: lazy services and explicit account/agent setup."""
import json
from pathlib import Path

from PySide6.QtCore import QTimer, Qt
from PySide6.QtWidgets import (QComboBox, QDialog, QDoubleSpinBox, QFileDialog, QFormLayout,
    QHBoxLayout, QLabel, QLineEdit, QListWidget, QMessageBox, QPlainTextEdit, QPushButton,
    QSpinBox, QTabWidget, QVBoxLayout, QWidget, QScrollArea, QApplication)
from core.config_manager import ConfigManager
from agent.rei_hub import get_hub, connection_module
from rei.agent_jobs import discover
from rei.computer_access import full_access_enabled, set_full_access

_background_workers = set()
DIALOG_STYLE = """
QDialog,QWidget {background:#08111b;color:#edf6f9;font-family:'Segoe UI';font-size:13px;}
QTabWidget::pane {border:1px solid #254653;border-radius:9px;}
QTabBar::tab {background:#10242f;color:#9bb5c1;padding:10px 15px;}
QTabBar::tab:selected {background:#173d47;color:#62e0cd;}
QPushButton {background:#163b48;border:1px solid #2c606d;border-radius:8px;padding:9px 14px;}
QPushButton:hover {background:#20515b;border-color:#62e0cd;}
QLineEdit,QPlainTextEdit,QListWidget,QComboBox,QSpinBox,QDoubleSpinBox {background:#0f2230;border:1px solid #294b5a;border-radius:6px;padding:6px;selection-background-color:#205a66;}
QScrollArea {border:0;} QScrollBar:vertical {width:8px;background:#08111b;}
QScrollBar::handle:vertical {background:#315c69;min-height:25px;border-radius:4px;}
QLabel {background:transparent;}
"""


class ControlHub(QDialog):
    def __init__(self, parent=None):
        super().__init__(parent)
        self.setWindowTitle("REI · Yönetim merkezi")
        self.setStyleSheet(DIALOG_STYLE)
        self.resize(860, 690)
        self.hub = get_hub()
        outer = QVBoxLayout(self)
        self.tabs = QTabWidget()
        outer.addWidget(self.tabs)
        self.note = QLabel("Hesaplarını buradan daha sonra bağlayabilirsin. Anahtarlar sohbet alanına girilmez.")
        self.note.setWordWrap(True)
        outer.addWidget(self.note)
        self.agent_page()
        self.connection_page()
        self.usage_page()
        self.security_page()
        self.timer = QTimer(self)
        self.timer.timeout.connect(self.refresh)
        self.timer.start(2500)
        self.refresh()
        QApplication.instance().aboutToQuit.connect(self.stop_workers)

    def page(self, title):
        page = QWidget()
        layout = QVBoxLayout(page)
        scroll = QScrollArea()
        scroll.setWidgetResizable(True)
        scroll.setWidget(page)
        self.tabs.addTab(scroll, title)
        return layout

    def button(self, layout, title, callback):
        button = QPushButton(title)
        button.clicked.connect(callback)
        layout.addWidget(button)
        return button

    def agent_page(self):
        box = self.page("Ajanlar ve projeler")
        self.agents_label = QLabel()
        self.agents_label.setWordWrap(True)
        box.addWidget(self.agents_label)
        form = QFormLayout()
        self.provider = QComboBox()
        for identity, label in (("codex", "Codex"), ("claude", "Claude Code"), ("cursor", "Cursor"), ("opencode", "OpenCode")):
            self.provider.addItem(label, identity)
        self.project = QComboBox()
        self.project.addItems(ConfigManager.get("rei_agent_projects", []))
        self.mode = QComboBox()
        self.mode.addItem("İncele / öneri üret", "review")
        self.mode.addItem("Ayrı çalışma alanında düzenle (Codex / Claude)", "edit")
        form.addRow("Ajan", self.provider)
        form.addRow("Proje", self.project)
        form.addRow("Görev türü", self.mode)
        box.addLayout(form)
        self.button(box, "Seçili ajanın program dosyasını göster", self.choose_agent)
        self.button(box, "Proje klasörü ekle", self.add_project)
        self.prompt = QPlainTextEdit()
        self.prompt.setPlaceholderText("Örnek: Bu projedeki hata nedenini incele ve düzeltme öner.")
        self.prompt.setMaximumHeight(100)
        box.addWidget(self.prompt)
        row = QHBoxLayout()
        self.button(row, "Görevi sıraya al", self.submit)
        self.button(row, "Seçili görevi iptal et", self.cancel)
        self.button(row, "Çalışma klasörünü aç", self.open_workspace)
        box.addLayout(row)
        self.jobs = QListWidget()
        self.jobs.addItem("Henüz görev yok. Bir proje seçip görevini sıraya alabilirsin.")
        self.jobs.setMaximumHeight(125)
        self.jobs.currentRowChanged.connect(self.show_job)
        box.addWidget(self.jobs)
        self.output = QPlainTextEdit()
        self.output.setReadOnly(True)
        self.output.setPlaceholderText("Bir görev seçtiğinde ajan yanıtı ve çalışma klasörü burada görünür.")
        self.output.setMinimumHeight(100)
        box.addWidget(self.output)
        self.job_ids = []

    def add_project(self):
        folder = QFileDialog.getExistingDirectory(self, "Ajanın çalışacağı projeyi seç")
        if folder:
            folder = str(Path(folder).resolve())
            values = ConfigManager.get("rei_agent_projects", [])
            if folder not in values:
                values.append(folder)
                ConfigManager.set_value("rei_agent_projects", values)
                self.project.addItem(folder)
            self.project.setCurrentText(folder)

    def choose_agent(self):
        path, _ = QFileDialog.getOpenFileName(self, "Ajanın doğrudan çalıştırılabilir dosyasını seç", "", "Program (*.exe)")
        if path:
            values = dict(ConfigManager.get("rei_agent_paths", {}))
            values[self.provider.currentData()] = str(Path(path).resolve())
            ConfigManager.set_value("rei_agent_paths", values)
            self.note.setText("Program yolu kaydedildi. Bu işlem hesap girişi yapmaz.")
            self.refresh()

    def submit(self):
        if not full_access_enabled():
            self.note.setText("Önce ana REI ekranında bu oturum için Tam bilgisayar erişimini aç.")
            return
        project, prompt = self.project.currentText(), self.prompt.toPlainText().strip()
        if not project or not prompt:
            self.note.setText("Proje ve görev talimatını seç.")
            return
        answer = QMessageBox.question(self, "Ajan görevi", "Ajan: " + self.provider.currentText() +
            "\nProje: " + project + "\nTür: " + self.mode.currentText() + "\n\n" + prompt[:2000] +
            "\n\nAjan kendi mevcut oturumunu kullanır; sağlayıcının kullanım kotası/ücreti geçerlidir. "
            "Düzenleme ayrı Git çalışma alanında yapılır; ana projeye otomatik birleştirilmez. Devam edilsin mi?")
        if answer != QMessageBox.Yes:
            return
        try:
            identity = self.hub.agent_start({"provider": self.provider.currentData(), "project": project,
                                           "prompt": prompt, "mode": self.mode.currentData()})["job_id"]
            self.note.setText("Görev sıraya alındı: " + identity[:8])
            self.refresh()
        except Exception as error:
            self.note.setText(str(error) if isinstance(error, ValueError) else "Görev hazırlanamadı.")

    def cancel(self):
        index = self.jobs.currentRow()
        if 0 <= index < len(self.job_ids):
            self.hub.agents.cancel(self.job_ids[index])
            self.note.setText("İptal istendi. Daha önceki değişiklikler korunur.")

    def show_job(self, index):
        if 0 <= index < len(self.job_ids):
            detail = self.hub.agents.detail(self.job_ids[index])
            self.output.setPlainText("Durum: " + job_label(detail.get("state", "")) + "\nÇalışma klasörü: " +
                detail.get("workspace", "") + "\n\nAjan çıktısı (test sonucu ayrıca doğrulanmalıdır):\n" +
                output_text(detail.get("untrusted_output", "")))

    def open_workspace(self):
        index = self.jobs.currentRow()
        if 0 <= index < len(self.job_ids):
            path = self.hub.agents.detail(self.job_ids[index]).get("workspace", "")
            if path and Path(path).is_dir():
                import os
                os.startfile(path)

    def connection_page(self):
        box = self.page("Hesaplar ve telefon")
        for text in ("Google · Gmail / Drive / Takvim / Görevler / Kişiler", "Spotify · hesap ve oynatma",
                     "Telegram · bot ve kişisel sohbet", "Discord · bot / kanal / izinli kullanıcı",
                     "WhatsApp · ayrı Web oturumu", "Android · USB veya sertifikalı kablosuz bağlantı"):
            box.addWidget(QLabel(text))
        self.button(box, "Hesap ve telefon bağlantılarını aç", self.connections)
        self.button(box, "Google / model / ses bağlantı ayarları", self.open_settings)
        self.button(box, "Brave otomasyon oturumunu aç", self.open_browser)
        self.button(box, "Brave otomasyon oturumunu kapat", self.close_browser)
        box.addWidget(QLabel("Hesap bağlamak isteğe bağlıdır. Yeni hesap veya ücretli abonelik otomatik açılmaz."))
        box.addStretch()

    def connections(self):
        try:
            connection_module("rei_connections_ui").show_panel()
        except Exception:
            self.note.setText("Bağlantı bileşeni yüklenemedi; güncel Windows paketini kontrol et.")

    def open_settings(self):
        parent = self.parent()
        if parent is not None and callable(getattr(parent, "open_settings", None)):
            parent.open_settings()
        else:
            from ui.settings_dialog import SettingsDialog
            dialog = SettingsDialog(self)
            dialog.exec()

    def open_browser(self):
        if not full_access_enabled():
            self.note.setText("Brave kontrolü için oturumluk bilgisayar erişimini aç.")
            return
        if QMessageBox.question(self, "Brave otomasyonu", "REI için ayrı Brave profili açılacak. Kişisel profilin kopyalanmaz. "
            "Gerekirse uyumlu sürücü Selenium tarafından indirilir. Açmak istiyor musun?") != QMessageBox.Yes:
            return
        self.background(lambda: self.hub.browser.call({"action": "open", "url": "https://github.com"}))

    def close_browser(self):
        self.background(lambda: self.hub.browser.call({"action": "stop"}))

    def background(self, operation):
        from PySide6.QtCore import QThread, Signal
        class Worker(QThread):
            result = Signal(str)
            def run(self):
                try:
                    self.result.emit(json.dumps(operation(), ensure_ascii=False)[:3000])
                except Exception:
                    self.result.emit("İşlem tamamlanamadı; bağlantı veya kurulumu kontrol et.")
        worker = Worker()
        if not hasattr(self, "workers"):
            self.workers = set()
        self.workers.add(worker)
        _background_workers.add(worker)
        worker.result.connect(self.note.setText)
        worker.finished.connect(lambda: self.workers.discard(worker))
        worker.finished.connect(lambda: _background_workers.discard(worker))
        worker.finished.connect(worker.deleteLater)
        worker.start()

    def stop_workers(self):
        for worker in list(getattr(self, "workers", [])):
            worker.wait(45000)

    def usage_page(self):
        box = self.page("Kullanım ve performans")
        form = QFormLayout()
        self.usd = QDoubleSpinBox()
        self.usd.setRange(0, 10000)
        self.usd.setDecimals(2)
        self.usd.setValue(float(ConfigManager.get("usage_daily_usd", 0)))
        self.tokens = QSpinBox()
        self.tokens.setRange(0, 100000000)
        self.tokens.setSingleStep(1000)
        self.tokens.setValue(int(ConfigManager.get("usage_daily_tokens", 0)))
        form.addRow("Günlük tahmini USD sınırı (0 = kapalı)", self.usd)
        form.addRow("Günlük token sınırı (0 = kapalı)", self.tokens)
        box.addLayout(form)
        box.addWidget(QLabel("Fiyatları sağlayıcının güncel fiyat sayfasından gir.\n"
                             "USD sınırı açıkken fiyatı bilinmeyen model durdurulur. Tahminler fatura garantisi değildir."))
        self.price_entries = dict(ConfigManager.get("usage_prices", {}))
        prices = QFormLayout()
        self.price_provider = QLineEdit(str(ConfigManager.get("llm_provider", "openrouter")))
        self.price_model = QLineEdit(str(ConfigManager.get("llm_model", "")))
        self.price_input, self.price_output = QDoubleSpinBox(), QDoubleSpinBox()
        for field in (self.price_input, self.price_output):
            field.setRange(0, 100000)
            field.setDecimals(6)
        prices.addRow("Sağlayıcı", self.price_provider)
        prices.addRow("Model", self.price_model)
        prices.addRow("Giriş · USD / milyon token", self.price_input)
        prices.addRow("Çıkış · USD / milyon token", self.price_output)
        box.addLayout(prices)
        self.button(box, "Bu modelin fiyatını listeye ekle", self.add_price)
        self.price_list = QListWidget()
        self.price_list.setMaximumHeight(65)
        box.addWidget(self.price_list)
        self.render_prices()
        self.button(box, "Kullanım sınırlarını kaydet", self.save_usage)
        self.usage = QPlainTextEdit()
        self.usage.setReadOnly(True)
        box.addWidget(self.usage)
        self.system = QLabel()
        self.system.setWordWrap(True)
        box.addWidget(self.system)
        self.button(box, "Yerel Ollama modelini bellekten çıkar", self.unload)
        row = QHBoxLayout()
        self.button(row, "Kaynak ölçümünü başlat", lambda: self.note.setText("Ölçüm başladı: " + self.hub.performance.start()))
        self.button(row, "Ölçümü durdur ve kaydet", lambda: self.note.setText("Ölçüm dosyası: " + self.hub.performance.stop()["path"]))
        box.addLayout(row)

    def save_usage(self):
        try:
            import math
            prices = self.price_entries
            if not isinstance(prices, dict) or len(prices) > 100:
                raise ValueError()
            for key, value in prices.items():
                if "/" not in key or not isinstance(value, list) or len(value) != 2 or any(
                        isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v) or v < 0 for v in value):
                    raise ValueError()
            ConfigManager.update_settings(lambda s: s.update(usage_daily_usd=self.usd.value(),
                usage_daily_tokens=self.tokens.value(), usage_prices=prices))
            self.note.setText("Kullanım sınırları kaydedildi. CLI ajanlarının ayrı hesap faturası bu sayaca dahil değildir.")
        except (ValueError, TypeError):
            self.note.setText("Model fiyatını sıfır veya pozitif sayılarla gir.")

    def add_price(self):
        provider, model = self.price_provider.text().strip(), self.price_model.text().strip()
        if not provider or not model or len(provider + model) > 240:
            self.note.setText("Sağlayıcı ve model adını gir.")
            return
        self.price_entries[provider + "/" + model] = [self.price_input.value(), self.price_output.value()]
        self.render_prices()

    def render_prices(self):
        self.price_list.clear()
        self.price_list.addItems([f"{name} · giriş ${rate[0]:g} / çıkış ${rate[1]:g}" for name, rate in self.price_entries.items()])

    def unload(self):
        self.background(lambda: unload_ollama())

    def security_page(self):
        box = self.page("İzinler ve hafıza")
        label = QLabel("SAFE: salt okunur\nMONITOR: görünür rutin işlem\nASK: hassas işlem için somut onay\n"
                       "BLOCK: kimlik bilgisi dışa aktarma ve güvenlik aşma araçları engellenir.\n\n"
                       "Yeni/bilinmeyen araç varsayılan olarak onay ister. Kalıcı tam erişim verilmez.\n"
                       "Acil durdurma yeni araçları keser, kuyruktaki ajanlara iptal gönderir ve Brave oturumunu kapatır.")
        label.setWordWrap(True)
        box.addWidget(label)
        self.button(box, "Acil durdur · bilgisayar erişimini kapat", self.emergency)
        self.button(box, "Hafızayı görüntüle / düzenle / sil", self.memory)
        self.button(box, "MCP ve beceri ayarları", self.skills)
        box.addStretch()

    def emergency(self):
        set_full_access(False)
        parent = self.parent()
        if parent is not None and hasattr(parent, "full_access"):
            parent.full_access.setChecked(False)
            parent.cancel_current()
            parent.stop_camera()
        if self.hub._agents is not None:
            for job in self.hub.agents.list():
                self.hub.agents.cancel(job["id"])
        self.close_browser()
        self.note.setText("Erişim kapatıldı, durdurma istekleri gönderildi. Yapılmış işlemler geri alınmadı.")

    def memory(self):
        from ui.memory_panel import MemoryPanel
        if not hasattr(self, "memory_window"):
            self.memory_window = MemoryPanel()
        self.memory_window.show()
        self.memory_window.raise_()

    def skills(self):
        from ui.skills_dialog import SkillsDialog
        dialog = SkillsDialog(self)
        dialog.exec()

    def refresh(self):
        names = {"codex": "Codex", "claude": "Claude", "cursor": "Cursor", "opencode": "OpenCode"}
        self.agents_label.setText(" · ".join(names[k] + (": kurulu · giriş ayrı" if v["available"] else ": kurulum gerekli") for k, v in discover(ConfigManager.get("rei_agent_paths", {})).items()))
        if self.hub._agents is not None:
            jobs = self.hub.agents.list()
            selected = self.jobs.currentRow()
            self.jobs.blockSignals(True)
            self.jobs.clear()
            self.job_ids = [j["id"] for j in jobs]
            self.jobs.addItems([j["id"][:8] + " · " + j["provider"] + " · " + job_label(j["state"]) for j in jobs])
            self.jobs.setCurrentRow(min(max(selected, 0), len(jobs)-1))
            self.jobs.blockSignals(False)
            self.show_job(self.jobs.currentRow())
        from agent.usage_meter import ledger
        summary = ledger().summary()
        lines = ["Bugünün kullanımı · " + summary["day_utc"] + " (UTC)"]
        for model in summary["models"]:
            cost = "fiyat bilinmiyor" if model["estimated_usd"] is None else f"yaklaşık ${model['estimated_usd']:.5f}"
            lines.append(f"{model['provider']} / {model['model']}\n{model['requests']} istek · "
                         f"giriş {model['input_tokens']} / çıkış {model['output_tokens']} token · {cost}\n"
                         f"Sağlayıcının token sayısı verdiği istek: {model['measured_requests']}; diğerleri ihtiyatlı tahmin.")
        self.usage.setPlainText("\n\n".join(lines) if len(lines) > 1 else "Bugün kaydedilmiş model isteği yok.")
        state = self.hub.system({})
        self.system.setText(f"CPU %{state['cpu_percent']} · RAM %{state['memory_percent']} · REI {state['rei_ram_mb']} MB · GPU: ölçülmedi")


def unload_ollama():
    import requests
    from urllib.parse import urlsplit
    endpoint = str(ConfigManager.get("ollama_base_url", "http://localhost:11434/v1"))
    parsed = urlsplit(endpoint)
    if parsed.scheme != "http" or parsed.hostname not in {"localhost", "127.0.0.1", "::1"} or parsed.username or parsed.password:
        raise ValueError("Yalnızca yerel Ollama bağlantısı boşaltılabilir")
    model = str(ConfigManager.get("llm_model", ""))
    if ConfigManager.get("llm_provider", "") != "ollama" or not model:
        return {"unloaded": False, "reason": "Seçili model yerel Ollama değil"}
    session = requests.Session()
    session.trust_env = False
    response = session.post(f"http://{parsed.netloc}/api/generate", json={"model": model, "keep_alive": 0}, timeout=10)
    response.raise_for_status()
    return {"unloaded": True}


def job_label(state):
    return {"queued": "Sırada", "preparing": "Hazırlanıyor", "running": "Çalışıyor",
            "completed": "Ajan yanıt verdi", "failed": "Hata", "cancelled": "İptal edildi",
            "timed_out": "Süre doldu", "unverified": "Süreç bitti · sonuç doğrulanmadı",
            "interrupted": "Bağlantı kesildi · tekrar çalıştırılmadı"}.get(state, state)


def output_text(output):
    text = []
    for line in output.splitlines():
        try:
            value = json.loads(line)
            if value.get("result"):
                text.append(str(value["result"]))
            item = value.get("item", {})
            if item.get("type") == "agent_message":
                text.append(str(item.get("text", "")))
            if value.get("error"):
                text.append("Ajan hatası: " + str(value["error"])[:500])
        except (ValueError, AttributeError):
            if not line.startswith(("{", "[")):
                text.append(line)
    return "\n".join(text)[-16000:] or "Henüz kullanıcıya gösterilecek yanıt yok."
