import * as Cause from "effect/Cause";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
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
  type VisionSseEvent,
  type VisionStatusSnapshot,
  createInitialVisionStatusSnapshot,
  mergeVisionConfig,
} from "@t3tools/shared/lunaxVision";

const VISION_CONFIG_FILENAME = "vision-v2.json";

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
  ]),
  detail: Schema.String,
  cause: Schema.optional(Schema.Defect()),
}) {
  override get message(): string {
    return `Lunax Vision ${this.operation} failed: ${this.detail}`;
  }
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
  readonly pythonCommand?: string | undefined;
  readonly runnerPath?: string | undefined;
  readonly sidecarLauncher?: VisionSidecarLauncher | undefined;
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

export interface ResolveRunnerPathOptions {
  readonly explicitPath?: string | undefined;
  readonly resourcesPath?: string | undefined;
  readonly moduleDir?: string | null | undefined;
}

export const resolveRunnerScriptPath = Effect.fn("lunaxVision.resolveRunnerScriptPath")(function* (
  cwd: string,
  explicitPathOrOptions?: string | ResolveRunnerPathOptions,
) {
  const env = yield* HostProcess.Environment;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const options: ResolveRunnerPathOptions =
    typeof explicitPathOrOptions === "string"
      ? { explicitPath: explicitPathOrOptions }
      : (explicitPathOrOptions ?? {});
  const explicitPath = options.explicitPath?.trim();
  const envRunnerPath = env.LUNAX_VISION_RUNNER_PATH?.trim();
  const resourcesPath =
    options.resourcesPath?.trim() ||
    (process as { readonly resourcesPath?: string }).resourcesPath?.trim();
  const moduleDir = options.moduleDir === undefined ? import.meta.dirname : options.moduleDir;

  const rawCandidates: Array<string> = [];
  if (explicitPath) {
    rawCandidates.push(explicitPath);
  }
  if (envRunnerPath) {
    rawCandidates.push(envRunnerPath);
  }
  if (cwd.trim().length > 0) {
    rawCandidates.push(path.resolve(cwd, "services", "vision-v2", "runner.py"));
  }
  if (resourcesPath) {
    rawCandidates.push(
      path.resolve(resourcesPath, "services", "vision-v2", "runner.py"),
      path.resolve(resourcesPath, "vision-v2", "runner.py"),
    );
  }
  if (moduleDir) {
    rawCandidates.push(
      path.resolve(moduleDir, "../../../../services/vision-v2/runner.py"),
      path.resolve(moduleDir, "../../../services/vision-v2/runner.py"),
      path.resolve(moduleDir, "../../services/vision-v2/runner.py"),
    );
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

export interface ResolvePythonOptions {
  readonly runnerPath?: string | undefined;
  readonly cwd?: string | undefined;
}

export const resolvePythonExecutable = Effect.fn("lunaxVision.resolvePythonExecutable")(function* (
  explicitCommand?: string,
  options: ResolvePythonOptions = {},
) {
  const env = yield* HostProcess.Environment;
  const fs = yield* FileSystem.FileSystem;
  const home = yield* HostProcess.HomeDirectory;
  const path = yield* Path.Path;
  const platform = yield* HostProcess.Platform;

  if (explicitCommand && explicitCommand.trim().length > 0) {
    return explicitCommand.trim();
  }
  const envPython = env.LUNAX_VISION_PYTHON?.trim();
  if (envPython && envPython.length > 0) {
    return envPython;
  }

  const venvSubpath =
    platform === "win32" ? (["Scripts", "python.exe"] as const) : (["bin", "python"] as const);
  const rawCandidates: Array<string> = [path.join(home, ".lunax", "vision-venv", ...venvSubpath)];
  if (options.runnerPath && options.runnerPath.trim().length > 0) {
    rawCandidates.push(path.join(path.dirname(options.runnerPath.trim()), ".venv", ...venvSubpath));
  }
  if (options.cwd && options.cwd.trim().length > 0) {
    rawCandidates.push(
      path.resolve(options.cwd.trim(), "services", "vision-v2", ".venv", ...venvSubpath),
    );
  }
  rawCandidates.push(
    path.join(home, ".lunax", ".venv", ...venvSubpath),
    path.join(home, "Lunax", ".venv", ...venvSubpath),
  );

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
  return platform === "win32" ? "python" : "python3";
});

function extractVenvPathFromPython(
  pythonExe: string,
  pathService: Pick<Path.Path, "dirname" | "basename">,
): string | null {
  const trimmed = pythonExe.trim();
  if (trimmed.length === 0 || trimmed === "python" || trimmed === "python3") {
    return null;
  }
  const parent = pathService.dirname(trimmed);
  const parentName = pathService.basename(parent).toLowerCase();
  if (parentName === "scripts" || parentName === "bin") {
    const venvRoot = pathService.dirname(parent);
    return venvRoot.length > 0 ? venvRoot : trimmed;
  }
  return trimmed;
}

const makeDefaultSidecarLauncher = Effect.fn("lunaxVision.makeDefaultSidecarLauncher")(function* (
  cwd: string,
  options: Pick<LunaxVisionServiceOptions, "pythonCommand" | "runnerPath">,
): Effect.fn.Return<
  VisionSidecarLauncher,
  never,
  ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem | Path.Path
> {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const env = yield* HostProcess.Environment;
  const home = yield* HostProcess.HomeDirectory;
  const platform = yield* HostProcess.Platform;

  return {
    spawn: Effect.fn("lunaxVision.spawnSidecar")(function* (launch) {
      const runnerPath = yield* resolveRunnerScriptPath(cwd, options.runnerPath).pipe(
        Effect.provideService(FileSystem.FileSystem, fs),
        Effect.provideService(Path.Path, path),
        Effect.provideService(HostProcess.Environment, env),
      );
      if (runnerPath === undefined) {
        return yield* new LunaxVisionError({
          operation: "spawn_sidecar",
          detail: "Vision v2 sidecar script (services/vision-v2/runner.py) was not found.",
        });
      }

      const pythonExe = yield* resolvePythonExecutable(options.pythonCommand, {
        runnerPath,
        cwd,
      }).pipe(
        Effect.provideService(FileSystem.FileSystem, fs),
        Effect.provideService(Path.Path, path),
        Effect.provideService(HostProcess.Environment, env),
        Effect.provideService(HostProcess.HomeDirectory, home),
        Effect.provideService(HostProcess.Platform, platform),
      );

      const child = yield* spawner
        .spawn(
          ChildProcess.make(pythonExe, ["-u", runnerPath], {
            cwd: path.dirname(runnerPath),
            forceKillAfter: "1 second",
          }),
        )
        .pipe(
          Effect.mapError(
            (cause) =>
              new LunaxVisionError({
                operation: "spawn_sidecar",
                detail: `Failed to spawn Python sidecar (${pythonExe}).`,
                cause,
              }),
          ),
          Effect.catchDefect((cause) =>
            Effect.fail(
              new LunaxVisionError({
                operation: "spawn_sidecar",
                detail: `Python sidecar (${pythonExe}) could not be launched.`,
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

      // Always drain stderr so MediaPipe/OpenCV diagnostics can never fill the Windows pipe buffer and deadlock the sidecar.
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
          launch.onExit(code === 0 ? null : `Python sidecar exited with code ${code}.`),
        ),
        Effect.catch((cause) =>
          launch.onExit(`Python sidecar terminated unexpectedly: ${String(cause)}`),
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
}

const makeLunaxVisionService = Effect.fn("lunaxVision.make")(function* (
  options: LunaxVisionServiceOptions = {},
) {
  const serverConfig = yield* ServerConfig.ServerConfig;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const env = yield* HostProcess.Environment;
  const home = yield* HostProcess.HomeDirectory;
  const platform = yield* HostProcess.Platform;
  const nowMs = yield* Clock.currentTimeMillis;

  const configPath = options.configPath ?? path.join(serverConfig.stateDir, VISION_CONFIG_FILENAME);
  const sidecarLauncher =
    options.sidecarLauncher ??
    (yield* makeDefaultSidecarLauncher(serverConfig.cwd, {
      pythonCommand: options.pythonCommand,
      runnerPath: options.runnerPath,
    }));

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
      return decoded.value;
    }
    yield* Effect.logWarning("Failed to decode persisted vision-v2.json; using defaults.", {
      configPath,
    });
    return DEFAULT_LUNAX_VISION_CONFIG;
  });

  const detectVenvPath = Effect.gen(function* () {
    const runnerPath = yield* resolveRunnerScriptPath(serverConfig.cwd, options.runnerPath);
    const pythonExe = yield* resolvePythonExecutable(options.pythonCommand, {
      runnerPath,
      cwd: serverConfig.cwd,
    });
    return extractVenvPathFromPython(pythonExe, path);
  }).pipe(
    Effect.provideService(FileSystem.FileSystem, fs),
    Effect.provideService(Path.Path, path),
    Effect.provideService(HostProcess.Environment, env),
    Effect.provideService(HostProcess.HomeDirectory, home),
    Effect.provideService(HostProcess.Platform, platform),
  );

  const initialConfig = yield* loadInitialConfig;
  const initialVenvPath = yield* detectVenvPath;
  const configRef = yield* Ref.make<VisionConfig>(initialConfig);
  const runtimeStateRef = yield* Ref.make<VisionRuntimeState>({
    snapshot: createInitialVisionStatusSnapshot(initialConfig, nowMs, initialVenvPath),
    pendingMute: null,
    pendingGameGuard: null,
  });
  const latestFrameRef = yield* Ref.make<VisionLatestFrame | null>(null);
  const activeSidecarRef = yield* Ref.make<ActiveSidecar | null>(null);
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

  const closeActiveSidecar = Effect.fn("lunaxVision.closeActiveSidecar")(function* () {
    const active = yield* Ref.getAndSet(activeSidecarRef, null);
    yield* Ref.set(latestFrameRef, null);
    yield* Ref.update(runtimeStateRef, (state) => ({
      ...state,
      pendingMute: null,
      pendingGameGuard: null,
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
        const nextSnapshot = yield* Ref.modify(runtimeStateRef, (state) => {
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
              (!state.pendingGameGuard.paused || incomingReason === state.pendingGameGuard.reason);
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
          const next: VisionStatusSnapshot = {
            ...message.snapshot,
            state: resolvedState,
            muted,
            gameGuardPaused,
            gameGuardReason,
            venvPath: message.snapshot.venvPath ?? state.snapshot.venvPath,
            activeGesture: muted || gameGuardPaused ? "none" : message.snapshot.activeGesture,
            pinchFrozen: muted || gameGuardPaused ? false : message.snapshot.pinchFrozen,
            sidecarConnected: message.snapshot.sidecarConnected,
            updatedAtMs: ts,
          };
          return [
            next,
            {
              snapshot: next,
              pendingMute: nextPendingMute,
              pendingGameGuard: nextPendingGameGuard,
            },
          ] as const;
        });
        yield* publishEvent({ type: "status", snapshot: nextSnapshot });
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
      const detectedVenvPath = yield* detectVenvPath;
      const startTs = yield* Clock.currentTimeMillis;
      const startingSnapshot = yield* Ref.modify(runtimeStateRef, (state) => {
        const next: VisionStatusSnapshot = {
          ...state.snapshot,
          state: "starting",
          handMode: config.handMode,
          osControlEnabled: config.osControlEnabled,
          autoGameGuard: config.autoGameGuard,
          venvPath: detectedVenvPath ?? state.snapshot.venvPath,
          fps: 0,
          handCount: 0,
          lastError: null,
          updatedAtMs: startTs,
        };
        return [
          next,
          {
            snapshot: next,
            pendingMute: null,
            pendingGameGuard: null,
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
                  { snapshot: current, pendingMute: null, pendingGameGuard: null },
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
                lastError: reason ?? current.lastError,
                updatedAtMs: exitTs,
              };
              return [
                updated,
                { snapshot: updated, pendingMute: null, pendingGameGuard: null },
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
            lastError: spawned.failure.detail,
            updatedAtMs: failTs,
          };
          return [next, { snapshot: next, pendingMute: null, pendingGameGuard: null }] as const;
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
            lastError: sendResult.failure.detail,
            updatedAtMs: failTs,
          };
          return [next, { snapshot: next, pendingMute: null, pendingGameGuard: null }] as const;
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
          updatedAtMs: ts,
        };
        return [next, { snapshot: next, pendingMute: null, pendingGameGuard: null }] as const;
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
            ...(muted ? { activeGesture: "none" as const, pinchFrozen: false } : {}),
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

  const subscribeEvents: Effect.Effect<
    Stream.Stream<VisionSseEvent>,
    never,
    Scope.Scope
  > = PubSub.subscribe(eventsPubSub).pipe(Effect.map(Stream.fromSubscription));

  return LunaxVisionService.of({
    configPath,
    getStatus,
    getLatestFrame,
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

export const layer = layerWithOptions();
