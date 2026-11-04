"""Native connection settings. Secrets are entered here, never in chat."""
import json
import re
import threading
import time

from PySide6.QtCore import QThread, Signal, Qt
from PySide6.QtWidgets import (QApplication, QCheckBox, QDialog, QFileDialog, QFormLayout,
    QGroupBox, QHBoxLayout, QLabel, QLineEdit, QMessageBox, QPushButton, QScrollArea,
    QVBoxLayout, QWidget, QComboBox)
import rei_connections_core as core

_panel = None
_jobs = set()
_shutdown_hook = False


def stop_jobs():
    for job in list(_jobs):
        job.cancel.set()
    for job in list(_jobs):
        job.wait(30000)


class Job(QThread):
    result = Signal(str)

    def __init__(self, operation):
        super().__init__()
        self.operation = operation
        self.cancel = threading.Event()

    def run(self):
        try:
            value = self.operation(self.cancel)
            self.result.emit("Başarılı: " + json.dumps(value, ensure_ascii=False))
        except core.ConnectionError as exc:
            self.result.emit(str(exc))
        except Exception:
            self.result.emit("Bağlantı tamamlanamadı. Ayarları ve hesap izinlerini kontrol et.")


class ConnectionsPanel(QDialog):
    def __init__(self):
        super().__init__()
        self.setWindowTitle("REI · Hesap ve telefon bağlantıları")
        try:
            from ui.control_hub import DIALOG_STYLE
            self.setStyleSheet(DIALOG_STYLE)
        except ImportError:
            pass
        self.resize(690, 780)
        self.config = core.load_config()
        self.fields = {}
        self.active = set()
        outer = QVBoxLayout(self)
        note = QLabel("Anahtarları yalnızca bu pencerede gir. Bağlantılar Windows hesabına bağlı şifreli depoda saklanır. Gönderme ve telefon kontrolü, işlem sırasında onay ister.")
        note.setWordWrap(True)
        outer.addWidget(note)
        scroll = QScrollArea()
        scroll.setWidgetResizable(True)
        body = QWidget()
        box = QVBoxLayout(body)
        scroll.setWidget(body)
        outer.addWidget(scroll)

        telegram = self.group(box, "Telegram · bot bağlantısı",
            "BotFather'da bir bot oluştur. Botun mesaj gönderebileceği sohbet kimliklerini virgülle ayır. Bu bağlantı kişisel Telegram geçmişinin tamamını okumaz.")
        self.field(telegram, "telegram_token", "Bot anahtarı", secret=True)
        self.field(telegram, "telegram_chats", "İzinli sohbet kimlikleri", values=True)
        self.telegram_incoming = QCheckBox("İzinli özel sohbetimden /rei komutlarını kabul et ve yanıtla")
        self.telegram_incoming.setChecked(bool(self.config.get("telegram_incoming")))
        telegram.addRow(self.telegram_incoming)
        self.buttons(telegram, [("BotFather'ı aç", lambda: core.brave_open("https://t.me/BotFather")),
                               ("Kopyalanan anahtarı al", self.import_telegram_clipboard),
                               ("Bağlantıyı test et", lambda: self.test("telegram"))])

        discord = self.group(box, "Discord · bot bağlantısı",
            "Discord Developer Portal'da oluşturduğun botu gerekli kanallara ekle. Kanalı görme/mesaj geçmişi izinleri gerekir; mesaj içeriği Discord ayarlarına bağlıdır. Yönetici izni gerekmez.")
        self.discord_incoming = QCheckBox("İzinli kanal ve kullanıcılardan /rei komutlarını kabul et ve yanıtla")
        self.discord_incoming.setChecked(bool(self.config.get("discord_incoming")))
        discord.addRow(self.discord_incoming)
        self.field(discord, "discord_users", "Komut verebilen kullanıcı kimlikleri", values=True)
        self.field(discord, "discord_token", "Bot anahtarı", secret=True)
        self.field(discord, "discord_channels", "İzinli kanal kimlikleri", values=True)
        self.buttons(discord, [("Developer Portal", lambda: core.brave_open("https://discord.com/developers/applications")),
                              ("Bağlantıyı test et", lambda: self.test("discord"))])

        spotify = self.group(box, "Spotify",
            "API bağlantısı için mevcut Premium abonelik ve bir geliştirici uygulaması gerekir. Redirect URI: http://127.0.0.1:43897/callback. Bu panel abonelik başlatmaz. Ücretsiz kullanımda Spotify araması tarayıcıda açılabilir.")
        self.field(spotify, "spotify_client_id", "Client ID")
        self.spotify_button = QPushButton("Spotify hesabını bağla")
        self.spotify_button.clicked.connect(self.connect_spotify)
        spotify.addRow(self.spotify_button)
        self.buttons(spotify, [("Geliştirici paneli", lambda: core.brave_open("https://developer.spotify.com/dashboard")),
                              ("Oynatma durumunu test et", lambda: self.test("spotify"))])

        whatsapp = self.group(box, "WhatsApp · kişisel hesap",
            "WhatsApp Web'i aç ve telefonundan Bağlı cihazlar ile QR kodunu okut. Rei sohbet taslağını açabilir; gönderme onayı WhatsApp'ta kalır. Business API ve ücretli mesaj hizmeti açılmaz.")
        self.buttons(whatsapp, [("WhatsApp Web'i eşleştir", lambda: core.brave_open("https://web.whatsapp.com/"))])
        self.buttons(whatsapp, [("REI denetimli WhatsApp oturumu aç", self.open_whatsapp_agent)])

        phone = self.group(box, "Android telefon · USB",
            "Telefonu veri kablosuyla bağla. USB hata ayıklama ve bilgisayar güven onayını telefonda kendin ver. Ekran görme, dokunma, uygulama açma ve ortak depolamada dosya aktarımı desteklenir. Android'in kilitleri ve özel uygulama verileri korunur; sınırsız/root erişimi verilmez.")
        self.phone_enabled = QCheckBox("İzin verdiğim telefon için araçları kullan")
        self.phone_enabled.setChecked(bool(self.config.get("phone_enabled")))
        phone.addRow(self.phone_enabled)
        self.field(phone, "phone_serial", "Cihaz kimliği (tek cihazda boş bırak)")
        self.field(phone, "adb_path", "adb.exe (otomatik bulamazsa)")
        self.buttons(phone, [("adb.exe seç", self.choose_adb), ("Telefonları kontrol et", lambda: self.test("phone"))])
        mobile = self.group(box, "REI Android uygulaması",
            "İlk sürüm USB üzerinden bilgisayardaki Rei’ye bağlanır. Eşleştirme kodu 5 dakika geçerlidir. Gönderme ve bilgisayar işlemlerinde mevcut onaylar korunur. Bildirimler yalnızca başlattığın görevin sonucu veya hatası için gelir.")
        self.buttons(mobile, [("Android eşleştirme kodu oluştur", self.pair_mobile)])
        wireless = self.group(box, "Android · güvenli kablosuz bağlantı",
            "Telefon ve PC aynı özel ağda veya kendi VPN ağında olmalı. Bağlantı TLS ve sertifika eşleştirmesi kullanır. "
            "Windows güvenlik duvarı veya modem ayarları otomatik değiştirilmez. Telefona aşağıdaki adresi ve sertifika özetini gir, sonra 6 haneli kodla eşleştir.")
        self.wireless_address = QComboBox()
        import rei_wireless
        self.wireless_address.addItems(rei_wireless.addresses())
        selected = self.config.get("wireless_address", "")
        if selected:
            self.wireless_address.setCurrentText(selected)
        wireless.addRow("Bilgisayarın özel ağ adresi", self.wireless_address)
        self.wireless_info = QLineEdit()
        self.wireless_info.setReadOnly(True)
        wireless.addRow("Adres / sertifika", self.wireless_info)
        self.buttons(wireless, [("Kablosuz bağlantıyı aç", self.start_wireless),
                               ("Kablosuz bağlantıyı kapat", self.stop_wireless),
                               ("Bağlantı bilgilerini göster", self.show_wireless)])
        box.addStretch()
        self.status = QLabel("Hazır. Alanlar boşsa henüz bağlantı kurulmamış olabilir.")
        self.status.setWordWrap(True)
        self.status.setTextInteractionFlags(Qt.TextSelectableByMouse)
        outer.addWidget(self.status)
        save = QPushButton("Ayarları şifreli kaydet")
        save.clicked.connect(self.save_clicked)
        outer.addWidget(save)

    def group(self, box, title, text):
        group = QGroupBox(title)
        form = QFormLayout(group)
        note = QLabel(text)
        note.setWordWrap(True)
        form.addRow(note)
        box.addWidget(group)
        return form

    def field(self, form, key, label, secret=False, values=False):
        stored = self.config.get(key, "")
        value = ", ".join(stored) if values and isinstance(stored, list) else str(stored)
        field = QLineEdit("" if secret else value)
        if secret:
            field.setEchoMode(QLineEdit.Password)
            field.setPlaceholderText("Kayıtlı; değiştirmek için yeni anahtarı gir" if stored else "Anahtarı buraya gir")
        self.fields[key] = (field, secret, values)
        form.addRow(label, field)

    def buttons(self, form, items):
        row = QHBoxLayout()
        for title, callback in items:
            button = QPushButton(title)
            button.clicked.connect(callback)
            row.addWidget(button)
        form.addRow(row)

    def save(self):
        changes = {}
        for key, field in (("telegram_incoming", self.telegram_incoming), ("discord_incoming", self.discord_incoming)):
            if field.isChecked() != bool(self.config.get(key)):
                changes[key] = field.isChecked()
                if field.isChecked():
                    changes[key.replace("incoming", "accept_after")] = int(time.time())
        if self.phone_enabled.isChecked() != bool(self.config.get("phone_enabled")):
            changes["phone_enabled"] = self.phone_enabled.isChecked()
        for key, (field, secret, values) in self.fields.items():
            value = field.text().strip()
            if secret and not value:
                continue
            parsed = [v.strip() for v in value.split(",") if v.strip()] if values else value
            if parsed != self.config.get(key, [] if values else ""):
                changes[key] = parsed
        for key in ("telegram_chats", "discord_channels", "discord_users"):
            for value in changes.get(key, self.config.get(key, [])):
                core.numeric_id(value)
        core.update_config(changes)
        self.config = core.load_config()
        for key, (field, secret, _) in self.fields.items():
            if secret and self.config.get(key):
                field.clear()
                field.setPlaceholderText("Kayıtlı; değiştirmek için yeni anahtarı gir")
            elif not secret:
                stored = self.config.get(key, "")
                field.setText(", ".join(stored) if isinstance(stored, list) else str(stored))
        self.phone_enabled.setChecked(bool(self.config.get("phone_enabled")))
        self.status.setText("Ayarlar şifreli kaydedildi. Bağlantıyı test ederek doğrula.")

    def start_wireless(self):
        address = self.wireless_address.currentText()
        if QMessageBox.question(self, "Kablosuz telefon erişimi", "REI, " + address +
            " adresinde sertifikalı telefon bağlantısını açacak. Telefon eşleştirme ve mevcut işlem onayları korunur. Açılsın mı?") != QMessageBox.Yes:
            return
        def enable(cancel):
            import rei_wireless
            result = rei_wireless.start(address)
            core.update_config({"wireless_enabled": True, "wireless_address": address, "companion_enabled": True})
            return result
        self.run_job(enable)

    def open_whatsapp_agent(self):
        if not core.computer_access.full_access_enabled():
            self.status.setText("Önce ana panelde oturumluk bilgisayar erişimini aç.")
            return
        def open_session(cancel):
            from agent.rei_hub import get_hub
            return get_hub().browser.call({"action": "open", "url": "https://web.whatsapp.com/"})
        self.run_job(open_session)

    def stop_wireless(self):
        def disable(cancel):
            import rei_wireless
            rei_wireless.stop()
            core.update_config({"wireless_enabled": False})
            return {"wireless_enabled": False}
        self.run_job(disable)

    def show_wireless(self):
        import rei_wireless
        state = rei_wireless.status()
        self.wireless_info.setText(state.get("url", "Kapalı") + "  " + state.get("certificate_sha256", ""))
        self.status.setText("Telefonda Bağlantı bölümüne adresi ve sertifika özetini gir. Sertifika özeti gizli anahtar değildir.")

    def save_clicked(self):
        try:
            self.save()
        except (ValueError, core.ConnectionError) as exc:
            self.status.setText(str(exc))

    def run_job(self, operation):
        if self.active:
            self.status.setText("Önce mevcut bağlantı işlemini tamamla.")
            return
        try:
            self.save()
        except (ValueError, core.ConnectionError) as exc:
            self.status.setText(str(exc))
            return
        job = Job(operation)
        self.active.add(job)
        _jobs.add(job)
        job.result.connect(self.status.setText)
        job.finished.connect(lambda: self.active.discard(job))
        job.finished.connect(lambda: _jobs.discard(job))
        job.finished.connect(job.deleteLater)
        job.start()
        self.status.setText("Bağlantı kontrol ediliyor…")

    def test(self, service):
        operations = {"telegram": lambda: core.test_telegram(),
            "discord": lambda: {"connected": bool(core.discord_request("GET", "users/@me").get("bot"))},
            "spotify": lambda: core.spotify_control({"action": "state"}),
            "phone": lambda: {"devices": core.AndroidPhone().devices()}}
        self.run_job(lambda cancel: operations[service]())

    def connect_spotify(self):
        try:
            self.save()
        except (ValueError, core.ConnectionError) as exc:
            self.status.setText(str(exc))
            return
        if not self.config.get("spotify_client_id"):
            core.brave_open("https://developer.spotify.com/dashboard/create")
            self.status.setText("Spotify uygulama kurulumunu açtım. Uygulamanın Client ID değerini bu panele ekle; ardından tekrar Bağla'yı seç.")
            return
        answer = QMessageBox.question(self, "Spotify erişimi",
            "Spotify, çalan parçayı ve cihazları okuma ve oynatmayı kontrol etme izinlerini isteyecek. Mevcut Premium hesabınla tarayıcıda onaylamaya devam edilsin mi?")
        if answer == QMessageBox.Yes:
            self.run_job(lambda cancel: core.spotify_authorize(cancel))

    def import_telegram_clipboard(self):
        match = re.search(r"[0-9]{6,12}:[A-Za-z0-9_-]{25,}", QApplication.clipboard().text())
        if not match:
            self.status.setText("Panoda bot anahtarı bulunamadı. BotFather'ın anahtar içeren mesajında Metni Kopyala'yı seç.")
            return
        self.fields["telegram_token"][0].setText(match.group(0))
        self.save_clicked()
        QApplication.clipboard().clear()
        self.status.setText("Telegram bot anahtarı gösterilmeden şifreli kaydedildi. Bağlantıyı test et.")

    def pair_mobile(self):
        import rei_companion_bridge as bridge
        if bridge._server is None:
            self.status.setText("Eşleştirme için bilgisayardaki REI ana uygulamasının güncel eklentiyle açık olması gerekir.")
            return
        code = bridge.create_pairing_code()
        self.status.setText("Telefondaki REI uygulamasına bu kodu gir: " + code + " · 5 dakika geçerli.")

    def choose_adb(self):
        path, _ = QFileDialog.getOpenFileName(self, "Android platform-tools adb.exe", "", "adb.exe (adb.exe)")
        if path:
            self.fields["adb_path"][0].setText(path)

    def closeEvent(self, event):
        for job in self.active:
            job.cancel.set()
        event.accept()


def show_panel():
    global _panel, _shutdown_hook
    if not _shutdown_hook:
        QApplication.instance().aboutToQuit.connect(stop_jobs)
        _shutdown_hook = True
    if _panel is None:
        _panel = ConnectionsPanel()
    _panel.show()
    _panel.raise_()
    _panel.activateWindow()
