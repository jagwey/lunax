"""Lightweight timing metrics for the camera and gesture pipeline."""
from __future__ import annotations

from dataclasses import dataclass
from collections import deque
from time import perf_counter_ns


@dataclass(frozen=True)
class HandPerformanceSnapshot:
    frames: int
    fps: float
    capture_ms: float
    inference_ms: float
    gesture_ms: float
    input_ms: float
    ui_ms: float
    total_ms: float


class HandPerformance:
    def __init__(self, window: int = 60) -> None:
        self.window = max(1, int(window))
        self._started_ns = perf_counter_ns()
        self._last_frame_ns = self._started_ns
        self._frames = 0
        self._samples = deque(maxlen=self.window)

    @staticmethod
    def elapsed_ms(start_ns: int) -> float:
        return (perf_counter_ns() - start_ns) / 1_000_000

    def record(
        self,
        *,
        capture_ms: float,
        inference_ms: float,
        gesture_ms: float,
        input_ms: float,
        ui_ms: float,
        total_ms: float,
    ) -> None:
        sample = {
            "capture": capture_ms,
            "inference": inference_ms,
            "gesture": gesture_ms,
            "input": input_ms,
            "ui": ui_ms,
            "total": total_ms,
        }
        self._frames += 1
        self._samples.append({key: max(0.0, float(value)) for key, value in sample.items()})

    def snapshot(self) -> HandPerformanceSnapshot:
        samples = tuple(self._samples)
        count = max(1, len(samples))
        elapsed = max((perf_counter_ns() - self._started_ns) / 1_000_000_000, 1e-9)
        totals = {
            key: sum(sample[key] for sample in samples)
            for key in ("capture", "inference", "gesture", "input", "ui", "total")
        }
        return HandPerformanceSnapshot(
            frames=self._frames,
            fps=self._frames / elapsed,
            capture_ms=totals["capture"] / count,
            inference_ms=totals["inference"] / count,
            gesture_ms=totals["gesture"] / count,
            input_ms=totals["input"] / count,
            ui_ms=totals["ui"] / count,
            total_ms=totals["total"] / count,
        )
