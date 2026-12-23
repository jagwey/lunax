//! Camera capture (MediaFoundation on Windows, V4L2 on Linux) + the live frame
//! source that feeds `HandTracker` and renders the JPEG preview.

use std::path::PathBuf;
use std::sync::Arc;

use base64::Engine;

use crate::protocol::{FaceGuardRegion, HandFrameInput, HandLandmarkPoint, TrackedHandInput, VisionConfig, now_ms};
use crate::tracker::{HandTracker, RgbImage, find_face_landmarker_model, find_hand_landmarker_model};

pub const MAX_CONSECUTIVE_READ_FAILURES: u32 = 15;
pub const FACE_DETECT_STRIDE: u64 = 4;

pub const HAND_SKELETON_CONNECTIONS: [(usize, usize); 21] = [
    (0, 1), (1, 2), (2, 3), (3, 4), (0, 5), (5, 6), (6, 7), (7, 8), (5, 9), (9, 10), (10, 11),
    (11, 12), (9, 13), (13, 14), (14, 15), (15, 16), (13, 17), (0, 17), (17, 18), (18, 19), (19, 20),
];

// ---------------------------------------------------------------------------
// Raw capture
// ---------------------------------------------------------------------------

pub trait FrameGrabber {
    /// `Ok(None)` = transient read failure.
    fn grab(&mut self) -> Result<Option<RgbImage>, String>;
}

#[cfg(windows)]
pub const NO_CAPTURE: &str = "Yerel kamera yakalama (MediaFoundation) kullanılamıyor.";
#[cfg(not(windows))]
pub const NO_CAPTURE: &str = "Kullanılabilir kamera bulunamadı.";

fn open_camera(index: i64, fps: u32) -> Result<Box<dyn FrameGrabber>, String> {
    let failed = |why: String| format!("Kamera cihazı açılamadı (cameraIndex={index}){}.", if why.is_empty() { why } else { format!(": {why}") });
    let idx = usize::try_from(index).map_err(|_| failed(String::new()))?;
    #[cfg(windows)]
    return mf::MfCamera::open(idx, fps).map(|c| Box::new(c) as _).map_err(|_| failed(String::new()));
    #[cfg(target_os = "linux")]
    return crate::v4l::V4lCamera::open(idx, fps).map(|c| Box::new(c) as _).map_err(failed);
    #[cfg(not(any(windows, target_os = "linux")))]
    {
        let _ = (idx, fps);
        Err(failed("bu işletim sistemi desteklenmiyor".into()))
    }
}

#[cfg(windows)]
mod mf {
    use super::FrameGrabber;
    use crate::tracker::RgbImage;
    use windows::Win32::Media::MediaFoundation::*;
    use windows::Win32::System::Com::{COINIT_MULTITHREADED, CoInitializeEx, CoTaskMemFree};
    use windows::core::Interface;

    const MF_VERSION: u32 = 0x0002_0070;
    const FIRST_VIDEO: u32 = MF_SOURCE_READER_FIRST_VIDEO_STREAM.0 as u32;

    pub struct MfCamera {
        reader: IMFSourceReader,
        source: IMFMediaSource,
        pub width: u32,
        pub height: u32,
        default_stride: i32,
    }

    fn init() -> Result<(), String> {
        unsafe {
            // S_FALSE / RPC_E_CHANGED_MODE are fine: COM is usable on this thread.
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
            MFStartup(MF_VERSION, MFSTARTUP_FULL).map_err(|e| format!("MFStartup: {e}"))
        }
    }

    pub fn device_count() -> Result<usize, String> {
        init()?;
        Ok(enum_devices()?.len())
    }

    fn enum_devices() -> Result<Vec<IMFActivate>, String> {
        unsafe {
            let mut attrs: Option<IMFAttributes> = None;
            MFCreateAttributes(&mut attrs, 1).map_err(|e| format!("MFCreateAttributes: {e}"))?;
            let attrs = attrs.ok_or("no attributes")?;
            attrs
                .SetGUID(&MF_DEVSOURCE_ATTRIBUTE_SOURCE_TYPE, &MF_DEVSOURCE_ATTRIBUTE_SOURCE_TYPE_VIDCAP_GUID)
                .map_err(|e| format!("SetGUID: {e}"))?;
            let mut raw: *mut Option<IMFActivate> = std::ptr::null_mut();
            let mut count = 0u32;
            MFEnumDeviceSources(&attrs, &mut raw, &mut count).map_err(|e| format!("MFEnumDeviceSources: {e}"))?;
            let mut out = Vec::new();
            if !raw.is_null() {
                for i in 0..count as usize {
                    if let Some(a) = (*raw.add(i)).take() {
                        out.push(a);
                    }
                }
                CoTaskMemFree(Some(raw as *const _));
            }
            Ok(out)
        }
    }

    impl MfCamera {
        pub fn open(index: usize, target_fps: u32) -> Result<Self, String> {
            init()?;
            let devices = enum_devices()?;
            let activate = devices.get(index).ok_or_else(|| format!("no camera at index {index} ({} found)", devices.len()))?;
            unsafe {
                let source: IMFMediaSource = activate.ActivateObject().map_err(|e| format!("ActivateObject: {e}"))?;
                let mut rattrs: Option<IMFAttributes> = None;
                MFCreateAttributes(&mut rattrs, 2).map_err(|e| format!("MFCreateAttributes: {e}"))?;
                let rattrs = rattrs.ok_or("no attributes")?;
                let _ = rattrs.SetUINT32(&MF_SOURCE_READER_ENABLE_VIDEO_PROCESSING, 1);
                let reader = MFCreateSourceReaderFromMediaSource(&source, &rattrs)
                    .map_err(|e| format!("MFCreateSourceReaderFromMediaSource: {e}"))?;

                // Pick the native mode closest to 640x480 (OpenCV parity), prefer >= target fps.
                let mut best: Option<(i64, IMFMediaType, u32, u32)> = None;
                let mut i = 0;
                while let Ok(mt) = reader.GetNativeMediaType(FIRST_VIDEO, i) {
                    i += 1;
                    let Ok(size) = mt.GetUINT64(&MF_MT_FRAME_SIZE) else { continue };
                    let (w, h) = ((size >> 32) as u32, (size & 0xffff_ffff) as u32);
                    let fps = mt
                        .GetUINT64(&MF_MT_FRAME_RATE)
                        .ok()
                        .map(|r| {
                            let (n, d) = ((r >> 32) as u32, (r & 0xffff_ffff) as u32);
                            if d == 0 { 0 } else { n / d }
                        })
                        .unwrap_or(0);
                    let mut score = (w as i64 - 640).abs() + (h as i64 - 480).abs();
                    if fps < target_fps.min(30) {
                        score += 10_000;
                    }
                    if best.as_ref().is_none_or(|b| score < b.0) {
                        best = Some((score, mt, w, h));
                    }
                }
                let (_, native, w, h) = best.ok_or("camera exposes no video media types")?;
                let _ = reader.SetCurrentMediaType(FIRST_VIDEO, None, &native);

                let out = MFCreateMediaType().map_err(|e| format!("MFCreateMediaType: {e}"))?;
                out.SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Video).map_err(|e| format!("{e}"))?;
                out.SetGUID(&MF_MT_SUBTYPE, &MFVideoFormat_RGB32).map_err(|e| format!("{e}"))?;
                out.SetUINT64(&MF_MT_FRAME_SIZE, ((w as u64) << 32) | h as u64).map_err(|e| format!("{e}"))?;
                if reader.SetCurrentMediaType(FIRST_VIDEO, None, &out).is_err() {
                    native.SetGUID(&MF_MT_SUBTYPE, &MFVideoFormat_RGB32).map_err(|e| format!("{e}"))?;
                    reader
                        .SetCurrentMediaType(FIRST_VIDEO, None, &native)
                        .map_err(|e| format!("RGB32 output not supported: {e}"))?;
                }
                let current = reader.GetCurrentMediaType(FIRST_VIDEO).map_err(|e| format!("GetCurrentMediaType: {e}"))?;
                let (mut width, mut height) = (w, h);
                if let Ok(size) = current.GetUINT64(&MF_MT_FRAME_SIZE) {
                    width = (size >> 32) as u32;
                    height = (size & 0xffff_ffff) as u32;
                }
                // RGB formats default to bottom-up when no stride is declared.
                let default_stride =
                    current.GetUINT32(&MF_MT_DEFAULT_STRIDE).map(|s| s as i32).unwrap_or(-((width * 4) as i32));
                let _ = reader.SetStreamSelection(FIRST_VIDEO, true);
                Ok(Self { reader, source, width, height, default_stride })
            }
        }
    }

    impl FrameGrabber for MfCamera {
        fn grab(&mut self) -> Result<Option<RgbImage>, String> {
            unsafe {
                let mut flags = 0u32;
                let mut sample: Option<IMFSample> = None;
                if self.reader.ReadSample(FIRST_VIDEO, 0, None, Some(&mut flags), None, Some(&mut sample)).is_err() {
                    return Ok(None);
                }
                if flags & MF_SOURCE_READERF_ENDOFSTREAM.0 as u32 != 0 {
                    return Err("end of stream".into());
                }
                let Some(sample) = sample else { return Ok(None) };
                let Ok(buffer) = sample.ConvertToContiguousBuffer() else { return Ok(None) };
                let (w, h) = (self.width as usize, self.height as usize);
                let mut rgb = vec![0u8; w * h * 3];
                let copy = |scan0: *const u8, pitch: isize, rgb: &mut [u8]| {
                    for y in 0..h {
                        let row = scan0.offset(pitch * y as isize);
                        for x in 0..w {
                            let p = row.add(x * 4);
                            let o = (y * w + x) * 3;
                            rgb[o] = *p.add(2);
                            rgb[o + 1] = *p.add(1);
                            rgb[o + 2] = *p;
                        }
                    }
                };
                if let Ok(b2d) = buffer.cast::<IMF2DBuffer>() {
                    let mut scan0: *mut u8 = std::ptr::null_mut();
                    let mut pitch = 0i32;
                    if b2d.Lock2D(&mut scan0, &mut pitch).is_ok() {
                        copy(scan0, pitch as isize, &mut rgb);
                        let _ = b2d.Unlock2D();
                        return Ok(Some(RgbImage { width: self.width, height: self.height, data: rgb }));
                    }
                }
                let mut ptr: *mut u8 = std::ptr::null_mut();
                let mut len = 0u32;
                buffer.Lock(&mut ptr, None, Some(&mut len)).map_err(|e| format!("Lock: {e}"))?;
                let stride = self.default_stride as isize;
                let needed = (stride.unsigned_abs()) * h;
                if (len as usize) < needed || ptr.is_null() {
                    let _ = buffer.Unlock();
                    return Ok(None);
                }
                let scan0 = if stride < 0 { ptr.add(stride.unsigned_abs() * (h - 1)) } else { ptr };
                copy(scan0, stride, &mut rgb);
                let _ = buffer.Unlock();
                Ok(Some(RgbImage { width: self.width, height: self.height, data: rgb }))
            }
        }
    }

    impl Drop for MfCamera {
        fn drop(&mut self) {
            unsafe {
                let _ = self.source.Shutdown();
            }
        }
    }
}

/// Opens camera `index` and, where opening alone proves nothing, reads one frame.
pub fn probe_camera(index: i64) -> Result<(), String> {
    let mut cam = open_camera(index, 30)?;
    // V4L2 refuses a busy or broken camera on opening, so its light can stay off.
    if cfg!(target_os = "linux") || (0..10).any(|_| matches!(cam.grab(), Ok(Some(_)))) {
        return Ok(());
    }
    Err(format!("Kamera görüntüsü okunamadı (cameraIndex={index})."))
}

/// Opens camera `index` and captures one clean raw frame as base64 JPEG (no overlays).
pub fn capture_single_clean_snapshot(
    index: i64,
    max_w: u32,
    quality: u8,
) -> Result<(String, u32, u32), String> {
    if std::env::var("LUNAX_VISION_DISABLE_CAMERA").as_deref() == Ok("1") {
        return Err("Kamera LUNAX_VISION_DISABLE_CAMERA=1 ile devre dışı bırakıldı.".into());
    }
    let mut cam = open_camera(index, 30)?;
    for _ in 0..15 {
        if let Ok(Some(img)) = cam.grab() {
            return render_clean_jpeg(&img, max_w, quality).ok_or_else(|| "Kamera karesi JPEG olarak kodlanamadı.".to_string());
        }
    }
    Err(format!("Kamera görüntüsü okunamadı (cameraIndex={index})."))
}

pub fn native_capture_available() -> bool {
    #[cfg(windows)]
    {
        mf::device_count().is_ok()
    }
    #[cfg(target_os = "linux")]
    {
        crate::v4l::has_camera()
    }
    #[cfg(not(any(windows, target_os = "linux")))]
    {
        false
    }
}

// ---------------------------------------------------------------------------
// Live source (camera + tracker + preview)
// ---------------------------------------------------------------------------

/// The model names the hand it sees. Cameras deliver the scene as it is, so the
/// name is already right when Lunax does the mirroring (`mirror_x`); a feed that
/// arrives mirrored shows a right hand as a left one.
pub fn map_handedness(raw: &str, mirror_x: bool) -> String {
    match (raw.trim().to_lowercase().as_str(), mirror_x) {
        ("left", true) | ("right", false) => "left".into(),
        _ => "right".into(),
    }
}

/// Draws and encodes a preview picture; run away from the capture thread.
pub type PreviewJob = Box<dyn FnOnce() -> Option<(String, u32, u32)> + Send>;

pub struct LiveSource {
    grabber: Box<dyn FrameGrabber>,
    tracker: HandTracker,
    config: VisionConfig,
    consecutive_failures: u32,
    last_ts_ms: i64,
    frame_counter: u64,
    cached_face: Option<FaceGuardRegion>,
    latest: Option<Arc<RgbImage>>,
}

pub fn hand_model_path() -> Option<PathBuf> {
    find_hand_landmarker_model()
}

impl LiveSource {
    pub fn new(grabber: Box<dyn FrameGrabber>, tracker: HandTracker, config: VisionConfig) -> Self {
        let mut s = Self {
            grabber,
            tracker,
            config: config.clone(),
            consecutive_failures: 0,
            last_ts_ms: 0,
            frame_counter: 0,
            cached_face: None,
            latest: None,
        };
        s.update_config(config);
        s
    }

    pub fn open(config: &VisionConfig) -> Result<Self, String> {
        let model = hand_model_path().ok_or("MediaPipe HandLandmarker model dosyası (hand_landmarker.task) bulunamadı.")?;
        let face = find_face_landmarker_model();
        let tracker = HandTracker::load(&model, face.as_deref()).map_err(|e| format!("El izleme modeli yüklenemedi: {e}"))?;
        let cam = open_camera(config.camera_index, u32::try_from(config.target_fps).unwrap_or(30))?;
        Ok(Self::new(cam, tracker, config.clone()))
    }

    pub fn update_config(&mut self, config: VisionConfig) {
        self.tracker.num_hands = if config.hand_mode == "single_hand" { 1 } else { 2 };
        self.tracker.min_detection_confidence = config.min_detection_confidence as f32;
        self.tracker.min_presence_confidence = config.min_tracking_confidence as f32;
        self.config = config;
    }

    fn detect_face_box(&mut self, img: &RgbImage, hand_count: usize) -> Option<FaceGuardRegion> {
        if !self.config.face_guard_enabled {
            self.cached_face = None;
            return None;
        }
        self.frame_counter += 1;
        if hand_count > 0 && (self.frame_counter - 1) % FACE_DETECT_STRIDE != 0 {
            return self.cached_face;
        }
        self.cached_face = self.tracker.detect_face(img).map(|f| FaceGuardRegion {
            x1: f.x1 as f64,
            y1: f.y1 as f64,
            x2: f.x2 as f64,
            y2: f.y2 as f64,
            chin_y: None,
        });
        self.cached_face
    }

    pub fn read_frame(&mut self) -> Result<Option<HandFrameInput>, String> {
        let img = match self.grabber.grab() {
            Ok(Some(img)) => img,
            Ok(None) | Err(_) => {
                self.consecutive_failures += 1;
                if self.consecutive_failures >= MAX_CONSECUTIVE_READ_FAILURES {
                    return Err(format!("Kamera görüntüsü kesildi (cameraIndex={}).", self.config.camera_index));
                }
                return Ok(None);
            }
        };
        self.consecutive_failures = 0;
        let ts_ms = now_ms().max(self.last_ts_ms + 1);
        self.last_ts_ms = ts_ms;
        let detected = self.tracker.process(&img)?;
        let hands: Vec<TrackedHandInput> = detected
            .into_iter()
            .map(|h| TrackedHandInput {
                handedness: map_handedness(h.handedness, self.config.mirror_x),
                landmarks: h.landmarks.iter().map(|p| HandLandmarkPoint::new(p[0] as f64, p[1] as f64, p[2] as f64)).collect(),
                confidence: h.handedness_score as f64,
            })
            .collect();
        let face_box = self.detect_face_box(&img, hands.len());
        let aspect = f64::from(img.width) / f64::from(img.height.max(1));
        self.latest = Some(Arc::new(img));
        Ok(Some(HandFrameInput { timestamp_ms: ts_ms, hands, face_box, aspect, ..Default::default() }))
    }

    pub fn preview(&self, frame: &HandFrameInput, mirror_x: bool) -> Option<PreviewJob> {
        let (img, frame) = (Arc::clone(self.latest.as_ref()?), frame.clone());
        Some(Box::new(move || render_preview_jpeg(&img, &frame, mirror_x, 640, 360, 68)))
    }

    pub fn render_clean_snapshot(&self, max_w: u32, quality: u8) -> Option<(String, u32, u32)> {
        render_clean_jpeg(self.latest.as_ref()?, max_w, quality)
    }

    pub fn latest_image(&self) -> Option<&RgbImage> {
        self.latest.as_deref()
    }
}

// ---------------------------------------------------------------------------
// Preview rendering
// ---------------------------------------------------------------------------

struct Canvas {
    w: i32,
    h: i32,
    px: Vec<u8>,
}

impl Canvas {
    fn put(&mut self, x: i32, y: i32, c: [u8; 3]) {
        if x >= 0 && y >= 0 && x < self.w && y < self.h {
            let o = ((y * self.w + x) * 3) as usize;
            self.px[o..o + 3].copy_from_slice(&c);
        }
    }
    fn disc(&mut self, cx: i32, cy: i32, r: i32, c: [u8; 3]) {
        for dy in -r..=r {
            for dx in -r..=r {
                if dx * dx + dy * dy <= r * r {
                    self.put(cx + dx, cy + dy, c);
                }
            }
        }
    }
    fn ring(&mut self, cx: i32, cy: i32, r: i32, c: [u8; 3]) {
        let (inner, outer) = ((r as f32 - 0.5).powi(2), (r as f32 + 0.5).powi(2));
        for dy in -r - 1..=r + 1 {
            for dx in -r - 1..=r + 1 {
                let d = (dx * dx + dy * dy) as f32;
                if d >= inner && d <= outer {
                    self.put(cx + dx, cy + dy, c);
                }
            }
        }
    }
    fn line(&mut self, a: (i32, i32), b: (i32, i32), thickness: i32, c: [u8; 3]) {
        let steps = (b.0 - a.0).abs().max((b.1 - a.1).abs()).max(1);
        let r = (thickness - 1).max(0) / 2;
        for i in 0..=steps {
            let t = i as f32 / steps as f32;
            let x = (a.0 as f32 + (b.0 - a.0) as f32 * t).round() as i32;
            let y = (a.1 as f32 + (b.1 - a.1) as f32 * t).round() as i32;
            for dy in -r..=r + (thickness - 1) % 2 {
                for dx in -r..=r + (thickness - 1) % 2 {
                    self.put(x + dx, y + dy, c);
                }
            }
        }
    }
    fn rect(&mut self, x1: i32, y1: i32, x2: i32, y2: i32, c: [u8; 3]) {
        self.line((x1, y1), (x2, y1), 1, c);
        self.line((x2, y1), (x2, y2), 1, c);
        self.line((x2, y2), (x1, y2), 1, c);
        self.line((x1, y2), (x1, y1), 1, c);
    }
}

const ACCENT: [u8; 3] = [232, 42, 68];
const WHITE: [u8; 3] = [255, 255, 255];
const FACE: [u8; 3] = [140, 120, 120];

/// Downscales to fit `max_w`x`max_h`, mirrors when requested, draws the face
/// box and hand skeleton, and returns (base64 JPEG, width, height).
pub fn render_preview_jpeg(
    img: &RgbImage,
    frame: &HandFrameInput,
    mirror_x: bool,
    max_w: u32,
    max_h: u32,
    quality: u8,
) -> Option<(String, u32, u32)> {
    let (w, h) = (img.width, img.height);
    if w == 0 || h == 0 || img.data.len() < (w * h * 3) as usize {
        return None;
    }
    let scale = (max_w as f64 / w as f64).min(max_h as f64 / h as f64).min(1.0);
    let ow = ((w as f64 * scale).round() as u32).max(2);
    let oh = ((h as f64 * scale).round() as u32).max(2);
    let mut px = vec![0u8; (ow * oh * 3) as usize];
    // Box-filter downscale.
    for y in 0..oh {
        let (sy0, sy1) = ((y * h / oh), (((y + 1) * h / oh).max(y * h / oh + 1)).min(h));
        for x in 0..ow {
            let (sx0, sx1) = ((x * w / ow), (((x + 1) * w / ow).max(x * w / ow + 1)).min(w));
            let mut acc = [0u32; 3];
            for sy in sy0..sy1 {
                for sx in sx0..sx1 {
                    let o = ((sy * w + sx) * 3) as usize;
                    for c in 0..3 {
                        acc[c] += img.data[o + c] as u32;
                    }
                }
            }
            let n = ((sy1 - sy0) * (sx1 - sx0)).max(1);
            let dx = if mirror_x { ow - 1 - x } else { x };
            let o = ((y * ow + dx) * 3) as usize;
            for c in 0..3 {
                px[o + c] = (acc[c] / n) as u8;
            }
        }
    }
    let mut cv = Canvas { w: ow as i32, h: oh as i32, px };
    let map_x = |nx: f64| -> i32 {
        let vx = if mirror_x { 1.0 - nx } else { nx };
        ((vx * ow as f64).round() as i32).clamp(0, ow as i32 - 1)
    };
    let map_y = |ny: f64| -> i32 { ((ny * oh as f64).round() as i32).clamp(0, oh as i32 - 1) };
    if let Some(fb) = &frame.face_box {
        let (fx1, fx2, fy1, fy2) = (map_x(fb.x1), map_x(fb.x2), map_y(fb.y1), map_y(fb.y2));
        cv.rect(fx1.min(fx2), fy1.min(fy2), fx1.max(fx2), fy1.max(fy2), FACE);
    }
    for hand in &frame.hands {
        let pts: Vec<(i32, i32)> = hand.landmarks.iter().map(|lm| (map_x(lm.x), map_y(lm.y))).collect();
        for (a, b) in HAND_SKELETON_CONNECTIONS {
            if a < pts.len() && b < pts.len() {
                cv.line(pts[a], pts[b], 2, ACCENT);
            }
        }
        for (i, &(x, y)) in pts.iter().enumerate() {
            if i == 4 || i == 8 {
                cv.disc(x, y, 5, ACCENT);
                cv.ring(x, y, 5, WHITE);
            } else {
                cv.disc(x, y, 3, WHITE);
                cv.ring(x, y, 3, ACCENT);
            }
        }
    }
    let mut jpeg = Vec::new();
    image::codecs::jpeg::JpegEncoder::new_with_quality(&mut jpeg, quality)
        .encode(&cv.px, ow, oh, image::ExtendedColorType::Rgb8)
        .ok()?;
    Some((base64::engine::general_purpose::STANDARD.encode(jpeg), ow, oh))
}

/// Downscales `img` to fit `max_w` (preserving aspect ratio) and encodes a clean RGB JPEG
/// WITHOUT any hand skeleton or face box overlays.
pub fn render_clean_jpeg(
    img: &RgbImage,
    max_w: u32,
    quality: u8,
) -> Option<(String, u32, u32)> {
    let (w, h) = (img.width, img.height);
    if w == 0 || h == 0 || img.data.len() < (w * h * 3) as usize {
        return None;
    }
    let target_max_w = max_w.max(2);
    let scale = (target_max_w as f64 / w as f64).min(1.0);
    let ow = ((w as f64 * scale).round() as u32).max(2);
    let oh = ((h as f64 * scale).round() as u32).max(2);
    let q = quality.clamp(10, 100);
    let mut jpeg = Vec::new();
    if ow == w && oh == h {
        image::codecs::jpeg::JpegEncoder::new_with_quality(&mut jpeg, q)
            .encode(&img.data[..(w * h * 3) as usize], w, h, image::ExtendedColorType::Rgb8)
            .ok()?;
        return Some((base64::engine::general_purpose::STANDARD.encode(jpeg), w, h));
    }
    let mut px = vec![0u8; (ow * oh * 3) as usize];
    for y in 0..oh {
        let (sy0, sy1) = ((y * h / oh), (((y + 1) * h / oh).max(y * h / oh + 1)).min(h));
        for x in 0..ow {
            let (sx0, sx1) = ((x * w / ow), (((x + 1) * w / ow).max(x * w / ow + 1)).min(w));
            let mut acc = [0u32; 3];
            for sy in sy0..sy1 {
                for sx in sx0..sx1 {
                    let o = ((sy * w + sx) * 3) as usize;
                    for c in 0..3 {
                        acc[c] += img.data[o + c] as u32;
                    }
                }
            }
            let n = ((sy1 - sy0) * (sx1 - sx0)).max(1);
            let o = ((y * ow + x) * 3) as usize;
            for c in 0..3 {
                px[o + c] = (acc[c] / n) as u8;
            }
        }
    }
    image::codecs::jpeg::JpegEncoder::new_with_quality(&mut jpeg, q)
        .encode(&px, ow, oh, image::ExtendedColorType::Rgb8)
        .ok()?;
    Some((base64::engine::general_purpose::STANDARD.encode(jpeg), ow, oh))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Set `LUNAX_VISION_BENCH_IMAGE` to a photo of a pointing hand.
    #[test]
    fn a_real_hand_held_still_keeps_the_pointer_still() {
        use crate::gesture_fsm::LunaxGestureFsm;
        use crate::win32_control::{ControllerOptions, ScreenRect, Win32SpatialController};
        let (Some(model), Ok(photo)) = (find_hand_landmarker_model(), std::env::var("LUNAX_VISION_BENCH_IMAGE")) else { return };
        let photo = image::open(photo).expect("photo").to_rgb8();
        let mut seed = 1_u32;
        let mut noisy = || {
            // Brightness noise of a webcam in a dim room, around a hand that fills a third of the view.
            let mut img = RgbImage { width: 640, height: 480, data: vec![120; 640 * 480 * 3] };
            for y in 0..240_u32 {
                for x in 0..240_u32 {
                    let p = photo.get_pixel(x * photo.width() / 240, y * photo.height() / 240);
                    let at = (((y + 120) * 640 + x + 200) * 3) as usize;
                    img.data[at..at + 3].copy_from_slice(&p.0);
                }
            }
            for c in &mut img.data {
                seed = seed.wrapping_mul(1_103_515_245).wrapping_add(12_345);
                *c = c.saturating_add(((seed >> 16) % 21) as u8).saturating_sub(10);
            }
            img
        };
        let config = VisionConfig { hand_mode: "single_hand".into(), ..Default::default() };
        let mut tracker = HandTracker::load(&model, None).expect("model");
        tracker.num_hands = 1;
        let mut fsm = LunaxGestureFsm::new(config.clone());
        let screen = Win32SpatialController::dry(ControllerOptions { screen_bounds: Some(ScreenRect::new(0, 0, 1920, 1080)), ..Default::default() });
        let (mut raw, mut seen) = (Vec::new(), Vec::new());
        for i in 0..70 {
            let hands: Vec<_> = tracker
                .process(&noisy())
                .expect("frame")
                .into_iter()
                .map(|h| TrackedHandInput {
                    handedness: map_handedness(h.handedness, true),
                    landmarks: h.landmarks.iter().map(|p| HandLandmarkPoint::new(p[0] as f64, p[1] as f64, p[2] as f64)).collect(),
                    confidence: 1.0,
                })
                .collect();
            let tip = hands.first().map(|h| h.landmarks[8]).expect("a hand");
            let r = fsm.step(&HandFrameInput { timestamp_ms: i * 33 + 1, hands, aspect: 4.0 / 3.0, ..Default::default() });
            if i >= 10 {
                let p = r.pointer.expect("a pointer");
                seen.push(screen.map_normalized_to_screen(p.x, p.y, config.sensitivity));
                raw.push(screen.map_normalized_to_screen(tip.x, tip.y, config.sensitivity));
            }
        }
        let spread = |v: &[(i32, i32)]| {
            let range = |f: fn(&(i32, i32)) -> i32| v.iter().map(f).max().unwrap() - v.iter().map(f).min().unwrap();
            (range(|p| p.0), range(|p| p.1))
        };
        println!("fingertip wobble {:?} px, pointer wobble {:?} px", spread(&raw), spread(&seen));
        let (x, y) = spread(&seen);
        assert!(x <= 6 && y <= 6, "{x}x{y} px");
    }

    #[test]
    fn a_missing_camera_is_named_in_the_error() {
        let error = open_camera(9_999, 30).err().expect("no such camera");
        assert!(error.starts_with("Kamera cihazı açılamadı (cameraIndex=9999)"), "{error}");
        assert!(open_camera(-1, 30).is_err());
    }

    #[test]
    fn a_right_hand_is_the_right_hand_unless_the_feed_is_already_mirrored() {
        assert_eq!(map_handedness("Right", true), "right");
        assert_eq!(map_handedness("Left", true), "left");
        assert_eq!(map_handedness("Right", false), "left");
        assert_eq!(map_handedness("Left", false), "right");
        assert_eq!(map_handedness("??", true), "right");
    }

    #[test]
    fn preview_fits_640x360_and_is_valid_jpeg() {
        let img = RgbImage { width: 640, height: 480, data: vec![90; 640 * 480 * 3] };
        let hand = TrackedHandInput {
            handedness: "right".into(),
            landmarks: (0..21).map(|i| HandLandmarkPoint::new(0.3 + i as f64 * 0.01, 0.5, 0.0)).collect(),
            confidence: 0.9,
        };
        let frame = HandFrameInput {
            hands: vec![hand],
            face_box: Some(FaceGuardRegion { x1: 0.4, y1: 0.1, x2: 0.6, y2: 0.4, chin_y: None }),
            ..Default::default()
        };
        let (b64, w, h) = render_preview_jpeg(&img, &frame, true, 640, 360, 68).expect("preview");
        assert_eq!((w, h), (480, 360));
        let bytes = base64::engine::general_purpose::STANDARD.decode(b64).unwrap();
        assert_eq!(&bytes[..2], &[0xFF, 0xD8]);
        let decoded = image::load_from_memory(&bytes).expect("decodes").to_rgb8();
        assert_eq!(decoded.dimensions(), (480, 360));
    }

    #[test]
    fn clean_jpeg_encodes_without_overlays_and_respects_max_width() {
        let img = RgbImage { width: 640, height: 480, data: vec![120; 640 * 480 * 3] };
        let (b64, w, h) = render_clean_jpeg(&img, 320, 85).expect("clean snapshot");
        assert_eq!((w, h), (320, 240));
        let bytes = base64::engine::general_purpose::STANDARD.decode(b64).unwrap();
        let decoded = image::load_from_memory(&bytes).expect("decodes").to_rgb8();
        assert_eq!(decoded.dimensions(), (320, 240));
        for px in decoded.pixels() {
            assert!((px[0] as i32 - 120).abs() <= 2);
            assert!((px[1] as i32 - 120).abs() <= 2);
            assert!((px[2] as i32 - 120).abs() <= 2);
        }
    }
}
