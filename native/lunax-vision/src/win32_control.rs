//! Turns gestures into mouse, keyboard and window actions.
//!
//! Windows are moved directly on Windows; elsewhere the desktop's own shortcuts
//! do it (Super+drag, Super+arrows), because Wayland lets no one else.
//!
//! Strict safety gates: never executes OS input when `os_control_enabled=false`,
//! muted, game-guard paused, or clutch active. Held buttons / grabbed windows are
//! released cleanly when a gate trips. `dry_run` records deterministic actions.

use std::collections::VecDeque;

use serde_json::{Map, Value, json};

use crate::gesture_fsm::GestureStepResult;
use crate::output::{Input, Output, Sink, button, vk};
use crate::protocol::{GestureDispatchEvent, VisionConfig, now_ms, py_round};

/// Platforms on which gestures can drive the real mouse.
pub const SUPPORTED: bool = cfg!(any(windows, target_os = "linux"));
const WHEEL_DELTA: i32 = 120;
const IGNORED_WINDOW_CLASSES: &[&str] = &[
    "Progman",
    "WorkerW",
    "Shell_TrayWnd",
    "Shell_SecondaryTrayWnd",
    "NotifyIconOverflowWindow",
    "Windows.UI.Core.CoreWindow",
];

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct ScreenRect {
    pub left: i32,
    pub top: i32,
    pub right: i32,
    pub bottom: i32,
}

impl ScreenRect {
    pub const fn new(left: i32, top: i32, right: i32, bottom: i32) -> Self {
        Self { left, top, right, bottom }
    }
    pub fn width(&self) -> i32 {
        (self.right - self.left).max(0)
    }
    pub fn height(&self) -> i32 {
        (self.bottom - self.top).max(0)
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct MonitorGeometry {
    pub monitor_rect: ScreenRect,
    pub work_rect: ScreenRect,
    pub primary: bool,
}

#[derive(Clone, Debug, PartialEq)]
pub struct RecordedAction {
    pub kind: &'static str,
    pub params: Map<String, Value>,
    pub timestamp_ms: i64,
}

pub fn is_execution_allowed(os_control_enabled: bool, muted: bool, game_guard_paused: bool, clutch_active: bool) -> bool {
    os_control_enabled && !muted && !game_guard_paused && !clutch_active
}

fn clamp01(v: f64) -> f64 {
    if !v.is_finite() { 0.0 } else { v.clamp(0.0, 1.0) }
}

fn round_int(v: f64) -> i32 {
    py_round(v) as i32
}

fn round4(v: f64) -> f64 {
    py_round(v * 10_000.0) / 10_000.0
}

const CLICK: [Input; 2] =
    [Input::Button { button: button::LEFT, down: true }, Input::Button { button: button::LEFT, down: false }];

/// Presses the keys in order and lets them go in reverse.
fn chord(keys: &[u16]) -> Vec<Input> {
    let press = keys.iter().map(|&vk| Input::Key { vk, down: true });
    press.chain(keys.iter().rev().map(|&vk| Input::Key { vk, down: false })).collect()
}

pub struct Win32SpatialController {
    pub dry_run: bool,
    output: Option<Output>,
    /// Windows are moved with the desktop's shortcuts rather than by handle.
    by_shortcut: bool,
    pub margin_x: f64,
    pub margin_y: f64,
    pub snap_edge_threshold: f64,
    injected_bounds: Option<ScreenRect>,
    injected_monitors: Option<Vec<MonitorGeometry>>,
    actions: VecDeque<RecordedAction>,
    max_actions: usize,
    last_norm: Option<(f64, f64)>,
    last_cursor_px: Option<(i32, i32)>,
    pub left_button_down: bool,
    pub grabbed_hwnd: Option<isize>,
    grab_origin_rect: Option<ScreenRect>,
    grab_origin_px: Option<(i32, i32)>,
    grab_current_rect: Option<ScreenRect>,
}

pub struct ControllerOptions {
    pub dry_run: Option<bool>,
    pub margin_x: f64,
    pub margin_y: f64,
    pub snap_edge_threshold: f64,
    pub screen_bounds: Option<ScreenRect>,
    pub monitors: Option<Vec<MonitorGeometry>>,
    pub max_recorded_actions: usize,
    /// Where input goes; the system by default.
    pub sink: Option<Box<dyn Sink>>,
}

impl Default for ControllerOptions {
    fn default() -> Self {
        Self {
            dry_run: None,
            margin_x: 0.08,
            margin_y: 0.08,
            snap_edge_threshold: 0.06,
            screen_bounds: None,
            monitors: None,
            max_recorded_actions: 512,
            sink: None,
        }
    }
}

impl Win32SpatialController {
    pub fn new(opts: ControllerOptions) -> Self {
        let dry_run = opts.dry_run.unwrap_or(!SUPPORTED);
        if !dry_run {
            sys::init_dpi_awareness();
        }
        let output = if dry_run { None } else { opts.sink.or_else(sys::sink).map(Output::start) };
        Self {
            dry_run,
            by_shortcut: output.is_some() && !cfg!(windows),
            output,
            margin_x: opts.margin_x.clamp(0.0, 0.45),
            margin_y: opts.margin_y.clamp(0.0, 0.45),
            snap_edge_threshold: opts.snap_edge_threshold.clamp(0.01, 0.25),
            injected_bounds: opts.screen_bounds,
            injected_monitors: opts.monitors,
            actions: VecDeque::new(),
            max_actions: opts.max_recorded_actions.max(1),
            last_norm: None,
            last_cursor_px: None,
            left_button_down: false,
            grabbed_hwnd: None,
            grab_origin_rect: None,
            grab_origin_px: None,
            grab_current_rect: None,
        }
    }

    pub fn dry(opts: ControllerOptions) -> Self {
        Self::new(ControllerOptions { dry_run: Some(true), ..opts })
    }

    fn live(&self) -> bool {
        self.output.is_some()
    }

    pub fn recorded_actions(&self) -> Vec<RecordedAction> {
        self.actions.iter().cloned().collect()
    }

    pub fn clear_recorded_actions(&mut self) {
        self.actions.clear();
    }

    fn record(&mut self, kind: &'static str, params: Value) -> RecordedAction {
        let params = match params {
            Value::Object(m) => m,
            _ => Map::new(),
        };
        let action = RecordedAction { kind, params, timestamp_ms: now_ms() };
        if self.actions.len() >= self.max_actions {
            self.actions.pop_front();
        }
        self.actions.push_back(action.clone());
        action
    }

    pub fn get_virtual_screen_bounds(&self) -> ScreenRect {
        if let Some(b) = self.injected_bounds {
            return b;
        }
        if let Some(mons) = self.injected_monitors.as_ref().filter(|m| !m.is_empty()) {
            return ScreenRect::new(
                mons.iter().map(|m| m.monitor_rect.left).min().unwrap_or(0),
                mons.iter().map(|m| m.monitor_rect.top).min().unwrap_or(0),
                mons.iter().map(|m| m.monitor_rect.right).max().unwrap_or(1920),
                mons.iter().map(|m| m.monitor_rect.bottom).max().unwrap_or(1080),
            );
        }
        if self.live() {
            if let Some(b) = sys::virtual_screen() {
                return b;
            }
        }
        ScreenRect::new(0, 0, 1920, 1080)
    }

    pub fn get_monitors(&self) -> Vec<MonitorGeometry> {
        let sort = |mut v: Vec<MonitorGeometry>| {
            v.sort_by_key(|m| (m.monitor_rect.left, m.monitor_rect.top));
            v
        };
        if let Some(m) = &self.injected_monitors {
            return sort(m.clone());
        }
        if self.live() {
            let found = sys::enum_monitors();
            if !found.is_empty() {
                return sort(found);
            }
        }
        let b = self.get_virtual_screen_bounds();
        let work = ScreenRect::new(b.left, b.top, b.right, (b.top + 1).max(b.bottom - 40));
        vec![MonitorGeometry { monitor_rect: b, work_rect: work, primary: true }]
    }

    pub fn map_normalized_to_screen(&self, norm_x: f64, norm_y: f64, sensitivity: f64) -> (i32, i32) {
        let b = self.get_virtual_screen_bounds();
        let span_x = (1.0 - 2.0 * self.margin_x).max(1e-6);
        let span_y = (1.0 - 2.0 * self.margin_y).max(1e-6);
        let mut u = (norm_x - self.margin_x) / span_x;
        let mut v = (norm_y - self.margin_y) / span_y;
        let sens = sensitivity.max(0.25);
        if (sens - 1.0).abs() > 1e-6 {
            u = 0.5 + (u - 0.5) * sens;
            v = 0.5 + (v - 0.5) * sens;
        }
        let (u, v) = (clamp01(u), clamp01(v));
        (
            b.left + round_int(u * (b.width() - 1).max(1) as f64),
            b.top + round_int(v * (b.height() - 1).max(1) as f64),
        )
    }

    fn send(&self, inputs: &[Input]) {
        if let Some(output) = &self.output {
            output.now(inputs);
        }
    }

    /// Why input is not reaching the system, once per failure.
    pub fn take_error(&self) -> Option<String> {
        self.output.as_ref().and_then(Output::take_error)
    }

    /// Whether the system would accept input at all.
    pub fn check(&self) -> Result<(), String> {
        if self.live() { sys::check() } else { Ok(()) }
    }

    fn to_absolute(&self, px: i32, py: i32) -> (i32, i32) {
        let b = self.get_virtual_screen_bounds();
        let ax = round_int((px - b.left) as f64 * 65535.0 / (b.width() - 1).max(1) as f64);
        let ay = round_int((py - b.top) as f64 * 65535.0 / (b.height() - 1).max(1) as f64);
        (ax.clamp(0, 65535), ay.clamp(0, 65535))
    }

    pub fn move_cursor(&mut self, nx: f64, ny: f64, sensitivity: f64, deadzone: f64, force: bool) -> Option<RecordedAction> {
        if !force && deadzone > 0.0 {
            if let Some((lx, ly)) = self.last_norm {
                if (nx - lx).hypot(ny - ly) < deadzone {
                    return None;
                }
            }
        }
        let (px, py) = self.map_normalized_to_screen(nx, ny, sensitivity);
        if !force && self.last_cursor_px == Some((px, py)) {
            self.last_norm = Some((nx, ny));
            return None;
        }
        let (ax, ay) = self.to_absolute(px, py);
        match &self.output {
            Some(output) if !force => output.glide(ax, ay),
            _ => self.send(&[Input::Move { x: ax, y: ay }]),
        }
        self.last_norm = Some((nx, ny));
        self.last_cursor_px = Some((px, py));
        Some(self.record("cursor_move", json!({"x": px, "y": py, "norm_x": round4(nx), "norm_y": round4(ny)})))
    }

    fn pre_move(&mut self, nx: Option<f64>, ny: Option<f64>, sensitivity: f64) {
        if let (Some(x), Some(y)) = (nx, ny) {
            self.move_cursor(x, y, sensitivity, 0.0, true);
        }
    }

    fn cursor(&self) -> (i32, i32) {
        self.last_cursor_px.unwrap_or((0, 0))
    }

    pub fn left_click(&mut self, nx: Option<f64>, ny: Option<f64>, sensitivity: f64) -> RecordedAction {
        self.pre_move(nx, ny, sensitivity);
        self.send(&CLICK);
        self.left_button_down = false;
        let (x, y) = self.cursor();
        self.record("left_click", json!({"x": x, "y": y}))
    }

    pub fn right_click(&mut self, nx: Option<f64>, ny: Option<f64>, sensitivity: f64) -> RecordedAction {
        self.pre_move(nx, ny, sensitivity);
        self.send(&[true, false].map(|down| Input::Button { button: button::RIGHT, down }));
        let (x, y) = self.cursor();
        self.record("right_click", json!({"x": x, "y": y}))
    }

    pub fn double_click(&mut self, nx: Option<f64>, ny: Option<f64>, sensitivity: f64) -> RecordedAction {
        self.pre_move(nx, ny, sensitivity);
        self.send(&[CLICK, CLICK].concat());
        self.left_button_down = false;
        let (x, y) = self.cursor();
        self.record("double_click", json!({"x": x, "y": y}))
    }

    pub fn drag_down(&mut self, nx: Option<f64>, ny: Option<f64>, sensitivity: f64) -> RecordedAction {
        self.pre_move(nx, ny, sensitivity);
        if !self.left_button_down {
            self.send(&CLICK[..1]);
            self.left_button_down = true;
        }
        let (x, y) = self.cursor();
        self.record("drag_down", json!({"x": x, "y": y}))
    }

    pub fn drag_up(&mut self, nx: Option<f64>, ny: Option<f64>, sensitivity: f64) -> Option<RecordedAction> {
        self.pre_move(nx, ny, sensitivity);
        if !self.left_button_down {
            return None;
        }
        self.send(&CLICK[1..]);
        self.left_button_down = false;
        let (x, y) = self.cursor();
        Some(self.record("drag_up", json!({"x": x, "y": y})))
    }

    pub fn scroll_vertical(&mut self, delta_y: f64) -> Option<RecordedAction> {
        if !delta_y.is_finite() || delta_y.abs() < 1e-6 {
            return None;
        }
        let wheel = round_int(-delta_y * WHEEL_DELTA as f64).clamp(-10 * WHEEL_DELTA, 10 * WHEEL_DELTA);
        if wheel == 0 {
            return None;
        }
        self.send(&[Input::Wheel(wheel)]);
        Some(self.record("scroll", json!({"wheel_delta": wheel, "direction": if wheel < 0 { "down" } else { "up" }})))
    }

    pub fn navigate_tab(&mut self, direction: &str) -> RecordedAction {
        let left = direction == "left";
        self.send(&chord(if left { &[vk::CONTROL, vk::SHIFT, vk::TAB] } else { &[vk::CONTROL, vk::TAB] }));
        self.record("navigate_tab", json!({"direction": if left { "left" } else { "right" }}))
    }

    fn get_window_rect(&self, hwnd: isize) -> Option<ScreenRect> {
        if !self.live() {
            if let Some(r) = self.grab_current_rect {
                return Some(r);
            }
            let b = self.get_virtual_screen_bounds();
            return Some(ScreenRect::new(b.left + 200, b.top + 120, b.left + 1200, b.top + 820));
        }
        sys::window_rect(hwnd)
    }

    fn resolve_target_hwnd(&self, pt: Option<(i32, i32)>) -> Option<isize> {
        if !self.live() {
            return Some(1001);
        }
        let hwnd = pt.and_then(|(x, y)| sys::root_window_from_point(x, y)).or_else(sys::foreground_window)?;
        if IGNORED_WINDOW_CLASSES.contains(&sys::window_class(hwnd).as_str()) {
            return None;
        }
        Some(hwnd)
    }

    fn find_monitor_for_rect(&self, r: ScreenRect) -> (usize, Vec<MonitorGeometry>) {
        let monitors = self.get_monitors();
        let cx = (r.left + r.right).div_euclid(2);
        let cy = (r.top + r.bottom).div_euclid(2);
        let idx = monitors
            .iter()
            .position(|m| m.monitor_rect.left <= cx && cx < m.monitor_rect.right && m.monitor_rect.top <= cy && cy < m.monitor_rect.bottom)
            .unwrap_or(0);
        (idx, monitors)
    }

    fn apply_window_bounds(&mut self, hwnd: isize, r: ScreenRect, resize: bool) {
        self.grab_current_rect = Some(r);
        if self.live() {
            sys::set_window_pos(hwnd, r, resize);
        }
    }

    fn clear_grab(&mut self) {
        self.grabbed_hwnd = None;
        self.grab_origin_rect = None;
        self.grab_origin_px = None;
    }

    /// Super+drag, as if the user had grabbed the window with the mouse.
    fn shortcut_grab(&mut self, nx: Option<f64>, ny: Option<f64>, sensitivity: f64) -> RecordedAction {
        self.pre_move(nx, ny, sensitivity);
        self.send(&[Input::Key { vk: vk::SUPER, down: true }, CLICK[0], Input::Key { vk: vk::SUPER, down: false }]);
        self.left_button_down = true;
        self.grabbed_hwnd = Some(0);
        let (x, y) = self.cursor();
        self.record("window_grab_start", json!({"x": x, "y": y}))
    }

    fn shortcut_snap(&mut self, direction: &str) -> RecordedAction {
        self.drag_up(None, None, 1.0);
        let arrow = match direction {
            "left" => vk::LEFT,
            "right" => vk::RIGHT,
            "restore" => vk::DOWN,
            _ => vk::UP,
        };
        self.send(&chord(&[vk::SUPER, arrow]));
        self.record("window_snap", json!({"direction": direction}))
    }

    fn shortcut_fling(&mut self, direction: &str) -> RecordedAction {
        self.clear_grab();
        if sys::monitor_count() < 2 {
            return self.shortcut_snap(direction);
        }
        self.drag_up(None, None, 1.0);
        self.send(&chord(&[vk::SUPER, vk::SHIFT, if direction == "left" { vk::LEFT } else { vk::RIGHT }]));
        self.record("window_fling", json!({"direction": direction}))
    }

    pub fn window_grab_start(&mut self, nx: Option<f64>, ny: Option<f64>, sensitivity: f64) -> Option<RecordedAction> {
        if self.by_shortcut {
            return Some(self.shortcut_grab(nx, ny, sensitivity));
        }
        let (px, py) = match (nx, ny) {
            (Some(x), Some(y)) => self.map_normalized_to_screen(x, y, sensitivity),
            _ => self.last_cursor_px.unwrap_or((960, 540)),
        };
        let hwnd = self.resolve_target_hwnd(Some((px, py)))?;
        if self.live() {
            sys::restore_if_zoomed(hwnd);
        }
        let r = self.get_window_rect(hwnd)?;
        self.grabbed_hwnd = Some(hwnd);
        self.grab_origin_rect = Some(r);
        self.grab_current_rect = Some(r);
        self.grab_origin_px = Some((px, py));
        Some(self.record("window_grab_start", json!({"hwnd": hwnd, "x": r.left, "y": r.top})))
    }

    pub fn window_grab_move(&mut self, nx: Option<f64>, ny: Option<f64>, delta_x: Option<f64>, delta_y: Option<f64>, sensitivity: f64) -> Option<RecordedAction> {
        if self.grabbed_hwnd.is_none() {
            self.window_grab_start(nx, ny, sensitivity);
        }
        let hwnd = self.grabbed_hwnd?;
        if self.by_shortcut {
            return self.move_cursor(nx?, ny?, sensitivity, 0.0, false);
        }
        let cur = self.grab_current_rect?;
        let b = self.get_virtual_screen_bounds();
        let new_rect = if let (Some(dx), Some(dy)) = (delta_x, delta_y) {
            let s = sensitivity.max(0.5);
            let dx_px = round_int(dx * b.width() as f64 * s);
            let dy_px = round_int(dy * b.height() as f64 * s);
            let (l, t) = (cur.left + dx_px, cur.top + dy_px);
            ScreenRect::new(l, t, l + cur.width(), t + cur.height())
        } else if let (Some(x), Some(y), Some(orig), Some(op)) = (nx, ny, self.grab_origin_rect, self.grab_origin_px) {
            let (px, py) = self.map_normalized_to_screen(x, y, sensitivity);
            let (l, t) = (orig.left + px - op.0, orig.top + py - op.1);
            ScreenRect::new(l, t, l + orig.width(), t + orig.height())
        } else {
            return None;
        };
        self.apply_window_bounds(hwnd, new_rect, false);
        Some(self.record(
            "window_move",
            json!({"hwnd": hwnd, "x": new_rect.left, "y": new_rect.top, "width": new_rect.width(), "height": new_rect.height()}),
        ))
    }

    pub fn window_snap(&mut self, direction: &str, hwnd: Option<isize>) -> Option<RecordedAction> {
        if self.by_shortcut {
            return Some(self.shortcut_snap(direction));
        }
        let target = match hwnd {
            Some(h) => h,
            None => match self.grabbed_hwnd {
                Some(h) if h != 0 => h,
                _ => self.resolve_target_hwnd(None)?,
            },
        };
        let r = self.get_window_rect(target)?;
        let (idx, monitors) = self.find_monitor_for_rect(r);
        let work = monitors[idx].work_rect;
        match direction {
            "maximize" => {
                if self.live() {
                    sys::show_window(target, true);
                }
                self.grab_current_rect = Some(work);
                Some(self.record(
                    "window_snap",
                    json!({"hwnd": target, "direction": "maximize", "x": work.left, "y": work.top, "width": work.width(), "height": work.height()}),
                ))
            }
            "restore" => {
                if self.live() {
                    sys::show_window(target, false);
                }
                Some(self.record("window_snap", json!({"hwnd": target, "direction": "restore"})))
            }
            _ => {
                let half = (work.width() / 2).max(1);
                let left = direction == "left";
                let snapped = if left {
                    ScreenRect::new(work.left, work.top, work.left + half, work.bottom)
                } else {
                    ScreenRect::new(work.left + half, work.top, work.right, work.bottom)
                };
                self.apply_window_bounds(target, snapped, true);
                Some(self.record(
                    "window_snap",
                    json!({"hwnd": target, "direction": if left { "left" } else { "right" }, "x": snapped.left, "y": snapped.top, "width": snapped.width(), "height": snapped.height()}),
                ))
            }
        }
    }

    pub fn window_grab_end(&mut self, nx: Option<f64>, ny: Option<f64>) -> Option<RecordedAction> {
        let hwnd = self.grabbed_hwnd?;
        let t = self.snap_edge_threshold;
        let snap = match (nx, ny) {
            (Some(x), _) if x <= t => self.window_snap("left", Some(hwnd)),
            (Some(x), _) if x >= 1.0 - t => self.window_snap("right", Some(hwnd)),
            (_, Some(y)) if y <= t => self.window_snap("maximize", Some(hwnd)),
            _ => None,
        };
        self.clear_grab();
        if self.by_shortcut {
            self.drag_up(None, None, 1.0);
        }
        let end = self.record("window_grab_end", json!({"hwnd": hwnd, "snapped": snap.is_some()}));
        Some(snap.unwrap_or(end))
    }

    pub fn window_fling(&mut self, direction: &str, hwnd: Option<isize>) -> Option<RecordedAction> {
        if self.by_shortcut {
            return Some(self.shortcut_fling(direction));
        }
        let target = match hwnd {
            Some(h) => h,
            None => match self.grabbed_hwnd {
                Some(h) if h != 0 => h,
                _ => self.resolve_target_hwnd(None)?,
            },
        };
        let r = self.get_window_rect(target)?;
        let (idx, monitors) = self.find_monitor_for_rect(r);
        let step: i64 = if direction == "left" { -1 } else { 1 };
        let target_idx = idx as i64 + step;
        self.clear_grab();
        if target_idx >= 0 && (target_idx as usize) < monitors.len() {
            let dst = monitors[target_idx as usize].work_rect;
            let (w, h) = (r.width().min(dst.width()), r.height().min(dst.height()));
            let l = dst.left + ((dst.width() - w) / 2).max(0);
            let t = dst.top + ((dst.height() - h) / 2).max(0);
            let moved = ScreenRect::new(l, t, l + w, t + h);
            self.apply_window_bounds(target, moved, true);
            return Some(self.record(
                "window_fling",
                json!({"hwnd": target, "direction": if step < 0 { "left" } else { "right" }, "target_monitor": target_idx, "x": moved.left, "y": moved.top, "width": moved.width(), "height": moved.height()}),
            ));
        }
        self.window_snap(if step < 0 { "left" } else { "right" }, Some(target))
    }

    pub fn release_active_inputs(&mut self) -> Vec<RecordedAction> {
        let mut released = Vec::new();
        if self.left_button_down {
            released.extend(self.drag_up(None, None, 1.0));
        }
        if let Some(hwnd) = self.grabbed_hwnd {
            self.clear_grab();
            released.push(self.record("window_grab_end", json!({"hwnd": hwnd, "snapped": false})));
        }
        released
    }

    pub fn execute_event(&mut self, ev: &GestureDispatchEvent, config: &VisionConfig, muted: bool, game_guard_paused: bool, clutch_active: bool) -> Vec<RecordedAction> {
        if !is_execution_allowed(config.os_control_enabled, muted, game_guard_paused, clutch_active) || ev.suppressed_by.is_some() {
            return self.release_active_inputs();
        }
        let px = ev.pointer.map(|p| p.x);
        let py = ev.pointer.map(|p| p.y);
        let sens = config.sensitivity;
        let mut out = Vec::new();
        match (ev.gesture.as_str(), ev.phase.as_str()) {
            ("pinch_click", "trigger") => out.push(self.left_click(px, py, sens)),
            ("pinch_drag", "start") => out.push(self.drag_down(px, py, sens)),
            ("pinch_drag", "hold") => {
                if let (Some(x), Some(y)) = (px, py) {
                    out.extend(self.move_cursor(x, y, sens, 0.0, false));
                }
            }
            ("pinch_drag", "end") => out.extend(self.drag_up(px, py, sens)),
            ("right_click", "trigger") => out.push(self.right_click(px, py, sens)),
            ("double_click", "trigger") => out.push(self.double_click(px, py, sens)),
            ("scroll", "trigger") => {
                if let Some(dy) = ev.delta_y {
                    out.extend(self.scroll_vertical(dy));
                }
            }
            ("swipe_left", "trigger") => out.push(self.navigate_tab("left")),
            ("swipe_right", "trigger") => out.push(self.navigate_tab("right")),
            ("window_grab", "start") => out.extend(self.window_grab_start(px, py, sens)),
            ("window_grab", "hold") => out.extend(self.window_grab_move(px, py, ev.delta_x, ev.delta_y, sens)),
            ("window_grab", "end") => out.extend(self.window_grab_end(px, py)),
            ("window_fling", "trigger") => {
                let dir = ev.target_direction.clone().unwrap_or_else(|| "right".into());
                out.extend(self.window_fling(&dir, None));
            }
            ("estop", _) | ("clutch_pause", "start") => out.extend(self.release_active_inputs()),
            _ => {}
        }
        out
    }

    pub fn apply_step_result(&mut self, result: &GestureStepResult, config: &VisionConfig, muted: bool, game_guard_paused: bool) -> Vec<RecordedAction> {
        if !is_execution_allowed(config.os_control_enabled, muted, game_guard_paused, result.clutch_active) || result.suppressed_by.is_some() {
            return self.release_active_inputs();
        }
        let mut executed = Vec::new();
        let mut handled_cursor = false;
        for ev in &result.events {
            executed.extend(self.execute_event(ev, config, muted, game_guard_paused, result.clutch_active));
            if matches!(
                ev.gesture.as_str(),
                "pinch_click" | "pinch_drag" | "right_click" | "double_click" | "window_grab" | "window_fling" | "estop"
            ) {
                handled_cursor = true;
            }
        }
        if let Some(p) = result.pointer {
            if !handled_cursor && !p.frozen && matches!(result.active_gesture.as_str(), "point" | "none") {
                executed.extend(self.move_cursor(p.x, p.y, config.sensitivity, 0.0, false));
            }
        }
        executed
    }
}

#[cfg(windows)]
mod sys {
    use super::{Input, MonitorGeometry, ScreenRect, Sink, button};
    use windows::Win32::Foundation::{HWND, LPARAM, POINT, RECT};
    use windows::Win32::Graphics::Gdi::{EnumDisplayMonitors, GetMonitorInfoW, HDC, HMONITOR, MONITORINFO};
    use windows::Win32::UI::HiDpi::{DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2, SetProcessDpiAwarenessContext};
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        INPUT, INPUT_0, INPUT_KEYBOARD, INPUT_MOUSE, KEYBD_EVENT_FLAGS, KEYBDINPUT, KEYEVENTF_KEYUP, MOUSE_EVENT_FLAGS,
        MOUSEEVENTF_ABSOLUTE, MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP, MOUSEEVENTF_MOVE, MOUSEEVENTF_RIGHTDOWN,
        MOUSEEVENTF_RIGHTUP, MOUSEEVENTF_VIRTUALDESK, MOUSEEVENTF_WHEEL, MOUSEINPUT, SendInput, VIRTUAL_KEY,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        GA_ROOT, GetAncestor, GetClassNameW, GetForegroundWindow, GetSystemMetrics, GetWindowRect, IsZoomed,
        SM_CXVIRTUALSCREEN, SM_CYVIRTUALSCREEN, SM_XVIRTUALSCREEN, SM_YVIRTUALSCREEN, SW_MAXIMIZE, SW_RESTORE,
        SWP_NOACTIVATE, SWP_NOSIZE, SWP_NOZORDER, SetWindowPos, ShowWindow, WindowFromPoint,
    };
    use windows::core::BOOL;

    fn hwnd(h: isize) -> HWND {
        HWND(h as *mut core::ffi::c_void)
    }

    pub fn init_dpi_awareness() {
        unsafe {
            let _ = SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
        }
    }

    pub fn virtual_screen() -> Option<ScreenRect> {
        unsafe {
            let (l, t) = (GetSystemMetrics(SM_XVIRTUALSCREEN), GetSystemMetrics(SM_YVIRTUALSCREEN));
            let (w, h) = (GetSystemMetrics(SM_CXVIRTUALSCREEN), GetSystemMetrics(SM_CYVIRTUALSCREEN));
            (w > 0 && h > 0).then(|| ScreenRect::new(l, t, l + w, t + h))
        }
    }

    unsafe extern "system" fn enum_cb(hmon: HMONITOR, _hdc: HDC, _r: *mut RECT, data: LPARAM) -> BOOL {
        let found = unsafe { &mut *(data.0 as *mut Vec<MonitorGeometry>) };
        let mut info = MONITORINFO { cbSize: std::mem::size_of::<MONITORINFO>() as u32, ..Default::default() };
        if unsafe { GetMonitorInfoW(hmon, &mut info) }.as_bool() {
            let r = |r: RECT| ScreenRect::new(r.left, r.top, r.right, r.bottom);
            found.push(MonitorGeometry { monitor_rect: r(info.rcMonitor), work_rect: r(info.rcWork), primary: info.dwFlags & 1 != 0 });
        }
        BOOL(1)
    }

    pub fn enum_monitors() -> Vec<MonitorGeometry> {
        let mut found: Vec<MonitorGeometry> = Vec::new();
        unsafe {
            let _ = EnumDisplayMonitors(None, None, Some(enum_cb), LPARAM(&mut found as *mut _ as isize));
        }
        found
    }

    pub fn sink() -> Option<Box<dyn Sink>> {
        Some(Box::new(SendInputSink))
    }

    pub fn check() -> Result<(), String> {
        Ok(())
    }

    pub fn monitor_count() -> usize {
        enum_monitors().len()
    }

    struct SendInputSink;

    impl Sink for SendInputSink {
        fn send(&mut self, input: Input) -> Result<(), String> {
            let mouse = |dx: i32, dy: i32, data: i32, flags: MOUSE_EVENT_FLAGS| INPUT {
                r#type: INPUT_MOUSE,
                Anonymous: INPUT_0 { mi: MOUSEINPUT { dx, dy, mouseData: data as u32, dwFlags: flags, time: 0, dwExtraInfo: 0 } },
            };
            let raw = match input {
                Input::Move { x, y } => mouse(x, y, 0, MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK),
                Input::Button { button, down } => {
                    let flags = match (button == button::RIGHT, down) {
                        (false, true) => MOUSEEVENTF_LEFTDOWN,
                        (false, false) => MOUSEEVENTF_LEFTUP,
                        (true, true) => MOUSEEVENTF_RIGHTDOWN,
                        (true, false) => MOUSEEVENTF_RIGHTUP,
                    };
                    mouse(0, 0, 0, flags)
                }
                Input::Wheel(units) => mouse(0, 0, units, MOUSEEVENTF_WHEEL),
                Input::Key { vk, down } => INPUT {
                    r#type: INPUT_KEYBOARD,
                    Anonymous: INPUT_0 {
                        ki: KEYBDINPUT {
                            wVk: VIRTUAL_KEY(vk),
                            wScan: 0,
                            dwFlags: if down { KEYBD_EVENT_FLAGS(0) } else { KEYEVENTF_KEYUP },
                            time: 0,
                            dwExtraInfo: 0,
                        },
                    },
                },
            };
            if unsafe { SendInput(&[raw], std::mem::size_of::<INPUT>() as i32) } == 1 {
                Ok(())
            } else {
                Err("Windows fare girişini reddetti (yönetici penceresi önde olabilir).".into())
            }
        }
    }

    pub fn window_rect(h: isize) -> Option<ScreenRect> {
        let mut r = RECT::default();
        unsafe { GetWindowRect(hwnd(h), &mut r) }.ok()?;
        Some(ScreenRect::new(r.left, r.top, r.right, r.bottom))
    }

    pub fn root_window_from_point(x: i32, y: i32) -> Option<isize> {
        unsafe {
            let child = WindowFromPoint(POINT { x, y });
            if child.0.is_null() {
                return None;
            }
            let root = GetAncestor(child, GA_ROOT);
            Some(if root.0.is_null() { child.0 as isize } else { root.0 as isize })
        }
    }

    pub fn foreground_window() -> Option<isize> {
        let h = unsafe { GetForegroundWindow() };
        (!h.0.is_null()).then_some(h.0 as isize)
    }

    pub fn window_class(h: isize) -> String {
        let mut buf = [0u16; 256];
        let n = unsafe { GetClassNameW(hwnd(h), &mut buf) };
        if n > 0 { String::from_utf16_lossy(&buf[..n as usize]) } else { String::new() }
    }

    pub fn restore_if_zoomed(h: isize) {
        unsafe {
            if IsZoomed(hwnd(h)).as_bool() {
                let _ = ShowWindow(hwnd(h), SW_RESTORE);
            }
        }
    }

    pub fn show_window(h: isize, maximize: bool) {
        unsafe {
            let _ = ShowWindow(hwnd(h), if maximize { SW_MAXIMIZE } else { SW_RESTORE });
        }
    }

    pub fn set_window_pos(h: isize, r: ScreenRect, resize: bool) {
        let mut flags = SWP_NOZORDER | SWP_NOACTIVATE;
        if !resize {
            flags |= SWP_NOSIZE;
        }
        unsafe {
            let _ = SetWindowPos(hwnd(h), None, r.left, r.top, r.width(), r.height(), flags);
        }
    }
}

#[cfg(not(windows))]
mod sys {
    use super::{MonitorGeometry, ScreenRect, Sink};
    pub fn init_dpi_awareness() {}
    /// The desktop stretches the position over the real screens; this only has
    /// to be fine enough for any of them.
    pub fn virtual_screen() -> Option<ScreenRect> {
        Some(ScreenRect::new(0, 0, 7680, 4320))
    }
    #[cfg(target_os = "linux")]
    pub use crate::uinput::{check, monitor_count};
    #[cfg(target_os = "linux")]
    pub fn sink() -> Option<Box<dyn Sink>> {
        Some(Box::<crate::uinput::Uinput>::default())
    }
    #[cfg(not(target_os = "linux"))]
    pub fn sink() -> Option<Box<dyn Sink>> {
        None
    }
    #[cfg(not(target_os = "linux"))]
    pub fn check() -> Result<(), String> {
        Ok(())
    }
    #[cfg(not(target_os = "linux"))]
    pub fn monitor_count() -> usize {
        1
    }
    pub fn enum_monitors() -> Vec<MonitorGeometry> {
        Vec::new()
    }
    pub fn window_rect(_h: isize) -> Option<ScreenRect> {
        None
    }
    pub fn root_window_from_point(_x: i32, _y: i32) -> Option<isize> {
        None
    }
    pub fn foreground_window() -> Option<isize> {
        None
    }
    pub fn window_class(_h: isize) -> String {
        String::new()
    }
    pub fn restore_if_zoomed(_h: isize) {}
    pub fn show_window(_h: isize, _maximize: bool) {}
    pub fn set_window_pos(_h: isize, _r: ScreenRect, _resize: bool) {}
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::protocol::PointerCoordinate;

    fn kinds(a: &[RecordedAction]) -> Vec<&'static str> {
        a.iter().map(|a| a.kind).collect()
    }

    #[test]
    fn margin_mapping_deadzone_and_mouse_actions_in_dry_run() {
        let mut c = Win32SpatialController::dry(ControllerOptions {
            margin_x: 0.10,
            margin_y: 0.10,
            screen_bounds: Some(ScreenRect::new(0, 0, 1920, 1080)),
            ..Default::default()
        });
        assert_eq!(c.map_normalized_to_screen(0.5, 0.5, 1.0), (960, 540));
        assert_eq!(c.map_normalized_to_screen(0.05, 0.05, 1.0), (0, 0));
        assert_eq!(c.map_normalized_to_screen(0.95, 0.95, 1.0), (1919, 1079));

        assert!(c.move_cursor(0.5, 0.5, 1.0, 0.02, false).is_some());
        assert!(c.move_cursor(0.505, 0.505, 1.0, 0.02, false).is_none());
        assert_eq!(c.move_cursor(0.60, 0.55, 1.0, 0.02, false).unwrap().kind, "cursor_move");

        assert_eq!(c.left_click(Some(0.5), Some(0.5), 1.0).kind, "left_click");
        assert_eq!(c.right_click(Some(0.5), Some(0.5), 1.0).kind, "right_click");
        assert_eq!(c.double_click(Some(0.5), Some(0.5), 1.0).kind, "double_click");

        assert_eq!(c.drag_down(Some(0.4), Some(0.4), 1.0).kind, "drag_down");
        assert!(c.left_button_down);
        assert_eq!(c.drag_up(Some(0.6), Some(0.6), 1.0).unwrap().kind, "drag_up");
        assert!(!c.left_button_down);

        let down = c.scroll_vertical(1.5).unwrap();
        assert!(down.params["wheel_delta"].as_i64().unwrap() < 0);
        assert_eq!(down.params["direction"], "down");
        let up = c.scroll_vertical(-1.5).unwrap();
        assert!(up.params["wheel_delta"].as_i64().unwrap() > 0);
        assert_eq!(up.params["direction"], "up");
    }

    #[test]
    fn window_grab_edge_snap_and_multi_monitor_fling() {
        let monitors = vec![
            MonitorGeometry { monitor_rect: ScreenRect::new(0, 0, 1920, 1080), work_rect: ScreenRect::new(0, 0, 1920, 1040), primary: true },
            MonitorGeometry { monitor_rect: ScreenRect::new(1920, 0, 3840, 1080), work_rect: ScreenRect::new(1920, 0, 3840, 1040), primary: false },
        ];
        let mut c = Win32SpatialController::dry(ControllerOptions { monitors: Some(monitors), ..Default::default() });
        assert!(c.window_grab_start(Some(0.3), Some(0.4), 1.0).is_some());
        assert!(c.grabbed_hwnd.is_some());
        assert_eq!(c.window_grab_move(None, None, Some(0.05), Some(0.02), 1.0).unwrap().kind, "window_move");

        let snap = c.window_grab_end(Some(0.02), Some(0.5)).unwrap();
        assert_eq!(snap.kind, "window_snap");
        assert_eq!(snap.params["direction"], "left");
        assert_eq!(snap.params["width"], 960);
        assert!(c.grabbed_hwnd.is_none());

        c.window_grab_start(Some(0.3), Some(0.4), 1.0);
        let fling = c.window_fling("right", None).unwrap();
        assert_eq!(fling.kind, "window_fling");
        assert_eq!(fling.params["target_monitor"], 1);
        assert!(fling.params["x"].as_i64().unwrap() >= 1920);
    }

    #[test]
    fn safety_gates_block_execution_and_release_active_drag() {
        assert!(!is_execution_allowed(false, false, false, false));
        assert!(!is_execution_allowed(true, true, false, false));
        assert!(!is_execution_allowed(true, false, true, false));
        assert!(is_execution_allowed(true, false, false, false));

        let mut c = Win32SpatialController::dry(ControllerOptions::default());
        let click = GestureDispatchEvent {
            id: "ev_1".into(),
            timestamp_ms: 100,
            gesture: "pinch_click".into(),
            phase: "trigger".into(),
            hand: Some("right".into()),
            confidence: 0.95,
            pointer: Some(PointerCoordinate::new(0.5, 0.5, true)),
            ..Default::default()
        };
        let disabled = VisionConfig { os_control_enabled: false, ..Default::default() };
        assert!(c.execute_event(&click, &disabled, false, false, false).is_empty());
        assert!(c.recorded_actions().is_empty());

        let enabled = VisionConfig { os_control_enabled: true, ..Default::default() };
        assert!(c.execute_event(&click, &enabled, true, false, false).is_empty());
        assert!(c.execute_event(&click, &enabled, false, true, false).is_empty());
        assert!(c.recorded_actions().is_empty());

        let drag = GestureDispatchEvent {
            id: "ev_2".into(),
            timestamp_ms: 200,
            gesture: "pinch_drag".into(),
            phase: "start".into(),
            pointer: Some(PointerCoordinate::new(0.4, 0.4, false)),
            ..click.clone()
        };
        c.execute_event(&drag, &enabled, false, false, false);
        assert!(c.left_button_down);
        let released = c.execute_event(&click, &enabled, false, true, false);
        assert_eq!(kinds(&released), vec!["drag_up"]);
        assert!(!c.left_button_down);
    }

    #[cfg(not(windows))]
    #[test]
    fn windows_move_with_the_desktops_own_shortcuts() {
        use crate::output::test_support::Tape;
        let tape = Tape::default();
        let mut c = Win32SpatialController::new(ControllerOptions { dry_run: Some(false), sink: Some(Box::new(tape.clone())), ..Default::default() });
        c.window_grab_start(Some(0.5), Some(0.5), 1.0);
        c.window_grab_move(Some(0.6), Some(0.5), Some(0.1), Some(0.0), 1.0);
        c.window_grab_end(Some(0.02), Some(0.5));
        assert!(!c.left_button_down && c.grabbed_hwnd.is_none());
        drop(c);
        let sent: Vec<Input> = tape.0.lock().unwrap().iter().copied().filter(|i| !matches!(i, Input::Move { .. })).collect();
        let key = |vk, down| Input::Key { vk, down };
        let grab = [key(vk::SUPER, true), CLICK[0], key(vk::SUPER, false)];
        let snap = [CLICK[1], key(vk::SUPER, true), key(vk::LEFT, true), key(vk::LEFT, false), key(vk::SUPER, false)];
        assert_eq!(sent, [&grab[..], &snap[..]].concat());
    }

    #[test]
    fn a_tiny_scroll_is_not_blown_up_to_a_whole_notch() {
        let mut c = Win32SpatialController::dry(ControllerOptions::default());
        assert!(c.scroll_vertical(0.001).is_none());
        assert_eq!(c.scroll_vertical(0.1).unwrap().params["wheel_delta"], -12);
    }
}
