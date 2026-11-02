"""REI additions: marshal Ari worker events to Qt, journal metadata, notify once."""
from PySide6.QtCore import QObject, QTimer, Signal, Slot
from PySide6.QtWidgets import QDialog, QVBoxLayout, QPlainTextEdit, QPushButton
from core.resource_manager import ResourceManager
from rei.core import Journal
from rei.desktop_events import DesktopEvents


class ReiBridge(QObject):
    completion = Signal(object)
    gaming = Signal(object)

    def __init__(self, tray, character, plugin_manager):
        super().__init__()
        self.tray, self.character = tray, character
        self.journal = Journal(ResourceManager.get_runtime_path("rei_tasks.db"))
        self.events = DesktopEvents(self.journal)
        self.completion.connect(self.on_complete)
        self.gaming.connect(self.on_gaming)
        self.unsubscribers = [
            plugin_manager.subscribe_event("on_agent_complete", self.completion.emit),
            plugin_manager.subscribe_event("on_game_mode_change", self.gaming.emit),
        ]
        if tray is not None:
            tray.add_plugin_menu_action("📋 REI görev geçmişi", self.show_history)
        self.timer = QTimer(self)
        self.timer.timeout.connect(self.deliver)
        self.timer.start(1500)

    @Slot(object)
    def on_complete(self, payload):
        if isinstance(payload, dict):
            self.events.completed(payload)
            self.deliver()

    @Slot(object)
    def on_gaming(self, payload):
        if isinstance(payload, dict):
            self.events.game_mode(payload)

    def deliver(self):
        if not self.events.engine.gaming and self.tray is not None:
            self.journal.deliver(lambda task_id, message: self.tray.showMessage("REI", message))

    def show_history(self):
        dialog = QDialog()
        dialog.setWindowTitle("REI görev geçmişi")
        dialog.resize(560, 340)
        layout = QVBoxLayout(dialog)
        text = QPlainTextEdit()
        text.setReadOnly(True)
        labels = {"succeeded": "Tamamlandı", "failed": "Başarısız", "interrupted": "Kesintiye uğradı"}
        rows = self.journal.db.execute("SELECT id,status FROM tasks ORDER BY rowid DESC LIMIT 100").fetchall()
        text.setPlainText("\n".join(f"{task_id[:8]} — {labels.get(status, status)}" for task_id, status in rows)
                          or "Henüz tamamlanan görev yok.")
        layout.addWidget(text)
        button = QPushButton("Kapat")
        button.clicked.connect(dialog.accept)
        layout.addWidget(button)
        dialog.exec()

    def close(self):
        self.timer.stop()
        for unsubscribe in self.unsubscribers:
            unsubscribe()
        self.journal.close()
