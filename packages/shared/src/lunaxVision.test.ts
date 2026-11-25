import * as Schema from "effect/Schema";
import { describe, expect, it } from "vite-plus/test";

import {
  DEFAULT_LUNAX_GESTURE_BINDINGS,
  DEFAULT_LUNAX_VISION_CONFIG,
  GestureDispatchEvent,
  HandFrameInput,
  LunaxGestureFsm,
  OneEuroFilter1D,
  VisionConfig,
  VisionSidecarMessage,
  VisionStatusSnapshot,
  classifyHandPose,
  computePalmScale,
  createInitialVisionStatusSnapshot,
  isHandNearFaceGuard,
  type HandLandmarkPoint,
  type TrackedHandInput,
} from "./lunaxVision.ts";

const decodeConfig = Schema.decodeUnknownSync(VisionConfig);
const decodeStatus = Schema.decodeUnknownSync(VisionStatusSnapshot);
const decodeFrame = Schema.decodeUnknownSync(HandFrameInput);
const decodeEvent = Schema.decodeUnknownSync(GestureDispatchEvent);
const decodeSidecarMsg = Schema.decodeUnknownSync(VisionSidecarMessage);

interface SyntheticHandSpec {
  readonly cx?: number;
  readonly cy?: number;
  readonly scale?: number;
  readonly indexUp?: boolean;
  readonly middleUp?: boolean;
  readonly ringUp?: boolean;
  readonly pinkyUp?: boolean;
  readonly thumbOut?: boolean;
  readonly thumbDown?: boolean;
  readonly pinchNorm?: number;
  readonly middlePinchNorm?: number;
  readonly indexTipOffsetX?: number;
  readonly indexTipOffsetY?: number;
  readonly pinchZGap?: number;
}

/**
 * Generates a realistic 21-point MediaPipe hand landmark array centered at (cx, cy).
 * Palm scale (wrist 0 to middle MCP 9) equals `scale`.
 */
function makeHandLandmarks(spec: SyntheticHandSpec = {}): HandLandmarkPoint[] {
  const cx = spec.cx ?? 0.5;
  const cy = spec.cy ?? 0.5;
  const s = spec.scale ?? 0.12;
  const pts: HandLandmarkPoint[] = Array.from({ length: 21 }, () => ({ x: cx, y: cy, z: 0 }));

  // Wrist (0) at bottom of palm
  pts[0] = { x: cx, y: cy + s, z: 0 };

  // Thumb base
  pts[1] = { x: cx - 0.32 * s, y: cy + 0.72 * s, z: 0 };
  pts[2] = { x: cx - 0.48 * s, y: cy + 0.45 * s, z: 0 };

  if (spec.thumbDown) {
    pts[3] = { x: cx - 0.55 * s, y: cy + 1.18 * s, z: 0 };
    pts[4] = { x: cx - 0.58 * s, y: cy + 1.65 * s, z: 0 };
  } else if (spec.thumbOut) {
    pts[3] = { x: cx - 0.72 * s, y: cy + 0.2 * s, z: 0 };
    pts[4] = { x: cx - 0.96 * s, y: cy - 0.05 * s, z: 0 };
  } else {
    pts[3] = { x: cx - 0.36 * s, y: cy + 0.35 * s, z: 0 };
    pts[4] = { x: cx - 0.26 * s, y: cy + 0.32 * s, z: 0 };
  }

  const placeFinger = (
    indices: readonly [number, number, number, number],
    xOff: number,
    extended: boolean,
  ) => {
    const [mcp, pip, dip, tip] = indices;
    const baseX = cx + xOff * s;
    pts[mcp] = { x: baseX, y: cy, z: 0 };
    if (extended) {
      pts[pip] = { x: baseX, y: cy - 0.45 * s, z: 0 };
      pts[dip] = { x: baseX, y: cy - 0.8 * s, z: 0 };
      pts[tip] = { x: baseX, y: cy - 1.12 * s, z: 0 };
    } else {
      pts[pip] = { x: baseX, y: cy - 0.25 * s, z: 0 };
      pts[dip] = { x: baseX, y: cy + 0.08 * s, z: 0 };
      pts[tip] = { x: baseX, y: cy + 0.24 * s, z: 0 };
    }
  };

  placeFinger([5, 6, 7, 8], -0.32, spec.indexUp ?? false);
  placeFinger([9, 10, 11, 12], 0, spec.middleUp ?? false);
  placeFinger([13, 14, 15, 16], 0.3, spec.ringUp ?? false);
  placeFinger([17, 18, 19, 20], 0.58, spec.pinkyUp ?? false);

  if (spec.indexTipOffsetX !== undefined || spec.indexTipOffsetY !== undefined) {
    const tip = pts[8]!;
    pts[8] = {
      x: tip.x + (spec.indexTipOffsetX ?? 0),
      y: tip.y + (spec.indexTipOffsetY ?? 0),
      z: tip.z,
    };
  }

  if (spec.pinchNorm !== undefined) {
    const tip = pts[8]!;
    pts[4] = {
      x: tip.x - spec.pinchNorm * s,
      y: tip.y,
      z: spec.pinchZGap ?? 0,
    };
  }

  if (spec.middlePinchNorm !== undefined) {
    const tip = pts[12]!;
    pts[4] = {
      x: tip.x - spec.middlePinchNorm * s,
      y: tip.y,
      z: spec.pinchZGap ?? 0,
    };
  }

  return pts;
}

function trackedHand(handedness: "left" | "right", spec: SyntheticHandSpec): TrackedHandInput {
  return {
    handedness,
    landmarks: makeHandLandmarks(spec),
    confidence: 0.95,
  };
}

describe("lunaxVision schemas and defaults", () => {
  it("validates default config, bindings, status snapshot, frame input, and sidecar messages", () => {
    const config = decodeConfig(DEFAULT_LUNAX_VISION_CONFIG);
    expect(config.handMode).toBe("two_hand");
    expect(config.osControlEnabled).toBe(false);
    expect(config.autoGameGuard).toBe(true);
    expect(config.pinchEnterThreshold).toBeLessThan(config.pinchExitThreshold);
    expect(DEFAULT_LUNAX_GESTURE_BINDINGS.length).toBeGreaterThanOrEqual(14);

    // Every default binding has Turkish copy and covers single/two hand modes.
    for (const binding of DEFAULT_LUNAX_GESTURE_BINDINGS) {
      expect(binding.labelTr.length).toBeGreaterThan(2);
      expect(binding.descriptionTr.length).toBeGreaterThan(10);
      expect(binding.action.length).toBeGreaterThan(2);
    }
    expect(DEFAULT_LUNAX_GESTURE_BINDINGS.some((b) => b.handMode === "two_hand")).toBe(true);
    expect(DEFAULT_LUNAX_GESTURE_BINDINGS.some((b) => b.handMode === "both")).toBe(true);

    const status = decodeStatus(createInitialVisionStatusSnapshot(config, 1_700_000_000_000));
    expect(status.state).toBe("stopped");
    expect(status.fps).toBe(0);
    expect(status.osControlEnabled).toBe(false);
    expect(status.autoGameGuard).toBe(true);
    expect(status.venvPath).toBeNull();

    const frame = decodeFrame({
      timestampMs: 1000,
      hands: [trackedHand("right", { indexUp: true })],
      faceBox: { x1: 0.3, y1: 0.1, x2: 0.6, y2: 0.4 },
    });
    expect(frame.hands).toHaveLength(1);

    const event = decodeEvent({
      id: "ev_1",
      timestampMs: 1000,
      gesture: "pinch_click",
      phase: "trigger",
      hand: "right",
      confidence: 0.95,
      pointer: { x: 0.5, y: 0.5, frozen: true },
    });
    expect(event.gesture).toBe("pinch_click");

    const sidecarStatus = decodeSidecarMsg({ type: "status", snapshot: status });
    expect(sidecarStatus.type).toBe("status");
    const sidecarPong = decodeSidecarMsg({
      type: "pong",
      id: "p1",
      timestampMs: 1001,
      cameraAvailable: false,
      mediapipeAvailable: false,
    });
    expect(sidecarPong.type).toBe("pong");
  });

  it("decodes legacy config and status snapshots with backward-compatible defaults", () => {
    const {
      autoGameGuard: _agg,
      osControlEnabled: _os,
      ...legacyConfig
    } = DEFAULT_LUNAX_VISION_CONFIG;
    const decodedLegacyConfig = decodeConfig(legacyConfig);
    expect(decodedLegacyConfig.autoGameGuard).toBe(true);
    expect(decodedLegacyConfig.osControlEnabled).toBe(false);

    const {
      osControlEnabled: _statusOs,
      autoGameGuard: _statusAgg,
      venvPath: _statusVenv,
      ...legacyStatus
    } = createInitialVisionStatusSnapshot(DEFAULT_LUNAX_VISION_CONFIG, 1_700_000_000_000);
    const decodedLegacyStatus = decodeStatus(legacyStatus);
    expect(decodedLegacyStatus.osControlEnabled).toBe(false);
    expect(decodedLegacyStatus.autoGameGuard).toBe(true);
    expect(decodedLegacyStatus.venvPath).toBeNull();

    const richStatus = decodeStatus({
      ...createInitialVisionStatusSnapshot(
        { handMode: "two_hand", osControlEnabled: true, autoGameGuard: true },
        1_700_000_000_500,
        "C:\\Users\\Osman\\.lunax\\vision-venv",
      ),
      state: "paused_game_guard",
      gameGuardPaused: true,
      gameGuardReason: "fullscreen:cs2.exe",
    });
    expect(richStatus.osControlEnabled).toBe(true);
    expect(richStatus.autoGameGuard).toBe(true);
    expect(richStatus.gameGuardReason).toBe("fullscreen:cs2.exe");
    expect(richStatus.venvPath).toBe("C:\\Users\\Osman\\.lunax\\vision-venv");
  });

  it("rejects out-of-range config and gesture binding values", () => {
    expect(() => decodeConfig({ ...DEFAULT_LUNAX_VISION_CONFIG, cameraIndex: -1 })).toThrow();
    expect(() => decodeConfig({ ...DEFAULT_LUNAX_VISION_CONFIG, targetFps: 0 })).toThrow();
    expect(() =>
      decodeConfig({ ...DEFAULT_LUNAX_VISION_CONFIG, minDetectionConfidence: 1.5 }),
    ).toThrow();
    expect(() =>
      decodeConfig({
        ...DEFAULT_LUNAX_VISION_CONFIG,
        bindings: DEFAULT_LUNAX_GESTURE_BINDINGS.map((b, idx) =>
          idx === 0 ? { ...b, cooldownMs: -10 } : b,
        ),
      }),
    ).toThrow();
  });
});

describe("OneEuroFilter1D", () => {
  it("damps high-frequency jitter around a stationary coordinate", () => {
    const filter = new OneEuroFilter1D(1.0, 0.2, 1.0);
    const outputs: number[] = [];
    for (let i = 0; i < 30; i += 1) {
      const noise = i % 2 === 0 ? 0.015 : -0.015;
      outputs.push(filter.filter(0.5 + noise, i / 60));
    }
    const tail = outputs.slice(10);
    const maxDeviation = Math.max(...tail.map((v) => Math.abs(v - 0.5)));
    expect(maxDeviation).toBeLessThan(0.008);
  });

  it("tracks fast motion more responsively than a fixed low-pass filter and clears history on reset", () => {
    const adaptive = new OneEuroFilter1D(1.2, 0.4, 1.0);
    const fixedLowPass = new OneEuroFilter1D(1.2, 0, 1.0);
    adaptive.filter(0.1, 0);
    fixedLowPass.filter(0.1, 0);
    let adaptiveLast = 0.1;
    let fixedLast = 0.1;
    for (let i = 1; i <= 10; i += 1) {
      const sample = 0.1 + i * 0.07;
      adaptiveLast = adaptive.filter(sample, i / 60);
      fixedLast = fixedLowPass.filter(sample, i / 60);
    }
    expect(adaptiveLast).toBeGreaterThan(0.6);
    expect(adaptiveLast).toBeGreaterThan(fixedLast + 0.12);

    adaptive.reset();
    expect(adaptive.lastValue).toBeNull();
    expect(adaptive.filter(0.9, 1.0)).toBe(0.9);
    // Duplicate timestamp must stay finite.
    expect(Number.isFinite(adaptive.filter(0.91, 1.0))).toBe(true);
  });
});

describe("computePalmScale and isHandNearFaceGuard", () => {
  it("computes 3D palm scale proportionally and returns 0 for incomplete landmarks", () => {
    expect(computePalmScale([])).toBe(0);
    const small = makeHandLandmarks({ scale: 0.1 });
    const large = makeHandLandmarks({ scale: 0.2 });
    const smallScale = computePalmScale(small);
    const largeScale = computePalmScale(large);
    expect(smallScale).toBeGreaterThan(0.09);
    expect(largeScale / smallScale).toBeCloseTo(2, 4);
  });

  it("detects hands resting near face box, chin zone, or chin anchor point", () => {
    const faceBox = { x1: 0.35, y1: 0.15, x2: 0.65, y2: 0.45 };
    const handAtMouth = makeHandLandmarks({ cx: 0.5, cy: 0.35, scale: 0.08, indexUp: true });
    const handAtChin = makeHandLandmarks({ cx: 0.5, cy: 0.49, scale: 0.08, indexUp: true });
    const handFarAway = makeHandLandmarks({ cx: 0.85, cy: 0.8, scale: 0.08, indexUp: true });

    expect(isHandNearFaceGuard(handAtMouth, faceBox)).toBe(true);
    expect(isHandNearFaceGuard(handAtChin, faceBox)).toBe(true);
    expect(isHandNearFaceGuard(handFarAway, faceBox)).toBe(false);
    expect(isHandNearFaceGuard(handAtChin, { x: 0.5, y: 0.5, radius: 0.12 })).toBe(true);
    expect(isHandNearFaceGuard(handFarAway, { x: 0.5, y: 0.5, radius: 0.12 })).toBe(false);
    expect(isHandNearFaceGuard(handAtMouth, [0.35, 0.15, 0.65, 0.45])).toBe(true);
    expect(isHandNearFaceGuard(handAtMouth, null)).toBe(false);
  });
});

describe("LunaxGestureFsm", () => {
  it("freezes cursor at pinch onset and enforces enter/exit hysteresis before firing click", () => {
    const fsm = new LunaxGestureFsm({
      handMode: "single_hand",
      mirrorX: false,
      pinchEnterThreshold: 0.3,
      pinchExitThreshold: 0.48,
      pinchDragHoldMs: 260,
      deadzone: 0,
    });

    // Aim cursor steadily first.
    const aim = fsm.step({
      timestampMs: 100,
      hands: [trackedHand("right", { cx: 0.5, cy: 0.5, indexUp: true })],
    });
    expect(aim.activeGesture).toBe("point");
    expect(aim.pointer).not.toBeNull();
    const aimedX = aim.pointer!.x;
    const aimedY = aim.pointer!.y;

    // Enter pinch while index tip shifts slightly due to finger curl.
    const pinchStart = fsm.step({
      timestampMs: 140,
      hands: [
        trackedHand("right", {
          cx: 0.5,
          cy: 0.5,
          indexUp: true,
          pinchNorm: 0.22,
          indexTipOffsetX: 0.03,
          indexTipOffsetY: 0.025,
        }),
      ],
    });
    expect(pinchStart.pinchFrozen).toBe(true);
    expect(pinchStart.pointer).toEqual({ x: aimedX, y: aimedY, frozen: true });
    expect(pinchStart.events).toHaveLength(0);

    // Stay in hysteresis zone (0.38 is > enter 0.30 and <= exit 0.48): must NOT release yet!
    const hysteresisMid = fsm.step({
      timestampMs: 200,
      hands: [
        trackedHand("right", {
          cx: 0.5,
          cy: 0.5,
          indexUp: true,
          pinchNorm: 0.38,
          indexTipOffsetX: 0.04,
          indexTipOffsetY: 0.04,
        }),
      ],
    });
    expect(hysteresisMid.pinchFrozen).toBe(true);
    expect(hysteresisMid.pointer).toEqual({ x: aimedX, y: aimedY, frozen: true });
    expect(hysteresisMid.events).toHaveLength(0);

    // Open past exit threshold (0.62 > 0.48): emits pinch_click at exact frozen coordinates.
    const release = fsm.step({
      timestampMs: 240,
      hands: [
        trackedHand("right", {
          cx: 0.5,
          cy: 0.5,
          indexUp: true,
          pinchNorm: 0.62,
          indexTipOffsetX: 0.05,
        }),
      ],
    });
    expect(release.pinchFrozen).toBe(false);
    expect(release.events).toHaveLength(1);
    expect(release.events[0]?.gesture).toBe("pinch_click");
    expect(release.events[0]?.phase).toBe("trigger");
    expect(release.events[0]?.pointer).toEqual({ x: aimedX, y: aimedY, frozen: true });
  });

  it("transitions pinch into pinch_drag after hold threshold and releases cleanly", () => {
    const fsm = new LunaxGestureFsm({
      handMode: "single_hand",
      mirrorX: false,
      pinchDragHoldMs: 200,
      deadzone: 0,
    });

    fsm.step({
      timestampMs: 100,
      hands: [trackedHand("right", { cx: 0.4, cy: 0.4, indexUp: true })],
    });
    fsm.step({
      timestampMs: 120,
      hands: [trackedHand("right", { cx: 0.4, cy: 0.4, indexUp: true, pinchNorm: 0.2 })],
    });
    const dragStart = fsm.step({
      timestampMs: 340,
      hands: [trackedHand("right", { cx: 0.55, cy: 0.45, indexUp: true, pinchNorm: 0.2 })],
    });
    expect(dragStart.events.some((e) => e.gesture === "pinch_drag" && e.phase === "start")).toBe(
      true,
    );
    expect(dragStart.pinchFrozen).toBe(false);

    const dragEnd = fsm.step({
      timestampMs: 420,
      hands: [trackedHand("right", { cx: 0.6, cy: 0.45, indexUp: true, pinchNorm: 0.7 })],
    });
    expect(dragEnd.events.some((e) => e.gesture === "pinch_drag" && e.phase === "end")).toBe(true);
  });

  it("toggles clutch pause after continuous fist dwell and unfreezes on second dwell", () => {
    const fsm = new LunaxGestureFsm({
      handMode: "single_hand",
      mirrorX: false,
      clutchDwellMs: 200,
    });

    fsm.step({
      timestampMs: 100,
      hands: [trackedHand("right", { cx: 0.5, cy: 0.5, indexUp: true })],
    });
    // Fist starts at 200ms; at 300ms (100ms < 200ms) it should not toggle yet.
    fsm.step({ timestampMs: 200, hands: [trackedHand("right", {})] });
    const tooShort = fsm.step({ timestampMs: 300, hands: [trackedHand("right", {})] });
    expect(tooShort.clutchActive).toBe(false);

    // At 420ms (220ms >= 200ms) clutch toggles ON.
    const clutchOn = fsm.step({ timestampMs: 420, hands: [trackedHand("right", {})] });
    expect(clutchOn.clutchActive).toBe(true);
    expect(clutchOn.suppressedBy).toBe("clutch");
    expect(clutchOn.events[0]?.gesture).toBe("clutch_pause");
    expect(clutchOn.events[0]?.phase).toBe("start");

    // While clutched, pointing hand does not fire clicks or unfreeze cursor.
    const whileClutched = fsm.step({
      timestampMs: 550,
      hands: [trackedHand("right", { cx: 0.8, cy: 0.8, indexUp: true })],
    });
    expect(whileClutched.clutchActive).toBe(true);
    expect(whileClutched.suppressedBy).toBe("clutch");

    // Second fist dwell toggles clutch OFF.
    fsm.step({ timestampMs: 900, hands: [trackedHand("right", {})] });
    const clutchOff = fsm.step({ timestampMs: 1150, hands: [trackedHand("right", {})] });
    expect(clutchOff.clutchActive).toBe(false);
    expect(clutchOff.events[0]?.gesture).toBe("clutch_pause");
    expect(clutchOff.events[0]?.phase).toBe("end");
  });

  it("emits two-finger scroll and horizontal swipes with cooldown enforcement", () => {
    const fsm = new LunaxGestureFsm({
      handMode: "single_hand",
      mirrorX: false,
      scrollCooldownMs: 80,
      swipeVelocityThreshold: 1.2,
      swipeCooldownMs: 500,
    });

    // Two-finger vertical scroll.
    fsm.step({
      timestampMs: 100,
      hands: [trackedHand("right", { cx: 0.5, cy: 0.5, indexUp: true, middleUp: true })],
    });
    const scroll1 = fsm.step({
      timestampMs: 150,
      hands: [trackedHand("right", { cx: 0.5, cy: 0.54, indexUp: true, middleUp: true })],
    });
    expect(scroll1.events[0]?.gesture).toBe("scroll");
    expect(scroll1.events[0]?.targetDirection).toBe("down");

    // Inside scroll cooldown (180ms < 150 + 80): suppressed.
    const scrollBlocked = fsm.step({
      timestampMs: 180,
      hands: [trackedHand("right", { cx: 0.5, cy: 0.58, indexUp: true, middleUp: true })],
    });
    expect(scrollBlocked.events).toHaveLength(0);

    // Exit two-finger scroll cleanly before repositioning for a fresh horizontal swipe.
    fsm.step({
      timestampMs: 240,
      hands: [trackedHand("right", { cx: 0.35, cy: 0.5, indexUp: true })],
    });

    // Fast horizontal swipe right (> 1.2 units/sec).
    fsm.step({
      timestampMs: 300,
      hands: [trackedHand("right", { cx: 0.35, cy: 0.5, indexUp: true, middleUp: true })],
    });
    const swipeRight = fsm.step({
      timestampMs: 350,
      hands: [trackedHand("right", { cx: 0.5, cy: 0.5, indexUp: true, middleUp: true })],
    });
    expect(swipeRight.events[0]?.gesture).toBe("swipe_right");
    expect(swipeRight.events[0]?.targetDirection).toBe("right");

    // Swipe cooldown prevents immediate second swipe.
    const swipeBlocked = fsm.step({
      timestampMs: 420,
      hands: [trackedHand("right", { cx: 0.25, cy: 0.5, indexUp: true, middleUp: true })],
    });
    expect(swipeBlocked.events.some((e) => e.gesture === "swipe_left")).toBe(false);

    // After swipe cooldown expires (350 + 500 = 850ms), fast left swipe triggers cleanly.
    fsm.step({
      timestampMs: 900,
      hands: [trackedHand("right", { cx: 0.6, cy: 0.5, indexUp: true, middleUp: true })],
    });
    const swipeLeft = fsm.step({
      timestampMs: 950,
      hands: [trackedHand("right", { cx: 0.42, cy: 0.5, indexUp: true, middleUp: true })],
    });
    expect(swipeLeft.events[0]?.gesture).toBe("swipe_left");
    expect(swipeLeft.events[0]?.targetDirection).toBe("left");
  });

  it("supports window grab and high-velocity multi-monitor window fling", () => {
    const fsm = new LunaxGestureFsm({
      handMode: "single_hand",
      mirrorX: false,
      windowFlingVelocityThreshold: 1.5,
    });

    const grabStart = fsm.step({
      timestampMs: 100,
      hands: [trackedHand("right", { cx: 0.4, cy: 0.5, indexUp: true, pinkyUp: true })],
    });
    expect(grabStart.events[0]?.gesture).toBe("window_grab");
    expect(grabStart.events[0]?.phase).toBe("start");

    const grabHold = fsm.step({
      timestampMs: 150,
      hands: [trackedHand("right", { cx: 0.42, cy: 0.51, indexUp: true, pinkyUp: true })],
    });
    expect(grabHold.events[0]?.gesture).toBe("window_grab");
    expect(grabHold.events[0]?.phase).toBe("hold");

    // High horizontal velocity (-0.15 over 0.05s = -3.0/s) flings window to left monitor.
    const fling = fsm.step({
      timestampMs: 200,
      hands: [trackedHand("right", { cx: 0.27, cy: 0.51, indexUp: true, pinkyUp: true })],
    });
    expect(fling.events[0]?.gesture).toBe("window_fling");
    expect(fling.events[0]?.targetDirection).toBe("left");
    expect(fsm.getState().windowGrabActive).toBe(false);
  });

  it("supports two-hand action gestures (left V-sign right click, left fist double click)", () => {
    const fsm = new LunaxGestureFsm({ handMode: "two_hand", mirrorX: false });

    const rightClick = fsm.step({
      timestampMs: 100,
      hands: [
        trackedHand("right", { cx: 0.65, cy: 0.5, indexUp: true }),
        trackedHand("left", { cx: 0.25, cy: 0.5, indexUp: true, middleUp: true }),
      ],
    });
    expect(rightClick.events.some((e) => e.gesture === "right_click")).toBe(true);

    const doubleClick = fsm.step({
      timestampMs: 500,
      hands: [
        trackedHand("right", { cx: 0.65, cy: 0.5, indexUp: true }),
        trackedHand("left", { cx: 0.25, cy: 0.5 }),
      ],
    });
    expect(doubleClick.events.some((e) => e.gesture === "double_click")).toBe(true);
  });

  it("suppresses gestures under gameGuardActive, muted, and faceGuardEnabled while releasing drags", () => {
    const fsm = new LunaxGestureFsm({
      handMode: "single_hand",
      mirrorX: false,
      pinchDragHoldMs: 100,
      faceGuardEnabled: true,
      gameGuardEnabled: true,
    });

    // Start a drag first so we verify suppression releases it cleanly.
    fsm.step({
      timestampMs: 100,
      hands: [trackedHand("right", { cx: 0.75, cy: 0.7, indexUp: true, pinchNorm: 0.2 })],
    });
    const dragging = fsm.step({
      timestampMs: 250,
      hands: [trackedHand("right", { cx: 0.76, cy: 0.7, indexUp: true, pinchNorm: 0.2 })],
    });
    expect(dragging.events.some((e) => e.gesture === "pinch_drag" && e.phase === "start")).toBe(
      true,
    );

    // Game-guard activates -> suppresses and ends active drag.
    const guarded = fsm.step({
      timestampMs: 300,
      hands: [trackedHand("right", { cx: 0.77, cy: 0.7, indexUp: true, pinchNorm: 0.2 })],
      gameGuardActive: true,
      gameGuardReason: "fullscreen_game",
    });
    expect(guarded.suppressedBy).toBe("game_guard");
    expect(guarded.events.some((e) => e.gesture === "pinch_drag" && e.phase === "end")).toBe(true);

    // Muted suppresses everything.
    const muted = fsm.step({
      timestampMs: 350,
      hands: [trackedHand("right", { cx: 0.77, cy: 0.7, indexUp: true, pinchNorm: 0.2 })],
      muted: true,
    });
    expect(muted.suppressedBy).toBe("muted");
    expect(muted.events).toHaveLength(0);

    // Face-guard suppresses hands near chin/face.
    const nearFace = fsm.step({
      timestampMs: 400,
      hands: [trackedHand("right", { cx: 0.5, cy: 0.35, indexUp: true, pinchNorm: 0.2 })],
      faceBox: { x1: 0.35, y1: 0.15, x2: 0.65, y2: 0.45 },
    });
    expect(nearFace.faceGuardSuppressed).toBe(true);
    expect(nearFace.suppressedBy).toBe("face_guard");
    expect(nearFace.events).toHaveLength(0);
  });

  it("rejects phantom 2D pinch when Z depth gap is large", () => {
    const pose = classifyHandPose(
      makeHandLandmarks({ indexUp: true, pinchNorm: 0.15, pinchZGap: 0.2 }),
    );
    expect(pose.pose).not.toBe("pinch");
  });
});
