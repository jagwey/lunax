"""Runs on a GitHub Windows runner, never installs or starts models/audio."""
from pathlib import Path
import os
import sys
import tempfile
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "desktop"))
sys.path.insert(0, str(ROOT))
os.environ["QT_QPA_PLATFORM"] = "offscreen"


def main():
    with tempfile.TemporaryDirectory() as directory:
        os.environ["REI_APP_DATA_DIR"] = directory
        from PySide6.QtWidgets import QApplication
        from PySide6.QtGui import QIcon
        from PySide6.QtCore import QTimer
        from i18n.translator import init, _
        init("tr")
        app = QApplication([])
        from ui.character_widget import CharacterWidget
        with patch.object(CharacterWidget, "_enforce_topmost"):
            character = CharacterWidget()
        assert character.height() == 112
        assert len(character.animations) == 9
        assert all(paths == [str(ROOT / "desktop/images/rei.png")] for paths in character.animations.values())
        assert character.label.pixmap() is not None
        from ui.tray_icon import SystemTrayIcon
        tray = SystemTrayIcon(QIcon(str(ROOT / "desktop/icon.png")))
        tray.set_character_widget(character)
        labels = [action.text() for action in tray.menu.actions()]
        assert "Ayarlar" in labels and "Çıkış" in labels, labels
        assert _("💬 텍스트 대화") == "💬 Yazılı sohbet"
        from ui.settings_dialog import SettingsDialog
        # Device detection is not needed to verify rendering and must not probe audio.
        with patch("audio.audio_manager.GlobalAudio.get_instance", side_effect=RuntimeError("No audio in UI smoke")):
            settings = SettingsDialog()
        assert settings.windowTitle() == "REI ayarları"
        assert settings.lang_combo.currentData() == "tr"
        assert settings._tts_page.edge_voice_combo.currentData() == "tr-TR-AhmetNeural"
        tab_names = [settings.tabs.tabText(i) for i in range(settings.tabs.count())]
        assert "Yapay zekâ ayarları" in tab_names, tab_names
        settings.show()
        app.processEvents()
        artifacts = ROOT / "ui-artifacts"
        artifacts.mkdir(exist_ok=True)
        settings.grab().save(str(artifacts / "rei-turkce-ayarlar.png"))
        character.grab().save(str(artifacts / "rei-karakter.png"))
        settings.reject()
        settings.deleteLater()
        character.cleanup()
        character.close()
        app.processEvents()
        print("Turkish menu, settings, voice selection and original mascot: OK")


if __name__ == "__main__":
    main()
