//! Deterministic gesture state machine: hand landmarks in, pointer and gesture
//! events out.
//!
//! What keeps it steady in the hand:
//! - the pointer follows the knuckles, so closing two fingers does not move it
//! - a click lands where the pointer was just before the fingers started to close
//! - a pose has to last two frames unless it is unmistakable
//! - losing sight of the hand for a moment does not drop what it was holding
//! - after any freeze the pointer carries on from where it stood

use std::collections::VecDeque;

use crate::filters::{ClassifiedHandPose, FaceZone, OneEuroPoint, clamp01, classify_hand_pose, is_hand_near_face_guard};
use crate::protocol::{
    GestureBinding, GestureDispatchEvent, HandFrameInput, HandLandmarkPoint, PointerCoordinate, TrackedHandInput,
    VisionConfig,
};

/// How far past the knuckles the pointer sits, as a share of wrist to knuckles.
/// Lets a tilt of the wrist steer without the whole arm.
const POINTER_REACH: f64 = 0.6;
/// A click aims at where the pointer was this long before the pinch was seen.
const AIM_LOOKBACK_MS: i64 = 100;
/// Pointer travel over which the jump saved by a freeze is paid back.
const OFFSET_PAYBACK: f64 = 0.25;
/// Moving this far with the fingers closed starts a drag without waiting.
const DRAG_SLOP: f64 = 0.025;
/// A second click this soon and this close lands on the first one's spot.
const DOUBLE_CLICK_MS: i64 = 500;
const DOUBLE_CLICK_REACH: f64 = 0.05;
/// A hand may vanish this long (motion blur, a turned palm) without letting go.
const HAND_LOSS_GRACE_MS: i64 = 250;
/// With two hands expected, a lone helper hand takes the pointer after this.
const LONE_HAND_MS: i64 = 500;
/// Slower sources than this cannot spare a frame to confirm a pose.
const SLOW_SOURCE_GAP_MS: i64 = 80;
const VELOCITY_WINDOW_MS: i64 = 110;
const SWIPE_MIN_TRAVEL: f64 = 0.06;
const SCROLL_SLOP: f64 = 0.012;
/// Smallest scroll worth sending, in wheel notches.
const SCROLL_STEP: f64 = 0.08;
/// An open palm only wakes Lunax while it is held still.
const WAKE_STILLNESS: f64 = 0.04;

#[derive(Clone, Debug, PartialEq)]
pub struct GestureStepResult {
    pub active_gesture: String,
    pub pointer: Option<PointerCoordinate>,
    pub events: Vec<GestureDispatchEvent>,
    pub suppressed_by: Option<&'static str>,
    pub clutch_active: bool,
    pub pinch_frozen: bool,
    pub face_guard_suppressed: bool,
    pub hand_count: usize,
}

#[derive(Default)]
struct Emit<'a> {
    gesture: &'a str,
    phase: &'a str,
    hand: Option<String>,
    confidence: f64,
    pointer: Option<PointerCoordinate>,
    delta: Option<(f64, f64)>,
    velocity: Option<(f64, f64)>,
    target_direction: Option<&'a str>,
    suppressed_by: Option<&'a str>,
}

/// Turns the per-frame pose into one that only changes when it is meant.
#[derive(Default)]
struct PoseGate {
    settled: &'static str,
    candidate: &'static str,
    last_ms: i64,
}

impl PoseGate {
    fn settle(&mut self, class: &ClassifiedHandPose, enter: f64, exit: f64, ts: i64) -> &'static str {
        let slow = ts - self.last_ms > SLOW_SOURCE_GAP_MS;
        self.last_ms = ts;
        let closing = |pose: &str, gap: f64| class.pose == pose && gap <= enter * 0.75;
        let opening = |pose: &str, gap: f64| self.settled == pose && class.pose != pose && gap >= exit * 1.15;
        let unmistakable = closing("pinch", class.pinch_norm)
            || closing("middle_pinch", class.middle_pinch_norm)
            || opening("pinch", class.pinch_norm)
            || opening("middle_pinch", class.middle_pinch_norm);
        if self.settled.is_empty() || slow || unmistakable || self.candidate == class.pose {
            self.settled = class.pose;
        }
        self.candidate = class.pose;
        self.settled
    }
}

/// Recent positions of one point, for speed measured over more than one frame.
#[derive(Default)]
struct Trail(VecDeque<(i64, f64, f64)>);

struct Travel {
    delta: (f64, f64),
    velocity: (f64, f64),
}

impl Trail {
    fn push(&mut self, ts: i64, (x, y): (f64, f64)) {
        self.0.push_back((ts, x, y));
        while self.0.len() > 2 && self.0.front().is_some_and(|p| ts - p.0 > VELOCITY_WINDOW_MS) {
            self.0.pop_front();
        }
    }

    fn travel(&self) -> Option<Travel> {
        let (&(t0, x0, y0), &(t1, x1, y1)) = (self.0.front()?, self.0.back()?);
        let dt = (t1 - t0) as f64 / 1000.0;
        if dt < 0.03 {
            return None;
        }
        let delta = (x1 - x0, y1 - y0);
        Some(Travel { delta, velocity: (delta.0 / dt, delta.1 / dt) })
    }

    fn clear(&mut self) {
        self.0.clear();
    }
}

/// Where the hand points, and where the pointer is held while it must not move.
struct Pointer {
    filter: OneEuroPoint,
    /// Filtered position after the deadzone, before `offset`.
    rope: (f64, f64),
    offset: (f64, f64),
    frozen: Option<(f64, f64)>,
    history: VecDeque<(i64, f64, f64)>,
}

impl Pointer {
    fn new(config: &VisionConfig) -> Self {
        Self {
            filter: OneEuroPoint::new(config.one_euro_min_cutoff, config.one_euro_beta, config.one_euro_d_cutoff),
            rope: (0.0, 0.0),
            offset: (0.0, 0.0),
            frozen: None,
            history: VecDeque::new(),
        }
    }

    fn position(&self) -> (f64, f64) {
        self.frozen.unwrap_or((clamp01(self.rope.0 + self.offset.0), clamp01(self.rope.1 + self.offset.1)))
    }

    /// `resume` is the position to carry on from when the hand was just picked up again.
    fn follow(&mut self, raw: (f64, f64), ts: i64, deadzone: f64, resume: Option<(f64, f64)>) {
        let fresh = self.filter.is_fresh();
        let to = self.filter.filter(raw, ts as f64 / 1000.0);
        if fresh {
            self.rope = to;
            self.offset = resume.map_or((0.0, 0.0), |(x, y)| (x - to.0, y - to.1));
        } else {
            let (dx, dy) = (to.0 - self.rope.0, to.1 - self.rope.1);
            let distance = dx.hypot(dy);
            if distance > deadzone {
                // Trail behind by the deadzone instead of stepping over it.
                let pull = 1.0 - deadzone / distance;
                self.rope = (self.rope.0 + dx * pull, self.rope.1 + dy * pull);
                if self.frozen.is_none() {
                    let keep = (1.0 - distance * pull / OFFSET_PAYBACK).max(0.0);
                    self.offset = (self.offset.0 * keep, self.offset.1 * keep);
                }
            }
        }
        if self.frozen.is_none() {
            let (x, y) = self.position();
            self.history.push_back((ts, x, y));
            while self.history.len() > 1 && self.history.front().is_some_and(|p| ts - p.0 > 2 * AIM_LOOKBACK_MS) {
                self.history.pop_front();
            }
        }
    }

    fn aim(&self, ts: i64) -> (f64, f64) {
        self.history
            .iter()
            .rev()
            .find(|p| ts - p.0 >= AIM_LOOKBACK_MS)
            .or(self.history.front())
            .map_or_else(|| self.position(), |p| (p.1, p.2))
    }

    fn thaw(&mut self) {
        if let Some((x, y)) = self.frozen.take() {
            self.offset = (x - self.rope.0, y - self.rope.1);
            self.history.clear();
        }
    }

    fn lose(&mut self) {
        self.filter.reset();
        self.frozen = None;
        self.history.clear();
    }

    fn coordinate(&self) -> PointerCoordinate {
        let (x, y) = self.position();
        PointerCoordinate::new(x, y, self.frozen.is_some())
    }
}

#[derive(Clone, Copy, PartialEq)]
enum PinchHand {
    Pointer,
    Helper,
}

struct Pinch {
    by: PinchHand,
    since_ms: i64,
    from: (f64, f64),
    dragging: bool,
}

struct Scroll {
    filter: OneEuroPoint,
    trail: Trail,
    last_y: Option<f64>,
    pending: f64,
    moving: bool,
}

impl Scroll {
    fn new() -> Self {
        Self { filter: OneEuroPoint::new(2.5, 12.0, 3.0), trail: Trail::default(), last_y: None, pending: 0.0, moving: false }
    }
}

/// A pose that acts once after being held, then waits to be let go.
#[derive(Default)]
struct Hold {
    since_ms: Option<i64>,
    done: bool,
}

impl Hold {
    fn ready(&mut self, held: bool, ts: i64, needed_ms: i64, blocked_until_ms: i64) -> bool {
        if !held {
            *self = Self::default();
            return false;
        }
        let since = *self.since_ms.get_or_insert(ts);
        if self.done || ts - since < needed_ms || ts < blocked_until_ms {
            return false;
        }
        self.done = true;
        true
    }
}

pub struct LunaxGestureFsm {
    pub config: VisionConfig,
    event_seq: u64,
    pub muted: bool,
    pub game_guard_active: bool,

    active_gesture: String,
    pointer: Pointer,
    /// Last pointer reported, kept while no hand is in view.
    shown: Option<PointerCoordinate>,
    pointer_hand: Option<String>,
    last_seen_ms: Option<i64>,
    lone_since_ms: Option<i64>,
    pointer_pose: PoseGate,
    helper_pose: PoseGate,

    pinch: Option<Pinch>,
    pinch_cooldown_until_ms: i64,
    last_click: Option<(i64, f64, f64)>,

    right_click_active: bool,
    right_click_cooldown_until_ms: i64,
    double_click_active: bool,
    double_click_cooldown_until_ms: i64,

    clutch_active: bool,
    clutch_hold: Hold,
    clutch_cooldown_until_ms: i64,

    scroll: Option<Scroll>,
    scroll_cooldown_until_ms: i64,
    swipe_cooldown_until_ms: i64,

    window_grab: Option<Trail>,
    window_fling_cooldown_until_ms: i64,

    radial_hold: Hold,
    radial_cooldown_until_ms: i64,
    wake_hold: Hold,
    wake_from: (f64, f64),
    wake_cooldown_until_ms: i64,
    estop_hold: Hold,
    estop_cooldown_until_ms: i64,
}

impl LunaxGestureFsm {
    pub fn new(config: VisionConfig) -> Self {
        Self {
            pointer: Pointer::new(&config),
            config,
            event_seq: 0,
            muted: false,
            game_guard_active: false,
            active_gesture: "none".into(),
            shown: None,
            pointer_hand: None,
            last_seen_ms: None,
            lone_since_ms: None,
            pointer_pose: PoseGate::default(),
            helper_pose: PoseGate::default(),
            pinch: None,
            pinch_cooldown_until_ms: 0,
            last_click: None,
            right_click_active: false,
            right_click_cooldown_until_ms: 0,
            double_click_active: false,
            double_click_cooldown_until_ms: 0,
            clutch_active: false,
            clutch_hold: Hold::default(),
            clutch_cooldown_until_ms: 0,
            scroll: None,
            scroll_cooldown_until_ms: 0,
            swipe_cooldown_until_ms: 0,
            window_grab: None,
            window_fling_cooldown_until_ms: 0,
            radial_hold: Hold::default(),
            radial_cooldown_until_ms: 0,
            wake_hold: Hold::default(),
            wake_from: (0.0, 0.0),
            wake_cooldown_until_ms: 0,
            estop_hold: Hold::default(),
            estop_cooldown_until_ms: 0,
        }
    }

    pub fn update_config(&mut self, config: VisionConfig) {
        self.pointer.filter.configure(config.one_euro_min_cutoff, config.one_euro_beta, config.one_euro_d_cutoff);
        self.config = config;
    }

    pub fn set_muted(&mut self, muted: bool) {
        self.muted = muted;
    }

    pub fn set_game_guard(&mut self, active: bool) {
        self.game_guard_active = active;
    }

    pub fn reset(&mut self) {
        *self = Self {
            event_seq: self.event_seq,
            muted: self.muted,
            game_guard_active: self.game_guard_active,
            ..Self::new(self.config.clone())
        };
    }

    fn get_binding(&self, gesture: &str) -> Option<&GestureBinding> {
        self.config.bindings.iter().find(|b| b.gesture == gesture)
    }

    fn is_gesture_enabled(&self, gesture: &str) -> bool {
        match self.get_binding(gesture) {
            None => true,
            Some(b) if !b.enabled => false,
            Some(b) => b.hand_mode == "both" || b.hand_mode == self.config.hand_mode,
        }
    }

    fn cooldown(&self, gesture: &str, default: i64) -> i64 {
        self.get_binding(gesture).map(|b| b.cooldown_ms).unwrap_or(default)
    }

    fn hold(&self, gesture: &str, default: i64) -> i64 {
        self.get_binding(gesture).map(|b| b.requires_hold_ms).unwrap_or(default)
    }

    fn emit(&mut self, events: &mut Vec<GestureDispatchEvent>, ts: i64, e: Emit<'_>) {
        if !self.is_gesture_enabled(e.gesture) {
            return;
        }
        let action = self.get_binding(e.gesture).map(|b| b.action.clone());
        self.event_seq += 1;
        events.push(GestureDispatchEvent {
            id: format!("gv2_{}_{}", self.event_seq, e.gesture),
            timestamp_ms: ts,
            gesture: e.gesture.to_string(),
            phase: e.phase.to_string(),
            hand: e.hand,
            confidence: e.confidence,
            pointer: e.pointer,
            delta_x: e.delta.map(|d| d.0),
            delta_y: e.delta.map(|d| d.1),
            velocity_x: e.velocity.map(|v| v.0),
            velocity_y: e.velocity.map(|v| v.1),
            target_direction: e.target_direction.map(str::to_string),
            suppressed_by: e.suppressed_by.map(str::to_string),
            action,
        });
    }

    /// Ends whatever is held and forgets half-made gestures. Nothing clicks.
    fn release(&mut self, events: &mut Vec<GestureDispatchEvent>, ts: i64, suppressed_by: Option<&str>) {
        let hand = Some(self.pointer_hand.clone().unwrap_or_else(|| self.config.dominant_hand.clone()));
        for (held, gesture) in [(self.pinch.as_ref().is_some_and(|p| p.dragging), "pinch_drag"), (self.window_grab.is_some(), "window_grab")] {
            if held {
                let e = Emit { gesture, phase: "end", hand: hand.clone(), confidence: 1.0, pointer: self.shown, suppressed_by, ..Default::default() };
                self.emit(events, ts, e);
            }
        }
        self.pinch = None;
        self.window_grab = None;
        self.scroll = None;
        self.right_click_active = false;
        self.double_click_active = false;
        self.clutch_hold = Hold::default();
        self.radial_hold = Hold::default();
        self.wake_hold = Hold::default();
        self.estop_hold = Hold::default();
        self.pointer_pose = PoseGate::default();
        self.helper_pose = PoseGate::default();
        self.pointer.lose();
        self.pointer_hand = None;
        self.active_gesture = "none".into();
    }

    fn result(&self, active: &str, events: Vec<GestureDispatchEvent>, suppressed_by: Option<&'static str>, hand_count: usize) -> GestureStepResult {
        GestureStepResult {
            active_gesture: active.to_string(),
            pointer: self.shown,
            events,
            suppressed_by,
            clutch_active: self.clutch_active,
            pinch_frozen: suppressed_by.is_none() && self.pinch.as_ref().is_some_and(|p| !p.dragging),
            face_guard_suppressed: suppressed_by == Some("face_guard"),
            hand_count,
        }
    }

    /// Which hand steers, and which one helps in two-hand mode.
    fn assign_hands<'a>(&mut self, hands: &[&'a TrackedHandInput], ts: i64) -> (Option<&'a TrackedHandInput>, Option<&'a TrackedHandInput>) {
        let dominant = hands.iter().copied().find(|h| h.handedness == self.config.dominant_hand);
        let other = hands.iter().copied().find(|h| h.handedness != self.config.dominant_hand);
        if self.config.hand_mode == "single_hand" {
            return (dominant.or(other), None);
        }
        if dominant.is_some() {
            self.lone_since_ms = None;
            return (dominant, other);
        }
        let alone_for = ts - *self.lone_since_ms.get_or_insert(ts);
        if alone_for >= LONE_HAND_MS { (other, None) } else { (None, other) }
    }

    pub fn step(&mut self, frame: &HandFrameInput) -> GestureStepResult {
        let mut events: Vec<GestureDispatchEvent> = Vec::new();
        let ts = frame.timestamp_ms;

        let game_guard = self.config.game_guard_enabled
            && !self.config.game_guard_override
            && (self.game_guard_active || frame.game_guard_active);
        let paused = if self.muted || frame.muted { Some("muted") } else { game_guard.then_some("game_guard") };
        if let Some(reason) = paused {
            self.release(&mut events, ts, Some(reason));
            return self.result("none", events, Some(reason), frame.hands.len());
        }

        let valid: Vec<&TrackedHandInput> = frame.hands.iter().filter(|h| h.landmarks.len() >= 21).collect();
        let zone = frame.face_box.filter(|_| self.config.face_guard_enabled).map(FaceZone::Box);
        let usable: Vec<&TrackedHandInput> =
            valid.iter().copied().filter(|h| !is_hand_near_face_guard(&h.landmarks, zone.as_ref())).collect();
        if usable.is_empty() && !valid.is_empty() {
            self.release(&mut events, ts, Some("face_guard"));
            return self.result("none", events, Some("face_guard"), valid.len());
        }

        if usable.is_empty() {
            self.lone_since_ms = None;
        }
        let (pointer_hand, helper_hand) = self.assign_hands(&usable, ts);
        let Some(pointer_hand) = pointer_hand else {
            if self.last_seen_ms.is_some_and(|seen| ts - seen <= HAND_LOSS_GRACE_MS) {
                let active = self.active_gesture.clone();
                return self.result(&active, events, None, usable.len());
            }
            self.release(&mut events, ts, None);
            return self.result("none", events, None, usable.len());
        };

        let resume = self.shown.filter(|_| self.last_seen_ms.is_some_and(|seen| ts - seen <= 2 * HAND_LOSS_GRACE_MS + LONE_HAND_MS));
        if self.pointer_hand.as_ref().is_some_and(|h| *h != pointer_hand.handedness) {
            self.release(&mut events, ts, None);
        }
        self.pointer_hand = Some(pointer_hand.handedness.clone());
        self.last_seen_ms = Some(ts);

        // Distances are only comparable in both directions on square pixels.
        let aspect = if frame.aspect > 0.0 { frame.aspect } else { 1.0 };
        let square = |h: &TrackedHandInput| -> Vec<HandLandmarkPoint> {
            h.landmarks.iter().map(|p| HandLandmarkPoint::new(p.x * aspect, p.y, p.z * aspect)).collect()
        };
        let (enter, exit) = (self.config.pinch_enter_threshold, self.config.pinch_exit_threshold);
        let read = |hand: &TrackedHandInput, gate: &mut PoseGate| {
            let class = classify_hand_pose(&square(hand), gate.settled == "pinch", gate.settled == "middle_pinch", enter, exit);
            (gate.settle(&class, enter, exit, ts), class.confidence)
        };
        let (pose, confidence) = read(pointer_hand, &mut self.pointer_pose);
        let (helper_pose, helper_confidence) = match helper_hand {
            Some(h) => read(h, &mut self.helper_pose),
            None => {
                self.helper_pose = PoseGate::default();
                ("", 0.0)
            }
        };
        let hand = Some(pointer_hand.handedness.clone());
        let helper = helper_hand.map(|h| h.handedness.clone());
        let hands = usable.len();

        self.pointer.follow(pointer_anchor(&pointer_hand.landmarks, self.config.mirror_x), ts, self.config.deadzone, resume.map(|p| (p.x, p.y)));

        let both_palms = pose == "open_palm" && helper_pose == "open_palm";
        if self.estop_hold.ready(both_palms || pose == "thumb_down", ts, self.hold("estop", 260), self.estop_cooldown_until_ms) {
            self.release(&mut events, ts, Some("estop"));
            self.estop_hold = Hold { since_ms: Some(ts), done: true };
            self.estop_cooldown_until_ms = ts + self.cooldown("estop", 800);
            self.active_gesture = "estop".into();
            let e = Emit { gesture: "estop", phase: "trigger", hand, confidence, pointer: self.shown, ..Default::default() };
            self.emit(&mut events, ts, e);
            return self.result("estop", events, Some("estop"), hands);
        }

        if self.clutch_hold.ready(pose == "fist", ts, self.config.clutch_dwell_ms, self.clutch_cooldown_until_ms) {
            self.clutch_active = !self.clutch_active;
            self.clutch_cooldown_until_ms = ts + self.cooldown("clutch_pause", 350);
            let phase = if self.clutch_active { "start" } else { "end" };
            if self.clutch_active {
                self.release_held(&mut events, ts, &hand);
            }
            self.active_gesture = "clutch_pause".into();
            let e = Emit { gesture: "clutch_pause", phase, hand: hand.clone(), confidence, pointer: self.shown, ..Default::default() };
            self.emit(&mut events, ts, e);
        }
        if self.clutch_active {
            self.pointer.frozen.get_or_insert(self.shown.map_or(self.pointer.rope, |p| (p.x, p.y)));
            self.shown = Some(self.pointer.coordinate());
            return self.result("clutch_pause", events, Some("clutch"), hands);
        }

        self.step_pinch(&mut events, ts, (pose, confidence, &hand), (helper_pose, helper_confidence, &helper));

        let pointer_right = pose == "middle_pinch";
        let still = matches!(pose, "fist" | "two" | "thumb_down") || pointer_right || self.pinch.as_ref().is_some_and(|p| !p.dragging);
        if still && self.pointer.frozen.is_none() {
            self.pointer.frozen = Some(self.pointer.aim(ts));
        } else if !still {
            self.pointer.thaw();
        }
        let at = self.pointer.coordinate();
        self.shown = Some(at);

        if pointer_right || helper_pose == "two" {
            if !self.right_click_active && ts >= self.right_click_cooldown_until_ms {
                self.right_click_active = true;
                self.right_click_cooldown_until_ms = ts + self.cooldown("right_click", 320);
                self.active_gesture = "right_click".into();
                let (hand, confidence) = if pointer_right { (&hand, confidence) } else { (&helper, helper_confidence) };
                let e = Emit { gesture: "right_click", phase: "trigger", hand: hand.clone(), confidence, pointer: Some(at), ..Default::default() };
                self.emit(&mut events, ts, e);
            }
        } else {
            self.right_click_active = false;
        }

        if helper_pose == "fist" {
            if !self.double_click_active && ts >= self.double_click_cooldown_until_ms {
                self.double_click_active = true;
                self.double_click_cooldown_until_ms = ts + self.cooldown("double_click", 380);
                self.active_gesture = "double_click".into();
                let e = Emit { gesture: "double_click", phase: "trigger", hand: helper.clone(), confidence: helper_confidence, pointer: Some(at), ..Default::default() };
                self.emit(&mut events, ts, e);
            }
        } else {
            self.double_click_active = false;
        }

        if self.radial_hold.ready(helper_pose == "open_palm" && !both_palms, ts, self.hold("radial_menu", 360), self.radial_cooldown_until_ms) {
            self.radial_cooldown_until_ms = ts + self.cooldown("radial_menu", 600);
            self.active_gesture = "radial_menu".into();
            let e = Emit { gesture: "radial_menu", phase: "trigger", hand: helper, confidence: helper_confidence, pointer: Some(at), ..Default::default() };
            self.emit(&mut events, ts, e);
        }

        self.step_window(&mut events, ts, pose == "spider", confidence, &hand, pointer_hand);
        self.step_two_fingers(&mut events, ts, pose == "two", confidence, &hand, pointer_hand);

        let palm = pose == "open_palm" && !both_palms;
        let here = self.pointer.rope;
        if self.wake_hold.since_ms.is_none() || (here.0 - self.wake_from.0).hypot(here.1 - self.wake_from.1) > WAKE_STILLNESS {
            self.wake_from = here;
            if !self.wake_hold.done {
                self.wake_hold.since_ms = None;
            }
        }
        if self.wake_hold.ready(palm, ts, self.hold("open_palm_wake", 450), self.wake_cooldown_until_ms) {
            self.wake_cooldown_until_ms = ts + self.cooldown("open_palm_wake", 900);
            self.active_gesture = "open_palm_wake".into();
            let e = Emit { gesture: "open_palm_wake", phase: "trigger", hand, confidence, pointer: Some(at), ..Default::default() };
            self.emit(&mut events, ts, e);
        }

        if events.is_empty() && self.pinch.is_none() && self.window_grab.is_none() {
            self.active_gesture = match pose {
                "point" => "point",
                "two" => "scroll",
                _ => "none",
            }
            .into();
        }
        let active = self.active_gesture.clone();
        self.result(&active, events, None, hands)
    }

    /// Lets go of a drag or a window without forgetting the hand itself.
    fn release_held(&mut self, events: &mut Vec<GestureDispatchEvent>, ts: i64, hand: &Option<String>) {
        let dragging = self.pinch.take().is_some_and(|p| p.dragging);
        let grabbing = self.window_grab.take().is_some();
        for (held, gesture) in [(dragging, "pinch_drag"), (grabbing, "window_grab")] {
            if held {
                let e = Emit { gesture, phase: "end", hand: hand.clone(), confidence: 1.0, pointer: self.shown, ..Default::default() };
                self.emit(events, ts, e);
            }
        }
        self.scroll = None;
    }

    /// Click on release, or drag once held or moved. Either hand can pinch.
    fn step_pinch(
        &mut self,
        events: &mut Vec<GestureDispatchEvent>,
        ts: i64,
        (pose, confidence, hand): (&str, f64, &Option<String>),
        (helper_pose, helper_confidence, helper): (&str, f64, &Option<String>),
    ) {
        let closed = |by: PinchHand| match by {
            PinchHand::Pointer => pose == "pinch",
            PinchHand::Helper => helper_pose == "pinch",
        };
        let by = match &self.pinch {
            Some(p) if closed(p.by) => Some(p.by),
            Some(_) => None,
            None => [PinchHand::Pointer, PinchHand::Helper].into_iter().find(|&by| closed(by)),
        };
        let (name, sure) = match self.pinch.as_ref().map(|p| p.by).or(by) {
            Some(PinchHand::Helper) => (helper.clone().or_else(|| hand.clone()), helper_confidence),
            _ => (hand.clone(), confidence),
        };
        let rope = self.pointer.rope;
        match (by, self.pinch.take()) {
            (Some(by), None) => {
                let aim = self.pointer.frozen.unwrap_or_else(|| self.pointer.aim(ts));
                let again = self.last_click.filter(|c| ts - c.0 <= DOUBLE_CLICK_MS && (c.1 - aim.0).hypot(c.2 - aim.1) <= DOUBLE_CLICK_REACH);
                self.pointer.frozen = Some(again.map_or(aim, |c| (c.1, c.2)));
                self.pinch = Some(Pinch { by, since_ms: ts, from: rope, dragging: false });
                self.active_gesture = "pinch_click".into();
            }
            (Some(_), Some(mut pinch)) => {
                let moved = (rope.0 - pinch.from.0).hypot(rope.1 - pinch.from.1) >= DRAG_SLOP;
                let phase = if pinch.dragging {
                    self.pointer.thaw();
                    "hold"
                } else if moved || ts - pinch.since_ms >= self.config.pinch_drag_hold_ms {
                    pinch.dragging = true;
                    "start"
                } else {
                    self.pinch = Some(pinch);
                    return;
                };
                self.pinch = Some(pinch);
                self.active_gesture = "pinch_drag".into();
                let (x, y) = self.pointer.position();
                let pointer = Some(PointerCoordinate::new(x, y, false));
                self.emit(events, ts, Emit { gesture: "pinch_drag", phase, hand: name, confidence: sure, pointer, ..Default::default() });
            }
            (None, Some(pinch)) => {
                self.active_gesture = "none".into();
                let pointer = Some(self.pointer.coordinate());
                if pinch.dragging {
                    self.emit(events, ts, Emit { gesture: "pinch_drag", phase: "end", hand: name, confidence: 0.9, pointer, ..Default::default() });
                } else if ts >= self.pinch_cooldown_until_ms {
                    self.pinch_cooldown_until_ms = ts + self.cooldown("pinch_click", 140);
                    let (x, y) = self.pointer.position();
                    self.last_click = Some((ts, x, y));
                    self.emit(events, ts, Emit { gesture: "pinch_click", phase: "trigger", hand: name, confidence: 0.92, pointer, ..Default::default() });
                }
            }
            (None, None) => {}
        }
    }

    fn step_window(&mut self, events: &mut Vec<GestureDispatchEvent>, ts: i64, held: bool, confidence: f64, hand: &Option<String>, pointer_hand: &TrackedHandInput) {
        let pointer = self.shown;
        if !held {
            if self.window_grab.take().is_some() {
                self.emit(events, ts, Emit { gesture: "window_grab", phase: "end", hand: hand.clone(), confidence: 0.9, pointer, ..Default::default() });
            }
            return;
        }
        let palm = mirrored(&pointer_hand.landmarks[9], self.config.mirror_x);
        let Some(mut trail) = self.window_grab.take() else {
            // After a fling the same pose must be let go before it grabs again.
            if self.active_gesture == "window_fling" {
                return;
            }
            let mut trail = Trail::default();
            trail.push(ts, palm);
            self.window_grab = Some(trail);
            self.active_gesture = "window_grab".into();
            self.emit(events, ts, Emit { gesture: "window_grab", phase: "start", hand: hand.clone(), confidence, pointer, ..Default::default() });
            return;
        };
        let before = trail.0.back().map_or(palm, |p| (p.1, p.2));
        trail.push(ts, palm);
        let travel = trail.travel();
        let base = Emit { hand: hand.clone(), confidence, pointer, velocity: travel.as_ref().map(|t| t.velocity), ..Default::default() };
        if let Some(Travel { delta, velocity: (vx, vy) }) = travel
            && vx.abs() >= self.config.window_fling_velocity_threshold
            && vx.abs() > vy.abs() * 1.4
            && ts >= self.window_fling_cooldown_until_ms
        {
            self.window_fling_cooldown_until_ms = ts + self.cooldown("window_fling", 650);
            self.active_gesture = "window_fling".into();
            let direction = if vx < 0.0 { "left" } else { "right" };
            self.emit(events, ts, Emit { gesture: "window_fling", phase: "trigger", delta: Some(delta), target_direction: Some(direction), ..base });
            return;
        }
        self.window_grab = Some(trail);
        self.active_gesture = "window_grab".into();
        self.emit(events, ts, Emit { gesture: "window_grab", phase: "hold", delta: Some((palm.0 - before.0, palm.1 - before.1)), ..base });
    }

    /// Two raised fingers: up and down scrolls, a quick flick sideways changes tab.
    fn step_two_fingers(&mut self, events: &mut Vec<GestureDispatchEvent>, ts: i64, held: bool, confidence: f64, hand: &Option<String>, pointer_hand: &TrackedHandInput) {
        if !held {
            self.scroll = None;
            return;
        }
        let mut scroll = self.scroll.take().unwrap_or_else(Scroll::new);
        let (a, b) = (mirrored(&pointer_hand.landmarks[8], self.config.mirror_x), mirrored(&pointer_hand.landmarks[12], self.config.mirror_x));
        let raw = ((a.0 + b.0) / 2.0, (a.1 + b.1) / 2.0);
        scroll.trail.push(ts, raw);
        let (_, y) = scroll.filter.filter(raw, ts as f64 / 1000.0);
        let dy = y - scroll.last_y.replace(y).unwrap_or(y);
        let base = Emit { phase: "trigger", hand: hand.clone(), confidence, pointer: self.shown, ..Default::default() };
        let travel = scroll.trail.travel();
        let velocity = travel.as_ref().map_or((0.0, 0.0), |t| t.velocity);
        let sideways = velocity.0.abs() > velocity.1.abs() * 1.5;
        if let Some(Travel { delta, .. }) = travel
            && sideways
            && velocity.0.abs() >= self.config.swipe_velocity_threshold
            && delta.0.abs() >= SWIPE_MIN_TRAVEL
            && ts >= self.swipe_cooldown_until_ms
        {
            let (gesture, direction) = if velocity.0 < 0.0 { ("swipe_left", "left") } else { ("swipe_right", "right") };
            self.swipe_cooldown_until_ms = ts + self.config.swipe_cooldown_ms;
            self.scroll_cooldown_until_ms = self.scroll_cooldown_until_ms.max(ts + 220);
            scroll.trail.clear();
            (scroll.pending, scroll.moving) = (0.0, false);
            self.active_gesture = gesture.into();
            self.emit(events, ts, Emit { gesture, delta: Some(delta), velocity: Some(velocity), target_direction: Some(direction), ..base });
        } else if ts < self.scroll_cooldown_until_ms && !scroll.moving {
            scroll.pending = 0.0;
        } else {
            if !sideways {
                scroll.pending += dy;
            }
            scroll.moving |= scroll.pending.abs() >= SCROLL_SLOP;
            let notches = scroll.pending * self.config.scroll_sensitivity;
            if scroll.moving && notches.abs() >= SCROLL_STEP && ts >= self.scroll_cooldown_until_ms {
                scroll.pending = 0.0;
                self.scroll_cooldown_until_ms = ts + self.config.scroll_cooldown_ms;
                self.active_gesture = "scroll".into();
                let direction = if notches < 0.0 { "up" } else { "down" };
                self.emit(events, ts, Emit { gesture: "scroll", delta: Some((0.0, notches)), velocity: Some(velocity), target_direction: Some(direction), ..base });
            }
        }
        self.scroll = Some(scroll);
    }
}

fn mirrored(p: &HandLandmarkPoint, mirror_x: bool) -> (f64, f64) {
    (if mirror_x { 1.0 - p.x } else { p.x }, p.y)
}

/// A spot ahead of the index and middle knuckles that bending fingers leave alone.
fn pointer_anchor(lm: &[HandLandmarkPoint], mirror_x: bool) -> (f64, f64) {
    let (wrist, index, middle) = (mirrored(&lm[0], mirror_x), mirrored(&lm[5], mirror_x), mirrored(&lm[9], mirror_x));
    let knuckles = ((index.0 + middle.0) / 2.0, (index.1 + middle.1) / 2.0);
    (knuckles.0 + (knuckles.0 - wrist.0) * POINTER_REACH, knuckles.1 + (knuckles.1 - wrist.1) * POINTER_REACH)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::filters::test_support::{HandSpec, make_hand_landmarks};
    use crate::protocol::FaceGuardRegion;

    fn hand(spec: HandSpec) -> TrackedHandInput {
        TrackedHandInput { handedness: "right".into(), landmarks: make_hand_landmarks(spec), confidence: 0.95 }
    }

    fn frame(ts: i64, hands: Vec<TrackedHandInput>) -> HandFrameInput {
        HandFrameInput { timestamp_ms: ts, hands, ..Default::default() }
    }

    fn idx() -> HandSpec {
        HandSpec::new().fingers(true, false, false, false)
    }

    #[test]
    fn pinch_freeze_and_hysteresis_prevent_click_drift() {
        let cfg = VisionConfig {
            hand_mode: "single_hand".into(),
            mirror_x: false,
            pinch_enter_threshold: 0.30,
            pinch_exit_threshold: 0.48,
            pinch_drag_hold_ms: 260,
            deadzone: 0.0,
            ..Default::default()
        };
        let mut fsm = LunaxGestureFsm::new(cfg);
        let aim = fsm.step(&frame(100, vec![hand(idx())]));
        let ap = aim.pointer.unwrap();

        let on = fsm.step(&frame(140, vec![hand(HandSpec { pinch_norm: Some(0.22), index_tip_dx: 0.03, index_tip_dy: 0.025, ..idx() })]));
        assert!(on.pinch_frozen);
        let op = on.pointer.unwrap();
        assert_eq!((op.x, op.y), (ap.x, ap.y));
        assert!(on.events.is_empty());

        let mid = fsm.step(&frame(190, vec![hand(HandSpec { pinch_norm: Some(0.38), index_tip_dx: 0.04, ..idx() })]));
        assert!(mid.pinch_frozen);
        assert!(mid.events.is_empty());

        let rel = fsm.step(&frame(240, vec![hand(HandSpec { pinch_norm: Some(0.62), index_tip_dx: 0.05, ..idx() })]));
        assert!(!rel.pinch_frozen);
        assert_eq!(rel.events.len(), 1);
        assert_eq!(rel.events[0].gesture, "pinch_click");
        let cp = rel.events[0].pointer.unwrap();
        assert_eq!((cp.x, cp.y), (ap.x, ap.y));
    }

    #[test]
    fn clutch_dwell_window_fling_and_guards() {
        let cfg = VisionConfig {
            hand_mode: "single_hand".into(),
            mirror_x: false,
            clutch_dwell_ms: 200,
            window_fling_velocity_threshold: 1.5,
            face_guard_enabled: true,
            game_guard_enabled: true,
            ..Default::default()
        };
        let mut fsm = LunaxGestureFsm::new(cfg);
        fsm.step(&frame(100, vec![hand(HandSpec::new())]));
        let on = fsm.step(&frame(320, vec![hand(HandSpec::new())]));
        assert!(on.clutch_active);
        assert_eq!(on.suppressed_by, Some("clutch"));

        fsm.step(&frame(700, vec![hand(idx())]));
        fsm.step(&frame(800, vec![hand(HandSpec::new())]));
        let off = fsm.step(&frame(1050, vec![hand(HandSpec::new())]));
        assert!(!off.clutch_active);

        let spider = |cx: f64| HandSpec::new().at(cx, 0.5).fingers(true, false, false, true);
        let grab = fsm.step(&frame(1200, vec![hand(spider(0.40))]));
        assert_eq!(grab.events[0].gesture, "window_grab");
        assert_eq!(grab.events[0].phase, "start");
        let fling = fsm.step(&frame(1250, vec![hand(spider(0.60))]));
        assert_eq!(fling.events[0].gesture, "window_fling");
        assert_eq!(fling.events[0].target_direction.as_deref(), Some("right"));

        let mut face = frame(1400, vec![hand(HandSpec { pinch_norm: Some(0.2), ..idx().at(0.5, 0.35) })]);
        face.face_box = Some(FaceGuardRegion { x1: 0.35, y1: 0.15, x2: 0.65, y2: 0.45, chin_y: None });
        let fb = fsm.step(&face);
        assert!(fb.face_guard_suppressed);
        assert_eq!(fb.suppressed_by, Some("face_guard"));

        let mut game = frame(1450, vec![hand(HandSpec { pinch_norm: Some(0.2), ..idx().at(0.8, 0.7) })]);
        game.game_guard_active = true;
        game.game_guard_reason = Some("cs2.exe".into());
        assert_eq!(fsm.step(&game).suppressed_by, Some("game_guard"));

        let mut muted = frame(1500, vec![hand(HandSpec { pinch_norm: Some(0.2), ..idx().at(0.8, 0.7) })]);
        muted.muted = true;
        assert_eq!(fsm.step(&muted).suppressed_by, Some("muted"));
    }

    /// Drives the machine like a 30 fps camera.
    struct Cam {
        fsm: LunaxGestureFsm,
        ts: i64,
        log: Vec<(String, String)>,
        events: Vec<GestureDispatchEvent>,
    }

    impl Cam {
        fn new(config: VisionConfig) -> Self {
            Self { fsm: LunaxGestureFsm::new(config), ts: 1_000, log: Vec::new(), events: Vec::new() }
        }
        fn one_hand() -> Self {
            Self::new(VisionConfig { hand_mode: "single_hand".into(), mirror_x: false, ..Default::default() })
        }
        fn see(&mut self, hands: &[(&str, HandSpec)]) -> GestureStepResult {
            self.ts += 33;
            let hands = hands
                .iter()
                .map(|(side, spec)| TrackedHandInput { handedness: (*side).into(), landmarks: make_hand_landmarks(*spec), confidence: 0.95 })
                .collect();
            let r = self.fsm.step(&HandFrameInput { timestamp_ms: self.ts, hands, ..Default::default() });
            self.log.extend(r.events.iter().map(|e| (e.gesture.clone(), e.phase.clone())));
            self.events.extend(r.events.iter().cloned());
            r
        }
        fn right(&mut self, spec: HandSpec) -> GestureStepResult {
            self.see(&[("right", spec)])
        }
        fn hold(&mut self, frames: usize, spec: HandSpec) -> GestureStepResult {
            (0..frames).map(|_| self.right(spec)).last().expect("at least one frame")
        }
        fn count(&self, gesture: &str, phase: &str) -> usize {
            self.log.iter().filter(|(g, p)| g == gesture && p == phase).count()
        }
    }

    fn pointing() -> HandSpec {
        HandSpec::new().fingers(true, false, false, false)
    }
    fn pinching() -> HandSpec {
        HandSpec { pinch_norm: Some(0.12), ..pointing() }
    }
    fn xy(r: &GestureStepResult) -> (f64, f64) {
        r.pointer.map(|p| (p.x, p.y)).expect("a pointer")
    }

    #[test]
    fn a_shaking_hand_gives_a_still_pointer() {
        let mut cam = Cam::one_hand();
        cam.hold(20, pointing());
        // About three pixels of tracker noise in a 1280 px picture.
        let mut noise = 7_u32;
        let mut spread = (f64::MAX, f64::MIN);
        for _ in 0..90 {
            noise = noise.wrapping_mul(1_103_515_245).wrapping_add(12_345);
            let jitter = (f64::from((noise >> 16) & 0x3ff) / 1023.0 - 0.5) * 0.005;
            let x = xy(&cam.right(pointing().at(0.5 + jitter, 0.5))).0;
            spread = (spread.0.min(x), spread.1.max(x));
        }
        assert!(spread.1 - spread.0 < 0.0016, "wobble {}", spread.1 - spread.0);
    }

    #[test]
    fn a_fast_hand_is_not_left_behind() {
        let mut cam = Cam::one_hand();
        let start = xy(&cam.hold(10, pointing().at(0.3, 0.5))).0;
        let mut late = 0.0_f64;
        for i in 1..=10 {
            let gone = 0.04 * f64::from(i);
            let x = xy(&cam.right(pointing().at(0.3 + gone, 0.5))).0;
            if i > 3 {
                late = late.max(gone - (x - start));
            }
        }
        assert!(late < 0.04, "more than one frame late: {late}");
    }

    #[test]
    fn a_click_lands_where_the_pointer_was_before_the_fingers_closed() {
        let mut cam = Cam::one_hand();
        let aim = xy(&cam.hold(15, pointing()));
        // The hand sags while the fingers close and open.
        for (i, spec) in [pointing(), pinching(), pinching(), pinching(), pointing(), pointing()].into_iter().enumerate() {
            cam.right(spec.at(0.5, 0.5 + 0.004 * i as f64));
        }
        let click = cam.events.iter().find(|e| e.gesture == "pinch_click").expect("a click");
        let at = click.pointer.expect("a spot");
        assert!((at.x - aim.0).hypot(at.y - aim.1) < 0.003, "{at:?} vs {aim:?}");
        assert_eq!(cam.count("pinch_drag", "start"), 0);
    }

    #[test]
    fn two_quick_pinches_click_the_same_spot() {
        let mut cam = Cam::one_hand();
        cam.hold(15, pointing());
        for (i, spec) in [pinching(), pinching(), pinching(), pointing(), pointing(), pointing(), pinching(), pinching(), pinching(), pointing(), pointing()].into_iter().enumerate() {
            cam.right(spec.at(0.5 + 0.003 * i as f64, 0.5));
        }
        let spots: Vec<_> = cam.events.iter().filter(|e| e.gesture == "pinch_click").map(|e| e.pointer.map(|p| (p.x, p.y))).collect();
        assert_eq!(spots.len(), 2);
        assert_eq!(spots[0], spots[1]);
    }

    #[test]
    fn nothing_jumps_when_a_pinch_is_let_go() {
        let mut cam = Cam::one_hand();
        cam.hold(15, pointing());
        cam.right(pinching());
        let mut last = xy(&cam.right(pinching().at(0.51, 0.51)));
        for _ in 0..6 {
            let now = xy(&cam.right(pointing().at(0.51, 0.51)));
            assert!((now.0 - last.0).hypot(now.1 - last.1) < 0.004, "{last:?} -> {now:?}");
            last = now;
        }
    }

    #[test]
    fn a_blink_of_the_camera_does_not_drop_a_drag() {
        let mut cam = Cam::one_hand();
        cam.hold(10, pointing());
        cam.hold(12, pinching());
        assert_eq!(cam.count("pinch_drag", "start"), 1);
        for _ in 0..5 {
            cam.see(&[]);
        }
        cam.hold(3, pinching());
        assert_eq!(cam.count("pinch_drag", "end"), 0);
        for _ in 0..12 {
            cam.see(&[]);
        }
        assert_eq!(cam.count("pinch_drag", "end"), 1, "a hand that is really gone lets go");
    }

    #[test]
    fn moving_with_closed_fingers_drags_at_once() {
        let mut cam = Cam::one_hand();
        cam.hold(10, pointing());
        for i in 0..5 {
            cam.right(pinching().at(0.5 + 0.02 * f64::from(i), 0.5));
        }
        assert_eq!(cam.count("pinch_drag", "start"), 1);
        cam.hold(3, pointing().at(0.58, 0.5));
        assert_eq!(cam.count("pinch_drag", "end"), 1);
        assert_eq!(cam.count("pinch_click", "trigger"), 0);
    }

    #[test]
    fn one_misread_frame_is_ignored() {
        let mut cam = Cam::one_hand();
        cam.hold(10, pointing());
        cam.right(HandSpec { pinch_norm: Some(0.28), ..pointing() });
        cam.hold(5, pointing());
        cam.right(HandSpec::new().fingers(true, true, false, false));
        cam.hold(5, pointing());
        assert!(cam.events.is_empty(), "{:?}", cam.log);
    }

    #[test]
    fn the_pointer_hand_can_click_with_two_hands_too() {
        let mut cam = Cam::new(VisionConfig { mirror_x: false, ..Default::default() });
        cam.hold(10, pointing());
        cam.hold(3, pinching());
        cam.hold(3, pointing());
        assert_eq!(cam.count("pinch_click", "trigger"), 1);
        let rest = HandSpec { thumb_out: true, ..HandSpec::new().fingers(true, true, true, false) }.at(0.2, 0.6);
        let helper_pinch = HandSpec { pinch_norm: Some(0.12), ..pointing() }.at(0.2, 0.6);
        for helper in [rest, rest, helper_pinch, helper_pinch, rest, rest, rest] {
            cam.see(&[("right", pointing()), ("left", helper)]);
        }
        assert_eq!(cam.count("pinch_click", "trigger"), 2, "{:?}", cam.log);
    }

    #[test]
    fn a_lone_other_hand_takes_the_pointer_after_a_moment() {
        let mut cam = Cam::new(VisionConfig { mirror_x: false, ..Default::default() });
        assert!(cam.see(&[("left", pointing())]).pointer.is_none());
        let r = (0..20).map(|_| cam.see(&[("left", pointing())])).last().unwrap();
        assert!(r.pointer.is_some());
    }

    #[test]
    fn slow_scrolling_adds_up_and_a_still_hand_scrolls_nothing() {
        let two = HandSpec::new().fingers(true, true, false, false);
        let mut cam = Cam::one_hand();
        cam.hold(40, two);
        assert_eq!(cam.count("scroll", "trigger"), 0);
        for i in 0..40 {
            cam.right(two.at(0.5, 0.5 + 0.004 * f64::from(i)));
        }
        let total: f64 = cam.events.iter().filter(|e| e.gesture == "scroll").filter_map(|e| e.delta_y).sum();
        let expected = 0.004 * 39.0 * cam.fsm.config.scroll_sensitivity;
        assert!((total - expected).abs() < expected * 0.25, "{total} of {expected}");
        assert_eq!(cam.count("swipe_left", "trigger") + cam.count("swipe_right", "trigger"), 0);
    }

    #[test]
    fn a_held_palm_wakes_once_and_a_waving_one_never() {
        let palm = HandSpec::new().fingers(true, true, true, true);
        let mut cam = Cam::one_hand();
        cam.hold(90, palm);
        assert_eq!(cam.count("open_palm_wake", "trigger"), 1);
        let mut waving = Cam::one_hand();
        for i in 0..90 {
            waving.right(palm.at(0.5 + 0.12 * (f64::from(i) * 0.5).sin(), 0.5));
        }
        assert_eq!(waving.count("open_palm_wake", "trigger"), 0);
    }

    #[test]
    fn a_wide_picture_does_not_bend_the_pinch_distance() {
        // The same round hand seen by a 16:9 camera is squeezed sideways.
        let squeezed = |spec: HandSpec| -> Vec<HandLandmarkPoint> {
            make_hand_landmarks(spec).into_iter().map(|p| HandLandmarkPoint::new(p.x * 9.0 / 16.0, p.y, p.z * 9.0 / 16.0)).collect()
        };
        let open = HandSpec { pinch_norm: Some(0.42), ..pointing() };
        let mut fsm = LunaxGestureFsm::new(VisionConfig { hand_mode: "single_hand".into(), mirror_x: false, ..Default::default() });
        for i in 0..6 {
            let hands = vec![TrackedHandInput { handedness: "right".into(), landmarks: squeezed(open), confidence: 0.95 }];
            let r = fsm.step(&HandFrameInput { timestamp_ms: 1_000 + i * 33, hands, aspect: 16.0 / 9.0, ..Default::default() });
            assert!(!r.pinch_frozen, "an open hand reads as a pinch");
        }
    }

    #[test]
    fn helper_hand_signs_right_click_and_double_click_once_each() {
        let helper = |spec: HandSpec| spec.at(0.2, 0.6);
        let mut cam = Cam::new(VisionConfig { mirror_x: false, ..Default::default() });
        cam.hold(6, pointing());
        for _ in 0..6 {
            cam.see(&[("right", pointing()), ("left", helper(HandSpec::new().fingers(true, true, false, false)))]);
        }
        for _ in 0..6 {
            cam.see(&[("right", pointing()), ("left", helper(HandSpec::new()))]);
        }
        assert_eq!((cam.count("right_click", "trigger"), cam.count("double_click", "trigger")), (1, 1), "{:?}", cam.log);
    }

    #[test]
    fn two_open_palms_stop_everything_and_let_go_of_a_drag() {
        let palm = HandSpec::new().fingers(true, true, true, true);
        let mut cam = Cam::new(VisionConfig { mirror_x: false, ..Default::default() });
        cam.hold(6, pointing());
        cam.hold(12, pinching());
        for _ in 0..14 {
            cam.see(&[("right", palm), ("left", palm.at(0.2, 0.6))]);
        }
        assert_eq!((cam.count("pinch_drag", "end"), cam.count("estop", "trigger")), (1, 1), "{:?}", cam.log);
        assert_eq!(cam.count("open_palm_wake", "trigger") + cam.count("radial_menu", "trigger"), 0);
    }
}
