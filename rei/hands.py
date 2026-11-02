"""Camera-independent 21-landmark gesture state machine; never injects OS events."""
from dataclasses import dataclass
import math


@dataclass(frozen=True)
class HandEvent:
    kind: str
    value: object = None


class HandController:
    def __init__(self, smoothing=0.3, click_hold=0.55):
        self.smoothing = smoothing
        self.click_hold = click_hold
        self.paused = False
        self.pointer = None
        self.pinch_started = None
        self.dragging = False
        self.right_pinch = False
        self.scroll_y = None
        self.pose = None
        self.pose_since = 0.0
        self.pose_fired = False

    def reset(self):
        events = [HandEvent("up")] if self.dragging else []
        self.pointer = self.pinch_started = self.scroll_y = None
        self.dragging = self.right_pinch = False
        self.pose = None
        return events

    def update(self, points, now, *, enabled=False):
        if not enabled or points is None:
            return self.reset()
        if len(points) != 21 or not all(math.isfinite(v) for p in points for v in p[:2]):
            return self.reset()
        distance = lambda a, b: math.dist(points[a][:2], points[b][:2])
        palm = distance(5, 17)
        if palm < 0.03:
            return self.reset()
        extended = [distance(tip, 0) > 1.15 * distance(pip, 0)
                    for tip, pip in ((8, 6), (12, 10), (16, 14), (20, 18))]
        pinch = distance(4, 8) / palm
        right = distance(4, 12) / palm
        pose = "palm" if all(extended) else "fist" if not any(extended) and pinch > .4 else None
        if pose != self.pose:
            self.pose, self.pose_since, self.pose_fired = pose, now, False
        events = []
        if pose and now - self.pose_since >= .8 and not self.pose_fired:
            self.pose_fired = True
            self.paused = pose == "palm"
            events.extend(self.reset())
            # Keep the pose latched until it changes.
            self.pose, self.pose_since, self.pose_fired = pose, now, True
            events.append(HandEvent("paused", self.paused))
        if self.paused or pose == "palm":
            if self.dragging:
                events.append(HandEvent("up"))
                self.dragging = False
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
        if (extended[0] and not extended[1]) or pinch < .4 or self.pinch_started is not None:
            x, y = points[8][:2]
            x, y = min(.995, max(.005, (x - .12) / .76)), min(.995, max(.005, (y - .12) / .76))
            if self.pointer is not None:
                x, y = (old + self.smoothing * (new - old) for old, new in zip(self.pointer, (x, y)))
            self.pointer = (x, y)
            events.append(HandEvent("move", self.pointer))
        if pinch < .28:
            if self.pinch_started is None:
                self.pinch_started = now
            elif now - self.pinch_started >= self.click_hold and not self.dragging:
                self.dragging = True
                events.append(HandEvent("down"))
        elif pinch > .42 and self.pinch_started is not None:
            events.append(HandEvent("up" if self.dragging else "click"))
            self.pinch_started = None
            self.dragging = False
        if right < .28 and pinch > .42:
            self.right_pinch = True
        elif right > .42 and self.right_pinch:
            self.right_pinch = False
            events.append(HandEvent("right_click"))
        return events
