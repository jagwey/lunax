#![allow(dead_code)]
mod camera;
mod fastnet;
mod filters;
mod game_guard;
mod gesture_fsm;
mod output;
mod protocol;
mod tracker;
#[cfg(target_os = "linux")]
mod uinput;
#[cfg(target_os = "linux")]
mod v4l;
mod win32_control;

use std::collections::VecDeque;
use std::io::{BufRead, Write};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, OnceLock, mpsc};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

use serde_json::{Map, Value, json};

use game_guard::GameGuardDetector;
use gesture_fsm::{GestureStepResult, LunaxGestureFsm};
use protocol::{
    FaceGuardRegion, HandFrameInput, VisionConfig, VisionStatusSnapshot, dumps, format_error_event,
    format_frame_event, format_gesture_event, format_pong_event, format_snapshot_event, format_status_event, now_ms,
    parse_command_line, py_int, py_str, round1, truthy,
};
use win32_control::{ControllerOptions, Win32SpatialController};

const NOT_READY_ERROR: &str = "Kamera veya MediaPipe çalışma ortamı hazır değil.";
const STATUS_EMIT_INTERVAL: Duration = Duration::from_millis(100);
const PREVIEW_EMIT_INTERVAL: Duration = Duration::from_millis(120);
const WORKER_JOIN_TIMEOUT: Duration = Duration::from_secs(2);

// ---------------------------------------------------------------------------
// Environment probe
// ---------------------------------------------------------------------------

#[derive(Clone, Debug, PartialEq)]
pub struct ProbeResult {
    pub cv2_available: bool,
    pub mediapipe_available: bool,
    pub camera_available: bool,
    pub camera_index: i64,
    pub error: Option<String>,
    pub venv_path: Option<String>,
}

impl ProbeResult {
    pub fn unavailable(camera_index: i64, error: Option<String>) -> Self {
        Self {
            cv2_available: false,
            mediapipe_available: false,
            camera_available: false,
            camera_index,
            error,
            venv_path: None,
        }
    }

    pub fn ready(&self) -> bool {
        self.cv2_available && self.mediapipe_available && self.camera_available
    }

    pub fn to_json(&self) -> Value {
        json!({
            "cv2Available": self.cv2_available,
            "mediapipeAvailable": self.mediapipe_available,
            "cameraAvailable": self.camera_available,
            "cameraIndex": self.camera_index,
            "venvPath": self.venv_path,
            "ready": self.ready(),
            "error": self.error,
        })
    }
}

/// Loads the hand model once per process; `mediapipeAvailable` is only true when the
/// real tract pipeline can actually be built from `hand_landmarker.task`.
fn hand_model_status() -> (bool, Option<String>) {
    static CACHE: OnceLock<(bool, Option<String>)> = OnceLock::new();
    CACHE
        .get_or_init(|| match tracker::find_hand_landmarker_model() {
            None => (false, Some("MediaPipe HandLandmarker model dosyası (hand_landmarker.task) bulunamadı.".into())),
            Some(path) => match tracker::HandTracker::load(&path, None) {
                Ok(_) => (true, None),
                Err(e) => (false, Some(format!("El izleme modeli yüklenemedi: {e}"))),
            },
        })
        .clone()
}

pub fn probe_environment(camera_index: i64, check_camera: bool) -> ProbeResult {
    if std::env::var("LUNAX_VISION_DISABLE_CAMERA").as_deref() == Ok("1") {
        return ProbeResult::unavailable(
            camera_index,
            Some("Kamera LUNAX_VISION_DISABLE_CAMERA=1 ile devre dışı bırakıldı.".into()),
        );
    }
    let cv2_ok = camera::native_capture_available();
    let (mp_ok, mp_error) = hand_model_status();
    if !cv2_ok || !mp_ok {
        let error = if !cv2_ok {
            let base = camera::NO_CAPTURE.to_string();
            match &mp_error {
                Some(e) => format!("{base} ({e})"),
                None => base,
            }
        } else {
            mp_error.clone().unwrap_or_else(|| NOT_READY_ERROR.into())
        };
        return ProbeResult {
            cv2_available: cv2_ok,
            mediapipe_available: mp_ok,
            camera_available: false,
            camera_index,
            error: Some(error),
            venv_path: None,
        };
    }
    if !check_camera {
        return ProbeResult {
            cv2_available: true,
            mediapipe_available: true,
            camera_available: false,
            camera_index,
            error: None,
            venv_path: None,
        };
    }
    let (camera_available, error) = match camera::probe_camera(camera_index) {
        Ok(()) => (true, None),
        Err(msg) => (false, Some(msg)),
    };
    ProbeResult { cv2_available: true, mediapipe_available: true, camera_available, camera_index, error, venv_path: None }
}

// ---------------------------------------------------------------------------
// Frame sources
// ---------------------------------------------------------------------------

/// A capture source. Opened and driven entirely on the capture thread (COM objects are not Send).
pub trait FrameSource {
    fn read_frame(&mut self) -> Result<Option<HandFrameInput>, String>;
    fn preview(&self, _frame: &HandFrameInput, _mirror_x: bool) -> Option<camera::PreviewJob> {
        None
    }
    fn render_snapshot(&self, _max_w: u32, _quality: u8) -> Option<(String, u32, u32)> {
        None
    }
    fn update_config(&mut self, _config: &VisionConfig) {}
    fn close(&mut self) {}
}

impl FrameSource for camera::LiveSource {
    fn read_frame(&mut self) -> Result<Option<HandFrameInput>, String> {
        camera::LiveSource::read_frame(self)
    }
    fn preview(&self, frame: &HandFrameInput, mirror_x: bool) -> Option<camera::PreviewJob> {
        camera::LiveSource::preview(self, frame, mirror_x)
    }
    fn render_snapshot(&self, max_w: u32, quality: u8) -> Option<(String, u32, u32)> {
        camera::LiveSource::render_clean_snapshot(self, max_w, quality)
    }
    fn update_config(&mut self, config: &VisionConfig) {
        camera::LiveSource::update_config(self, config.clone());
    }
}

pub type ProbeFn = Arc<dyn Fn(i64) -> ProbeResult + Send + Sync>;
pub type EmitFn = Arc<dyn Fn(&str) + Send + Sync>;
pub type MonotonicFn = Arc<dyn Fn() -> f64 + Send + Sync>;
pub type CaptureFactory = Arc<dyn Fn(&VisionConfig) -> Result<Box<dyn FrameSource>, String> + Send + Sync>;

fn default_capture_factory() -> CaptureFactory {
    Arc::new(|cfg: &VisionConfig| camera::LiveSource::open(cfg).map(|s| Box::new(s) as Box<dyn FrameSource>))
}

fn default_monotonic() -> MonotonicFn {
    let origin = Instant::now();
    Arc::new(move || 1000.0 + origin.elapsed().as_secs_f64())
}

// ---------------------------------------------------------------------------
// Session
// ---------------------------------------------------------------------------

#[derive(Default)]
pub struct SessionOptions {
    pub simulate_mode: bool,
    pub probe_fn: Option<ProbeFn>,
    pub emit_fn: Option<EmitFn>,
    pub capture_factory: Option<CaptureFactory>,
    pub os_controller: Option<Win32SpatialController>,
    pub game_guard_detector: Option<GameGuardDetector>,
    pub monotonic_fn: Option<MonotonicFn>,
    pub initial_config: Option<VisionConfig>,
}

type PendingSnapshotRequest = (u32, u8, mpsc::Sender<Option<(String, u32, u32)>>);

struct Inner {
    config: VisionConfig,
    fsm: LunaxGestureFsm,
    status: VisionStatusSnapshot,
    controller: Win32SpatialController,
    detector: Option<GameGuardDetector>,
    running: bool,
    manual_gg_active: bool,
    manual_gg_reason: Option<String>,
    auto_gg_active: bool,
    auto_gg_reason: Option<String>,
    last_frame_ms: Option<i64>,
    pending_source_config: Option<VisionConfig>,
    pending_snapshots: Vec<PendingSnapshotRequest>,
    /// The `last_error` that came from the mouse, so that fixing it clears it.
    control_error: Option<String>,
}

impl Inner {
    fn set_control_error(&mut self, error: Option<String>) {
        if error.is_some() || (self.control_error.is_some() && self.status.last_error == self.control_error) {
            self.status.last_error.clone_from(&error);
        }
        self.control_error = error;
    }

    fn check_control(&mut self) {
        let error = if self.config.os_control_enabled { self.controller.check().err() } else { None };
        self.set_control_error(error);
    }

    fn sync_state(&mut self) {
        self.status.os_control_enabled = self.config.os_control_enabled;
        self.status.auto_game_guard = self.config.auto_game_guard;
        if !self.running {
            if self.status.state != "error" {
                self.status.state = "stopped".into();
            }
            self.status.fps = 0.0;
            self.status.hand_count = 0;
            return;
        }
        self.status.state = if self.status.muted {
            "muted"
        } else if self.status.game_guard_paused {
            "paused_game_guard"
        } else {
            "running"
        }
        .into();
    }

    fn recompute_game_guard(&mut self) -> bool {
        let prev_paused = self.status.game_guard_paused;
        let prev_reason = self.status.game_guard_reason.clone();
        let allowed = self.config.game_guard_enabled && !self.config.game_guard_override;
        let (active, reason) = if allowed && self.manual_gg_active {
            (true, self.manual_gg_reason.clone())
        } else if allowed && self.config.auto_game_guard && self.auto_gg_active {
            (true, self.auto_gg_reason.clone())
        } else {
            (false, None)
        };
        self.fsm.set_game_guard(active);
        self.status.game_guard_paused = active;
        self.status.game_guard_reason = if active { reason } else { None };
        if active {
            self.status.active_gesture = "none".into();
            self.status.pinch_frozen = false;
            self.controller.release_active_inputs();
        }
        self.sync_state();
        active != prev_paused || self.status.game_guard_reason != prev_reason
    }

    /// Applies one FSM step to status + OS controller; returns gesture event lines.
    fn apply_step(
        &mut self,
        result: &GestureStepResult,
        frame_ts: i64,
        face_box: Option<FaceGuardRegion>,
        fps: f64,
    ) -> Vec<String> {
        let muted = self.status.muted;
        let gg = self.status.game_guard_paused;
        self.controller.apply_step_result(result, &self.config, muted, gg);
        if let Some(error) = self.controller.take_error() {
            self.set_control_error(Some(error));
        }
        self.last_frame_ms = Some(frame_ts);
        self.status.fps = fps;
        self.status.hand_count = result.hand_count as i64;
        self.status.active_gesture = result.active_gesture.clone();
        self.status.pointer = result.pointer.clone();
        self.status.face_box = if muted { None } else { face_box };
        self.status.clutch_active = result.clutch_active;
        self.status.pinch_frozen = result.pinch_frozen;
        self.status.face_guard_suppressed = result.face_guard_suppressed;
        self.status.updated_at_ms = frame_ts;
        self.sync_state();
        let mut lines = Vec::with_capacity(result.events.len());
        for event in &result.events {
            self.status.last_event_at_ms = Some(event.timestamp_ms);
            lines.push(format_gesture_event(event));
        }
        lines
    }

    fn clear_live_fields(&mut self) {
        self.status.clutch_active = false;
        self.status.face_guard_suppressed = false;
        self.status.pinch_frozen = false;
        self.status.active_gesture = "none".into();
        self.status.pointer = None;
        self.status.face_box = None;
    }

    fn summary(&self) -> Summary {
        let s = &self.status;
        (
            s.state.clone(),
            s.hand_count,
            s.active_gesture.clone(),
            s.clutch_active,
            s.pinch_frozen,
            s.face_guard_suppressed,
            s.muted,
            s.game_guard_paused,
            s.game_guard_reason.clone(),
            s.os_control_enabled,
            s.auto_game_guard,
            s.face_box,
        )
    }
}

type Summary = (
    String,
    i64,
    String,
    bool,
    bool,
    bool,
    bool,
    bool,
    Option<String>,
    bool,
    bool,
    Option<FaceGuardRegion>,
);

struct Shared {
    inner: Mutex<Inner>,
    emit: Option<EmitFn>,
    monotonic: MonotonicFn,
}

impl Shared {
    fn lock(&self) -> MutexGuard<'_, Inner> {
        self.inner.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn emit_lines(&self, lines: &[String]) {
        if let Some(emit) = &self.emit {
            for line in lines {
                emit(line);
            }
        }
    }

    fn poll_auto_game_guard(&self, force: bool) -> bool {
        let mut g = self.lock();
        let inner = &mut *g;
        let auto_enabled = inner.detector.is_some()
            && inner.config.auto_game_guard
            && inner.config.game_guard_enabled
            && !inner.config.game_guard_override;
        if !auto_enabled {
            if inner.auto_gg_active || inner.auto_gg_reason.is_some() {
                inner.auto_gg_active = false;
                inner.auto_gg_reason = None;
                let changed = inner.recompute_game_guard();
                if changed {
                    inner.status.updated_at_ms = now_ms();
                }
                return changed;
            }
            return false;
        }
        let now = (self.monotonic)();
        let denylist = inner.config.game_guard_denylist.clone();
        let Some(detector) = inner.detector.as_mut() else { return false };
        let decision = detector.poll(now, &denylist, force);
        inner.auto_gg_active = decision.paused;
        inner.auto_gg_reason = if decision.paused { decision.reason } else { None };
        let changed = inner.recompute_game_guard();
        if changed {
            inner.status.updated_at_ms = now_ms();
        }
        changed
    }
}

struct Worker {
    stop: Arc<AtomicBool>,
    handle: JoinHandle<()>,
}

pub struct VisionSidecarSession {
    simulate_mode: bool,
    custom_probe: Option<ProbeFn>,
    capture_factory: Option<CaptureFactory>,
    shared: Arc<Shared>,
    worker: Option<Worker>,
}

impl VisionSidecarSession {
    pub fn new(opts: SessionOptions) -> Self {
        let config = opts.initial_config.unwrap_or_default();
        let controller = opts.os_controller.unwrap_or_else(|| {
            Win32SpatialController::new(ControllerOptions {
                dry_run: Some(opts.simulate_mode || !win32_control::SUPPORTED),
                ..Default::default()
            })
        });
        let detector = match opts.game_guard_detector {
            Some(d) => Some(d),
            None if opts.simulate_mode => None,
            None => Some(GameGuardDetector::system()),
        };
        let status = VisionStatusSnapshot {
            state: "stopped".into(),
            hand_mode: config.hand_mode.clone(),
            sidecar_connected: true,
            os_control_enabled: config.os_control_enabled,
            auto_game_guard: config.auto_game_guard,
            venv_path: None,
            updated_at_ms: now_ms(),
            ..Default::default()
        };
        let inner = Inner {
            fsm: LunaxGestureFsm::new(config.clone()),
            config,
            status,
            controller,
            detector,
            running: false,
            manual_gg_active: false,
            manual_gg_reason: None,
            auto_gg_active: false,
            auto_gg_reason: None,
            last_frame_ms: None,
            pending_source_config: None,
            pending_snapshots: Vec::new(),
            control_error: None,
        };
        Self {
            simulate_mode: opts.simulate_mode,
            custom_probe: opts.probe_fn,
            capture_factory: opts.capture_factory,
            shared: Arc::new(Shared {
                inner: Mutex::new(inner),
                emit: opts.emit_fn,
                monotonic: opts.monotonic_fn.unwrap_or_else(default_monotonic),
            }),
            worker: None,
        }
    }

    fn lock(&self) -> MutexGuard<'_, Inner> {
        self.shared.lock()
    }

    fn status_line(&self) -> String {
        format_status_event(&self.lock().status)
    }

    fn live_active(&self) -> bool {
        self.lock().running && self.worker.as_ref().is_some_and(|w| !w.handle.is_finished())
    }

    fn probe(&self, camera_index: i64) -> ProbeResult {
        match &self.custom_probe {
            Some(p) => p(camera_index),
            None => probe_environment(camera_index, true),
        }
    }

    fn stop_worker(&mut self) {
        let Some(worker) = self.worker.take() else { return };
        worker.stop.store(true, Ordering::SeqCst);
        let deadline = Instant::now() + WORKER_JOIN_TIMEOUT;
        while !worker.handle.is_finished() && Instant::now() < deadline {
            std::thread::sleep(Duration::from_millis(2));
        }
        if worker.handle.is_finished() {
            let _ = worker.handle.join();
        }
    }

    pub fn close(&mut self) {
        {
            let mut g = self.lock();
            g.running = false;
            g.controller.release_active_inputs();
        }
        self.stop_worker();
    }

    fn fail_start(&self, message: &str) -> Vec<String> {
        let mut g = self.lock();
        g.running = false;
        g.status.state = "error".into();
        g.status.fps = 0.0;
        g.status.hand_count = 0;
        g.clear_live_fields();
        g.status.last_error = Some(message.to_string());
        g.status.updated_at_ms = now_ms();
        vec![
            format_error_event("vision_backend_unavailable", message, false, Some(g.status.updated_at_ms)),
            format_status_event(&g.status),
        ]
    }

    fn start_live_capture(&mut self) -> Vec<String> {
        let spawn_worker = self.capture_factory.is_some() || self.shared.emit.is_some();
        let camera_index = self.lock().config.camera_index;

        if let Some(probe_fn) = self.custom_probe.clone() {
            let probe = probe_fn(camera_index);
            {
                let mut g = self.lock();
                g.status.camera_available = probe.camera_available;
                g.status.mediapipe_available = probe.mediapipe_available;
            }
            if !probe.ready() {
                return self.fail_start(probe.error.as_deref().unwrap_or(NOT_READY_ERROR));
            }
        } else if spawn_worker {
            let dep = probe_environment(camera_index, false);
            {
                let mut g = self.lock();
                g.status.camera_available = false;
                g.status.mediapipe_available = dep.mediapipe_available;
            }
            if !(dep.cv2_available && dep.mediapipe_available) {
                return self.fail_start(dep.error.as_deref().unwrap_or(NOT_READY_ERROR));
            }
        } else {
            let probe = probe_environment(camera_index, true);
            {
                let mut g = self.lock();
                g.status.camera_available = probe.camera_available;
                g.status.mediapipe_available = probe.mediapipe_available;
            }
            if !probe.ready() {
                return self.fail_start(probe.error.as_deref().unwrap_or(NOT_READY_ERROR));
            }
        }

        if !spawn_worker {
            let mut g = self.lock();
            g.running = true;
            g.status.last_error = None;
            g.status.fps = 0.0;
            g.sync_state();
            g.status.updated_at_ms = now_ms();
            return vec![format_status_event(&g.status)];
        }

        let factory = self.capture_factory.clone().unwrap_or_else(default_capture_factory);
        let config = self.lock().config.clone();
        let (open_tx, open_rx) = mpsc::channel::<Result<(), String>>();
        let (go_tx, go_rx) = mpsc::channel::<bool>();
        let stop = Arc::new(AtomicBool::new(false));
        let shared = Arc::clone(&self.shared);
        let stop_thread = Arc::clone(&stop);
        let spawned = std::thread::Builder::new().name("lunax-vision-capture".into()).spawn(move || {
            let mut source = match factory(&config) {
                Ok(s) => s,
                Err(e) => {
                    let _ = open_tx.send(Err(e));
                    return;
                }
            };
            let _ = open_tx.send(Ok(()));
            if go_rx.recv() == Ok(true) {
                capture_loop(&shared, source.as_mut(), &stop_thread);
            }
            source.close();
        });
        let handle = match spawned {
            Ok(h) => h,
            Err(e) => {
                self.lock().status.camera_available = false;
                return self.fail_start(&e.to_string());
            }
        };
        let opened = open_rx.recv().unwrap_or_else(|_| Err(String::new()));
        if let Err(msg) = opened {
            let _ = handle.join();
            self.lock().status.camera_available = false;
            let msg = if msg.trim().is_empty() {
                format!("Kamera cihazı açılamadı (cameraIndex={camera_index}).")
            } else {
                msg
            };
            return self.fail_start(&msg);
        }

        {
            let mut g = self.lock();
            g.running = true;
            g.status.camera_available = true;
            g.status.mediapipe_available = true;
            g.status.last_error = None;
            g.check_control();
            g.status.fps = 0.0;
            g.sync_state();
            g.status.updated_at_ms = now_ms();
        }
        self.shared.poll_auto_game_guard(true);
        let line = self.status_line();
        self.worker = Some(Worker { stop, handle });
        let _ = go_tx.send(true);
        vec![line]
    }

    pub fn handle_line(&mut self, line: &str) -> Vec<String> {
        let line = line.trim_start_matches('\u{feff}');
        if line.trim().is_empty() {
            return Vec::new();
        }
        let cmd = match parse_command_line(line) {
            Ok(c) => c,
            Err(exc) => {
                return vec![format_error_event("invalid_command", &format!("Geçersiz NDJSON komutu: {exc}"), true, None)];
            }
        };
        let cmd_type = cmd.get("type").map(py_str).unwrap_or_default();
        match cmd_type.as_str() {
            "ping" => self.handle_ping(&cmd),
            "config" => self.handle_config(&cmd),
            "start" => self.handle_start(&cmd),
            "stop" => self.handle_stop(),
            "mute" => self.handle_mute(&cmd),
            "game_guard" => self.handle_game_guard(&cmd),
            "frame" => self.handle_frame(&cmd),
            "snapshot" => self.handle_snapshot(&cmd),
            other => vec![format_error_event(
                "invalid_command",
                &format!("Geçersiz NDJSON komutu: bilinmeyen komut türü '{other}'"),
                true,
                None,
            )],
        }
    }

    fn req_id(cmd: &Map<String, Value>) -> Option<String> {
        cmd.get("id").filter(|v| !v.is_null()).map(py_str)
    }

    fn handle_ping(&mut self, cmd: &Map<String, Value>) -> Vec<String> {
        let req_id = Self::req_id(cmd);
        if self.live_active() {
            let mut g = self.lock();
            g.status.updated_at_ms = now_ms();
            return vec![format_pong_event(
                req_id.as_deref(),
                None,
                Some(g.status.camera_available),
                Some(g.status.mediapipe_available),
                g.status.venv_path.as_deref(),
            )];
        }
        let camera_index = self.lock().config.camera_index;
        let probe = if self.simulate_mode {
            ProbeResult::unavailable(camera_index, None)
        } else {
            self.probe(camera_index)
        };
        let mut g = self.lock();
        g.status.camera_available = probe.camera_available;
        g.status.mediapipe_available = probe.mediapipe_available;
        if probe.venv_path.is_some() {
            g.status.venv_path = probe.venv_path.clone();
        }
        g.status.updated_at_ms = now_ms();
        vec![format_pong_event(
            req_id.as_deref(),
            None,
            Some(probe.camera_available),
            Some(probe.mediapipe_available),
            g.status.venv_path.as_deref(),
        )]
    }

    fn handle_config(&mut self, cmd: &Map<String, Value>) -> Vec<String> {
        let Some(Value::Object(raw)) = cmd.get("config") else {
            return vec![format_error_event(
                "invalid_config",
                "'config' komutu bir JSON nesnesi gerektirir.",
                true,
                None,
            )];
        };
        let (restart, should_poll) = {
            let mut g = self.lock();
            let inner = &mut *g;
            let prev_index = inner.config.camera_index;
            let next = match VisionConfig::from_json(raw, Some(&inner.config)) {
                Ok(c) => c,
                Err(exc) => {
                    return vec![format_error_event(
                        "invalid_config",
                        &format!("Yapılandırma doğrulanamadı: {exc}"),
                        true,
                        None,
                    )];
                }
            };
            inner.fsm.update_config(next.clone());
            inner.status.hand_mode = next.hand_mode.clone();
            inner.status.os_control_enabled = next.os_control_enabled;
            inner.status.auto_game_guard = next.auto_game_guard;
            if !next.os_control_enabled {
                inner.controller.release_active_inputs();
            }
            if let Some(d) = inner.detector.as_mut() {
                d.reset();
            }
            inner.config = next.clone();
            inner.check_control();
            inner.recompute_game_guard();
            inner.status.updated_at_ms = now_ms();
            inner.pending_source_config = Some(next.clone());
            let worker_exists = self.worker.is_some();
            let restart =
                !self.simulate_mode && inner.running && worker_exists && next.camera_index != prev_index;
            (restart, inner.running && inner.detector.is_some())
        };
        if should_poll && !restart {
            self.shared.poll_auto_game_guard(true);
        }
        if restart {
            self.stop_worker();
            return self.start_live_capture();
        }
        vec![self.status_line()]
    }

    fn handle_start(&mut self, cmd: &Map<String, Value>) -> Vec<String> {
        if let Some(Value::Object(raw)) = cmd.get("config") {
            let mut g = self.lock();
            match VisionConfig::from_json(raw, Some(&g.config)) {
                Ok(c) => {
                    g.fsm.update_config(c.clone());
                    g.status.hand_mode = c.hand_mode.clone();
                    g.pending_source_config = Some(c.clone());
                    g.config = c;
                }
                Err(exc) => {
                    let msg = format!("Başlatma yapılandırması geçersiz: {exc}");
                    g.status.state = "error".into();
                    g.status.fps = 0.0;
                    g.status.last_error = Some(msg.clone());
                    g.status.updated_at_ms = now_ms();
                    return vec![
                        format_error_event("invalid_config", &msg, false, None),
                        format_status_event(&g.status),
                    ];
                }
            }
        }
        if self.simulate_mode {
            let has_detector = {
                let mut g = self.lock();
                g.running = true;
                g.status.last_error = None;
                g.status.camera_available = false;
                g.status.mediapipe_available = false;
                g.status.fps = 0.0;
                g.sync_state();
                g.status.updated_at_ms = now_ms();
                g.detector.is_some()
            };
            if has_detector {
                self.shared.poll_auto_game_guard(true);
            }
            return vec![self.status_line()];
        }
        if self.live_active() {
            return vec![self.status_line()];
        }
        self.stop_worker();
        self.start_live_capture()
    }

    fn handle_stop(&mut self) -> Vec<String> {
        {
            let mut g = self.lock();
            g.running = false;
            g.controller.release_active_inputs();
        }
        self.stop_worker();
        let mut g = self.lock();
        g.last_frame_ms = None;
        g.fsm.reset();
        g.status.state = "stopped".into();
        g.status.fps = 0.0;
        g.status.hand_count = 0;
        g.clear_live_fields();
        g.status.updated_at_ms = now_ms();
        vec![format_status_event(&g.status)]
    }

    fn handle_mute(&mut self, cmd: &Map<String, Value>) -> Vec<String> {
        let muted = cmd.get("muted").is_some_and(truthy);
        let mut g = self.lock();
        g.fsm.set_muted(muted);
        g.status.muted = muted;
        if muted {
            g.status.active_gesture = "none".into();
            g.status.pinch_frozen = false;
            g.status.face_box = None;
            g.controller.release_active_inputs();
        }
        g.sync_state();
        g.status.updated_at_ms = now_ms();
        vec![format_status_event(&g.status)]
    }

    fn handle_snapshot(&mut self, cmd: &Map<String, Value>) -> Vec<String> {
        let req_id = Self::req_id(cmd);
        let max_w = cmd
            .get("maxWidth")
            .and_then(|v| py_int(v).ok())
            .and_then(|v| u32::try_from(v).ok())
            .unwrap_or(1280)
            .clamp(64, 3840);
        let quality = cmd
            .get("quality")
            .and_then(|v| py_int(v).ok())
            .and_then(|v| u8::try_from(v).ok())
            .unwrap_or(82)
            .clamp(10, 100);

        let (muted, camera_index) = {
            let g = self.lock();
            (g.status.muted, g.config.camera_index)
        };
        if muted {
            return vec![format_error_event(
                "vision_muted",
                "Kamera gizlilik modu (mute) etkinken görüntü alınamaz.",
                true,
                Some(now_ms()),
            )];
        }

        if self.live_active() {
            let (tx, rx) = mpsc::channel();
            self.lock().pending_snapshots.push((max_w, quality, tx));
            if let Ok(Some((b64, w, h))) = rx.recv_timeout(Duration::from_millis(1500)) {
                return vec![format_snapshot_event(req_id.as_deref(), &b64, w, h, Some(now_ms()))];
            }
            return vec![format_error_event(
                "snapshot_failed",
                "Aktif kamera akışından temiz görüntü karesi alınamadı.",
                true,
                Some(now_ms()),
            )];
        }

        if self.simulate_mode {
            let synthetic = tracker::RgbImage {
                width: 640,
                height: 480,
                data: vec![110; 640 * 480 * 3],
            };
            if let Some((b64, w, h)) = camera::render_clean_jpeg(&synthetic, max_w, quality) {
                return vec![format_snapshot_event(req_id.as_deref(), &b64, w, h, Some(now_ms()))];
            }
            return vec![format_error_event(
                "snapshot_failed",
                "Simülasyon görüntüsü oluşturulamadı.",
                true,
                Some(now_ms()),
            )];
        }

        match camera::capture_single_clean_snapshot(camera_index, max_w, quality) {
            Ok((b64, w, h)) => {
                vec![format_snapshot_event(req_id.as_deref(), &b64, w, h, Some(now_ms()))]
            }
            Err(msg) => vec![format_error_event("snapshot_failed", &msg, true, Some(now_ms()))],
        }
    }

    fn handle_game_guard(&mut self, cmd: &Map<String, Value>) -> Vec<String> {
        let active = cmd.get("active").is_some_and(truthy);
        let reason = cmd.get("reason").filter(|v| !v.is_null());
        let mut g = self.lock();
        g.manual_gg_active = active;
        g.manual_gg_reason = if active { reason.map(py_str) } else { None };
        g.recompute_game_guard();
        g.status.updated_at_ms = now_ms();
        vec![format_status_event(&g.status)]
    }

    fn handle_frame(&mut self, cmd: &Map<String, Value>) -> Vec<String> {
        if !self.simulate_mode {
            return vec![format_error_event(
                "simulation_disabled",
                "'frame' enjeksiyonu yalnızca --simulate-stdin modunda etkindir.",
                true,
                None,
            )];
        }
        let Some(Value::Object(raw)) = cmd.get("frame") else {
            return vec![format_error_event(
                "invalid_frame",
                "'frame' komutu geçerli bir HandFrameInput nesnesi gerektirir.",
                true,
                None,
            )];
        };
        let frame = match HandFrameInput::from_json(raw) {
            Ok(f) => f,
            Err(exc) => {
                return vec![format_error_event(
                    "invalid_frame",
                    &format!("Geçersiz HandFrameInput verisi: {exc}"),
                    true,
                    None,
                )];
            }
        };
        if self.lock().detector.is_some() {
            self.shared.poll_auto_game_guard(false);
        }
        let mut g = self.lock();
        let inner = &mut *g;
        let result = inner.fsm.step(&frame);
        let fps = match inner.last_frame_ms {
            Some(last) if frame.timestamp_ms > last => {
                let dt = (frame.timestamp_ms - last) as f64 / 1000.0;
                round1((1.0 / dt).min(120.0))
            }
            _ => inner.status.fps,
        };
        let mut out = inner.apply_step(&result, frame.timestamp_ms, frame.face_box, fps);
        out.push(format_status_event(&inner.status));
        out
    }

    #[cfg(test)]
    fn with_inner<R>(&self, f: impl FnOnce(&mut Inner) -> R) -> R {
        f(&mut self.lock())
    }
}

impl Drop for VisionSidecarSession {
    fn drop(&mut self) {
        self.close();
    }
}

type PreviewQueue = mpsc::SyncSender<(i64, camera::PreviewJob)>;

fn capture_loop(shared: &Shared, source: &mut dyn FrameSource, stop: &AtomicBool) {
    std::thread::scope(|scope| {
        let (previews, queue) = mpsc::sync_channel::<(i64, camera::PreviewJob)>(1);
        scope.spawn(move || {
            for (ts, draw) in queue {
                if let Some((b64, w, h)) = draw()
                    && !shared.lock().status.muted
                {
                    shared.emit_lines(&[format_frame_event(&b64, w, h, Some(ts))]);
                }
            }
        });
        run_capture(shared, source, stop, previews);
    });
}

fn run_capture(shared: &Shared, source: &mut dyn FrameSource, stop: &AtomicBool, previews: PreviewQueue) {
    let mut fps_samples: VecDeque<Instant> = VecDeque::with_capacity(30);
    let mut last_status_emit: Option<Instant> = None;
    let mut last_preview_emit: Option<Instant> = None;
    let mut prev_summary: Option<Summary> = None;

    let failure: Option<String> = loop {
        if stop.load(Ordering::SeqCst) {
            break None;
        }
        let loop_start = Instant::now();
        if let Some(cfg) = shared.lock().pending_source_config.take() {
            source.update_config(&cfg);
        }
        let guard_changed = shared.poll_auto_game_guard(false);
        let frame = match source.read_frame() {
            Ok(f) => f,
            Err(e) => break Some(e),
        };
        if stop.load(Ordering::SeqCst) {
            break None;
        }
        let Some(frame) = frame else {
            if guard_changed {
                let line = {
                    let g = shared.lock();
                    if !stop.load(Ordering::SeqCst) && g.running {
                        last_status_emit = Some(Instant::now());
                        prev_summary = None;
                        Some(format_status_event(&g.status))
                    } else {
                        None
                    }
                };
                if let Some(line) = line {
                    shared.emit_lines(&[line]);
                }
            }
            std::thread::sleep(Duration::from_millis(5));
            continue;
        };

        let now = Instant::now();
        if fps_samples.len() == 30 {
            fps_samples.pop_front();
        }
        fps_samples.push_back(now);
        let measured_fps = match (fps_samples.front(), fps_samples.back()) {
            (Some(first), Some(last)) if fps_samples.len() >= 2 => {
                let elapsed = last.duration_since(*first).as_secs_f64();
                if elapsed > 0.0 { round1(((fps_samples.len() - 1) as f64 / elapsed).min(120.0)) } else { 0.0 }
            }
            _ => 0.0,
        };

        let (lines, target_fps, emit_preview, mirror_x, pending_snapshots) = {
            let mut g = shared.lock();
            if stop.load(Ordering::SeqCst) || !g.running {
                break None;
            }
            let inner = &mut *g;
            let result = inner.fsm.step(&frame);
            let mut lines = inner.apply_step(&result, frame.timestamp_ms, frame.face_box, measured_fps);
            let summary = inner.summary();
            let due = last_status_emit.is_none_or(|t| now.duration_since(t) >= STATUS_EMIT_INTERVAL);
            if guard_changed || !result.events.is_empty() || prev_summary.as_ref() != Some(&summary) || due {
                lines.push(format_status_event(&inner.status));
                prev_summary = Some(summary);
                last_status_emit = Some(now);
            }
            let emit_preview = !inner.status.muted
                && last_preview_emit.is_none_or(|t| now.duration_since(t) >= PREVIEW_EMIT_INTERVAL);
            let pending_snapshots = std::mem::take(&mut inner.pending_snapshots);
            (lines, inner.config.target_fps.max(1), emit_preview, inner.config.mirror_x, pending_snapshots)
        };

        for (snap_w, snap_q, snap_tx) in pending_snapshots {
            let _ = snap_tx.send(source.render_snapshot(snap_w, snap_q));
        }

        if emit_preview
            && let Some(draw) = source.preview(&frame, mirror_x)
            && previews.try_send((frame.timestamp_ms, draw)).is_ok()
        {
            last_preview_emit = Some(now);
        }
        if !lines.is_empty() {
            shared.emit_lines(&lines);
        }
        let budget = Duration::from_secs_f64(1.0 / target_fps as f64);
        let spent = loop_start.elapsed();
        if budget > spent + Duration::from_millis(1) {
            let mut remaining = budget - spent;
            // Sleep in small slices so stop requests are honoured promptly.
            while remaining > Duration::ZERO && !stop.load(Ordering::SeqCst) {
                let slice = remaining.min(Duration::from_millis(10));
                std::thread::sleep(slice);
                remaining = remaining.saturating_sub(slice);
            }
        }
    };

    let Some(err) = failure else { return };
    let lines = {
        let mut g = shared.lock();
        if stop.load(Ordering::SeqCst) {
            return;
        }
        g.running = false;
        g.last_frame_ms = None;
        g.fsm.reset();
        g.controller.release_active_inputs();
        g.status.state = "error".into();
        g.status.fps = 0.0;
        g.status.hand_count = 0;
        g.status.camera_available = false;
        g.clear_live_fields();
        let msg = if err.trim().is_empty() {
            "Kamera yakalama döngüsü beklenmedik şekilde sonlandı.".to_string()
        } else {
            err
        };
        g.status.last_error = Some(msg.clone());
        g.status.updated_at_ms = now_ms();
        vec![
            format_error_event("camera_lost", &msg, false, Some(g.status.updated_at_ms)),
            format_status_event(&g.status),
        ]
    };
    shared.emit_lines(&lines);
}

// ---------------------------------------------------------------------------
// stdio + CLI
// ---------------------------------------------------------------------------

fn run_stdio_loop(simulate: bool, camera_index: i64) {
    let stdout = Arc::new(Mutex::new(std::io::stdout()));
    let writer: EmitFn = {
        let out = Arc::clone(&stdout);
        Arc::new(move |line: &str| {
            let mut o = out.lock().unwrap_or_else(|e| e.into_inner());
            let _ = writeln!(o, "{line}");
            let _ = o.flush();
        })
    };
    let config = VisionConfig { camera_index, ..Default::default() };
    let mut session = VisionSidecarSession::new(SessionOptions {
        simulate_mode: simulate,
        emit_fn: if simulate { None } else { Some(Arc::clone(&writer)) },
        initial_config: Some(config),
        ..Default::default()
    });
    let stdin = std::io::stdin();
    for line in stdin.lock().lines() {
        let Ok(line) = line else { break };
        for out in session.handle_line(&line) {
            writer(&out);
        }
    }
    session.close();
}

#[derive(Debug, Default, PartialEq)]
struct CliArgs {
    probe: bool,
    snapshot: bool,
    camera_index: i64,
    max_width: Option<u32>,
    quality: Option<u8>,
    no_camera_check: bool,
    simulate_stdin: bool,
}

fn parse_args(args: &[String]) -> Result<CliArgs, String> {
    let mut out = CliArgs::default();
    let mut it = args.iter();
    while let Some(arg) = it.next() {
        match arg.as_str() {
            "--probe" => out.probe = true,
            "--snapshot" => out.snapshot = true,
            "--no-camera-check" => out.no_camera_check = true,
            "--simulate-stdin" => out.simulate_stdin = true,
            "--camera-index" => {
                let v = it.next().ok_or("--camera-index bir değer gerektirir")?;
                out.camera_index = v.trim().parse().map_err(|_| format!("geçersiz --camera-index: {v}"))?;
            }
            "--max-width" => {
                let v = it.next().ok_or("--max-width bir değer gerektirir")?;
                out.max_width = Some(v.trim().parse().map_err(|_| format!("geçersiz --max-width: {v}"))?);
            }
            "--quality" => {
                let v = it.next().ok_or("--quality bir değer gerektirir")?;
                out.quality = Some(v.trim().parse().map_err(|_| format!("geçersiz --quality: {v}"))?);
            }
            other => {
                if let Some(v) = other.strip_prefix("--camera-index=") {
                    out.camera_index = v.trim().parse().map_err(|_| format!("geçersiz --camera-index: {v}"))?;
                } else if let Some(v) = other.strip_prefix("--max-width=") {
                    out.max_width = Some(v.trim().parse().map_err(|_| format!("geçersiz --max-width: {v}"))?);
                } else if let Some(v) = other.strip_prefix("--quality=") {
                    out.quality = Some(v.trim().parse().map_err(|_| format!("geçersiz --quality: {v}"))?);
                } else {
                    return Err(format!("bilinmeyen argüman: {other}"));
                }
            }
        }
    }
    Ok(out)
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let cli = match parse_args(&args) {
        Ok(c) => c,
        Err(e) => {
            eprintln!("lunax-vision: {e}");
            eprintln!("usage: lunax-vision [--probe] [--snapshot] [--camera-index N] [--max-width W] [--quality Q] [--no-camera-check] [--simulate-stdin]");
            std::process::exit(2);
        }
    };
    if cli.probe {
        let probe = probe_environment(cli.camera_index, !cli.no_camera_check);
        println!("{}", dumps(&probe.to_json()));
        return;
    }
    if cli.snapshot {
        let max_w = cli.max_width.unwrap_or(1280).clamp(64, 3840);
        let quality = cli.quality.unwrap_or(82).clamp(10, 100);
        match camera::capture_single_clean_snapshot(cli.camera_index, max_w, quality) {
            Ok((b64, w, h)) => {
                println!("{}", format_snapshot_event(None, &b64, w, h, Some(now_ms())));
            }
            Err(msg) => {
                println!("{}", format_error_event("snapshot_failed", &msg, false, Some(now_ms())));
                std::process::exit(1);
            }
        }
        return;
    }
    run_stdio_loop(cli.simulate_stdin, cli.camera_index);
}

// ---------------------------------------------------------------------------
// Tests (ports of services/vision-v2 runner tests)
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;
    use crate::filters::test_support::{HandSpec, make_hand_landmarks};
    use crate::game_guard::{ForegroundWindowInfo, Rect};
    use crate::protocol::TrackedHandInput;
    use crate::win32_control::ScreenRect;
    use std::sync::atomic::AtomicUsize;

    fn parse(lines: &[String]) -> Vec<Value> {
        lines.iter().map(|l| serde_json::from_str::<Value>(l).expect("valid json line")).collect()
    }

    fn hand(spec: HandSpec) -> TrackedHandInput {
        TrackedHandInput { handedness: "right".into(), landmarks: make_hand_landmarks(spec), confidence: 0.95 }
    }

    fn aim() -> HandSpec {
        HandSpec::new().fingers(true, false, false, false)
    }

    fn pinch(norm: f64) -> HandSpec {
        HandSpec { pinch_norm: Some(norm), ..aim() }
    }

    fn landmarks_json(spec: HandSpec) -> Value {
        Value::Array(make_hand_landmarks(spec).iter().map(|p| json!({"x": p.x, "y": p.y, "z": p.z})).collect())
    }

    fn frame_cmd(ts: i64, spec: HandSpec) -> String {
        json!({"type": "frame", "frame": {"timestampMs": ts, "hands": [{"handedness": "right", "landmarks": landmarks_json(spec)}]}})
            .to_string()
    }

    fn dry_controller() -> Win32SpatialController {
        Win32SpatialController::dry(ControllerOptions {
            screen_bounds: Some(ScreenRect { left: 0, top: 0, right: 1920, bottom: 1080 }),
            ..Default::default()
        })
    }

    fn ok_probe(counter: Arc<AtomicUsize>) -> ProbeFn {
        Arc::new(move |idx| {
            counter.fetch_add(1, Ordering::SeqCst);
            ProbeResult {
                cv2_available: true,
                mediapipe_available: true,
                camera_available: true,
                camera_index: idx,
                error: None,
                venv_path: None,
            }
        })
    }

    #[derive(Clone)]
    struct Collector(Arc<Mutex<Vec<Value>>>);

    impl Collector {
        fn new() -> Self {
            Self(Arc::new(Mutex::new(Vec::new())))
        }
        fn emit_fn(&self) -> EmitFn {
            let inner = Arc::clone(&self.0);
            Arc::new(move |line: &str| inner.lock().unwrap().push(serde_json::from_str(line).unwrap()))
        }
        fn snapshot(&self) -> Vec<Value> {
            self.0.lock().unwrap().clone()
        }
        fn wait_for(&self, timeout: Duration, pred: impl Fn(&[Value]) -> bool) -> bool {
            let deadline = Instant::now() + timeout;
            while Instant::now() < deadline {
                if pred(&self.snapshot()) {
                    return true;
                }
                std::thread::sleep(Duration::from_millis(5));
            }
            pred(&self.snapshot())
        }
    }

    struct FakeSource {
        frames: VecDeque<HandFrameInput>,
        closed: Arc<AtomicBool>,
        fail: Option<String>,
    }

    impl FrameSource for FakeSource {
        fn read_frame(&mut self) -> Result<Option<HandFrameInput>, String> {
            if let Some(msg) = &self.fail {
                return Err(msg.clone());
            }
            if let Some(f) = self.frames.pop_front() {
                std::thread::sleep(Duration::from_millis(15));
                return Ok(Some(f));
            }
            std::thread::sleep(Duration::from_millis(10));
            Ok(None)
        }
        fn close(&mut self) {
            self.closed.store(true, Ordering::SeqCst);
        }
    }

    fn live_frame(ts: i64, spec: HandSpec) -> HandFrameInput {
        HandFrameInput { timestamp_ms: ts, hands: vec![hand(spec)], ..Default::default() }
    }

    #[test]
    fn honest_unavailable_error_with_zero_fake_fps() {
        let mut session = VisionSidecarSession::new(SessionOptions {
            probe_fn: Some(Arc::new(|idx| {
                ProbeResult::unavailable(idx, Some("Kamera veya MediaPipe mevcut değil.".into()))
            })),
            os_controller: Some(dry_controller()),
            ..Default::default()
        });
        let msgs = parse(&session.handle_line(r#"{"type":"start"}"#));
        let types: Vec<&str> = msgs.iter().map(|m| m["type"].as_str().unwrap()).collect();
        assert_eq!(types, ["error", "status"]);
        assert_eq!(msgs[0]["recoverable"], json!(false));
        assert_eq!(msgs[1]["snapshot"]["state"], "error");
        assert_eq!(msgs[1]["snapshot"]["fps"], json!(0.0));
        assert_eq!(msgs[1]["snapshot"]["cameraAvailable"], json!(false));
    }

    #[test]
    fn simulate_sequence_matches_python_cli() {
        let mut session = VisionSidecarSession::new(SessionOptions { simulate_mode: true, ..Default::default() });
        let input = [
            json!({"type": "ping", "id": "p-1"}).to_string(),
            json!({"type": "config", "config": {"handMode": "single_hand", "mirrorX": false}}).to_string(),
            json!({"type": "start"}).to_string(),
            frame_cmd(1000, aim()),
            frame_cmd(1040, pinch(0.22)),
            frame_cmd(1090, pinch(0.65)),
            json!({"type": "mute", "muted": true}).to_string(),
            json!({"type": "stop"}).to_string(),
            "{broken-json".to_string(),
        ];
        let mut events = Vec::new();
        for line in &input {
            events.extend(parse(&session.handle_line(line)));
        }
        let types: Vec<&str> = events.iter().map(|e| e["type"].as_str().unwrap()).collect();
        assert!(types.contains(&"pong"));
        assert!(types.contains(&"gesture"));
        assert!(types.contains(&"error"));
        let pong = events.iter().find(|e| e["type"] == "pong").unwrap();
        assert_eq!(pong["id"], "p-1");
        assert_eq!(pong["cameraAvailable"], json!(false));
        let gestures: Vec<&Value> = events.iter().filter(|e| e["type"] == "gesture").map(|e| &e["event"]).collect();
        assert_eq!(gestures[0]["gesture"], "pinch_click");
        assert_eq!(gestures[0]["phase"], "trigger");
        let states: Vec<&str> = events
            .iter()
            .filter(|e| e["type"] == "status")
            .map(|e| e["snapshot"]["state"].as_str().unwrap())
            .collect();
        assert!(states.contains(&"running"));
        assert!(states.contains(&"muted"));
        assert_eq!(*states.last().unwrap(), "stopped");
        let err = events.iter().rev().find(|e| e["type"] == "error").unwrap();
        assert_eq!(err["code"], "invalid_command");
        assert_eq!(err["recoverable"], json!(true));
    }

    #[test]
    fn live_capture_loop_emits_gestures_real_fps_and_closes_cleanly() {
        let closed = Arc::new(AtomicBool::new(false));
        let probe_calls = Arc::new(AtomicUsize::new(0));
        let collector = Collector::new();
        let factory: CaptureFactory = {
            let closed = Arc::clone(&closed);
            Arc::new(move |_cfg: &VisionConfig| {
                Ok(Box::new(FakeSource {
                    frames: VecDeque::from(vec![
                        live_frame(1000, aim()),
                        live_frame(1030, pinch(0.22)),
                        live_frame(1060, pinch(0.65)),
                    ]),
                    closed: Arc::clone(&closed),
                    fail: None,
                }) as Box<dyn FrameSource>)
            })
        };
        let mut session = VisionSidecarSession::new(SessionOptions {
            probe_fn: Some(ok_probe(Arc::clone(&probe_calls))),
            emit_fn: Some(collector.emit_fn()),
            capture_factory: Some(factory),
            os_controller: Some(dry_controller()),
            game_guard_detector: Some(GameGuardDetector::new(None, 1.0, Some(Box::new(|| None)), Some(Box::new(Vec::new)))),
            ..Default::default()
        });
        session.handle_line(&json!({"type": "config", "config": {"handMode": "single_hand", "mirrorX": false}}).to_string());
        let start = parse(&session.handle_line(r#"{"type":"start"}"#));
        assert_eq!(start[0]["type"], "status");
        assert_eq!(start[0]["snapshot"]["state"], "running");
        assert_eq!(start[0]["snapshot"]["fps"], json!(0.0));

        assert!(
            collector.wait_for(Duration::from_secs(3), |evs| evs.iter().any(|e| e["type"] == "gesture")),
            "Expected live pinch_click gesture"
        );

        let before = probe_calls.load(Ordering::SeqCst);
        let pong = parse(&session.handle_line(r#"{"type":"ping","id":"live-1"}"#));
        assert_eq!(pong[0]["type"], "pong");
        assert_eq!(pong[0]["id"], "live-1");
        assert_eq!(pong[0]["cameraAvailable"], json!(true));
        assert_eq!(probe_calls.load(Ordering::SeqCst), before);

        let emitted = collector.snapshot();
        assert!(emitted.iter().any(|e| e["type"] == "gesture" && e["event"]["gesture"] == "pinch_click"));
        assert!(
            emitted.iter().any(|e| e["type"] == "status" && e["snapshot"]["fps"].as_f64().unwrap() > 0.0),
            "Expected real measured FPS > 0 from live frames"
        );

        let stop = parse(&session.handle_line(r#"{"type":"stop"}"#));
        assert_eq!(stop[0]["snapshot"]["state"], "stopped");
        assert_eq!(stop[0]["snapshot"]["fps"], json!(0.0));
        assert!(closed.load(Ordering::SeqCst));
        session.close();
    }

    #[test]
    fn live_capture_reports_honest_zero_fps_error_on_camera_disconnect() {
        let closed = Arc::new(AtomicBool::new(false));
        let collector = Collector::new();
        let factory: CaptureFactory = {
            let closed = Arc::clone(&closed);
            Arc::new(move |_cfg: &VisionConfig| {
                Ok(Box::new(FakeSource {
                    frames: VecDeque::new(),
                    closed: Arc::clone(&closed),
                    fail: Some("Kamera bağlantısı kesildi.".into()),
                }) as Box<dyn FrameSource>)
            })
        };
        let mut session = VisionSidecarSession::new(SessionOptions {
            probe_fn: Some(ok_probe(Arc::new(AtomicUsize::new(0)))),
            emit_fn: Some(collector.emit_fn()),
            capture_factory: Some(factory),
            os_controller: Some(dry_controller()),
            game_guard_detector: Some(GameGuardDetector::new(None, 1.0, Some(Box::new(|| None)), Some(Box::new(Vec::new)))),
            ..Default::default()
        });
        let start = parse(&session.handle_line(r#"{"type":"start"}"#));
        assert_eq!(start[0]["snapshot"]["state"], "running");
        assert!(collector.wait_for(Duration::from_secs(3), |evs| evs.iter().any(|e| e["type"] == "error")));
        assert!(collector.wait_for(Duration::from_secs(3), |_| closed.load(Ordering::SeqCst)));
        let emitted = collector.snapshot();
        let err = emitted.iter().find(|e| e["type"] == "error").unwrap();
        assert_eq!(err["code"], "camera_lost");
        assert_eq!(err["recoverable"], json!(false));
        assert_eq!(err["message"], "Kamera bağlantısı kesildi.");
        let last_status = emitted.iter().rev().find(|e| e["type"] == "status").unwrap();
        assert_eq!(last_status["snapshot"]["state"], "error");
        assert_eq!(last_status["snapshot"]["fps"], json!(0.0));
        assert_eq!(last_status["snapshot"]["cameraAvailable"], json!(false));
        assert!(closed.load(Ordering::SeqCst));
        session.close();
    }

    #[test]
    fn capture_factory_failure_is_reported_honestly() {
        let collector = Collector::new();
        let mut session = VisionSidecarSession::new(SessionOptions {
            probe_fn: Some(ok_probe(Arc::new(AtomicUsize::new(0)))),
            emit_fn: Some(collector.emit_fn()),
            capture_factory: Some(Arc::new(|cfg: &VisionConfig| {
                Err(format!("Kamera cihazı açılamadı (cameraIndex={}).", cfg.camera_index))
            })),
            os_controller: Some(dry_controller()),
            game_guard_detector: Some(GameGuardDetector::new(None, 1.0, Some(Box::new(|| None)), Some(Box::new(Vec::new)))),
            ..Default::default()
        });
        let out = parse(&session.handle_line(r#"{"type":"start"}"#));
        assert_eq!(out[0]["type"], "error");
        assert_eq!(out[0]["code"], "vision_backend_unavailable");
        assert_eq!(out[1]["snapshot"]["state"], "error");
        assert_eq!(out[1]["snapshot"]["cameraAvailable"], json!(false));
    }

    #[test]
    fn malformed_config_and_frame_are_recoverable_errors() {
        let mut session = VisionSidecarSession::new(SessionOptions { simulate_mode: true, ..Default::default() });
        let cfg = parse(&session.handle_line(r#"{"type":"config","config":{"cameraIndex":-1,"targetFps":0}}"#));
        assert_eq!(cfg[0]["type"], "error");
        assert_eq!(cfg[0]["code"], "invalid_config");
        assert_eq!(cfg[0]["recoverable"], json!(true));
        let frame = parse(
            &session.handle_line(r#"{"type":"frame","frame":{"timestampMs":"not-a-number","faceBox":{"x1":"bad"}}}"#),
        );
        assert_eq!(frame[0]["type"], "error");
        assert_eq!(frame[0]["code"], "invalid_frame");
        assert_eq!(frame[0]["recoverable"], json!(true));
        let not_obj = parse(&session.handle_line(r#"{"type":"config","config":5}"#));
        assert_eq!(not_obj[0]["code"], "invalid_config");
    }

    #[test]
    fn frame_injection_is_rejected_outside_simulate_mode() {
        let mut session = VisionSidecarSession::new(SessionOptions {
            os_controller: Some(dry_controller()),
            game_guard_detector: Some(GameGuardDetector::new(None, 1.0, Some(Box::new(|| None)), Some(Box::new(Vec::new)))),
            ..Default::default()
        });
        let out = parse(&session.handle_line(&frame_cmd(1000, aim())));
        assert_eq!(out[0]["code"], "simulation_disabled");
    }

    #[test]
    fn manual_game_guard_pauses_and_resumes() {
        let mut session = VisionSidecarSession::new(SessionOptions { simulate_mode: true, ..Default::default() });
        session.handle_line(r#"{"type":"start"}"#);
        let on = parse(&session.handle_line(r#"{"type":"game_guard","active":true,"reason":"manual"}"#));
        assert_eq!(on[0]["snapshot"]["state"], "paused_game_guard");
        assert_eq!(on[0]["snapshot"]["gameGuardReason"], "manual");
        let off = parse(&session.handle_line(r#"{"type":"game_guard","active":false,"reason":"manual"}"#));
        assert_eq!(off[0]["snapshot"]["state"], "running");
        assert_eq!(off[0]["snapshot"]["gameGuardReason"], Value::Null);
    }

    #[test]
    fn runner_executes_win32_only_when_opted_in_and_pauses_for_auto_game_guard() {
        let mon = Rect::new(0, 0, 1920, 1080);
        let work = Rect::new(0, 0, 1920, 1040);
        let normal_fg = ForegroundWindowInfo::new("Chrome_WidgetWin_1", "Lunax.exe", work, mon, work);
        let game_fg = ForegroundWindowInfo {
            has_caption: false,
            has_thick_frame: false,
            ..ForegroundWindowInfo::new("SDL_app", "cs2.exe", mon, mon, work)
        };
        let fg_state = Arc::new(Mutex::new(normal_fg.clone()));
        let procs_state = Arc::new(Mutex::new(vec!["Lunax.exe".to_string()]));
        let clock = Arc::new(Mutex::new(100.0_f64));

        let detector = {
            let fg = Arc::clone(&fg_state);
            let procs = Arc::clone(&procs_state);
            GameGuardDetector::new(
                None,
                1.0,
                Some(Box::new(move || Some(fg.lock().unwrap().clone()))),
                Some(Box::new(move || procs.lock().unwrap().clone())),
            )
        };
        let mono: MonotonicFn = {
            let c = Arc::clone(&clock);
            Arc::new(move || *c.lock().unwrap())
        };
        let mut session = VisionSidecarSession::new(SessionOptions {
            simulate_mode: true,
            os_controller: Some(dry_controller()),
            game_guard_detector: Some(detector),
            monotonic_fn: Some(mono),
            ..Default::default()
        });
        let actions = |s: &VisionSidecarSession| -> Vec<&'static str> {
            s.with_inner(|i| i.controller.recorded_actions().iter().map(|a| a.kind).collect())
        };
        let last_status = |lines: Vec<String>| -> Value {
            parse(&lines).into_iter().rev().find(|e| e["type"] == "status").expect("status line")
        };

        session.with_inner(|i| {
            assert!(!i.config.os_control_enabled);
            assert!(i.config.auto_game_guard);
        });
        session.handle_line(&json!({"type": "config", "config": {"handMode": "single_hand", "mirrorX": false}}).to_string());
        session.handle_line(r#"{"type":"start"}"#);

        session.handle_line(&frame_cmd(1000, aim()));
        session.handle_line(&frame_cmd(1040, pinch(0.22)));
        session.handle_line(&frame_cmd(1080, pinch(0.65)));
        assert!(actions(&session).is_empty(), "OS control is opt-in");

        let snap = last_status(session.handle_line(r#"{"type":"config","config":{"osControlEnabled":true}}"#));
        assert_eq!(snap["snapshot"]["osControlEnabled"], json!(true));
        session.handle_line(&frame_cmd(1300, aim()));
        session.handle_line(&frame_cmd(1340, pinch(0.22)));
        session.handle_line(&frame_cmd(1380, pinch(0.65)));
        let kinds = actions(&session);
        assert!(kinds.contains(&"cursor_move"), "{kinds:?}");
        assert!(kinds.contains(&"left_click"), "{kinds:?}");

        session.with_inner(|i| i.controller.clear_recorded_actions());
        *fg_state.lock().unwrap() = game_fg.clone();
        *procs_state.lock().unwrap() = vec!["Lunax.exe".into(), "cs2.exe".into()];
        *clock.lock().unwrap() = 102.0;
        let paused = last_status(session.handle_line(&frame_cmd(1500, aim())));
        assert_eq!(paused["snapshot"]["state"], "paused_game_guard");
        assert_eq!(paused["snapshot"]["gameGuardReason"], "fullscreen:cs2.exe");
        assert!(actions(&session).is_empty());

        *fg_state.lock().unwrap() = normal_fg.clone();
        *procs_state.lock().unwrap() = vec!["Lunax.exe".into(), "obs64.exe".into()];
        *clock.lock().unwrap() = 103.5;
        let obs = last_status(session.handle_line(&frame_cmd(1540, aim())));
        assert_eq!(obs["snapshot"]["state"], "paused_game_guard");
        assert_eq!(obs["snapshot"]["gameGuardReason"], "process:obs64.exe");

        *procs_state.lock().unwrap() = vec!["Lunax.exe".into()];
        *clock.lock().unwrap() = 105.0;
        let resumed = last_status(session.handle_line(&frame_cmd(1700, aim().at(0.62, 0.45))));
        assert_eq!(resumed["snapshot"]["state"], "running");
        assert_eq!(resumed["snapshot"]["gameGuardReason"], Value::Null);
        assert!(actions(&session).is_empty(), "the pointer carries on from where it stood");
        session.handle_line(&frame_cmd(1740, aim().at(0.72, 0.45)));
        assert!(actions(&session).contains(&"cursor_move"));

        *procs_state.lock().unwrap() = vec!["Lunax.exe".into(), "obs64.exe".into()];
        *clock.lock().unwrap() = 106.5;
        let paused_again = last_status(session.handle_line(&frame_cmd(1800, aim())));
        assert_eq!(paused_again["snapshot"]["state"], "paused_game_guard");

        let off = last_status(session.handle_line(r#"{"type":"config","config":{"autoGameGuard":false}}"#));
        assert_eq!(off["snapshot"]["autoGameGuard"], json!(false));
        assert_eq!(off["snapshot"]["gameGuardPaused"], json!(false));
        assert_eq!(off["snapshot"]["gameGuardReason"], Value::Null);
    }

    #[test]
    fn probe_json_has_python_key_order() {
        let p = ProbeResult::unavailable(3, Some("x".into()));
        let s = dumps(&p.to_json());
        let keys = ["cv2Available", "mediapipeAvailable", "cameraAvailable", "cameraIndex", "venvPath", "ready", "error"];
        let mut last = 0;
        for k in keys {
            let pos = s.find(&format!("\"{k}\"")).unwrap_or_else(|| panic!("missing {k}"));
            assert!(pos >= last, "key order broken at {k}: {s}");
            last = pos;
        }
    }

    #[test]
    fn disabled_camera_env_is_honest() {
        // SAFETY: tests in this module do not read this variable concurrently except this one.
        unsafe { std::env::set_var("LUNAX_VISION_DISABLE_CAMERA", "1") };
        let p = probe_environment(0, true);
        unsafe { std::env::remove_var("LUNAX_VISION_DISABLE_CAMERA") };
        assert!(!p.cv2_available && !p.mediapipe_available && !p.camera_available);
        assert!(p.error.unwrap().contains("LUNAX_VISION_DISABLE_CAMERA=1"));
    }

    #[test]
    fn cli_args_parse() {
        let a: Vec<String> = ["--probe", "--camera-index", "2", "--no-camera-check"].iter().map(|s| s.to_string()).collect();
        assert_eq!(
            parse_args(&a).unwrap(),
            CliArgs {
                probe: true,
                snapshot: false,
                camera_index: 2,
                max_width: None,
                quality: None,
                no_camera_check: true,
                simulate_stdin: false,
            }
        );
        let b: Vec<String> = vec!["--camera-index=1".into(), "--simulate-stdin".into()];
        let pb = parse_args(&b).unwrap();
        assert_eq!(pb.camera_index, 1);
        assert!(pb.simulate_stdin);
        let c: Vec<String> = vec!["--snapshot".into(), "--max-width=640".into(), "--quality".into(), "85".into()];
        let pc = parse_args(&c).unwrap();
        assert!(pc.snapshot);
        assert_eq!(pc.max_width, Some(640));
        assert_eq!(pc.quality, Some(85));
        assert!(parse_args(&["--bogus".to_string()]).is_err());
    }

    #[test]
    fn emits_face_box_in_status_and_handles_snapshot_command() {
        let mut session = VisionSidecarSession::new(SessionOptions {
            simulate_mode: true,
            ..Default::default()
        });
        session.handle_line(r#"{"type":"start"}"#);
        let frame_with_face = json!({
            "type": "frame",
            "frame": {
                "timestampMs": 1000,
                "hands": [],
                "faceBox": { "x1": 0.35, "y1": 0.15, "x2": 0.65, "y2": 0.45 }
            }
        })
        .to_string();
        let status_msgs = parse(&session.handle_line(&frame_with_face));
        let status = status_msgs.iter().find(|e| e["type"] == "status").expect("status");
        assert_eq!(
            status["snapshot"]["faceBox"],
            json!({ "x1": 0.35, "y1": 0.15, "x2": 0.65, "y2": 0.45 })
        );

        let snap_msgs = parse(
            &session.handle_line(r#"{"type":"snapshot","id":"snap-1","maxWidth":320,"quality":80}"#),
        );
        assert_eq!(snap_msgs.len(), 1);
        assert_eq!(snap_msgs[0]["type"], "snapshot");
        assert_eq!(snap_msgs[0]["id"], "snap-1");
        assert_eq!(snap_msgs[0]["width"], 320);
        assert_eq!(snap_msgs[0]["height"], 240);
        assert!(snap_msgs[0]["jpegBase64"].as_str().unwrap().len() > 20);

        // When muted, faceBox clears and snapshot is rejected with vision_muted.
        let muted_msgs = parse(&session.handle_line(r#"{"type":"mute","muted":true}"#));
        assert_eq!(muted_msgs[0]["snapshot"]["faceBox"], Value::Null);
        let muted_snap = parse(&session.handle_line(r#"{"type":"snapshot","id":"snap-2"}"#));
        assert_eq!(muted_snap[0]["type"], "error");
        assert_eq!(muted_snap[0]["code"], "vision_muted");
    }
}
