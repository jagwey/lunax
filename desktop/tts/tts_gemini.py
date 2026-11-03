"""Gemini TTS provider using in-memory 24 kHz PCM playback."""
import logging
import threading
import pyaudio
from PySide6.QtCore import QObject, Signal
from audio.audio_manager import GlobalAudio, get_audio_output_lock, get_output_device_index
from rei.gemini_tts import synthesize, GeminiTTSError
from tts.pcm_playback import write_pcm_chunks


class GeminiTTS(QObject):
    playback_finished = Signal()

    def __init__(self, api_key, voice='Kore', tts_volume=1.0):
        super().__init__()
        if not api_key:
            raise ValueError('Google ses API anahtarını Ses ayarlarına gir.')
        self.api_key, self.voice, self.tts_volume = api_key, voice, tts_volume
        self.is_playing = False
        self.last_error = ''
        self._lock = threading.Lock()
        self._stop = None

    def speak(self, text, emotion=None, stop_event=None):
        stop = stop_event or threading.Event()
        with self._lock:
            self._stop, self.is_playing = stop, True
        self.last_error = ''
        try:
            text = str(text or '').strip()
            if not text:
                return False
            for offset in range(0, len(text), 4000):
                if stop.is_set():
                    return False
                pcm = synthesize(text[offset:offset+4000], self.api_key, self.voice)
                if stop.is_set():
                    return False
                stream = GlobalAudio.open_stream(format=pyaudio.paInt16, channels=1, rate=24000,
                    output=True, output_device_index=get_output_device_index())
                try:
                    if not write_pcm_chunks(stream, pcm, stop, 24000, volume=self.tts_volume):
                        return False
                finally:
                    with get_audio_output_lock():
                        GlobalAudio.close_stream(stream)
            return True
        except GeminiTTSError as error:
            self.last_error = str(error)
            logging.warning('Gemini ses: %s', self.last_error)
            return False
        except Exception:
            self.last_error = 'Ses çıkışı başlatılamadı. Ses aygıtını kontrol et.'
            logging.exception('Gemini ses oynatma hatası')
            return False
        finally:
            with self._lock:
                if self._stop is stop:
                    self._stop, self.is_playing = None, False
            self.playback_finished.emit()

    def stop(self):
        with self._lock:
            if self._stop:
                self._stop.set()

    def cleanup(self):
        self.stop()
