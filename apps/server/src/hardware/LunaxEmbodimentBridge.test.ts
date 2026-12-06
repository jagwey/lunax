// @effect-diagnostics nodeBuiltinImport:off -- Test creates isolated temp directories for hardware persistence verification.
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as HostProcess from "@t3tools/shared/HostProcess";
import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { vi } from "vite-plus/test";

import {
  createInitialVisionStatusSnapshot,
  DEFAULT_LUNAX_VISION_CONFIG,
} from "@t3tools/shared/lunaxVision";
import * as LunaxVoiceLoopService from "../speech/LunaxVoiceLoopService.ts";
import {
  FaceServoPdController,
  makeLunaxEmbodimentBridge,
  resolveEmbodimentVisualState,
  SERVO_FACE_DEADBAND,
  SERVO_TRACKING_MIN_INTERVAL_MS,
} from "./LunaxEmbodimentBridge.ts";
import * as LunaxHardwareService from "./LunaxHardwareService.ts";

const makeTempDir = () =>
  NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "lunax-embodiment-test-"));

const cleanupDir = (dir: string) => {
  try {
    NodeFS.rmSync(dir, { recursive: true, force: true });
  } catch {
    // Ignore Windows transient cleanup errors.
  }
};

function makeFakeHardwareSerial() {
  const sentFrames: Array<Record<string, unknown>> = [];
  const backend: LunaxHardwareService.SerialBridgeBackend = {
    listPorts: () => Effect.succeed([]),
    isAvailable: () => Effect.succeed(true),
    startSession: () =>
      Effect.acquireRelease(
        Effect.sync(() => ({
          sendFrame: (frame) =>
            Effect.sync(() => {
              sentFrames.push(frame);
            }),
          estop: () => Effect.void,
          stop: Effect.void,
        })),
        () => Effect.void,
      ),
  };
  return { backend, sentFrames };
}

function makeFakeVoiceLauncher() {
  const spawned: Array<{
    readonly killSpy: ReturnType<typeof vi.fn>;
    readonly resolveDone: (res: {
      readonly exitCode: number | null;
      readonly stderr: string;
    }) => void;
  }> = [];
  const launcher: LunaxVoiceLoopService.VoiceTtsLauncher = {
    platform: "win32",
    detectEngine: () => "windows-sapi",
    spawnTts: () => {
      const deferred = Promise.withResolvers<{
        readonly exitCode: number | null;
        readonly stderr: string;
      }>();
      const killSpy = vi.fn(() => {
        deferred.resolve({ exitCode: 0, stderr: "" });
      });
      spawned.push({ killSpy, resolveDone: deferred.resolve });
      return { done: deferred.promise, kill: killSpy };
    },
  };
  return { launcher, spawned };
}

describe("LunaxEmbodimentBridge", () => {
  it("maps VoiceLoopState and VisionPresenceState to ESP32 expression and LED mode accurately", () => {
    assert.deepStrictEqual(resolveEmbodimentVisualState("speaking", "present"), {
      expression: "speaking",
      ledMode: "speaking",
    });
    assert.deepStrictEqual(resolveEmbodimentVisualState("speaking", "absent"), {
      expression: "speaking",
      ledMode: "speaking",
    });
    assert.deepStrictEqual(resolveEmbodimentVisualState("error", "present"), {
      expression: "error",
      ledMode: "error",
    });
    assert.deepStrictEqual(resolveEmbodimentVisualState("idle", "absent"), {
      expression: "sleepy",
      ledMode: "sleep",
    });
    assert.deepStrictEqual(resolveEmbodimentVisualState("idle", "away_grace"), {
      expression: "normal",
      ledMode: "breathe",
    });
    assert.deepStrictEqual(resolveEmbodimentVisualState("idle", "present"), {
      expression: "normal",
      ledMode: "crimson_moon",
    });
  });

  it("enforces deadband (0.035), 15Hz throttling, min 1 deg step, and servo bounds clamping in FaceServoPdController", () => {
    const controller = new FaceServoPdController();

    // 1) Face centered inside deadband (|cx - 0.5| = 0.02 <= 0.035) -> null (no servo command).
    const insideDeadband = controller.step({
      faceBox: { x1: 0.42, y1: 0.41, x2: 0.62, y2: 0.61 }, // cx = 0.52, cy = 0.51
      timestampMs: 1_000,
      currentPan: 90,
      currentTilt: 90,
      panMin: 30,
      panMax: 150,
      tiltMin: 40,
      tiltMax: 140,
    });
    assert.isNull(insideDeadband);

    // 2) Face shifted right/up outside deadband (cx = 0.75, cy = 0.25) -> emits servo step.
    controller.reset();
    const step1 = controller.step({
      faceBox: { x1: 0.65, y1: 0.15, x2: 0.85, y2: 0.35 },
      timestampMs: 1_000,
      currentPan: 90,
      currentTilt: 90,
      panMin: 30,
      panMax: 150,
      tiltMin: 40,
      tiltMax: 140,
    });
    assert.isNotNull(step1);
    assert.isBelow(step1!.pan, 90);
    assert.isAbove(step1!.tilt, 90);

    // 3) Frame 20ms later (< 66ms 15Hz interval) -> throttled (null).
    const throttled = controller.step({
      faceBox: { x1: 0.65, y1: 0.15, x2: 0.85, y2: 0.35 },
      timestampMs: 1_020,
      currentPan: step1!.pan,
      currentTilt: step1!.tilt,
      panMin: 30,
      panMax: 150,
      tiltMin: 40,
      tiltMax: 140,
    });
    assert.isNull(throttled);

    // 4) Frame after >= 66ms interval -> emits next servo step.
    const step2 = controller.step({
      faceBox: { x1: 0.65, y1: 0.15, x2: 0.85, y2: 0.35 },
      timestampMs: 1_000 + SERVO_TRACKING_MIN_INTERVAL_MS + 5,
      currentPan: step1!.pan,
      currentTilt: step1!.tilt,
      panMin: 30,
      panMax: 150,
      tiltMin: 40,
      tiltMax: 140,
    });
    assert.isNotNull(step2);

    // 5) Clamping at [panMin, panMax] / [tiltMin, tiltMax]: when already at bounds, < 1 deg step returns null.
    const atBounds = controller.step({
      faceBox: { x1: 0.75, y1: 0.05, x2: 0.95, y2: 0.25 },
      timestampMs: 1_200,
      currentPan: 30,
      currentTilt: 140,
      panMin: 30,
      panMax: 150,
      tiltMin: 40,
      tiltMax: 140,
    });
    assert.isNull(atBounds);
    assert.strictEqual(SERVO_FACE_DEADBAND, 0.035);
  });

  it.effect(
    "couples Voice speaking/error, Vision presence/faceBox servo tracking, and Touch rising-edge barge-in when aiSync is true",
    () =>
      Effect.scoped(
        Effect.gen(function* () {
          const dir = makeTempDir();
          const fakeSerial = makeFakeHardwareSerial();
          const { launcher, spawned } = makeFakeVoiceLauncher();
          let wakeCount = 0;

          const hwLayer = LunaxHardwareService.layerWithOptions({
            baseDir: dir,
            serialBackend: fakeSerial.backend,
          }).pipe(Layer.provide(NodeServices.layer));

          const voiceLayer = Layer.effect(
            LunaxVoiceLoopService.LunaxVoiceLoopService,
            LunaxVoiceLoopService.makeLunaxVoiceLoopService({
              launcher,
              nextId: () => "utt-bridge-1",
            }),
          ).pipe(Layer.provide(Layer.succeed(HostProcess.Platform, "win32")));

          const testLayer = Layer.mergeAll(hwLayer, voiceLayer);

          try {
            yield* Effect.gen(function* () {
              const hw = yield* LunaxHardwareService.LunaxHardwareService;
              const voice = yield* LunaxVoiceLoopService.LunaxVoiceLoopService;
              yield* hw.connectSerial({ port: "COM7", baud: 115200, deviceId: "robot-1" });

              const bridge = yield* makeLunaxEmbodimentBridge({
                deviceId: "robot-1",
                subscribeBackgroundStreams: false,
                onTouchWake: () =>
                  Effect.sync(() => {
                    wakeCount += 1;
                  }),
              });

              // 1) Voice speaking -> ESP32 expression "speaking", led "speaking".
              yield* bridge.handleVoiceEvent({
                type: "speaking",
                utteranceId: "utt-1",
                textPreview: "Merhaba",
                engine: "windows-sapi",
                startedAt: "2026-11-30T00:00:00.000Z",
              });
              let hwStatus = yield* hw.getStatus();
              assert.strictEqual(hwStatus.telemetry.expression, "speaking");
              assert.strictEqual(hwStatus.telemetry.led.mode, "speaking");

              // 2) Voice error -> ESP32 expression "error", led "error".
              yield* bridge.handleVoiceEvent({
                type: "error",
                utteranceId: "utt-1",
                message: "TTS error",
                timestamp: "2026-11-30T00:00:01.000Z",
              });
              hwStatus = yield* hw.getStatus();
              assert.strictEqual(hwStatus.telemetry.expression, "error");
              assert.strictEqual(hwStatus.telemetry.led.mode, "error");

              // 3) Voice completed + Vision presence "absent" -> expression "sleepy", led "sleep".
              yield* bridge.handleVoiceEvent({
                type: "completed",
                utteranceId: "utt-1",
                completedAt: "2026-11-30T00:00:02.000Z",
              });
              const baseVisionSnap = createInitialVisionStatusSnapshot(
                DEFAULT_LUNAX_VISION_CONFIG,
                2_000,
              );
              yield* bridge.handleVisionEvent({
                type: "status",
                snapshot: {
                  ...baseVisionSnap,
                  state: "running",
                  presenceState: "absent",
                  faceBox: null,
                  updatedAtMs: 2_000,
                },
              });
              hwStatus = yield* hw.getStatus();
              assert.strictEqual(hwStatus.telemetry.expression, "sleepy");
              assert.strictEqual(hwStatus.telemetry.led.mode, "sleep");

              // 4) Vision faceBox outside deadband drives servo pan/tilt; when aiSync=false, commands are suppressed.
              const visionStep = yield* bridge.handleVisionEvent({
                type: "status",
                snapshot: {
                  ...baseVisionSnap,
                  state: "running",
                  presenceState: "present",
                  faceBox: { x1: 0.65, y1: 0.15, x2: 0.85, y2: 0.35 },
                  updatedAtMs: 3_000,
                },
              });
              assert.isNotNull(visionStep.servo);
              hwStatus = yield* hw.getStatus();
              assert.strictEqual(hwStatus.telemetry.expression, "normal");
              assert.notStrictEqual(hwStatus.telemetry.servo.pan, 90);

              yield* hw.setAiSync(false);
              const suppressedStep = yield* bridge.stepFaceTracking(
                { x1: 0.1, y1: 0.1, x2: 0.3, y2: 0.3 },
                4_000,
              );
              assert.isNull(suppressedStep);
              yield* hw.setAiSync(true);

              // 5) Touch rising edge while speaking interrupts voice loop (barge-in).
              yield* voice.speak({ text: "Uzun bir açıklama cümlesi." });
              yield* voice.enqueueSentence("İkinci sıradaki cümle.");
              assert.strictEqual((yield* voice.getStatus).state, "speaking");

              const bargeRes = yield* bridge.handleHardwareEvent({
                type: "touch_rising_edge",
                deviceId: "robot-1",
                timestampMs: 5_000,
              });
              assert.isTrue(bargeRes.interruptedVoice);
              assert.isFalse(bargeRes.triggeredWake);
              assert.strictEqual(spawned[0]?.killSpy.mock.calls.length, 1);
              assert.strictEqual((yield* voice.getStatus).state, "idle");
              assert.strictEqual((yield* voice.getStatus).queuedCount, 0);

              // 6) Touch rising edge while idle triggers wake callback.
              const wakeRes = yield* bridge.handleHardwareEvent({
                type: "touch_rising_edge",
                deviceId: "robot-1",
                timestampMs: 6_000,
              });
              assert.isFalse(wakeRes.interruptedVoice);
              assert.isTrue(wakeRes.triggeredWake);
              assert.strictEqual(wakeCount, 1);
            }).pipe(Effect.provide(testLayer));
          } finally {
            cleanupDir(dir);
          }
        }),
      ),
  );
});
