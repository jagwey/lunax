"""Camera-independent two-hand gesture state machine; never injects OS events.

Right hand moves the cursor and never clicks; left hand triggers clicks, drags and window moves.
"""
from dataclasses import dataclass
import math
from rei.hand_filters import OneEuro

PINCH_CLOSE, PINCH_OPEN = .04, .06  # normalized thumb-finger distance; the gap stops flicker at the edge
GESTURES = ("double_v", "double_pinch", "right_click", "window", "scroll", "combo")


@dataclass(frozen=True)
class HandEvent:
    kind: str
    value: object = None


def _shape(points):
    """Extended flags for index, middle, ring, pinky; None when the landmarks are unusable."""
    if not isinstance(points, (list, tuple)) or len(points) != 21 or not all(
            isinstance(p, (list, tuple)) and len(p) >= 2 and all(
                isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v) and -.5 <= v <= 1.5
                for v in p[:2]) for p in points):
        return None
    distance = lambda a, b: math.dist(points[a][:2], points[b][:2])
    if distance(5, 17) < 0.03:
        return None
    return [distance(tip, 0) > 1.15 * distance(pip, 0) for tip, pip in ((8, 6), (12, 10), (16, 14), (20, 18))]


class HandController:
    def __init__(self, smoothing=0.3, click_hold=0.25, combo_hold=1.0, debounce=4, lost_grace=0.25, confirmation_seconds=.06, cooldown=.15):
        self.calibration = (.12, .12, .88, .88)
        self.smoothing = smoothing
        self.filters = (OneEuro(), OneEuro())
        self.dominant_hand = "Right"
        self.confidence_threshold = .65
        self.confirmation_seconds = confirmation_seconds
        self.cooldown = cooldown
        self.last_actions = {}
        self.raw_since = 0.0
        self.last_time = None
        self.profile = "balanced"
        self.click_hold = click_hold
        self.combo_hold = combo_hold
        self.debounce = debounce
        # MediaPipe drops single frames while hands overlap; keep a two-hand combo alive briefly.
        self.lost_grace = lost_grace
        self.paused = False
        self.pointer = None
        self.scroll_y = None
        self.enabled_gestures = set(GESTURES)
        self.pinched = self.middle_pinched = False
        self.pinch_started = None
        self.dragging = False
        self.window_dragging = False
        self.left = "idle"
        self.left_raw = None
        self.left_frames = 0
        self.combo = None
        self.combo_since = self.combo_seen = 0.0

    def _release(self):
        events = [HandEvent("up")] if self.dragging else []
        if self.window_dragging:
            events.append(HandEvent("window_end", 0))
        self.dragging = self.window_dragging = False
        self.pinch_started = None
        return events

    def reset(self):
        events = self._release()
        self.pointer = self.scroll_y = self.combo = self.left_raw = None
        for filter_ in self.filters:
            filter_.reset()
        self.last_time = None
        self.pinched = self.middle_pinched = False
        self.left, self.left_frames = "idle", 0
        return events

    def map_point(self, point):
        left, top, right, bottom = self.calibration
        return (min(.995,max(.005,(point[0]-left)/(right-left))), min(.995,max(.005,(point[1]-top)/(bottom-top))))

    def set_profile(self, name):
        profiles = {"balanced": (.3, .06, .15), "precision": (.15, .10, .25), "responsive": (.65, .04, .15)}
        if name not in profiles:
            raise ValueError("Unknown hand profile")
        self.smoothing, self.confirmation_seconds, self.cooldown = profiles[name]
        self.profile = name
        return self.reset()

    def _smooth(self, new, now):
        # Existing smoothing slider remains useful: larger values favour responsiveness.
        sensitivity = max(0., min(1., float(self.smoothing)))
        for filter_ in self.filters:
            filter_.min_cutoff = .6 + sensitivity * 3
            filter_.beta = 5 + sensitivity * 15
        filtered = tuple(f.update(value, now) for f, value in zip(self.filters, new))
        if self.pointer is None:
            self.pointer = filtered
        else:
            speed = math.dist(self.pointer, filtered)
            deadzone = .0005 + .0015 * (1 - sensitivity) / (1 + speed * 100)
            if speed >= deadzone:
                self.pointer = filtered
        return self.pointer

    def _left_pose(self, points):
        extended = _shape(points)
        if extended is None:
            self.pinched = self.middle_pinched = False
            return "idle"
        index = math.dist(points[4][:2], points[8][:2])
        middle = math.dist(points[4][:2], points[12][:2])
        index_hit = index < (PINCH_OPEN if self.pinched else PINCH_CLOSE)
        middle_hit = middle < (PINCH_OPEN if self.middle_pinched else PINCH_CLOSE)
        if index_hit and middle_hit:  # both fingers near the thumb: only the closer one counts
            index_hit, middle_hit = index <= middle, middle < index
        self.pinched, self.middle_pinched = index_hit, middle_hit
        if self.pinched:
            return "pinch"
        if self.middle_pinched:
            return "middle_pinch"
        if extended[0] and extended[1] and not extended[2] and not extended[3] \
                and math.dist(points[8][:2], points[12][:2]) > math.dist(points[5][:2], points[9][:2]):
            return "v"
        if extended[0] and extended[3] and not extended[1] and not extended[2]:
            return "rock"
        if not any(extended):
            return "fist"
        return "palm" if all(extended) else "other"

    def _left_changed(self, new, now):
        old, self.left = self.left, new
        if self.paused:
            return []
        events = []
        if self.window_dragging:  # only an open palm (or a lost hand) drops the held window
            if new in ("palm", "idle"):
                events.append(HandEvent("window_end", 0))
                self.window_dragging = False
            return events
        if old == "pinch":
            if self.dragging:
                events.append(HandEvent("up"))
                self.dragging = False
            elif self.pinch_started is not None and new != "idle":
                events.append(HandEvent("click"))
            self.pinch_started = None
        on = self.enabled_gestures
        if new == "pinch":
            self.pinch_started = now
        # Each one-shot fires on the transition, so a held pose triggers once until the hand changes.
        elif (new == "v" and "double_v" in on) or (new == "middle_pinch" and "double_pinch" in on):
            events.append(HandEvent("double_click"))
        elif new == "fist" and "right_click" in on:
            events.append(HandEvent("right_click"))
        elif new == "rock" and "window" in on and self.pointer is not None:
            events.append(HandEvent("window_begin", self.pointer))
            self.window_dragging = True
        # One-shot cooldown is independent of frame rate; held poses already fire once.
        filtered = []
        for event in events:
            if event.kind in ("click", "double_click", "right_click"):
                if now - self.last_actions.get(event.kind, -math.inf) < self.cooldown:
                    continue
                self.last_actions[event.kind] = now
            filtered.append(event)
        return filtered

    def update(self, hands, now, *, enabled=False, confidences=None):
        """`hands` maps MediaPipe labels ("Right"/"Left") to 21 landmarks; a missing hand is not visible."""
        if not enabled or not isinstance(now, (int, float)) or not math.isfinite(now):
            return self.reset()
        if self.last_time is not None and now < self.last_time:
            return self.reset()
        timeout_events = self.reset() if self.last_time is not None and now - self.last_time > .5 else []
        self.last_time = now
        hands = dict(hands or {})
        if confidences is not None:
            for label in tuple(hands):
                score = confidences.get(label, 0)
                if not isinstance(score, (float, int)) or not math.isfinite(score) or score < self.confidence_threshold:
                    hands.pop(label)
        if self.dominant_hand == "Left":
            hands = {"Right": hands.get("Left"), "Left": hands.get("Right")}
        events = timeout_events
        if _shape(hands.get("Left")) is None:
            # Occlusion must never turn an unfinished pinch into a click, or start a drag.
            events += self._release()
            self.left, self.left_raw, self.left_frames = "idle", None, 0
        if _shape(hands.get("Right")) is None:
            self.pointer = self.scroll_y = None
            for filter_ in self.filters:
                filter_.reset()
            if self.window_dragging:
                events += self._release()
        raw = self._left_pose(hands.get("Left"))
        if raw == self.left_raw:
            self.left_frames += 1
        else:
            self.left_raw, self.left_frames, self.raw_since = raw, 1, now
        if self.left_frames >= self.debounce and now - self.raw_since >= self.confirmation_seconds and raw != self.left:
            events += self._left_changed(raw, now)
        right = hands.get("Right")
        shape = _shape(right)
        both = None if "combo" not in self.enabled_gestures else ("palm" if raw == "palm" and shape and all(shape)
                else "fist" if raw == "fist" and shape is not None and not any(shape) else None)
        if both:
            if both != self.combo:
                self.combo, self.combo_since = both, now
            self.combo_seen = now
        elif self.combo and now - self.combo_seen > self.lost_grace:
            self.combo = None
        if self.combo and now - self.combo_since >= self.combo_hold and (self.combo == "palm") != self.paused:
            events += self._release()
            self.paused = not self.paused
            events.append(HandEvent("paused", self.paused))
        if self.paused:
            return events
        if raw == "pinch" and self.left == "pinch" and not self.dragging and self.pinch_started is not None \
                and now - self.pinch_started >= self.click_hold:
            self.dragging = True
            events.append(HandEvent("down"))
        if "scroll" in self.enabled_gestures and shape and shape[0] and shape[1] \
                and not shape[2] and not shape[3]:  # scroll: cursor stays locked
            y = right[9][1]
            if self.scroll_y is not None:
                steps = int((self.scroll_y - y) * 80)
                if steps:
                    events.append(HandEvent("scroll", max(-5, min(5, steps))))
                    self.scroll_y = y
            else:
                self.scroll_y = y
            return events
        self.scroll_y = None
        # Only a lone index moves the cursor; a fist (clutch) or any other shape freezes it.
        if shape and shape[0] and not any(shape[1:]):
            pointer = self._smooth(self.map_point(right[8]), now)
            events.append(HandEvent("window_move" if self.window_dragging else "move", pointer))
        return events
