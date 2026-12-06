use serde::{Deserialize, Serialize};
use std::cmp::Ordering;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WindowBounds {
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WindowEntry {
    pub hwnd: i64,
    pub pid: u32,
    pub process_name: String,
    pub title: String,
    pub class_name: String,
    pub is_active: bool,
    pub is_minimized: bool,
    pub bounds: WindowBounds,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ActiveWindowResponse {
    pub active_window: Option<WindowEntry>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FocusWindowRequest {
    #[serde(default)]
    pub hwnd: Option<i64>,
    #[serde(default)]
    pub pid: Option<u32>,
    #[serde(default, alias = "title")]
    pub title_contains: Option<String>,
    #[serde(default)]
    pub process_name: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FocusWindowResponse {
    pub focused: bool,
    pub matched: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub window: Option<WindowEntry>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
}

fn default_max_width() -> u32 {
    1280
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CaptureScreenRequest {
    #[serde(default)]
    pub monitor_index: usize,
    #[serde(default = "default_max_width")]
    pub max_width: u32,
    #[serde(default)]
    pub max_height: Option<u32>,
    #[serde(default)]
    pub mode: Option<String>,
    #[serde(default)]
    pub output_path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CaptureScreenResponse {
    pub monitor_index: usize,
    pub monitor_count: usize,
    pub original_width: u32,
    pub original_height: u32,
    pub width: u32,
    pub height: u32,
    pub byte_length: usize,
    pub mime_type: &'static str,
    pub saved_path: Option<String>,
    pub base64: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ClipboardGetResponse {
    pub text: String,
    pub length: usize,
    pub truncated: bool,
}

fn default_steps() -> u32 {
    1
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaKeyRequest {
    #[serde(alias = "vk")]
    pub vk_code: u16,
    #[serde(default = "default_steps")]
    pub steps: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BatteryResponse {
    pub has_battery: bool,
    pub ac_power_connected: Option<bool>,
    pub status: String,
    pub charge_percent: Option<u8>,
    pub battery_saver_enabled: bool,
    pub estimated_remaining_seconds: Option<u32>,
    pub full_lifetime_seconds: Option<u32>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppLaunchRequest {
    #[serde(alias = "app")]
    pub target: String,
    #[serde(default)]
    pub args: Vec<String>,
    #[serde(default)]
    pub working_directory: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AppLaunchResponse {
    pub launched: bool,
    pub target: String,
    pub pid: Option<u32>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PowerControlRequest {
    pub action: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PowerControlResponse {
    pub executed: bool,
    pub action: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TtsConfig {
    pub text: String,
    pub voice: Option<String>,
    pub rate: i32,
    pub volume: u16,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TtsDryRunResponse {
    pub dry_run: bool,
    pub text: String,
    pub voice: Option<String>,
    pub rate: i32,
    pub volume: u16,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SensordConfig {
    pub interval_ms: u64,
    pub once: bool,
    pub focus_debounce_ms: u64,
}

impl Default for SensordConfig {
    fn default() -> Self {
        Self {
            interval_ms: 1_000,
            once: false,
            focus_debounce_ms: 2_000,
        }
    }
}

pub fn parse_sensord_args(args: &[String]) -> Result<SensordConfig, String> {
    let mut cfg = SensordConfig::default();
    let mut i = 0usize;
    while i < args.len() {
        let arg = args[i].as_str();
        if arg == "--once" {
            cfg.once = true;
            i += 1;
        } else if arg == "--interval-ms" {
            let val = args
                .get(i + 1)
                .ok_or_else(|| "Missing value after --interval-ms".to_string())?;
            let parsed = val
                .parse::<u64>()
                .map_err(|_| format!("Invalid --interval-ms integer: '{val}'"))?;
            cfg.interval_ms = parsed.clamp(100, 60_000);
            i += 2;
        } else if let Some(val) = arg.strip_prefix("--interval-ms=") {
            let parsed = val
                .parse::<u64>()
                .map_err(|_| format!("Invalid --interval-ms integer: '{val}'"))?;
            cfg.interval_ms = parsed.clamp(100, 60_000);
            i += 1;
        } else {
            return Err(format!("Unknown sensord argument: '{arg}'"));
        }
    }
    Ok(cfg)
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SensorWindowInfo {
    pub hwnd: i64,
    pub process_name: String,
    pub title: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SensorPowerInfo {
    pub has_battery: bool,
    pub ac_power_connected: Option<bool>,
    pub charge_percent: Option<u8>,
    pub status: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SensorSample {
    pub timestamp_ms: u64,
    pub window: Option<SensorWindowInfo>,
    pub clipboard_seq: u32,
    pub idle_seconds: u32,
    pub power: SensorPowerInfo,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum IdleBucket {
    Active,
    Idle,
    Away,
}

impl IdleBucket {
    pub fn from_idle_seconds(idle_seconds: u32) -> Self {
        if idle_seconds >= 300 {
            Self::Away
        } else if idle_seconds >= 60 {
            Self::Idle
        } else {
            Self::Active
        }
    }

    pub fn threshold_seconds(self) -> u32 {
        match self {
            Self::Active => 0,
            Self::Idle => 60,
            Self::Away => 300,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum SensorEvent {
    #[serde(rename_all = "camelCase")]
    SensorReady {
        timestamp_ms: u64,
        interval_ms: u64,
        once: bool,
    },
    #[serde(rename_all = "camelCase")]
    WindowFocused {
        timestamp_ms: u64,
        hwnd: i64,
        process_name: String,
        title: String,
    },
    #[serde(rename_all = "camelCase")]
    ClipboardChanged {
        timestamp_ms: u64,
        sequence_number: u32,
    },
    #[serde(rename_all = "camelCase")]
    IdleChanged {
        timestamp_ms: u64,
        idle_seconds: u32,
        state: IdleBucket,
        threshold_seconds: u32,
    },
    #[serde(rename_all = "camelCase")]
    PowerChanged {
        timestamp_ms: u64,
        has_battery: bool,
        ac_power_connected: Option<bool>,
        charge_percent: Option<u8>,
        status: String,
    },
}

/// Pure transition detector for `sensord` (2s foreground window debounce unless `once`).
#[derive(Debug, Clone)]
pub struct SensorStateTracker {
    focus_debounce_ms: u64,
    initialized: bool,
    emitted_window: Option<SensorWindowInfo>,
    pending_window: Option<(SensorWindowInfo, u64)>,
    last_clipboard_seq: u32,
    last_idle_bucket: IdleBucket,
    last_power: Option<SensorPowerInfo>,
}

impl SensorStateTracker {
    pub fn new(focus_debounce_ms: u64) -> Self {
        Self {
            focus_debounce_ms,
            initialized: false,
            emitted_window: None,
            pending_window: None,
            last_clipboard_seq: 0,
            last_idle_bucket: IdleBucket::Active,
            last_power: None,
        }
    }

    pub fn emit_snapshot(sample: &SensorSample) -> Vec<SensorEvent> {
        let mut events = Vec::new();
        if let Some(ref win) = sample.window {
            events.push(SensorEvent::WindowFocused {
                timestamp_ms: sample.timestamp_ms,
                hwnd: win.hwnd,
                process_name: win.process_name.clone(),
                title: win.title.clone(),
            });
        }
        events.push(SensorEvent::ClipboardChanged {
            timestamp_ms: sample.timestamp_ms,
            sequence_number: sample.clipboard_seq,
        });
        let bucket = IdleBucket::from_idle_seconds(sample.idle_seconds);
        events.push(SensorEvent::IdleChanged {
            timestamp_ms: sample.timestamp_ms,
            idle_seconds: sample.idle_seconds,
            state: bucket,
            threshold_seconds: bucket.threshold_seconds(),
        });
        events.push(SensorEvent::PowerChanged {
            timestamp_ms: sample.timestamp_ms,
            has_battery: sample.power.has_battery,
            ac_power_connected: sample.power.ac_power_connected,
            charge_percent: sample.power.charge_percent,
            status: sample.power.status.clone(),
        });
        events
    }

    pub fn observe(&mut self, sample: SensorSample) -> Vec<SensorEvent> {
        let bucket = IdleBucket::from_idle_seconds(sample.idle_seconds);
        if !self.initialized {
            self.initialized = true;
            self.emitted_window = sample.window;
            self.pending_window = None;
            self.last_clipboard_seq = sample.clipboard_seq;
            self.last_idle_bucket = bucket;
            self.last_power = Some(sample.power);
            return Vec::new();
        }

        let mut events = Vec::new();

        // Foreground window transition with debounce.
        match sample.window {
            Some(win) => {
                if self.emitted_window.as_ref() == Some(&win) {
                    self.pending_window = None;
                } else {
                    match &self.pending_window {
                        Some((pending, first_seen_ms)) if *pending == win => {
                            if sample.timestamp_ms.saturating_sub(*first_seen_ms)
                                >= self.focus_debounce_ms
                            {
                                events.push(SensorEvent::WindowFocused {
                                    timestamp_ms: sample.timestamp_ms,
                                    hwnd: win.hwnd,
                                    process_name: win.process_name.clone(),
                                    title: win.title.clone(),
                                });
                                self.emitted_window = Some(win);
                                self.pending_window = None;
                            }
                        }
                        _ => {
                            if self.focus_debounce_ms == 0 {
                                events.push(SensorEvent::WindowFocused {
                                    timestamp_ms: sample.timestamp_ms,
                                    hwnd: win.hwnd,
                                    process_name: win.process_name.clone(),
                                    title: win.title.clone(),
                                });
                                self.emitted_window = Some(win);
                                self.pending_window = None;
                            } else {
                                self.pending_window = Some((win, sample.timestamp_ms));
                            }
                        }
                    }
                }
            }
            None => {
                self.pending_window = None;
            }
        }

        // Clipboard sequence transition.
        if sample.clipboard_seq != self.last_clipboard_seq {
            self.last_clipboard_seq = sample.clipboard_seq;
            events.push(SensorEvent::ClipboardChanged {
                timestamp_ms: sample.timestamp_ms,
                sequence_number: sample.clipboard_seq,
            });
        }

        // Idle threshold transition (60s / 300s).
        if bucket != self.last_idle_bucket {
            self.last_idle_bucket = bucket;
            events.push(SensorEvent::IdleChanged {
                timestamp_ms: sample.timestamp_ms,
                idle_seconds: sample.idle_seconds,
                state: bucket,
                threshold_seconds: bucket.threshold_seconds(),
            });
        }

        // Power / battery state transition.
        if self.last_power.as_ref() != Some(&sample.power) {
            events.push(SensorEvent::PowerChanged {
                timestamp_ms: sample.timestamp_ms,
                has_battery: sample.power.has_battery,
                ac_power_connected: sample.power.ac_power_connected,
                charge_percent: sample.power.charge_percent,
                status: sample.power.status.clone(),
            });
            self.last_power = Some(sample.power);
        }

        events
    }
}

/// Sort windows: active window first, then case-insensitive title, then process name, then hwnd.
pub fn sort_windows(windows: &mut [WindowEntry]) {
    windows.sort_by(|a, b| {
        b.is_active
            .cmp(&a.is_active)
            .then_with(|| a.title.to_lowercase().cmp(&b.title.to_lowercase()))
            .then_with(|| {
                a.process_name
                    .to_lowercase()
                    .cmp(&b.process_name.to_lowercase())
            })
            .then_with(|| a.hwnd.cmp(&b.hwnd))
    });
}

/// Extract process stem without directory or `.exe` suffix (matches .NET `Process.ProcessName`).
pub fn extract_process_name(full_path: &str) -> String {
    let trimmed = full_path.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    let file_name = trimmed
        .rsplit(['\\', '/'])
        .next()
        .unwrap_or(trimmed);
    if file_name.len() > 4 && file_name[file_name.len() - 4..].eq_ignore_ascii_case(".exe") {
        file_name[..file_name.len() - 4].to_string()
    } else {
        file_name.to_string()
    }
}

/// Compute target dimensions preserving aspect ratio without upscaling.
pub fn compute_scaled_dimensions(
    original_width: u32,
    original_height: u32,
    max_width: u32,
    max_height: Option<u32>,
) -> (u32, u32) {
    if original_width == 0 || original_height == 0 {
        return (1, 1);
    }
    let mut scale = 1.0_f64;
    if max_width > 0 {
        scale = scale.min(f64::from(max_width) / f64::from(original_width));
    }
    if let Some(mh) = max_height
        && mh > 0
    {
        scale = scale.min(f64::from(mh) / f64::from(original_height));
    }
    if (scale - 1.0).abs() < f64::EPSILON || scale >= 1.0 {
        return (original_width, original_height);
    }
    let target_w = ((f64::from(original_width) * scale).round() as u32).max(1);
    let target_h = ((f64::from(original_height) * scale).round() as u32).max(1);
    (target_w, target_h)
}

/// Quote a single Windows command-line argument according to Win32 CommandLineToArgvW rules.
pub fn quote_windows_arg(arg: &str) -> String {
    if !arg.is_empty() && !arg.chars().any(|c| c == ' ' || c == '\t' || c == '"') {
        return arg.to_string();
    }
    let mut out = String::with_capacity(arg.len() + 2);
    out.push('"');
    let mut backslashes = 0usize;
    for ch in arg.chars() {
        if ch == '\\' {
            backslashes += 1;
        } else if ch == '"' {
            for _ in 0..(backslashes * 2 + 1) {
                out.push('\\');
            }
            out.push('"');
            backslashes = 0;
        } else {
            for _ in 0..backslashes {
                out.push('\\');
            }
            backslashes = 0;
            out.push(ch);
        }
    }
    for _ in 0..(backslashes * 2) {
        out.push('\\');
    }
    out.push('"');
    out
}

pub fn join_windows_args(args: &[String]) -> String {
    args.iter()
        .map(|a| quote_windows_arg(a))
        .collect::<Vec<_>>()
        .join(" ")
}

/// Derive structured battery telemetry from raw Win32 SYSTEM_POWER_STATUS fields.
pub fn build_battery_response(
    ac_line_status: u8,
    battery_flag: u8,
    battery_life_percent: u8,
    system_status_flag: u8,
    battery_life_time: u32,
    battery_full_life_time: u32,
) -> BatteryResponse {
    let has_battery = (battery_flag & 128) == 0 && battery_flag != 255;
    let ac_power_connected = match ac_line_status {
        0 => Some(false),
        1 => Some(true),
        _ => None,
    };
    let charge_percent = if has_battery && battery_life_percent <= 100 {
        Some(battery_life_percent)
    } else {
        None
    };
    let is_charging_flag = has_battery && (battery_flag & 8) != 0;
    let status = if !has_battery {
        "not_present".to_string()
    } else if is_charging_flag {
        "charging".to_string()
    } else if ac_power_connected == Some(true) {
        if charge_percent.unwrap_or(0) >= 99 {
            "full".to_string()
        } else {
            "charging".to_string()
        }
    } else {
        "discharging".to_string()
    };

    let estimated_remaining_seconds = if battery_life_time != u32::MAX {
        Some(battery_life_time)
    } else {
        None
    };
    let full_lifetime_seconds = if battery_full_life_time != u32::MAX {
        Some(battery_full_life_time)
    } else {
        None
    };

    BatteryResponse {
        has_battery,
        ac_power_connected,
        status,
        charge_percent,
        battery_saver_enabled: system_status_flag != 0,
        estimated_remaining_seconds,
        full_lifetime_seconds,
    }
}

/// Parse TTS parameters from an environment lookup function (keeps unit tests side-effect free).
pub fn parse_tts_config_with<F>(get_env: F) -> Result<TtsConfig, String>
where
    F: Fn(&str) -> Option<String>,
{
    let raw_text = get_env("LUNAX_TTS_TEXT")
        .ok_or_else(|| "LUNAX_TTS_TEXT environment variable is missing.".to_string())?;
    let text = raw_text.trim().to_string();
    if text.is_empty() {
        return Err("LUNAX_TTS_TEXT must not be empty.".to_string());
    }

    let voice = get_env("LUNAX_TTS_VOICE")
        .map(|v| v.trim().to_string())
        .filter(|v| !v.is_empty());

    let rate = match get_env("LUNAX_TTS_RATE").map(|v| v.trim().to_string()) {
        Some(v) if !v.is_empty() => v
            .parse::<i32>()
            .map(|n| n.clamp(-10, 10))
            .map_err(|_| format!("Invalid LUNAX_TTS_RATE integer: '{v}'"))?,
        _ => 0,
    };

    let volume = match get_env("LUNAX_TTS_VOLUME").map(|v| v.trim().to_string()) {
        Some(v) if !v.is_empty() => v
            .parse::<i32>()
            .map(|n| n.clamp(0, 100) as u16)
            .map_err(|_| format!("Invalid LUNAX_TTS_VOLUME integer: '{v}'"))?,
        _ => 100,
    };

    Ok(TtsConfig {
        text,
        voice,
        rate,
        volume,
    })
}

/// Find the best matching window for `focus-window`.
pub fn match_window<'a>(
    windows: &'a [WindowEntry],
    req: &FocusWindowRequest,
) -> Option<&'a WindowEntry> {
    let title_q = req
        .title_contains
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_lowercase);
    let proc_q = req
        .process_name
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| extract_process_name(s).to_lowercase());

    if req.hwnd.is_none() && req.pid.is_none() && title_q.is_none() && proc_q.is_none() {
        return None;
    }

    if let Some(target_hwnd) = req.hwnd {
        return windows.iter().find(|w| w.hwnd == target_hwnd);
    }

    let matches_all = |w: &WindowEntry| -> bool {
        if let Some(pid) = req.pid
            && pid > 0
            && w.pid != pid
        {
            return false;
        }
        if let Some(ref tq) = title_q
            && !w.title.to_lowercase().contains(tq)
        {
            return false;
        }
        if let Some(ref pq) = proc_q {
            let p_lower = w.process_name.to_lowercase();
            if p_lower != *pq && !p_lower.contains(pq) {
                return false;
            }
        }
        true
    };

    if let Some(found) = windows.iter().find(|w| matches_all(w)) {
        return Some(found);
    }

    // Fallback: if both pid and title_contains were provided, match pid alone as legacy PS did.
    if let Some(pid) = req.pid
        && pid > 0
        && title_q.is_some()
    {
        return windows.iter().find(|w| w.pid == pid);
    }

    None
}

/// Normalize monitor ordering: primary monitor first, then left-to-right, top-to-bottom.
pub fn compare_monitors(
    a_primary: bool,
    a_left: i32,
    a_top: i32,
    b_primary: bool,
    b_left: i32,
    b_top: i32,
) -> Ordering {
    b_primary
        .cmp(&a_primary)
        .then_with(|| a_left.cmp(&b_left))
        .then_with(|| a_top.cmp(&b_top))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;

    fn sample_window(hwnd: i64, pid: u32, proc: &str, title: &str, active: bool) -> WindowEntry {
        WindowEntry {
            hwnd,
            pid,
            process_name: proc.to_string(),
            title: title.to_string(),
            class_name: "TestClass".to_string(),
            is_active: active,
            is_minimized: false,
            bounds: WindowBounds {
                x: 0,
                y: 0,
                width: 800,
                height: 600,
            },
        }
    }

    #[test]
    fn sorts_active_window_first_then_case_insensitive_title() {
        let mut wins = vec![
            sample_window(1, 100, "chrome", "zeta browser", false),
            sample_window(2, 200, "code", "Alpha Editor", false),
            sample_window(3, 300, "wt", "Terminal", true),
        ];
        sort_windows(&mut wins);
        assert_eq!(wins[0].hwnd, 3);
        assert_eq!(wins[1].hwnd, 2);
        assert_eq!(wins[2].hwnd, 1);
    }

    #[test]
    fn extracts_process_stem_case_insensitively() {
        assert_eq!(
            extract_process_name(r"C:\Program Files\VS Code\Code.EXE"),
            "Code"
        );
        assert_eq!(extract_process_name("/usr/bin/chrome"), "chrome");
        assert_eq!(extract_process_name("notepad.exe"), "notepad");
        assert_eq!(extract_process_name(""), "");
    }

    #[test]
    fn computes_aspect_preserving_scale_without_upscaling() {
        assert_eq!(compute_scaled_dimensions(1920, 1080, 1280, None), (1280, 720));
        assert_eq!(
            compute_scaled_dimensions(1920, 1080, 1280, Some(360)),
            (640, 360)
        );
        assert_eq!(compute_scaled_dimensions(800, 600, 1280, None), (800, 600));
    }

    #[test]
    fn quotes_windows_arguments_safely() {
        assert_eq!(quote_windows_arg("simple.txt"), "simple.txt");
        assert_eq!(
            quote_windows_arg("C:\\My Docs\\file name.txt"),
            "\"C:\\My Docs\\file name.txt\""
        );
        assert_eq!(
            quote_windows_arg("say \"hi\""),
            "\"say \\\"hi\\\"\""
        );
        assert_eq!(
            join_windows_args(&["--flag".to_string(), "two words".to_string()]),
            "--flag \"two words\""
        );
    }

    #[test]
    fn builds_battery_response_semantics() {
        // Desktop without battery
        let desktop = build_battery_response(1, 128, 255, 0, u32::MAX, u32::MAX);
        assert!(!desktop.has_battery);
        assert_eq!(desktop.ac_power_connected, Some(true));
        assert_eq!(desktop.status, "not_present");
        assert_eq!(desktop.charge_percent, None);

        // Laptop charging
        let charging = build_battery_response(1, 9, 72, 0, u32::MAX, 18000);
        assert!(charging.has_battery);
        assert_eq!(charging.status, "charging");
        assert_eq!(charging.charge_percent, Some(72));
        assert_eq!(charging.full_lifetime_seconds, Some(18000));

        // Laptop full on AC
        let full = build_battery_response(1, 1, 100, 0, u32::MAX, u32::MAX);
        assert_eq!(full.status, "full");

        // Laptop discharging with battery saver
        let discharging = build_battery_response(0, 2, 24, 1, 3600, 14400);
        assert_eq!(discharging.status, "discharging");
        assert!(discharging.battery_saver_enabled);
        assert_eq!(discharging.estimated_remaining_seconds, Some(3600));
    }

    #[test]
    fn parses_tts_env_config_and_clamps_bounds() {
        let mut map = HashMap::new();
        map.insert("LUNAX_TTS_TEXT", "Merhaba Lunax");
        map.insert("LUNAX_TTS_VOICE", "  Microsoft Tolga ");
        map.insert("LUNAX_TTS_RATE", "99");
        map.insert("LUNAX_TTS_VOLUME", "-5");

        let cfg = parse_tts_config_with(|k| map.get(k).map(|s| (*s).to_string()))
            .expect("valid tts config");
        assert_eq!(cfg.text, "Merhaba Lunax");
        assert_eq!(cfg.voice.as_deref(), Some("Microsoft Tolga"));
        assert_eq!(cfg.rate, 10);
        assert_eq!(cfg.volume, 0);

        let missing = parse_tts_config_with(|_| None);
        assert!(missing.is_err());
    }

    #[test]
    fn matches_windows_by_hwnd_pid_title_and_process() {
        let wins = vec![
            sample_window(10, 1001, "Code", "lunax-dev - Visual Studio Code", true),
            sample_window(20, 2002, "chrome", "Lunax Docs - Google Chrome", false),
        ];

        assert_eq!(
            match_window(
                &wins,
                &FocusWindowRequest {
                    hwnd: Some(20),
                    ..Default::default()
                }
            )
            .map(|w| w.hwnd),
            Some(20)
        );
        assert_eq!(
            match_window(
                &wins,
                &FocusWindowRequest {
                    title_contains: Some("visual studio".to_string()),
                    ..Default::default()
                }
            )
            .map(|w| w.hwnd),
            Some(10)
        );
        assert_eq!(
            match_window(
                &wins,
                &FocusWindowRequest {
                    process_name: Some("chrome.exe".to_string()),
                    ..Default::default()
                }
            )
            .map(|w| w.hwnd),
            Some(20)
        );
        assert_eq!(
            match_window(
                &wins,
                &FocusWindowRequest {
                    pid: Some(1001),
                    ..Default::default()
                }
            )
            .map(|w| w.hwnd),
            Some(10)
        );
    }

    #[test]
    fn parses_sensord_cli_flags_and_clamps_interval() {
        let defaults = parse_sensord_args(&[]).expect("default sensord args");
        assert_eq!(defaults.interval_ms, 1_000);
        assert!(!defaults.once);
        assert_eq!(defaults.focus_debounce_ms, 2_000);

        let custom = parse_sensord_args(&[
            "--interval-ms".to_string(),
            "250".to_string(),
            "--once".to_string(),
        ])
        .expect("custom sensord args");
        assert_eq!(custom.interval_ms, 250);
        assert!(custom.once);

        let clamped = parse_sensord_args(&["--interval-ms=10".to_string()]).expect("clamped");
        assert_eq!(clamped.interval_ms, 100);

        assert!(parse_sensord_args(&["--unknown".to_string()]).is_err());
        assert!(parse_sensord_args(&["--interval-ms".to_string()]).is_err());
    }

    #[test]
    fn sensor_state_tracker_debounces_focus_and_emits_only_transitions() {
        let power_ac = SensorPowerInfo {
            has_battery: true,
            ac_power_connected: Some(true),
            charge_percent: Some(90),
            status: "charging".to_string(),
        };
        let power_bat = SensorPowerInfo {
            has_battery: true,
            ac_power_connected: Some(false),
            charge_percent: Some(89),
            status: "discharging".to_string(),
        };
        let win_a = SensorWindowInfo {
            hwnd: 1,
            process_name: "Code".to_string(),
            title: "lunax-dev".to_string(),
        };
        let win_b = SensorWindowInfo {
            hwnd: 2,
            process_name: "chrome".to_string(),
            title: "Docs".to_string(),
        };
        let win_c = SensorWindowInfo {
            hwnd: 3,
            process_name: "wt".to_string(),
            title: "PowerShell".to_string(),
        };

        let mut tracker = SensorStateTracker::new(2_000);

        // Baseline sample emits nothing in continuous mode.
        let e0 = tracker.observe(SensorSample {
            timestamp_ms: 1_000,
            window: Some(win_a.clone()),
            clipboard_seq: 10,
            idle_seconds: 5,
            power: power_ac.clone(),
        });
        assert!(e0.is_empty());

        // Transient alt-tab to win_c then back to win_a within < 2s emits nothing.
        assert!(tracker
            .observe(SensorSample {
                timestamp_ms: 2_000,
                window: Some(win_c),
                clipboard_seq: 10,
                idle_seconds: 10,
                power: power_ac.clone(),
            })
            .is_empty());
        assert!(tracker
            .observe(SensorSample {
                timestamp_ms: 3_000,
                window: Some(win_a.clone()),
                clipboard_seq: 10,
                idle_seconds: 15,
                power: power_ac.clone(),
            })
            .is_empty());

        // Switching to win_b and holding >= 2s emits window_focused on the 2s mark.
        assert!(tracker
            .observe(SensorSample {
                timestamp_ms: 4_000,
                window: Some(win_b.clone()),
                clipboard_seq: 10,
                idle_seconds: 20,
                power: power_ac.clone(),
            })
            .is_empty());
        assert!(tracker
            .observe(SensorSample {
                timestamp_ms: 5_000,
                window: Some(win_b.clone()),
                clipboard_seq: 10,
                idle_seconds: 25,
                power: power_ac.clone(),
            })
            .is_empty());
        let e_focus = tracker.observe(SensorSample {
            timestamp_ms: 6_000,
            window: Some(win_b.clone()),
            clipboard_seq: 10,
            idle_seconds: 30,
            power: power_ac.clone(),
        });
        assert_eq!(e_focus.len(), 1);
        assert!(matches!(
            &e_focus[0],
            SensorEvent::WindowFocused { hwnd: 2, process_name, .. } if process_name == "chrome"
        ));

        // Clipboard + 60s idle + power change all emit immediately on transition.
        let e_multi = tracker.observe(SensorSample {
            timestamp_ms: 70_000,
            window: Some(win_b.clone()),
            clipboard_seq: 11,
            idle_seconds: 65,
            power: power_bat.clone(),
        });
        assert_eq!(e_multi.len(), 3);
        assert!(matches!(
            &e_multi[0],
            SensorEvent::ClipboardChanged {
                sequence_number: 11,
                ..
            }
        ));
        assert!(matches!(
            &e_multi[1],
            SensorEvent::IdleChanged {
                state: IdleBucket::Idle,
                threshold_seconds: 60,
                ..
            }
        ));
        assert!(matches!(
            &e_multi[2],
            SensorEvent::PowerChanged {
                ac_power_connected: Some(false),
                charge_percent: Some(89),
                ..
            }
        ));

        // Crossing 300s idle emits Away, then activity returns to Active.
        let e_away = tracker.observe(SensorSample {
            timestamp_ms: 310_000,
            window: Some(win_b.clone()),
            clipboard_seq: 11,
            idle_seconds: 305,
            power: power_bat.clone(),
        });
        assert_eq!(e_away.len(), 1);
        assert!(matches!(
            &e_away[0],
            SensorEvent::IdleChanged {
                state: IdleBucket::Away,
                threshold_seconds: 300,
                ..
            }
        ));

        let e_active = tracker.observe(SensorSample {
            timestamp_ms: 311_000,
            window: Some(win_b),
            clipboard_seq: 11,
            idle_seconds: 0,
            power: power_bat,
        });
        assert_eq!(e_active.len(), 1);
        assert!(matches!(
            &e_active[0],
            SensorEvent::IdleChanged {
                state: IdleBucket::Active,
                threshold_seconds: 0,
                ..
            }
        ));
    }
}
