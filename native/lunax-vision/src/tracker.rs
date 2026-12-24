//! Hand tracking backed by tract-tflite running the MediaPipe HandLandmarker
//! `.task` bundle (a zip holding `hand_detector.tflite` and
//! `hand_landmarks_detector.tflite`), plus an optional BlazeFace face-guard box
//! from `face_landmarker.task` (`face_detector.tflite`).
//!
//! Pipeline (MediaPipe parity, VIDEO running mode):
//! palm SSD detection (letterboxed 192x192, [0,1]) -> weighted NMS -> rotated
//! hand ROI (scale 2.6, shift_y -0.5) -> landmark net (224x224) -> landmarks
//! projected back to image space -> next-frame ROI from landmarks (scale 2.0,
//! shift_y -0.1). While a hand is tracked, the search for another one runs on
//! its own thread so it never slows the pointer down.

use std::f32::consts::{FRAC_PI_2, PI};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::{Arc, mpsc};

use tract_tflite::prelude::*;

use crate::fastnet::FastNet;

pub fn read_task_entry(path: &Path, entry: &str) -> Result<Vec<u8>, String> {
    let file = std::fs::File::open(path).map_err(|e| format!("{}: {e}", path.display()))?;
    let mut archive = zip::ZipArchive::new(file).map_err(|e| format!("zip: {e}"))?;
    let mut item = archive
        .by_name(entry)
        .map_err(|e| format!("{entry} not found in task bundle: {e}"))?;
    let mut bytes = Vec::with_capacity(item.size() as usize);
    item.read_to_end(&mut bytes).map_err(|e| format!("{entry}: {e}"))?;
    Ok(bytes)
}

/// tract, kept for bundles whose networks use ops `FastNet` does not know.
pub struct TractNet {
    plan: std::sync::Arc<TypedSimplePlan>,
    size: usize,
}

impl TractNet {
    pub fn load(bytes: &[u8]) -> Result<Self, String> {
        let model = tract_tflite::tflite()
            .model_for_read(&mut std::io::Cursor::new(bytes))
            .map_err(|e| format!("tflite parse: {e:#}"))?;
        let fact = model.input_fact(0).map_err(|e| format!("input fact: {e:#}"))?;
        let size = fact.shape.as_concrete().and_then(|s| s.get(1).copied()).ok_or("non-concrete input shape")?;
        let plan = model
            .into_optimized()
            .map_err(|e| format!("optimize: {e:#}"))?
            .into_runnable()
            .map_err(|e| format!("runnable: {e:#}"))?;
        Ok(Self { plan, size })
    }

    pub fn run(&self, image: Vec<f32>) -> Result<Vec<Vec<f32>>, String> {
        let input = Tensor::from_shape(&[1, self.size, self.size, 3], &image).map_err(|e| format!("{e:#}"))?;
        let out = self.plan.run(tvec!(input.into_tvalue())).map_err(|e| format!("model run: {e:#}"))?;
        out.iter()
            .map(|t| t.try_as_plain_ram().and_then(|v| v.as_slice::<f32>()).map(<[f32]>::to_vec).map_err(|e| format!("{e:#}")))
            .collect()
    }
}

enum Net {
    Fast(FastNet),
    Tract(TractNet),
}

impl Net {
    fn load(bytes: &[u8]) -> Result<Self, String> {
        match FastNet::load(bytes) {
            Ok(net) => Ok(Self::Fast(net)),
            Err(reason) => {
                eprintln!("[lunax-vision] slower engine in use: {reason}");
                TractNet::load(bytes).map(Self::Tract)
            }
        }
    }

    fn size(&self) -> usize {
        match self {
            Self::Fast(net) => net.input_size(),
            Self::Tract(net) => net.size,
        }
    }

    fn run(&self, image: Vec<f32>) -> Result<Vec<Vec<f32>>, String> {
        match self {
            Self::Fast(net) => net.run(image),
            Self::Tract(net) => net.run(image),
        }
    }
}

// ---------------------------------------------------------------------------
// Model discovery (parity with runner._find_mediapipe_model)
// ---------------------------------------------------------------------------

fn find_model(filename: &str, env_var: &str) -> Option<PathBuf> {
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Ok(p) = std::env::var(env_var) {
        let p = p.trim();
        if !p.is_empty() {
            candidates.push(PathBuf::from(p));
        }
    }
    if let Some(dir) = std::env::current_exe().ok().and_then(|p| p.parent().map(Path::to_path_buf)) {
        candidates.push(dir.join("models").join(filename));
        candidates.push(dir.join(filename));
    }
    if let Some(home) = std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME")).map(PathBuf::from) {
        candidates.push(home.join(".lunax").join("models").join(filename));
        candidates.push(home.join(".lunax").join("vision-v2").join(filename));
        candidates.push(home.join("Lunax").join("dashboard").join("vendor").join("mediapipe").join(filename));
        candidates.push(home.join("Lunax").join("_internal").join("dashboard").join("vendor").join("mediapipe").join(filename));
    }
    candidates.into_iter().find(|c| c.is_file())
}

pub fn find_hand_landmarker_model() -> Option<PathBuf> {
    find_model("hand_landmarker.task", "LUNAX_VISION_HAND_MODEL")
}

pub fn find_face_landmarker_model() -> Option<PathBuf> {
    find_model("face_landmarker.task", "LUNAX_VISION_FACE_MODEL")
}

// ---------------------------------------------------------------------------
// Image + geometry helpers
// ---------------------------------------------------------------------------

/// Top-down packed RGB8 image.
#[derive(Clone)]
pub struct RgbImage {
    pub width: u32,
    pub height: u32,
    pub data: Vec<u8>,
}

/// Rotated rectangle in image pixel space.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct RotRect {
    pub cx: f32,
    pub cy: f32,
    pub w: f32,
    pub h: f32,
    pub rot: f32,
}

fn normalize_radians(a: f32) -> f32 {
    a - 2.0 * PI * ((a + PI) / (2.0 * PI)).floor()
}

fn sigmoid(v: f32) -> f32 {
    1.0 / (1.0 + (-v.clamp(-100.0, 100.0)).exp())
}

/// Some MediaPipe heads already end in a sigmoid; others emit logits.
fn as_probability(v: f32) -> f32 {
    if (0.0..=1.0).contains(&v) { v } else { sigmoid(v) }
}

fn iou(a: [f32; 4], b: [f32; 4]) -> f32 {
    // [xmin, ymin, xmax, ymax]
    let iw = (a[2].min(b[2]) - a[0].max(b[0])).max(0.0);
    let ih = (a[3].min(b[3]) - a[1].max(b[1])).max(0.0);
    let inter = iw * ih;
    let union = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - inter;
    if union <= 0.0 { 0.0 } else { inter / union }
}

fn rect_bounds(r: &RotRect) -> [f32; 4] {
    [r.cx - r.w / 2.0, r.cy - r.h / 2.0, r.cx + r.w / 2.0, r.cy + r.h / 2.0]
}

/// Bilinear sample of a rotated rect into a `[1, size, size, 3]` tensor with
/// values `lo..hi` and zero (black) border, like ImageToTensorCalculator.
fn crop_to_tensor(img: &RgbImage, rect: &RotRect, size: usize, lo: f32, hi: f32) -> Vec<f32> {
    let (cos, sin) = (rect.rot.cos(), rect.rot.sin());
    let (w, h) = (img.width as i64, img.height as i64);
    let scale = (hi - lo) / 255.0;
    let mut out = vec![lo; size * size * 3];
    let px = |x: i64, y: i64, c: usize| -> f32 {
        if x < 0 || y < 0 || x >= w || y >= h { 0.0 } else { img.data[((y * w + x) * 3) as usize + c] as f32 }
    };
    for v in 0..size {
        let dy = ((v as f32 + 0.5) / size as f32 - 0.5) * rect.h;
        for u in 0..size {
            let dx = ((u as f32 + 0.5) / size as f32 - 0.5) * rect.w;
            let sx = rect.cx + dx * cos - dy * sin - 0.5;
            let sy = rect.cy + dx * sin + dy * cos - 0.5;
            let (x0, y0) = (sx.floor() as i64, sy.floor() as i64);
            let (fx, fy) = (sx - x0 as f32, sy - y0 as f32);
            let o = (v * size + u) * 3;
            for c in 0..3 {
                let top = px(x0, y0, c) * (1.0 - fx) + px(x0 + 1, y0, c) * fx;
                let bot = px(x0, y0 + 1, c) * (1.0 - fx) + px(x0 + 1, y0 + 1, c) * fx;
                out[o + c] = lo + (top * (1.0 - fy) + bot * fy) * scale;
            }
        }
    }
    out
}

/// SsdAnchorsCalculator with fixed anchor size (palm / BlazeFace configs).
fn ssd_anchors(input: usize, strides: &[usize]) -> Vec<[f32; 2]> {
    let mut anchors = Vec::new();
    let mut layer = 0;
    while layer < strides.len() {
        let mut per_cell = 0;
        let mut last = layer;
        while last < strides.len() && strides[last] == strides[layer] {
            per_cell += 2;
            last += 1;
        }
        let grid = input.div_ceil(strides[layer]);
        for y in 0..grid {
            for x in 0..grid {
                for _ in 0..per_cell {
                    anchors.push([(x as f32 + 0.5) / grid as f32, (y as f32 + 0.5) / grid as f32]);
                }
            }
        }
        layer = last;
    }
    anchors
}

#[derive(Clone, Debug)]
struct Detection {
    score: f32,
    /// normalized [xmin, ymin, xmax, ymax] in the letterboxed square
    bbox: [f32; 4],
    keypoints: Vec<[f32; 2]>,
}

struct SsdDetector {
    net: Net,
    anchors: Vec<[f32; 2]>,
    size: usize,
    range: (f32, f32),
    num_keypoints: usize,
}

impl SsdDetector {
    fn new(bytes: &[u8], strides: &[usize], range: (f32, f32), num_keypoints: usize) -> Result<Self, String> {
        let net = Net::load(bytes)?;
        let size = net.size();
        let anchors = ssd_anchors(size, strides);
        Ok(Self { net, anchors, size, range, num_keypoints })
    }

    /// Returns detections in image pixel space plus the letterbox geometry.
    fn detect(&self, img: &RgbImage, min_score: f32) -> Result<Vec<Detection>, String> {
        let side = img.width.max(img.height) as f32;
        let letterbox = RotRect { cx: img.width as f32 / 2.0, cy: img.height as f32 / 2.0, w: side, h: side, rot: 0.0 };
        let input = crop_to_tensor(img, &letterbox, self.size, self.range.0, self.range.1);
        let out = self.net.run(input)?;
        let scores = out.iter().find(|t| t.len() == self.anchors.len()).ok_or("no score output")?;
        let boxes = out.iter().find(|t| t.len() > self.anchors.len()).ok_or("no box output")?;
        let coords = boxes.len() / self.anchors.len().max(1);
        let s = self.size as f32;
        let mut raw: Vec<Detection> = Vec::new();
        for (i, a) in self.anchors.iter().enumerate() {
            let score = sigmoid(scores[i]);
            if score < min_score {
                continue;
            }
            let b = &boxes[i * coords..(i + 1) * coords];
            let (cx, cy) = (b[0] / s + a[0], b[1] / s + a[1]);
            let (w, h) = (b[2] / s, b[3] / s);
            let keypoints = (0..self.num_keypoints)
                .map(|k| [b[4 + 2 * k] / s + a[0], b[5 + 2 * k] / s + a[1]])
                .collect();
            raw.push(Detection { score, bbox: [cx - w / 2.0, cy - h / 2.0, cx + w / 2.0, cy + h / 2.0], keypoints });
        }
        // Weighted non-max suppression (min_suppression_threshold 0.3).
        raw.sort_by(|a, b| b.score.total_cmp(&a.score));
        let mut result = Vec::new();
        while !raw.is_empty() {
            let head = raw[0].clone();
            let (cluster, rest): (Vec<Detection>, Vec<Detection>) = raw.into_iter().partition(|d| iou(head.bbox, d.bbox) > 0.3);
            raw = rest;
            let total: f32 = cluster.iter().map(|d| d.score).sum();
            let mut merged = Detection { score: head.score, bbox: [0.0; 4], keypoints: vec![[0.0; 2]; self.num_keypoints] };
            for d in &cluster {
                let wgt = d.score / total;
                for k in 0..4 {
                    merged.bbox[k] += d.bbox[k] * wgt;
                }
                for (m, p) in merged.keypoints.iter_mut().zip(&d.keypoints) {
                    m[0] += p[0] * wgt;
                    m[1] += p[1] * wgt;
                }
            }
            result.push(merged);
        }
        // Undo the letterbox: normalized square -> image pixels.
        let (pad_x, pad_y) = ((side - img.width as f32) / 2.0, (side - img.height as f32) / 2.0);
        for d in &mut result {
            d.bbox = [d.bbox[0] * side - pad_x, d.bbox[1] * side - pad_y, d.bbox[2] * side - pad_x, d.bbox[3] * side - pad_y];
            for k in &mut d.keypoints {
                *k = [k[0] * side - pad_x, k[1] * side - pad_y];
            }
        }
        Ok(result)
    }
}

/// RectTransformationCalculator (pixel space).
fn transform_rect(cx: f32, cy: f32, w: f32, h: f32, rot: f32, scale: f32, shift_y: f32) -> RotRect {
    let (cos, sin) = (rot.cos(), rot.sin());
    let ncx = cx - h * shift_y * sin;
    let ncy = cy + h * shift_y * cos;
    let long = w.max(h) * scale;
    RotRect { cx: ncx, cy: ncy, w: long, h: long, rot }
}

fn rotation_between(x0: f32, y0: f32, x1: f32, y1: f32) -> f32 {
    normalize_radians(FRAC_PI_2 - (-(y1 - y0)).atan2(x1 - x0))
}

fn palm_to_roi(d: &Detection) -> RotRect {
    let (k0, k2) = (d.keypoints[0], d.keypoints[2]);
    let rot = rotation_between(k0[0], k0[1], k2[0], k2[1]);
    let (cx, cy) = ((d.bbox[0] + d.bbox[2]) / 2.0, (d.bbox[1] + d.bbox[3]) / 2.0);
    transform_rect(cx, cy, d.bbox[2] - d.bbox[0], d.bbox[3] - d.bbox[1], rot, 2.6, -0.5)
}

/// HandLandmarksToRectCalculator + RectTransformation(scale 2.0, shift_y -0.1).
fn landmarks_to_roi(px: &[[f32; 2]]) -> RotRect {
    let x1 = ((px[5][0] + px[13][0]) / 2.0 + px[9][0]) / 2.0;
    let y1 = ((px[5][1] + px[13][1]) / 2.0 + px[9][1]) / 2.0;
    let rot = rotation_between(px[0][0], px[0][1], x1, y1);
    const PARTIAL: [usize; 12] = [0, 1, 2, 3, 5, 6, 9, 10, 13, 14, 17, 18];
    let pts: Vec<[f32; 2]> = PARTIAL.iter().map(|&i| px[i]).collect();
    let (mut minx, mut maxx, mut miny, mut maxy) = (f32::MAX, f32::MIN, f32::MAX, f32::MIN);
    for p in &pts {
        minx = minx.min(p[0]);
        maxx = maxx.max(p[0]);
        miny = miny.min(p[1]);
        maxy = maxy.max(p[1]);
    }
    let (acx, acy) = ((minx + maxx) / 2.0, (miny + maxy) / 2.0);
    let (rc, rs) = ((-rot).cos(), (-rot).sin());
    let (mut pminx, mut pmaxx, mut pminy, mut pmaxy) = (f32::MAX, f32::MIN, f32::MAX, f32::MIN);
    for p in &pts {
        let (ox, oy) = (p[0] - acx, p[1] - acy);
        let (qx, qy) = (ox * rc - oy * rs, ox * rs + oy * rc);
        pminx = pminx.min(qx);
        pmaxx = pmaxx.max(qx);
        pminy = pminy.min(qy);
        pmaxy = pmaxy.max(qy);
    }
    let (pcx, pcy) = ((pminx + pmaxx) / 2.0, (pminy + pmaxy) / 2.0);
    let (c, s) = (rot.cos(), rot.sin());
    let cx = pcx * c - pcy * s + acx;
    let cy = pcx * s + pcy * c + acy;
    transform_rect(cx, cy, pmaxx - pminx, pmaxy - pminy, rot, 2.0, -0.1)
}

// ---------------------------------------------------------------------------
// Public tracker
// ---------------------------------------------------------------------------

#[derive(Clone, Debug)]
pub struct DetectedHand {
    /// Normalized image coordinates (x, y in 0..1; z relative, MediaPipe style).
    pub landmarks: Vec<[f32; 3]>,
    /// Raw MediaPipe category name: "Left" or "Right".
    pub handedness: &'static str,
    pub handedness_score: f32,
    pub presence: f32,
}

/// Normalized face-guard box (x1, y1, x2, y2).
#[derive(Clone, Copy, Debug)]
pub struct FaceBox {
    pub x1: f32,
    pub y1: f32,
    pub x2: f32,
    pub y2: f32,
}

/// Tracked frames between two background searches for another hand.
const PALM_SEARCH_STRIDE: u32 = 5;
/// Weight of the newest frame in a hand's left/right estimate.
const HANDEDNESS_BLEND: f32 = 0.25;

#[derive(Clone, Copy, Debug)]
struct TrackedHand {
    roi: RotRect,
    /// Smoothed probability of "Right"; `None` until the first landmark pass.
    right: Option<f32>,
}

/// Runs the palm detector off the capture thread, one frame at a time.
struct PalmSearch {
    jobs: mpsc::Sender<(RgbImage, f32)>,
    found: mpsc::Receiver<Vec<RotRect>>,
    busy: bool,
}

impl PalmSearch {
    fn spawn(palm: Arc<SsdDetector>) -> Option<Self> {
        let (jobs, queue) = mpsc::channel::<(RgbImage, f32)>();
        let (send, found) = mpsc::channel();
        std::thread::Builder::new()
            .name("lunax-vision-palms".into())
            .spawn(move || {
                for (img, min_score) in queue {
                    let palms = palm.detect(&img, min_score).unwrap_or_default();
                    if send.send(palms.iter().map(palm_to_roi).collect()).is_err() {
                        break;
                    }
                }
            })
            .ok()?;
        Some(Self { jobs, found, busy: false })
    }

    fn take(&mut self) -> Vec<RotRect> {
        match self.found.try_recv() {
            Ok(rois) => {
                self.busy = false;
                rois
            }
            Err(_) => Vec::new(),
        }
    }

    fn submit(&mut self, img: &RgbImage, min_score: f32) {
        if !self.busy {
            self.busy = self.jobs.send((img.clone(), min_score)).is_ok();
        }
    }
}

pub struct HandTracker {
    palm: Arc<SsdDetector>,
    search: Option<PalmSearch>,
    frames_since_search: u32,
    landmark: Net,
    landmark_size: usize,
    face: Option<SsdDetector>,
    tracked: Vec<TrackedHand>,
    pub num_hands: usize,
    pub min_detection_confidence: f32,
    pub min_presence_confidence: f32,
}

impl HandTracker {
    pub fn load(hand_task: &Path, face_task: Option<&Path>) -> Result<Self, String> {
        let palm = Arc::new(SsdDetector::new(&read_task_entry(hand_task, "hand_detector.tflite")?, &[8, 16, 16, 16], (0.0, 1.0), 7)?);
        let landmark = Net::load(&read_task_entry(hand_task, "hand_landmarks_detector.tflite")?)?;
        let landmark_size = landmark.size();
        // Face guard is best-effort: a broken/missing face bundle never blocks hands.
        let face = face_task
            .and_then(|p| read_task_entry(p, "face_detector.tflite").ok())
            .and_then(|b| SsdDetector::new(&b, &[8, 16, 16, 16], (-1.0, 1.0), 6).ok());
        Ok(Self {
            palm,
            search: None,
            frames_since_search: 0,
            landmark,
            landmark_size,
            face,
            tracked: Vec::new(),
            num_hands: 2,
            min_detection_confidence: 0.5,
            min_presence_confidence: 0.5,
        })
    }

    pub fn has_face_detector(&self) -> bool {
        self.face.is_some()
    }

    pub fn reset(&mut self) {
        self.tracked.clear();
    }

    /// Searches this frame when nothing is tracked yet; otherwise hands back what
    /// the background search found and gives it a newer frame now and then.
    fn find_new_palms(&mut self, img: &RgbImage, tracked: usize) -> Result<Vec<RotRect>, String> {
        let pending = self.search.as_mut().map(PalmSearch::take).unwrap_or_default();
        if tracked == 0 {
            self.frames_since_search = 0;
            return Ok(self.palm.detect(img, self.min_detection_confidence)?.iter().map(palm_to_roi).collect());
        }
        if tracked >= self.num_hands {
            return Ok(Vec::new());
        }
        self.frames_since_search += 1;
        if self.frames_since_search >= PALM_SEARCH_STRIDE {
            self.frames_since_search = 0;
            if self.search.is_none() {
                self.search = PalmSearch::spawn(Arc::clone(&self.palm));
            }
            if let Some(search) = &mut self.search {
                search.submit(img, self.min_detection_confidence);
            }
        }
        Ok(pending)
    }

    pub fn process(&mut self, img: &RgbImage) -> Result<Vec<DetectedHand>, String> {
        let mut candidates: Vec<TrackedHand> = std::mem::take(&mut self.tracked);
        for roi in self.find_new_palms(img, candidates.len())? {
            if candidates.len() < self.num_hands && !candidates.iter().any(|c| iou(rect_bounds(&c.roi), rect_bounds(&roi)) > 0.5) {
                candidates.push(TrackedHand { roi, right: None });
            }
        }
        let (w, h) = (img.width as f32, img.height as f32);
        let mut hands: Vec<(DetectedHand, TrackedHand)> = Vec::new();
        for TrackedHand { roi, right: known } in candidates {
            let input = crop_to_tensor(img, &roi, self.landmark_size, 0.0, 1.0);
            let out = self.landmark.run(input)?;
            let [lms, presence, right, ..] = out.as_slice() else { return Err("unexpected landmark outputs".into()) };
            let (presence, right) = (as_probability(presence[0]), as_probability(right[0]));
            if presence < self.min_presence_confidence || lms.len() < 63 {
                continue;
            }
            let s = self.landmark_size as f32;
            let (cos, sin) = (roi.rot.cos(), roi.rot.sin());
            let mut pix = Vec::with_capacity(21);
            let mut landmarks = Vec::with_capacity(21);
            for k in 0..21 {
                let dx = (lms[k * 3] / s - 0.5) * roi.w;
                let dy = (lms[k * 3 + 1] / s - 0.5) * roi.h;
                let px = roi.cx + dx * cos - dy * sin;
                let py = roi.cy + dx * sin + dy * cos;
                pix.push([px, py]);
                landmarks.push([px / w, py / h, lms[k * 3 + 2] / s * roi.w / w]);
            }
            let right = known.map_or(right, |k| k + (right - k) * HANDEDNESS_BLEND);
            let next = TrackedHand { roi: landmarks_to_roi(&pix), right: Some(right) };
            let (handedness, handedness_score) = if right > 0.5 { ("Right", right) } else { ("Left", 1.0 - right) };
            hands.push((DetectedHand { landmarks, handedness, handedness_score, presence }, next));
        }
        // Drop duplicates that converged onto the same hand.
        hands.sort_by(|a, b| b.0.presence.total_cmp(&a.0.presence));
        let mut kept: Vec<(DetectedHand, TrackedHand)> = Vec::new();
        for (hand, next) in hands {
            if !kept.iter().any(|(_, k)| iou(rect_bounds(&k.roi), rect_bounds(&next.roi)) > 0.5) {
                kept.push((hand, next));
            }
        }
        self.tracked = kept.iter().map(|(_, t)| *t).collect();
        Ok(kept.into_iter().map(|(h, _)| h).collect())
    }

    /// Largest face box (normalized), or None when no face detector/face.
    pub fn detect_face(&self, img: &RgbImage) -> Option<FaceBox> {
        let det = self.face.as_ref()?.detect(img, 0.5).ok()?;
        let (w, h) = (img.width as f32, img.height as f32);
        det.iter()
            .max_by(|a, b| {
                let area = |d: &Detection| (d.bbox[2] - d.bbox[0]) * (d.bbox[3] - d.bbox[1]);
                area(a).total_cmp(&area(b))
            })
            .map(|d| FaceBox {
                x1: (d.bbox[0] / w).clamp(0.0, 1.0),
                y1: (d.bbox[1] / h).clamp(0.0, 1.0),
                x2: (d.bbox[2] / w).clamp(0.0, 1.0),
                y2: (d.bbox[3] / h).clamp(0.0, 1.0),
            })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn real_model() -> Option<PathBuf> {
        find_hand_landmarker_model()
    }

    #[test]
    fn anchor_counts_match_mediapipe_configs() {
        assert_eq!(ssd_anchors(192, &[8, 16, 16, 16]).len(), 2016);
        assert_eq!(ssd_anchors(128, &[8, 16, 16, 16]).len(), 896);
    }

    #[test]
    fn rotation_is_zero_for_upright_hand_and_quarter_turn_for_right_pointing() {
        assert!(rotation_between(100.0, 200.0, 100.0, 100.0).abs() < 1e-5);
        assert!((rotation_between(100.0, 100.0, 200.0, 100.0) - FRAC_PI_2).abs() < 1e-5);
    }

    /// `LUNAX_VISION_BENCH_IMAGE=<jpeg>` slides that picture across a 640x480
    /// frame and prints how long each stage of tracking takes.
    #[test]
    fn bench_moving_hand() {
        let (Some(path), Ok(picture)) = (real_model(), std::env::var("LUNAX_VISION_BENCH_IMAGE")) else { return };
        let hand = image::open(&picture).expect("bench image").to_rgb8();
        let mut tracker = HandTracker::load(&path, find_face_landmarker_model().as_deref()).expect("load");
        tracker.min_detection_confidence = 0.5;
        tracker.min_presence_confidence = 0.5;
        let frame = |ox: i64| {
            let mut data = vec![60u8; 640 * 480 * 3];
            for (x, y, px) in hand.enumerate_pixels() {
                let (fx, fy) = (x as i64 + ox, y as i64 + 60);
                if (0..640).contains(&fx) && (0..480).contains(&fy) {
                    data[((fy * 640 + fx) * 3) as usize..][..3].copy_from_slice(&px.0);
                }
            }
            RgbImage { width: 640, height: 480, data }
        };
        for limit in [1usize, 2] {
            tracker.reset();
            tracker.num_hands = limit;
            let (mut times, mut found) = (Vec::new(), 0);
            for i in 0..40 {
                let img = frame(100 + i * 3);
                let t = std::time::Instant::now();
                let hands = tracker.process(&img).expect("process");
                times.push(t.elapsed().as_secs_f64() * 1000.0);
                found += usize::from(!hands.is_empty());
            }
            times.sort_by(f64::total_cmp);
            eprintln!("num_hands={limit}: seen in {found}/40, median {:.1} ms, p95 {:.1} ms", times[20], times[37]);
        }
        let img = frame(100);
        let t = std::time::Instant::now();
        for _ in 0..10 {
            tracker.detect_face(&img);
        }
        eprintln!("face: {:.1} ms", t.elapsed().as_secs_f64() * 100.0);
    }

    /// `LUNAX_VISION_HANDS_DIR` holds MediaPipe's own sample photos.
    #[test]
    fn real_photos_give_the_hand_a_person_would_name() {
        let (Some(path), Ok(dir)) = (real_model(), std::env::var("LUNAX_VISION_HANDS_DIR")) else { return };
        let mut tracker = HandTracker::load(&path, None).expect("load");
        for (photo, name) in [("left_hands.jpg", "Left"), ("right_hands.jpg", "Right"), ("victory.jpg", "Right")] {
            let picture = image::open(Path::new(&dir).join(photo)).expect("photo").to_rgb8();
            let img = RgbImage { width: picture.width(), height: picture.height(), data: picture.into_raw() };
            tracker.reset();
            let hands = tracker.process(&img).expect("process");
            assert!(!hands.is_empty(), "{photo}: no hand found");
            assert!(hands.iter().all(|h| h.handedness == name), "{photo}: {:?}", hands.iter().map(|h| h.handedness).collect::<Vec<_>>());
        }
    }

    #[test]
    fn real_model_runs_full_pipeline() {
        let Some(path) = real_model() else {
            eprintln!("hand_landmarker.task missing, skipping");
            return;
        };
        let face = find_face_landmarker_model();
        let mut tracker = HandTracker::load(&path, face.as_deref()).expect("load real model");
        assert_eq!(tracker.palm.anchors.len(), 2016);
        assert_eq!(tracker.landmark_size, 224);

        // Uniform gray frame: honest pipeline must report no hands.
        let img = RgbImage { width: 640, height: 480, data: vec![128; 640 * 480 * 3] };
        let t0 = std::time::Instant::now();
        let hands = tracker.process(&img).expect("process");
        eprintln!("gray frame: {} hands in {:?} (face detector: {})", hands.len(), t0.elapsed(), tracker.has_face_detector());
        assert!(hands.is_empty());

        // Force the landmark stage on a fixed ROI to validate output decoding.
        tracker.tracked = vec![TrackedHand { roi: RotRect { cx: 320.0, cy: 240.0, w: 300.0, h: 300.0, rot: 0.0 }, right: None }];
        tracker.min_presence_confidence = 0.0;
        let forced = tracker.process(&img).expect("forced landmark run");
        assert_eq!(forced.len(), 1);
        let hand = &forced[0];
        assert_eq!(hand.landmarks.len(), 21);
        assert!((0.0..=1.0).contains(&hand.presence));
        assert!(hand.presence < 0.5, "gray frame must not look like a hand (presence {})", hand.presence);
        eprintln!("forced ROI presence {:.4} handedness {} {:.3}", hand.presence, hand.handedness, hand.handedness_score);
        assert!(tracker.detect_face(&img).is_none());
    }
}
