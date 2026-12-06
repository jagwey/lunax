//! Signal filtering and hand-geometry primitives (1:1 port of filters.py).

use crate::protocol::{FaceGuardRegion, HandLandmarkPoint};
use std::f64::consts::PI;

pub fn clamp01(value: f64) -> f64 {
    if !value.is_finite() {
        return 0.0;
    }
    value.clamp(0.0, 1.0)
}

fn smoothing_factor(dt_sec: f64, cutoff_hz: f64) -> f64 {
    let r = 2.0 * PI * cutoff_hz.max(0.01) * dt_sec;
    r / (r + 1.0)
}

/// Adaptive 1D One-Euro filter eliminating jitter while preserving fast motion.
#[derive(Clone, Debug)]
pub struct OneEuroFilter1D {
    pub min_cutoff: f64,
    pub beta: f64,
    pub d_cutoff: f64,
    x_prev: Option<f64>,
    dx_prev: f64,
    t_prev_sec: Option<f64>,
}

impl Default for OneEuroFilter1D {
    fn default() -> Self {
        Self::new(1.2, 0.25, 1.0)
    }
}

impl OneEuroFilter1D {
    pub fn new(min_cutoff: f64, beta: f64, d_cutoff: f64) -> Self {
        Self {
            min_cutoff: min_cutoff.max(0.01),
            beta: beta.max(0.0),
            d_cutoff: d_cutoff.max(0.01),
            x_prev: None,
            dx_prev: 0.0,
            t_prev_sec: None,
        }
    }

    pub fn configure(&mut self, min_cutoff: f64, beta: f64, d_cutoff: Option<f64>) {
        self.min_cutoff = min_cutoff.max(0.01);
        self.beta = beta.max(0.0);
        if let Some(d) = d_cutoff {
            self.d_cutoff = d.max(0.01);
        }
    }

    pub fn reset(&mut self) {
        self.x_prev = None;
        self.dx_prev = 0.0;
        self.t_prev_sec = None;
    }

    pub fn last_value(&self) -> Option<f64> {
        self.x_prev
    }

    pub fn filter(&mut self, value: f64, timestamp_sec: f64) -> f64 {
        let (Some(x_prev), Some(t_prev)) = (self.x_prev, self.t_prev_sec) else {
            self.x_prev = Some(value);
            self.dx_prev = 0.0;
            self.t_prev_sec = Some(timestamp_sec);
            return value;
        };
        let raw_dt = timestamp_sec - t_prev;
        let dt = if raw_dt > 1e-4 { raw_dt } else { 1.0 / 60.0 };
        let a_d = smoothing_factor(dt, self.d_cutoff);
        let dx = (value - x_prev) / dt;
        let dx_hat = a_d * dx + (1.0 - a_d) * self.dx_prev;
        let cutoff = self.min_cutoff + self.beta * dx_hat.abs();
        let a = smoothing_factor(dt, cutoff);
        let x_hat = a * value + (1.0 - a) * x_prev;
        self.x_prev = Some(x_hat);
        self.dx_prev = dx_hat;
        self.t_prev_sec = Some(timestamp_sec);
        x_hat
    }
}

/// Two independent One-Euro filters for a 2D point.
#[derive(Clone, Debug, Default)]
pub struct OneEuroPoint2DFilter {
    pub x: OneEuroFilter1D,
    pub y: OneEuroFilter1D,
}

impl OneEuroPoint2DFilter {
    pub fn new(min_cutoff: f64, beta: f64, d_cutoff: f64) -> Self {
        Self { x: OneEuroFilter1D::new(min_cutoff, beta, d_cutoff), y: OneEuroFilter1D::new(min_cutoff, beta, d_cutoff) }
    }
    pub fn configure(&mut self, min_cutoff: f64, beta: f64, d_cutoff: Option<f64>) {
        self.x.configure(min_cutoff, beta, d_cutoff);
        self.y.configure(min_cutoff, beta, d_cutoff);
    }
    pub fn reset(&mut self) {
        self.x.reset();
        self.y.reset();
    }
    pub fn filter(&mut self, x: f64, y: f64, timestamp_sec: f64) -> (f64, f64) {
        (self.x.filter(x, timestamp_sec), self.y.filter(y, timestamp_sec))
    }
}

pub fn dist2d(a: &HandLandmarkPoint, b: &HandLandmarkPoint) -> f64 {
    (a.x - b.x).hypot(a.y - b.y)
}

pub fn dist3d(a: &HandLandmarkPoint, b: &HandLandmarkPoint) -> f64 {
    let (dx, dy, dz) = (a.x - b.x, a.y - b.y, a.z - b.z);
    (dx * dx + dy * dy + dz * dz).sqrt()
}

pub fn cos_angle(a: &HandLandmarkPoint, b: &HandLandmarkPoint, c: &HandLandmarkPoint, use_z: bool) -> f64 {
    let (v1x, v1y) = (a.x - b.x, a.y - b.y);
    let (v2x, v2y) = (c.x - b.x, c.y - b.y);
    let (n1, n2, dot) = if use_z {
        let (v1z, v2z) = (a.z - b.z, c.z - b.z);
        (
            (v1x * v1x + v1y * v1y + v1z * v1z).sqrt(),
            (v2x * v2x + v2y * v2y + v2z * v2z).sqrt(),
            v1x * v2x + v1y * v2y + v1z * v2z,
        )
    } else {
        (v1x.hypot(v1y), v2x.hypot(v2y), v1x * v2x + v1y * v2y)
    };
    if n1 <= 1e-6 || n2 <= 1e-6 {
        return 0.0;
    }
    (dot / (n1 * n2)).clamp(-1.0, 1.0)
}

/// 3D palm scale from wrist (0), index MCP (5), middle MCP (9), pinky MCP (17).
pub fn compute_palm_scale(lm: &[HandLandmarkPoint]) -> f64 {
    if lm.len() < 18 {
        return 0.0;
    }
    dist3d(&lm[0], &lm[9]).max(dist3d(&lm[5], &lm[17])).max(dist3d(&lm[0], &lm[5]))
}

const PALM_INDICES: [usize; 5] = [0, 5, 9, 13, 17];
const FINGERTIP_INDICES: [usize; 5] = [4, 8, 12, 16, 20];

/// Mean (x, y) of the palm anchor landmarks.
pub fn palm_center_2d(hand: &[HandLandmarkPoint]) -> Option<(f64, f64)> {
    if hand.len() < 21 {
        return None;
    }
    let n = PALM_INDICES.len() as f64;
    let cx = PALM_INDICES.iter().map(|&i| hand[i].x).sum::<f64>() / n;
    let cy = PALM_INDICES.iter().map(|&i| hand[i].y).sum::<f64>() / n;
    Some((cx, cy))
}

/// Face exclusion zone: a face box or a circle around a chin / mouth point.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum FaceZone {
    Box(FaceGuardRegion),
    Circle { x: f64, y: f64, radius: f64 },
}

/// Returns true when the hand rests near the face, cheek, chin, or mouth zone.
pub fn is_hand_near_face_guard(hand: &[HandLandmarkPoint], zone: Option<&FaceZone>) -> bool {
    let Some(zone) = zone else { return false };
    let Some((palm_cx, palm_cy)) = palm_center_2d(hand) else { return false };

    match *zone {
        FaceZone::Circle { x: cx, y: cy, radius } => {
            let radius = radius.max(0.02);
            if (palm_cx - cx).hypot(palm_cy - cy) <= radius {
                return true;
            }
            let tips_near = FINGERTIP_INDICES
                .iter()
                .filter(|&&i| (hand[i].x - cx).hypot(hand[i].y - cy) <= radius)
                .count();
            tips_near >= 2
        }
        FaceZone::Box(face) => {
            let (x1, x2) = (face.x1.min(face.x2), face.x1.max(face.x2));
            let (y1, y2) = (face.y1.min(face.y2), face.y1.max(face.y2));
            let chin_bottom = match face.chin_y {
                Some(c) => y2.max(c),
                None => y2 + (y2 - y1) * 0.30,
            };
            let inside = |px: f64, py: f64, bottom: f64| x1 <= px && px <= x2 && y1 <= py && py <= bottom;
            if inside(palm_cx, palm_cy, chin_bottom) {
                return true;
            }
            let tips_inside = FINGERTIP_INDICES.iter().filter(|&&i| inside(hand[i].x, hand[i].y, y2)).count();
            tips_inside >= 2
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Finger {
    Thumb,
    Index,
    Middle,
    Ring,
    Pinky,
}

fn finger_joints(f: Finger) -> (usize, usize, usize, usize) {
    match f {
        Finger::Index => (5, 6, 7, 8),
        Finger::Middle => (9, 10, 11, 12),
        Finger::Ring => (13, 14, 15, 16),
        Finger::Pinky | Finger::Thumb => (17, 18, 19, 20),
    }
}

pub fn is_finger_extended(lm: &[HandLandmarkPoint], name: Finger, palm_scale: f64) -> bool {
    let wrist = &lm[0];
    if name == Finger::Thumb {
        let (tip, ip) = (&lm[4], &lm[3]);
        let tip_w = dist2d(tip, wrist);
        let ip_w = dist2d(ip, wrist);
        let away_idx = dist2d(tip, &lm[5]) > palm_scale * 0.45;
        let away_mid = dist2d(tip, &lm[9]) > palm_scale * 0.42;
        let away_pinky = dist2d(tip, &lm[17]) > palm_scale * 0.45;
        return tip_w > ip_w * 1.06 && away_idx && (away_mid || away_pinky);
    }
    let (mcp_i, pip_i, _dip, tip_i) = finger_joints(name);
    let (mcp, pip, tip) = (&lm[mcp_i], &lm[pip_i], &lm[tip_i]);
    let tip_w = dist2d(tip, wrist);
    let pip_w = dist2d(pip, wrist);
    let mcp_w = dist2d(mcp, wrist);
    let tip_mcp = dist2d(tip, mcp);
    let pip_mcp = dist2d(pip, mcp);
    let ang2d = cos_angle(mcp, pip, tip, false);
    if tip_w > pip_w * 1.10 && tip_mcp > pip_mcp.max(1e-5) * 1.08 && ang2d < 0.0 {
        return true;
    }
    if (tip.z - mcp.z).abs() > 0.015 {
        let tip_mcp3 = dist3d(tip, mcp);
        let pip_mcp3 = dist3d(pip, mcp);
        let ang3d = cos_angle(mcp, pip, tip, true);
        if tip_mcp3 > pip_mcp3.max(1e-5) * 1.22 && ang3d < -0.35 && tip_w >= mcp_w * 0.88 {
            return true;
        }
    }
    false
}

pub fn is_finger_folded(lm: &[HandLandmarkPoint], name: Finger) -> bool {
    let (_, pip_i, _, tip_i) = finger_joints(name);
    dist2d(&lm[tip_i], &lm[0]) < dist2d(&lm[pip_i], &lm[0]) * 1.04
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ClassifiedHandPose {
    pub pose: &'static str,
    pub confidence: f64,
    pub palm_scale: f64,
    pub pinch_norm: f64,
    pub middle_pinch_norm: f64,
    pub index_extended: bool,
    pub middle_extended: bool,
    pub ring_extended: bool,
    pub pinky_extended: bool,
    pub thumb_extended: bool,
}

pub fn classify_hand_pose(
    lm: &[HandLandmarkPoint],
    prev_pinch: bool,
    prev_middle_pinch: bool,
    enter_threshold: f64,
    exit_threshold: f64,
) -> ClassifiedHandPose {
    if lm.len() < 21 {
        return ClassifiedHandPose {
            pose: "none",
            confidence: 0.0,
            palm_scale: 0.0,
            pinch_norm: 9.9,
            middle_pinch_norm: 9.9,
            index_extended: false,
            middle_extended: false,
            ring_extended: false,
            pinky_extended: false,
            thumb_extended: false,
        };
    }
    let raw_palm_scale = compute_palm_scale(lm);
    let palm_scale = raw_palm_scale.max(0.02);
    let index_ext = is_finger_extended(lm, Finger::Index, palm_scale);
    let middle_ext = is_finger_extended(lm, Finger::Middle, palm_scale);
    let ring_ext = is_finger_extended(lm, Finger::Ring, palm_scale);
    let pinky_ext = is_finger_extended(lm, Finger::Pinky, palm_scale);
    let thumb_ext = is_finger_extended(lm, Finger::Thumb, palm_scale);
    let fingers_up = [index_ext, middle_ext, ring_ext, pinky_ext].iter().filter(|b| **b).count();

    let wrist = &lm[0];
    let thumb_tip = &lm[4];
    let thumb_mcp = &lm[2];
    let index_mcp = &lm[5];
    let index_tip = &lm[8];
    let middle_mcp = &lm[9];
    let middle_tip = &lm[12];

    let pinch_dist = dist2d(thumb_tip, index_tip);
    let middle_dist = dist2d(thumb_tip, middle_tip);
    let pinch_norm = pinch_dist / palm_scale;
    let mid_norm = middle_dist / palm_scale;

    let pinch_dz_ok = (thumb_tip.z - index_tip.z).abs() < palm_scale * 0.70;
    let mid_dz_ok = (thumb_tip.z - middle_tip.z).abs() < palm_scale * 0.70;

    let eff_exit = (enter_threshold + 0.05).max(exit_threshold);
    let idx_lim = if prev_pinch { eff_exit } else { enter_threshold };
    let mid_lim = if prev_middle_pinch { eff_exit } else { enter_threshold };

    let all_folded = !index_ext
        && !middle_ext
        && !ring_ext
        && !pinky_ext
        && is_finger_folded(lm, Finger::Index)
        && is_finger_folded(lm, Finger::Middle)
        && is_finger_folded(lm, Finger::Ring)
        && is_finger_folded(lm, Finger::Pinky);

    let index_loop_ok = index_ext
        || (dist2d(index_tip, index_mcp) > palm_scale * 0.40
            && dist2d(index_tip, wrist) > dist2d(index_mcp, wrist) * 1.05);
    let middle_loop_ok = middle_ext
        || (dist2d(middle_tip, middle_mcp) > palm_scale * 0.40
            && dist2d(middle_tip, wrist) > dist2d(middle_mcp, wrist) * 1.05);

    let mut index_hit = pinch_dz_ok && pinch_norm <= idx_lim && index_loop_ok && !all_folded;
    let mut middle_hit = mid_dz_ok && mid_norm <= mid_lim && middle_loop_ok && !all_folded;
    if index_hit && middle_hit {
        if pinch_dist <= middle_dist {
            middle_hit = false;
        } else {
            index_hit = false;
        }
    }

    let mut pose = "none";
    let mut confidence = 0.0;
    if index_hit {
        pose = "pinch";
        confidence = (0.84 + (idx_lim - pinch_norm).max(0.0) * 0.50).min(0.98);
    } else if middle_hit {
        pose = "middle_pinch";
        confidence = (0.84 + (mid_lim - mid_norm).max(0.0) * 0.50).min(0.98);
    } else if fingers_up == 4 || (fingers_up == 3 && index_ext && middle_ext && ring_ext) {
        pose = "open_palm";
        confidence = if fingers_up == 4 { 0.92 } else { 0.84 };
    } else if index_ext
        && pinky_ext
        && !middle_ext
        && !ring_ext
        && is_finger_folded(lm, Finger::Middle)
        && is_finger_folded(lm, Finger::Ring)
    {
        pose = "spider";
        confidence = 0.90;
    } else if thumb_ext && fingers_up == 0 && pinch_norm > 0.48 && mid_norm > 0.48 {
        let dy = thumb_tip.y - wrist.y;
        let tdy = (thumb_tip.y - thumb_mcp.y).abs();
        let tdx = (thumb_tip.x - thumb_mcp.x).abs();
        if dy > palm_scale * 0.38 && tdy > (palm_scale * 0.22).max(tdx * 1.15) {
            pose = "thumb_down";
            confidence = 0.88;
        } else {
            pose = "fist";
            confidence = 0.86;
        }
    } else if fingers_up == 0 {
        pose = "fist";
        confidence = 0.90;
    } else if index_ext && middle_ext && !ring_ext && !pinky_ext {
        pose = "two";
        confidence = 0.88;
    } else if index_ext && !middle_ext && !ring_ext && !pinky_ext {
        pose = "point";
        confidence = 0.89;
    }

    ClassifiedHandPose {
        pose,
        confidence,
        palm_scale: raw_palm_scale,
        pinch_norm,
        middle_pinch_norm: mid_norm,
        index_extended: index_ext,
        middle_extended: middle_ext,
        ring_extended: ring_ext,
        pinky_extended: pinky_ext,
        thumb_extended: thumb_ext,
    }
}

#[cfg(test)]
pub mod test_support {
    use crate::protocol::HandLandmarkPoint;

    #[derive(Clone, Copy, Default)]
    pub struct HandSpec {
        pub cx: f64,
        pub cy: f64,
        pub s: f64,
        pub index: bool,
        pub middle: bool,
        pub ring: bool,
        pub pinky: bool,
        pub thumb_out: bool,
        pub thumb_down: bool,
        pub pinch_norm: Option<f64>,
        pub middle_pinch: Option<f64>,
        pub index_tip_dx: f64,
        pub index_tip_dy: f64,
        pub z_gap: f64,
    }

    impl HandSpec {
        pub fn new() -> Self {
            Self { cx: 0.5, cy: 0.5, s: 0.12, ..Default::default() }
        }
        pub fn at(mut self, cx: f64, cy: f64) -> Self {
            self.cx = cx;
            self.cy = cy;
            self
        }
        pub fn fingers(mut self, index: bool, middle: bool, ring: bool, pinky: bool) -> Self {
            self.index = index;
            self.middle = middle;
            self.ring = ring;
            self.pinky = pinky;
            self
        }
    }

    /// Port of `make_hand_landmarks` from test_vision_v2.py.
    pub fn make_hand_landmarks(spec: HandSpec) -> Vec<HandLandmarkPoint> {
        let HandSpec { cx, cy, s, .. } = spec;
        let mut pts = vec![HandLandmarkPoint::new(cx, cy, 0.0); 21];
        let p = |dx: f64, dy: f64| HandLandmarkPoint::new(cx + dx * s, cy + dy * s, 0.0);
        pts[0] = HandLandmarkPoint::new(cx, cy + s, 0.0);
        pts[1] = p(-0.32, 0.72);
        pts[2] = p(-0.48, 0.45);
        if spec.thumb_down {
            pts[3] = p(-0.55, 1.18);
            pts[4] = p(-0.58, 1.65);
        } else if spec.thumb_out {
            pts[3] = p(-0.72, 0.20);
            pts[4] = p(-0.96, -0.05);
        } else {
            pts[3] = p(-0.36, 0.35);
            pts[4] = p(-0.26, 0.32);
        }
        let fingers = [(5usize, -0.32, spec.index), (9, 0.0, spec.middle), (13, 0.30, spec.ring), (17, 0.58, spec.pinky)];
        for (mcp, off, ext) in fingers {
            let bx = cx + off * s;
            pts[mcp] = HandLandmarkPoint::new(bx, cy, 0.0);
            let (pip, dip, tip) = if ext { (-0.45, -0.80, -1.12) } else { (-0.25, 0.08, 0.24) };
            pts[mcp + 1] = HandLandmarkPoint::new(bx, cy + pip * s, 0.0);
            pts[mcp + 2] = HandLandmarkPoint::new(bx, cy + dip * s, 0.0);
            pts[mcp + 3] = HandLandmarkPoint::new(bx, cy + tip * s, 0.0);
        }
        if spec.index_tip_dx != 0.0 || spec.index_tip_dy != 0.0 {
            pts[8].x += spec.index_tip_dx;
            pts[8].y += spec.index_tip_dy;
        }
        if let Some(pn) = spec.pinch_norm {
            let p8 = pts[8];
            pts[4] = HandLandmarkPoint::new(p8.x - pn * s, p8.y, spec.z_gap);
        }
        if let Some(mp) = spec.middle_pinch {
            let p12 = pts[12];
            pts[4] = HandLandmarkPoint::new(p12.x - mp * s, p12.y, spec.z_gap);
        }
        pts
    }
}

#[cfg(test)]
mod tests {
    use super::test_support::*;
    use super::*;

    #[test]
    fn one_euro_suppresses_jitter_and_tracks_ramp() {
        let mut f = OneEuroFilter1D::new(1.0, 0.25, 1.0);
        let mut max_dev: f64 = 0.0;
        for i in 0..30 {
            let jitter = if i % 2 == 0 { 0.015 } else { -0.015 };
            let out = f.filter(0.5 + jitter, i as f64 / 60.0);
            if i >= 10 {
                max_dev = max_dev.max((out - 0.5).abs());
            }
        }
        assert!(max_dev < 0.008, "max_dev={max_dev}");
        f.reset();
        assert!(f.last_value().is_none());

        let mut fast = f;
        let mut slow = OneEuroFilter1D::new(1.0, 0.0, 1.0);
        fast.filter(0.1, 0.0);
        slow.filter(0.1, 0.0);
        let (mut a, mut b) = (0.0, 0.0);
        for i in 1..=10 {
            let v = 0.1 + i as f64 * 0.07;
            a = fast.filter(v, i as f64 / 60.0);
            b = slow.filter(v, i as f64 / 60.0);
        }
        assert!(a > 0.55, "a={a}");
        assert!(a - b > 0.10, "a={a} b={b}");
    }

    #[test]
    fn palm_scale_ratio() {
        let small = make_hand_landmarks(HandSpec { s: 0.10, ..HandSpec::new() });
        let big = make_hand_landmarks(HandSpec { s: 0.20, ..HandSpec::new() });
        let ratio = compute_palm_scale(&big) / compute_palm_scale(&small);
        assert!((ratio - 2.0).abs() < 1e-6);
    }

    #[test]
    fn face_guard_box_and_circle() {
        let face = FaceZone::Box(FaceGuardRegion { x1: 0.35, y1: 0.15, x2: 0.65, y2: 0.45, chin_y: None });
        let mouth = make_hand_landmarks(HandSpec { cx: 0.5, cy: 0.35, s: 0.08, ..HandSpec::new() }.fingers(true, false, false, false));
        assert!(is_hand_near_face_guard(&mouth, Some(&face)));
        let chin = make_hand_landmarks(HandSpec { cx: 0.5, cy: 0.49, s: 0.08, ..HandSpec::new() }.fingers(true, false, false, false));
        assert!(is_hand_near_face_guard(&chin, Some(&face)));
        let far = make_hand_landmarks(HandSpec { cx: 0.85, cy: 0.80, s: 0.08, ..HandSpec::new() }.fingers(true, false, false, false));
        assert!(!is_hand_near_face_guard(&far, Some(&face)));
        let circle = FaceZone::Circle { x: 0.5, y: 0.5, radius: 0.12 };
        assert!(is_hand_near_face_guard(&chin, Some(&circle)));
        assert!(!is_hand_near_face_guard(&far, Some(&circle)));
    }

    #[test]
    fn phantom_z_pinch_rejected() {
        let lm = make_hand_landmarks(HandSpec { pinch_norm: Some(0.15), z_gap: 0.2, ..HandSpec::new().fingers(true, false, false, false) });
        let pose = classify_hand_pose(&lm, false, false, 0.30, 0.48);
        assert_ne!(pose.pose, "pinch");
    }

    #[test]
    fn classifies_basic_poses() {
        let cls = |spec: HandSpec| classify_hand_pose(&make_hand_landmarks(spec), false, false, 0.30, 0.48).pose;
        assert_eq!(cls(HandSpec::new().fingers(true, false, false, false)), "point");
        assert_eq!(cls(HandSpec::new().fingers(true, true, false, false)), "two");
        assert_eq!(cls(HandSpec::new().fingers(true, true, true, true)), "open_palm");
        assert_eq!(cls(HandSpec::new()), "fist");
        assert_eq!(cls(HandSpec::new().fingers(true, false, false, true)), "spider");
        assert_eq!(cls(HandSpec { pinch_norm: Some(0.15), ..HandSpec::new().fingers(true, false, false, false) }), "pinch");
    }
}
