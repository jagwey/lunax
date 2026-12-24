//! Small CPU executor for the MediaPipe hand and face networks.
//!
//! tract runs these models correctly but spends most of a frame in scalar
//! depthwise convolutions. This runs the handful of ops they use on NHWC `f32`
//! tensors with AVX2 where the CPU has it. A model with any other op is left to
//! tract (see `tracker::Net`).

use tract_tflite::tflite;

const RELU6: i8 = 3;
const FLOAT32: i8 = 0;
const FLOAT16: i8 = 1;
const INT32: i8 = 2;

#[derive(Clone, Copy, Debug, PartialEq)]
struct Dims {
    h: usize,
    w: usize,
    c: usize,
}

impl Dims {
    fn len(&self) -> usize {
        self.h * self.w * self.c
    }

    /// Batch is always one. Vectors and `[1, n, c]` heads fill from the right.
    fn from_shape(shape: &[i32]) -> Option<Self> {
        let s: Vec<usize> = shape.iter().map(|&d| usize::try_from(d).ok()).collect::<Option<_>>()?;
        Some(match *s.as_slice() {
            [1, h, w, c] => Self { h, w, c },
            [1, w, c] => Self { h: 1, w, c },
            [1, c] => Self { h: 1, w: 1, c },
            _ => return None,
        })
    }
}

#[derive(Clone, Copy, Debug)]
struct Window {
    kh: usize,
    kw: usize,
    stride: usize,
    pad_top: usize,
    pad_left: usize,
}

impl Window {
    /// TensorFlow `SAME` puts the odd padding pixel after the image, not before.
    fn new(same: bool, kh: usize, kw: usize, stride: usize, input: Dims, output: Dims) -> Self {
        let before = |out: usize, k: usize, size: usize| if same { ((out - 1) * stride + k).saturating_sub(size) / 2 } else { 0 };
        Self { kh, kw, stride, pad_top: before(output.h, kh, input.h), pad_left: before(output.w, kw, input.w) }
    }
}

enum Op {
    Conv { win: Window, weights: Vec<f32>, bias: Vec<f32>, relu6: bool },
    Depthwise { win: Window, weights: Vec<f32>, bias: Vec<f32>, relu6: bool },
    Prelu { slope: Vec<f32> },
    Add,
    MaxPool { win: Window },
    PadChannels { before: usize },
    ResizeBilinear { half_pixel: bool, align_corners: bool },
    Concat,
    Copy,
    Mean,
    Dense { weights: Vec<f32>, bias: Vec<f32>, relu6: bool },
    Logistic,
}

struct Step {
    op: Op,
    inputs: Vec<usize>,
    output: usize,
}

pub struct FastNet {
    dims: Vec<Dims>,
    steps: Vec<Step>,
    /// Steps after which a tensor's buffer can be reused.
    last_use: Vec<usize>,
    input: usize,
    outputs: Vec<usize>,
}

fn half_to_f32(h: u16) -> f32 {
    let sign = if h & 0x8000 != 0 { -1.0 } else { 1.0 };
    let (exp, frac) = (i32::from((h >> 10) & 0x1f), f32::from(h & 0x3ff));
    sign * match exp {
        0 => frac * 2f32.powi(-24),
        31 => if frac == 0.0 { f32::INFINITY } else { f32::NAN },
        _ => (1.0 + frac / 1024.0) * 2f32.powi(exp - 15),
    }
}

impl FastNet {
    pub fn load(bytes: &[u8]) -> Result<Self, String> {
        let model = tflite::root_as_model(bytes).map_err(|e| format!("tflite parse: {e}"))?;
        let graph = model.subgraphs().filter(|g| g.len() == 1).ok_or("expected one graph")?.get(0);
        let tensors = graph.tensors().ok_or("no tensors")?;
        let buffers = model.buffers().ok_or("no buffers")?;
        let codes = model.operator_codes().ok_or("no operator codes")?;

        let mut constants: Vec<Option<Vec<f32>>> = Vec::with_capacity(tensors.len());
        let mut integers: Vec<Option<Vec<i32>>> = vec![None; tensors.len()];
        let mut dims = Vec::with_capacity(tensors.len());
        for (i, t) in tensors.iter().enumerate() {
            let shape: Vec<i32> = t.shape().map(|s| s.iter().collect()).unwrap_or_default();
            dims.push(Dims::from_shape(&shape).unwrap_or(Dims { h: 0, w: 0, c: 0 }));
            let data = buffers.get(t.buffer() as usize).data().map(|d| d.bytes()).unwrap_or_default();
            let mut floats = None;
            if !data.is_empty() {
                match t.type_().0 {
                    FLOAT32 => floats = Some(data.chunks_exact(4).map(|b| f32::from_le_bytes([b[0], b[1], b[2], b[3]])).collect()),
                    FLOAT16 => floats = Some(data.chunks_exact(2).map(|b| half_to_f32(u16::from_le_bytes([b[0], b[1]]))).collect()),
                    INT32 => integers[i] = Some(data.chunks_exact(4).map(|b| i32::from_le_bytes([b[0], b[1], b[2], b[3]])).collect()),
                    _ => {}
                }
            }
            constants.push(floats);
        }

        let mut steps: Vec<Step> = Vec::new();
        for node in graph.operators().ok_or("no operators")?.iter() {
            let code = codes.get(node.opcode_index() as usize);
            let kind = tflite::BuiltinOperator(code.builtin_code().0.max(i32::from(code.deprecated_builtin_code())));
            let ins: Vec<usize> = node.inputs().map(|v| v.iter().filter_map(|i| usize::try_from(i).ok()).collect()).unwrap_or_default();
            let output = node.outputs().and_then(|v| usize::try_from(v.get(0)).ok()).ok_or("node without output")?;
            let source = *ins.first().ok_or("node without input")?;
            if kind == tflite::BuiltinOperator::DEQUANTIZE {
                constants[output] = Some(constants[source].clone().ok_or("DEQUANTIZE of a computed tensor")?);
                continue;
            }
            let (from, to) = (dims[source], dims[output]);
            if from.len() == 0 || to.len() == 0 {
                return Err(format!("{kind:?}: unsupported shape"));
            }
            let constant = |at: usize| ins.get(at).and_then(|&i| constants[i].clone()).ok_or(format!("{kind:?}: missing weights"));
            let bias = |count: usize| match ins.get(2) {
                Some(&i) => constants[i].clone().ok_or(format!("{kind:?}: computed bias")),
                None => Ok(vec![0.0; count]),
            };
            let kernel = |at: usize| {
                let s = ins.get(at).and_then(|&i| tensors.get(i).shape()).ok_or("missing kernel shape")?;
                if s.len() == 4 { Ok((s.get(1) as usize, s.get(2) as usize)) } else { Err("kernel is not 4D") }
            };
            let activation = |f: tflite::ActivationFunctionType| match f.0 {
                0 => Ok(false),
                RELU6 => Ok(true),
                other => Err(format!("{kind:?}: activation {other}")),
            };
            let one_stride = |h: i32, w: i32| if h == w && h > 0 { Ok(h as usize) } else { Err(format!("{kind:?}: uneven stride")) };
            let op = match kind {
                tflite::BuiltinOperator::CONV_2D => {
                    let o = node.builtin_options_as_conv_2_doptions().ok_or("CONV_2D without options")?;
                    if (o.dilation_h_factor(), o.dilation_w_factor()) != (1, 1) {
                        return Err("dilated CONV_2D".into());
                    }
                    let (kh, kw) = kernel(1)?;
                    let win = Window::new(o.padding() == tflite::Padding::SAME, kh, kw, one_stride(o.stride_h(), o.stride_w())?, from, to);
                    let weights = pack(&constant(1)?, to.c, kh * kw * from.c)?;
                    Op::Conv { win, weights, bias: bias(to.c)?, relu6: activation(o.fused_activation_function())? }
                }
                tflite::BuiltinOperator::DEPTHWISE_CONV_2D => {
                    let o = node.builtin_options_as_depthwise_conv_2_doptions().ok_or("DEPTHWISE_CONV_2D without options")?;
                    if (o.dilation_h_factor(), o.dilation_w_factor()) != (1, 1) || from.c != to.c {
                        return Err("unsupported DEPTHWISE_CONV_2D".into());
                    }
                    let (kh, kw) = kernel(1)?;
                    let win = Window::new(o.padding() == tflite::Padding::SAME, kh, kw, one_stride(o.stride_h(), o.stride_w())?, from, to);
                    Op::Depthwise { win, weights: constant(1)?, bias: bias(to.c)?, relu6: activation(o.fused_activation_function())? }
                }
                tflite::BuiltinOperator::MAX_POOL_2D => {
                    let o = node.builtin_options_as_pool_2_doptions().ok_or("MAX_POOL_2D without options")?;
                    activation(o.fused_activation_function()).and_then(|r| if r { Err("MAX_POOL_2D activation".into()) } else { Ok(()) })?;
                    let (kh, kw) = (o.filter_height() as usize, o.filter_width() as usize);
                    Op::MaxPool { win: Window::new(o.padding() == tflite::Padding::SAME, kh, kw, one_stride(o.stride_h(), o.stride_w())?, from, to) }
                }
                tflite::BuiltinOperator::PRELU => {
                    let slope = constant(1)?;
                    if slope.len() != from.c {
                        return Err("PRELU slope is not per channel".into());
                    }
                    Op::Prelu { slope }
                }
                tflite::BuiltinOperator::RELU => Op::Prelu { slope: vec![0.0; from.c] },
                tflite::BuiltinOperator::ADD => {
                    let fused = node.builtin_options_as_add_options().map(|o| activation(o.fused_activation_function())).transpose()?;
                    if fused == Some(true) || ins.len() != 2 || dims[ins[1]] != from || constants[ins[1]].is_some() {
                        return Err("unsupported ADD".into());
                    }
                    Op::Add
                }
                tflite::BuiltinOperator::PAD => {
                    let pads = ins.get(1).and_then(|&i| integers[i].clone()).ok_or("PAD without sizes")?;
                    if pads.len() != 8 || pads[..6].iter().any(|&p| p != 0) || pads[6] < 0 {
                        return Err("PAD outside the channel axis".into());
                    }
                    Op::PadChannels { before: pads[6] as usize }
                }
                tflite::BuiltinOperator::RESIZE_BILINEAR => {
                    let o = node.builtin_options_as_resize_bilinear_options().ok_or("RESIZE_BILINEAR without options")?;
                    Op::ResizeBilinear { half_pixel: o.half_pixel_centers(), align_corners: o.align_corners() }
                }
                tflite::BuiltinOperator::CONCATENATION => {
                    // Only joining whole rows keeps the data contiguous.
                    if ins.iter().any(|&i| dims[i].c != to.c || dims[i].h != 1) || to.h != 1 {
                        return Err("CONCATENATION inside a row".into());
                    }
                    Op::Concat
                }
                tflite::BuiltinOperator::RESHAPE if from.len() == to.len() => Op::Copy,
                tflite::BuiltinOperator::MEAN if to.len() == from.c && ins.get(1).and_then(|&i| integers[i].as_deref()) == Some(&[1, 2]) => Op::Mean,
                tflite::BuiltinOperator::FULLY_CONNECTED => {
                    let o = node.builtin_options_as_fully_connected_options().ok_or("FULLY_CONNECTED without options")?;
                    let weights = constant(1)?;
                    if weights.len() != from.len() * to.len() {
                        return Err("FULLY_CONNECTED over a batch".into());
                    }
                    Op::Dense { weights, bias: bias(to.len())?, relu6: activation(o.fused_activation_function())? }
                }
                tflite::BuiltinOperator::LOGISTIC => Op::Logistic,
                other => return Err(format!("unsupported op {other:?}")),
            };
            let inputs = if matches!(op, Op::Add | Op::Concat) { ins } else { vec![source] };
            steps.push(Step { op, inputs, output });
        }

        let inputs: Vec<usize> = graph.inputs().map(|v| v.iter().map(|i| i as usize).collect()).unwrap_or_default();
        let outputs: Vec<usize> = graph.outputs().map(|v| v.iter().map(|i| i as usize).collect()).unwrap_or_default();
        let &[input] = inputs.as_slice() else { return Err("expected one input".into()) };
        let mut last_use = vec![0; dims.len()];
        for (i, step) in steps.iter().enumerate() {
            for &t in &step.inputs {
                last_use[t] = i;
            }
        }
        for &o in &outputs {
            last_use[o] = usize::MAX;
        }
        Ok(Self { dims, steps, last_use, input, outputs })
    }

    pub fn input_size(&self) -> usize {
        self.dims[self.input].h
    }

    /// Runs one `[1, h, w, c]` image and returns the outputs in model order.
    pub fn run(&self, image: Vec<f32>) -> Result<Vec<Vec<f32>>, String> {
        #[cfg(target_arch = "x86_64")]
        if is_x86_feature_detected!("avx2") && is_x86_feature_detected!("fma") {
            // SAFETY: both features were just detected on this CPU.
            return unsafe { self.run_avx2(image) };
        }
        self.run_with::<{ cfg!(target_arch = "aarch64") }>(image)
    }

    #[cfg(target_arch = "x86_64")]
    #[target_feature(enable = "avx2,fma")]
    fn run_avx2(&self, image: Vec<f32>) -> Result<Vec<Vec<f32>>, String> {
        self.run_with::<true>(image)
    }

    /// `FMA` picks `mul_add`, which is a slow library call without hardware support.
    #[inline(always)]
    fn run_with<const FMA: bool>(&self, image: Vec<f32>) -> Result<Vec<Vec<f32>>, String> {
        if image.len() != self.dims[self.input].len() {
            return Err("input has the wrong size".into());
        }
        let mut values: Vec<Vec<f32>> = vec![Vec::new(); self.dims.len()];
        let mut spare: Vec<Vec<f32>> = Vec::new();
        let mut scratch = Vec::new();
        values[self.input] = image;
        for (i, step) in self.steps.iter().enumerate() {
            let (from, to) = (self.dims[step.inputs[0]], self.dims[step.output]);
            let mut out = spare.pop().unwrap_or_default();
            out.clear();
            out.resize(to.len(), 0.0);
            let x = &values[step.inputs[0]];
            if x.len() != from.len() {
                return Err("tensor used before it was computed".into());
            }
            match &step.op {
                Op::Conv { win, weights, bias, relu6 } => conv::<FMA>(x, from, &mut out, to, win, weights, bias, *relu6, &mut scratch),
                Op::Depthwise { win, weights, bias, relu6 } => depthwise::<FMA>(x, from, &mut out, to, win, weights, bias, *relu6),
                Op::Prelu { slope } => prelu(x, slope, &mut out),
                Op::Add => {
                    let y = &values[step.inputs[1]];
                    for ((o, a), b) in out.iter_mut().zip(x).zip(y) {
                        *o = a + b;
                    }
                }
                Op::MaxPool { win } => max_pool(x, from, &mut out, to, win),
                Op::PadChannels { before } => {
                    for (o, a) in out.chunks_exact_mut(to.c).zip(x.chunks_exact(from.c)) {
                        o[*before..before + from.c].copy_from_slice(a);
                    }
                }
                Op::ResizeBilinear { half_pixel, align_corners } => resize(x, from, &mut out, to, *half_pixel, *align_corners),
                Op::Concat => {
                    let mut at = 0;
                    for &t in &step.inputs {
                        out[at..at + values[t].len()].copy_from_slice(&values[t]);
                        at += values[t].len();
                    }
                }
                Op::Copy => out.copy_from_slice(x),
                Op::Mean => {
                    for px in x.chunks_exact(from.c) {
                        for (o, a) in out.iter_mut().zip(px) {
                            *o += a;
                        }
                    }
                    let n = (from.h * from.w) as f32;
                    out.iter_mut().for_each(|o| *o /= n);
                }
                Op::Dense { weights, bias, relu6 } => {
                    for ((o, w), b) in out.iter_mut().zip(weights.chunks_exact(x.len())).zip(bias) {
                        *o = w.iter().zip(x).map(|(w, x)| w * x).sum::<f32>() + b;
                    }
                    if *relu6 {
                        out.iter_mut().for_each(|o| *o = o.clamp(0.0, 6.0));
                    }
                }
                Op::Logistic => {
                    for (o, a) in out.iter_mut().zip(x) {
                        *o = 1.0 / (1.0 + (-a).exp());
                    }
                }
            }
            values[step.output] = out;
            for &t in &step.inputs {
                if self.last_use[t] == i && !values[t].is_empty() {
                    spare.push(std::mem::take(&mut values[t]));
                }
            }
        }
        Ok(self.outputs.iter().map(|&o| std::mem::take(&mut values[o])).collect())
    }
}

const NR: usize = 16;

#[inline(always)]
fn fma<const FMA: bool>(a: f32, b: f32, c: f32) -> f32 {
    if FMA { a.mul_add(b, c) } else { a * b + c }
}

/// `[out][taps]` weights to `[out / NR][taps][NR]`, zero padded.
fn pack(weights: &[f32], outputs: usize, taps: usize) -> Result<Vec<f32>, String> {
    if weights.len() != outputs * taps {
        return Err("CONV_2D weights have the wrong size".into());
    }
    let mut packed = vec![0.0; outputs.div_ceil(NR) * taps * NR];
    for (o, row) in weights.chunks_exact(taps).enumerate() {
        for (t, w) in row.iter().enumerate() {
            packed[(o / NR * taps + t) * NR + o % NR] = *w;
        }
    }
    Ok(packed)
}

/// `MR` pixels times one packed block of `NR` output channels.
#[inline(always)]
fn kernel<const FMA: bool, const MR: usize>(x: &[f32], taps: usize, weights: &[f32], bias: &[f32], out: &mut [f32], channels: usize, relu6: bool) {
    let mut acc = [[0.0f32; NR]; MR];
    let rows: [&[f32]; MR] = std::array::from_fn(|m| &x[m * taps..(m + 1) * taps]);
    #[cfg(target_arch = "x86_64")]
    if FMA {
        assert!(weights.len() >= taps * NR);
        // SAFETY: `FMA` is only set once AVX2 and FMA were detected; lengths are checked above.
        unsafe { avx2::multiply(&rows, taps, weights, &mut acc) };
        return store::<MR>(&acc, bias, out, channels, relu6);
    }
    for (t, w) in weights.chunks_exact(NR).take(taps).enumerate() {
        let w: &[f32; NR] = w.try_into().unwrap();
        for (acc, row) in acc.iter_mut().zip(&rows) {
            // SAFETY: `t < taps` and every row is `taps` long.
            let v = unsafe { *row.get_unchecked(t) };
            for n in 0..NR {
                acc[n] = fma::<FMA>(v, w[n], acc[n]);
            }
        }
    }
    store::<MR>(&acc, bias, out, channels, relu6);
}

#[inline(always)]
fn store<const MR: usize>(acc: &[[f32; NR]; MR], bias: &[f32], out: &mut [f32], channels: usize, relu6: bool) {
    for (m, acc) in acc.iter().enumerate() {
        let out = &mut out[m * channels..][..bias.len()];
        for ((o, a), b) in out.iter_mut().zip(acc).zip(bias) {
            let v = a + b;
            *o = if relu6 { v.clamp(0.0, 6.0) } else { v };
        }
    }
}

#[allow(clippy::too_many_arguments)]
#[inline(always)]
fn conv<const FMA: bool>(x: &[f32], from: Dims, out: &mut [f32], to: Dims, win: &Window, weights: &[f32], bias: &[f32], relu6: bool, scratch: &mut Vec<f32>) {
    let taps = win.kh * win.kw * from.c;
    // Pixel batches are a multiple of the widest kernel and small enough that
    // one batch stays in cache while every output block passes over it.
    const BATCH: usize = 48;
    let direct = (win.kh, win.kw, win.stride) == (1, 1, 1);
    let run = if direct { to.h * to.w } else { to.w };
    for start in (0..to.h * to.w).step_by(run) {
        let row: &[f32] = if direct {
            x
        } else {
            gather_row(x, from, to.w, start / to.w, win, scratch);
            scratch
        };
        let out_row = &mut out[start * to.c..][..run * to.c];
        for batch in (0..run).step_by(BATCH) {
            let end = (batch + BATCH).min(run);
            for (block, bias) in bias.chunks(NR).enumerate() {
                let w = &weights[block * taps * NR..][..taps * NR];
                let mut px = batch;
                while px < end {
                    let (a, o) = (&row[px * taps..], &mut out_row[px * to.c + block * NR..]);
                    px += match end - px {
                        1 => { kernel::<FMA, 1>(a, taps, w, bias, o, to.c, relu6); 1 }
                        2 | 3 => { kernel::<FMA, 2>(a, taps, w, bias, o, to.c, relu6); 2 }
                        4 | 5 => { kernel::<FMA, 4>(a, taps, w, bias, o, to.c, relu6); 4 }
                        _ => { kernel::<FMA, 6>(a, taps, w, bias, o, to.c, relu6); 6 }
                    };
                }
            }
        }
    }
}

/// Lays out the input window of every pixel in one output row side by side.
fn gather_row(x: &[f32], from: Dims, out_w: usize, y: usize, win: &Window, scratch: &mut Vec<f32>) {
    let taps = win.kh * win.kw * from.c;
    scratch.clear();
    scratch.resize(out_w * taps, 0.0);
    for (px, cell) in scratch.chunks_exact_mut(taps).enumerate() {
        for (k, tap) in cell.chunks_exact_mut(from.c).enumerate() {
            let (sy, sx) = ((y * win.stride + k / win.kw).wrapping_sub(win.pad_top), (px * win.stride + k % win.kw).wrapping_sub(win.pad_left));
            if sy < from.h && sx < from.w {
                tap.copy_from_slice(&x[(sy * from.w + sx) * from.c..][..from.c]);
            }
        }
    }
}

#[allow(clippy::too_many_arguments)]
#[inline(always)]
fn depthwise<const FMA: bool>(x: &[f32], from: Dims, out: &mut [f32], to: Dims, win: &Window, weights: &[f32], bias: &[f32], relu6: bool) {
    let window = |y: usize, px: usize, taps: &mut Vec<Tap>| {
        taps.clear();
        for ky in 0..win.kh {
            for kx in 0..win.kw {
                let (sy, sx) = ((y * win.stride + ky).wrapping_sub(win.pad_top), (px * win.stride + kx).wrapping_sub(win.pad_left));
                if sy < from.h && sx < from.w {
                    taps.push(Tap { x: (sy * from.w + sx) * from.c, w: (ky * win.kw + kx) * from.c });
                }
            }
        }
    };
    let mut taps: Vec<Tap> = Vec::with_capacity(win.kh * win.kw);
    for y in 0..to.h {
        // Columns whose window is not cut off at the sides share one set of taps.
        let mut whole: Option<usize> = None;
        for px in 0..to.w {
            let left = (px * win.stride).wrapping_sub(win.pad_left);
            let inside = left < from.w && left + win.kw <= from.w;
            let shift = match whole {
                Some(first) if inside => (px - first) * win.stride * from.c,
                _ => {
                    window(y, px, &mut taps);
                    whole = inside.then_some(px);
                    0
                }
            };
            let out = &mut out[(y * to.w + px) * to.c..][..to.c];
            let furthest = taps.last().map_or(0, |t| t.x) + shift + from.c;
            assert!(furthest <= x.len() && taps.len() * from.c <= weights.len());
            let x = &x[shift..];
            let mut c = 0;
            while c + 32 <= to.c {
                depthwise_block::<FMA, 32>(x, weights, &taps, c, bias, out, relu6);
                c += 32;
            }
            while c + 8 <= to.c {
                depthwise_block::<FMA, 8>(x, weights, &taps, c, bias, out, relu6);
                c += 8;
            }
            while c < to.c {
                depthwise_block::<FMA, 1>(x, weights, &taps, c, bias, out, relu6);
                c += 1;
            }
        }
    }
}

/// Start of one kernel cell in the input and in the weights.
#[derive(Clone, Copy)]
struct Tap {
    x: usize,
    w: usize,
}

/// Channels `c..c + N` of one output pixel. Every tap must leave `c + N` values.
#[inline(always)]
fn depthwise_block<const FMA: bool, const N: usize>(x: &[f32], weights: &[f32], taps: &[Tap], c: usize, bias: &[f32], out: &mut [f32], relu6: bool) {
    let mut acc: [f32; N] = bias[c..c + N].try_into().unwrap();
    #[cfg(target_arch = "x86_64")]
    if FMA && N % 8 == 0 {
        debug_assert!(taps.iter().all(|t| t.x + c + N <= x.len() && t.w + c + N <= weights.len()));
        // SAFETY: `FMA` is only set once AVX2 and FMA were detected. Taps ascend
        // and `depthwise` checked that the last one leaves a whole pixel.
        unsafe { avx2::accumulate(x, weights, taps, c, &mut acc) };
        for (o, v) in out[c..c + N].iter_mut().zip(acc) {
            *o = if relu6 { v.clamp(0.0, 6.0) } else { v };
        }
        return;
    }
    for tap in taps {
        let (x, w) = (&x[tap.x + c..][..N], &weights[tap.w + c..][..N]);
        for n in 0..N {
            acc[n] = fma::<FMA>(x[n], w[n], acc[n]);
        }
    }
    for (o, v) in out[c..c + N].iter_mut().zip(acc) {
        *o = if relu6 { v.clamp(0.0, 6.0) } else { v };
    }
}

/// The two loops that carry nearly all the work; the compiler does not
/// vectorise the portable versions well enough on its own.
#[cfg(target_arch = "x86_64")]
mod avx2 {
    use super::{NR, Tap};
    use std::arch::x86_64::*;

    /// # Safety
    /// Needs AVX2 and FMA, `taps` values per row and `taps * NR` weights.
    #[inline]
    #[target_feature(enable = "avx2,fma")]
    pub unsafe fn multiply<const MR: usize>(rows: &[&[f32]; MR], taps: usize, weights: &[f32], acc: &mut [[f32; NR]; MR]) {
        let mut sums = [[_mm256_setzero_ps(); 2]; MR];
        for t in 0..taps {
            // SAFETY: in bounds per this function's contract.
            unsafe {
                let w = [_mm256_loadu_ps(weights.as_ptr().add(t * NR)), _mm256_loadu_ps(weights.as_ptr().add(t * NR + 8))];
                for m in 0..MR {
                    let v = _mm256_broadcast_ss(rows[m].get_unchecked(t));
                    sums[m] = [_mm256_fmadd_ps(v, w[0], sums[m][0]), _mm256_fmadd_ps(v, w[1], sums[m][1])];
                }
            }
        }
        for (acc, sum) in acc.iter_mut().zip(sums) {
            // SAFETY: `acc` holds exactly two vectors.
            unsafe {
                _mm256_storeu_ps(acc.as_mut_ptr(), sum[0]);
                _mm256_storeu_ps(acc.as_mut_ptr().add(8), sum[1]);
            }
        }
    }

    /// # Safety
    /// Needs AVX2 and FMA, `N` divisible by 8 and `c + N` values after every tap.
    #[inline]
    #[target_feature(enable = "avx2,fma")]
    pub unsafe fn accumulate<const N: usize>(x: &[f32], weights: &[f32], taps: &[Tap], c: usize, acc: &mut [f32; N]) {
        for block in (0..N).step_by(16) {
            // SAFETY: in bounds per this function's contract; the second half only when it exists.
            unsafe {
                let at = acc.as_mut_ptr().add(block);
                let wide = block + 16 <= N;
                let mut low = _mm256_loadu_ps(at);
                let mut high = if wide { _mm256_loadu_ps(at.add(8)) } else { _mm256_setzero_ps() };
                for tap in taps {
                    let (x, w) = (x.as_ptr().add(tap.x + c + block), weights.as_ptr().add(tap.w + c + block));
                    low = _mm256_fmadd_ps(_mm256_loadu_ps(x), _mm256_loadu_ps(w), low);
                    if wide {
                        high = _mm256_fmadd_ps(_mm256_loadu_ps(x.add(8)), _mm256_loadu_ps(w.add(8)), high);
                    }
                }
                _mm256_storeu_ps(at, low);
                if wide {
                    _mm256_storeu_ps(at.add(8), high);
                }
            }
        }
    }
}

#[inline(always)]
fn prelu(x: &[f32], slope: &[f32], out: &mut [f32]) {
    for (o, a) in out.chunks_exact_mut(slope.len()).zip(x.chunks_exact(slope.len())) {
        for ((o, a), s) in o.iter_mut().zip(a).zip(slope) {
            *o = if *a > 0.0 { *a } else { a * s };
        }
    }
}

#[inline(always)]
fn max_pool(x: &[f32], from: Dims, out: &mut [f32], to: Dims, win: &Window) {
    out.fill(f32::NEG_INFINITY);
    for y in 0..to.h {
        for px in 0..to.w {
            let out = &mut out[(y * to.w + px) * to.c..][..to.c];
            for k in 0..win.kh * win.kw {
                let (sy, sx) = ((y * win.stride + k / win.kw).wrapping_sub(win.pad_top), (px * win.stride + k % win.kw).wrapping_sub(win.pad_left));
                if sy < from.h && sx < from.w {
                    for (o, a) in out.iter_mut().zip(&x[(sy * from.w + sx) * from.c..][..from.c]) {
                        *o = o.max(*a);
                    }
                }
            }
        }
    }
}

#[inline(always)]
fn resize(x: &[f32], from: Dims, out: &mut [f32], to: Dims, half_pixel: bool, align_corners: bool) {
    let source = |i: usize, input: usize, output: usize| {
        let at = if align_corners && output > 1 {
            i as f32 * (input - 1) as f32 / (output - 1) as f32
        } else if half_pixel {
            ((i as f32 + 0.5) * input as f32 / output as f32 - 0.5).max(0.0)
        } else {
            i as f32 * input as f32 / output as f32
        };
        let low = (at as usize).min(input - 1);
        (low, (low + 1).min(input - 1), at - low as f32)
    };
    let pixel = |y: usize, x_at: usize| &x[(y * from.w + x_at) * from.c..][..from.c];
    for y in 0..to.h {
        let (y0, y1, fy) = source(y, from.h, to.h);
        for px in 0..to.w {
            let (x0, x1, fx) = source(px, from.w, to.w);
            let (a, b, c, d) = (pixel(y0, x0), pixel(y0, x1), pixel(y1, x0), pixel(y1, x1));
            for (n, o) in out[(y * to.w + px) * to.c..][..to.c].iter_mut().enumerate() {
                let (top, bottom) = (a[n] + (b[n] - a[n]) * fx, c[n] + (d[n] - c[n]) * fx);
                *o = top + (bottom - top) * fy;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Deterministic values in -1..1.
    fn noise(n: usize, mut seed: u32) -> Vec<f32> {
        (0..n)
            .map(|_| {
                seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
                (seed >> 8) as f32 / (1 << 23) as f32 - 1.0
            })
            .collect()
    }

    fn close(a: &[f32], b: &[f32], tolerance: f32) {
        assert_eq!(a.len(), b.len());
        for (i, (a, b)) in a.iter().zip(b).enumerate() {
            assert!((a - b).abs() <= tolerance, "value {i}: {a} vs {b}");
        }
    }

    /// Textbook convolution; `weights` is `[out][kh][kw][in]`, or `[kh][kw][c]` when depthwise.
    fn naive(x: &[f32], from: Dims, to: Dims, win: &Window, weights: &[f32], bias: &[f32], depthwise: bool) -> Vec<f32> {
        let mut out = Vec::new();
        for y in 0..to.h {
            for px in 0..to.w {
                for o in 0..to.c {
                    let mut sum = bias[o];
                    for ky in 0..win.kh {
                        for kx in 0..win.kw {
                            let sy = (y * win.stride + ky) as i64 - win.pad_top as i64;
                            let sx = (px * win.stride + kx) as i64 - win.pad_left as i64;
                            if sy < 0 || sx < 0 || sy >= from.h as i64 || sx >= from.w as i64 {
                                continue;
                            }
                            let at = (sy as usize * from.w + sx as usize) * from.c;
                            if depthwise {
                                sum += x[at + o] * weights[(ky * win.kw + kx) * from.c + o];
                            } else {
                                for i in 0..from.c {
                                    sum += x[at + i] * weights[((o * win.kh + ky) * win.kw + kx) * from.c + i];
                                }
                            }
                        }
                    }
                    out.push(sum);
                }
            }
        }
        out
    }

    #[test]
    fn convolutions_match_the_textbook_version() {
        for (size, kernel_size, stride, cin, cout) in [(9, 1, 1, 7, 19), (11, 3, 2, 3, 32), (8, 5, 1, 4, 5), (13, 2, 2, 6, 16)] {
            let from = Dims { h: size, w: size + 2, c: cin };
            let to = Dims { h: from.h.div_ceil(stride), w: from.w.div_ceil(stride), c: cout };
            let win = Window::new(true, kernel_size, kernel_size, stride, from, to);
            let (x, w, b) = (noise(from.len(), 1), noise(cout * kernel_size * kernel_size * cin, 2), noise(cout, 3));
            let mut out = vec![0.0; to.len()];
            conv::<false>(&x, from, &mut out, to, &win, &pack(&w, cout, kernel_size * kernel_size * cin).unwrap(), &b, false, &mut Vec::new());
            close(&out, &naive(&x, from, to, &win, &w, &b, false), 1e-4);
        }
    }

    #[test]
    fn depthwise_matches_the_textbook_version_for_every_channel_split() {
        for (channels, stride) in [(1, 1), (8, 2), (43, 1), (32, 2)] {
            let from = Dims { h: 10, w: 7, c: channels };
            let to = Dims { h: from.h.div_ceil(stride), w: from.w.div_ceil(stride), c: channels };
            let win = Window::new(true, 5, 5, stride, from, to);
            let (x, w, b) = (noise(from.len(), 4), noise(25 * channels, 5), noise(channels, 6));
            let mut out = vec![0.0; to.len()];
            depthwise::<false>(&x, from, &mut out, to, &win, &w, &b, false);
            close(&out, &naive(&x, from, to, &win, &w, &b, true), 1e-4);
        }
    }

    #[test]
    fn same_padding_puts_the_odd_pixel_last() {
        let (from, to) = (Dims { h: 192, w: 192, c: 1 }, Dims { h: 96, w: 96, c: 1 });
        let win = Window::new(true, 5, 5, 2, from, to);
        assert_eq!((win.pad_top, win.pad_left), (1, 1));
    }

    #[test]
    fn half_floats_decode() {
        let decoded: Vec<f32> = [0x0000, 0x3c00, 0xc000, 0x3555, 0x0001].map(half_to_f32).to_vec();
        close(&decoded, &[0.0, 1.0, -2.0, 0.333_251_95, 5.960_464_5e-8], 1e-9);
    }

    #[test]
    fn resize_doubles_between_pixel_centres() {
        let (from, to) = (Dims { h: 1, w: 2, c: 1 }, Dims { h: 1, w: 4, c: 1 });
        let mut out = vec![0.0; 4];
        resize(&[0.0, 4.0], from, &mut out, to, true, false);
        close(&out, &[0.0, 1.0, 3.0, 4.0], 1e-6);
    }

    #[test]
    fn unknown_bytes_are_refused() {
        assert!(FastNet::load(b"not a model").is_err());
    }

    /// Needs the real bundles, like the tracker's own model tests.
    #[test]
    fn real_models_match_tract() {
        use crate::tracker;
        let bundles = [
            (tracker::find_hand_landmarker_model(), "hand_detector.tflite"),
            (tracker::find_hand_landmarker_model(), "hand_landmarks_detector.tflite"),
            (tracker::find_face_landmarker_model(), "face_detector.tflite"),
        ];
        for (path, entry) in bundles {
            let Some(path) = path else { continue };
            let bytes = tracker::read_task_entry(&path, entry).unwrap();
            let fast = FastNet::load(&bytes).unwrap_or_else(|e| panic!("{entry}: {e}"));
            let slow = tracker::TractNet::load(&bytes).unwrap();
            let image = noise(fast.input_size() * fast.input_size() * 3, 9).iter().map(|v| v * 0.5 + 0.5).collect::<Vec<_>>();
            let expected = slow.run(image.clone()).unwrap();
            let best = (0..20)
                .map(|_| {
                    let start = std::time::Instant::now();
                    fast.run(image.clone()).unwrap();
                    start.elapsed()
                })
                .min();
            eprintln!("{entry}: {best:?}");
            let got = fast.run(image).unwrap();
            assert_eq!(got.len(), expected.len());
            for (g, e) in got.iter().zip(&expected) {
                let scale = e.iter().fold(1.0f32, |m, v| m.max(v.abs()));
                close(g, e, scale * 2e-3);
            }
        }
    }
}
