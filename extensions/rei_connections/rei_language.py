"""Visible Turkish/English selection for the installed desktop app."""
from PySide6.QtWidgets import QApplication, QWidget, QAbstractButton, QLabel, QGroupBox, QTabWidget, QComboBox
from core.config_manager import ConfigManager
from i18n import translator


def apply_language(language):
    if language not in {"tr", "en"}:
        return
    old = translator.JsonTranslations("tr")
    english_to_turkish = old.messages
    turkish_to_english = {value: key for key, value in english_to_turkish.items()}
    def translated(text):
        if language == "tr":
            return english_to_turkish.get(text, text)
        return turkish_to_english.get(text, text)
    ConfigManager.set_value("language", language)
    translator.set_language(language)
    app = QApplication.instance()
    if app is None:
        return
    for window in app.topLevelWidgets():
        window.setWindowTitle(translated(window.windowTitle()))
        for widget in window.findChildren(QWidget):
            if isinstance(widget, (QLabel, QAbstractButton)):
                widget.setText(translated(widget.text()))
            elif isinstance(widget, QGroupBox):
                widget.setTitle(translated(widget.title()))
            elif isinstance(widget, QTabWidget):
                for index in range(widget.count()):
                    widget.setTabText(index, translated(widget.tabText(index)))
            elif isinstance(widget, QComboBox):
                for index in range(widget.count()):
                    value = widget.itemData(index)
                    if not isinstance(value, str) or value not in {"tr", "en", "ko", "ja"}:
                        widget.setItemText(index, translated(widget.itemText(index)))
