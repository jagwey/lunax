"""Lightweight timing metrics for the camera and gesture pipeline."""
from __future__ import annotations

from dataclasses import dataclass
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
        self._totals = {
            "capture": 0,
            "inference": 0,
            "gesture": 0,
            "input": 0,
            "ui": 0,
            "total": 0,
        }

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
        self._frames += 1
        for key, value in {
            "capture": capture_ms,
            "inference": inference_ms,
            "gesture": gesture_ms,
            "input": input_ms,
            "ui": ui_ms,
            "total": total_ms,
        }.items():
            self._totals[key] += max(0.0, float(value))

    def snapshot(self) -> HandPerformanceSnapshot:
        count = max(1, self._frames)
        elapsed = max((perf_counter_ns() - self._started_ns) / 1_000_000_000, 1e-9)
        return HandPerformanceSnapshot(
            frames=self._frames,
            fps=self._frames / elapsed,
            capture_ms=self._totals["capture"] / count,
            inference_ms=self._totals["inference"] / count,
            gesture_ms=self._totals["gesture"] / count,
            input_ms=self._totals["input"] / count,
            ui_ms=self._totals["ui"] / count,
            total_ms=self._totals["total"] / count,
        )
