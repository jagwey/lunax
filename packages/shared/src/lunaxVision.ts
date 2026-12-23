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
      "Başparmak ve orta parmak çimdiği ya da yardımcı elin V işareti bağlam menüsünü açar.",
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
  minDetectionConfidence: 0.6,
  minTrackingConfidence: 0.5,
  sensitivity: 1.35,
  deadzone: 0.0015,
  oneEuroMinCutoff: 1.2,
  oneEuroBeta: 18,
  oneEuroDCutoff: 3,
  pinchEnterThreshold: 0.3,
  pinchExitThreshold: 0.48,
  pinchDragHoldMs: 260,
  clutchDwellMs: 240,
  scrollCooldownMs: 16,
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

/** Defaults of the tracker that 4.6 replaced; they make the current one sluggish. */
const RETIRED_TUNING = {
  minDetectionConfidence: 0.72,
  minTrackingConfidence: 0.65,
  deadzone: 0.004,
  oneEuroBeta: 0.25,
  oneEuroDCutoff: 1,
  scrollCooldownMs: 60,
} as const satisfies Partial<VisionConfig>;

/** Moves values nobody touched to the current defaults and keeps the user's own. */
export function retuneSavedVisionConfig(saved: VisionConfig): VisionConfig {
  const next = { ...saved };
  for (const key of Object.keys(RETIRED_TUNING) as Array<keyof typeof RETIRED_TUNING>) {
    if (saved[key] === RETIRED_TUNING[key]) next[key] = DEFAULT_LUNAX_VISION_CONFIG[key];
  }
  return next;
}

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
