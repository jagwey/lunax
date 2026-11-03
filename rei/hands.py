"""Camera-independent 21-landmark gesture state machine; never injects OS events."""
from dataclasses import dataclass
import math


@dataclass(frozen=True)
class HandEvent:
    kind: str
    value: object = None


def _map(point):
    return tuple(min(.995, max(.005, (v - .12) / .76)) for v in point[:2])


class HandController:
    def __init__(self, smoothing=0.3, click_hold=0.75, lost_grace=0.25, pause_hold=1.5, fling_speed=0.9):
        self.smoothing = smoothing
        self.click_hold = click_hold
        # MediaPipe drops single frames while fingers overlap (pinch, fist); keep state briefly.
        self.lost_grace = lost_grace
        self.pause_hold = pause_hold
        self.fling_speed = fling_speed
        self.paused = False
        self.pointer = None
        self.pinch_started = None
        self.dragging = False
        self.right_pinch = False
        self.scroll_y = None
        self.pose = None
        self.pose_since = 0.0
        self.pose_fired = False
        self.window_dragging = False
        self.window_anchor = None
        self.window_trail = []
        self.lost_since = None

    def reset(self):
        events = [HandEvent("up")] if self.dragging else []
        if self.window_dragging:
            events.append(HandEvent("window_end", 0))
        self.pointer = self.pinch_started = self.scroll_y = self.window_anchor = self.lost_since = None
        self.dragging = self.right_pinch = False
        self.window_dragging = False
        self.window_trail = []
        self.pose = None
        return events

    def _lost(self, now):
        if self.lost_since is None:
            self.lost_since = now
        return self.reset() if now - self.lost_since >= self.lost_grace else []

    def _smooth(self, new):
        if self.pointer is None:
            self.pointer = new
            return new
        moved = math.dist(self.pointer, new)
        if moved < .0015:  # dead zone: hold still against landmark jitter
            return self.pointer
        alpha = min(1.0, self.smoothing + moved * 6)  # fast motion follows, slow motion stays steady
        self.pointer = tuple(old + alpha * (value - old) for old, value in zip(self.pointer, new))
        return self.pointer

    def _fling(self):
        (t0, x0), (t1, x1) = self.window_trail[0], self.window_trail[-1]
        if t1 - t0 < .05:
            return 0
        speed = (x1 - x0) / (t1 - t0)
        return (1 if speed > 0 else -1) if abs(speed) >= self.fling_speed else 0

    def update(self, points, now, *, enabled=False):
        if not enabled:
            return self.reset()
        if points is None or len(points) != 21 or not all(math.isfinite(v) for p in points for v in p[:2]):
            return self._lost(now)
        distance = lambda a, b: math.dist(points[a][:2], points[b][:2])
        palm = distance(5, 17)
        if palm < 0.03:
            return self._lost(now)
        self.lost_since = None
        extended = [distance(tip, 0) > 1.15 * distance(pip, 0)
                    for tip, pip in ((8, 6), (12, 10), (16, 14), (20, 18))]
        pinch = distance(4, 8) / palm
        right = distance(4, 12) / palm
        pose = "palm" if all(extended) else "fist" if not any(extended) and pinch > .4 else None
        if pose != self.pose:
            self.pose, self.pose_since, self.pose_fired = pose, now, False
        events = []
        # Fist holds the window; opening the hand drops it, a fast sideways throw sends it to the next monitor.
        if self.window_dragging:
            if sum(extended) <= 1:
                (bx, by), (ax, ay) = self.window_anchor
                x, y = points[9][:2]
                target = (min(.995, max(.005, bx + (x - ax) / .76)), min(.995, max(.005, by + (y - ay) / .76)))
                pointer = self._smooth(target)
                self.window_trail = [s for s in self.window_trail if now - s[0] <= .25] + [(now, pointer[0])]
                events.append(HandEvent("window_move", pointer))
                return events
            events.append(HandEvent("window_end", self._fling()))
            self.window_dragging = False
            self.window_anchor = self.pointer = None
            self.window_trail = []
            return events
        if pose == "palm" and now - self.pose_since >= self.pause_hold and not self.pose_fired:
            events.extend(self.reset())
            self.paused = not self.paused
            # Keep the pose latched until it changes so one long palm toggles once.
            self.pose, self.pose_since, self.pose_fired = pose, now, True
            events.append(HandEvent("paused", self.paused))
        if self.paused or pose == "palm":
            if self.dragging:
                events.append(HandEvent("up"))
                self.dragging = False
            return events
        if pose == "fist":
            if now - self.pose_since >= .15:
                if self.dragging:
                    events.append(HandEvent("up"))
                    self.dragging = False
                # Curling the index past the thumb looks like a pinch; a fist cancels that pending click.
                self.pinch_started = self.scroll_y = None
                self.right_pinch = False
                start = self.pointer or _map(points[9])
                self.pointer = start
                self.window_anchor = (start, points[9][:2])
                self.window_trail = [(now, start[0])]
                self.window_dragging = True
                events.append(HandEvent("window_begin", start))
            return events
        if extended[0] and extended[1] and not extended[2] and not extended[3] and pinch > .4 and right > .4:
            if self.dragging:
                events.append(HandEvent("up"))
                self.dragging = False
            self.pinch_started = None
            y = points[9][1]
            if self.scroll_y is not None:
                steps = int((self.scroll_y - y) * 80)
                if steps:
                    events.append(HandEvent("scroll", max(-5, min(5, steps))))
                    self.scroll_y = y
            else:
                self.scroll_y = y
            return events
        self.scroll_y = None
        # Freeze the cursor while the thumb closes in, so the click lands where it was aimed.
        if self.dragging or (extended[0] and not extended[1] and pinch >= .4 and right >= .4
                             and self.pinch_started is None and not self.right_pinch):
            events.append(HandEvent("move", self._smooth(_map(points[8]))))
        if pinch < .3 and pinch <= right and not self.right_pinch:
            if self.pinch_started is None:
                self.pinch_started = now
            elif now - self.pinch_started >= self.click_hold and not self.dragging:
                self.dragging = True
                events.append(HandEvent("down"))
        elif pinch > .45 and self.pinch_started is not None:
            events.append(HandEvent("up" if self.dragging else "click"))
            self.pinch_started = None
            self.dragging = False
        if right < .3 and right < pinch and self.pinch_started is None:
            self.right_pinch = True
        elif right > .45 and self.right_pinch:
            self.right_pinch = False
            events.append(HandEvent("right_click"))
        return events
