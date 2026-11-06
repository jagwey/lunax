"""Small, dependency-free adaptive filters and a bounded latest-frame mailbox."""
import math
import threading


class OneEuro:
    """Speed-adaptive low-pass filter (Casiez, Roussel & Vogel, CHI 2012).

    Independent implementation of the published algorithm, using measured timestamps.
    """
    def __init__(self, min_cutoff=1.0, beta=0.08, derivative_cutoff=1.0):
        self.min_cutoff, self.beta, self.derivative_cutoff = min_cutoff, beta, derivative_cutoff
        self.reset()

    def reset(self):
        self.time = self.raw = self.value = None
        self.derivative = 0.0

    @staticmethod
    def alpha(cutoff, dt):
        return 1.0 / (1.0 + 1.0 / (2 * math.pi * max(.001, cutoff) * dt))

    def update(self, value, now):
        if not math.isfinite(value) or not math.isfinite(now):
            raise ValueError("Filter input must be finite")
        if self.time is None or now - self.time > .5:
            self.time, self.raw, self.value, self.derivative = now, value, value, 0.0
            return value
        dt = now - self.time
        if dt <= 0:
            return self.value
        derivative = (value - self.raw) / dt
        da = self.alpha(self.derivative_cutoff, dt)
        self.derivative += da * (derivative - self.derivative)
        a = self.alpha(self.min_cutoff + self.beta * abs(self.derivative), dt)
        self.value += a * (value - self.value)
        self.time, self.raw = now, value
        return self.value


class LatestFrame:
    """One frame + one outstanding notification; no growing GUI image queue."""
    def __init__(self):
        self._lock = threading.Lock()
        self._frame = None
        self._pending = False
        self.replaced = 0

    def publish(self, frame):
        with self._lock:
            if self._frame is not None:
                self.replaced += 1
            self._frame = frame
            notify = not self._pending
            self._pending = True
            return notify

    def take(self):
        with self._lock:
            frame, self._frame = self._frame, None
            self._pending = False
            return frame
