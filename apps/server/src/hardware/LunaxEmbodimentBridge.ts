import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Ref from "effect/Ref";
import * as Stream from "effect/Stream";

import type {
  FaceGuardRegion,
  VisionPresenceState,
  VisionSseEvent,
  VisionStatusSnapshot,
} from "@t3tools/shared/lunaxVision";
import * as LunaxVoiceLoopService from "../speech/LunaxVoiceLoopService.ts";
import * as LunaxVisionService from "../vision/LunaxVisionService.ts";
import * as LunaxHardwareService from "./LunaxHardwareService.ts";

const SERVO_TRACKING_MAX_HZ = 15;
export const SERVO_TRACKING_MIN_INTERVAL_MS = Math.floor(1000 / SERVO_TRACKING_MAX_HZ);
export const SERVO_FACE_DEADBAND = 0.035;
const SERVO_MIN_DEGREE_STEP = 1;

export interface EmbodimentTargetVisualState {
  readonly expression: string;
  readonly ledMode: string;
}

export interface ServoPdStepInput {
  readonly faceBox: FaceGuardRegion;
  readonly timestampMs: number;
  readonly currentPan: number;
  readonly currentTilt: number;
  readonly panMin: number;
  readonly panMax: number;
  readonly tiltMin: number;
  readonly tiltMax: number;
}

export interface ServoPdStepOutput {
  readonly pan: number;
  readonly tilt: number;
  readonly cx: number;
  readonly cy: number;
}

export interface LunaxEmbodimentBridgeState {
  readonly voiceState: LunaxVoiceLoopService.VoiceLoopState;
  readonly presenceState: VisionPresenceState;
  readonly lastAppliedExpression: string | null;
  readonly lastAppliedLedMode: string | null;
  readonly lastServoCommandAtMs: number | null;
  readonly lastServoTarget: { readonly pan: number; readonly tilt: number } | null;
  readonly touchBargeInCount: number;
  readonly touchWakeCount: number;
}

export interface LunaxEmbodimentBridgeOptions {
  readonly deviceId?: string | undefined;
  readonly subscribeBackgroundStreams?: boolean | undefined;
  readonly onTouchWake?: (event: {
    readonly deviceId: string;
    readonly timestampMs: number;
  }) => Effect.Effect<void>;
  readonly onRfidAction?: (
    card: LunaxHardwareService.HardwareRfidCard,
    deviceId: string,
  ) => Effect.Effect<void>;
}

export interface LunaxEmbodimentBridgeShape {
  readonly getState: Effect.Effect<LunaxEmbodimentBridgeState>;
  readonly syncFromStatuses: Effect.Effect<EmbodimentTargetVisualState | null>;
  readonly handleVoiceEvent: (
    event: LunaxVoiceLoopService.VoiceLoopSseEvent,
  ) => Effect.Effect<EmbodimentTargetVisualState | null>;
  readonly handleVisionEvent: (event: VisionSseEvent) => Effect.Effect<{
    readonly visual: EmbodimentTargetVisualState | null;
    readonly servo: ServoPdStepOutput | null;
  }>;
  readonly handleHardwareEvent: (event: LunaxHardwareService.HardwareSseEvent) => Effect.Effect<{
    readonly interruptedVoice: boolean;
    readonly triggeredWake: boolean;
  }>;
  readonly stepFaceTracking: (
    faceBox: FaceGuardRegion | null | undefined,
    timestampMs?: number,
  ) => Effect.Effect<ServoPdStepOutput | null>;
}

export class LunaxEmbodimentBridge extends Context.Service<
  LunaxEmbodimentBridge,
  LunaxEmbodimentBridgeShape
>()("t3/hardware/LunaxEmbodimentBridge") {}

/**
 * Pure mapping from VoiceLoopState + VisionPresenceState to ESP32 expression and LED mode.
 */
export function resolveEmbodimentVisualState(
  voiceState: LunaxVoiceLoopService.VoiceLoopState,
  presenceState: VisionPresenceState,
): EmbodimentTargetVisualState {
  if (voiceState === "speaking") {
    return { expression: "speaking", ledMode: "speaking" };
  }
  if (voiceState === "error") {
    return { expression: "error", ledMode: "error" };
  }
  if (presenceState === "absent") {
    return { expression: "sleepy", ledMode: "sleep" };
  }
  if (presenceState === "away_grace") {
    return { expression: "normal", ledMode: "breathe" };
  }
  return { expression: "normal", ledMode: "crimson_moon" };
}

/**
 * Stateful 15 Hz smoothed PD servo controller for face-box center tracking.
 * Enforces `deadband = 0.035`, `15 Hz` command rate limit (`66ms`), minimum `1 deg` step,
 * and `[panMin, panMax]` / `[tiltMin, tiltMax]` clamping.
 */
export class FaceServoPdController {
  private smoothedCx: number | null = null;
  private smoothedCy: number | null = null;
  private prevErrX: number | null = null;
  private prevErrY: number | null = null;
  private prevSampleMs: number | null = null;
  private lastCommandAtMs: number | null = null;

  private readonly smoothingAlpha: number;
  private readonly kpPan: number;
  private readonly kdPan: number;
  private readonly kpTilt: number;
  private readonly kdTilt: number;

  constructor(options?: {
    readonly smoothingAlpha?: number;
    readonly kpPan?: number;
    readonly kdPan?: number;
    readonly kpTilt?: number;
    readonly kdTilt?: number;
  }) {
    this.smoothingAlpha = options?.smoothingAlpha ?? 0.65;
    this.kpPan = options?.kpPan ?? 40;
    this.kdPan = options?.kdPan ?? 2.4;
    this.kpTilt = options?.kpTilt ?? 32;
    this.kdTilt = options?.kdTilt ?? 1.8;
  }

  reset(): void {
    this.smoothedCx = null;
    this.smoothedCy = null;
    this.prevErrX = null;
    this.prevErrY = null;
    this.prevSampleMs = null;
    this.lastCommandAtMs = null;
  }

  get lastSentAtMs(): number | null {
    return this.lastCommandAtMs;
  }

  step(input: ServoPdStepInput): ServoPdStepOutput | null {
    const rawCx = (input.faceBox.x1 + input.faceBox.x2) / 2;
    const rawCy = (input.faceBox.y1 + input.faceBox.y2) / 2;
    if (!Number.isFinite(rawCx) || !Number.isFinite(rawCy)) {
      return null;
    }

    const cx =
      this.smoothedCx === null
        ? rawCx
        : this.smoothedCx + this.smoothingAlpha * (rawCx - this.smoothedCx);
    const cy =
      this.smoothedCy === null
        ? rawCy
        : this.smoothedCy + this.smoothingAlpha * (rawCy - this.smoothedCy);
    this.smoothedCx = cx;
    this.smoothedCy = cy;

    const errX = cx - 0.5;
    const errY = cy - 0.5;
    const inDeadbandX = Math.abs(errX) <= SERVO_FACE_DEADBAND;
    const inDeadbandY = Math.abs(errY) <= SERVO_FACE_DEADBAND;

    if (inDeadbandX && inDeadbandY) {
      this.prevErrX = errX;
      this.prevErrY = errY;
      this.prevSampleMs = input.timestampMs;
      return null;
    }

    if (
      this.lastCommandAtMs !== null &&
      input.timestampMs - this.lastCommandAtMs < SERVO_TRACKING_MIN_INTERVAL_MS
    ) {
      return null;
    }

    const dtSec =
      this.prevSampleMs !== null && input.timestampMs > this.prevSampleMs
        ? Math.max(0.01, Math.min(0.5, (input.timestampMs - this.prevSampleMs) / 1000))
        : 1 / SERVO_TRACKING_MAX_HZ;

    const dErrX = this.prevErrX !== null ? (errX - this.prevErrX) / dtSec : 0;
    const dErrY = this.prevErrY !== null ? (errY - this.prevErrY) / dtSec : 0;
    this.prevErrX = errX;
    this.prevErrY = errY;
    this.prevSampleMs = input.timestampMs;

    const deltaPan = inDeadbandX ? 0 : -(this.kpPan * errX + this.kdPan * dErrX);
    const deltaTilt = inDeadbandY ? 0 : -(this.kpTilt * errY + this.kdTilt * dErrY);

    const nextPan = LunaxHardwareService.clampServoAngle(
      input.currentPan + deltaPan,
      input.panMin,
      input.panMax,
      input.currentPan,
    );
    const nextTilt = LunaxHardwareService.clampServoAngle(
      input.currentTilt + deltaTilt,
      input.tiltMin,
      input.tiltMax,
      input.currentTilt,
    );

    if (
      Math.abs(nextPan - input.currentPan) < SERVO_MIN_DEGREE_STEP &&
      Math.abs(nextTilt - input.currentTilt) < SERVO_MIN_DEGREE_STEP
    ) {
      return null;
    }

    this.lastCommandAtMs = input.timestampMs;
    return {
      pan: nextPan,
      tilt: nextTilt,
      cx,
      cy,
    };
  }
}

export const makeLunaxEmbodimentBridge = Effect.fn("lunaxEmbodimentBridge.make")(function* (
  options: LunaxEmbodimentBridgeOptions = {},
) {
  const hardware = yield* LunaxHardwareService.LunaxHardwareService;
  const voiceOption = yield* Effect.serviceOption(LunaxVoiceLoopService.LunaxVoiceLoopService);
  const visionOption = yield* Effect.serviceOption(LunaxVisionService.LunaxVisionService);
  const targetDeviceId = options.deviceId?.trim() || "robot-1";

  const initialVoiceState: LunaxVoiceLoopService.VoiceLoopState = Option.isSome(voiceOption)
    ? (yield* voiceOption.value.getStatus).state
    : "idle";
  const initialPresenceState: VisionPresenceState = Option.isSome(visionOption)
    ? ((yield* visionOption.value.getStatus).presenceState ?? "unknown")
    : "unknown";

  const stateRef = yield* Ref.make<LunaxEmbodimentBridgeState>({
    voiceState: initialVoiceState,
    presenceState: initialPresenceState,
    lastAppliedExpression: null,
    lastAppliedLedMode: null,
    lastServoCommandAtMs: null,
    lastServoTarget: null,
    touchBargeInCount: 0,
    touchWakeCount: 0,
  });

  const pdController = new FaceServoPdController();

  const applyVisualStateIfSynced = Effect.fn("lunaxEmbodimentBridge.applyVisualState")(
    function* () {
      const hwStatus = yield* hardware.getStatus(targetDeviceId);
      if (!hwStatus.aiSync) {
        return null;
      }
      const current = yield* Ref.get(stateRef);
      const desired = resolveEmbodimentVisualState(current.voiceState, current.presenceState);

      if (desired.expression !== current.lastAppliedExpression) {
        yield* hardware
          .sendCommand({
            deviceId: targetDeviceId,
            command: "expression",
            payload: { value: desired.expression },
          })
          .pipe(Effect.ignore);
      }
      if (desired.ledMode !== current.lastAppliedLedMode) {
        yield* hardware
          .sendCommand({
            deviceId: targetDeviceId,
            command: "led",
            payload: { mode: desired.ledMode },
          })
          .pipe(Effect.ignore);
      }

      yield* Ref.update(stateRef, (s) => ({
        ...s,
        lastAppliedExpression: desired.expression,
        lastAppliedLedMode: desired.ledMode,
      }));
      return desired;
    },
  );

  const stepFaceTracking = Effect.fn("lunaxEmbodimentBridge.stepFaceTracking")(function* (
    faceBox: FaceGuardRegion | null | undefined,
    timestampMs?: number,
  ) {
    if (!faceBox) {
      return null;
    }
    const hwStatus = yield* hardware.getStatus(targetDeviceId);
    if (!hwStatus.aiSync) {
      return null;
    }
    const ts = timestampMs ?? (yield* Clock.currentTimeMillis);
    const servo = hwStatus.telemetry.servo;
    const stepOut = pdController.step({
      faceBox,
      timestampMs: ts,
      currentPan: servo.pan,
      currentTilt: servo.tilt,
      panMin: servo.panMin,
      panMax: servo.panMax,
      tiltMin: servo.tiltMin,
      tiltMax: servo.tiltMax,
    });
    if (stepOut === null) {
      return null;
    }
    yield* hardware
      .sendCommand({
        deviceId: targetDeviceId,
        command: "servo",
        payload: {
          pan: stepOut.pan,
          tilt: stepOut.tilt,
        },
      })
      .pipe(Effect.ignore);
    yield* Ref.update(stateRef, (s) => ({
      ...s,
      lastServoCommandAtMs: ts,
      lastServoTarget: { pan: stepOut.pan, tilt: stepOut.tilt },
    }));
    return stepOut;
  });

  const syncFromStatuses: Effect.Effect<EmbodimentTargetVisualState | null> = Effect.gen(
    function* () {
      const nextVoice: LunaxVoiceLoopService.VoiceLoopState = Option.isSome(voiceOption)
        ? (yield* voiceOption.value.getStatus).state
        : (yield* Ref.get(stateRef)).voiceState;
      const nextPresence: VisionPresenceState = Option.isSome(visionOption)
        ? ((yield* visionOption.value.getStatus).presenceState ?? "unknown")
        : (yield* Ref.get(stateRef)).presenceState;
      yield* Ref.update(stateRef, (s) => ({
        ...s,
        voiceState: nextVoice,
        presenceState: nextPresence,
      }));
      return yield* applyVisualStateIfSynced();
    },
  );

  const handleVoiceEvent = Effect.fn("lunaxEmbodimentBridge.handleVoiceEvent")(function* (
    event: LunaxVoiceLoopService.VoiceLoopSseEvent,
  ) {
    let nextVoiceState: LunaxVoiceLoopService.VoiceLoopState | null = null;
    if (event.type === "status") {
      nextVoiceState = event.snapshot.state;
    } else if (event.type === "speaking") {
      nextVoiceState = "speaking";
    } else if (event.type === "interrupted" || event.type === "completed") {
      nextVoiceState = "idle";
    } else if (event.type === "error") {
      nextVoiceState = "error";
    }
    if (nextVoiceState === null) {
      return null;
    }
    yield* Ref.update(stateRef, (s) => ({
      ...s,
      voiceState: nextVoiceState,
    }));
    return yield* applyVisualStateIfSynced();
  });

  const handleVisionSnapshot = Effect.fn("lunaxEmbodimentBridge.handleVisionSnapshot")(function* (
    snapshot: VisionStatusSnapshot,
  ) {
    const nextPresence: VisionPresenceState = snapshot.presenceState ?? "unknown";
    yield* Ref.update(stateRef, (s) => ({
      ...s,
      presenceState: nextPresence,
    }));
    const visual = yield* applyVisualStateIfSynced();
    const servo =
      snapshot.faceBox && !snapshot.muted
        ? yield* stepFaceTracking(snapshot.faceBox, snapshot.updatedAtMs)
        : null;
    return { visual, servo };
  });

  const handleVisionEvent = Effect.fn("lunaxEmbodimentBridge.handleVisionEvent")(function* (
    event: VisionSseEvent,
  ) {
    if (event.type !== "status") {
      return { visual: null, servo: null };
    }
    return yield* handleVisionSnapshot(event.snapshot);
  });

  const handleHardwareEvent = Effect.fn("lunaxEmbodimentBridge.handleHardwareEvent")(function* (
    event: LunaxHardwareService.HardwareSseEvent,
  ) {
    if (event.type === "touch_rising_edge") {
      if (Option.isSome(voiceOption)) {
        const voiceStatus = yield* voiceOption.value.getStatus;
        if (voiceStatus.state === "speaking" || voiceStatus.queuedCount > 0) {
          yield* voiceOption.value.interrupt("hardware-touch-barge-in");
          yield* Ref.update(stateRef, (s) => ({
            ...s,
            voiceState: "idle" as const,
            touchBargeInCount: s.touchBargeInCount + 1,
          }));
          yield* applyVisualStateIfSynced();
          return { interruptedVoice: true, triggeredWake: false };
        }
      }
      yield* Ref.update(stateRef, (s) => ({
        ...s,
        touchWakeCount: s.touchWakeCount + 1,
      }));
      if (options.onTouchWake) {
        yield* options
          .onTouchWake({ deviceId: event.deviceId, timestampMs: event.timestampMs })
          .pipe(
            Effect.ignore,
            Effect.catchDefect(() => Effect.void),
          );
      }
      return { interruptedVoice: false, triggeredWake: true };
    }

    if (event.type === "rfid_tapped" && event.authorized && event.card && options.onRfidAction) {
      yield* options.onRfidAction(event.card, event.deviceId).pipe(
        Effect.ignore,
        Effect.catchDefect(() => Effect.void),
      );
    }
    return { interruptedVoice: false, triggeredWake: false };
  });

  if (options.subscribeBackgroundStreams !== false) {
    if (Option.isSome(voiceOption)) {
      const voiceEvents = yield* voiceOption.value.subscribeEvents;
      yield* voiceEvents.pipe(
        Stream.runForEach((ev) => handleVoiceEvent(ev)),
        Effect.ignore,
        Effect.forkScoped,
      );
    }
    if (Option.isSome(visionOption)) {
      const visionEvents = yield* visionOption.value.subscribeEvents;
      yield* visionEvents.pipe(
        Stream.runForEach((ev) => handleVisionEvent(ev)),
        Effect.ignore,
        Effect.forkScoped,
      );
    }
    const hardwareEvents = yield* hardware.subscribeEvents;
    yield* hardwareEvents.pipe(
      Stream.runForEach((ev) => handleHardwareEvent(ev)),
      Effect.ignore,
      Effect.forkScoped,
    );
  }

  return LunaxEmbodimentBridge.of({
    getState: Ref.get(stateRef),
    syncFromStatuses,
    handleVoiceEvent,
    handleVisionEvent,
    handleHardwareEvent,
    stepFaceTracking,
  });
});

const layerWithOptions = (options: LunaxEmbodimentBridgeOptions = {}) =>
  Layer.effect(LunaxEmbodimentBridge, makeLunaxEmbodimentBridge(options));

export const layer = layerWithOptions();
