"""Direct UI for the same bounded UIA/Brave adapters used by the agent."""
import json
from PySide6.QtWidgets import (QWidget, QVBoxLayout, QHBoxLayout, QComboBox,
    QLineEdit, QPlainTextEdit, QPushButton, QLabel)
from rei.agent_jobs import redact
from rei.computer_access import authorize_tool, full_access_enabled


class ComputerPanel(QWidget):
    def __init__(self, hub, controller, parent=None):
        super().__init__(parent)
        self.hub, self.controller = hub, controller
        self.snapshot = ""
        self.browser_snapshot = ""
        box = QVBoxLayout(self)
        box.addWidget(QLabel("Windows UI Automation · gözlemden alınan node ve snapshot kullanılır"))
        row = QHBoxLayout()
        self.hwnd = QLineEdit(); self.hwnd.setPlaceholderText("Pencere HWND · boşsa odaktaki kontrol")
        self.node = QLineEdit(); self.node.setPlaceholderText("Gözlemdeki node (n0…)")
        row.addWidget(self.hwnd); row.addWidget(self.node); box.addLayout(row)
        row = QHBoxLayout()
        for label, action in (("Pencereler", "windows"), ("Gözlemle", "observe"),
                              ("Odakla", "focus"), ("Tıkla", "invoke"), ("Metni gir", "set_value")):
            button = QPushButton(label)
            button.clicked.connect(lambda _checked=False, action=action: self.windows(action))
            row.addWidget(button)
        box.addLayout(row)
        box.addWidget(QLabel("Brave · REI'ye ayrı profil; kişisel tarayıcı oturumuna bağlanmaz"))
        self.url = QLineEdit("https://example.com")
        self.url.setPlaceholderText("HTTPS adresi / gözlemdeki hedef URL")
        box.addWidget(self.url)
        row = QHBoxLayout()
        self.tab = QComboBox(); self.tab.addItems([str(i) for i in range(20)])
        self.selector = QLineEdit(); self.selector.setPlaceholderText("Gözlemdeki benzersiz CSS seçici")
        row.addWidget(self.tab); row.addWidget(self.selector); box.addLayout(row)
        self.text = QLineEdit(); self.text.setPlaceholderText("Girilecek metin · parola veya dosya alanı desteklenmez")
        box.addWidget(self.text)
        row = QHBoxLayout()
        for label, action in (("Aç", "open"), ("Sekmeler", "tabs"), ("Sayfayı oku", "observe"),
                              ("Tıkla", "click"), ("Doldur", "fill"), ("Oturumu kapat", "stop")):
            button = QPushButton(label)
            button.clicked.connect(lambda _checked=False, action=action: self.browser(action))
            row.addWidget(button)
        box.addLayout(row)
        self.output = QPlainTextEdit(); self.output.setReadOnly(True)
        self.output.document().setMaximumBlockCount(600)
        self.output.setPlaceholderText("Gözlem çıktıları güvenilmeyen içeriktir. Tıklama, hedefin başarıyla tamamlandığını kanıtlamaz.")
        box.addWidget(self.output, 1)

    def execute(self, tool, args, adapter):
        # Confirmation can bridge to the UI; do not block the GUI with I/O or waits.
        def call():
            if not authorize_tool(tool, args):
                raise ValueError("Oturum erişimi kapalı veya işlem onaylanmadı.")
            if not full_access_enabled():
                raise ValueError("İşlem öncesinde erişim kapatıldı.")
            return adapter(args)
        self.controller.background(call, self.show_result)

    def show_result(self, result):
        if result.get("snapshot") and "url" in result:
            self.browser_snapshot = result["snapshot"]
        elif result.get("snapshot"):
            self.snapshot = result["snapshot"]
        self.output.setPlainText(redact(json.dumps(result, ensure_ascii=False, indent=2))[:32000])

    def windows(self, action):
        try:
            hwnd = int(self.hwnd.text() or "0")
        except ValueError:
            self.output.setPlainText("HWND bir sayı olmalı."); return
        args = {"action": action, "hwnd": hwnd, "snapshot": self.snapshot,
                "node": self.node.text(), "text": self.text.text()}
        self.execute("rei_windows", args, self.hub.windows.call)

    def browser(self, action):
        args = {"action": action, "url": self.url.text(), "expected_url": self.url.text(),
                "tab": int(self.tab.currentText()), "selector": self.selector.text(),
                "snapshot": self.browser_snapshot,
                "text": self.text.text(), "read_text": action == "observe"}
        self.execute("rei_browser", args, self.hub.browser.call)
