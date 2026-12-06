//! Deterministic gesture finite state machine (1:1 port of gesture_fsm.py).
//!
//! - Pinch-freeze cursor lock + enter/exit hysteresis
//! - Clutch dwell toggle (fist hold)
//! - Two-finger scroll & horizontal swipe cooldowns
//! - Window grab + high-velocity multi-monitor fling
//! - Face-guard, game-guard, mute, and E-stop suppression

use crate::filters::{ClassifiedHandPose, FaceZone, OneEuroFilter1D, clamp01, classify_hand_pose, is_hand_near_face_guard};
use crate::protocol::{
    GestureBinding, GestureDispatchEvent, HandFrameInput, HandLandmarkPoint, PointerCoordinate, TrackedHandInput,
    VisionConfig,
};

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
    delta_x: Option<f64>,
    delta_y: Option<f64>,
    velocity_x: Option<f64>,
    velocity_y: Option<f64>,
    target_direction: Option<&'a str>,
    suppressed_by: Option<&'a str>,
}

pub struct LunaxGestureFsm {
    pub config: VisionConfig,
    filter_x: OneEuroFilter1D,
    filter_y: OneEuroFilter1D,
    event_seq: u64,
    pub muted: bool,
    pub game_guard_active: bool,
    pub estop_active: bool,

    pub active_gesture: String,
    pub pointer: Option<PointerCoordinate>,
    last_committed: Option<(f64, f64)>,

    pub pinch_active: bool,
    pub pinch_dragging: bool,
    pinch_start_ms: i64,
    pinch_frozen_pointer: Option<(f64, f64)>,
    pinch_cooldown_until_ms: i64,

    right_click_active: bool,
    right_click_cooldown_until_ms: i64,
    double_click_active: bool,
    double_click_cooldown_until_ms: i64,

    pub clutch_active: bool,
    fist_start_ms: Option<i64>,
    fist_toggled_clutch: bool,
    clutch_cooldown_until_ms: i64,

    two_finger_prev: Option<(f64, f64, i64)>,
    scroll_cooldown_until_ms: i64,
    swipe_cooldown_until_ms: i64,

    pub window_grab_active: bool,
    window_grab_prev: Option<(f64, f64, i64)>,
    window_fling_cooldown_until_ms: i64,

    radial_hold_start_ms: Option<i64>,
    radial_cooldown_until_ms: i64,
    wake_hold_start_ms: Option<i64>,
    wake_cooldown_until_ms: i64,
    estop_hold_start_ms: Option<i64>,
    estop_cooldown_until_ms: i64,

    pub face_guard_suppressed: bool,
}

impl LunaxGestureFsm {
    pub fn new(config: VisionConfig) -> Self {
        let fx = OneEuroFilter1D::new(config.one_euro_min_cutoff, config.one_euro_beta, config.one_euro_d_cutoff);
        let fy = fx.clone();
        Self {
            config,
            filter_x: fx,
            filter_y: fy,
            event_seq: 0,
            muted: false,
            game_guard_active: false,
            estop_active: false,
            active_gesture: "none".into(),
            pointer: None,
            last_committed: None,
            pinch_active: false,
            pinch_dragging: false,
            pinch_start_ms: 0,
            pinch_frozen_pointer: None,
            pinch_cooldown_until_ms: 0,
            right_click_active: false,
            right_click_cooldown_until_ms: 0,
            double_click_active: false,
            double_click_cooldown_until_ms: 0,
            clutch_active: false,
            fist_start_ms: None,
            fist_toggled_clutch: false,
            clutch_cooldown_until_ms: 0,
            two_finger_prev: None,
            scroll_cooldown_until_ms: 0,
            swipe_cooldown_until_ms: 0,
            window_grab_active: false,
            window_grab_prev: None,
            window_fling_cooldown_until_ms: 0,
            radial_hold_start_ms: None,
            radial_cooldown_until_ms: 0,
            wake_hold_start_ms: None,
            wake_cooldown_until_ms: 0,
            estop_hold_start_ms: None,
            estop_cooldown_until_ms: 0,
            face_guard_suppressed: false,
        }
    }

    pub fn update_config(&mut self, config: VisionConfig) {
        self.filter_x.configure(config.one_euro_min_cutoff, config.one_euro_beta, Some(config.one_euro_d_cutoff));
        self.filter_y.configure(config.one_euro_min_cutoff, config.one_euro_beta, Some(config.one_euro_d_cutoff));
        self.config = config;
    }

    pub fn set_muted(&mut self, muted: bool) {
        self.muted = muted;
    }

    pub fn set_game_guard(&mut self, active: bool) {
        self.game_guard_active = active;
    }

    pub fn pinch_frozen(&self) -> bool {
        self.pinch_frozen_pointer.is_some() && !self.pinch_dragging
    }

    pub fn reset(&mut self) {
        let seq = self.event_seq;
        let (muted, gg) = (self.muted, self.game_guard_active);
        let config = self.config.clone();
        let (mut fx, mut fy) = (self.filter_x.clone(), self.filter_y.clone());
        fx.reset();
        fy.reset();
        *self = Self::new(config);
        self.filter_x = fx;
        self.filter_y = fy;
        self.event_seq = seq;
        self.muted = muted;
        self.game_guard_active = gg;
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

    fn emit(&mut self, events: &mut Vec<GestureDispatchEvent>, ts: i64, e: Emit<'_>) -> bool {
        if !self.is_gesture_enabled(e.gesture) {
            return false;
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
            delta_x: e.delta_x,
            delta_y: e.delta_y,
            velocity_x: e.velocity_x,
            velocity_y: e.velocity_y,
            target_direction: e.target_direction.map(str::to_string),
            suppressed_by: e.suppressed_by.map(str::to_string),
            action,
        });
        true
    }

    fn release_active_latches(&mut self, events: &mut Vec<GestureDispatchEvent>, ts: i64, suppressed_by: Option<&str>) {
        let dom = Some(self.config.dominant_hand.clone());
        if self.pinch_dragging {
            let e = Emit { gesture: "pinch_drag", phase: "end", hand: dom.clone(), confidence: 1.0, pointer: self.pointer, suppressed_by, ..Default::default() };
            self.emit(events, ts, e);
        }
        if self.window_grab_active {
            let e = Emit { gesture: "window_grab", phase: "end", hand: dom, confidence: 1.0, pointer: self.pointer, suppressed_by, ..Default::default() };
            self.emit(events, ts, e);
        }
        self.pinch_active = false;
        self.pinch_dragging = false;
        self.pinch_frozen_pointer = None;
        self.right_click_active = false;
        self.double_click_active = false;
        self.window_grab_active = false;
        self.window_grab_prev = None;
        self.two_finger_prev = None;
        self.fist_start_ms = None;
        self.fist_toggled_clutch = false;
        self.radial_hold_start_ms = None;
        self.wake_hold_start_ms = None;
        self.estop_hold_start_ms = None;
        self.active_gesture = "none".into();
    }

    fn filter_pointer(&mut self, lm: &[HandLandmarkPoint], ts: i64, frozen: bool) -> PointerCoordinate {
        if frozen {
            if let Some((x, y)) = self.pinch_frozen_pointer {
                return PointerCoordinate::new(x, y, true);
            }
        }
        let idx_tip = lm[8];
        let raw_x = clamp01(if self.config.mirror_x { 1.0 - idx_tip.x } else { idx_tip.x });
        let raw_y = clamp01(idx_tip.y);
        let t_sec = ts as f64 / 1000.0;
        let fx = clamp01(self.filter_x.filter(raw_x, t_sec));
        let fy = clamp01(self.filter_y.filter(raw_y, t_sec));
        if let Some((lx, ly)) = self.last_committed {
            if (fx - lx).hypot(fy - ly) < self.config.deadzone {
                return PointerCoordinate::new(lx, ly, false);
            }
        }
        self.last_committed = Some((fx, fy));
        PointerCoordinate::new(fx, fy, false)
    }

    fn result(&self, active: &str, pointer: Option<PointerCoordinate>, events: Vec<GestureDispatchEvent>, suppressed_by: Option<&'static str>, pinch_frozen: bool, face: bool, hand_count: usize) -> GestureStepResult {
        GestureStepResult {
            active_gesture: active.to_string(),
            pointer,
            events,
            suppressed_by,
            clutch_active: self.clutch_active,
            pinch_frozen,
            face_guard_suppressed: face,
            hand_count,
        }
    }

    pub fn step(&mut self, frame: &HandFrameInput) -> GestureStepResult {
        let mut events: Vec<GestureDispatchEvent> = Vec::new();
        let ts = frame.timestamp_ms;

        if self.muted || frame.muted {
            self.face_guard_suppressed = false;
            self.release_active_latches(&mut events, ts, Some("muted"));
            return self.result("none", self.pointer, events, Some("muted"), false, false, frame.hands.len());
        }

        let effective_game_guard = self.config.game_guard_enabled
            && !self.config.game_guard_override
            && (self.game_guard_active || frame.game_guard_active);
        if effective_game_guard {
            self.face_guard_suppressed = false;
            self.release_active_latches(&mut events, ts, Some("game_guard"));
            return self.result("none", self.pointer, events, Some("game_guard"), false, false, frame.hands.len());
        }

        let valid_hands: Vec<&TrackedHandInput> = frame.hands.iter().filter(|h| h.landmarks.len() >= 21).collect();
        let usable_hands: Vec<&TrackedHandInput> = match (self.config.face_guard_enabled, frame.face_box) {
            (true, Some(face)) => {
                let zone = FaceZone::Box(face);
                valid_hands.iter().copied().filter(|h| !is_hand_near_face_guard(&h.landmarks, Some(&zone))).collect()
            }
            _ => valid_hands.clone(),
        };

        self.face_guard_suppressed = !valid_hands.is_empty() && usable_hands.is_empty();
        if self.face_guard_suppressed {
            self.release_active_latches(&mut events, ts, Some("face_guard"));
            return self.result("none", self.pointer, events, Some("face_guard"), false, true, valid_hands.len());
        }

        if usable_hands.is_empty() {
            self.estop_active = false;
            self.release_active_latches(&mut events, ts, None);
            return self.result("none", self.pointer, events, None, false, false, 0);
        }

        let dominant = self.config.dominant_hand.clone();
        let non_dominant = if dominant == "right" { "left" } else { "right" };
        let single = self.config.hand_mode == "single_hand";
        let two = self.config.hand_mode == "two_hand";

        let mut pointer_hand = usable_hands.iter().copied().find(|h| h.handedness == dominant);
        if pointer_hand.is_none() && single {
            pointer_hand = Some(usable_hands[0]);
        }
        let action_hand = if two { usable_hands.iter().copied().find(|h| h.handedness == non_dominant) } else { None };

        let enter = self.config.pinch_enter_threshold;
        let exit = self.config.pinch_exit_threshold;
        let pointer_class: Option<ClassifiedHandPose> = pointer_hand
            .map(|h| classify_hand_pose(&h.landmarks, single && self.pinch_active, single && self.right_click_active, enter, exit));
        let action_class: Option<ClassifiedHandPose> =
            action_hand.map(|h| classify_hand_pose(&h.landmarks, two && self.pinch_active, false, enter, exit));

        let p_pose = pointer_class.map(|c| c.pose).unwrap_or("");
        let a_pose = action_class.map(|c| c.pose).unwrap_or("");
        let p_hand = pointer_hand.map(|h| h.handedness.clone());
        let p_conf = pointer_class.map(|c| c.confidence).unwrap_or(0.0);

        let both_open_palms = p_pose == "open_palm" && a_pose == "open_palm";
        let thumb_down_stop = p_pose == "thumb_down";
        if both_open_palms || thumb_down_stop {
            let start = *self.estop_hold_start_ms.get_or_insert(ts);
            let hold_req = self.hold("estop", 260);
            let cooldown = self.cooldown("estop", 800);
            if ts - start >= hold_req && ts >= self.estop_cooldown_until_ms {
                self.release_active_latches(&mut events, ts, Some("estop"));
                self.estop_active = true;
                self.estop_cooldown_until_ms = ts + cooldown;
                self.active_gesture = "estop".into();
                let conf = pointer_class.map(|c| c.confidence).unwrap_or(0.9);
                let e = Emit { gesture: "estop", phase: "trigger", hand: p_hand.clone(), confidence: conf, pointer: self.pointer, ..Default::default() };
                self.emit(&mut events, ts, e);
                return self.result("estop", self.pointer, events, Some("estop"), false, false, usable_hands.len());
            }
        } else {
            self.estop_hold_start_ms = None;
            self.estop_active = false;
        }

        // Clutch dwell toggle on pointer hand fist.
        if pointer_hand.is_some() && p_pose == "fist" {
            if self.fist_start_ms.is_none() {
                self.fist_start_ms = Some(ts);
                self.fist_toggled_clutch = false;
            }
            let start = self.fist_start_ms.unwrap_or(ts);
            if !self.fist_toggled_clutch && ts - start >= self.config.clutch_dwell_ms && ts >= self.clutch_cooldown_until_ms {
                self.clutch_active = !self.clutch_active;
                self.fist_toggled_clutch = true;
                self.clutch_cooldown_until_ms = ts + self.cooldown("clutch_pause", 350);
                if self.clutch_active {
                    self.pinch_active = false;
                    self.pinch_dragging = false;
                    self.pinch_frozen_pointer = None;
                    self.two_finger_prev = None;
                }
                self.active_gesture = "clutch_pause".into();
                let phase = if self.clutch_active { "start" } else { "end" };
                let e = Emit { gesture: "clutch_pause", phase, hand: p_hand.clone(), confidence: p_conf, pointer: self.pointer, ..Default::default() };
                self.emit(&mut events, ts, e);
            }
            if self.clutch_active {
                let frozen = self.pointer.map(|p| PointerCoordinate::new(p.x, p.y, true));
                return self.result("clutch_pause", frozen, events, Some("clutch"), false, false, usable_hands.len());
            }
        } else {
            self.fist_start_ms = None;
            self.fist_toggled_clutch = false;
        }

        if self.clutch_active {
            let frozen = self.pointer.map(|p| PointerCoordinate::new(p.x, p.y, true));
            return self.result("clutch_pause", frozen, events, Some("clutch"), false, false, usable_hands.len());
        }

        let (pinch_source_hand, pinch_source_class) = if two { (action_hand, action_class) } else { (pointer_hand, pointer_class) };
        let is_pinching_now = pinch_source_class.map(|c| c.pose == "pinch").unwrap_or(false);

        if let Some(ph) = pointer_hand {
            if is_pinching_now && !self.pinch_active {
                let (ax, ay) = match self.last_committed {
                    Some(lc) => lc,
                    None => {
                        let p = self.filter_pointer(&ph.landmarks, ts, false);
                        (p.x, p.y)
                    }
                };
                self.pinch_frozen_pointer = Some((ax, ay));
                self.pointer = Some(PointerCoordinate::new(ax, ay, true));
            } else {
                let should_freeze = is_pinching_now && !self.pinch_dragging;
                self.pointer = Some(self.filter_pointer(&ph.landmarks, ts, should_freeze));
            }
        }

        if let (true, Some(src_hand), Some(src_class)) = (is_pinching_now, pinch_source_hand, pinch_source_class) {
            if !self.pinch_active {
                self.pinch_active = true;
                self.pinch_dragging = false;
                self.pinch_start_ms = ts;
                if let (Some(p), None) = (self.pointer, self.pinch_frozen_pointer) {
                    self.pinch_frozen_pointer = Some((p.x, p.y));
                }
                self.active_gesture = "pinch_click".into();
            } else if !self.pinch_dragging && ts - self.pinch_start_ms >= self.config.pinch_drag_hold_ms {
                self.pinch_dragging = true;
                self.pinch_frozen_pointer = None;
                if let Some(ph) = pointer_hand {
                    self.pointer = Some(self.filter_pointer(&ph.landmarks, ts, false));
                }
                self.active_gesture = "pinch_drag".into();
                let e = Emit { gesture: "pinch_drag", phase: "start", hand: Some(src_hand.handedness.clone()), confidence: src_class.confidence, pointer: self.pointer, ..Default::default() };
                self.emit(&mut events, ts, e);
            } else if self.pinch_dragging {
                self.active_gesture = "pinch_drag".into();
                let e = Emit { gesture: "pinch_drag", phase: "hold", hand: Some(src_hand.handedness.clone()), confidence: src_class.confidence, pointer: self.pointer, ..Default::default() };
                self.emit(&mut events, ts, e);
            }
        } else if self.pinch_active {
            let click_pointer = match self.pinch_frozen_pointer {
                Some((x, y)) => Some(PointerCoordinate::new(x, y, true)),
                None => self.pointer,
            };
            let hand = Some(pinch_source_hand.map(|h| h.handedness.clone()).unwrap_or_else(|| dominant.clone()));
            if self.pinch_dragging {
                let e = Emit { gesture: "pinch_drag", phase: "end", hand, confidence: 0.9, pointer: self.pointer, ..Default::default() };
                self.emit(&mut events, ts, e);
            } else if ts >= self.pinch_cooldown_until_ms {
                self.pinch_cooldown_until_ms = ts + self.cooldown("pinch_click", 140);
                let e = Emit { gesture: "pinch_click", phase: "trigger", hand, confidence: 0.92, pointer: click_pointer, ..Default::default() };
                self.emit(&mut events, ts, e);
            }
            self.pinch_active = false;
            self.pinch_dragging = false;
            self.pinch_frozen_pointer = None;
            self.active_gesture = "none".into();
        }

        let is_right_click = if two { a_pose == "two" } else { p_pose == "middle_pinch" };
        if is_right_click {
            if !self.right_click_active && ts >= self.right_click_cooldown_until_ms {
                self.right_click_active = true;
                self.right_click_cooldown_until_ms = ts + self.cooldown("right_click", 320);
                self.active_gesture = "right_click".into();
                let (hand, conf) = match (two, action_hand, action_class) {
                    (true, Some(ah), Some(ac)) => (ah.handedness.clone(), ac.confidence),
                    (true, Some(ah), None) => (ah.handedness.clone(), pointer_class.map(|c| c.confidence).unwrap_or(0.88)),
                    (true, None, Some(ac)) => (p_hand.clone().unwrap_or_else(|| dominant.clone()), ac.confidence),
                    _ => (p_hand.clone().unwrap_or_else(|| dominant.clone()), pointer_class.map(|c| c.confidence).unwrap_or(0.88)),
                };
                let e = Emit { gesture: "right_click", phase: "trigger", hand: Some(hand), confidence: conf, pointer: self.pointer, ..Default::default() };
                self.emit(&mut events, ts, e);
            }
        } else {
            self.right_click_active = false;
        }

        if let (true, Some(ah), Some(ac)) = (two, action_hand, action_class) {
            if ac.pose == "fist" {
                if !self.double_click_active && ts >= self.double_click_cooldown_until_ms {
                    self.double_click_active = true;
                    self.double_click_cooldown_until_ms = ts + self.cooldown("double_click", 380);
                    self.active_gesture = "double_click".into();
                    let e = Emit { gesture: "double_click", phase: "trigger", hand: Some(ah.handedness.clone()), confidence: ac.confidence, pointer: self.pointer, ..Default::default() };
                    self.emit(&mut events, ts, e);
                }
            } else {
                self.double_click_active = false;
            }

            if ac.pose == "open_palm" && !both_open_palms {
                let start = *self.radial_hold_start_ms.get_or_insert(ts);
                let hold_req = self.hold("radial_menu", 360);
                let cooldown = self.cooldown("radial_menu", 600);
                if ts - start >= hold_req && ts >= self.radial_cooldown_until_ms {
                    self.radial_cooldown_until_ms = ts + cooldown;
                    self.radial_hold_start_ms = Some(ts);
                    self.active_gesture = "radial_menu".into();
                    let e = Emit { gesture: "radial_menu", phase: "trigger", hand: Some(ah.handedness.clone()), confidence: ac.confidence, pointer: self.pointer, ..Default::default() };
                    self.emit(&mut events, ts, e);
                }
            } else {
                self.radial_hold_start_ms = None;
            }
        } else {
            self.double_click_active = false;
            self.radial_hold_start_ms = None;
        }

        match pointer_hand {
            Some(ph) if p_pose == "spider" => {
                let lm9 = ph.landmarks[9];
                let palm_x = clamp01(if self.config.mirror_x { 1.0 - lm9.x } else { lm9.x });
                let palm_y = clamp01(lm9.y);
                if !self.window_grab_active {
                    self.window_grab_active = true;
                    self.window_grab_prev = Some((palm_x, palm_y, ts));
                    self.active_gesture = "window_grab".into();
                    let e = Emit { gesture: "window_grab", phase: "start", hand: p_hand.clone(), confidence: p_conf, pointer: self.pointer, ..Default::default() };
                    self.emit(&mut events, ts, e);
                } else if let Some((px, py, pt)) = self.window_grab_prev {
                    let dt_sec = ((ts - pt) as f64 / 1000.0).max(0.008);
                    let (dx, dy) = (palm_x - px, palm_y - py);
                    let (vx, vy) = (dx / dt_sec, dy / dt_sec);
                    self.window_grab_prev = Some((palm_x, palm_y, ts));
                    if vx.abs() >= self.config.window_fling_velocity_threshold
                        && vx.abs() > vy.abs() * 1.4
                        && ts >= self.window_fling_cooldown_until_ms
                    {
                        self.window_fling_cooldown_until_ms = ts + self.cooldown("window_fling", 650);
                        self.window_grab_active = false;
                        self.window_grab_prev = None;
                        self.active_gesture = "window_fling".into();
                        let e = Emit {
                            gesture: "window_fling",
                            phase: "trigger",
                            hand: p_hand.clone(),
                            confidence: p_conf,
                            pointer: self.pointer,
                            delta_x: Some(dx),
                            delta_y: Some(dy),
                            velocity_x: Some(vx),
                            velocity_y: Some(vy),
                            target_direction: Some(if vx < 0.0 { "left" } else { "right" }),
                            ..Default::default()
                        };
                        self.emit(&mut events, ts, e);
                    } else {
                        self.active_gesture = "window_grab".into();
                        let e = Emit {
                            gesture: "window_grab",
                            phase: "hold",
                            hand: p_hand.clone(),
                            confidence: p_conf,
                            pointer: self.pointer,
                            delta_x: Some(dx),
                            delta_y: Some(dy),
                            velocity_x: Some(vx),
                            velocity_y: Some(vy),
                            ..Default::default()
                        };
                        self.emit(&mut events, ts, e);
                    }
                }
            }
            _ if self.window_grab_active => {
                self.window_grab_active = false;
                self.window_grab_prev = None;
                let hand = Some(p_hand.clone().unwrap_or_else(|| dominant.clone()));
                let e = Emit { gesture: "window_grab", phase: "end", hand, confidence: 0.9, pointer: self.pointer, ..Default::default() };
                self.emit(&mut events, ts, e);
            }
            _ => {}
        }

        match pointer_hand {
            Some(ph) if p_pose == "two" => {
                let (idx_tip, mid_tip) = (ph.landmarks[8], ph.landmarks[12]);
                let raw_mid_x = (idx_tip.x + mid_tip.x) / 2.0;
                let mid_x = clamp01(if self.config.mirror_x { 1.0 - raw_mid_x } else { raw_mid_x });
                let mid_y = clamp01((idx_tip.y + mid_tip.y) / 2.0);
                if let Some((px, py, pt)) = self.two_finger_prev {
                    let dt_sec = ((ts - pt) as f64 / 1000.0).max(0.008);
                    let (dx, dy) = (mid_x - px, mid_y - py);
                    let (vx, vy) = (dx / dt_sec, dy / dt_sec);
                    if vx.abs() >= self.config.swipe_velocity_threshold
                        && vx.abs() > vy.abs() * 1.5
                        && ts >= self.swipe_cooldown_until_ms
                    {
                        let g = if vx < 0.0 { "swipe_left" } else { "swipe_right" };
                        self.swipe_cooldown_until_ms = ts + self.config.swipe_cooldown_ms;
                        self.scroll_cooldown_until_ms = self.scroll_cooldown_until_ms.max(ts + 220);
                        self.active_gesture = g.into();
                        let e = Emit {
                            gesture: g,
                            phase: "trigger",
                            hand: p_hand.clone(),
                            confidence: p_conf,
                            pointer: self.pointer,
                            delta_x: Some(dx),
                            delta_y: Some(dy),
                            velocity_x: Some(vx),
                            velocity_y: Some(vy),
                            target_direction: Some(if vx < 0.0 { "left" } else { "right" }),
                            ..Default::default()
                        };
                        self.emit(&mut events, ts, e);
                    } else if dy.abs() >= 0.012 && ts >= self.scroll_cooldown_until_ms {
                        self.scroll_cooldown_until_ms = ts + self.config.scroll_cooldown_ms;
                        self.active_gesture = "scroll".into();
                        let e = Emit {
                            gesture: "scroll",
                            phase: "trigger",
                            hand: p_hand.clone(),
                            confidence: p_conf,
                            pointer: self.pointer,
                            delta_x: Some(dx),
                            delta_y: Some(dy * self.config.scroll_sensitivity),
                            velocity_y: Some(vy),
                            target_direction: Some(if dy < 0.0 { "up" } else { "down" }),
                            ..Default::default()
                        };
                        self.emit(&mut events, ts, e);
                    }
                }
                self.two_finger_prev = Some((mid_x, mid_y, ts));
            }
            _ => self.two_finger_prev = None,
        }

        if pointer_hand.is_some() && p_pose == "open_palm" && !both_open_palms {
            let start = *self.wake_hold_start_ms.get_or_insert(ts);
            let hold_req = self.hold("open_palm_wake", 450);
            let cooldown = self.cooldown("open_palm_wake", 900);
            if ts - start >= hold_req && ts >= self.wake_cooldown_until_ms {
                self.wake_cooldown_until_ms = ts + cooldown;
                self.wake_hold_start_ms = Some(ts);
                self.active_gesture = "open_palm_wake".into();
                let e = Emit { gesture: "open_palm_wake", phase: "trigger", hand: p_hand.clone(), confidence: p_conf, pointer: self.pointer, ..Default::default() };
                self.emit(&mut events, ts, e);
            }
        } else {
            self.wake_hold_start_ms = None;
        }

        if events.is_empty() && !self.pinch_active && !self.window_grab_active {
            self.active_gesture = match p_pose {
                "point" => "point",
                "two" => "scroll",
                _ => "none",
            }
            .into();
        }

        let active = self.active_gesture.clone();
        let pinch_frozen = self.pinch_frozen();
        self.result(&active, self.pointer, events, None, pinch_frozen, false, usable_hands.len())
    }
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
}
