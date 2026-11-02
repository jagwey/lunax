"""Optional STT adapter; requires a pre-existing local model, never downloads one."""
from pathlib import Path


class TurkishWhisper:
    def __init__(self, model_directory: Path, *, enabled=False):
        self.directory = model_directory.resolve(strict=True)
        self.enabled = enabled
        self._model = None

    def transcribe(self, audio_path: str, language: str = "tr") -> str:
        if not self.enabled:
            raise PermissionError("Ses girişi kapalı")
        if language != "tr":
            raise ValueError("Bu adaptör Türkçe için yapılandırıldı")
        if self._model is None:
            from faster_whisper import WhisperModel
            self._model = WhisperModel(str(self.directory), device="cpu", compute_type="int8",
                                      local_files_only=True)
        segments, _ = self._model.transcribe(audio_path, language="tr", vad_filter=True)
        return " ".join(segment.text.strip() for segment in segments)
