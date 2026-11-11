"""Face, eye and body reading plus a focus-mode tracker. Pure logic: landmark lists in, plain data out.

Landmarks are normalised (x, y[, z]) tuples in a mirrored selfie frame, as MediaPipe FaceMesh
(refine_landmarks=True, 478 points) and Pose (33 points) return them. Nothing here touches a camera.
"""
from dataclasses import dataclass, field
import math

# FaceMesh indices (subject's left/right as seen in the mirrored frame).
EYE_A = {"outer": 33, "inner": 133, "top": 159, "bottom": 145, "iris": 468}
EYE_B = {"outer": 263, "inner": 362, "top": 386, "bottom": 374, "iris": 473}
NOSE, CHIN, CHEEK_A, CHEEK_B, FOREHEAD = 1, 152, 234, 454, 10
# Pose indices.
P_NOSE, SH_L, SH_R, EL_L, EL_R, WR_L, WR_R, HIP_L, HIP_R = 0, 11, 12, 13, 14, 15, 16, 23, 24

EYES_CLOSED_RATIO = .18
YAW_LIMIT = .22
PITCH_DOWN_LIMIT = .66
GAZE_LIMIT = .2
VISIBLE = .5


def _dist(a, b):
    return math.hypot(a[0] - b[0], a[1] - b[1])


@dataclass
class FaceReading:
    eye_openness: float      # vertical/horizontal eye ratio, both eyes averaged
    eyes_closed: bool
    yaw: float               # -1 left … +1 right, 0 facing camera
    pitch: float             # 0 top of face … 1 chin; ~0.5 level
    gaze: float              # iris offset inside the eye, -0.5 … +0.5
    looking_at_screen: bool


@dataclass
class BodyReading:
    shoulder_tilt_deg: float
    head_height: float       # nose height above the shoulder line, in shoulder widths
    arms_up: tuple           # (left, right) wrist above shoulder
    arms_visible: tuple      # (left, right) elbow and wrist visible
    torso_visible: bool


def read_face(points):
    if not points or len(points) < 474:
        return None
    openness = []
    gaze = []
    for eye in (EYE_A, EYE_B):
        width = _dist(points[eye["outer"]], points[eye["inner"]])
        if width <= 1e-6:
            return None
        openness.append(_dist(points[eye["top"]], points[eye["bottom"]]) / width)
        lo, hi = sorted((points[eye["outer"]][0], points[eye["inner"]][0]))
        gaze.append((points[eye["iris"]][0] - lo) / max(hi - lo, 1e-6) - .5)
    face_w = points[CHEEK_B][0] - points[CHEEK_A][0]
    if abs(face_w) <= 1e-6:
        return None
    mid = (points[CHEEK_A][0] + points[CHEEK_B][0]) / 2
    yaw = max(-1., min(1., (points[NOSE][0] - mid) / abs(face_w) * 2))
    face_h = points[CHIN][1] - points[FOREHEAD][1]
    pitch = (points[NOSE][1] - points[FOREHEAD][1]) / face_h if face_h > 1e-6 else .5
    eye_open = sum(openness) / 2
    g = sum(gaze) / 2
    closed = eye_open < EYES_CLOSED_RATIO
    looking = not closed and abs(yaw) < YAW_LIMIT and pitch < PITCH_DOWN_LIMIT and abs(g) < GAZE_LIMIT
    return FaceReading(eye_open, closed, yaw, pitch, g, looking)


def read_body(points, visibility=None):
    if not points or len(points) < 25:
        return None
    vis = visibility or [1.] * len(points)
    seen = lambda *idx: all(vis[i] >= VISIBLE for i in idx)
    if not seen(SH_L, SH_R):
        return None
    l, r = points[SH_L], points[SH_R]
    width = _dist(l, r)
    if width <= 1e-6:
        return None
    tilt = math.degrees(math.atan2(r[1] - l[1], r[0] - l[0]))
    if tilt > 90: tilt -= 180
    if tilt < -90: tilt += 180
    line_y = (l[1] + r[1]) / 2
    head = (line_y - points[P_NOSE][1]) / width if seen(P_NOSE) else 0.
    arms_visible = (seen(EL_L, WR_L), seen(EL_R, WR_R))
    arms_up = (arms_visible[0] and points[WR_L][1] < l[1], arms_visible[1] and points[WR_R][1] < r[1])
    return BodyReading(tilt, head, arms_up, arms_visible, seen(HIP_L, HIP_R))


def describe(face, body):
    """Short Turkish summary lines for the panel."""
    lines = []
    if face is None:
        lines.append("Yüz: görünmüyor")
    else:
        eyes = "kapalı" if face.eyes_closed else "açık"
        direction = "ekrana bakıyor" if face.looking_at_screen else (
            "sola bakıyor" if face.yaw < -YAW_LIMIT else "sağa bakıyor" if face.yaw > YAW_LIMIT else
            "aşağı bakıyor" if face.pitch >= PITCH_DOWN_LIMIT else "gözler kaçık" if not face.eyes_closed else "gözler kapalı")
        lines.append(f"Yüz: algılandı • gözler {eyes} • {direction}")
    if body is not None:
        arms = []
        for name, up, visible in (("sol", body.arms_up[0], body.arms_visible[0]), ("sağ", body.arms_up[1], body.arms_visible[1])):
            arms.append(f"{name} kol {'yukarıda' if up else 'aşağıda' if visible else 'görünmüyor'}")
        lines.append("Gövde: " + ("dik" if abs(body.shoulder_tilt_deg) < 8 else "yana eğik") + " • " + ", ".join(arms))
    return lines


@dataclass
class FocusTracker:
    """Counts focused time and raises one alert per lapse. Time is passed in, so it is testable."""
    distraction_after: float = 4.
    away_after: float = 6.
    drowsy_after: float = 1.5
    slouch_after: float = 12.
    break_every: float = 25 * 60
    alert_cooldown: float = 20.
    started: float = None
    last: float = None
    focused_seconds: float = 0.
    distractions: int = 0
    state: str = "idle"
    _bad_since: dict = field(default_factory=dict)
    _alerted_at: dict = field(default_factory=dict)
    _baseline_head: float = None
    _baseline_samples: list = field(default_factory=list)
    _focus_streak: float = 0.

    def reset(self):
        self.__init__(self.distraction_after, self.away_after, self.drowsy_after,
                      self.slouch_after, self.break_every, self.alert_cooldown)

    def _hold(self, key, active, now, after):
        if not active:
            self._bad_since.pop(key, None)
            return False
        return now - self._bad_since.setdefault(key, now) >= after

    def _alert(self, key, now, text):
        if now - self._alerted_at.get(key, -1e9) < self.alert_cooldown:
            return None
        self._alerted_at[key] = now
        return text

    def update(self, face, body, now):
        """Returns (state, alert_or_None)."""
        if self.started is None:
            self.started = self.last = now
        dt = max(0., min(now - self.last, 1.))
        self.last = now
        if body is not None and self._baseline_head is None:
            self._baseline_samples.append(body.head_height)
            if len(self._baseline_samples) >= 30:
                self._baseline_head = sorted(self._baseline_samples)[len(self._baseline_samples) // 2]
        slouching = (body is not None and self._baseline_head is not None
                     and body.head_height < self._baseline_head * .8)
        away = self._hold("away", face is None, now, self.away_after)
        drowsy = self._hold("drowsy", face is not None and face.eyes_closed, now, self.drowsy_after)
        distracted = self._hold("distracted", face is not None and not face.eyes_closed and not face.looking_at_screen,
                                now, self.distraction_after)
        slouch = self._hold("slouch", slouching, now, self.slouch_after)
        alert = None
        previous = self.state
        if away:
            self.state = "away"
            alert = self._alert("away", now, "Odak modu: masadan kalktın, süre durdu.")
        elif drowsy:
            self.state = "drowsy"
            alert = self._alert("drowsy", now, "Gözlerin kapanıyor. Kısa bir mola iyi gelebilir.")
        elif distracted:
            self.state = "distracted"
            alert = self._alert("distracted", now, "Dikkatin dağıldı, ekrana dön.")
        else:
            self.state = "focused" if face is not None else previous if previous != "idle" else "focused"
        if self.state in ("distracted", "away") and previous == "focused":
            self.distractions += 1
        if self.state == "focused" and face is not None:
            self.focused_seconds += dt
            self._focus_streak += dt
            if self._focus_streak >= self.break_every:
                self._focus_streak = 0.
                alert = alert or self._alert("break", now, f"{int(self.break_every // 60)} dk odaklandın. 5 dk mola ver.")
        elif self.state == "away":
            self._focus_streak = 0.
        if slouch and alert is None:
            alert = self._alert("slouch", now, "Dik otur: başın omuzlarına doğru düştü.")
        return self.state, alert

    def summary(self):
        total = (self.last - self.started) if self.started is not None else 0.
        score = round(100 * self.focused_seconds / total) if total > 1 else 0
        return {"state": self.state, "focused_seconds": round(self.focused_seconds),
                "session_seconds": round(total), "score": score, "distractions": self.distractions}


STATE_TEXT = {"idle": "Odak modu kapalı", "focused": "Odaklanmış", "distracted": "Dikkat dağınık",
              "away": "Masada değil", "drowsy": "Yorgun görünüyor"}
