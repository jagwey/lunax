"""Hardware-independent ports and gesture processing, not a camera driver."""
from dataclasses import dataclass
import math
from typing import Protocol


class SpeechInput(Protocol):
    def transcribe(self, audio_path: str, language: str = "tr") -> str: ...


class SpeechOutput(Protocol):
    def speak(self, text: str, language: str = "tr-TR") -> None: ...


class ScreenObserver(Protocol):
    def observe(self) -> dict: ...


@dataclass
class GestureFilter:
    """Normalized pointer EMA plus pinch hysteresis; never injects OS input."""
    alpha: float = 0.35
    close: float = 0.04
    release: float = 0.07
    point: tuple[float, float] | None = None
    pinched: bool = False

    def __post_init__(self):
        if not 0 < self.alpha <= 1 or not 0 <= self.close < self.release:
            raise ValueError("Geçersiz el filtresi ayarı")

    def update(self, x: float, y: float, pinch_distance: float, *, enabled=False, gaming=False):
        if not enabled or gaming:
            self.point, self.pinched = None, False
            return None
        if not all(math.isfinite(v) for v in (x, y, pinch_distance)) or pinch_distance < 0:
            raise ValueError("Geçersiz el koordinatı")
        x, y = min(1, max(0, x)), min(1, max(0, y))
        if self.point is not None:
            x, y = tuple(old + self.alpha * (new - old) for old, new in zip(self.point, (x, y)))
        self.point = (x, y)
        click = not self.pinched and pinch_distance < self.close
        if click:
            self.pinched = True
        elif pinch_distance > self.release:
            self.pinched = False
        return {"pointer": self.point, "click": click}
