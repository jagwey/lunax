import * as Cause from "effect/Cause";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Deferred from "effect/Deferred";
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
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as HostProcess from "@t3tools/shared/HostProcess";
import { writeFileStringAtomically } from "@t3tools/shared/atomicWrite";
import { fromJsonStringPretty, fromLenientJson } from "@t3tools/shared/schemaJson";

import * as ServerConfig from "../config.ts";
import {
  DEFAULT_LUNAX_VISION_CONFIG,
  GestureBinding,
  VisionConfig,
  VisionSidecarCommand,
  VisionSidecarMessage,
  type VisionBackendState,
  type VisionConfigPatch,
  type VisionPresenceState,
  type VisionSseEvent,
  type VisionStatusSnapshot,
  createInitialVisionStatusSnapshot,
  mergeVisionConfig,
  retuneSavedVisionConfig,
} from "@t3tools/shared/lunaxVision";

const VISION_CONFIG_FILENAME = "vision-v2.json";
const PRESENCE_AWAY_GRACE_MS = 30_000;
const PRESENCE_ABSENT_MS = 90_000;

const decodePersistedConfigExit = Schema.decodeUnknownExit(fromLenientJson(VisionConfig));
const encodeConfigPretty = Schema.encodeUnknownEffect(fromJsonStringPretty(VisionConfig));
const decodeConfigEffect = Schema.decodeUnknownEffect(VisionConfig);
const decodeBindingsEffect = Schema.decodeUnknownEffect(Schema.Array(GestureBinding));
const decodeSidecarLineEffect = Schema.decodeUnknownEffect(
  Schema.fromJsonString(VisionSidecarMessage),
);
const encodeSidecarCommandJson = Schema.encodeUnknownEffect(
  Schema.fromJsonString(VisionSidecarCommand),
);

export class LunaxVisionError extends Schema.TaggedError<LunaxVisionError>()("LunaxVisionError", {
  operation: Schema.Literals([
    "read_config",
    "write_config",
    "validate_config",
    "validate_gestures",
    "parse_sidecar",
    "spawn_sidecar",
    "send_command",
    "capture_snapshot",
    "vision_muted",
  ]),
  detail: Schema.String,
  cause: Schema.optional(Schema.Defect()),
}) {
  override get message(): string {
    return `Lunax Vision ${this.operation} failed: ${this.detail}`;
  }
}

export interface VisionSnapshotOptions {
  readonly maxWidth?: number | undefined;
  readonly quality?: number | undefined;
}

export interface VisionSnapshotResult {
  readonly jpegBase64: string;
  readonly frameDataUrl: string;
  readonly mimeType: "image/jpeg";
  readonly width: number;
  readonly height: number;
  readonly timestampMs: number;
}

export interface VisionSidecarHandle {
  readonly send: (command: VisionSidecarCommand) => Effect.Effect<void, LunaxVisionError>;
  readonly stop: Effect.Effect<void>;
}

export interface VisionSidecarLaunchContext {
  readonly config: VisionConfig;
  readonly onLine: (line: string) => Effect.Effect<void>;
  readonly onExit: (reason: string | null) => Effect.Effect<void>;
}

export interface VisionSidecarLauncher {
  readonly spawn: (
    context: VisionSidecarLaunchContext,
  ) => Effect.Effect<VisionSidecarHandle, LunaxVisionError, Scope.Scope>;
}

export interface LunaxVisionServiceOptions {
  readonly configPath?: string | undefined;
  /** Explicit path to the native `lunax-vision` sidecar binary (overrides discovery). */
  readonly binaryPath?: string | undefined;
  /** Extra environment variables for the sidecar process (merged over the inherited env). */
  readonly binaryEnv?: Readonly<Record<string, string>> | undefined;
  readonly sidecarLauncher?: VisionSidecarLauncher | undefined;
  /** Invoked once on transition to `absent` when `config.autoLockOnDeparture === true`. */
  readonly onAutoLock?: (() => Effect.Effect<void>) | undefined;
}

export interface VisionLatestFrame {
  readonly jpegBase64: string;
  readonly width: number;
  readonly height: number;
  readonly timestampMs: number;
  readonly receivedAtMs: number;
}

export interface LunaxVisionServiceShape {
  readonly configPath: string;
  readonly getStatus: Effect.Effect<VisionStatusSnapshot>;
  readonly getLatestFrame: Effect.Effect<VisionLatestFrame | null>;
  readonly captureSnapshot: (
    options?: VisionSnapshotOptions,
  ) => Effect.Effect<VisionSnapshotResult, LunaxVisionError>;
  readonly getConfig: Effect.Effect<VisionConfig, LunaxVisionError>;
  readonly updateConfig: (
    patch: VisionConfigPatch,
  ) => Effect.Effect<VisionConfig, LunaxVisionError>;
  readonly start: Effect.Effect<VisionStatusSnapshot>;
  readonly stop: Effect.Effect<VisionStatusSnapshot>;
  readonly setMuted: (muted: boolean) => Effect.Effect<VisionStatusSnapshot>;
  readonly setGameGuardPaused: (
    paused: boolean,
    reason?: string | null,
  ) => Effect.Effect<VisionStatusSnapshot>;
  readonly getGestures: Effect.Effect<ReadonlyArray<GestureBinding>, LunaxVisionError>;
  readonly updateGestures: (
    bindings: ReadonlyArray<GestureBinding>,
  ) => Effect.Effect<ReadonlyArray<GestureBinding>, LunaxVisionError>;
  readonly ingestSidecarLine: (
    line: string,
  ) => Effect.Effect<VisionSidecarMessage | null, LunaxVisionError>;
  readonly streamEvents: Stream.Stream<VisionSseEvent>;
  readonly subscribeEvents: Effect.Effect<Stream.Stream<VisionSseEvent>, never, Scope.Scope>;
}

// Must match Effect's deterministicKeys rule (`<pkg>/<path>/<Class>`) for server package `t3`.
export class LunaxVisionService extends Context.Service<
  LunaxVisionService,
  LunaxVisionServiceShape
>()("t3/vision/LunaxVisionService") {
  static readonly layerTest = (options?: LunaxVisionServiceOptions) => layerWithOptions(options);
}

export interface ResolveVisionBinaryPathOptions {
  readonly explicitPath?: string | undefined;
  readonly resourceMonitorPath?: string | undefined;
  readonly resourcesPath?: string | undefined;
  readonly moduleDir?: string | null | undefined;
}

const VISION_BINARY_TARGET_TRIPLE = "x86_64-pc-windows-msvc";

const visionBinaryFileName = (platform: NodeJS.Platform): string =>
  platform === "win32" ? "lunax-vision.exe" : "lunax-vision";

/**
 * Locates the native Rust `lunax-vision` sidecar binary.
 * Order: explicit path, `LUNAX_VISION_BINARY_PATH` / `LUNAX_VISION_BINARY`,
 * `resourceMonitorPath` sibling (`../lunax-vision`), repo cargo target under `cwd`,
 * packaged Electron `resourcesPath`, then cargo/packaged targets relative to this module (dist layouts).
 */
export const resolveVisionBinaryPath = Effect.fn("lunaxVision.resolveVisionBinaryPath")(function* (
  cwd: string,
  explicitPathOrOptions?: string | ResolveVisionBinaryPathOptions,
) {
  const env = yield* HostProcess.Environment;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const platform = yield* HostProcess.Platform;
  const options: ResolveVisionBinaryPathOptions =
    typeof explicitPathOrOptions === "string"
      ? { explicitPath: explicitPathOrOptions }
      : (explicitPathOrOptions ?? {});
  const exe = visionBinaryFileName(platform);
  const explicitPath = options.explicitPath?.trim();
  const envBinaryPath = env.LUNAX_VISION_BINARY_PATH?.trim() || env.LUNAX_VISION_BINARY?.trim();
  const resourceMonitorPath = options.resourceMonitorPath?.trim();
  const resourcesPath =
    options.resourcesPath?.trim() ||
    (process as { readonly resourcesPath?: string }).resourcesPath?.trim();
  const moduleDir = options.moduleDir === undefined ? import.meta.dirname : options.moduleDir;

  const crateTargets = (root: string): ReadonlyArray<string> => [
    path.resolve(
      root,
      "native",
      "lunax-vision",
      "target",
      VISION_BINARY_TARGET_TRIPLE,
      "release",
      exe,
    ),
    path.resolve(root, "native", "lunax-vision", "target", "release", exe),
  ];

  const rawCandidates: Array<string> = [];
  if (explicitPath) {
    rawCandidates.push(explicitPath);
  }
  if (envBinaryPath) {
    rawCandidates.push(envBinaryPath);
  }
  if (resourceMonitorPath) {
    rawCandidates.push(path.resolve(path.dirname(resourceMonitorPath), "../lunax-vision", exe));
  }
  if (cwd.trim().length > 0) {
    rawCandidates.push(...crateTargets(cwd));
  }
  if (resourcesPath) {
    rawCandidates.push(
      path.resolve(resourcesPath, "lunax-vision", exe),
      path.resolve(resourcesPath, "bin", exe),
      path.resolve(resourcesPath, exe),
    );
  }
  if (moduleDir) {
    for (const up of ["../../../..", "../../..", "../.."]) {
      const baseDir = path.resolve(moduleDir, up);
      rawCandidates.push(...crateTargets(baseDir), path.resolve(baseDir, "lunax-vision", exe));
    }
  }

  const seen = new Set<string>();
  for (const candidate of rawCandidates) {
    if (seen.has(candidate)) {
      continue;
    }
    seen.add(candidate);
    const exists = yield* fs.exists(candidate).pipe(Effect.orElseSucceed(() => false));
    if (exists) {
      return candidate;
    }
  }
  return undefined;
});

/** CLI args for the long-running NDJSON daemon. */
export const visionDaemonArgs = (cameraIndex: number): ReadonlyArray<string> => [
  "--camera-index",
  String(cameraIndex),
];

/** CLI args for a one-shot environment probe. */
export const visionProbeArgs = (cameraIndex: number): ReadonlyArray<string> => [
  "--probe",
  "--camera-index",
  String(cameraIndex),
];

/** CLI args for a one-shot clean webcam snapshot. */
const visionSnapshotArgs = (
  cameraIndex: number,
  maxWidth = 1280,
  quality = 82,
): ReadonlyArray<string> => [
  "--snapshot",
  "--camera-index",
  String(cameraIndex),
  "--max-width",
  String(maxWidth),
  "--quality",
  String(quality),
];

export const VisionProbeResult = Schema.Struct({
  cv2Available: Schema.Boolean,
  mediapipeAvailable: Schema.Boolean,
  cameraAvailable: Schema.Boolean,
  cameraIndex: Schema.Number,
  venvPath: Schema.NullOr(Schema.String),
  ready: Schema.Boolean,
  error: Schema.NullOr(Schema.String),
});
export type VisionProbeResult = typeof VisionProbeResult.Type;

const decodeProbeLineEffect = Schema.decodeUnknownEffect(Schema.fromJsonString(VisionProbeResult));

const mapSpawnError = (binaryPath: string) => (cause: unknown) =>
  new LunaxVisionError({
    operation: "spawn_sidecar",
    detail: `Failed to spawn native vision sidecar (${binaryPath}).`,
    cause,
  });

/** Runs `lunax-vision --probe --camera-index N` and decodes its single JSON line. */
export const probeVisionBinary = Effect.fn("lunaxVision.probeVisionBinary")(function* (
  binaryPath: string,
  cameraIndex: number,
  extraArgs: ReadonlyArray<string> = [],
) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const path = yield* Path.Path;
  const output = yield* Effect.scoped(
    Effect.gen(function* () {
      const child = yield* spawner.spawn(
        ChildProcess.make(binaryPath, [...visionProbeArgs(cameraIndex), ...extraArgs], {
          cwd: path.dirname(binaryPath),
          forceKillAfter: "1 second",
        }),
      );
      const [stdout] = yield* Effect.all(
        [
          child.stdout.pipe(Stream.decodeText(), Stream.mkString),
          child.stderr.pipe(Stream.runDrain),
          child.exitCode,
        ],
        { concurrency: "unbounded" },
      );
      return stdout;
    }),
  ).pipe(
    Effect.mapError(mapSpawnError(binaryPath)),
    Effect.catchDefect((cause) => Effect.fail(mapSpawnError(binaryPath)(cause))),
  );
  const line = output
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => l.length > 0);
  return yield* decodeProbeLineEffect(line ?? "").pipe(
    Effect.mapError(
      (cause) =>
        new LunaxVisionError({
          operation: "parse_sidecar",
          detail: "Native vision probe returned malformed JSON.",
          cause,
        }),
    ),
  );
});

/** Runs `lunax-vision --snapshot` and decodes its single NDJSON snapshot/error line. */
const runVisionSnapshotBinary = Effect.fn("lunaxVision.runVisionSnapshotBinary")(function* (
  binaryPath: string,
  cameraIndex: number,
  maxWidth = 1280,
  quality = 82,
  binaryEnv?: Readonly<Record<string, string>> | undefined,
) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const path = yield* Path.Path;
  const output = yield* Effect.scoped(
    Effect.gen(function* () {
      const child = yield* spawner.spawn(
        ChildProcess.make(binaryPath, [...visionSnapshotArgs(cameraIndex, maxWidth, quality)], {
          cwd: path.dirname(binaryPath),
          forceKillAfter: "1 second",
          ...(binaryEnv ? { env: { ...binaryEnv }, extendEnv: true } : {}),
        }),
      );
      const [stdout] = yield* Effect.all(
        [
          child.stdout.pipe(Stream.decodeText(), Stream.mkString),
          child.stderr.pipe(Stream.runDrain),
          child.exitCode,
        ],
        { concurrency: "unbounded" },
      );
      return stdout;
    }),
  ).pipe(
    Effect.mapError(
      (cause) =>
        new LunaxVisionError({
          operation: "capture_snapshot",
          detail: `Failed to execute one-shot vision snapshot (${binaryPath}).`,
          cause,
        }),
    ),
    Effect.catchDefect((cause) =>
      Effect.fail(
        new LunaxVisionError({
          operation: "capture_snapshot",
          detail: `Failed to execute one-shot vision snapshot (${binaryPath}).`,
          cause,
        }),
      ),
    ),
  );
  const line = output
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => l.length > 0);
  const message = yield* decodeSidecarLineEffect(line ?? "").pipe(
    Effect.mapError(
      (cause) =>
        new LunaxVisionError({
          operation: "parse_sidecar",
          detail: "Native vision snapshot returned malformed JSON.",
          cause,
        }),
    ),
  );
  if (message.type === "snapshot") {
    return {
      jpegBase64: message.jpegBase64,
      frameDataUrl: `data:image/jpeg;base64,${message.jpegBase64}`,
      mimeType: "image/jpeg" as const,
      width: message.width,
      height: message.height,
      timestampMs: message.timestampMs,
    } satisfies VisionSnapshotResult;
  }
  if (message.type === "error") {
    return yield* new LunaxVisionError({
      operation: message.code === "vision_muted" ? "vision_muted" : "capture_snapshot",
      detail: message.message,
    });
  }
  return yield* new LunaxVisionError({
    operation: "capture_snapshot",
    detail: `Unexpected sidecar response type '${message.type}' for snapshot.`,
  });
});

const makeDefaultSidecarLauncher = Effect.fn("lunaxVision.makeDefaultSidecarLauncher")(function* (
  cwd: string,
  options: Pick<LunaxVisionServiceOptions, "binaryPath" | "binaryEnv"> & {
    readonly resourceMonitorPath?: string | undefined;
  },
): Effect.fn.Return<
  VisionSidecarLauncher,
  never,
  ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem | Path.Path
> {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const env = yield* HostProcess.Environment;
  const platform = yield* HostProcess.Platform;

  return {
    spawn: Effect.fn("lunaxVision.spawnSidecar")(function* (launch) {
      const binaryPath = yield* resolveVisionBinaryPath(cwd, {
        explicitPath: options.binaryPath,
        resourceMonitorPath: options.resourceMonitorPath,
      }).pipe(
        Effect.provideService(FileSystem.FileSystem, fs),
        Effect.provideService(Path.Path, path),
        Effect.provideService(HostProcess.Environment, env),
        Effect.provideService(HostProcess.Platform, platform),
      );
      if (binaryPath === undefined) {
        return yield* new LunaxVisionError({
          operation: "spawn_sidecar",
          detail:
            "Native vision sidecar (lunax-vision) was not found. Build it with `cargo build --release --target x86_64-pc-windows-msvc --manifest-path native/lunax-vision/Cargo.toml` or set LUNAX_VISION_BINARY.",
        });
      }

      const child = yield* spawner
        .spawn(
          ChildProcess.make(binaryPath, [...visionDaemonArgs(launch.config.cameraIndex)], {
            cwd: path.dirname(binaryPath),
            forceKillAfter: "1 second",
            ...(options.binaryEnv ? { env: { ...options.binaryEnv }, extendEnv: true } : {}),
          }),
        )
        .pipe(
          Effect.mapError(mapSpawnError(binaryPath)),
          Effect.catchDefect((cause) =>
            Effect.fail(
              new LunaxVisionError({
                operation: "spawn_sidecar",
                detail: `Native vision sidecar (${binaryPath}) could not be launched.`,
                cause,
              }),
            ),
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
        Stream.runForEach((line) => launch.onLine(line)),
        Effect.ignore,
        Effect.forkScoped,
      );

      // Always drain stderr so sidecar diagnostics can never fill the Windows pipe buffer and deadlock the sidecar.
      yield* child.stderr.pipe(
        Stream.decodeText(),
        Stream.splitLines,
        Stream.runForEach((line) => {
          const trimmed = line.trim();
          if (trimmed.length === 0) {
            return Effect.void;
          }
          return Effect.logDebug("Lunax Vision sidecar stderr.", { line: trimmed });
        }),
        Effect.ignore,
        Effect.forkScoped,
      );

      yield* child.exitCode.pipe(
        Effect.flatMap((code) =>
          launch.onExit(code === 0 ? null : `Native vision sidecar exited with code ${code}.`),
        ),
        Effect.catch((cause) =>
          launch.onExit(`Native vision sidecar terminated unexpectedly: ${String(cause)}`),
        ),
        Effect.forkScoped,
      );

      const send = Effect.fn("lunaxVision.sendSidecarCommand")(function* (
        command: VisionSidecarCommand,
      ) {
        const line = yield* encodeSidecarCommandJson(command).pipe(
          Effect.mapError(
            (cause) =>
              new LunaxVisionError({
                operation: "send_command",
                detail: "Could not encode sidecar command JSON.",
                cause,
              }),
          ),
        );
        yield* Queue.offer(stdinQueue, `${line}\n`).pipe(Effect.asVoid);
      });

      const stop = Effect.gen(function* () {
        yield* send({ type: "stop" }).pipe(Effect.ignore);
        yield* Queue.end(stdinQueue).pipe(Effect.ignore);
      });

      return { send, stop } satisfies VisionSidecarHandle;
    }),
  };
});

interface ActiveSidecar {
  readonly scope: Scope.Closeable;
  readonly handle: VisionSidecarHandle;
  readonly closedByService: Ref.Ref<boolean>;
}

interface PendingGameGuardTarget {
  readonly paused: boolean;
  readonly reason: string | null;
}

interface VisionRuntimeState {
  readonly snapshot: VisionStatusSnapshot;
  readonly pendingMute: boolean | null;
  readonly pendingGameGuard: PendingGameGuardTarget | null;
  readonly lastPresentClockMs: number | null;
  readonly lastPresentSnapshotMs: number | null;
  readonly autoLockFiredForAbsence: boolean;
}

const makeLunaxVisionService = Effect.fn("lunaxVision.make")(function* (
  options: LunaxVisionServiceOptions = {},
) {
  const serverConfig = yield* ServerConfig.ServerConfig;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const spawnerOption = yield* Effect.serviceOption(ChildProcessSpawner.ChildProcessSpawner);
  const envOption = yield* Effect.serviceOption(HostProcess.Environment);
  const platformOption = yield* Effect.serviceOption(HostProcess.Platform);
  const nowMs = yield* Clock.currentTimeMillis;

  const configPath = options.configPath ?? path.join(serverConfig.stateDir, VISION_CONFIG_FILENAME);
  const sidecarLauncher =
    options.sidecarLauncher ??
    (yield* makeDefaultSidecarLauncher(serverConfig.cwd, {
      binaryPath: options.binaryPath,
      binaryEnv: options.binaryEnv,
      resourceMonitorPath: serverConfig.resourceMonitorPath,
    }));
  const initialBinaryPath =
    options.sidecarLauncher === undefined
      ? yield* resolveVisionBinaryPath(serverConfig.cwd, {
          explicitPath: options.binaryPath,
          resourceMonitorPath: serverConfig.resourceMonitorPath,
        })
      : undefined;

  const loadInitialConfig = Effect.gen(function* () {
    const exists = yield* fs.exists(configPath).pipe(Effect.orElseSucceed(() => false));
    if (!exists) {
      return DEFAULT_LUNAX_VISION_CONFIG;
    }
    const raw = yield* fs.readFileString(configPath).pipe(Effect.option);
    if (Option.isNone(raw)) {
      return DEFAULT_LUNAX_VISION_CONFIG;
    }
    const decoded = decodePersistedConfigExit(raw.value);
    if (Exit.isSuccess(decoded)) {
      return retuneSavedVisionConfig(decoded.value);
    }
    yield* Effect.logWarning("Failed to decode persisted vision-v2.json; using defaults.", {
      configPath,
    });
    return DEFAULT_LUNAX_VISION_CONFIG;
  });

  const initialConfig = yield* loadInitialConfig;
  const configRef = yield* Ref.make<VisionConfig>(initialConfig);
  const runtimeStateRef = yield* Ref.make<VisionRuntimeState>({
    snapshot: createInitialVisionStatusSnapshot(initialConfig, nowMs, initialBinaryPath ?? null),
    pendingMute: null,
    pendingGameGuard: null,
    lastPresentClockMs: null,
    lastPresentSnapshotMs: null,
    autoLockFiredForAbsence: false,
  });
  const latestFrameRef = yield* Ref.make<VisionLatestFrame | null>(null);
  const activeSidecarRef = yield* Ref.make<ActiveSidecar | null>(null);
  const snapshotSeqRef = yield* Ref.make(0);
  const pendingSnapshotsRef = yield* Ref.make<
    ReadonlyMap<string, Deferred.Deferred<VisionSnapshotResult, LunaxVisionError>>
  >(new Map());
  const writeSemaphore = yield* Semaphore.make(1);
  const lifecycleSemaphore = yield* Semaphore.make(1);
  const eventsPubSub = yield* PubSub.unbounded<VisionSseEvent>();

  const publishEvent = Effect.fnUntraced(function* (event: VisionSseEvent) {
    yield* PubSub.publish(eventsPubSub, event).pipe(Effect.asVoid);
  });

  const persistConfig = Effect.fn("lunaxVision.persistConfig")(function* (config: VisionConfig) {
    const serialized = yield* encodeConfigPretty(config).pipe(
      Effect.mapError(
        (cause) =>
          new LunaxVisionError({
            operation: "write_config",
            detail: "Could not serialize VisionConfig.",
            cause,
          }),
      ),
    );
    yield* writeFileStringAtomically({
      filePath: configPath,
      contents: `${serialized}\n`,
    }).pipe(
      Effect.provideService(FileSystem.FileSystem, fs),
      Effect.provideService(Path.Path, path),
      Effect.mapError(
        (cause) =>
          new LunaxVisionError({
            operation: "write_config",
            detail: `Could not write ${configPath}.`,
            cause,
          }),
      ),
    );
  });

  const failAllPendingSnapshots = Effect.fn("lunaxVision.failAllPendingSnapshots")(function* (
    error: LunaxVisionError,
  ) {
    const pending = yield* Ref.getAndSet(pendingSnapshotsRef, new Map());
    for (const deferred of pending.values()) {
      yield* Deferred.fail(deferred, error).pipe(Effect.ignore);
    }
  });

  const closeActiveSidecar = Effect.fn("lunaxVision.closeActiveSidecar")(function* () {
    const active = yield* Ref.getAndSet(activeSidecarRef, null);
    yield* Ref.set(latestFrameRef, null);
    yield* failAllPendingSnapshots(
      new LunaxVisionError({
        operation: "capture_snapshot",
        detail: "Vision sidecar stopped before snapshot completed.",
      }),
    );
    yield* Ref.update(runtimeStateRef, (state) => ({
      ...state,
      pendingMute: null,
      pendingGameGuard: null,
      lastPresentClockMs: null,
      lastPresentSnapshotMs: null,
      autoLockFiredForAbsence: false,
    }));
    if (active !== null) {
      yield* Ref.set(active.closedByService, true);
      yield* active.handle.stop.pipe(Effect.ignore);
      yield* Scope.close(active.scope, Exit.void).pipe(Effect.ignore);
    }
  });

  yield* Effect.addFinalizer(() => closeActiveSidecar());

  const getStatus: Effect.Effect<VisionStatusSnapshot> = Ref.get(runtimeStateRef).pipe(
    Effect.map((state) => state.snapshot),
  );

  const getLatestFrame: Effect.Effect<VisionLatestFrame | null> = Effect.gen(function* () {
    const state = yield* Ref.get(runtimeStateRef);
    if (
      state.snapshot.muted ||
      state.snapshot.state === "stopped" ||
      state.snapshot.state === "error"
    ) {
      return null;
    }
    const frame = yield* Ref.get(latestFrameRef);
    if (frame === null) {
      return null;
    }
    const currentNow = yield* Clock.currentTimeMillis;
    if (currentNow - frame.receivedAtMs > 5_000) {
      return null;
    }
    return frame;
  });

  const getConfig: Effect.Effect<VisionConfig, LunaxVisionError> = Ref.get(configRef);

  const ingestSidecarLine = Effect.fn("lunaxVision.ingestSidecarLine")(function* (line: string) {
    const trimmed = line.trim();
    if (trimmed.length === 0) {
      return null;
    }
    const message = yield* decodeSidecarLineEffect(trimmed).pipe(
      Effect.mapError(
        (cause) =>
          new LunaxVisionError({
            operation: "parse_sidecar",
            detail: "Invalid NDJSON sidecar payload.",
            cause,
          }),
      ),
    );
    const ts = yield* Clock.currentTimeMillis;

    switch (message.type) {
      case "status": {
        const [nextSnapshot, shouldTriggerAutoLock] = yield* Ref.modify(
          runtimeStateRef,
          (state) => {
            let nextPendingMute = state.pendingMute;
            let muted: boolean;
            if (state.pendingMute !== null) {
              if (message.snapshot.muted === state.pendingMute) {
                nextPendingMute = null;
                muted = message.snapshot.muted;
              } else {
                muted = state.pendingMute;
              }
            } else {
              muted = message.snapshot.muted;
            }

            const incomingReason = message.snapshot.gameGuardPaused
              ? message.snapshot.gameGuardReason
              : null;
            let nextPendingGameGuard = state.pendingGameGuard;
            let gameGuardPaused: boolean;
            let gameGuardReason: string | null;
            if (state.pendingGameGuard !== null) {
              const matched =
                message.snapshot.gameGuardPaused === state.pendingGameGuard.paused &&
                (!state.pendingGameGuard.paused ||
                  incomingReason === state.pendingGameGuard.reason);
              if (matched) {
                nextPendingGameGuard = null;
                gameGuardPaused = message.snapshot.gameGuardPaused;
                gameGuardReason = incomingReason;
              } else {
                gameGuardPaused = state.pendingGameGuard.paused;
                gameGuardReason = state.pendingGameGuard.reason;
              }
            } else {
              gameGuardPaused = message.snapshot.gameGuardPaused;
              gameGuardReason = incomingReason;
            }

            const resolvedState: VisionBackendState =
              message.snapshot.state === "error" ||
              message.snapshot.state === "stopped" ||
              message.snapshot.state === "starting"
                ? message.snapshot.state
                : muted
                  ? "muted"
                  : gameGuardPaused
                    ? "paused_game_guard"
                    : message.snapshot.state === "muted" ||
                        message.snapshot.state === "paused_game_guard"
                      ? "running"
                      : message.snapshot.state;

            const faceBox = muted ? null : (message.snapshot.faceBox ?? null);
            const hasPresence = !muted && (faceBox !== null || message.snapshot.handCount > 0);
            let nextPresenceState: VisionPresenceState = state.snapshot.presenceState ?? "unknown";
            let nextLastPresentClockMs = state.lastPresentClockMs;
            let nextLastPresentSnapshotMs = state.lastPresentSnapshotMs;
            let nextAutoLockFired = state.autoLockFiredForAbsence;
            let triggerAutoLock = false;

            if (resolvedState === "stopped" || resolvedState === "error") {
              nextPresenceState = "unknown";
              nextLastPresentClockMs = null;
              nextLastPresentSnapshotMs = null;
              nextAutoLockFired = false;
            } else if (muted) {
              nextPresenceState = "unknown";
            } else if (hasPresence) {
              nextPresenceState = "present";
              nextLastPresentClockMs = ts;
              nextLastPresentSnapshotMs = message.snapshot.updatedAtMs;
              nextAutoLockFired = false;
            } else if (nextLastPresentClockMs !== null && nextLastPresentSnapshotMs !== null) {
              const elapsedClockMs = Math.max(0, ts - nextLastPresentClockMs);
              const elapsedSnapshotMs = Math.max(
                0,
                message.snapshot.updatedAtMs - nextLastPresentSnapshotMs,
              );
              const emptyElapsedMs = Math.max(elapsedClockMs, elapsedSnapshotMs);
              if (emptyElapsedMs >= PRESENCE_ABSENT_MS) {
                nextPresenceState = "absent";
                if (!nextAutoLockFired) {
                  nextAutoLockFired = true;
                  triggerAutoLock = true;
                }
              } else if (emptyElapsedMs >= PRESENCE_AWAY_GRACE_MS) {
                nextPresenceState = "away_grace";
              } else {
                nextPresenceState = "present";
              }
            } else {
              nextPresenceState = "unknown";
            }

            const next: VisionStatusSnapshot = {
              ...message.snapshot,
              state: resolvedState,
              muted,
              gameGuardPaused,
              gameGuardReason,
              venvPath: message.snapshot.venvPath ?? state.snapshot.venvPath,
              activeGesture: muted || gameGuardPaused ? "none" : message.snapshot.activeGesture,
              pinchFrozen: muted || gameGuardPaused ? false : message.snapshot.pinchFrozen,
              faceBox,
              presenceState: nextPresenceState,
              sidecarConnected: message.snapshot.sidecarConnected,
              updatedAtMs: ts,
            };
            return [
              [next, triggerAutoLock] as const,
              {
                snapshot: next,
                pendingMute: nextPendingMute,
                pendingGameGuard: nextPendingGameGuard,
                lastPresentClockMs: nextLastPresentClockMs,
                lastPresentSnapshotMs: nextLastPresentSnapshotMs,
                autoLockFiredForAbsence: nextAutoLockFired,
              },
            ] as const;
          },
        );
        yield* publishEvent({ type: "status", snapshot: nextSnapshot });
        if (shouldTriggerAutoLock && options.onAutoLock !== undefined) {
          const currentConfig = yield* Ref.get(configRef);
          if (currentConfig.autoLockOnDeparture) {
            yield* options.onAutoLock().pipe(
              Effect.ignore,
              Effect.catchDefect(() => Effect.void),
            );
          }
        }
        break;
      }
      case "gesture": {
        const nextSnapshot = yield* Ref.modify(runtimeStateRef, (state) => {
          const next: VisionStatusSnapshot = {
            ...state.snapshot,
            activeGesture: message.event.gesture,
            pointer: message.event.pointer,
            lastEventAtMs: message.event.timestampMs,
            updatedAtMs: ts,
          };
          return [next, { ...state, snapshot: next }] as const;
        });
        yield* publishEvent({ type: "gesture", event: message.event });
        yield* publishEvent({ type: "status", snapshot: nextSnapshot });
        break;
      }
      case "error": {
        if (message.code === "snapshot_failed" || message.code === "vision_muted") {
          yield* failAllPendingSnapshots(
            new LunaxVisionError({
              operation: message.code === "vision_muted" ? "vision_muted" : "capture_snapshot",
              detail: message.message,
            }),
          );
          break;
        }
        const eventTs = message.timestampMs ?? ts;
        const nextSnapshot = yield* Ref.modify(runtimeStateRef, (state) => {
          const current = state.snapshot;
          const next: VisionStatusSnapshot = {
            ...current,
            state: message.recoverable ? current.state : "error",
            fps: message.recoverable ? current.fps : 0,
            handCount: message.recoverable ? current.handCount : 0,
            lastError: message.message,
            updatedAtMs: eventTs,
          };
          return [next, { ...state, snapshot: next }] as const;
        });
        yield* publishEvent({
          type: "error",
          code: message.code,
          message: message.message,
          timestampMs: eventTs,
        });
        yield* publishEvent({ type: "status", snapshot: nextSnapshot });
        break;
      }
      case "frame": {
        const current = yield* Ref.get(runtimeStateRef);
        if (!current.snapshot.muted && current.snapshot.state !== "stopped") {
          yield* Ref.set(latestFrameRef, {
            jpegBase64: message.jpegBase64,
            width: message.width,
            height: message.height,
            timestampMs: message.timestampMs,
            receivedAtMs: ts,
          });
        }
        break;
      }
      case "snapshot": {
        const result: VisionSnapshotResult = {
          jpegBase64: message.jpegBase64,
          frameDataUrl: `data:image/jpeg;base64,${message.jpegBase64}`,
          mimeType: "image/jpeg",
          width: message.width,
          height: message.height,
          timestampMs: message.timestampMs,
        };
        const deferred = yield* Ref.modify(pendingSnapshotsRef, (map) => {
          const next = new Map(map);
          if (message.id !== undefined) {
            const found = next.get(message.id);
            next.delete(message.id);
            return [found, next] as const;
          }
          const firstKey = next.keys().next().value;
          if (firstKey !== undefined) {
            const found = next.get(firstKey);
            next.delete(firstKey);
            return [found, next] as const;
          }
          return [undefined, next] as const;
        });
        if (deferred !== undefined) {
          yield* Deferred.succeed(deferred, result).pipe(Effect.ignore);
        }
        break;
      }
      case "pong": {
        const nextSnapshot = yield* Ref.modify(runtimeStateRef, (state) => {
          const current = state.snapshot;
          const next: VisionStatusSnapshot = {
            ...current,
            sidecarConnected: true,
            cameraAvailable: message.cameraAvailable ?? current.cameraAvailable,
            mediapipeAvailable: message.mediapipeAvailable ?? current.mediapipeAvailable,
            venvPath: message.venvPath ?? current.venvPath,
            updatedAtMs: ts,
          };
          return [next, { ...state, snapshot: next }] as const;
        });
        yield* publishEvent({ type: "status", snapshot: nextSnapshot });
        break;
      }
    }

    return message;
  });

  const updateConfig = Effect.fn("lunaxVision.updateConfig")(function* (patch: VisionConfigPatch) {
    return yield* writeSemaphore.withPermits(1)(
      Effect.gen(function* () {
        const current = yield* Ref.get(configRef);
        const merged = mergeVisionConfig(current, patch);
        const validated = yield* decodeConfigEffect(merged).pipe(
          Effect.mapError(
            (cause) =>
              new LunaxVisionError({
                operation: "validate_config",
                detail: "Vision config patch failed schema validation.",
                cause,
              }),
          ),
        );
        yield* persistConfig(validated);
        yield* Ref.set(configRef, validated);

        const ts = yield* Clock.currentTimeMillis;
        const nextSnapshot = yield* Ref.modify(runtimeStateRef, (state) => {
          const next: VisionStatusSnapshot = {
            ...state.snapshot,
            handMode: validated.handMode,
            osControlEnabled: validated.osControlEnabled,
            autoGameGuard: validated.autoGameGuard,
            updatedAtMs: ts,
          };
          return [next, { ...state, snapshot: next }] as const;
        });

        const active = yield* Ref.get(activeSidecarRef);
        if (active !== null) {
          yield* active.handle.send({ type: "config", config: validated }).pipe(Effect.ignore);
        }

        yield* publishEvent({ type: "config", config: validated });
        yield* publishEvent({ type: "status", snapshot: nextSnapshot });
        return validated;
      }),
    );
  });

  const start: Effect.Effect<VisionStatusSnapshot> = lifecycleSemaphore.withPermits(1)(
    Effect.gen(function* () {
      const existing = yield* Ref.get(activeSidecarRef);
      if (existing !== null) {
        return yield* getStatus;
      }

      const config = yield* Ref.get(configRef);
      const startTs = yield* Clock.currentTimeMillis;
      const startingSnapshot = yield* Ref.modify(runtimeStateRef, (state) => {
        const next: VisionStatusSnapshot = {
          ...state.snapshot,
          state: "starting",
          handMode: config.handMode,
          osControlEnabled: config.osControlEnabled,
          autoGameGuard: config.autoGameGuard,
          venvPath: state.snapshot.venvPath,
          fps: 0,
          handCount: 0,
          faceBox: null,
          presenceState: "unknown",
          lastError: null,
          updatedAtMs: startTs,
        };
        return [
          next,
          {
            snapshot: next,
            pendingMute: null,
            pendingGameGuard: null,
            lastPresentClockMs: null,
            lastPresentSnapshotMs: null,
            autoLockFiredForAbsence: false,
          },
        ] as const;
      });
      yield* publishEvent({ type: "status", snapshot: startingSnapshot });

      const sidecarScope = yield* Scope.make("sequential");
      const closedByService = yield* Ref.make(false);
      const spawned = yield* sidecarLauncher
        .spawn({
          config,
          onLine: (line) =>
            ingestSidecarLine(line).pipe(
              Effect.catch((error) =>
                Effect.logWarning("Ignored malformed Lunax Vision sidecar line.", {
                  detail: error.detail,
                }),
              ),
            ),
          onExit: Effect.fn("lunaxVision.onSidecarExit")(function* (reason: string | null) {
            if (yield* Ref.get(closedByService)) {
              return;
            }
            const shouldProcessExit = yield* Ref.modify(activeSidecarRef, (currentActive) => {
              if (currentActive === null) {
                return [true, null] as const;
              }
              if (currentActive.scope === sidecarScope) {
                return [true, null] as const;
              }
              return [false, currentActive] as const;
            });
            if (!shouldProcessExit) {
              return;
            }
            yield* Ref.set(latestFrameRef, null);
            const exitTs = yield* Clock.currentTimeMillis;
            const next = yield* Ref.modify(runtimeStateRef, (state) => {
              const current = state.snapshot;
              if (current.state === "stopped" && reason === null) {
                return [
                  current,
                  {
                    snapshot: current,
                    pendingMute: null,
                    pendingGameGuard: null,
                    lastPresentClockMs: null,
                    lastPresentSnapshotMs: null,
                    autoLockFiredForAbsence: false,
                  },
                ] as const;
              }
              const updated: VisionStatusSnapshot = {
                ...current,
                state: reason === null ? "stopped" : "error",
                fps: 0,
                handCount: 0,
                sidecarConnected: false,
                clutchActive: false,
                faceGuardSuppressed: false,
                pinchFrozen: false,
                activeGesture: "none",
                pointer: null,
                faceBox: null,
                presenceState: "unknown",
                lastError: reason ?? current.lastError,
                updatedAtMs: exitTs,
              };
              return [
                updated,
                {
                  snapshot: updated,
                  pendingMute: null,
                  pendingGameGuard: null,
                  lastPresentClockMs: null,
                  lastPresentSnapshotMs: null,
                  autoLockFiredForAbsence: false,
                },
              ] as const;
            });
            yield* publishEvent({ type: "status", snapshot: next });
          }),
        })
        .pipe(Scope.provide(sidecarScope), Effect.result);

      if (spawned._tag === "Failure") {
        yield* Scope.close(sidecarScope, Exit.void).pipe(Effect.ignore);
        const failTs = yield* Clock.currentTimeMillis;
        const failedSnapshot = yield* Ref.modify(runtimeStateRef, (state) => {
          const next: VisionStatusSnapshot = {
            ...state.snapshot,
            state: "error",
            fps: 0,
            handCount: 0,
            cameraAvailable: false,
            mediapipeAvailable: false,
            sidecarConnected: false,
            activeGesture: "none",
            pointer: null,
            faceBox: null,
            presenceState: "unknown",
            lastError: spawned.failure.detail,
            updatedAtMs: failTs,
          };
          return [
            next,
            {
              snapshot: next,
              pendingMute: null,
              pendingGameGuard: null,
              lastPresentClockMs: null,
              lastPresentSnapshotMs: null,
              autoLockFiredForAbsence: false,
            },
          ] as const;
        });
        yield* publishEvent({
          type: "error",
          code: "sidecar_unavailable",
          message: spawned.failure.detail,
          timestampMs: failTs,
        });
        yield* publishEvent({ type: "status", snapshot: failedSnapshot });
        return failedSnapshot;
      }

      const handle = spawned.success;
      const preStartGuards = yield* Ref.modify(runtimeStateRef, (state) => {
        const muted = state.snapshot.muted;
        const gameGuardPaused = state.snapshot.gameGuardPaused;
        const gameGuardReason = gameGuardPaused ? state.snapshot.gameGuardReason : null;
        return [
          { muted, gameGuardPaused, gameGuardReason },
          {
            ...state,
            snapshot: state.snapshot,
            pendingMute: muted ? true : null,
            pendingGameGuard: gameGuardPaused ? { paused: true, reason: gameGuardReason } : null,
          },
        ] as const;
      });
      yield* Ref.set(activeSidecarRef, { scope: sidecarScope, handle, closedByService });

      const sendResult = yield* handle.send({ type: "start", config }).pipe(Effect.result);
      if (sendResult._tag === "Failure") {
        yield* closeActiveSidecar();
        const failTs = yield* Clock.currentTimeMillis;
        const failedSnapshot = yield* Ref.modify(runtimeStateRef, (state) => {
          const next: VisionStatusSnapshot = {
            ...state.snapshot,
            state: "error",
            fps: 0,
            handCount: 0,
            sidecarConnected: false,
            faceBox: null,
            presenceState: "unknown",
            lastError: sendResult.failure.detail,
            updatedAtMs: failTs,
          };
          return [
            next,
            {
              snapshot: next,
              pendingMute: null,
              pendingGameGuard: null,
              lastPresentClockMs: null,
              lastPresentSnapshotMs: null,
              autoLockFiredForAbsence: false,
            },
          ] as const;
        });
        yield* publishEvent({ type: "status", snapshot: failedSnapshot });
        return failedSnapshot;
      }

      if (preStartGuards.muted) {
        const muteSync = yield* handle.send({ type: "mute", muted: true }).pipe(Effect.result);
        if (muteSync._tag === "Failure") {
          yield* Ref.update(runtimeStateRef, (state) =>
            state.pendingMute === true ? { ...state, pendingMute: null } : state,
          );
        }
      }

      if (preStartGuards.gameGuardPaused) {
        const guardSync = yield* handle
          .send({
            type: "game_guard",
            active: true,
            reason: preStartGuards.gameGuardReason,
          })
          .pipe(Effect.result);
        if (guardSync._tag === "Failure") {
          yield* Ref.update(runtimeStateRef, (state) =>
            state.pendingGameGuard?.paused === true ? { ...state, pendingGameGuard: null } : state,
          );
        }
      }

      const connectedTs = yield* Clock.currentTimeMillis;
      const connectedSnapshot = yield* Ref.modify(runtimeStateRef, (state) => {
        const next: VisionStatusSnapshot = {
          ...state.snapshot,
          sidecarConnected: true,
          updatedAtMs: connectedTs,
        };
        return [next, { ...state, snapshot: next }] as const;
      });
      yield* publishEvent({ type: "status", snapshot: connectedSnapshot });
      return connectedSnapshot;
    }),
  );

  const stop: Effect.Effect<VisionStatusSnapshot> = lifecycleSemaphore.withPermits(1)(
    Effect.gen(function* () {
      yield* closeActiveSidecar();
      const ts = yield* Clock.currentTimeMillis;
      const stoppedSnapshot = yield* Ref.modify(runtimeStateRef, (state) => {
        const next: VisionStatusSnapshot = {
          ...state.snapshot,
          state: "stopped",
          fps: 0,
          handCount: 0,
          sidecarConnected: false,
          clutchActive: false,
          faceGuardSuppressed: false,
          pinchFrozen: false,
          activeGesture: "none",
          pointer: null,
          faceBox: null,
          presenceState: "unknown",
          updatedAtMs: ts,
        };
        return [
          next,
          {
            snapshot: next,
            pendingMute: null,
            pendingGameGuard: null,
            lastPresentClockMs: null,
            lastPresentSnapshotMs: null,
            autoLockFiredForAbsence: false,
          },
        ] as const;
      });
      yield* publishEvent({ type: "status", snapshot: stoppedSnapshot });
      return stoppedSnapshot;
    }),
  );

  const setMuted = Effect.fn("lunaxVision.setMuted")(function* (muted: boolean) {
    return yield* lifecycleSemaphore.withPermits(1)(
      Effect.gen(function* () {
        const ts = yield* Clock.currentTimeMillis;
        if (muted) {
          yield* Ref.set(latestFrameRef, null);
        }
        const active = yield* Ref.get(activeSidecarRef);
        const nextSnapshot = yield* Ref.modify(runtimeStateRef, (state) => {
          const current = state.snapshot;
          let nextState = current.state;
          if (muted && (current.state === "running" || current.state === "paused_game_guard")) {
            nextState = "muted";
          } else if (!muted && current.state === "muted") {
            nextState = current.gameGuardPaused ? "paused_game_guard" : "running";
          }
          const next: VisionStatusSnapshot = {
            ...current,
            state: nextState,
            muted,
            ...(muted
              ? {
                  activeGesture: "none" as const,
                  pinchFrozen: false,
                  faceBox: null,
                  presenceState: "unknown" as const,
                }
              : {}),
            updatedAtMs: ts,
          };
          return [
            next,
            {
              ...state,
              snapshot: next,
              pendingMute: active !== null ? muted : null,
            },
          ] as const;
        });
        if (active !== null) {
          const sent = yield* active.handle.send({ type: "mute", muted }).pipe(Effect.result);
          if (sent._tag === "Failure") {
            yield* Ref.update(runtimeStateRef, (state) =>
              state.pendingMute === muted ? { ...state, pendingMute: null } : state,
            );
          }
        }
        yield* publishEvent({ type: "status", snapshot: nextSnapshot });
        return nextSnapshot;
      }),
    );
  });

  const setGameGuardPaused = Effect.fn("lunaxVision.setGameGuardPaused")(function* (
    paused: boolean,
    reason?: string | null,
  ) {
    return yield* lifecycleSemaphore.withPermits(1)(
      Effect.gen(function* () {
        const ts = yield* Clock.currentTimeMillis;
        const normalizedReason = paused ? (reason ?? "fullscreen_game") : null;
        const active = yield* Ref.get(activeSidecarRef);
        const nextSnapshot = yield* Ref.modify(runtimeStateRef, (state) => {
          const current = state.snapshot;
          let nextState = current.state;
          if (paused && current.state === "running") {
            nextState = "paused_game_guard";
          } else if (!paused && current.state === "paused_game_guard") {
            nextState = current.muted ? "muted" : "running";
          }
          const next: VisionStatusSnapshot = {
            ...current,
            state: nextState,
            gameGuardPaused: paused,
            gameGuardReason: normalizedReason,
            ...(paused ? { activeGesture: "none" as const, pinchFrozen: false } : {}),
            updatedAtMs: ts,
          };
          return [
            next,
            {
              ...state,
              snapshot: next,
              pendingGameGuard: active !== null ? { paused, reason: normalizedReason } : null,
            },
          ] as const;
        });
        if (active !== null) {
          const sent = yield* active.handle
            .send({ type: "game_guard", active: paused, reason: normalizedReason })
            .pipe(Effect.result);
          if (sent._tag === "Failure") {
            yield* Ref.update(runtimeStateRef, (state) =>
              state.pendingGameGuard?.paused === paused &&
              state.pendingGameGuard?.reason === normalizedReason
                ? { ...state, pendingGameGuard: null }
                : state,
            );
          }
        }
        yield* publishEvent({ type: "status", snapshot: nextSnapshot });
        return nextSnapshot;
      }),
    );
  });

  const getGestures: Effect.Effect<ReadonlyArray<GestureBinding>, LunaxVisionError> = Effect.map(
    getConfig,
    (config) => config.bindings,
  );

  const updateGestures = Effect.fn("lunaxVision.updateGestures")(function* (
    bindings: ReadonlyArray<GestureBinding>,
  ) {
    const validated = yield* decodeBindingsEffect(bindings).pipe(
      Effect.mapError(
        (cause) =>
          new LunaxVisionError({
            operation: "validate_gestures",
            detail: "Gesture bindings payload failed schema validation.",
            cause,
          }),
      ),
    );
    const updated = yield* updateConfig({ bindings: validated });
    return updated.bindings;
  });

  const captureSnapshot = Effect.fn("lunaxVision.captureSnapshot")(function* (
    snapshotOptions?: VisionSnapshotOptions,
  ) {
    const currentState = yield* Ref.get(runtimeStateRef);
    if (currentState.snapshot.muted) {
      return yield* new LunaxVisionError({
        operation: "vision_muted",
        detail: "Privacy mute is active; webcam snapshot capture is disabled.",
      });
    }
    const maxWidth =
      snapshotOptions?.maxWidth !== undefined && Number.isFinite(snapshotOptions.maxWidth)
        ? Math.max(64, Math.min(3840, Math.round(snapshotOptions.maxWidth)))
        : 1280;
    const quality =
      snapshotOptions?.quality !== undefined && Number.isFinite(snapshotOptions.quality)
        ? Math.max(10, Math.min(100, Math.round(snapshotOptions.quality)))
        : 82;

    const active = yield* Ref.get(activeSidecarRef);
    if (active !== null) {
      const seq = yield* Ref.updateAndGet(snapshotSeqRef, (n) => n + 1);
      const reqId = `snap_${seq}`;
      const deferred = yield* Deferred.make<VisionSnapshotResult, LunaxVisionError>();
      yield* Ref.update(pendingSnapshotsRef, (map) => {
        const next = new Map(map);
        next.set(reqId, deferred);
        return next;
      });
      return yield* Effect.gen(function* () {
        yield* active.handle.send({
          type: "snapshot",
          id: reqId,
          maxWidth,
          quality,
        });
        return yield* Deferred.await(deferred);
      }).pipe(
        Effect.ensuring(
          Ref.update(pendingSnapshotsRef, (map) => {
            if (!map.has(reqId)) return map;
            const next = new Map(map);
            next.delete(reqId);
            return next;
          }),
        ),
      );
    }

    const config = yield* Ref.get(configRef);
    if (options.sidecarLauncher !== undefined && options.binaryPath === undefined) {
      // Fallback for custom test sidecarLauncher when daemon is stopped.
      const seq = yield* Ref.updateAndGet(snapshotSeqRef, (n) => n + 1);
      const reqId = `snap_${seq}`;
      const deferred = yield* Deferred.make<VisionSnapshotResult, LunaxVisionError>();
      return yield* Effect.scoped(
        Effect.gen(function* () {
          const tempHandle = yield* sidecarLauncher.spawn({
            config,
            onLine: (line) =>
              decodeSidecarLineEffect(line.trim()).pipe(
                Effect.flatMap((msg) => {
                  if (msg.type === "snapshot") {
                    return Deferred.succeed(deferred, {
                      jpegBase64: msg.jpegBase64,
                      frameDataUrl: `data:image/jpeg;base64,${msg.jpegBase64}`,
                      mimeType: "image/jpeg" as const,
                      width: msg.width,
                      height: msg.height,
                      timestampMs: msg.timestampMs,
                    }).pipe(Effect.asVoid);
                  }
                  if (msg.type === "error") {
                    return Deferred.fail(
                      deferred,
                      new LunaxVisionError({
                        operation:
                          msg.code === "vision_muted" ? "vision_muted" : "capture_snapshot",
                        detail: msg.message,
                      }),
                    ).pipe(Effect.asVoid);
                  }
                  return Effect.void;
                }),
                Effect.ignore,
              ),
            onExit: () => Effect.void,
          });
          yield* tempHandle.send({
            type: "snapshot",
            id: reqId,
            maxWidth,
            quality,
          });
          return yield* Deferred.await(deferred);
        }),
      );
    }

    if (Option.isNone(spawnerOption) || Option.isNone(envOption) || Option.isNone(platformOption)) {
      return yield* new LunaxVisionError({
        operation: "capture_snapshot",
        detail: "ChildProcessSpawner is unavailable for one-shot vision snapshot.",
      });
    }
    const binaryPath = yield* resolveVisionBinaryPath(serverConfig.cwd, {
      explicitPath: options.binaryPath,
      resourceMonitorPath: serverConfig.resourceMonitorPath,
    }).pipe(
      Effect.provideService(FileSystem.FileSystem, fs),
      Effect.provideService(Path.Path, path),
      Effect.provideService(HostProcess.Environment, envOption.value),
      Effect.provideService(HostProcess.Platform, platformOption.value),
    );
    if (binaryPath === undefined) {
      return yield* new LunaxVisionError({
        operation: "capture_snapshot",
        detail: "Native vision sidecar (lunax-vision) was not found for snapshot capture.",
      });
    }
    return yield* runVisionSnapshotBinary(
      binaryPath,
      config.cameraIndex,
      maxWidth,
      quality,
      options.binaryEnv,
    ).pipe(
      Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawnerOption.value),
      Effect.provideService(Path.Path, path),
    );
  });

  const subscribeEvents: Effect.Effect<
    Stream.Stream<VisionSseEvent>,
    never,
    Scope.Scope
  > = PubSub.subscribe(eventsPubSub).pipe(Effect.map(Stream.fromSubscription));

  return LunaxVisionService.of({
    configPath,
    getStatus,
    getLatestFrame,
    captureSnapshot,
    getConfig,
    updateConfig,
    start,
    stop,
    setMuted,
    setGameGuardPaused,
    getGestures,
    updateGestures,
    ingestSidecarLine,
    streamEvents: Stream.fromPubSub(eventsPubSub),
    subscribeEvents,
  });
});

export function layerWithOptions(options: LunaxVisionServiceOptions = {}) {
  return Layer.effect(LunaxVisionService, makeLunaxVisionService(options));
}

/** @public */
export const layer = layerWithOptions();
