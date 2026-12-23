//! NDJSON wire protocol and schema types for Lunax Vision.
//!
//! Matches `packages/shared/src/lunaxVision.ts` field-for-field in camelCase
//! JSON. Validation semantics mirror the original Python sidecar exactly.

use serde_json::{Map, Value, json};
use std::time::{SystemTime, UNIX_EPOCH};

pub const GESTURE_KINDS: &[&str] = &[
    "none",
    "point",
    "pinch_click",
    "pinch_drag",
    "right_click",
    "double_click",
    "clutch_pause",
    "scroll",
    "swipe_left",
    "swipe_right",
    "window_grab",
    "window_fling",
    "radial_menu",
    "open_palm_wake",
    "estop",
];

pub const HAND_MODES: &[&str] = &["single_hand", "two_hand"];
pub const HANDEDNESS_VALUES: &[&str] = &["left", "right"];
pub const HAND_SCOPES: &[&str] = &["single_hand", "two_hand", "both"];
pub const VALID_COMMANDS: &[&str] = &["start", "stop", "mute", "config", "game_guard", "ping", "frame", "snapshot"];

pub fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

// ---------------------------------------------------------------------------
// Python-compatible coercion helpers
// ---------------------------------------------------------------------------

/// Python `bool(value)` truthiness for JSON values.
pub fn truthy(v: &Value) -> bool {
    match v {
        Value::Null => false,
        Value::Bool(b) => *b,
        Value::Number(n) => n.as_f64().map(|f| f != 0.0).unwrap_or(false),
        Value::String(s) => !s.is_empty(),
        Value::Array(a) => !a.is_empty(),
        Value::Object(o) => !o.is_empty(),
    }
}

/// Python `str(value)` for JSON values.
pub fn py_str(v: &Value) -> String {
    match v {
        Value::Null => "None".to_string(),
        Value::Bool(true) => "True".to_string(),
        Value::Bool(false) => "False".to_string(),
        Value::String(s) => s.clone(),
        Value::Number(n) => {
            if let Some(i) = n.as_i64() {
                i.to_string()
            } else if let Some(f) = n.as_f64() {
                py_float_repr(f)
            } else {
                n.to_string()
            }
        }
        other => other.to_string(),
    }
}

fn py_float_repr(f: f64) -> String {
    if f.is_finite() && f == f.trunc() && f.abs() < 1e16 {
        format!("{f:.1}")
    } else {
        format!("{f}")
    }
}

/// Python `float(value)`.
pub fn py_float(v: &Value) -> Result<f64, String> {
    match v {
        Value::Bool(b) => Ok(if *b { 1.0 } else { 0.0 }),
        Value::Number(n) => n.as_f64().ok_or_else(|| "could not convert number to float".to_string()),
        Value::String(s) => s
            .trim()
            .parse::<f64>()
            .map_err(|_| format!("could not convert string to float: '{s}'")),
        Value::Null => Err("float() argument must be a string or a real number, not 'NoneType'".into()),
        _ => Err("float() argument must be a string or a real number".into()),
    }
}

/// Python `int(value)`.
pub fn py_int(v: &Value) -> Result<i64, String> {
    match v {
        Value::Bool(b) => Ok(i64::from(*b)),
        Value::Number(n) => {
            if let Some(i) = n.as_i64() {
                Ok(i)
            } else if let Some(f) = n.as_f64() {
                if f.is_finite() {
                    Ok(f.trunc() as i64)
                } else {
                    Err("cannot convert float infinity to integer".into())
                }
            } else {
                Err("invalid integer".into())
            }
        }
        Value::String(s) => s
            .trim()
            .parse::<i64>()
            .map_err(|_| format!("invalid literal for int() with base 10: '{s}'")),
        Value::Null => Err("int() argument must be a string, a bytes-like object or a real number, not 'NoneType'".into()),
        _ => Err("int() argument must be a string or a real number".into()),
    }
}

fn finite_float(raw: &Value, name: &str) -> Result<f64, String> {
    let Value::Number(n) = raw else {
        return Err(format!("{name} must be a finite number."));
    };
    let value = n.as_f64().ok_or_else(|| format!("{name} must be a finite number."))?;
    if !value.is_finite() {
        return Err(format!("{name} must be finite."));
    }
    Ok(value)
}

fn positive_float(raw: &Value, name: &str) -> Result<f64, String> {
    let value = finite_float(raw, name)?;
    if value <= 0.0 {
        return Err(format!("{name} must be > 0."));
    }
    Ok(value)
}

fn non_negative_float(raw: &Value, name: &str) -> Result<f64, String> {
    let value = finite_float(raw, name)?;
    if value < 0.0 {
        return Err(format!("{name} must be >= 0."));
    }
    Ok(value)
}

fn unit_float(raw: &Value, name: &str) -> Result<f64, String> {
    let value = finite_float(raw, name)?;
    if !(0.0..=1.0).contains(&value) {
        return Err(format!("{name} must be between 0 and 1."));
    }
    Ok(value)
}

fn non_negative_int(raw: &Value, name: &str) -> Result<i64, String> {
    let Some(i) = raw.as_i64().filter(|_| raw.is_i64() || raw.is_u64()) else {
        return Err(format!("{name} must be an integer >= 0."));
    };
    if i < 0 {
        return Err(format!("{name} must be >= 0."));
    }
    Ok(i)
}

/// Python round-half-to-even.
pub fn py_round(x: f64) -> f64 {
    let r = x.round();
    if (x - x.trunc()).abs() == 0.5 {
        2.0 * (x / 2.0).round()
    } else {
        r
    }
}

/// Python `round(x, 1)` (approximate; banker's rounding on the scaled value).
pub fn round1(x: f64) -> f64 {
    py_round(x * 10.0) / 10.0
}

// ---------------------------------------------------------------------------
// Gesture bindings
// ---------------------------------------------------------------------------

#[derive(Clone, Debug, PartialEq)]
pub struct GestureBinding {
    pub gesture: String,
    pub enabled: bool,
    pub hand_mode: String,
    pub label_tr: String,
    pub description_tr: String,
    pub action: String,
    pub cooldown_ms: i64,
    pub requires_hold_ms: i64,
}

impl GestureBinding {
    pub fn to_json(&self) -> Value {
        json!({
            "gesture": self.gesture,
            "enabled": self.enabled,
            "handMode": self.hand_mode,
            "labelTr": self.label_tr,
            "descriptionTr": self.description_tr,
            "action": self.action,
            "cooldownMs": self.cooldown_ms,
            "requiresHoldMs": self.requires_hold_ms,
        })
    }

    pub fn from_json(raw: &Value) -> Result<Self, String> {
        let Value::Object(map) = raw else {
            return Err("Gesture binding must be a JSON object.".into());
        };
        let gesture = map.get("gesture").map(py_str).unwrap_or_else(|| "none".into());
        if !GESTURE_KINDS.contains(&gesture.as_str()) {
            return Err(format!("Unsupported gesture kind: {gesture}"));
        }
        let hand_mode = map.get("handMode").map(py_str).unwrap_or_else(|| "both".into());
        if !HAND_SCOPES.contains(&hand_mode.as_str()) {
            return Err(format!("Unsupported binding handMode: {hand_mode}"));
        }
        let zero = json!(0);
        let cooldown_ms = non_negative_float(map.get("cooldownMs").unwrap_or(&zero), "cooldownMs")? as i64;
        let requires_hold_ms =
            non_negative_float(map.get("requiresHoldMs").unwrap_or(&zero), "requiresHoldMs")? as i64;
        Ok(Self {
            enabled: map.get("enabled").map(truthy).unwrap_or(true),
            label_tr: map.get("labelTr").map(py_str).unwrap_or_else(|| gesture.clone()),
            description_tr: map.get("descriptionTr").map(py_str).unwrap_or_default(),
            action: map.get("action").map(py_str).unwrap_or_default(),
            gesture,
            hand_mode,
            cooldown_ms,
            requires_hold_ms,
        })
    }
}

fn binding(
    gesture: &str,
    hand_mode: &str,
    label_tr: &str,
    description_tr: &str,
    action: &str,
    cooldown_ms: i64,
    requires_hold_ms: i64,
) -> GestureBinding {
    GestureBinding {
        gesture: gesture.into(),
        enabled: true,
        hand_mode: hand_mode.into(),
        label_tr: label_tr.into(),
        description_tr: description_tr.into(),
        action: action.into(),
        cooldown_ms,
        requires_hold_ms,
    }
}

pub fn default_bindings() -> Vec<GestureBinding> {
    vec![
        binding("point", "both", "İşaret İmleci", "İşaret parmağıyla ekranda akıcı ve titreşimsiz imleç kontrolü sağlar.", "cursor.move", 0, 0),
        binding("pinch_click", "both", "Çimdik Sol Tık", "Başparmak ve işaret parmağını birleştirerek imleç sabitlenmişken hatasız sol tık yapar.", "mouse.left_click", 140, 0),
        binding("pinch_drag", "both", "Çimdik Sürükle", "Çimdik hareketini basılı tutarak öğeleri, sekmeleri veya metin seçimini sürükler.", "mouse.left_drag", 0, 260),
        binding("right_click", "both", "Sağ Tık", "Başparmak ve orta parmak çimdiği ya da yardımcı elin V işareti bağlam menüsünü açar.", "mouse.right_click", 320, 0),
        binding("double_click", "two_hand", "Çift Tık", "Çift el modunda yardımcı el yumruğu ile hızlı çift tık tetikler.", "mouse.double_click", 380, 0),
        binding("clutch_pause", "both", "Debriyaj Duraklatma", "Baskın elde kısa yumruk tutuşuyla imleci kilitler; elinizi yorulmadan yeniden konumlandırmanızı sağlar.", "cursor.clutch_toggle", 350, 240),
        binding("scroll", "both", "İki Parmak Kaydırma", "İşaret ve orta parmağı yukarı kaldırıp dikey hareketle sayfa kaydırır.", "mouse.scroll", 60, 0),
        binding("swipe_left", "both", "Sola Savurma", "İki parmakla hızlı sola savurarak önceki sekmeye veya görünüme geçer.", "nav.previous_tab", 550, 0),
        binding("swipe_right", "both", "Sağa Savurma", "İki parmakla hızlı sağa savurarak sonraki sekmeye veya görünüme geçer.", "nav.next_tab", 550, 0),
        binding("window_grab", "both", "Pencere Yakala", "Örümcek ağı pozuyla imleç altındaki pencereyi tutup serbestçe taşır.", "window.grab", 120, 0),
        binding("window_fling", "both", "Pencereyi Monitöre Savur", "Pencereyi yakaladıktan sonra hızlı yatay ivmeyle yan monitöre gönderir.", "window.fling_monitor", 650, 0),
        binding("radial_menu", "two_hand", "Radyal Komut Menüsü", "Çift elde yardımcı el açık avuç tutulduğunda hızlı radyal menüyü açar.", "ui.radial_menu", 600, 360),
        binding("open_palm_wake", "both", "Açık Avuç Uyandır", "Baskın el açık avuç tutulduğunda Lunax komut dinleme modunu uyandırır.", "lunax.wake", 900, 450),
        binding("estop", "both", "Acil Durdurma (E-Stop)", "İki el açık avuç veya başparmak aşağı tutuşuyla tüm aktif girişleri anında durdurur.", "vision.estop", 800, 260),
    ]
}

// ---------------------------------------------------------------------------
// Vision config
// ---------------------------------------------------------------------------

#[derive(Clone, Debug, PartialEq)]
pub struct VisionConfig {
    pub enabled: bool,
    pub hand_mode: String,
    pub dominant_hand: String,
    pub camera_index: i64,
    pub target_fps: i64,
    pub mirror_x: bool,
    pub min_detection_confidence: f64,
    pub min_tracking_confidence: f64,
    pub sensitivity: f64,
    pub deadzone: f64,
    pub one_euro_min_cutoff: f64,
    pub one_euro_beta: f64,
    pub one_euro_d_cutoff: f64,
    pub pinch_enter_threshold: f64,
    pub pinch_exit_threshold: f64,
    pub pinch_drag_hold_ms: i64,
    pub clutch_dwell_ms: i64,
    pub scroll_cooldown_ms: i64,
    pub scroll_sensitivity: f64,
    pub swipe_velocity_threshold: f64,
    pub swipe_cooldown_ms: i64,
    pub window_fling_velocity_threshold: f64,
    pub face_guard_enabled: bool,
    pub game_guard_enabled: bool,
    pub auto_game_guard: bool,
    pub game_guard_override: bool,
    pub game_guard_denylist: Vec<String>,
    pub os_control_enabled: bool,
    pub auto_lock_on_departure: bool,
    pub bindings: Vec<GestureBinding>,
}

impl Default for VisionConfig {
    fn default() -> Self {
        Self {
            enabled: false,
            hand_mode: "two_hand".into(),
            dominant_hand: "right".into(),
            camera_index: 0,
            target_fps: 60,
            mirror_x: true,
            min_detection_confidence: 0.6,
            min_tracking_confidence: 0.5,
            sensitivity: 1.35,
            deadzone: 0.0015,
            one_euro_min_cutoff: 1.2,
            one_euro_beta: 18.0,
            one_euro_d_cutoff: 3.0,
            pinch_enter_threshold: 0.30,
            pinch_exit_threshold: 0.48,
            pinch_drag_hold_ms: 260,
            clutch_dwell_ms: 240,
            scroll_cooldown_ms: 16,
            scroll_sensitivity: 18.0,
            swipe_velocity_threshold: 1.4,
            swipe_cooldown_ms: 550,
            window_fling_velocity_threshold: 1.8,
            face_guard_enabled: true,
            game_guard_enabled: true,
            auto_game_guard: true,
            game_guard_override: false,
            game_guard_denylist: Vec::new(),
            os_control_enabled: false,
            auto_lock_on_departure: false,
            bindings: default_bindings(),
        }
    }
}

impl VisionConfig {
    pub fn to_json(&self) -> Value {
        json!({
            "enabled": self.enabled,
            "handMode": self.hand_mode,
            "dominantHand": self.dominant_hand,
            "cameraIndex": self.camera_index,
            "targetFps": self.target_fps,
            "mirrorX": self.mirror_x,
            "minDetectionConfidence": self.min_detection_confidence,
            "minTrackingConfidence": self.min_tracking_confidence,
            "sensitivity": self.sensitivity,
            "deadzone": self.deadzone,
            "oneEuroMinCutoff": self.one_euro_min_cutoff,
            "oneEuroBeta": self.one_euro_beta,
            "oneEuroDCutoff": self.one_euro_d_cutoff,
            "pinchEnterThreshold": self.pinch_enter_threshold,
            "pinchExitThreshold": self.pinch_exit_threshold,
            "pinchDragHoldMs": self.pinch_drag_hold_ms,
            "clutchDwellMs": self.clutch_dwell_ms,
            "scrollCooldownMs": self.scroll_cooldown_ms,
            "scrollSensitivity": self.scroll_sensitivity,
            "swipeVelocityThreshold": self.swipe_velocity_threshold,
            "swipeCooldownMs": self.swipe_cooldown_ms,
            "windowFlingVelocityThreshold": self.window_fling_velocity_threshold,
            "faceGuardEnabled": self.face_guard_enabled,
            "gameGuardEnabled": self.game_guard_enabled,
            "autoGameGuard": self.auto_game_guard,
            "gameGuardOverride": self.game_guard_override,
            "gameGuardDenylist": self.game_guard_denylist,
            "osControlEnabled": self.os_control_enabled,
            "autoLockOnDeparture": self.auto_lock_on_departure,
            "bindings": self.bindings.iter().map(GestureBinding::to_json).collect::<Vec<_>>(),
        })
    }

    /// Merges a raw JSON object onto `base` (or defaults), validating each field.
    pub fn from_json(raw: &Map<String, Value>, base: Option<&VisionConfig>) -> Result<Self, String> {
        let mut cfg = base.cloned().unwrap_or_default();
        if let Some(v) = raw.get("enabled") {
            cfg.enabled = truthy(v);
        }
        if let Some(v) = raw.get("handMode") {
            let hm = py_str(v);
            if !HAND_MODES.contains(&hm.as_str()) {
                return Err(format!("Unsupported handMode: {hm}"));
            }
            cfg.hand_mode = hm;
        }
        if let Some(v) = raw.get("dominantHand") {
            let dh = py_str(v);
            if !HANDEDNESS_VALUES.contains(&dh.as_str()) {
                return Err(format!("Unsupported dominantHand: {dh}"));
            }
            cfg.dominant_hand = dh;
        }
        if let Some(v) = raw.get("cameraIndex") {
            cfg.camera_index = non_negative_int(v, "cameraIndex")?;
        }
        if let Some(v) = raw.get("targetFps") {
            let fps = positive_float(v, "targetFps")?;
            if fps > 240.0 {
                return Err("targetFps must be <= 240.".into());
            }
            cfg.target_fps = (py_round(fps) as i64).max(1);
        }
        if let Some(v) = raw.get("mirrorX") {
            cfg.mirror_x = truthy(v);
        }
        if let Some(v) = raw.get("minDetectionConfidence") {
            cfg.min_detection_confidence = unit_float(v, "minDetectionConfidence")?;
        }
        if let Some(v) = raw.get("minTrackingConfidence") {
            cfg.min_tracking_confidence = unit_float(v, "minTrackingConfidence")?;
        }
        if let Some(v) = raw.get("sensitivity") {
            cfg.sensitivity = positive_float(v, "sensitivity")?;
        }
        if let Some(v) = raw.get("deadzone") {
            cfg.deadzone = non_negative_float(v, "deadzone")?;
        }
        if let Some(v) = raw.get("oneEuroMinCutoff") {
            cfg.one_euro_min_cutoff = positive_float(v, "oneEuroMinCutoff")?;
        }
        if let Some(v) = raw.get("oneEuroBeta") {
            cfg.one_euro_beta = non_negative_float(v, "oneEuroBeta")?;
        }
        if let Some(v) = raw.get("oneEuroDCutoff") {
            cfg.one_euro_d_cutoff = positive_float(v, "oneEuroDCutoff")?;
        }
        if let Some(v) = raw.get("pinchEnterThreshold") {
            cfg.pinch_enter_threshold = positive_float(v, "pinchEnterThreshold")?;
        }
        if let Some(v) = raw.get("pinchExitThreshold") {
            cfg.pinch_exit_threshold = positive_float(v, "pinchExitThreshold")?;
        }
        if cfg.pinch_exit_threshold <= cfg.pinch_enter_threshold {
            cfg.pinch_exit_threshold = cfg.pinch_enter_threshold + 0.08;
        }
        if let Some(v) = raw.get("pinchDragHoldMs") {
            cfg.pinch_drag_hold_ms = non_negative_float(v, "pinchDragHoldMs")? as i64;
        }
        if let Some(v) = raw.get("clutchDwellMs") {
            cfg.clutch_dwell_ms = non_negative_float(v, "clutchDwellMs")? as i64;
        }
        if let Some(v) = raw.get("scrollCooldownMs") {
            cfg.scroll_cooldown_ms = non_negative_float(v, "scrollCooldownMs")? as i64;
        }
        if let Some(v) = raw.get("scrollSensitivity") {
            cfg.scroll_sensitivity = positive_float(v, "scrollSensitivity")?;
        }
        if let Some(v) = raw.get("swipeVelocityThreshold") {
            cfg.swipe_velocity_threshold = positive_float(v, "swipeVelocityThreshold")?;
        }
        if let Some(v) = raw.get("swipeCooldownMs") {
            cfg.swipe_cooldown_ms = non_negative_float(v, "swipeCooldownMs")? as i64;
        }
        if let Some(v) = raw.get("windowFlingVelocityThreshold") {
            cfg.window_fling_velocity_threshold = positive_float(v, "windowFlingVelocityThreshold")?;
        }
        if let Some(v) = raw.get("faceGuardEnabled") {
            cfg.face_guard_enabled = truthy(v);
        }
        if let Some(v) = raw.get("gameGuardEnabled") {
            cfg.game_guard_enabled = truthy(v);
        }
        if let Some(v) = raw.get("autoGameGuard") {
            cfg.auto_game_guard = truthy(v);
        }
        if let Some(v) = raw.get("gameGuardOverride") {
            cfg.game_guard_override = truthy(v);
        }
        if let Some(v) = raw.get("gameGuardDenylist") {
            let Value::Array(items) = v else {
                return Err("gameGuardDenylist must be a list of strings.".into());
            };
            cfg.game_guard_denylist = items.iter().map(py_str).collect();
        }
        if let Some(v) = raw.get("osControlEnabled") {
            cfg.os_control_enabled = truthy(v);
        }
        if let Some(v) = raw.get("autoLockOnDeparture") {
            cfg.auto_lock_on_departure = truthy(v);
        }
        if let Some(v) = raw.get("bindings") {
            let Value::Array(items) = v else {
                return Err("bindings must be a list of gesture bindings.".into());
            };
            cfg.bindings = items.iter().map(GestureBinding::from_json).collect::<Result<_, _>>()?;
        }
        Ok(cfg)
    }
}

// ---------------------------------------------------------------------------
// Frame input types
// ---------------------------------------------------------------------------

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct PointerCoordinate {
    pub x: f64,
    pub y: f64,
    pub frozen: bool,
}

impl PointerCoordinate {
    pub fn new(x: f64, y: f64, frozen: bool) -> Self {
        Self { x, y, frozen }
    }
    pub fn to_json(&self) -> Value {
        json!({ "x": self.x, "y": self.y, "frozen": self.frozen })
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct FaceGuardRegion {
    pub x1: f64,
    pub y1: f64,
    pub x2: f64,
    pub y2: f64,
    pub chin_y: Option<f64>,
}

impl FaceGuardRegion {
    pub fn to_json(&self) -> Value {
        let mut m = Map::new();
        m.insert("x1".into(), json!(self.x1));
        m.insert("y1".into(), json!(self.y1));
        m.insert("x2".into(), json!(self.x2));
        m.insert("y2".into(), json!(self.y2));
        if let Some(chin) = self.chin_y {
            m.insert("chinY".into(), json!(chin));
        }
        Value::Object(m)
    }

    pub fn from_json(raw: &Map<String, Value>) -> Result<Self, String> {
        let get = |k: &str| raw.get(k).ok_or_else(|| format!("'{k}'")).and_then(py_float);
        let chin = match raw.get("chinY") {
            None | Some(Value::Null) => None,
            Some(v) => Some(py_float(v)?),
        };
        Ok(Self { x1: get("x1")?, y1: get("y1")?, x2: get("x2")?, y2: get("y2")?, chin_y: chin })
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct HandLandmarkPoint {
    pub x: f64,
    pub y: f64,
    pub z: f64,
}

impl HandLandmarkPoint {
    pub const fn new(x: f64, y: f64, z: f64) -> Self {
        Self { x, y, z }
    }
    pub fn from_json(raw: &Value) -> Result<Self, String> {
        let Value::Object(map) = raw else {
            return Err("landmark must be a JSON object".into());
        };
        let get = |k: &str| map.get(k).map(py_float).transpose().map(|v| v.unwrap_or(0.0));
        Ok(Self { x: get("x")?, y: get("y")?, z: get("z")? })
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct TrackedHandInput {
    pub handedness: String,
    pub landmarks: Vec<HandLandmarkPoint>,
    pub confidence: f64,
}

impl TrackedHandInput {
    pub fn from_json(raw: &Value) -> Result<Self, String> {
        let Value::Object(map) = raw else {
            return Err("hand must be a JSON object".into());
        };
        let mut handedness = map.get("handedness").map(py_str).unwrap_or_else(|| "right".into());
        if !HANDEDNESS_VALUES.contains(&handedness.as_str()) {
            handedness = "right".into();
        }
        let landmarks = match map.get("landmarks") {
            Some(v) if truthy(v) => match v {
                Value::Array(items) => items.iter().map(HandLandmarkPoint::from_json).collect::<Result<_, _>>()?,
                _ => return Err("landmarks must be a list".into()),
            },
            _ => Vec::new(),
        };
        let confidence = map.get("confidence").map(py_float).transpose()?.unwrap_or(1.0);
        Ok(Self { handedness, landmarks, confidence })
    }
}

#[derive(Clone, Debug, PartialEq, Default)]
pub struct HandFrameInput {
    pub timestamp_ms: i64,
    pub hands: Vec<TrackedHandInput>,
    pub face_box: Option<FaceGuardRegion>,
    pub game_guard_active: bool,
    pub game_guard_reason: Option<String>,
    pub muted: bool,
    pub active_monitor_index: Option<i64>,
    /// Width over height of the camera picture; zero when unknown.
    pub aspect: f64,
}

impl HandFrameInput {
    pub fn from_json(raw: &Map<String, Value>) -> Result<Self, String> {
        let face_box = match raw.get("faceBox") {
            Some(Value::Object(m)) => Some(FaceGuardRegion::from_json(m)?),
            _ => None,
        };
        let hands = match raw.get("hands") {
            Some(v) if truthy(v) => match v {
                Value::Array(items) => items.iter().map(TrackedHandInput::from_json).collect::<Result<_, _>>()?,
                _ => return Err("hands must be a list".into()),
            },
            _ => Vec::new(),
        };
        let timestamp_ms = match raw.get("timestampMs") {
            Some(v) => py_int(v)?,
            None => now_ms(),
        };
        let active_monitor_index = match raw.get("activeMonitorIndex") {
            None | Some(Value::Null) => None,
            Some(v) => Some(py_int(v)?),
        };
        Ok(Self {
            timestamp_ms,
            hands,
            face_box,
            game_guard_active: raw.get("gameGuardActive").map(truthy).unwrap_or(false),
            game_guard_reason: match raw.get("gameGuardReason") {
                None | Some(Value::Null) => None,
                Some(v) => Some(py_str(v)),
            },
            muted: raw.get("muted").map(truthy).unwrap_or(false),
            active_monitor_index,
            aspect: 0.0,
        })
    }
}

// ---------------------------------------------------------------------------
// Output events
// ---------------------------------------------------------------------------

#[derive(Clone, Debug, PartialEq, Default)]
pub struct GestureDispatchEvent {
    pub id: String,
    pub timestamp_ms: i64,
    pub gesture: String,
    pub phase: String,
    pub hand: Option<String>,
    pub confidence: f64,
    pub pointer: Option<PointerCoordinate>,
    pub delta_x: Option<f64>,
    pub delta_y: Option<f64>,
    pub velocity_x: Option<f64>,
    pub velocity_y: Option<f64>,
    pub target_direction: Option<String>,
    pub suppressed_by: Option<String>,
    pub action: Option<String>,
}

impl GestureDispatchEvent {
    pub fn to_json(&self) -> Value {
        let mut m = Map::new();
        m.insert("id".into(), json!(self.id));
        m.insert("timestampMs".into(), json!(self.timestamp_ms));
        m.insert("gesture".into(), json!(self.gesture));
        m.insert("phase".into(), json!(self.phase));
        m.insert("hand".into(), json!(self.hand));
        m.insert("confidence".into(), json!(self.confidence));
        m.insert("pointer".into(), self.pointer.map(|p| p.to_json()).unwrap_or(Value::Null));
        let opt = |m: &mut Map<String, Value>, k: &str, v: Option<f64>| {
            if let Some(v) = v {
                m.insert(k.into(), json!(v));
            }
        };
        opt(&mut m, "deltaX", self.delta_x);
        opt(&mut m, "deltaY", self.delta_y);
        opt(&mut m, "velocityX", self.velocity_x);
        opt(&mut m, "velocityY", self.velocity_y);
        if let Some(v) = &self.target_direction {
            m.insert("targetDirection".into(), json!(v));
        }
        if let Some(v) = &self.suppressed_by {
            m.insert("suppressedBy".into(), json!(v));
        }
        if let Some(v) = &self.action {
            m.insert("action".into(), json!(v));
        }
        Value::Object(m)
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct VisionStatusSnapshot {
    pub state: String,
    pub hand_mode: String,
    pub muted: bool,
    pub game_guard_paused: bool,
    pub game_guard_reason: Option<String>,
    pub clutch_active: bool,
    pub face_guard_suppressed: bool,
    pub pinch_frozen: bool,
    pub active_gesture: String,
    pub hand_count: i64,
    pub fps: f64,
    pub camera_available: bool,
    pub mediapipe_available: bool,
    pub sidecar_connected: bool,
    pub os_control_enabled: bool,
    pub auto_game_guard: bool,
    pub venv_path: Option<String>,
    pub pointer: Option<PointerCoordinate>,
    pub face_box: Option<FaceGuardRegion>,
    pub last_error: Option<String>,
    pub last_event_at_ms: Option<i64>,
    pub updated_at_ms: i64,
}

impl Default for VisionStatusSnapshot {
    fn default() -> Self {
        Self {
            state: "stopped".into(),
            hand_mode: "two_hand".into(),
            muted: false,
            game_guard_paused: false,
            game_guard_reason: None,
            clutch_active: false,
            face_guard_suppressed: false,
            pinch_frozen: false,
            active_gesture: "none".into(),
            hand_count: 0,
            fps: 0.0,
            camera_available: false,
            mediapipe_available: false,
            sidecar_connected: true,
            os_control_enabled: false,
            auto_game_guard: true,
            venv_path: None,
            pointer: None,
            face_box: None,
            last_error: None,
            last_event_at_ms: None,
            updated_at_ms: now_ms(),
        }
    }
}

impl VisionStatusSnapshot {
    pub fn to_json(&self) -> Value {
        json!({
            "state": self.state,
            "handMode": self.hand_mode,
            "muted": self.muted,
            "gameGuardPaused": self.game_guard_paused,
            "gameGuardReason": self.game_guard_reason,
            "clutchActive": self.clutch_active,
            "faceGuardSuppressed": self.face_guard_suppressed,
            "pinchFrozen": self.pinch_frozen,
            "activeGesture": self.active_gesture,
            "handCount": self.hand_count,
            "fps": self.fps,
            "cameraAvailable": self.camera_available,
            "mediapipeAvailable": self.mediapipe_available,
            "sidecarConnected": self.sidecar_connected,
            "osControlEnabled": self.os_control_enabled,
            "autoGameGuard": self.auto_game_guard,
            "venvPath": self.venv_path,
            "pointer": self.pointer.map(|p| p.to_json()),
            "faceBox": self.face_box.as_ref().map(FaceGuardRegion::to_json),
            "lastError": self.last_error,
            "lastEventAtMs": self.last_event_at_ms,
            "updatedAtMs": self.updated_at_ms,
        })
    }
}

/// Parses one NDJSON stdin command line and validates its `type` discriminator.
pub fn parse_command_line(line: &str) -> Result<Map<String, Value>, String> {
    let raw: Value = serde_json::from_str(line).map_err(|e| e.to_string())?;
    let Value::Object(map) = raw else {
        return Err("Command payload must be a JSON object.".into());
    };
    match map.get("type") {
        Some(Value::String(t)) if VALID_COMMANDS.contains(&t.as_str()) => Ok(map),
        other => {
            let repr = match other {
                None => "None".to_string(),
                Some(Value::String(s)) => format!("'{s}'"),
                Some(v) => py_str(v),
            };
            Err(format!("Unsupported command type: {repr}"))
        }
    }
}

pub fn dumps(payload: &Value) -> String {
    serde_json::to_string(payload).unwrap_or_else(|_| "{}".into())
}

pub fn format_status_event(snapshot: &VisionStatusSnapshot) -> String {
    dumps(&json!({ "type": "status", "snapshot": snapshot.to_json() }))
}

pub fn format_gesture_event(event: &GestureDispatchEvent) -> String {
    dumps(&json!({ "type": "gesture", "event": event.to_json() }))
}

pub fn format_error_event(code: &str, message: &str, recoverable: bool, timestamp_ms: Option<i64>) -> String {
    dumps(&json!({
        "type": "error",
        "code": code,
        "message": message,
        "recoverable": recoverable,
        "timestampMs": timestamp_ms.unwrap_or_else(now_ms),
    }))
}

pub fn format_frame_event(jpeg_base64: &str, width: u32, height: u32, timestamp_ms: Option<i64>) -> String {
    dumps(&json!({
        "type": "frame",
        "jpegBase64": jpeg_base64,
        "width": width,
        "height": height,
        "timestampMs": timestamp_ms.unwrap_or_else(now_ms),
    }))
}

pub fn format_snapshot_event(
    req_id: Option<&str>,
    jpeg_base64: &str,
    width: u32,
    height: u32,
    timestamp_ms: Option<i64>,
) -> String {
    let mut m = Map::new();
    m.insert("type".into(), json!("snapshot"));
    if let Some(id) = req_id {
        m.insert("id".into(), json!(id));
    }
    m.insert("jpegBase64".into(), json!(jpeg_base64));
    m.insert("width".into(), json!(width));
    m.insert("height".into(), json!(height));
    m.insert("timestampMs".into(), json!(timestamp_ms.unwrap_or_else(now_ms)));
    dumps(&Value::Object(m))
}

pub fn format_pong_event(
    req_id: Option<&str>,
    timestamp_ms: Option<i64>,
    camera_available: Option<bool>,
    mediapipe_available: Option<bool>,
    venv_path: Option<&str>,
) -> String {
    let mut m = Map::new();
    m.insert("type".into(), json!("pong"));
    m.insert("timestampMs".into(), json!(timestamp_ms.unwrap_or_else(now_ms)));
    if let Some(v) = req_id {
        m.insert("id".into(), json!(v));
    }
    if let Some(v) = camera_available {
        m.insert("cameraAvailable".into(), json!(v));
    }
    if let Some(v) = mediapipe_available {
        m.insert("mediapipeAvailable".into(), json!(v));
    }
    if let Some(v) = venv_path {
        m.insert("venvPath".into(), json!(v));
    }
    dumps(&Value::Object(m))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn config_merges_and_validates() {
        let raw = json!({"handMode": "single_hand", "targetFps": 30.4, "pinchEnterThreshold": 0.5, "pinchExitThreshold": 0.4});
        let cfg = VisionConfig::from_json(raw.as_object().unwrap(), None).unwrap();
        assert_eq!(cfg.hand_mode, "single_hand");
        assert_eq!(cfg.target_fps, 30);
        assert!((cfg.pinch_exit_threshold - 0.58).abs() < 1e-9);
        let bad = json!({"targetFps": true});
        assert!(VisionConfig::from_json(bad.as_object().unwrap(), None).is_err());
        let bad_idx = json!({"cameraIndex": 1.5});
        assert!(VisionConfig::from_json(bad_idx.as_object().unwrap(), None).is_err());
        assert_eq!(default_bindings().len(), 14);
    }

    #[test]
    fn command_parse_errors() {
        assert!(parse_command_line("{\"type\":\"ping\"}").is_ok());
        assert_eq!(parse_command_line("[]").unwrap_err(), "Command payload must be a JSON object.");
        assert_eq!(parse_command_line("{\"type\":\"nope\"}").unwrap_err(), "Unsupported command type: 'nope'");
    }

    #[test]
    fn frame_input_defaults() {
        let raw = json!({"timestampMs": 5, "hands": [{"handedness": "middle", "landmarks": [{"x": 0.5}]}]});
        let f = HandFrameInput::from_json(raw.as_object().unwrap()).unwrap();
        assert_eq!(f.hands[0].handedness, "right");
        assert_eq!(f.hands[0].landmarks[0], HandLandmarkPoint::new(0.5, 0.0, 0.0));
        assert_eq!(f.hands[0].confidence, 1.0);
    }
}
