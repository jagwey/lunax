import * as Schema from "effect/Schema";
import { describe, expect, it } from "vite-plus/test";

import {
  DEFAULT_LUNAX_GESTURE_BINDINGS,
  DEFAULT_LUNAX_VISION_CONFIG,
  GestureDispatchEvent,
  HandFrameInput,
  VisionConfig,
  VisionSidecarMessage,
  VisionStatusSnapshot,
  createInitialVisionStatusSnapshot,
  retuneSavedVisionConfig,
} from "./lunaxVision.ts";

const decodeConfig = Schema.decodeUnknownSync(VisionConfig);
const decodeStatus = Schema.decodeUnknownSync(VisionStatusSnapshot);
const decodeFrame = Schema.decodeUnknownSync(HandFrameInput);
const decodeEvent = Schema.decodeUnknownSync(GestureDispatchEvent);
const decodeSidecarMsg = Schema.decodeUnknownSync(VisionSidecarMessage);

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
      hands: [
        {
          handedness: "right",
          landmarks: Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5, z: 0 })),
          confidence: 0.95,
        },
      ],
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

describe("retuneSavedVisionConfig", () => {
  it("moves untouched old defaults on and keeps what the user chose", () => {
    const saved: VisionConfig = {
      ...DEFAULT_LUNAX_VISION_CONFIG,
      minDetectionConfidence: 0.72,
      minTrackingConfidence: 0.65,
      deadzone: 0.004,
      oneEuroBeta: 0.25,
      oneEuroDCutoff: 1,
      scrollCooldownMs: 60,
      oneEuroMinCutoff: 1.5,
      sensitivity: 1.2,
      osControlEnabled: true,
    };
    expect(retuneSavedVisionConfig(saved)).toEqual({
      ...DEFAULT_LUNAX_VISION_CONFIG,
      oneEuroMinCutoff: 1.5,
      sensitivity: 1.2,
      osControlEnabled: true,
    });
    const own = { ...saved, deadzone: 0.01, oneEuroBeta: 2 };
    expect(retuneSavedVisionConfig(own)).toMatchObject({ deadzone: 0.01, oneEuroBeta: 2 });
  });
});
