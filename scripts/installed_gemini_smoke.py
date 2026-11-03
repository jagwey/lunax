"""Runs inside the frozen app on a disposable Windows CI runner, without real keys."""
import json
import os
import traceback
from pathlib import Path
from unittest.mock import patch, Mock

report = Path(os.environ['REI_GEMINI_TEST_REPORT'])
try:
    from PySide6.QtWidgets import QApplication
    from i18n.translator import init
    init('tr')
    app = QApplication([])
    app.setQuitOnLastWindowClosed(False)
    from core.secret_store import protect_bytes, unprotect_bytes
    sample = b'fake-ci-gemini-secret'
    ciphertext = protect_bytes(sample)
    assert sample not in ciphertext and unprotect_bytes(ciphertext) == sample
    from ui.settings_dialog import SettingsDialog
    with patch('audio.audio_manager.GlobalAudio.get_instance', side_effect=RuntimeError('No audio device in CI')):
        settings = SettingsDialog()
    page = settings._tts_page
    index = page.tts_mode_combo.findData('gemini_tts')
    assert index >= 0
    page.tts_mode_combo.setCurrentIndex(index)
    page.gemini_key_input.setText(sample.decode())
    page.gemini_voice_combo.setCurrentIndex(page.gemini_voice_combo.findData('Kore'))
    configured = page.get_values()
    assert configured['tts_mode'] == 'gemini_tts' and configured['gemini_tts_api_key'] == sample.decode()
    from tts.tts_factory import create_tts_provider
    import tts.tts_gemini as gemini
    configured['tts_fallback_provider'] = 'none'
    provider, mode = create_tts_provider(configured)
    assert mode == 'gemini_tts'
    stream = Mock()
    with patch.object(gemini, 'synthesize', return_value=b'\0\0') as api, \
         patch.object(gemini.GlobalAudio, 'open_stream', return_value=stream), \
         patch.object(gemini.GlobalAudio, 'close_stream') as close, \
         patch.object(gemini, 'get_output_device_index', return_value=None), \
         patch.object(gemini, 'write_pcm_chunks', return_value=True):
        assert provider.speak('Merhaba')
    api.assert_called_once_with('Merhaba', sample.decode(), 'Kore')
    close.assert_called_once_with(stream)
    settings.reject()
    app.processEvents()
    report.write_text(json.dumps({'ok': True, 'frozen_settings': True, 'dpapi': True,
                                  'provider_factory': True, 'mock_audio_playback': True}), encoding='utf-8')
except BaseException:
    report.write_text(json.dumps({'ok': False, 'error': traceback.format_exc()}), encoding='utf-8')
