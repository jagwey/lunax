import * as Cause from "effect/Cause";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as PubSub from "effect/PubSub";
import * as Queue from "effect/Queue";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as HostProcess from "@t3tools/shared/HostProcess";
import { writeFileStringAtomically } from "@t3tools/shared/atomicWrite";
import { fromJsonStringPretty, fromLenientJson } from "@t3tools/shared/schemaJson";

import * as ServerConfig from "../config.ts";

const HARDWARE_PROTOCOL_VERSION = 1;
export const LED_SAFE_BRIGHTNESS_CAP = 220;
const CONSOLE_MAX_ENTRIES = 100;
const CONSOLE_MAX_ERRORS = 30;

/** @public */
export const HARDWARE_EXPRESSIONS = [
  "normal",
  "happy",
  "sad",
  "angry",
  "sleepy",
  "surprised",
  "listening",
  "thinking",
  "speaking",
  "error",
] as const;

/** @public */
export const HARDWARE_LED_MODES = [
  "crimson_moon",
  "breathe",
  "spin",
  "listening",
  "thinking",
  "speaking",
  "music",
  "error",
  "sleep",
  "off",
] as const;

export interface SerialPortInfo {
  readonly port: string;
  readonly description: string;
  readonly chip: string;
  readonly vid: number | null;
  readonly pid: number | null;
  readonly espLikely: boolean;
}

export interface HardwareConsoleEntry {
  readonly seq: number;
  readonly ts: number;
  readonly dir: "tx" | "rx" | "err";
  readonly raw: string;
}

export interface HardwareErrorEntry {
  readonly ts: number;
  readonly message: string;
}

export interface HardwareChipInfo {
  readonly model: string | null;
  readonly flashMb: number | null;
  readonly psramMb: number | null;
  readonly freeHeapKb: number | null;
  readonly uptimeS: number | null;
  readonly rssi: number | null;
}

export interface HardwareIrCommand {
  readonly id: string;
  readonly name: string;
  readonly protocol: string;
  readonly address: string;
  readonly command: string;
  readonly rawHex: string;
  readonly bits: number;
  readonly createdAt: string;
}

export interface HardwareIrLastLearned {
  readonly protocol: string;
  readonly address: string;
  readonly command: string;
  readonly rawHex: string;
  readonly bits: number;
}

const HARDWARE_RFID_ACTION_KINDS = [
  "cosmetic",
  "routine",
  "prompt",
  "relay_toggle",
  "lock_pc",
] as const;
export const HardwareRfidActionKind = Schema.Literals(HARDWARE_RFID_ACTION_KINDS);
export type HardwareRfidActionKind = typeof HardwareRfidActionKind.Type;

export const HardwareRfidCardSchema = Schema.Struct({
  uid: Schema.String,
  name: Schema.String,
  authorized: Schema.Boolean,
  actionExpression: Schema.NullOr(Schema.String),
  actionLedMode: Schema.NullOr(Schema.String),
  actionKind: Schema.optionalKey(HardwareRfidActionKind),
  actionPayload: Schema.optionalKey(Schema.NullOr(Schema.String)),
  createdAt: Schema.String,
});
export type HardwareRfidCard = typeof HardwareRfidCardSchema.Type;

export const HardwareSseEvent = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("touch_rising_edge"),
    deviceId: Schema.String,
    timestampMs: Schema.Number,
  }),
  Schema.Struct({
    type: Schema.Literal("rfid_tapped"),
    deviceId: Schema.String,
    uid: Schema.String,
    authorized: Schema.Boolean,
    card: Schema.NullOr(HardwareRfidCardSchema),
    timestampMs: Schema.Number,
  }),
  Schema.Struct({
    type: Schema.Literal("motion_changed"),
    deviceId: Schema.String,
    motion: Schema.Boolean,
    timestampMs: Schema.Number,
  }),
]);
export type HardwareSseEvent = typeof HardwareSseEvent.Type;

export interface HardwareServoState {
  readonly pan: number;
  readonly tilt: number;
  readonly stopped: boolean;
  readonly panMin: number;
  readonly panMax: number;
  readonly tiltMin: number;
  readonly tiltMax: number;
  readonly speed: number;
}

export interface HardwareTelemetrySnapshot {
  readonly deviceId: string;
  readonly connected: boolean;
  readonly transport: "serial" | "wifi" | null;
  readonly port: string | null;
  readonly baud: number | null;
  readonly reconnecting: boolean;
  readonly lastSeenAt: string | null;
  readonly expression: string;
  readonly tftBrightness: number;
  readonly led: {
    readonly mode: string;
    readonly color: string;
    readonly brightness: number;
    readonly cap: number;
  };
  readonly touch: boolean | null;
  readonly distanceMm: number | null;
  readonly motion: boolean | null;
  readonly rfidUid: string | null;
  readonly relay: boolean;
  readonly servo: HardwareServoState;
  readonly irLearning: boolean;
  readonly irLastLearned: HardwareIrLastLearned | null;
  readonly chip: HardwareChipInfo;
  readonly console: ReadonlyArray<HardwareConsoleEntry>;
  readonly errors: ReadonlyArray<HardwareErrorEntry>;
}

export interface HardwareDeviceSummary {
  readonly id: string;
  readonly kind: "desk_robot" | "arc_reactor";
  readonly name: string;
  readonly connected: boolean;
  readonly reconnecting: boolean;
  readonly transport: "serial" | "wifi" | "simulation" | null;
  readonly port: string | null;
  readonly simulation: boolean;
}

export interface HardwareStatusPayload {
  readonly ok: true;
  readonly bridgeAvailable: boolean;
  readonly devices: ReadonlyArray<HardwareDeviceSummary>;
  readonly telemetry: HardwareTelemetrySnapshot;
  readonly allowlist: ReadonlyArray<string>;
  readonly aiSync: boolean;
  readonly serialActive: ReadonlyArray<{
    readonly port: string;
    readonly baud: number;
    readonly deviceId: string;
    readonly connected: boolean;
    readonly reconnecting: boolean;
  }>;
  readonly irCommands: ReadonlyArray<HardwareIrCommand>;
  readonly rfidCards: ReadonlyArray<HardwareRfidCard>;
}

const HardwareConfigFileSchema = Schema.Struct({
  allowlist: Schema.Array(Schema.String),
  aiSync: Schema.Boolean,
});

const HardwareIrFileSchema = Schema.Struct({
  commands: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      name: Schema.String,
      protocol: Schema.String,
      address: Schema.String,
      command: Schema.String,
      rawHex: Schema.String,
      bits: Schema.Number,
      createdAt: Schema.String,
    }),
  ),
});

const HardwareRfidFileSchema = Schema.Struct({
  cards: Schema.Array(HardwareRfidCardSchema),
});

const decodeConfigExit = Schema.decodeUnknownExit(fromLenientJson(HardwareConfigFileSchema));
const encodeConfigPretty = Schema.encodeUnknownEffect(
  fromJsonStringPretty(HardwareConfigFileSchema),
);
const decodeIrExit = Schema.decodeUnknownExit(fromLenientJson(HardwareIrFileSchema));
const encodeIrPretty = Schema.encodeUnknownEffect(fromJsonStringPretty(HardwareIrFileSchema));
const decodeRfidExit = Schema.decodeUnknownExit(fromLenientJson(HardwareRfidFileSchema));
const encodeRfidPretty = Schema.encodeUnknownEffect(fromJsonStringPretty(HardwareRfidFileSchema));
const encodeUnknownJson = Schema.encodeUnknownEffect(Schema.fromJsonString(Schema.Unknown));

export class LunaxHardwareError extends Schema.TaggedError<LunaxHardwareError>()(
  "LunaxHardwareError",
  {
    operation: Schema.Literals([
      "invalid_input",
      "not_found",
      "bridge_unavailable",
      "serial_connect",
      "persistence",
    ]),
    detail: Schema.String,
    cause: Schema.optional(Schema.Defect()),
  },
) {
  override get message(): string {
    return `Lunax Hardware ${this.operation} failed: ${this.detail}`;
  }
}

export interface SerialBridgeBackend {
  readonly listPorts: () => Effect.Effect<ReadonlyArray<SerialPortInfo>, LunaxHardwareError>;
  readonly isAvailable: () => Effect.Effect<boolean>;
  readonly startSession: (input: {
    readonly port: string;
    readonly baud: number;
    readonly deviceId: string;
    readonly autoReconnect: boolean;
    readonly onEvent: (event: Record<string, unknown>) => Effect.Effect<void>;
    readonly onExit: (reason: string | null) => Effect.Effect<void>;
  }) => Effect.Effect<
    {
      readonly sendFrame: (frame: Record<string, unknown>) => Effect.Effect<void>;
      readonly estop: () => Effect.Effect<void>;
      readonly stop: Effect.Effect<void>;
    },
    LunaxHardwareError,
    Scope.Scope
  >;
}

export interface LunaxHardwareServiceOptions {
  readonly baseDir?: string | undefined;
  readonly binaryPath?: string | undefined;
  readonly serialBackend?: SerialBridgeBackend | undefined;
}

export interface LunaxHardwareServiceShape {
  readonly getStatus: (deviceId?: string) => Effect.Effect<HardwareStatusPayload>;
  readonly listSerialPorts: () => Effect.Effect<{
    readonly ok: boolean;
    readonly bridgeAvailable: boolean;
    readonly ports: ReadonlyArray<SerialPortInfo>;
    readonly error?: string | undefined;
  }>;
  readonly connectSerial: (input: {
    readonly port: string;
    readonly baud?: number | undefined;
    readonly deviceId?: string | undefined;
    readonly autoReconnect?: boolean | undefined;
  }) => Effect.Effect<HardwareStatusPayload, LunaxHardwareError>;
  readonly disconnectSerial: () => Effect.Effect<HardwareStatusPayload>;
  readonly sendCommand: (input: {
    readonly deviceId?: string | undefined;
    readonly command: string;
    readonly payload?: Record<string, unknown> | undefined;
  }) => Effect.Effect<HardwareStatusPayload, LunaxHardwareError>;
  readonly emergencyStop: () => Effect.Effect<HardwareStatusPayload>;
  readonly setAiSync: (
    enabled: boolean,
  ) => Effect.Effect<HardwareStatusPayload, LunaxHardwareError>;
  readonly updateAllowlist: (
    allowlist: ReadonlyArray<string>,
  ) => Effect.Effect<HardwareStatusPayload, LunaxHardwareError>;
  readonly saveIrCommand: (input: {
    readonly name: string;
    readonly protocol?: string | undefined;
    readonly address?: string | undefined;
    readonly command?: string | undefined;
    readonly rawHex?: string | undefined;
    readonly bits?: number | undefined;
  }) => Effect.Effect<HardwareIrCommand, LunaxHardwareError>;
  readonly deleteIrCommand: (id: string) => Effect.Effect<boolean, LunaxHardwareError>;
  readonly saveRfidCard: (input: {
    readonly uid: string;
    readonly name?: string | undefined;
    readonly authorized?: boolean | undefined;
    readonly actionExpression?: string | null | undefined;
    readonly actionLedMode?: string | null | undefined;
    readonly actionKind?: HardwareRfidActionKind | undefined;
    readonly actionPayload?: string | null | undefined;
  }) => Effect.Effect<HardwareRfidCard, LunaxHardwareError>;
  readonly deleteRfidCard: (uid: string) => Effect.Effect<boolean, LunaxHardwareError>;
  readonly ingestFrame: (
    deviceId: string,
    frame: Record<string, unknown>,
    transport?: "serial" | "wifi",
  ) => Effect.Effect<HardwareStatusPayload>;
  readonly streamEvents: Stream.Stream<HardwareSseEvent>;
  readonly subscribeEvents: Effect.Effect<Stream.Stream<HardwareSseEvent>, never, Scope.Scope>;
}

export class LunaxHardwareService extends Context.Service<
  LunaxHardwareService,
  LunaxHardwareServiceShape
>()("t3/hardware/LunaxHardwareService") {}

export function normalizeRfidUid(raw: string): string {
  const cleaned = raw.replace(/[^0-9a-fA-F]/g, "").toUpperCase();
  if (cleaned.length < 4 || cleaned.length % 2 !== 0 || cleaned.length > 32) {
    return "";
  }
  const pairs: string[] = [];
  for (let i = 0; i < cleaned.length; i += 2) {
    pairs.push(cleaned.slice(i, i + 2));
  }
  return pairs.join(":");
}

export function clampLedBrightness(value: unknown, fallback = 160): number {
  const num = typeof value === "number" && Number.isFinite(value) ? Math.round(value) : fallback;
  return Math.max(0, Math.min(LED_SAFE_BRIGHTNESS_CAP, num));
}

export function clampServoAngle(value: unknown, min: number, max: number, fallback = 90): number {
  const lo = Math.max(0, Math.min(180, Math.round(min)));
  const hi = Math.max(lo, Math.min(180, Math.round(max)));
  const raw = typeof value === "number" && Number.isFinite(value) ? Math.round(value) : fallback;
  return Math.max(lo, Math.min(hi, raw));
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

function asFiniteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function createInitialTelemetry(deviceId = "robot-1"): HardwareTelemetrySnapshot {
  return {
    deviceId,
    connected: false,
    transport: null,
    port: null,
    baud: null,
    reconnecting: false,
    lastSeenAt: null,
    expression: "normal",
    tftBrightness: 200,
    led: {
      mode: "crimson_moon",
      color: "#dc143c",
      brightness: 160,
      cap: LED_SAFE_BRIGHTNESS_CAP,
    },
    touch: null,
    distanceMm: null,
    motion: null,
    rfidUid: null,
    relay: false,
    servo: {
      pan: 90,
      tilt: 90,
      stopped: true,
      panMin: 0,
      panMax: 180,
      tiltMin: 0,
      tiltMax: 180,
      speed: 50,
    },
    irLearning: false,
    irLastLearned: null,
    chip: {
      model: null,
      flashMb: null,
      psramMb: null,
      freeHeapKb: null,
      uptimeS: null,
      rssi: null,
    },
    console: [],
    errors: [],
  };
}

const resolveHardwareBinaryPath = Effect.fn("lunaxHardware.resolveBinaryPath")(function* (
  cwd: string,
  explicitPath?: string | undefined,
  resourceMonitorPath?: string | undefined,
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const env = yield* HostProcess.Environment;
  const platform = yield* HostProcess.Platform;
  const arch = yield* HostProcess.Architecture;

  const exeName = platform === "win32" ? "lunax-hardware.exe" : "lunax-hardware";
  const platformKey = `${platform}-${arch}`;
  const rawCandidates: string[] = [];

  if (explicitPath && explicitPath.trim().length > 0) {
    rawCandidates.push(explicitPath.trim());
  }
  const envPath = env.LUNAX_HARDWARE_BINARY_PATH?.trim();
  if (envPath) {
    rawCandidates.push(envPath);
  }
  if (resourceMonitorPath && resourceMonitorPath.trim().length > 0) {
    rawCandidates.push(
      path.resolve(path.dirname(resourceMonitorPath.trim()), "../lunax-hardware", exeName),
    );
  }
  if (cwd.trim().length > 0) {
    rawCandidates.push(
      path.resolve(cwd, "native", "lunax-hardware", "target", "release", exeName),
      path.resolve(cwd, "native", "lunax-hardware", "target", "debug", exeName),
    );
  }
  const resourcesPath = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath;
  if (resourcesPath) {
    rawCandidates.push(
      path.resolve(resourcesPath, "lunax-hardware", platformKey, exeName),
      path.resolve(resourcesPath, "lunax-hardware", exeName),
    );
  }
  const moduleDir = import.meta.dirname;
  if (moduleDir) {
    rawCandidates.push(
      path.resolve(moduleDir, "../../../../native/lunax-hardware/target/release", exeName),
      path.resolve(moduleDir, "../../../native/lunax-hardware/target/release", exeName),
      path.resolve(moduleDir, "../../../../native/lunax-hardware/target/debug", exeName),
      path.resolve(moduleDir, "../../lunax-hardware", platformKey, exeName),
      path.resolve(moduleDir, "../../lunax-hardware", exeName),
      path.resolve(moduleDir, "../lunax-hardware", platformKey, exeName),
      path.resolve(moduleDir, "../lunax-hardware", exeName),
    );
  }

  const seen = new Set<string>();
  for (const candidate of rawCandidates) {
    if (seen.has(candidate)) continue;
    seen.add(candidate);
    const exists = yield* fs.exists(candidate).pipe(Effect.orElseSucceed(() => false));
    if (exists) {
      return candidate;
    }
  }
  return undefined;
});

function parsePortListPayload(raw: string): SerialPortInfo[] {
  const rec = asRecord(
    (() => {
      try {
        return JSON.parse(raw);
      } catch {
        return null;
      }
    })(),
  );
  const rawPorts = Array.isArray(rec?.ports) ? rec.ports : [];
  const ports: SerialPortInfo[] = [];
  for (const item of rawPorts) {
    const p = asRecord(item);
    const port = asString(p?.port);
    if (!port) continue;
    ports.push({
      port,
      description: asString(p?.description) ?? "Serial Port",
      chip: asString(p?.chip) ?? "USB Serial",
      vid: asFiniteNumber(p?.vid),
      pid: asFiniteNumber(p?.pid),
      espLikely: p?.espLikely === true,
    });
  }
  return ports;
}

const makeDefaultSerialBackend = Effect.fn("lunaxHardware.makeSerialBackend")(function* (
  cwd: string,
  explicitBinaryPath?: string | undefined,
  resourceMonitorPath?: string | undefined,
) {
  const spawnerOption = yield* Effect.serviceOption(ChildProcessSpawner.ChildProcessSpawner);
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const env = yield* HostProcess.Environment;
  const platform = yield* HostProcess.Platform;
  const arch = yield* HostProcess.Architecture;

  const findBinary = () =>
    resolveHardwareBinaryPath(cwd, explicitBinaryPath, resourceMonitorPath).pipe(
      Effect.provideService(FileSystem.FileSystem, fs),
      Effect.provideService(Path.Path, path),
      Effect.provideService(HostProcess.Environment, env),
      Effect.provideService(HostProcess.Platform, platform),
      Effect.provideService(HostProcess.Architecture, arch),
    );

  const backend: SerialBridgeBackend = {
    isAvailable: () =>
      findBinary().pipe(Effect.map((b) => b !== undefined && Option.isSome(spawnerOption))),
    listPorts: Effect.fn("lunaxHardware.backend.listPorts")(function* () {
      if (Option.isNone(spawnerOption)) {
        return yield* new LunaxHardwareError({
          operation: "bridge_unavailable",
          detail: "Process spawner is unavailable.",
        });
      }
      const bin = yield* findBinary();
      if (!bin) {
        return yield* new LunaxHardwareError({
          operation: "bridge_unavailable",
          detail: "Native lunax-hardware binary was not found.",
        });
      }
      return yield* Effect.scoped(
        Effect.gen(function* () {
          const child = yield* spawnerOption.value
            .spawn(ChildProcess.make(bin, ["--list-ports"], { forceKillAfter: "1 second" }))
            .pipe(
              Effect.mapError(
                (cause) =>
                  new LunaxHardwareError({
                    operation: "bridge_unavailable",
                    detail: "Failed to run lunax-hardware --list-ports.",
                    cause,
                  }),
              ),
            );
          const chunks = yield* child.stdout.pipe(
            Stream.decodeText(),
            Stream.runCollect,
            Effect.mapError(
              (cause) =>
                new LunaxHardwareError({
                  operation: "bridge_unavailable",
                  detail: "Failed to read serial ports output.",
                  cause,
                }),
            ),
          );
          return parsePortListPayload(Array.from(chunks).join(""));
        }),
      );
    }),
    startSession: Effect.fn("lunaxHardware.backend.startSession")(function* ({
      port,
      baud,
      deviceId,
      autoReconnect,
      onEvent,
      onExit,
    }) {
      if (Option.isNone(spawnerOption)) {
        return yield* new LunaxHardwareError({
          operation: "bridge_unavailable",
          detail: "Process spawner is unavailable.",
        });
      }
      const bin = yield* findBinary();
      if (!bin) {
        return yield* new LunaxHardwareError({
          operation: "bridge_unavailable",
          detail: "Native lunax-hardware binary was not found.",
        });
      }

      const child = yield* spawnerOption.value
        .spawn(ChildProcess.make(bin, [], { forceKillAfter: "1 second" }))
        .pipe(
          Effect.mapError(
            (cause) =>
              new LunaxHardwareError({
                operation: "serial_connect",
                detail: `Failed to launch native serial bridge (${bin}).`,
                cause,
              }),
          ),
        );

      const stdinQueue = yield* Queue.unbounded<string, Cause.Done>();
      yield* Stream.fromQueue(stdinQueue).pipe(
        Stream.encodeText,
        Stream.run(child.stdin),
        Effect.ignore,
        Effect.forkScoped,
      );

      yield* child.stdout.pipe(
        Stream.decodeText(),
        Stream.splitLines,
        Stream.runForEach((line) => {
          const trimmed = line.trim();
          if (!trimmed) return Effect.void;
          try {
            const parsed = asRecord(JSON.parse(trimmed));
            return parsed ? onEvent(parsed) : Effect.void;
          } catch {
            return Effect.void;
          }
        }),
        Effect.ignore,
        Effect.forkScoped,
      );

      yield* child.stderr.pipe(Stream.runDrain, Effect.ignore, Effect.forkScoped);

      yield* child.exitCode.pipe(
        Effect.flatMap((code) =>
          onExit(code === 0 ? null : `lunax-hardware exited with code ${code}`),
        ),
        Effect.catch((cause) => onExit(String(cause))),
        Effect.forkScoped,
      );

      const connectMsg = yield* encodeUnknownJson({
        cmd: "connect",
        port,
        baud,
        deviceId,
        autoReconnect,
      }).pipe(Effect.orElseSucceed(() => "{}"));
      yield* Queue.offer(stdinQueue, `${connectMsg}\n`).pipe(Effect.asVoid);

      return {
        sendFrame: Effect.fn("lunaxHardware.backend.sendFrame")(function* (frame) {
          const line = yield* encodeUnknownJson({ cmd: "send", frame }).pipe(
            Effect.orElseSucceed(() => "{}"),
          );
          yield* Queue.offer(stdinQueue, `${line}\n`).pipe(Effect.asVoid, Effect.ignore);
        }),
        estop: Effect.fn("lunaxHardware.backend.estop")(function* () {
          const line = yield* encodeUnknownJson({ cmd: "estop" }).pipe(
            Effect.orElseSucceed(() => '{"cmd":"estop"}'),
          );
          yield* Queue.offer(stdinQueue, `${line}\n`).pipe(Effect.asVoid, Effect.ignore);
        }),
        stop: Effect.gen(function* () {
          const disc = yield* encodeUnknownJson({ cmd: "disconnect" }).pipe(
            Effect.orElseSucceed(() => '{"cmd":"disconnect"}'),
          );
          const shut = yield* encodeUnknownJson({ cmd: "shutdown" }).pipe(
            Effect.orElseSucceed(() => '{"cmd":"shutdown"}'),
          );
          yield* Queue.offer(stdinQueue, `${disc}\n`).pipe(Effect.ignore);
          yield* Queue.offer(stdinQueue, `${shut}\n`).pipe(Effect.ignore);
          yield* Queue.shutdown(stdinQueue).pipe(Effect.ignore);
        }),
      };
    }),
  };

  return backend;
});

const makeLunaxHardwareService = Effect.fn("lunaxHardware.make")(function* (
  options: LunaxHardwareServiceOptions = {},
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const serverConfigOpt = yield* Effect.serviceOption(ServerConfig.ServerConfig);

  const cwd = Option.isSome(serverConfigOpt) ? serverConfigOpt.value.cwd : process.cwd();
  const baseDir =
    options.baseDir ??
    (Option.isSome(serverConfigOpt)
      ? path.join(serverConfigOpt.value.stateDir, "hardware")
      : path.join(cwd, ".lunax-hardware"));

  const configPath = path.join(baseDir, "config.json");
  const irPath = path.join(baseDir, "ir_remotes.json");
  const rfidPath = path.join(baseDir, "rfid_cards.json");

  yield* fs.makeDirectory(baseDir, { recursive: true }).pipe(Effect.ignore);

  const loadConfig = Effect.gen(function* () {
    const raw = yield* fs.readFileString(configPath).pipe(Effect.orElseSucceed(() => ""));
    if (!raw.trim()) {
      return { allowlist: ["robot-1", "arc-1"], aiSync: true };
    }
    const parsed = decodeConfigExit(raw);
    return Exit.isSuccess(parsed)
      ? {
          allowlist: Array.from(
            new Set(parsed.value.allowlist.map((s) => s.trim()).filter(Boolean)),
          ),
          aiSync: parsed.value.aiSync,
        }
      : { allowlist: ["robot-1", "arc-1"], aiSync: true };
  });

  const loadIr = Effect.gen(function* () {
    const raw = yield* fs.readFileString(irPath).pipe(Effect.orElseSucceed(() => ""));
    if (!raw.trim()) return [] as HardwareIrCommand[];
    const parsed = decodeIrExit(raw);
    return Exit.isSuccess(parsed) ? [...parsed.value.commands] : ([] as HardwareIrCommand[]);
  });

  const loadRfid = Effect.gen(function* () {
    const raw = yield* fs.readFileString(rfidPath).pipe(Effect.orElseSucceed(() => ""));
    if (!raw.trim()) return [] as HardwareRfidCard[];
    const parsed = decodeRfidExit(raw);
    return Exit.isSuccess(parsed) ? [...parsed.value.cards] : ([] as HardwareRfidCard[]);
  });

  const initialConfig = yield* loadConfig;
  const initialIr = yield* loadIr;
  const initialRfid = yield* loadRfid;

  const resourceMonitorPath = Option.isSome(serverConfigOpt)
    ? serverConfigOpt.value.resourceMonitorPath
    : undefined;
  const backend =
    options.serialBackend ??
    (yield* makeDefaultSerialBackend(cwd, options.binaryPath, resourceMonitorPath));

  const stateRef = yield* Ref.make<{
    telemetry: HardwareTelemetrySnapshot;
    allowlist: string[];
    aiSync: boolean;
    irCommands: HardwareIrCommand[];
    rfidCards: HardwareRfidCard[];
    consoleSeq: number;
    simDevices: Record<"mock-robot" | "mock-arc", { active: boolean; lastMode: string }>;
  }>({
    telemetry: createInitialTelemetry("robot-1"),
    allowlist: initialConfig.allowlist,
    aiSync: initialConfig.aiSync,
    irCommands: initialIr,
    rfidCards: initialRfid,
    consoleSeq: 0,
    simDevices: {
      "mock-robot": { active: true, lastMode: "normal" },
      "mock-arc": { active: true, lastMode: "crimson_moon" },
    },
  });

  interface ActiveSession {
    readonly port: string;
    readonly baud: number;
    readonly deviceId: string;
    readonly scope: Scope.Closeable;
    readonly sendFrame: (frame: Record<string, unknown>) => Effect.Effect<void>;
    readonly estop: () => Effect.Effect<void>;
    readonly stop: Effect.Effect<void>;
  }

  const activeSessionRef = yield* Ref.make<ActiveSession | null>(null);
  const eventsPubSub = yield* PubSub.sliding<HardwareSseEvent>(64);

  const publishEvent = Effect.fnUntraced(function* (event: HardwareSseEvent) {
    yield* PubSub.publish(eventsPubSub, event).pipe(Effect.asVoid);
  });

  const persistConfig = Effect.fn("lunaxHardware.persistConfig")(function* (
    allowlist: ReadonlyArray<string>,
    aiSync: boolean,
  ) {
    const encoded = yield* encodeConfigPretty({ allowlist: [...allowlist], aiSync }).pipe(
      Effect.mapError(
        (cause) =>
          new LunaxHardwareError({
            operation: "persistence",
            detail: "Could not encode hardware config.",
            cause,
          }),
      ),
    );
    yield* writeFileStringAtomically({
      filePath: configPath,
      contents: `${encoded}\n`,
    }).pipe(
      Effect.provideService(FileSystem.FileSystem, fs),
      Effect.provideService(Path.Path, path),
      Effect.mapError(
        (cause) =>
          new LunaxHardwareError({
            operation: "persistence",
            detail: `Could not write ${configPath}.`,
            cause,
          }),
      ),
    );
  });

  const persistIr = Effect.fn("lunaxHardware.persistIr")(function* (
    commands: ReadonlyArray<HardwareIrCommand>,
  ) {
    const encoded = yield* encodeIrPretty({ commands: [...commands] }).pipe(
      Effect.mapError(
        (cause) =>
          new LunaxHardwareError({
            operation: "persistence",
            detail: "Could not encode IR commands.",
            cause,
          }),
      ),
    );
    yield* writeFileStringAtomically({
      filePath: irPath,
      contents: `${encoded}\n`,
    }).pipe(
      Effect.provideService(FileSystem.FileSystem, fs),
      Effect.provideService(Path.Path, path),
      Effect.mapError(
        (cause) =>
          new LunaxHardwareError({
            operation: "persistence",
            detail: `Could not write ${irPath}.`,
            cause,
          }),
      ),
    );
  });

  const persistRfid = Effect.fn("lunaxHardware.persistRfid")(function* (
    cards: ReadonlyArray<HardwareRfidCard>,
  ) {
    const encoded = yield* encodeRfidPretty({ cards: [...cards] }).pipe(
      Effect.mapError(
        (cause) =>
          new LunaxHardwareError({
            operation: "persistence",
            detail: "Could not encode RFID cards.",
            cause,
          }),
      ),
    );
    yield* writeFileStringAtomically({
      filePath: rfidPath,
      contents: `${encoded}\n`,
    }).pipe(
      Effect.provideService(FileSystem.FileSystem, fs),
      Effect.provideService(Path.Path, path),
      Effect.mapError(
        (cause) =>
          new LunaxHardwareError({
            operation: "persistence",
            detail: `Could not write ${rfidPath}.`,
            cause,
          }),
      ),
    );
  });

  const appendConsole = (
    current: HardwareTelemetrySnapshot,
    nextSeq: number,
    ts: number,
    dir: "tx" | "rx" | "err",
    raw: string,
  ): HardwareTelemetrySnapshot => {
    const console = [...current.console, { seq: nextSeq, ts, dir, raw }].slice(
      -CONSOLE_MAX_ENTRIES,
    );
    const errors =
      dir === "err"
        ? [...current.errors, { ts, message: raw }].slice(-CONSOLE_MAX_ERRORS)
        : current.errors;
    return { ...current, console, errors };
  };

  const buildStatusPayload = Effect.gen(function* () {
    const s = yield* Ref.get(stateRef);
    const active = yield* Ref.get(activeSessionRef);
    const bridgeAvailable = yield* backend.isAvailable();
    const realDevices: HardwareDeviceSummary[] = [
      {
        id: s.telemetry.deviceId,
        kind: "desk_robot",
        name: "ESP32-S3 Robot Control",
        connected: s.telemetry.connected,
        reconnecting: s.telemetry.reconnecting,
        transport: s.telemetry.transport,
        port: s.telemetry.port,
        simulation: false,
      },
      {
        id: "arc-1",
        kind: "arc_reactor",
        name: "Arc Reactor (Modular)",
        connected: false,
        reconnecting: false,
        transport: null,
        port: null,
        simulation: false,
      },
    ];
    const simDevices: HardwareDeviceSummary[] = [
      {
        id: "mock-robot",
        kind: "desk_robot",
        name: "Simulated Desk Robot",
        connected: s.simDevices["mock-robot"].active,
        reconnecting: false,
        transport: "simulation",
        port: null,
        simulation: true,
      },
      {
        id: "mock-arc",
        kind: "arc_reactor",
        name: "Simulated Arc Reactor",
        connected: s.simDevices["mock-arc"].active,
        reconnecting: false,
        transport: "simulation",
        port: null,
        simulation: true,
      },
    ];
    const devices = [...realDevices, ...simDevices];
    const serialActive =
      active !== null
        ? [
            {
              port: active.port,
              baud: active.baud,
              deviceId: active.deviceId,
              connected: s.telemetry.connected,
              reconnecting: s.telemetry.reconnecting,
            },
          ]
        : [];
    return {
      ok: true as const,
      bridgeAvailable,
      devices,
      telemetry: s.telemetry,
      allowlist: s.allowlist,
      aiSync: s.aiSync,
      serialActive,
      irCommands: s.irCommands,
      rfidCards: s.rfidCards,
    } satisfies HardwareStatusPayload;
  });

  const applyIncomingFrame = Effect.fn("lunaxHardware.applyIncomingFrame")(function* (
    deviceId: string,
    frame: Record<string, unknown>,
    transport: "serial" | "wifi",
  ) {
    const ts = yield* Clock.currentTimeMillis;
    const iso = DateTime.formatIso(DateTime.makeUnsafe(ts));
    const rawStr = yield* encodeUnknownJson(frame).pipe(Effect.orElseSucceed(() => "{}"));

    const autoTriggerFrames: Array<Record<string, unknown>> = [];
    const emittedEvents: Array<HardwareSseEvent> = [];

    yield* Ref.update(stateRef, (s) => {
      const nextSeq = s.consoleSeq + 1;
      let tel = appendConsole(s.telemetry, nextSeq, ts, "rx", rawStr);
      const prevTouch = tel.touch;
      const prevMotion = tel.motion;

      const nextChip: HardwareChipInfo = {
        model: asString(frame.chip_model ?? frame.model) ?? tel.chip.model,
        flashMb: asFiniteNumber(frame.flash_mb ?? frame.flashMb) ?? tel.chip.flashMb,
        psramMb: asFiniteNumber(frame.psram_mb ?? frame.psramMb) ?? tel.chip.psramMb,
        freeHeapKb: asFiniteNumber(frame.free_heap_kb ?? frame.freeHeapKb) ?? tel.chip.freeHeapKb,
        uptimeS: asFiniteNumber(frame.uptime_s ?? frame.uptimeS) ?? tel.chip.uptimeS,
        rssi: asFiniteNumber(frame.rssi) ?? tel.chip.rssi,
      };

      const touch = typeof frame.touch === "boolean" ? frame.touch : tel.touch;
      const distanceMm = asFiniteNumber(frame.distance_mm ?? frame.distanceMm) ?? tel.distanceMm;
      const motion = typeof frame.motion === "boolean" ? frame.motion : tel.motion;
      const relay = typeof frame.relay === "boolean" ? frame.relay : tel.relay;

      const incomingRfid = asString(frame.rfid_uid ?? frame.rfidUid);
      const rfidUid = incomingRfid ? normalizeRfidUid(incomingRfid) || incomingRfid : tel.rfidUid;

      let irLastLearned = tel.irLastLearned;
      let irLearning = typeof frame.ir_learning === "boolean" ? frame.ir_learning : tel.irLearning;
      const learnedRec = asRecord(frame.ir_learned ?? frame.irLastLearned);
      if (learnedRec) {
        irLastLearned = {
          protocol: asString(learnedRec.protocol) ?? "RAW",
          address: asString(learnedRec.address) ?? "0x00",
          command: asString(learnedRec.command) ?? "0x00",
          rawHex: asString(learnedRec.rawHex ?? learnedRec.raw_hex) ?? "",
          bits: asFiniteNumber(learnedRec.bits) ?? 32,
        };
        irLearning = false;
      }

      const targetDevice = asString(frame.id) ?? deviceId;
      const resolvedDeviceId = targetDevice || tel.deviceId;
      tel = {
        ...tel,
        deviceId: resolvedDeviceId,
        connected: true,
        transport,
        reconnecting: false,
        lastSeenAt: iso,
        touch,
        distanceMm,
        motion,
        rfidUid,
        relay,
        irLearning,
        irLastLearned,
        chip: nextChip,
      };

      if (typeof frame.touch === "boolean" && frame.touch === true && prevTouch !== true) {
        emittedEvents.push({
          type: "touch_rising_edge",
          deviceId: resolvedDeviceId,
          timestampMs: ts,
        });
      }

      if (typeof frame.motion === "boolean" && frame.motion !== prevMotion) {
        emittedEvents.push({
          type: "motion_changed",
          deviceId: resolvedDeviceId,
          motion: frame.motion,
          timestampMs: ts,
        });
      }

      if (incomingRfid && rfidUid) {
        const card = s.rfidCards.find((c) => c.uid === rfidUid) ?? null;
        const authorized = card !== null && card.authorized;
        emittedEvents.push({
          type: "rfid_tapped",
          deviceId: resolvedDeviceId,
          uid: rfidUid,
          authorized,
          card,
          timestampMs: ts,
        });

        if (card && card.authorized) {
          if (card.actionExpression) {
            tel = { ...tel, expression: card.actionExpression };
            autoTriggerFrames.push({
              v: HARDWARE_PROTOCOL_VERSION,
              type: "expression",
              value: card.actionExpression,
              tft_brightness: tel.tftBrightness,
            });
          }
          if (card.actionLedMode) {
            tel = { ...tel, led: { ...tel.led, mode: card.actionLedMode } };
            autoTriggerFrames.push({
              v: HARDWARE_PROTOCOL_VERSION,
              type: "led",
              mode: card.actionLedMode,
              color: tel.led.color,
              brightness: tel.led.brightness,
            });
          }
          if (card.actionKind === "relay_toggle") {
            const nextRelay = !tel.relay;
            tel = { ...tel, relay: nextRelay };
            autoTriggerFrames.push({
              v: HARDWARE_PROTOCOL_VERSION,
              type: "relay",
              state: nextRelay,
            });
          }
        }
      }

      return { ...s, consoleSeq: nextSeq, telemetry: tel };
    });

    for (const ev of emittedEvents) {
      yield* publishEvent(ev);
    }

    const active = yield* Ref.get(activeSessionRef);
    if (active !== null && autoTriggerFrames.length > 0) {
      for (const frameToSend of autoTriggerFrames) {
        yield* active.sendFrame(frameToSend);
      }
    }
  });

  const closeActiveSession = Effect.fn("lunaxHardware.closeActiveSession")(function* () {
    const active = yield* Ref.getAndSet(activeSessionRef, null);
    if (active !== null) {
      yield* active.stop.pipe(Effect.ignore);
      yield* Scope.close(active.scope, Exit.void).pipe(Effect.ignore);
    }
    yield* Ref.update(stateRef, (s) => ({
      ...s,
      telemetry: {
        ...s.telemetry,
        connected: false,
        transport: null,
        port: null,
        baud: null,
        reconnecting: false,
        touch: null,
        distanceMm: null,
        motion: null,
        rfidUid: null,
        chip: {
          model: null,
          flashMb: null,
          psramMb: null,
          freeHeapKb: null,
          uptimeS: null,
          rssi: null,
        },
      },
    }));
  });

  yield* Effect.addFinalizer(() => closeActiveSession());

  const connectSerial = Effect.fn("lunaxHardware.connectSerial")(function* (input: {
    readonly port: string;
    readonly baud?: number | undefined;
    readonly deviceId?: string | undefined;
    readonly autoReconnect?: boolean | undefined;
  }) {
    const port = input.port.trim();
    if (!port) {
      return yield* new LunaxHardwareError({
        operation: "invalid_input",
        detail: "COM/serial port is required.",
      });
    }
    const baud =
      typeof input.baud === "number" && Number.isFinite(input.baud) && input.baud > 0
        ? Math.round(input.baud)
        : 115_200;
    const deviceId = input.deviceId?.trim() || "robot-1";
    const autoReconnect = input.autoReconnect !== false;

    yield* closeActiveSession();
    const sessionScope = yield* Scope.make();
    const session = yield* backend
      .startSession({
        port,
        baud,
        deviceId,
        autoReconnect,
        onEvent: Effect.fn("lunaxHardware.onEvent")(function* (event) {
          const evType = asString(event.type);
          const ts = yield* Clock.currentTimeMillis;
          if (evType === "connected") {
            yield* Ref.update(stateRef, (s) => ({
              ...s,
              telemetry: {
                ...s.telemetry,
                deviceId,
                connected: true,
                transport: "serial" as const,
                port,
                baud,
                reconnecting: false,
                lastSeenAt: DateTime.formatIso(DateTime.makeUnsafe(ts)),
              },
            }));
          } else if (evType === "disconnected") {
            yield* Ref.update(stateRef, (s) => ({
              ...s,
              telemetry: {
                ...s.telemetry,
                connected: false,
                reconnecting: event.reconnecting === true,
              },
            }));
          } else if (evType === "rx") {
            const frame = asRecord(event.frame);
            if (frame) {
              yield* applyIncomingFrame(deviceId, frame, "serial");
            }
          } else if (evType === "error") {
            const msg = asString(event.message) ?? "Serial error";
            yield* Ref.update(stateRef, (s) => {
              const nextSeq = s.consoleSeq + 1;
              return {
                ...s,
                consoleSeq: nextSeq,
                telemetry: appendConsole(s.telemetry, nextSeq, ts, "err", msg),
              };
            });
          }
        }),
        onExit: Effect.fn("lunaxHardware.onExit")(function* (reason) {
          const ts = yield* Clock.currentTimeMillis;
          yield* Ref.update(stateRef, (s) => {
            const nextSeq = s.consoleSeq + 1;
            const updated = reason
              ? appendConsole(s.telemetry, nextSeq, ts, "err", reason)
              : s.telemetry;
            return {
              ...s,
              consoleSeq: nextSeq,
              telemetry: {
                ...updated,
                connected: false,
                reconnecting: false,
              },
            };
          });
        }),
      })
      .pipe(
        Effect.provideService(Scope.Scope, sessionScope),
        Effect.onError(() => Scope.close(sessionScope, Exit.void).pipe(Effect.ignore)),
      );

    yield* Ref.set(activeSessionRef, {
      port,
      baud,
      deviceId,
      scope: sessionScope,
      sendFrame: session.sendFrame,
      estop: session.estop,
      stop: session.stop,
    });

    yield* Ref.update(stateRef, (s) => ({
      ...s,
      telemetry: {
        ...s.telemetry,
        deviceId,
        port,
        baud,
        reconnecting: true,
      },
    }));

    return yield* buildStatusPayload;
  });

  const emergencyStop: Effect.Effect<HardwareStatusPayload> = Effect.gen(function* () {
    const active = yield* Ref.get(activeSessionRef);
    if (active !== null) {
      yield* active.estop();
    }
    const ts = yield* Clock.currentTimeMillis;
    const frameRaw = yield* encodeUnknownJson({
      v: HARDWARE_PROTOCOL_VERSION,
      type: "estop",
      hard_mute: true,
      relay: false,
      pose: { pan: 90, tilt: 90, stopped: true },
    }).pipe(Effect.orElseSucceed(() => '{"v":1,"type":"estop","hard_mute":true}'));
    yield* Ref.update(stateRef, (s) => {
      const nextSeq = s.consoleSeq + 1;
      const tel: HardwareTelemetrySnapshot = {
        ...appendConsole(s.telemetry, nextSeq, ts, "tx", frameRaw),
        relay: false,
        expression: "error",
        irLearning: false,
        led: { ...s.telemetry.led, mode: "error" },
        servo: { ...s.telemetry.servo, pan: 90, tilt: 90, stopped: true },
      };
      return { ...s, consoleSeq: nextSeq, telemetry: tel };
    });
    return yield* buildStatusPayload;
  });

  const sendCommand = Effect.fn("lunaxHardware.sendCommand")(function* (input: {
    readonly deviceId?: string | undefined;
    readonly command: string;
    readonly payload?: Record<string, unknown> | undefined;
  }) {
    const target = input.deviceId?.trim() || "robot-1";
    const cmd = input.command.trim();
    const pl = input.payload ?? {};
    if (!cmd) {
      return yield* new LunaxHardwareError({
        operation: "invalid_input",
        detail: "Command name is required.",
      });
    }
    if (cmd === "estop") {
      return yield* emergencyStop;
    }

    const ts = yield* Clock.currentTimeMillis;
    let outboundFrame: Record<string, unknown> = {
      v: HARDWARE_PROTOCOL_VERSION,
      type: cmd,
      ...pl,
    };

    if (target === "mock-robot" || target === "mock-arc") {
      yield* Ref.update(stateRef, (s) => {
        const nextSeq = s.consoleSeq + 1;
        const simMode = asString(pl.mode ?? pl.value) ?? cmd;
        return {
          ...s,
          consoleSeq: nextSeq,
          telemetry: appendConsole(
            s.telemetry,
            nextSeq,
            ts,
            "tx",
            JSON.stringify({ target, ...outboundFrame }),
          ),
          simDevices: {
            ...s.simDevices,
            [target]: { active: true, lastMode: simMode },
          },
        };
      });
      return yield* buildStatusPayload;
    }

    yield* Ref.update(stateRef, (s) => {
      const nextSeq = s.consoleSeq + 1;
      let tel = s.telemetry;

      if (cmd === "expression") {
        const value = asString(pl.value ?? pl.expression) ?? tel.expression;
        const tftBrightness =
          typeof pl.tft_brightness === "number" && Number.isFinite(pl.tft_brightness)
            ? Math.max(0, Math.min(255, Math.round(pl.tft_brightness)))
            : tel.tftBrightness;
        outboundFrame = {
          v: HARDWARE_PROTOCOL_VERSION,
          type: "expression",
          value,
          tft_brightness: tftBrightness,
        };
        tel = { ...tel, expression: value, tftBrightness };
      } else if (cmd === "tft_brightness") {
        const val =
          typeof pl.value === "number" && Number.isFinite(pl.value)
            ? Math.max(0, Math.min(255, Math.round(pl.value)))
            : tel.tftBrightness;
        outboundFrame = { v: HARDWARE_PROTOCOL_VERSION, type: "tft_brightness", value: val };
        tel = { ...tel, tftBrightness: val };
      } else if (cmd === "led") {
        const mode = asString(pl.mode) ?? tel.led.mode;
        const color = asString(pl.color) ?? tel.led.color;
        const brightness = clampLedBrightness(pl.brightness, tel.led.brightness);
        outboundFrame = { v: HARDWARE_PROTOCOL_VERSION, type: "led", mode, color, brightness };
        tel = { ...tel, led: { mode, color, brightness, cap: LED_SAFE_BRIGHTNESS_CAP } };
      } else if (cmd === "servo") {
        const panMin = clampServoAngle(pl.pan_min ?? pl.panMin, 0, 180, tel.servo.panMin);
        const panMax = clampServoAngle(pl.pan_max ?? pl.panMax, panMin, 180, tel.servo.panMax);
        const tiltMin = clampServoAngle(pl.tilt_min ?? pl.tiltMin, 0, 180, tel.servo.tiltMin);
        const tiltMax = clampServoAngle(pl.tilt_max ?? pl.tiltMax, tiltMin, 180, tel.servo.tiltMax);
        const speed = Math.max(
          1,
          Math.min(100, Math.round(asFiniteNumber(pl.speed) ?? tel.servo.speed)),
        );
        const isCenter = pl.center === true;
        const pan = isCenter
          ? clampServoAngle(90, panMin, panMax, 90)
          : clampServoAngle(pl.pan, panMin, panMax, tel.servo.pan);
        const tilt = isCenter
          ? clampServoAngle(90, tiltMin, tiltMax, 90)
          : clampServoAngle(pl.tilt, tiltMin, tiltMax, tel.servo.tilt);
        outboundFrame = {
          v: HARDWARE_PROTOCOL_VERSION,
          type: "servo",
          pan,
          tilt,
          speed,
          stopped: false,
        };
        tel = {
          ...tel,
          servo: { pan, tilt, stopped: false, panMin, panMax, tiltMin, tiltMax, speed },
        };
      } else if (cmd === "relay") {
        const state = Boolean(pl.state);
        outboundFrame = { v: HARDWARE_PROTOCOL_VERSION, type: "relay", state };
        tel = { ...tel, relay: state };
      } else if (cmd === "ir_learn") {
        outboundFrame = { v: HARDWARE_PROTOCOL_VERSION, type: "ir_learn" };
        tel = { ...tel, irLearning: true };
      } else if (cmd === "ir_send") {
        const id = asString(pl.id);
        const saved = id ? s.irCommands.find((c) => c.id === id) : undefined;
        outboundFrame = saved
          ? {
              v: HARDWARE_PROTOCOL_VERSION,
              type: "ir_send",
              protocol: saved.protocol,
              address: saved.address,
              command: saved.command,
              rawHex: saved.rawHex,
              bits: saved.bits,
            }
          : { v: HARDWARE_PROTOCOL_VERSION, type: "ir_send", ...pl };
      } else if (cmd === "raw") {
        const rawFrame = asRecord(pl.frame);
        if (rawFrame) outboundFrame = { v: HARDWARE_PROTOCOL_VERSION, ...rawFrame };
      }

      tel = appendConsole(tel, nextSeq, ts, "tx", JSON.stringify(outboundFrame));
      return { ...s, consoleSeq: nextSeq, telemetry: tel };
    });

    const active = yield* Ref.get(activeSessionRef);
    if (active !== null) {
      yield* active.sendFrame(outboundFrame);
    }

    return yield* buildStatusPayload;
  });

  return LunaxHardwareService.of({
    getStatus: Effect.fn("LunaxHardwareService.getStatus")(function* () {
      return yield* buildStatusPayload;
    }),
    listSerialPorts: Effect.fn("LunaxHardwareService.listSerialPorts")(function* () {
      return yield* backend.listPorts().pipe(
        Effect.map((ports) => ({ ok: true, bridgeAvailable: true, ports })),
        Effect.catch((err) =>
          Effect.succeed({
            ok: false,
            bridgeAvailable: false,
            ports: [] as SerialPortInfo[],
            error: err.message,
          }),
        ),
      );
    }),
    connectSerial,
    disconnectSerial: Effect.fn("LunaxHardwareService.disconnectSerial")(function* () {
      yield* closeActiveSession();
      return yield* buildStatusPayload;
    }),
    sendCommand,
    emergencyStop: Effect.fn("LunaxHardwareService.emergencyStop")(function* () {
      return yield* emergencyStop;
    }),
    setAiSync: Effect.fn("LunaxHardwareService.setAiSync")(function* (enabled) {
      const allowlist = (yield* Ref.get(stateRef)).allowlist;
      yield* persistConfig(allowlist, enabled);
      yield* Ref.update(stateRef, (s) => ({ ...s, aiSync: enabled }));
      return yield* buildStatusPayload;
    }),
    updateAllowlist: Effect.fn("LunaxHardwareService.updateAllowlist")(function* (list) {
      const normalized = Array.from(new Set(list.map((s) => s.trim()).filter(Boolean)));
      const aiSync = (yield* Ref.get(stateRef)).aiSync;
      yield* persistConfig(normalized, aiSync);
      yield* Ref.update(stateRef, (s) => ({ ...s, allowlist: normalized }));
      return yield* buildStatusPayload;
    }),
    saveIrCommand: Effect.fn("LunaxHardwareService.saveIrCommand")(function* (input) {
      const name = input.name.trim();
      if (!name) {
        return yield* new LunaxHardwareError({
          operation: "invalid_input",
          detail: "IR command name is required.",
        });
      }
      const now = yield* DateTime.now;
      const entryId = yield* Ref.modify(stateRef, (s) => {
        const nextSeq = s.consoleSeq + 1;
        return [`ir-${now.epochMilliseconds}-${nextSeq}`, { ...s, consoleSeq: nextSeq }] as const;
      });
      const entry: HardwareIrCommand = {
        id: entryId,
        name,
        protocol: (input.protocol ?? "NEC").trim() || "NEC",
        address: (input.address ?? "0x00").trim() || "0x00",
        command: (input.command ?? "0x00").trim() || "0x00",
        rawHex: (input.rawHex ?? "").trim(),
        bits:
          typeof input.bits === "number" && Number.isFinite(input.bits)
            ? Math.max(0, Math.round(input.bits))
            : 32,
        createdAt: DateTime.formatIso(now),
      };
      const updated = yield* Ref.modify(stateRef, (s) => {
        const next = [...s.irCommands, entry];
        return [next, { ...s, irCommands: next }] as const;
      });
      yield* persistIr(updated);
      return entry;
    }),
    deleteIrCommand: Effect.fn("LunaxHardwareService.deleteIrCommand")(function* (id) {
      const trimmed = id.trim();
      const [removed, updated] = yield* Ref.modify(stateRef, (s) => {
        const filtered = s.irCommands.filter((c) => c.id !== trimmed);
        return [
          [filtered.length < s.irCommands.length, filtered] as const,
          { ...s, irCommands: filtered },
        ] as const;
      });
      if (removed) {
        yield* persistIr(updated);
      }
      return removed;
    }),
    saveRfidCard: Effect.fn("LunaxHardwareService.saveRfidCard")(function* (input) {
      const uid = normalizeRfidUid(input.uid);
      if (!uid) {
        return yield* new LunaxHardwareError({
          operation: "invalid_input",
          detail: "Valid hex RFID UID is required (e.g. 04:A1:B2:C3).",
        });
      }
      const now = yield* DateTime.now;
      const card: HardwareRfidCard = {
        uid,
        name: (input.name ?? uid).trim() || uid,
        authorized: input.authorized !== false,
        actionExpression: asString(input.actionExpression),
        actionLedMode: asString(input.actionLedMode),
        ...(input.actionKind !== undefined ? { actionKind: input.actionKind } : {}),
        ...(input.actionPayload !== undefined
          ? { actionPayload: asString(input.actionPayload) }
          : {}),
        createdAt: DateTime.formatIso(now),
      };
      const updated = yield* Ref.modify(stateRef, (s) => {
        const others = s.rfidCards.filter((c) => c.uid !== uid);
        const next = [...others, card];
        return [next, { ...s, rfidCards: next }] as const;
      });
      yield* persistRfid(updated);
      return card;
    }),
    deleteRfidCard: Effect.fn("LunaxHardwareService.deleteRfidCard")(function* (rawUid) {
      const normalized = normalizeRfidUid(rawUid) || rawUid.trim().toUpperCase();
      const [removed, updated] = yield* Ref.modify(stateRef, (s) => {
        const filtered = s.rfidCards.filter((c) => c.uid !== normalized);
        return [
          [filtered.length < s.rfidCards.length, filtered] as const,
          { ...s, rfidCards: filtered },
        ] as const;
      });
      if (removed) {
        yield* persistRfid(updated);
      }
      return removed;
    }),
    ingestFrame: Effect.fn("LunaxHardwareService.ingestFrame")(function* (
      deviceId,
      frame,
      transport = "wifi",
    ) {
      yield* applyIncomingFrame(deviceId, frame, transport);
      return yield* buildStatusPayload;
    }),
    streamEvents: Stream.fromPubSub(eventsPubSub),
    subscribeEvents: PubSub.subscribe(eventsPubSub).pipe(Effect.map(Stream.fromSubscription)),
  });
});

export function layerWithOptions(options: LunaxHardwareServiceOptions = {}) {
  return Layer.effect(LunaxHardwareService, makeLunaxHardwareService(options));
}

export const layer = layerWithOptions();
