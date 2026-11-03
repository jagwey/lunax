import sys
import types
import unittest
from unittest.mock import Mock, patch

sys.modules.setdefault('pyaudio', types.SimpleNamespace(paInt16=8))
from tts import tts_gemini
from tts.tts_factory import create_tts_provider
from rei.gemini_tts import GeminiTTSError


class GeminiProviderTests(unittest.TestCase):
    def test_factory_uses_configured_key_and_playback(self):
        settings = {'tts_mode': 'gemini_tts', 'gemini_tts_api_key': 'fake-key',
                    'gemini_tts_voice': 'Puck', 'tts_fallback_provider': 'none'}
        provider, mode = create_tts_provider(settings)
        self.assertEqual(mode, 'gemini_tts')
        stream = Mock()
        with patch.object(tts_gemini, 'synthesize', return_value=b'\x00\x00') as synthesize, \
             patch.object(tts_gemini.GlobalAudio, 'open_stream', return_value=stream), \
             patch.object(tts_gemini.GlobalAudio, 'close_stream') as close, \
             patch.object(tts_gemini, 'get_output_device_index', return_value=None), \
             patch.object(tts_gemini, 'write_pcm_chunks', return_value=True):
            self.assertTrue(provider.speak('Merhaba'))
        synthesize.assert_called_once_with('Merhaba', 'fake-key', 'Puck')
        close.assert_called_once_with(stream)
        self.assertFalse(provider.is_playing)

    def test_api_errors_are_safe_and_visible(self):
        provider = tts_gemini.GeminiTTS('fake-key')
        with patch.object(tts_gemini, 'synthesize', side_effect=GeminiTTSError('Kota doldu')):
            self.assertFalse(provider.speak('Merhaba'))
        self.assertEqual(provider.last_error, 'Kota doldu')
        self.assertFalse(provider.is_playing)
