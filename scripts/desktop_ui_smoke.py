"""Runs on a GitHub Windows runner, never installs or starts models/audio."""
from pathlib import Path
import os
import sys
import tempfile
import traceback
import faulthandler
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "desktop"))
sys.path.insert(0, str(ROOT))
os.environ["QT_QPA_PLATFORM"] = "offscreen"


def main():
    faulthandler.enable(file=sys.__stderr__)
    with tempfile.TemporaryDirectory() as directory:
        os.environ["REI_APP_DATA_DIR"] = directory
        from PySide6.QtWidgets import QApplication, QLabel
        from PySide6.QtGui import QIcon, QFontDatabase, QFont, QRawFont
        from PySide6.QtCore import QTimer
        from i18n.translator import init, _
        init("tr")
        app = QApplication([])
        app.setQuitOnLastWindowClosed(False)
        # The Windows offscreen plugin doesn't enumerate installed system fonts.
        # Register an existing system font; no font is downloaded or redistributed.
        system_font = Path(os.environ["WINDIR"]) / "Fonts/segoeui.ttf"
        if not system_font.exists():
            system_font = Path(os.environ["WINDIR"]) / "Fonts/arial.ttf"
        font_id = QFontDatabase.addApplicationFont(str(system_font))
        assert font_id >= 0, system_font
        family = QFontDatabase.applicationFontFamilies(font_id)[0]
        font = QFont(family, 10)
        app.setFont(font)
        raw_font = QRawFont.fromFont(font)
        assert all(raw_font.supportsCharacter(c) for c in "REI Türkçe şğıİ"), family
        from ui.character_widget import CharacterWidget
        from ui.window_outline import outline_color
        assert outline_color('#ffffff').name() == '#0053bf'
        assert outline_color('rgba(10,20,30,255)').name() == '#00f0ff'
        with patch.object(CharacterWidget, "_enforce_topmost"):
            character = CharacterWidget()
        from PySide6.QtCore import QRect
        import time
        character.icon_perches.rects = [QRect(character.x(), character.y()+character.height()+30, 120, 40)]
        character.icon_perches.updated = time.monotonic()
        expected = character.y()+30+character.ground_offset
        assert character.icon_perches.ground(character.height(), 99999) == expected
        character.icon_perches.rects = []
        character.wind_companion.resize(character.size())
        assert not character.wind_companion.grab().isNull()
        from ui.speech_bubble import _plain_bubble_text
        assert "진지" not in _plain_bubble_text("(진지) Merhaba")
        assert character.height() == 160
        assert len(character.animations) == 20
        assert all(len(paths) >= 2 for paths in character.animations.values())
        for animation in ("wind_skill", "glide", "plunge", "landing"):
            assert len(character.animations[animation]) == 4
        from ui.mascot_atlas import verify_atlas
        atlas_status = verify_atlas()
        assert atlas_status["animation_groups"] >= 11
        assert atlas_status["pose_names"] >= atlas_status["animation_groups"]
        from ui.mascot_preview import MascotPreview
        preview = MascotPreview()
        for index in range(7):
            preview.selector.setCurrentIndex(index)
            preview.reset()
            preview.advance()
            assert preview.index == 1 and preview.timer.isActive()
        preview.done(0)
        assert not preview.timer.isActive()
        preview.deleteLater()
        character.frame_index = 0
        character.update_frame()
        open_eyes = character.label.pixmap().toImage()
        character.frame_index = 1
        character.update_frame()
        assert character.label.pixmap().toImage() != open_eyes, "Blink frame did not change"
        character.frame_index = 0
        character.update_frame()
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
        assert 'Entegrasyonlar' in tab_names
        llm = settings._llm_page
        llm.llm_provider_combo.setCurrentIndex(llm.llm_provider_combo.findData('nvidia_nim'))
        llm.quick_key_input.textEdited.emit('example-test-key')
        assert llm._llm_key_inputs['nvidia_nim'].text() == 'example-test-key'
        llm._models_received('nvidia_nim', ['example/model'], '')
        llm.model_list.setCurrentIndex(1)
        assert llm.llm_model_input.text() == 'example/model'
        tts = settings._tts_page
        tts.tts_mode_combo.setCurrentIndex(tts.tts_mode_combo.findData('gemini_tts'))
        tts.gemini_key_input.setText('example-voice-key')
        tts.gemini_voice_combo.setCurrentIndex(tts.gemini_voice_combo.findData('Puck'))
        assert settings._agent_page.google_group.parent() is not None
        settings.admin_on_start.setChecked(True)
        with patch('ui.settings_dialog.ConfigManager.load_settings', return_value=dict(settings.original_settings)), \
             patch('ui.settings_dialog.ConfigManager.save_settings', return_value=True) as saved, \
             patch('ui.settings_dialog.refresh_activity_monitor'), \
             patch.object(settings, 'character_settings_changed', return_value=False), \
             patch.object(settings, 'theme_settings_changed', return_value=False), \
             patch.object(settings, 'accept'), patch('threading.Thread'):
            settings._save()
        values = saved.call_args.args[0]
        assert values['nvidia_nim_api_key'] == 'example-test-key'
        assert values['llm_provider'] == 'nvidia_nim' and values['llm_model'] == 'example/model'
        assert values['request_admin_on_start'] is True
        assert values['tts_mode'] == 'gemini_tts' and values['gemini_tts_api_key'] == 'example-voice-key'
        assert values['gemini_tts_voice'] == 'Puck'
        settings.show()
        assert any("Yüklü sürüm" in label.text() for label in settings._update_page.findChildren(QLabel))
        from core import update_checker_rei as updater
        from types import SimpleNamespace
        state = {"notified_version": "9.9.9"}  # A new launch still reminds the user.
        notices = []
        checker = updater.UpdateChecker(SimpleNamespace(showMessage=lambda *args: notices.append(args)))
        release = SimpleNamespace(version="9.9.9", notes_url="https://github.com/jagwey/rei/releases/tag/v9.9.9")
        def save_update(changes):
            state.update(changes)
            return dict(state)
        with patch.object(updater, "get_update_status", side_effect=lambda: dict(state)), \
             patch.object(updater, "_save", side_effect=save_update), \
             patch.object(updater, "latest_release", return_value=release), \
             patch.object(updater.ConfigManager, "get", return_value=False), \
             patch.object(updater, "is_release_build", return_value=True), \
             patch.object(updater.threading, "Thread") as update_thread:
            assert checker.check_now() is False
            assert checker.check_now(manual=True) is True
            assert checker.check_now(manual=True) is False
            checker._worker()
            assert state["pending_version"] == "9.9.9" and len(notices) == 1
            assert not checker.checking and update_thread.return_value.start.called
            checker.checking = True
            checker._received((release, None, None, False))
            assert checker.checking
            checker._received((None, None, "Ağ hatası"))
            assert not checker.checking and state["last_error"] == "Ağ hatası"
            state.clear(); notices.clear(); checker.checking = True; checker.notified_version = None
            checker.is_busy = lambda: True
            def stage_after_notice(*args):
                assert notices and checker.checking
                return ROOT / "verified-setup.exe"
            with patch.object(updater.ConfigManager, "get", return_value=True), \
                 patch.object(updater, "installed_location", return_value=True), \
                 patch.object(updater, "stage_installer", side_effect=stage_after_notice):
                checker._worker()
            assert checker.staged and not checker.checking
        checker.stop()
        QTimer.singleShot(1500, app.quit)
        app.exec()
        app.processEvents()
        artifacts = ROOT / "ui-artifacts"
        artifacts.mkdir(exist_ok=True)
        settings.grab().save(str(artifacts / "rei-turkce-ayarlar.png"))
        character.grab().save(str(artifacts / "rei-karakter.png"))
        from ui.jarvis_window import JarvisWindow
        command_center = JarvisWindow(None, character)
        from rei.computer_access import set_full_access
        request = "Rei, Brave'i aç, GitHub profilime git ve bilgisayarımdaki REI projesinin klasörünü göster."
        with patch('ui.quick_workflow_action.run_workflow') as dispatch:
            command_center.command.setText(request)
            command_center.send()
            dispatch.assert_not_called()
            assert "Tam bilgisayar erişimi" in command_center.transcript.toPlainText()
            set_full_access(True)
            try:
                from rei.quick_workflow import Launch
                plan = [Launch('browser', ('brave.exe', 'https://github.com/jagwey')),
                        Launch('project', ('explorer.exe', str(ROOT)))]
                dispatch.return_value = [{'step': s.kind, 'status': 'dispatched'} for s in plan]
                with patch('ui.quick_workflow_action.plan_workflow', return_value=plan):
                    command_center.command.setText(request)
                    command_center.send()
                dispatch.assert_called_once()
                assert "ayrıca doğrulanmalıdır" in command_center.transcript.toPlainText()
                assert not command_center.workers  # No LLM/audio/network worker.
            finally:
                set_full_access(False)
        with patch('threading.Thread') as speech_thread:
            command_center.read_responses.setChecked(True)
            command_center.receive_response('Deneme yanıtı')
            assert speech_thread.return_value.start.called
            speech_thread.reset_mock()
            command_center.read_responses.setChecked(False)
            command_center.receive_response('Sessiz yanıt')
            speech_thread.assert_not_called()
        command_center.show_center()
        app.processEvents()
        assert command_center.camera is None
        assert not command_center.full_access.isChecked()
        assert not command_center.gesture_enabled.isChecked()
        assert not command_center.centralWidget().background.isNull(), "HUD background missing"
        assert len(command_center.clock.text()) == 8 and command_center.clock.text().count(":") == 2
        assert "%" in command_center.telemetry.bars["cpu"][0].text()
        command_center.handle_game_change({"enabled": True})
        assert command_center.reactor.timer.interval() == 180 and command_center.game_button.isChecked()
        command_center.handle_game_change({"enabled": False})
        assert command_center.reactor.timer.interval() == 50 and not command_center.game_button.isChecked()
        assert command_center.preview.geometry().bottom() < command_center.camera_button.geometry().top()
        assert command_center.transcript.geometry().bottom() < command_center.progress.geometry().top()
        command_center.grab().save(str(artifacts / "rei-jarvis-panel.png"))
        command_center.resize(960, 680)
        app.processEvents()
        assert command_center.preview.geometry().bottom() < command_center.camera_button.geometry().top()
        assert command_center.transcript.geometry().bottom() < command_center.progress.geometry().top()
        assert command_center.reactor.geometry().bottom() < command_center.console_panel.geometry().top()
        assert command_center.camera_scroll.verticalScrollBar().maximum() > 0
        command_center.show_robot()
        assert not command_center.isVisible()
        command_center.show_center()
        quit_watchdog = QTimer()
        quit_watchdog.setSingleShot(True)
        quit_watchdog.timeout.connect(lambda: app.exit(23))
        quit_watchdog.start(2000)
        QTimer.singleShot(0, app.quit)
        quit_result = app.exec()
        quit_watchdog.stop()
        assert quit_result == 0 and command_center.shutting_down, "Application Quit was blocked by robot-mode close handling"
        command_center.cleanup()
        command_center.deleteLater()
        settings.reject()
        print("Settings workers stopped", flush=True)
        settings.deleteLater()
        character.cleanup()
        character.close()
        app.processEvents()
        import shiboken6
        for widget in (settings, character, tray):
            if shiboken6.isValid(widget):
                shiboken6.delete(widget)
        print("Widgets released", flush=True)
        app.quit()
        app.processEvents()
        shiboken6.delete(app)
        print("Qt released", flush=True)
        print("Turkish menu, settings, voice selection and original mascot: OK")
    print("Temporary runtime cleanup: OK", flush=True)


if __name__ == "__main__":
    try:
        main()
    except BaseException:
        traceback.print_exc(file=sys.__stderr__)
        raise
