import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

export const VisionBackendState = Schema.Literals([
  "stopped",
  "starting",
  "running",
  "muted",
  "paused_game_guard",
  "error",
]);
export type VisionBackendState = typeof VisionBackendState.Type;

export const GestureKind = Schema.Literals([
  "none",
  "point",
  "pinch_click",
  "pinch_drag",
  "right_click",
  "double_click",
  "clutch_pause",
  "scroll",
  "swipe_left",
  "swipe_right",
  "window_grab",
  "window_fling",
  "radial_menu",
  "open_palm_wake",
  "estop",
]);
export type GestureKind = typeof GestureKind.Type;

export const HandMode = Schema.Literals(["single_hand", "two_hand"]);
export type HandMode = typeof HandMode.Type;

export const Handedness = Schema.Literals(["left", "right"]);
export type Handedness = typeof Handedness.Type;

export const GestureHandScope = Schema.Literals(["single_hand", "two_hand", "both"]);
export type GestureHandScope = typeof GestureHandScope.Type;

export const GesturePhase = Schema.Literals(["start", "hold", "end", "trigger"]);
export type GesturePhase = typeof GesturePhase.Type;

export const GestureDirection = Schema.Literals(["left", "right", "up", "down"]);
export type GestureDirection = typeof GestureDirection.Type;

export const GestureSuppressionReason = Schema.Literals([
  "muted",
  "game_guard",
  "face_guard",
  "clutch",
  "estop",
  "disabled",
]);
export type GestureSuppressionReason = typeof GestureSuppressionReason.Type;

export const VisionPresenceState = Schema.Literals(["unknown", "present", "away_grace", "absent"]);
export type VisionPresenceState = typeof VisionPresenceState.Type;

const NonNegativeInt = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));
const NonNegativeFinite = Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0));
const PositiveFinite = Schema.Finite.check(Schema.isGreaterThan(0));
const UnitInterval = Schema.Finite.check(
  Schema.isGreaterThanOrEqualTo(0),
  Schema.isLessThanOrEqualTo(1),
);
const TargetFpsNumber = Schema.Finite.check(
  Schema.isGreaterThan(0),
  Schema.isLessThanOrEqualTo(240),
);

export const GestureBinding = Schema.Struct({
  gesture: GestureKind,
  enabled: Schema.Boolean,
  handMode: GestureHandScope,
  labelTr: Schema.String,
  descriptionTr: Schema.String,
  action: Schema.String,
  cooldownMs: NonNegativeFinite,
  requiresHoldMs: NonNegativeFinite,
});
export type GestureBinding = typeof GestureBinding.Type;

export const VisionConfig = Schema.Struct({
  enabled: Schema.Boolean,
  handMode: HandMode,
  dominantHand: Handedness,
  cameraIndex: NonNegativeInt,
  targetFps: TargetFpsNumber,
  mirrorX: Schema.Boolean,
  minDetectionConfidence: UnitInterval,
  minTrackingConfidence: UnitInterval,
  sensitivity: PositiveFinite,
  deadzone: NonNegativeFinite,
  oneEuroMinCutoff: PositiveFinite,
  oneEuroBeta: NonNegativeFinite,
  oneEuroDCutoff: PositiveFinite,
  pinchEnterThreshold: PositiveFinite,
  pinchExitThreshold: PositiveFinite,
  pinchDragHoldMs: NonNegativeFinite,
  clutchDwellMs: NonNegativeFinite,
  scrollCooldownMs: NonNegativeFinite,
  scrollSensitivity: PositiveFinite,
  swipeVelocityThreshold: PositiveFinite,
  swipeCooldownMs: NonNegativeFinite,
  windowFlingVelocityThreshold: PositiveFinite,
  faceGuardEnabled: Schema.Boolean,
  gameGuardEnabled: Schema.Boolean,
  autoGameGuard: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(true))),
  gameGuardOverride: Schema.Boolean,
  gameGuardDenylist: Schema.Array(Schema.String),
  osControlEnabled: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(false))),
  autoLockOnDeparture: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(false))),
  bindings: Schema.Array(GestureBinding),
});
export type VisionConfig = typeof VisionConfig.Type;

export const VisionConfigPatch = Schema.Struct({
  enabled: Schema.optionalKey(Schema.Boolean),
  handMode: Schema.optionalKey(HandMode),
  dominantHand: Schema.optionalKey(Handedness),
  cameraIndex: Schema.optionalKey(NonNegativeInt),
  targetFps: Schema.optionalKey(TargetFpsNumber),
  mirrorX: Schema.optionalKey(Schema.Boolean),
  minDetectionConfidence: Schema.optionalKey(UnitInterval),
  minTrackingConfidence: Schema.optionalKey(UnitInterval),
  sensitivity: Schema.optionalKey(PositiveFinite),
  deadzone: Schema.optionalKey(NonNegativeFinite),
  oneEuroMinCutoff: Schema.optionalKey(PositiveFinite),
  oneEuroBeta: Schema.optionalKey(NonNegativeFinite),
  oneEuroDCutoff: Schema.optionalKey(PositiveFinite),
  pinchEnterThreshold: Schema.optionalKey(PositiveFinite),
  pinchExitThreshold: Schema.optionalKey(PositiveFinite),
  pinchDragHoldMs: Schema.optionalKey(NonNegativeFinite),
  clutchDwellMs: Schema.optionalKey(NonNegativeFinite),
  scrollCooldownMs: Schema.optionalKey(NonNegativeFinite),
  scrollSensitivity: Schema.optionalKey(PositiveFinite),
  swipeVelocityThreshold: Schema.optionalKey(PositiveFinite),
  swipeCooldownMs: Schema.optionalKey(NonNegativeFinite),
  windowFlingVelocityThreshold: Schema.optionalKey(PositiveFinite),
  faceGuardEnabled: Schema.optionalKey(Schema.Boolean),
  gameGuardEnabled: Schema.optionalKey(Schema.Boolean),
  autoGameGuard: Schema.optionalKey(Schema.Boolean),
  gameGuardOverride: Schema.optionalKey(Schema.Boolean),
  gameGuardDenylist: Schema.optionalKey(Schema.Array(Schema.String)),
  osControlEnabled: Schema.optionalKey(Schema.Boolean),
  autoLockOnDeparture: Schema.optionalKey(Schema.Boolean),
  bindings: Schema.optionalKey(Schema.Array(GestureBinding)),
});
export type VisionConfigPatch = typeof VisionConfigPatch.Type;

export const PointerCoordinate = Schema.Struct({
  x: Schema.Number,
  y: Schema.Number,
  frozen: Schema.Boolean,
});
export type PointerCoordinate = typeof PointerCoordinate.Type;

export const FaceGuardRegion = Schema.Struct({
  x1: Schema.Number,
  y1: Schema.Number,
  x2: Schema.Number,
  y2: Schema.Number,
  chinY: Schema.optionalKey(Schema.Number),
});
export type FaceGuardRegion = typeof FaceGuardRegion.Type;

export const HandLandmarkPoint = Schema.Struct({
  x: Schema.Number,
  y: Schema.Number,
  z: Schema.Number,
});
export type HandLandmarkPoint = typeof HandLandmarkPoint.Type;

export const TrackedHandInput = Schema.Struct({
  handedness: Handedness,
  landmarks: Schema.Array(HandLandmarkPoint),
  confidence: Schema.optionalKey(Schema.Number),
});
export type TrackedHandInput = typeof TrackedHandInput.Type;

export const HandFrameInput = Schema.Struct({
  timestampMs: Schema.Number,
  hands: Schema.Array(TrackedHandInput),
  faceBox: Schema.optionalKey(Schema.NullOr(FaceGuardRegion)),
  gameGuardActive: Schema.optionalKey(Schema.Boolean),
  gameGuardReason: Schema.optionalKey(Schema.NullOr(Schema.String)),
  muted: Schema.optionalKey(Schema.Boolean),
  activeMonitorIndex: Schema.optionalKey(Schema.Number),
});
export type HandFrameInput = typeof HandFrameInput.Type;

export const GestureDispatchEvent = Schema.Struct({
  id: Schema.String,
  timestampMs: Schema.Number,
  gesture: GestureKind,
  phase: GesturePhase,
  hand: Schema.NullOr(Handedness),
  confidence: Schema.Number,
  pointer: Schema.NullOr(PointerCoordinate),
  deltaX: Schema.optionalKey(Schema.Number),
  deltaY: Schema.optionalKey(Schema.Number),
  velocityX: Schema.optionalKey(Schema.Number),
  velocityY: Schema.optionalKey(Schema.Number),
  targetDirection: Schema.optionalKey(GestureDirection),
  suppressedBy: Schema.optionalKey(Schema.NullOr(GestureSuppressionReason)),
  action: Schema.optionalKey(Schema.String),
});
export type GestureDispatchEvent = typeof GestureDispatchEvent.Type;

export const VisionStatusSnapshot = Schema.Struct({
  state: VisionBackendState,
  handMode: HandMode,
  muted: Schema.Boolean,
  gameGuardPaused: Schema.Boolean,
  gameGuardReason: Schema.NullOr(Schema.String),
  clutchActive: Schema.Boolean,
  faceGuardSuppressed: Schema.Boolean,
  pinchFrozen: Schema.Boolean,
  activeGesture: GestureKind,
  handCount: Schema.Number,
  fps: Schema.Number,
  cameraAvailable: Schema.Boolean,
  mediapipeAvailable: Schema.Boolean,
  sidecarConnected: Schema.Boolean,
  osControlEnabled: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(false))),
  autoGameGuard: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(true))),
  venvPath: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefault(Effect.succeed(null))),
  pointer: Schema.NullOr(PointerCoordinate),
  faceBox: Schema.optionalKey(Schema.NullOr(FaceGuardRegion)),
  presenceState: Schema.optionalKey(VisionPresenceState),
  lastError: Schema.NullOr(Schema.String),
  lastEventAtMs: Schema.NullOr(Schema.Number),
  updatedAtMs: Schema.Number,
});
export type VisionStatusSnapshot = typeof VisionStatusSnapshot.Type;

export const VisionSidecarCommand = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("start"),
    config: Schema.optionalKey(VisionConfig),
  }),
  Schema.Struct({
    type: Schema.Literal("stop"),
  }),
  Schema.Struct({
    type: Schema.Literal("mute"),
    muted: Schema.Boolean,
  }),
  Schema.Struct({
    type: Schema.Literal("config"),
    config: VisionConfig,
  }),
  Schema.Struct({
    type: Schema.Literal("game_guard"),
    active: Schema.Boolean,
    reason: Schema.optionalKey(Schema.NullOr(Schema.String)),
  }),
  Schema.Struct({
    type: Schema.Literal("ping"),
    id: Schema.optionalKey(Schema.String),
  }),
  Schema.Struct({
    type: Schema.Literal("snapshot"),
    id: Schema.optionalKey(Schema.String),
    maxWidth: Schema.optionalKey(Schema.Number),
    quality: Schema.optionalKey(Schema.Number),
  }),
]);
export type VisionSidecarCommand = typeof VisionSidecarCommand.Type;

export const VisionSidecarMessage = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("status"),
    snapshot: VisionStatusSnapshot,
  }),
  Schema.Struct({
    type: Schema.Literal("gesture"),
    event: GestureDispatchEvent,
  }),
  Schema.Struct({
    type: Schema.Literal("error"),
    code: Schema.String,
    message: Schema.String,
    recoverable: Schema.optionalKey(Schema.Boolean),
    timestampMs: Schema.optionalKey(Schema.Number),
  }),
  Schema.Struct({
    type: Schema.Literal("frame"),
    jpegBase64: Schema.String,
    width: PositiveFinite,
    height: PositiveFinite,
    timestampMs: Schema.Number,
  }),
  Schema.Struct({
    type: Schema.Literal("pong"),
    id: Schema.optionalKey(Schema.String),
    timestampMs: Schema.Number,
    cameraAvailable: Schema.optionalKey(Schema.Boolean),
    mediapipeAvailable: Schema.optionalKey(Schema.Boolean),
    venvPath: Schema.optionalKey(Schema.NullOr(Schema.String)),
  }),
  Schema.Struct({
    type: Schema.Literal("snapshot"),
    id: Schema.optionalKey(Schema.String),
    jpegBase64: Schema.String,
    width: Schema.Number,
    height: Schema.Number,
    timestampMs: Schema.Number,
  }),
]);
export type VisionSidecarMessage = typeof VisionSidecarMessage.Type;

export const VisionSseEvent = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("status"),
    snapshot: VisionStatusSnapshot,
  }),
  Schema.Struct({
    type: Schema.Literal("gesture"),
    event: GestureDispatchEvent,
  }),
  Schema.Struct({
    type: Schema.Literal("config"),
    config: VisionConfig,
  }),
  Schema.Struct({
    type: Schema.Literal("error"),
    code: Schema.String,
    message: Schema.String,
    timestampMs: Schema.Number,
  }),
]);
export type VisionSseEvent = typeof VisionSseEvent.Type;

export const DEFAULT_LUNAX_GESTURE_BINDINGS: ReadonlyArray<GestureBinding> = [
  {
    gesture: "point",
    enabled: true,
    handMode: "both",
    labelTr: "İşaret İmleci",
    descriptionTr: "İşaret parmağıyla ekranda akıcı ve titreşimsiz imleç kontrolü sağlar.",
    action: "cursor.move",
    cooldownMs: 0,
    requiresHoldMs: 0,
  },
  {
    gesture: "pinch_click",
    enabled: true,
    handMode: "both",
    labelTr: "Çimdik Sol Tık",
    descriptionTr:
      "Başparmak ve işaret parmağını birleştirerek imleç sabitlenmişken hatasız sol tık yapar.",
    action: "mouse.left_click",
    cooldownMs: 140,
    requiresHoldMs: 0,
  },
  {
    gesture: "pinch_drag",
    enabled: true,
    handMode: "both",
    labelTr: "Çimdik Sürükle",
    descriptionTr:
      "Çimdik hareketini basılı tutarak öğeleri, sekmeleri veya metin seçimini sürükler.",
    action: "mouse.left_drag",
    cooldownMs: 0,
    requiresHoldMs: 260,
  },
  {
    gesture: "right_click",
    enabled: true,
    handMode: "both",
    labelTr: "Sağ Tık",
    descriptionTr:
      "Tek elde başparmak+orta parmak çimdiği, çift elde yardımcı el V işaretiyle bağlam menüsünü açar.",
    action: "mouse.right_click",
    cooldownMs: 320,
    requiresHoldMs: 0,
  },
  {
    gesture: "double_click",
    enabled: true,
    handMode: "two_hand",
    labelTr: "Çift Tık",
    descriptionTr: "Çift el modunda yardımcı el yumruğu ile hızlı çift tık tetikler.",
    action: "mouse.double_click",
    cooldownMs: 380,
    requiresHoldMs: 0,
  },
  {
    gesture: "clutch_pause",
    enabled: true,
    handMode: "both",
    labelTr: "Debriyaj Duraklatma",
    descriptionTr:
      "Baskın elde kısa yumruk tutuşuyla imleci kilitler; elinizi yorulmadan yeniden konumlandırmanızı sağlar.",
    action: "cursor.clutch_toggle",
    cooldownMs: 350,
    requiresHoldMs: 240,
  },
  {
    gesture: "scroll",
    enabled: true,
    handMode: "both",
    labelTr: "İki Parmak Kaydırma",
    descriptionTr: "İşaret ve orta parmağı yukarı kaldırıp dikey hareketle sayfa kaydırır.",
    action: "mouse.scroll",
    cooldownMs: 60,
    requiresHoldMs: 0,
  },
  {
    gesture: "swipe_left",
    enabled: true,
    handMode: "both",
    labelTr: "Sola Savurma",
    descriptionTr: "İki parmakla hızlı sola savurarak önceki sekmeye veya görünüme geçer.",
    action: "nav.previous_tab",
    cooldownMs: 550,
    requiresHoldMs: 0,
  },
  {
    gesture: "swipe_right",
    enabled: true,
    handMode: "both",
    labelTr: "Sağa Savurma",
    descriptionTr: "İki parmakla hızlı sağa savurarak sonraki sekmeye veya görünüme geçer.",
    action: "nav.next_tab",
    cooldownMs: 550,
    requiresHoldMs: 0,
  },
  {
    gesture: "window_grab",
    enabled: true,
    handMode: "both",
    labelTr: "Pencere Yakala",
    descriptionTr: "Örümcek ağı pozuyla imleç altındaki pencereyi tutup serbestçe taşır.",
    action: "window.grab",
    cooldownMs: 120,
    requiresHoldMs: 0,
  },
  {
    gesture: "window_fling",
    enabled: true,
    handMode: "both",
    labelTr: "Pencereyi Monitöre Savur",
    descriptionTr: "Pencereyi yakaladıktan sonra hızlı yatay ivmeyle yan monitöre gönderir.",
    action: "window.fling_monitor",
    cooldownMs: 650,
    requiresHoldMs: 0,
  },
  {
    gesture: "radial_menu",
    enabled: true,
    handMode: "two_hand",
    labelTr: "Radyal Komut Menüsü",
    descriptionTr: "Çift elde yardımcı el açık avuç tutulduğunda hızlı radyal menüyü açar.",
    action: "ui.radial_menu",
    cooldownMs: 600,
    requiresHoldMs: 360,
  },
  {
    gesture: "open_palm_wake",
    enabled: true,
    handMode: "both",
    labelTr: "Açık Avuç Uyandır",
    descriptionTr: "Baskın el açık avuç tutulduğunda Lunax komut dinleme modunu uyandırır.",
    action: "lunax.wake",
    cooldownMs: 900,
    requiresHoldMs: 450,
  },
  {
    gesture: "estop",
    enabled: true,
    handMode: "both",
    labelTr: "Acil Durdurma (E-Stop)",
    descriptionTr:
      "İki el açık avuç veya başparmak aşağı tutuşuyla tüm aktif girişleri anında durdurur.",
    action: "vision.estop",
    cooldownMs: 800,
    requiresHoldMs: 260,
  },
];

export const DEFAULT_LUNAX_VISION_CONFIG: VisionConfig = {
  enabled: false,
  handMode: "two_hand",
  dominantHand: "right",
  cameraIndex: 0,
  targetFps: 60,
  mirrorX: true,
  minDetectionConfidence: 0.72,
  minTrackingConfidence: 0.65,
  sensitivity: 1.35,
  deadzone: 0.004,
  oneEuroMinCutoff: 1.2,
  oneEuroBeta: 0.25,
  oneEuroDCutoff: 1.0,
  pinchEnterThreshold: 0.3,
  pinchExitThreshold: 0.48,
  pinchDragHoldMs: 260,
  clutchDwellMs: 240,
  scrollCooldownMs: 60,
  scrollSensitivity: 18,
  swipeVelocityThreshold: 1.4,
  swipeCooldownMs: 550,
  windowFlingVelocityThreshold: 1.8,
  faceGuardEnabled: true,
  gameGuardEnabled: true,
  autoGameGuard: true,
  gameGuardOverride: false,
  gameGuardDenylist: [],
  osControlEnabled: false,
  autoLockOnDeparture: false,
  bindings: DEFAULT_LUNAX_GESTURE_BINDINGS,
};

export function createInitialVisionStatusSnapshot(
  config: Pick<VisionConfig, "handMode"> &
    Partial<Pick<VisionConfig, "osControlEnabled" | "autoGameGuard">>,
  updatedAtMs: number,
  venvPath: string | null = null,
): VisionStatusSnapshot {
  return {
    state: "stopped",
    handMode: config.handMode,
    muted: false,
    gameGuardPaused: false,
    gameGuardReason: null,
    clutchActive: false,
    faceGuardSuppressed: false,
    pinchFrozen: false,
    activeGesture: "none",
    handCount: 0,
    fps: 0,
    cameraAvailable: false,
    mediapipeAvailable: false,
    sidecarConnected: false,
    osControlEnabled: config.osControlEnabled ?? false,
    autoGameGuard: config.autoGameGuard ?? true,
    venvPath,
    pointer: null,
    faceBox: null,
    presenceState: "unknown",
    lastError: null,
    lastEventAtMs: null,
    updatedAtMs,
  };
}

export function mergeVisionConfig(current: VisionConfig, patch: VisionConfigPatch): VisionConfig {
  const nextEnter = patch.pinchEnterThreshold ?? current.pinchEnterThreshold;
  const rawExit = patch.pinchExitThreshold ?? current.pinchExitThreshold;
  const nextExit = rawExit <= nextEnter ? nextEnter + 0.08 : rawExit;
  return {
    ...current,
    ...patch,
    pinchEnterThreshold: nextEnter,
    pinchExitThreshold: nextExit,
    bindings: patch.bindings ? [...patch.bindings] : current.bindings,
    gameGuardDenylist: patch.gameGuardDenylist
      ? [...patch.gameGuardDenylist]
      : current.gameGuardDenylist,
  };
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function smoothingFactor(dtSec: number, cutoffHz: number): number {
  const r = 2 * Math.PI * Math.max(0.01, cutoffHz) * dtSec;
  return r / (r + 1);
}

/** Adaptive 1D One-Euro filter: suppresses stationary jitter while tracking fast moves tightly. */
export class OneEuroFilter1D {
  private minCutoff: number;
  private beta: number;
  private dCutoff: number;
  private xPrev: number | null = null;
  private dxPrev = 0;
  private tPrevSec: number | null = null;

  constructor(minCutoff = 1.2, beta = 0.25, dCutoff = 1.0) {
    this.minCutoff = Math.max(0.01, minCutoff);
    this.beta = Math.max(0, beta);
    this.dCutoff = Math.max(0.01, dCutoff);
  }

  configure(minCutoff: number, beta: number, dCutoff = this.dCutoff): void {
    this.minCutoff = Math.max(0.01, minCutoff);
    this.beta = Math.max(0, beta);
    this.dCutoff = Math.max(0.01, dCutoff);
  }

  reset(): void {
    this.xPrev = null;
    this.dxPrev = 0;
    this.tPrevSec = null;
  }

  get lastValue(): number | null {
    return this.xPrev;
  }

  filter(value: number, timestampSec: number): number {
    if (this.xPrev === null || this.tPrevSec === null) {
      this.xPrev = value;
      this.dxPrev = 0;
      this.tPrevSec = timestampSec;
      return value;
    }

    const rawDt = timestampSec - this.tPrevSec;
    const dt = rawDt > 1e-4 ? rawDt : 1 / 60;
    const aD = smoothingFactor(dt, this.dCutoff);
    const dx = (value - this.xPrev) / dt;
    const dxHat = aD * dx + (1 - aD) * this.dxPrev;

    const cutoff = this.minCutoff + this.beta * Math.abs(dxHat);
    const a = smoothingFactor(dt, cutoff);
    const xHat = a * value + (1 - a) * this.xPrev;

    this.xPrev = xHat;
    this.dxPrev = dxHat;
    this.tPrevSec = timestampSec;
    return xHat;
  }
}

function dist2d(a: HandLandmarkPoint, b: HandLandmarkPoint): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function dist3d(a: HandLandmarkPoint, b: HandLandmarkPoint): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = a.z - b.z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

function cosAngle(
  a: HandLandmarkPoint,
  b: HandLandmarkPoint,
  c: HandLandmarkPoint,
  useZ: boolean,
): number {
  const v1x = a.x - b.x;
  const v1y = a.y - b.y;
  const v2x = c.x - b.x;
  const v2y = c.y - b.y;
  let n1: number;
  let n2: number;
  let dot: number;
  if (useZ) {
    const v1z = a.z - b.z;
    const v2z = c.z - b.z;
    n1 = Math.sqrt(v1x * v1x + v1y * v1y + v1z * v1z);
    n2 = Math.sqrt(v2x * v2x + v2y * v2y + v2z * v2z);
    dot = v1x * v2x + v1y * v2y + v1z * v2z;
  } else {
    n1 = Math.hypot(v1x, v1y);
    n2 = Math.hypot(v2x, v2y);
    dot = v1x * v2x + v1y * v2y;
  }
  if (n1 <= 1e-6 || n2 <= 1e-6) return 0;
  return Math.max(-1, Math.min(1, dot / (n1 * n2)));
}

/**
 * Computes 3D scale-invariant palm size from wrist (0), index MCP (5),
 * middle MCP (9), and pinky MCP (17).
 */
export function computePalmScale(landmarks: ReadonlyArray<HandLandmarkPoint>): number {
  const wrist = landmarks[0];
  const indexMcp = landmarks[5];
  const middleMcp = landmarks[9];
  const pinkyMcp = landmarks[17];
  if (!wrist || !indexMcp || !middleMcp || !pinkyMcp) {
    return 0;
  }
  return Math.max(dist3d(wrist, middleMcp), dist3d(indexMcp, pinkyMcp), dist3d(wrist, indexMcp));
}

export interface ChinGuardPoint {
  readonly x: number;
  readonly y: number;
  readonly radius?: number | undefined;
}

export type FaceGuardInput =
  | FaceGuardRegion
  | ChinGuardPoint
  | readonly [number, number, number, number];

const PALM_ANCHOR_INDICES = [0, 5, 9, 13, 17] as const;
const FINGERTIP_INDICES = [4, 8, 12, 16, 20] as const;

/**
 * Returns true when the hand rests near the chin, cheek, or mouth region so
 * natural resting/drinking/thinking poses do not fire stray desktop gestures.
 */
export function isHandNearFaceGuard(
  hand: ReadonlyArray<HandLandmarkPoint> | null | undefined,
  faceBoxOrChin: FaceGuardInput | null | undefined,
): boolean {
  if (!hand || hand.length < 21 || !faceBoxOrChin) {
    return false;
  }

  let palmSumX = 0;
  let palmSumY = 0;
  for (const idx of PALM_ANCHOR_INDICES) {
    const pt = hand[idx];
    if (!pt) return false;
    palmSumX += pt.x;
    palmSumY += pt.y;
  }
  const palmCenterX = palmSumX / PALM_ANCHOR_INDICES.length;
  const palmCenterY = palmSumY / PALM_ANCHOR_INDICES.length;

  if (!Array.isArray(faceBoxOrChin) && "x" in faceBoxOrChin && "y" in faceBoxOrChin) {
    const radius = Math.max(0.02, faceBoxOrChin.radius ?? 0.14);
    if (Math.hypot(palmCenterX - faceBoxOrChin.x, palmCenterY - faceBoxOrChin.y) <= radius) {
      return true;
    }
    let tipsNear = 0;
    for (const idx of FINGERTIP_INDICES) {
      const tip = hand[idx];
      if (tip && Math.hypot(tip.x - faceBoxOrChin.x, tip.y - faceBoxOrChin.y) <= radius) {
        tipsNear += 1;
      }
    }
    return tipsNear >= 2;
  }

  let rawX1: number;
  let rawY1: number;
  let rawX2: number;
  let rawY2: number;
  let explicitChinY: number | undefined;

  if (Array.isArray(faceBoxOrChin)) {
    [rawX1, rawY1, rawX2, rawY2] = faceBoxOrChin;
  } else {
    const region = faceBoxOrChin as FaceGuardRegion;
    rawX1 = region.x1;
    rawY1 = region.y1;
    rawX2 = region.x2;
    rawY2 = region.y2;
    explicitChinY = region.chinY;
  }

  const x1 = Math.min(rawX1, rawX2);
  const x2 = Math.max(rawX1, rawX2);
  const y1 = Math.min(rawY1, rawY2);
  const y2 = Math.max(rawY1, rawY2);
  const chinBottom =
    explicitChinY !== undefined ? Math.max(y2, explicitChinY) : y2 + (y2 - y1) * 0.3;

  const inside = (x: number, y: number, bottom: number) =>
    x >= x1 && x <= x2 && y >= y1 && y <= bottom;

  if (inside(palmCenterX, palmCenterY, chinBottom)) {
    return true;
  }

  let tipsInside = 0;
  for (const idx of FINGERTIP_INDICES) {
    const tip = hand[idx];
    if (tip && inside(tip.x, tip.y, y2)) {
      tipsInside += 1;
    }
  }
  return tipsInside >= 2;
}

type FingerName = "index" | "middle" | "ring" | "pinky";

const FINGER_JOINTS: Readonly<Record<FingerName, readonly [number, number, number, number]>> = {
  index: [5, 6, 7, 8],
  middle: [9, 10, 11, 12],
  ring: [13, 14, 15, 16],
  pinky: [17, 18, 19, 20],
};

function isFingerExtended(
  landmarks: ReadonlyArray<HandLandmarkPoint>,
  name: FingerName | "thumb",
  palmScale: number,
): boolean {
  const wrist = landmarks[0]!;
  if (name === "thumb") {
    const tip = landmarks[4]!;
    const ip = landmarks[3]!;
    const indexMcp = landmarks[5]!;
    const middleMcp = landmarks[9]!;
    const pinkyMcp = landmarks[17]!;
    const tipW = dist2d(tip, wrist);
    const ipW = dist2d(ip, wrist);
    const awayIdx = dist2d(tip, indexMcp) > palmScale * 0.45;
    const awayMid = dist2d(tip, middleMcp) > palmScale * 0.42;
    const awayPinky = dist2d(tip, pinkyMcp) > palmScale * 0.45;
    return tipW > ipW * 1.06 && awayIdx && (awayMid || awayPinky);
  }

  const [mcpIdx, pipIdx, _dipIdx, tipIdx] = FINGER_JOINTS[name];
  const mcp = landmarks[mcpIdx]!;
  const pip = landmarks[pipIdx]!;
  const tip = landmarks[tipIdx]!;
  const tipW = dist2d(tip, wrist);
  const pipW = dist2d(pip, wrist);
  const mcpW = dist2d(mcp, wrist);
  const tipMcp = dist2d(tip, mcp);
  const pipMcp = dist2d(pip, mcp);
  const ang2d = cosAngle(mcp, pip, tip, false);
  if (tipW > pipW * 1.1 && tipMcp > Math.max(1e-5, pipMcp) * 1.08 && ang2d < 0) {
    return true;
  }

  const dz = Math.abs(tip.z - mcp.z);
  if (dz > 0.015) {
    const tipMcp3 = dist3d(tip, mcp);
    const pipMcp3 = dist3d(pip, mcp);
    const ang3d = cosAngle(mcp, pip, tip, true);
    if (tipMcp3 > Math.max(1e-5, pipMcp3) * 1.22 && ang3d < -0.35 && tipW >= mcpW * 0.88) {
      return true;
    }
  }
  return false;
}

function isFingerFolded(landmarks: ReadonlyArray<HandLandmarkPoint>, name: FingerName): boolean {
  const wrist = landmarks[0]!;
  const [, pipIdx, , tipIdx] = FINGER_JOINTS[name];
  const pip = landmarks[pipIdx]!;
  const tip = landmarks[tipIdx]!;
  return dist2d(tip, wrist) < dist2d(pip, wrist) * 1.04;
}

export type RawHandPose =
  | "none"
  | "point"
  | "pinch"
  | "middle_pinch"
  | "two"
  | "fist"
  | "open_palm"
  | "spider"
  | "thumb_down";

export interface ClassifiedHandPose {
  readonly pose: RawHandPose;
  readonly confidence: number;
  readonly palmScale: number;
  readonly pinchNorm: number;
  readonly middlePinchNorm: number;
  readonly indexExtended: boolean;
  readonly middleExtended: boolean;
  readonly ringExtended: boolean;
  readonly pinkyExtended: boolean;
  readonly thumbExtended: boolean;
}

export function classifyHandPose(
  landmarks: ReadonlyArray<HandLandmarkPoint>,
  options?: {
    readonly prevPinch?: boolean | undefined;
    readonly prevMiddlePinch?: boolean | undefined;
    readonly enterThreshold?: number | undefined;
    readonly exitThreshold?: number | undefined;
  },
): ClassifiedHandPose {
  if (landmarks.length < 21) {
    return {
      pose: "none",
      confidence: 0,
      palmScale: 0,
      pinchNorm: 9.9,
      middlePinchNorm: 9.9,
      indexExtended: false,
      middleExtended: false,
      ringExtended: false,
      pinkyExtended: false,
      thumbExtended: false,
    };
  }

  const rawPalmScale = computePalmScale(landmarks);
  const palmScale = Math.max(0.02, rawPalmScale);
  const indexExtended = isFingerExtended(landmarks, "index", palmScale);
  const middleExtended = isFingerExtended(landmarks, "middle", palmScale);
  const ringExtended = isFingerExtended(landmarks, "ring", palmScale);
  const pinkyExtended = isFingerExtended(landmarks, "pinky", palmScale);
  const thumbExtended = isFingerExtended(landmarks, "thumb", palmScale);
  const fingersUp =
    (indexExtended ? 1 : 0) +
    (middleExtended ? 1 : 0) +
    (ringExtended ? 1 : 0) +
    (pinkyExtended ? 1 : 0);

  const wrist = landmarks[0]!;
  const thumbTip = landmarks[4]!;
  const thumbMcp = landmarks[2]!;
  const indexMcp = landmarks[5]!;
  const indexTip = landmarks[8]!;
  const middleMcp = landmarks[9]!;
  const middleTip = landmarks[12]!;

  const pinchDist = dist2d(thumbTip, indexTip);
  const middleDist = dist2d(thumbTip, middleTip);
  const pinchNorm = pinchDist / palmScale;
  const middlePinchNorm = middleDist / palmScale;

  const pinchDzOk = Math.abs(thumbTip.z - indexTip.z) < palmScale * 0.7;
  const midDzOk = Math.abs(thumbTip.z - middleTip.z) < palmScale * 0.7;

  const enterThreshold = options?.enterThreshold ?? 0.3;
  const exitThreshold = Math.max(enterThreshold + 0.05, options?.exitThreshold ?? 0.48);
  const idxLimit = options?.prevPinch ? exitThreshold : enterThreshold;
  const midLimit = options?.prevMiddlePinch ? exitThreshold : enterThreshold;

  const allFolded =
    !indexExtended &&
    !middleExtended &&
    !ringExtended &&
    !pinkyExtended &&
    isFingerFolded(landmarks, "index") &&
    isFingerFolded(landmarks, "middle") &&
    isFingerFolded(landmarks, "ring") &&
    isFingerFolded(landmarks, "pinky");

  const indexLoopOk =
    indexExtended ||
    (dist2d(indexTip, indexMcp) > palmScale * 0.4 &&
      dist2d(indexTip, wrist) > dist2d(indexMcp, wrist) * 1.05);
  const middleLoopOk =
    middleExtended ||
    (dist2d(middleTip, middleMcp) > palmScale * 0.4 &&
      dist2d(middleTip, wrist) > dist2d(middleMcp, wrist) * 1.05);

  let indexHit = pinchDzOk && pinchNorm <= idxLimit && indexLoopOk && !allFolded;
  let middleHit = midDzOk && middlePinchNorm <= midLimit && middleLoopOk && !allFolded;
  if (indexHit && middleHit) {
    if (pinchDist <= middleDist) {
      middleHit = false;
    } else {
      indexHit = false;
    }
  }

  let pose: RawHandPose = "none";
  let confidence = 0;

  if (indexHit) {
    pose = "pinch";
    confidence = Math.min(0.98, 0.84 + Math.max(0, idxLimit - pinchNorm) * 0.5);
  } else if (middleHit) {
    pose = "middle_pinch";
    confidence = Math.min(0.98, 0.84 + Math.max(0, midLimit - middlePinchNorm) * 0.5);
  } else if (
    fingersUp === 4 ||
    (fingersUp === 3 && indexExtended && middleExtended && ringExtended)
  ) {
    pose = "open_palm";
    confidence = fingersUp === 4 ? 0.92 : 0.84;
  } else if (
    indexExtended &&
    pinkyExtended &&
    !middleExtended &&
    !ringExtended &&
    isFingerFolded(landmarks, "middle") &&
    isFingerFolded(landmarks, "ring")
  ) {
    pose = "spider";
    confidence = 0.9;
  } else if (thumbExtended && fingersUp === 0 && pinchNorm > 0.48 && middlePinchNorm > 0.48) {
    const dy = thumbTip.y - wrist.y;
    const tdy = Math.abs(thumbTip.y - thumbMcp.y);
    const tdx = Math.abs(thumbTip.x - thumbMcp.x);
    if (dy > palmScale * 0.38 && tdy > Math.max(palmScale * 0.22, tdx * 1.15)) {
      pose = "thumb_down";
      confidence = 0.88;
    } else {
      pose = "fist";
      confidence = 0.86;
    }
  } else if (fingersUp === 0) {
    pose = "fist";
    confidence = 0.9;
  } else if (indexExtended && middleExtended && !ringExtended && !pinkyExtended) {
    pose = "two";
    confidence = 0.88;
  } else if (indexExtended && !middleExtended && !ringExtended && !pinkyExtended) {
    pose = "point";
    confidence = 0.89;
  }

  return {
    pose,
    confidence,
    palmScale: rawPalmScale,
    pinchNorm,
    middlePinchNorm,
    indexExtended,
    middleExtended,
    ringExtended,
    pinkyExtended,
    thumbExtended,
  };
}

export interface GestureFsmSnapshot {
  readonly activeGesture: GestureKind;
  readonly clutchActive: boolean;
  readonly pinchActive: boolean;
  readonly pinchDragging: boolean;
  readonly pinchFrozen: boolean;
  readonly windowGrabActive: boolean;
  readonly faceGuardSuppressed: boolean;
  readonly muted: boolean;
  readonly gameGuardActive: boolean;
  readonly estopActive: boolean;
  readonly pointer: PointerCoordinate | null;
}

export interface GestureStepResult {
  readonly activeGesture: GestureKind;
  readonly pointer: PointerCoordinate | null;
  readonly events: ReadonlyArray<GestureDispatchEvent>;
  readonly suppressedBy: GestureSuppressionReason | null;
  readonly clutchActive: boolean;
  readonly pinchFrozen: boolean;
  readonly faceGuardSuppressed: boolean;
  readonly handCount: number;
}

/**
 * Pure deterministic gesture state machine shared between runtime and tests.
 * Handles pinch-freeze hysteresis, clutch dwell toggling, scroll/swipe cooldowns,
 * window grab + multi-monitor fling, face-guard, game-guard, and mute suppression.
 */
export class LunaxGestureFsm {
  private config: VisionConfig;
  private readonly filterX: OneEuroFilter1D;
  private readonly filterY: OneEuroFilter1D;

  private eventSeq = 0;
  private muted = false;
  private gameGuardActive = false;
  private estopActive = false;

  private activeGesture: GestureKind = "none";
  private pointer: PointerCoordinate | null = null;
  private lastCommittedPointer: { x: number; y: number } | null = null;

  private pinchActive = false;
  private pinchDragging = false;
  private pinchStartMs = 0;
  private pinchFrozenPointer: { x: number; y: number } | null = null;
  private pinchCooldownUntilMs = 0;

  private rightClickActive = false;
  private rightClickCooldownUntilMs = 0;

  private doubleClickActive = false;
  private doubleClickCooldownUntilMs = 0;

  private clutchActive = false;
  private fistStartMs: number | null = null;
  private fistToggledClutch = false;
  private clutchCooldownUntilMs = 0;

  private twoFingerPrev: { x: number; y: number; tMs: number } | null = null;
  private scrollCooldownUntilMs = 0;
  private swipeCooldownUntilMs = 0;

  private windowGrabActive = false;
  private windowGrabPrev: { x: number; y: number; tMs: number } | null = null;
  private windowFlingCooldownUntilMs = 0;

  private radialHoldStartMs: number | null = null;
  private radialCooldownUntilMs = 0;

  private wakeHoldStartMs: number | null = null;
  private wakeCooldownUntilMs = 0;

  private estopHoldStartMs: number | null = null;
  private estopCooldownUntilMs = 0;

  private faceGuardSuppressed = false;

  constructor(config?: VisionConfigPatch) {
    this.config = config
      ? mergeVisionConfig(DEFAULT_LUNAX_VISION_CONFIG, config)
      : DEFAULT_LUNAX_VISION_CONFIG;
    this.filterX = new OneEuroFilter1D(
      this.config.oneEuroMinCutoff,
      this.config.oneEuroBeta,
      this.config.oneEuroDCutoff,
    );
    this.filterY = new OneEuroFilter1D(
      this.config.oneEuroMinCutoff,
      this.config.oneEuroBeta,
      this.config.oneEuroDCutoff,
    );
  }

  updateConfig(patch: VisionConfigPatch): void {
    this.config = mergeVisionConfig(this.config, patch);
    this.filterX.configure(
      this.config.oneEuroMinCutoff,
      this.config.oneEuroBeta,
      this.config.oneEuroDCutoff,
    );
    this.filterY.configure(
      this.config.oneEuroMinCutoff,
      this.config.oneEuroBeta,
      this.config.oneEuroDCutoff,
    );
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
  }

  setGameGuard(active: boolean): void {
    this.gameGuardActive = active;
  }

  reset(): void {
    this.filterX.reset();
    this.filterY.reset();
    this.activeGesture = "none";
    this.pointer = null;
    this.lastCommittedPointer = null;
    this.pinchActive = false;
    this.pinchDragging = false;
    this.pinchStartMs = 0;
    this.pinchFrozenPointer = null;
    this.pinchCooldownUntilMs = 0;
    this.rightClickActive = false;
    this.rightClickCooldownUntilMs = 0;
    this.doubleClickActive = false;
    this.doubleClickCooldownUntilMs = 0;
    this.clutchActive = false;
    this.fistStartMs = null;
    this.fistToggledClutch = false;
    this.clutchCooldownUntilMs = 0;
    this.twoFingerPrev = null;
    this.scrollCooldownUntilMs = 0;
    this.swipeCooldownUntilMs = 0;
    this.windowGrabActive = false;
    this.windowGrabPrev = null;
    this.windowFlingCooldownUntilMs = 0;
    this.radialHoldStartMs = null;
    this.radialCooldownUntilMs = 0;
    this.wakeHoldStartMs = null;
    this.wakeCooldownUntilMs = 0;
    this.estopHoldStartMs = null;
    this.estopCooldownUntilMs = 0;
    this.estopActive = false;
    this.faceGuardSuppressed = false;
  }

  getState(): GestureFsmSnapshot {
    return {
      activeGesture: this.activeGesture,
      clutchActive: this.clutchActive,
      pinchActive: this.pinchActive,
      pinchDragging: this.pinchDragging,
      pinchFrozen: this.pinchFrozenPointer !== null && !this.pinchDragging,
      windowGrabActive: this.windowGrabActive,
      faceGuardSuppressed: this.faceGuardSuppressed,
      muted: this.muted,
      gameGuardActive: this.gameGuardActive,
      estopActive: this.estopActive,
      pointer: this.pointer,
    };
  }

  private getBinding(gesture: GestureKind): GestureBinding | undefined {
    return this.config.bindings.find((binding) => binding.gesture === gesture);
  }

  private isGestureEnabled(gesture: GestureKind): boolean {
    const binding = this.getBinding(gesture);
    if (!binding) return true;
    if (!binding.enabled) return false;
    if (binding.handMode !== "both" && binding.handMode !== this.config.handMode) {
      return false;
    }
    return true;
  }

  private nextId(gesture: GestureKind): string {
    this.eventSeq += 1;
    return `gv2_${this.eventSeq}_${gesture}`;
  }

  private emit(
    events: GestureDispatchEvent[],
    input: {
      readonly timestampMs: number;
      readonly gesture: GestureKind;
      readonly phase: GesturePhase;
      readonly hand: Handedness | null;
      readonly confidence: number;
      readonly pointer: PointerCoordinate | null;
      readonly deltaX?: number | undefined;
      readonly deltaY?: number | undefined;
      readonly velocityX?: number | undefined;
      readonly velocityY?: number | undefined;
      readonly targetDirection?: GestureDirection | undefined;
      readonly suppressedBy?: GestureSuppressionReason | null | undefined;
    },
  ): boolean {
    if (!this.isGestureEnabled(input.gesture)) {
      return false;
    }
    const binding = this.getBinding(input.gesture);
    events.push({
      id: this.nextId(input.gesture),
      timestampMs: input.timestampMs,
      gesture: input.gesture,
      phase: input.phase,
      hand: input.hand,
      confidence: input.confidence,
      pointer: input.pointer,
      ...(input.deltaX !== undefined ? { deltaX: input.deltaX } : {}),
      ...(input.deltaY !== undefined ? { deltaY: input.deltaY } : {}),
      ...(input.velocityX !== undefined ? { velocityX: input.velocityX } : {}),
      ...(input.velocityY !== undefined ? { velocityY: input.velocityY } : {}),
      ...(input.targetDirection !== undefined ? { targetDirection: input.targetDirection } : {}),
      ...(input.suppressedBy !== undefined ? { suppressedBy: input.suppressedBy } : {}),
      ...(binding?.action !== undefined ? { action: binding.action } : {}),
    });
    return true;
  }

  private releaseActiveLatches(
    events: GestureDispatchEvent[],
    timestampMs: number,
    suppressedBy: GestureSuppressionReason | null,
  ): void {
    if (this.pinchDragging) {
      this.emit(events, {
        timestampMs,
        gesture: "pinch_drag",
        phase: "end",
        hand: this.config.dominantHand,
        confidence: 1,
        pointer: this.pointer,
        suppressedBy,
      });
    }
    if (this.windowGrabActive) {
      this.emit(events, {
        timestampMs,
        gesture: "window_grab",
        phase: "end",
        hand: this.config.dominantHand,
        confidence: 1,
        pointer: this.pointer,
        suppressedBy,
      });
    }
    this.pinchActive = false;
    this.pinchDragging = false;
    this.pinchFrozenPointer = null;
    this.rightClickActive = false;
    this.doubleClickActive = false;
    this.windowGrabActive = false;
    this.windowGrabPrev = null;
    this.twoFingerPrev = null;
    this.fistStartMs = null;
    this.fistToggledClutch = false;
    this.radialHoldStartMs = null;
    this.wakeHoldStartMs = null;
    this.estopHoldStartMs = null;
    this.activeGesture = "none";
  }

  private filterPointer(
    landmarks: ReadonlyArray<HandLandmarkPoint>,
    timestampMs: number,
    frozen: boolean,
  ): PointerCoordinate {
    if (frozen && this.pinchFrozenPointer) {
      return {
        x: this.pinchFrozenPointer.x,
        y: this.pinchFrozenPointer.y,
        frozen: true,
      };
    }

    const indexTip = landmarks[8]!;
    const rawX = clamp01(this.config.mirrorX ? 1 - indexTip.x : indexTip.x);
    const rawY = clamp01(indexTip.y);
    const tSec = timestampMs / 1000;
    const fx = clamp01(this.filterX.filter(rawX, tSec));
    const fy = clamp01(this.filterY.filter(rawY, tSec));

    if (this.lastCommittedPointer) {
      const movement = Math.hypot(
        fx - this.lastCommittedPointer.x,
        fy - this.lastCommittedPointer.y,
      );
      if (movement < this.config.deadzone) {
        return {
          x: this.lastCommittedPointer.x,
          y: this.lastCommittedPointer.y,
          frozen: false,
        };
      }
    }

    this.lastCommittedPointer = { x: fx, y: fy };
    return { x: fx, y: fy, frozen: false };
  }

  step(frame: HandFrameInput): GestureStepResult {
    const events: GestureDispatchEvent[] = [];
    const ts = frame.timestampMs;

    const effectiveMuted = this.muted || frame.muted === true;
    if (effectiveMuted) {
      this.faceGuardSuppressed = false;
      this.releaseActiveLatches(events, ts, "muted");
      return {
        activeGesture: "none",
        pointer: this.pointer,
        events,
        suppressedBy: "muted",
        clutchActive: this.clutchActive,
        pinchFrozen: false,
        faceGuardSuppressed: false,
        handCount: frame.hands.length,
      };
    }

    const effectiveGameGuard =
      this.config.gameGuardEnabled &&
      !this.config.gameGuardOverride &&
      (this.gameGuardActive || frame.gameGuardActive === true);
    if (effectiveGameGuard) {
      this.faceGuardSuppressed = false;
      this.releaseActiveLatches(events, ts, "game_guard");
      return {
        activeGesture: "none",
        pointer: this.pointer,
        events,
        suppressedBy: "game_guard",
        clutchActive: this.clutchActive,
        pinchFrozen: false,
        faceGuardSuppressed: false,
        handCount: frame.hands.length,
      };
    }

    const validHands = frame.hands.filter((hand) => hand.landmarks.length >= 21);
    const faceBox = frame.faceBox ?? null;
    const usableHands =
      this.config.faceGuardEnabled && faceBox
        ? validHands.filter((hand) => !isHandNearFaceGuard(hand.landmarks, faceBox))
        : validHands;

    this.faceGuardSuppressed = validHands.length > 0 && usableHands.length === 0;
    if (this.faceGuardSuppressed) {
      this.releaseActiveLatches(events, ts, "face_guard");
      return {
        activeGesture: "none",
        pointer: this.pointer,
        events,
        suppressedBy: "face_guard",
        clutchActive: this.clutchActive,
        pinchFrozen: false,
        faceGuardSuppressed: true,
        handCount: validHands.length,
      };
    }

    if (usableHands.length === 0) {
      this.estopActive = false;
      this.releaseActiveLatches(events, ts, null);
      return {
        activeGesture: "none",
        pointer: this.pointer,
        events,
        suppressedBy: null,
        clutchActive: this.clutchActive,
        pinchFrozen: false,
        faceGuardSuppressed: false,
        handCount: 0,
      };
    }

    const dominant = this.config.dominantHand;
    const nonDominant: Handedness = dominant === "right" ? "left" : "right";

    const pointerHand =
      usableHands.find((hand) => hand.handedness === dominant) ??
      (this.config.handMode === "single_hand" ? usableHands[0] : undefined);
    const actionHand =
      this.config.handMode === "two_hand"
        ? usableHands.find((hand) => hand.handedness === nonDominant)
        : undefined;

    const pointerClass = pointerHand
      ? classifyHandPose(pointerHand.landmarks, {
          prevPinch: this.config.handMode === "single_hand" && this.pinchActive,
          prevMiddlePinch: this.config.handMode === "single_hand" && this.rightClickActive,
          enterThreshold: this.config.pinchEnterThreshold,
          exitThreshold: this.config.pinchExitThreshold,
        })
      : null;

    const actionClass = actionHand
      ? classifyHandPose(actionHand.landmarks, {
          prevPinch: this.config.handMode === "two_hand" && this.pinchActive,
          prevMiddlePinch: false,
          enterThreshold: this.config.pinchEnterThreshold,
          exitThreshold: this.config.pinchExitThreshold,
        })
      : null;

    const bothOpenPalms = pointerClass?.pose === "open_palm" && actionClass?.pose === "open_palm";
    const thumbDownStop = pointerClass?.pose === "thumb_down";
    if (bothOpenPalms || thumbDownStop) {
      if (this.estopHoldStartMs === null) {
        this.estopHoldStartMs = ts;
      }
      const estopHoldRequired = this.getBinding("estop")?.requiresHoldMs ?? 260;
      const estopCooldown = this.getBinding("estop")?.cooldownMs ?? 800;
      if (ts - this.estopHoldStartMs >= estopHoldRequired && ts >= this.estopCooldownUntilMs) {
        this.releaseActiveLatches(events, ts, "estop");
        this.estopActive = true;
        this.estopCooldownUntilMs = ts + estopCooldown;
        this.activeGesture = "estop";
        this.emit(events, {
          timestampMs: ts,
          gesture: "estop",
          phase: "trigger",
          hand: pointerHand?.handedness ?? null,
          confidence: pointerClass?.confidence ?? 0.9,
          pointer: this.pointer,
        });
        return {
          activeGesture: "estop",
          pointer: this.pointer,
          events,
          suppressedBy: "estop",
          clutchActive: this.clutchActive,
          pinchFrozen: false,
          faceGuardSuppressed: false,
          handCount: usableHands.length,
        };
      }
    } else {
      this.estopHoldStartMs = null;
      this.estopActive = false;
    }

    // Clutch dwell toggle on pointer hand fist.
    if (pointerHand && pointerClass?.pose === "fist") {
      if (this.fistStartMs === null) {
        this.fistStartMs = ts;
        this.fistToggledClutch = false;
      }
      if (
        !this.fistToggledClutch &&
        ts - this.fistStartMs >= this.config.clutchDwellMs &&
        ts >= this.clutchCooldownUntilMs
      ) {
        this.clutchActive = !this.clutchActive;
        this.fistToggledClutch = true;
        const clutchCooldown = this.getBinding("clutch_pause")?.cooldownMs ?? 350;
        this.clutchCooldownUntilMs = ts + clutchCooldown;
        if (this.clutchActive) {
          this.pinchActive = false;
          this.pinchDragging = false;
          this.pinchFrozenPointer = null;
          this.twoFingerPrev = null;
        }
        this.activeGesture = "clutch_pause";
        this.emit(events, {
          timestampMs: ts,
          gesture: "clutch_pause",
          phase: this.clutchActive ? "start" : "end",
          hand: pointerHand.handedness,
          confidence: pointerClass.confidence,
          pointer: this.pointer,
        });
      }
      if (this.clutchActive) {
        return {
          activeGesture: "clutch_pause",
          pointer: this.pointer ? { ...this.pointer, frozen: true } : null,
          events,
          suppressedBy: "clutch",
          clutchActive: true,
          pinchFrozen: false,
          faceGuardSuppressed: false,
          handCount: usableHands.length,
        };
      }
    } else {
      this.fistStartMs = null;
      this.fistToggledClutch = false;
    }

    if (this.clutchActive) {
      return {
        activeGesture: "clutch_pause",
        pointer: this.pointer ? { ...this.pointer, frozen: true } : null,
        events,
        suppressedBy: "clutch",
        clutchActive: true,
        pinchFrozen: false,
        faceGuardSuppressed: false,
        handCount: usableHands.length,
      };
    }

    // Determine whether pinch is active (single-hand uses pointer hand; two-hand uses action hand).
    const pinchSourceHand = this.config.handMode === "two_hand" ? actionHand : pointerHand;
    const pinchSourceClass = this.config.handMode === "two_hand" ? actionClass : pointerClass;
    const isPinchingNow = pinchSourceClass?.pose === "pinch";

    // Handle pointer updates with strict pinch-freeze on onset before drag hold threshold.
    if (pointerHand) {
      if (isPinchingNow && !this.pinchActive) {
        // Latch exact current filtered pointer before thumb/index closure drifts the index tip.
        const anchor =
          this.lastCommittedPointer ?? this.filterPointer(pointerHand.landmarks, ts, false);
        this.pinchFrozenPointer = { x: anchor.x, y: anchor.y };
        this.pointer = { x: anchor.x, y: anchor.y, frozen: true };
      } else {
        const shouldFreeze = isPinchingNow && !this.pinchDragging;
        this.pointer = this.filterPointer(pointerHand.landmarks, ts, shouldFreeze);
      }
    }

    // Pinch click / pinch drag state machine with hysteresis.
    if (isPinchingNow && pinchSourceHand && pinchSourceClass) {
      if (!this.pinchActive) {
        this.pinchActive = true;
        this.pinchDragging = false;
        this.pinchStartMs = ts;
        if (this.pointer && !this.pinchFrozenPointer) {
          this.pinchFrozenPointer = { x: this.pointer.x, y: this.pointer.y };
        }
        this.activeGesture = "pinch_click";
      } else if (!this.pinchDragging && ts - this.pinchStartMs >= this.config.pinchDragHoldMs) {
        this.pinchDragging = true;
        this.pinchFrozenPointer = null;
        if (pointerHand) {
          this.pointer = this.filterPointer(pointerHand.landmarks, ts, false);
        }
        this.activeGesture = "pinch_drag";
        this.emit(events, {
          timestampMs: ts,
          gesture: "pinch_drag",
          phase: "start",
          hand: pinchSourceHand.handedness,
          confidence: pinchSourceClass.confidence,
          pointer: this.pointer,
        });
      } else if (this.pinchDragging) {
        this.activeGesture = "pinch_drag";
        this.emit(events, {
          timestampMs: ts,
          gesture: "pinch_drag",
          phase: "hold",
          hand: pinchSourceHand.handedness,
          confidence: pinchSourceClass.confidence,
          pointer: this.pointer,
        });
      }
    } else if (this.pinchActive) {
      const clickPointer: PointerCoordinate | null = this.pinchFrozenPointer
        ? { x: this.pinchFrozenPointer.x, y: this.pinchFrozenPointer.y, frozen: true }
        : this.pointer;
      if (this.pinchDragging) {
        this.emit(events, {
          timestampMs: ts,
          gesture: "pinch_drag",
          phase: "end",
          hand: pinchSourceHand?.handedness ?? dominant,
          confidence: 0.9,
          pointer: this.pointer,
        });
      } else if (ts >= this.pinchCooldownUntilMs) {
        const cooldown = this.getBinding("pinch_click")?.cooldownMs ?? 140;
        this.pinchCooldownUntilMs = ts + cooldown;
        this.emit(events, {
          timestampMs: ts,
          gesture: "pinch_click",
          phase: "trigger",
          hand: pinchSourceHand?.handedness ?? dominant,
          confidence: 0.92,
          pointer: clickPointer,
        });
      }
      this.pinchActive = false;
      this.pinchDragging = false;
      this.pinchFrozenPointer = null;
      this.activeGesture = "none";
    }

    // Right click: middle_pinch in single-hand mode, or V-sign ("two") on action hand in two-hand mode.
    const isRightClickPose =
      this.config.handMode === "two_hand"
        ? actionClass?.pose === "two"
        : pointerClass?.pose === "middle_pinch";
    if (isRightClickPose) {
      if (!this.rightClickActive && ts >= this.rightClickCooldownUntilMs) {
        this.rightClickActive = true;
        const cooldown = this.getBinding("right_click")?.cooldownMs ?? 320;
        this.rightClickCooldownUntilMs = ts + cooldown;
        this.activeGesture = "right_click";
        this.emit(events, {
          timestampMs: ts,
          gesture: "right_click",
          phase: "trigger",
          hand:
            this.config.handMode === "two_hand"
              ? (actionHand?.handedness ?? nonDominant)
              : (pointerHand?.handedness ?? dominant),
          confidence:
            this.config.handMode === "two_hand"
              ? (actionClass?.confidence ?? 0.88)
              : (pointerClass?.confidence ?? 0.88),
          pointer: this.pointer,
        });
      }
    } else {
      this.rightClickActive = false;
    }

    // Two-hand action gestures: double click (action fist) and radial menu (action open palm dwell).
    if (this.config.handMode === "two_hand" && actionHand && actionClass) {
      if (actionClass.pose === "fist") {
        if (!this.doubleClickActive && ts >= this.doubleClickCooldownUntilMs) {
          this.doubleClickActive = true;
          const cooldown = this.getBinding("double_click")?.cooldownMs ?? 380;
          this.doubleClickCooldownUntilMs = ts + cooldown;
          this.activeGesture = "double_click";
          this.emit(events, {
            timestampMs: ts,
            gesture: "double_click",
            phase: "trigger",
            hand: actionHand.handedness,
            confidence: actionClass.confidence,
            pointer: this.pointer,
          });
        }
      } else {
        this.doubleClickActive = false;
      }

      if (actionClass.pose === "open_palm" && !bothOpenPalms) {
        if (this.radialHoldStartMs === null) {
          this.radialHoldStartMs = ts;
        }
        const radialHoldMs = this.getBinding("radial_menu")?.requiresHoldMs ?? 360;
        const radialCooldown = this.getBinding("radial_menu")?.cooldownMs ?? 600;
        if (ts - this.radialHoldStartMs >= radialHoldMs && ts >= this.radialCooldownUntilMs) {
          this.radialCooldownUntilMs = ts + radialCooldown;
          this.radialHoldStartMs = ts;
          this.activeGesture = "radial_menu";
          this.emit(events, {
            timestampMs: ts,
            gesture: "radial_menu",
            phase: "trigger",
            hand: actionHand.handedness,
            confidence: actionClass.confidence,
            pointer: this.pointer,
          });
        }
      } else {
        this.radialHoldStartMs = null;
      }
    } else {
      this.doubleClickActive = false;
      this.radialHoldStartMs = null;
    }

    // Window grab & multi-monitor fling (Spider-Man pose on pointer hand).
    if (pointerHand && pointerClass?.pose === "spider") {
      const palmX = clamp01(
        this.config.mirrorX ? 1 - pointerHand.landmarks[9]!.x : pointerHand.landmarks[9]!.x,
      );
      const palmY = clamp01(pointerHand.landmarks[9]!.y);
      if (!this.windowGrabActive) {
        this.windowGrabActive = true;
        this.windowGrabPrev = { x: palmX, y: palmY, tMs: ts };
        this.activeGesture = "window_grab";
        this.emit(events, {
          timestampMs: ts,
          gesture: "window_grab",
          phase: "start",
          hand: pointerHand.handedness,
          confidence: pointerClass.confidence,
          pointer: this.pointer,
        });
      } else if (this.windowGrabPrev) {
        const dtSec = Math.max(0.008, (ts - this.windowGrabPrev.tMs) / 1000);
        const dx = palmX - this.windowGrabPrev.x;
        const dy = palmY - this.windowGrabPrev.y;
        const vx = dx / dtSec;
        const vy = dy / dtSec;
        this.windowGrabPrev = { x: palmX, y: palmY, tMs: ts };

        if (
          Math.abs(vx) >= this.config.windowFlingVelocityThreshold &&
          Math.abs(vx) > Math.abs(vy) * 1.4 &&
          ts >= this.windowFlingCooldownUntilMs
        ) {
          const flingCooldown = this.getBinding("window_fling")?.cooldownMs ?? 650;
          this.windowFlingCooldownUntilMs = ts + flingCooldown;
          this.windowGrabActive = false;
          this.windowGrabPrev = null;
          this.activeGesture = "window_fling";
          this.emit(events, {
            timestampMs: ts,
            gesture: "window_fling",
            phase: "trigger",
            hand: pointerHand.handedness,
            confidence: pointerClass.confidence,
            pointer: this.pointer,
            deltaX: dx,
            deltaY: dy,
            velocityX: vx,
            velocityY: vy,
            targetDirection: vx < 0 ? "left" : "right",
          });
        } else {
          this.activeGesture = "window_grab";
          this.emit(events, {
            timestampMs: ts,
            gesture: "window_grab",
            phase: "hold",
            hand: pointerHand.handedness,
            confidence: pointerClass.confidence,
            pointer: this.pointer,
            deltaX: dx,
            deltaY: dy,
            velocityX: vx,
            velocityY: vy,
          });
        }
      }
    } else if (this.windowGrabActive) {
      this.windowGrabActive = false;
      this.windowGrabPrev = null;
      this.emit(events, {
        timestampMs: ts,
        gesture: "window_grab",
        phase: "end",
        hand: pointerHand?.handedness ?? dominant,
        confidence: 0.9,
        pointer: this.pointer,
      });
    }

    // Two-finger scroll & horizontal swipe on pointer hand.
    if (pointerHand && pointerClass?.pose === "two") {
      const idxTip = pointerHand.landmarks[8]!;
      const midTip = pointerHand.landmarks[12]!;
      const midX = clamp01(
        this.config.mirrorX ? 1 - (idxTip.x + midTip.x) / 2 : (idxTip.x + midTip.x) / 2,
      );
      const midY = clamp01((idxTip.y + midTip.y) / 2);
      if (this.twoFingerPrev) {
        const dtSec = Math.max(0.008, (ts - this.twoFingerPrev.tMs) / 1000);
        const dx = midX - this.twoFingerPrev.x;
        const dy = midY - this.twoFingerPrev.y;
        const vx = dx / dtSec;
        const vy = dy / dtSec;

        if (
          Math.abs(vx) >= this.config.swipeVelocityThreshold &&
          Math.abs(vx) > Math.abs(vy) * 1.5 &&
          ts >= this.swipeCooldownUntilMs
        ) {
          const swipeGesture: GestureKind = vx < 0 ? "swipe_left" : "swipe_right";
          this.swipeCooldownUntilMs = ts + this.config.swipeCooldownMs;
          this.scrollCooldownUntilMs = Math.max(this.scrollCooldownUntilMs, ts + 220);
          this.activeGesture = swipeGesture;
          this.emit(events, {
            timestampMs: ts,
            gesture: swipeGesture,
            phase: "trigger",
            hand: pointerHand.handedness,
            confidence: pointerClass.confidence,
            pointer: this.pointer,
            deltaX: dx,
            deltaY: dy,
            velocityX: vx,
            velocityY: vy,
            targetDirection: vx < 0 ? "left" : "right",
          });
        } else if (Math.abs(dy) >= 0.012 && ts >= this.scrollCooldownUntilMs) {
          this.scrollCooldownUntilMs = ts + this.config.scrollCooldownMs;
          this.activeGesture = "scroll";
          this.emit(events, {
            timestampMs: ts,
            gesture: "scroll",
            phase: "trigger",
            hand: pointerHand.handedness,
            confidence: pointerClass.confidence,
            pointer: this.pointer,
            deltaX: dx,
            deltaY: dy * this.config.scrollSensitivity,
            velocityY: vy,
            targetDirection: dy < 0 ? "up" : "down",
          });
        }
      }
      this.twoFingerPrev = { x: midX, y: midY, tMs: ts };
    } else {
      this.twoFingerPrev = null;
    }

    // Open palm wake dwell on pointer hand (when not triggering two-hand estop).
    if (pointerHand && pointerClass?.pose === "open_palm" && !bothOpenPalms) {
      if (this.wakeHoldStartMs === null) {
        this.wakeHoldStartMs = ts;
      }
      const wakeHoldMs = this.getBinding("open_palm_wake")?.requiresHoldMs ?? 450;
      const wakeCooldown = this.getBinding("open_palm_wake")?.cooldownMs ?? 900;
      if (ts - this.wakeHoldStartMs >= wakeHoldMs && ts >= this.wakeCooldownUntilMs) {
        this.wakeCooldownUntilMs = ts + wakeCooldown;
        this.wakeHoldStartMs = ts;
        this.activeGesture = "open_palm_wake";
        this.emit(events, {
          timestampMs: ts,
          gesture: "open_palm_wake",
          phase: "trigger",
          hand: pointerHand.handedness,
          confidence: pointerClass.confidence,
          pointer: this.pointer,
        });
      }
    } else {
      this.wakeHoldStartMs = null;
    }

    if (events.length === 0 && !this.pinchActive && !this.windowGrabActive) {
      if (pointerClass?.pose === "point") {
        this.activeGesture = "point";
      } else if (pointerClass?.pose === "two") {
        this.activeGesture = "scroll";
      } else {
        this.activeGesture = "none";
      }
    }

    return {
      activeGesture: this.activeGesture,
      pointer: this.pointer,
      events,
      suppressedBy: null,
      clutchActive: this.clutchActive,
      pinchFrozen: this.pinchFrozenPointer !== null && !this.pinchDragging,
      faceGuardSuppressed: false,
      handCount: usableHands.length,
    };
  }
}
