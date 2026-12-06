import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as PubSub from "effect/PubSub";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

import { ServerConfig } from "../config.ts";
import { resolveLunaxOsBinaryPath } from "../mcp/lunaxOs/LunaxOsTools.ts";

const LUNAX_EVENT_SOURCES = ["sensord", "hardware", "vision", "proactive", "system"] as const;
export type LunaxEventSource = (typeof LUNAX_EVENT_SOURCES)[number];
export const LunaxEventSourceSchema = Schema.Literals(LUNAX_EVENT_SOURCES);

const LUNAX_IDLE_STATES = ["active", "idle", "away"] as const;
export type LunaxIdleState = (typeof LUNAX_IDLE_STATES)[number];

export const WindowFocusedEventSchema = Schema.Struct({
  type: Schema.Literal("window_focused"),
  timestampIso: Schema.String,
  source: LunaxEventSourceSchema,
  hwnd: Schema.Number,
  processName: Schema.String,
  title: Schema.String,
});

export const ClipboardChangedEventSchema = Schema.Struct({
  type: Schema.Literal("clipboard_changed"),
  timestampIso: Schema.String,
  source: LunaxEventSourceSchema,
  sequenceNumber: Schema.Number,
});

export const IdleChangedEventSchema = Schema.Struct({
  type: Schema.Literal("idle_changed"),
  timestampIso: Schema.String,
  source: LunaxEventSourceSchema,
  idleSeconds: Schema.Number,
  state: Schema.Literals(LUNAX_IDLE_STATES),
  thresholdSeconds: Schema.Number,
});

export const PowerChangedEventSchema = Schema.Struct({
  type: Schema.Literal("power_changed"),
  timestampIso: Schema.String,
  source: LunaxEventSourceSchema,
  hasBattery: Schema.Boolean,
  acPowerConnected: Schema.NullOr(Schema.Boolean),
  chargePercent: Schema.NullOr(Schema.Number),
  status: Schema.String,
});

export const RfidTappedEventSchema = Schema.Struct({
  type: Schema.Literal("rfid_tapped"),
  timestampIso: Schema.String,
  source: LunaxEventSourceSchema,
  uid: Schema.String,
  deviceId: Schema.optional(Schema.String),
  label: Schema.optional(Schema.String),
});

export const TouchRisingEdgeEventSchema = Schema.Struct({
  type: Schema.Literal("touch_rising_edge"),
  timestampIso: Schema.String,
  source: LunaxEventSourceSchema,
  channel: Schema.optional(Schema.String),
  deviceId: Schema.optional(Schema.String),
  durationMs: Schema.optional(Schema.Number),
});

export const PresenceChangedEventSchema = Schema.Struct({
  type: Schema.Literal("presence_changed"),
  timestampIso: Schema.String,
  source: LunaxEventSourceSchema,
  present: Schema.Boolean,
  state: Schema.Literals(["arrived", "absent"]),
  confidence: Schema.optional(Schema.Number),
  cameraId: Schema.optional(Schema.String),
});

export const RoutineTriggeredEventSchema = Schema.Struct({
  type: Schema.Literal("routine_triggered"),
  timestampIso: Schema.String,
  source: LunaxEventSourceSchema,
  routineId: Schema.String,
  routineName: Schema.String,
  triggeredBy: Schema.Literals(["schedule", "manual", "event"]),
  status: Schema.String,
  summary: Schema.String,
});

export const ApprovalDecidedEventSchema = Schema.Struct({
  type: Schema.Literal("approval_decided"),
  timestampIso: Schema.String,
  source: LunaxEventSourceSchema,
  approvalId: Schema.String,
  routineId: Schema.String,
  decision: Schema.Literals(["approved", "rejected"]),
  note: Schema.optional(Schema.NullOr(Schema.String)),
  executionSummary: Schema.optional(Schema.String),
});

export const LunaxSystemEventSchema = Schema.Union([
  WindowFocusedEventSchema,
  ClipboardChangedEventSchema,
  IdleChangedEventSchema,
  PowerChangedEventSchema,
  RfidTappedEventSchema,
  TouchRisingEdgeEventSchema,
  PresenceChangedEventSchema,
  RoutineTriggeredEventSchema,
  ApprovalDecidedEventSchema,
]);

export type LunaxSystemEvent = Schema.Schema.Type<typeof LunaxSystemEventSchema>;
export type LunaxSystemEventType = LunaxSystemEvent["type"];

type OptionalMeta<E> = E extends {
  readonly timestampIso: string;
  readonly source: LunaxEventSource;
}
  ? Omit<E, "timestampIso" | "source"> & {
      readonly timestampIso?: string | undefined;
      readonly source?: LunaxEventSource | undefined;
    }
  : never;

export type LunaxSystemEventInput = OptionalMeta<LunaxSystemEvent>;

const SensordWireEventSchema = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("sensor_ready"),
    timestampMs: Schema.Number,
    intervalMs: Schema.Number,
    once: Schema.Boolean,
  }),
  Schema.Struct({
    type: Schema.Literal("window_focused"),
    timestampMs: Schema.Number,
    hwnd: Schema.Number,
    processName: Schema.String,
    title: Schema.String,
  }),
  Schema.Struct({
    type: Schema.Literal("clipboard_changed"),
    timestampMs: Schema.Number,
    sequenceNumber: Schema.Number,
  }),
  Schema.Struct({
    type: Schema.Literal("idle_changed"),
    timestampMs: Schema.Number,
    idleSeconds: Schema.Number,
    state: Schema.Literals(LUNAX_IDLE_STATES),
    thresholdSeconds: Schema.Number,
  }),
  Schema.Struct({
    type: Schema.Literal("power_changed"),
    timestampMs: Schema.Number,
    hasBattery: Schema.Boolean,
    acPowerConnected: Schema.NullOr(Schema.Boolean),
    chargePercent: Schema.NullOr(Schema.Number),
    status: Schema.String,
  }),
]);

const decodeSensordLine = Schema.decodeUnknownOption(Schema.fromJsonString(SensordWireEventSchema));

export function parseSensordEventLine(line: string): Option.Option<LunaxSystemEvent> {
  const trimmed = line.trim();
  if (trimmed.length === 0) return Option.none();
  const decoded = decodeSensordLine(trimmed);
  if (Option.isNone(decoded)) return Option.none();
  const wire = decoded.value;
  if (wire.type === "sensor_ready") return Option.none();
  const timestampIso = DateTime.formatIso(DateTime.makeUnsafe(wire.timestampMs));
  switch (wire.type) {
    case "window_focused":
      return Option.some({
        type: "window_focused",
        timestampIso,
        source: "sensord",
        hwnd: wire.hwnd,
        processName: wire.processName,
        title: wire.title,
      });
    case "clipboard_changed":
      return Option.some({
        type: "clipboard_changed",
        timestampIso,
        source: "sensord",
        sequenceNumber: wire.sequenceNumber,
      });
    case "idle_changed":
      return Option.some({
        type: "idle_changed",
        timestampIso,
        source: "sensord",
        idleSeconds: wire.idleSeconds,
        state: wire.state,
        thresholdSeconds: wire.thresholdSeconds,
      });
    case "power_changed":
      return Option.some({
        type: "power_changed",
        timestampIso,
        source: "sensord",
        hasBattery: wire.hasBattery,
        acPowerConnected: wire.acPowerConnected,
        chargePercent: wire.chargePercent,
        status: wire.status,
      });
  }
}

export interface SensordWatcherOptions {
  readonly intervalMs?: number | undefined;
  readonly once?: boolean | undefined;
  readonly binaryPath?: string | undefined;
  readonly cwd?: string | undefined;
}

export interface LunaxEventBusConfig {
  readonly historyLimit?: number | undefined;
  readonly startSensordWatcher?: boolean | undefined;
  readonly sensordOptions?: SensordWatcherOptions | undefined;
}

export interface LunaxEventBusShape {
  readonly publish: (event: LunaxSystemEventInput) => Effect.Effect<LunaxSystemEvent>;
  readonly stream: Stream.Stream<LunaxSystemEvent>;
  readonly listRecent: (limit?: number) => Effect.Effect<ReadonlyArray<LunaxSystemEvent>>;
  readonly startSensordWatcher: (options?: SensordWatcherOptions) => Effect.Effect<boolean>;
}

export class LunaxEventBus extends Context.Service<LunaxEventBus, LunaxEventBusShape>()(
  "t3/orchestration-v2/LunaxEventBus",
) {}

const PUBSUB_CAPACITY = 128;
const DEFAULT_HISTORY_LIMIT = 256;

const defaultSourceForEventType = (type: LunaxSystemEventType): LunaxEventSource => {
  switch (type) {
    case "window_focused":
    case "clipboard_changed":
    case "idle_changed":
    case "power_changed":
      return "sensord";
    case "rfid_tapped":
    case "touch_rising_edge":
      return "hardware";
    case "presence_changed":
      return "vision";
    case "routine_triggered":
    case "approval_decided":
      return "proactive";
  }
};

const makeLunaxEventBus = Effect.fn("makeLunaxEventBus")(function* (
  config: LunaxEventBusConfig = {},
) {
  const historyLimit = Math.max(1, Math.min(2_048, config.historyLimit ?? DEFAULT_HISTORY_LIMIT));
  const busScope = yield* Effect.scope;
  const pubsub = yield* PubSub.bounded<LunaxSystemEvent>(PUBSUB_CAPACITY);
  const historyRef = yield* Ref.make<ReadonlyArray<LunaxSystemEvent>>([]);
  const watcherFiberRef = yield* Ref.make<Option.Option<Fiber.Fiber<void, never>>>(Option.none());

  const spawnerOpt = yield* Effect.serviceOption(ChildProcessSpawner.ChildProcessSpawner);
  const fsOpt = yield* Effect.serviceOption(FileSystem.FileSystem);
  const pathOpt = yield* Effect.serviceOption(Path.Path);
  const envOpt = yield* Effect.serviceOption(HostProcess.Environment);
  const platformOpt = yield* Effect.serviceOption(HostProcess.Platform);
  const archOpt = yield* Effect.serviceOption(HostProcess.Architecture);
  const serverConfigOpt = yield* Effect.serviceOption(ServerConfig);

  const publish: LunaxEventBusShape["publish"] = Effect.fn("lunaxEventBus.publish")(
    function* (input) {
      const nowIso = DateTime.formatIso(yield* DateTime.now);
      const event = {
        ...input,
        timestampIso: input.timestampIso ?? nowIso,
        source: input.source ?? defaultSourceForEventType(input.type),
      } as LunaxSystemEvent;
      yield* Ref.update(historyRef, (current) => {
        const next = [event, ...current];
        return next.length > historyLimit ? next.slice(0, historyLimit) : next;
      });
      yield* PubSub.publish(pubsub, event);
      return event;
    },
  );

  const listRecent: LunaxEventBusShape["listRecent"] = Effect.fn("lunaxEventBus.listRecent")(
    function* (limit = 50) {
      const clamped = Math.max(1, Math.min(historyLimit, Math.floor(limit)));
      const history = yield* Ref.get(historyRef);
      return history.slice(0, clamped);
    },
  );

  const resolveSensordBinary = Effect.fn("lunaxEventBus.resolveSensordBinary")(function* (
    options?: SensordWatcherOptions,
  ) {
    if (
      Option.isSome(fsOpt) &&
      Option.isSome(pathOpt) &&
      Option.isSome(envOpt) &&
      Option.isSome(platformOpt) &&
      Option.isSome(archOpt)
    ) {
      const cwd = options?.cwd ?? (Option.isSome(serverConfigOpt) ? serverConfigOpt.value.cwd : "");
      return yield* resolveLunaxOsBinaryPath(cwd, options?.binaryPath).pipe(
        Effect.provideService(FileSystem.FileSystem, fsOpt.value),
        Effect.provideService(Path.Path, pathOpt.value),
        Effect.provideService(HostProcess.Environment, envOpt.value),
        Effect.provideService(HostProcess.Platform, platformOpt.value),
        Effect.provideService(HostProcess.Architecture, archOpt.value),
        Effect.orElseSucceed(() => undefined),
      );
    }
    return options?.binaryPath?.trim() || undefined;
  });

  const startSensordWatcher: LunaxEventBusShape["startSensordWatcher"] = Effect.fn(
    "lunaxEventBus.startSensordWatcher",
  )(function* (options) {
    if (Option.isNone(spawnerOpt)) {
      return false;
    }
    const existing = yield* Ref.get(watcherFiberRef);
    if (Option.isSome(existing)) {
      return true;
    }
    const binaryPath = yield* resolveSensordBinary(options);
    if (!binaryPath) {
      return false;
    }

    const args = ["sensord"];
    if (options?.intervalMs !== undefined && Number.isFinite(options.intervalMs)) {
      args.push("--interval-ms", String(Math.max(100, Math.round(options.intervalMs))));
    }
    if (options?.once === true) {
      args.push("--once");
    }

    const watcherEffect = Effect.scoped(
      Effect.gen(function* () {
        const child = yield* spawnerOpt.value.spawn(
          ChildProcess.make(binaryPath, args, {
            stdin: "ignore",
            stdout: "pipe",
            stderr: "pipe",
            forceKillAfter: "1 second",
          }),
        );
        yield* child.stderr.pipe(Stream.runDrain, Effect.ignore, Effect.forkScoped);
        yield* child.stdout.pipe(
          Stream.decodeText(),
          Stream.splitLines,
          Stream.runForEach((line) => {
            const parsed = parseSensordEventLine(line);
            return Option.isSome(parsed) ? publish(parsed.value).pipe(Effect.asVoid) : Effect.void;
          }),
        );
        yield* child.exitCode.pipe(Effect.ignore);
      }),
    ).pipe(
      Effect.catchCause((cause) =>
        Effect.logDebug("lunax.sensord.watcher-stopped", { binaryPath, cause }),
      ),
      Effect.ensuring(Ref.set(watcherFiberRef, Option.none())),
    );

    const fiber = yield* watcherEffect.pipe(Effect.forkIn(busScope));
    yield* Ref.set(watcherFiberRef, Option.some(fiber));
    return true;
  });

  if (config.startSensordWatcher === true) {
    yield* startSensordWatcher(config.sensordOptions);
  }

  return {
    publish,
    get stream() {
      return Stream.fromPubSub(pubsub);
    },
    listRecent,
    startSensordWatcher,
  } satisfies LunaxEventBusShape;
});

export const layerFromConfig = (config: LunaxEventBusConfig = {}) =>
  Layer.effect(LunaxEventBus, makeLunaxEventBus(config));

export const layer = layerFromConfig();
