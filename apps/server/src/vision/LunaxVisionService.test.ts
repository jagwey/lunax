import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, expect, it } from "@effect/vitest";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import * as Sink from "effect/Sink";
import * as Stream from "effect/Stream";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as HostProcess from "@t3tools/shared/HostProcess";

import * as ServerConfig from "../config.ts";
import {
  DEFAULT_LUNAX_GESTURE_BINDINGS,
  VisionConfig,
  type VisionSidecarCommand,
  type VisionStatusSnapshot,
} from "@t3tools/shared/lunaxVision";
import * as LunaxVisionService from "./LunaxVisionService.ts";
import {
  handleLunaxVisionHttpRequest,
  layerLunaxVisionRoutes,
  makeLunaxVisionRoutes,
} from "./httpRoutes.ts";

const decodeConfigJson = Schema.decodeUnknownEffect(Schema.fromJsonString(VisionConfig));

interface MockSidecarRecorder {
  readonly commands: Ref.Ref<ReadonlyArray<VisionSidecarCommand>>;
  readonly emitLine: (line: string) => Effect.Effect<void>;
  readonly launcher: LunaxVisionService.VisionSidecarLauncher;
}

const makeMockSidecar = (options?: {
  readonly failSpawnMessage?: string;
  readonly autoEmitRunningOnStart?: boolean;
  readonly autoRespondSnapshot?: boolean;
}) =>
  Effect.gen(function* () {
    const commands = yield* Ref.make<ReadonlyArray<VisionSidecarCommand>>([]);
    const activeOnLineRef = yield* Ref.make<((line: string) => Effect.Effect<void>) | null>(null);

    const emitLine = (line: string) =>
      Ref.get(activeOnLineRef).pipe(Effect.flatMap((cb) => (cb ? cb(line) : Effect.void)));

    const launcher: LunaxVisionService.VisionSidecarLauncher = {
      spawn: (ctx) =>
        Effect.gen(function* () {
          if (options?.failSpawnMessage) {
            return yield* new LunaxVisionService.LunaxVisionError({
              operation: "spawn_sidecar",
              detail: options.failSpawnMessage,
            });
          }
          yield* Ref.set(activeOnLineRef, ctx.onLine);
          return {
            send: (command) =>
              Effect.gen(function* () {
                yield* Ref.update(commands, (list) => [...list, command]);
                if (command.type === "start" && options?.autoEmitRunningOnStart) {
                  const snapshot: VisionStatusSnapshot = {
                    state: "running",
                    handMode: ctx.config.handMode,
                    muted: false,
                    gameGuardPaused: false,
                    gameGuardReason: null,
                    clutchActive: false,
                    faceGuardSuppressed: false,
                    pinchFrozen: false,
                    activeGesture: "none",
                    handCount: 1,
                    fps: 58.5,
                    cameraAvailable: true,
                    mediapipeAvailable: true,
                    sidecarConnected: true,
                    osControlEnabled: ctx.config.osControlEnabled,
                    autoGameGuard: ctx.config.autoGameGuard,
                    venvPath: null,
                    pointer: { x: 0.5, y: 0.5, frozen: false },
                    lastError: null,
                    lastEventAtMs: null,
                    updatedAtMs: 1_700_000_000_000,
                  };
                  yield* ctx.onLine(JSON.stringify({ type: "status", snapshot }));
                }
                if (command.type === "snapshot" && options?.autoRespondSnapshot) {
                  yield* ctx.onLine(
                    JSON.stringify({
                      type: "snapshot",
                      id: command.id,
                      jpegBase64: "CLEAN_JPEG_B64",
                      width: command.maxWidth ?? 1280,
                      height: 720,
                      timestampMs: 1_700_000_000_500,
                    }),
                  );
                }
              }),
            stop: Ref.set(activeOnLineRef, null),
          } satisfies LunaxVisionService.VisionSidecarHandle;
        }),
    };

    return { commands, emitLine, launcher } satisfies MockSidecarRecorder;
  });

const makeVisionTestLayer = (options?: LunaxVisionService.LunaxVisionServiceOptions) =>
  LunaxVisionService.layerWithOptions(options).pipe(
    Layer.provideMerge(
      Layer.fresh(
        ServerConfig.layerTest(process.cwd(), {
          prefix: "lunax-vision-test-",
        }),
      ),
    ),
  );

it.layer(NodeServices.layer)("LunaxVisionService", (it) => {
  it.effect("persists config updates cleanly to vision-v2.json inside ServerConfig.stateDir", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const tempRoot = yield* fs.makeTempDirectoryScoped({ prefix: "lunax-vision-persist-" });
      const serverConfigLayer = ServerConfig.layerTest(process.cwd(), tempRoot);

      // First service instance writes config to stateDir/vision-v2.json.
      const savedPath = yield* Effect.gen(function* () {
        const vision = yield* LunaxVisionService.LunaxVisionService;
        const serverConfig = yield* ServerConfig.ServerConfig;
        expect(vision.configPath).toBe(path.join(serverConfig.stateDir, "vision-v2.json"));

        const updated = yield* vision.updateConfig({
          handMode: "single_hand",
          dominantHand: "left",
          pinchEnterThreshold: 0.28,
          pinchExitThreshold: 0.46,
          gameGuardDenylist: ["valorant.exe"],
        });
        expect(updated.handMode).toBe("single_hand");
        expect(updated.dominantHand).toBe("left");
        expect(updated.gameGuardDenylist).toEqual(["valorant.exe"]);

        const persisted = yield* decodeConfigJson(yield* fs.readFileString(vision.configPath));
        expect(persisted.handMode).toBe("single_hand");
        expect(persisted.dominantHand).toBe("left");
        return vision.configPath;
      }).pipe(
        Effect.provide(
          LunaxVisionService.layerWithOptions().pipe(Layer.provideMerge(serverConfigLayer)),
        ),
      );

      // Second service instance reloads persisted vision-v2.json from disk.
      yield* Effect.gen(function* () {
        const vision = yield* LunaxVisionService.LunaxVisionService;
        expect(vision.configPath).toBe(savedPath);
        const reloaded = yield* vision.getConfig;
        expect(reloaded.handMode).toBe("single_hand");
        expect(reloaded.dominantHand).toBe("left");
        expect(reloaded.pinchEnterThreshold).toBe(0.28);
        expect(reloaded.gameGuardDenylist).toEqual(["valorant.exe"]);
      }).pipe(
        Effect.provide(
          LunaxVisionService.layerWithOptions().pipe(Layer.provideMerge(serverConfigLayer)),
        ),
      );
    }),
  );

  it.effect("honestly reports error with zero fake FPS when sidecar or camera is unavailable", () =>
    Effect.gen(function* () {
      const mock = yield* makeMockSidecar({
        failSpawnMessage: "MediaPipe ve kamera cihazı kullanılamıyor.",
      });
      yield* Effect.gen(function* () {
        const vision = yield* LunaxVisionService.LunaxVisionService;
        const initial = yield* vision.getStatus;
        expect(initial.state).toBe("stopped");
        expect(initial.fps).toBe(0);
        expect(initial.sidecarConnected).toBe(false);

        const started = yield* vision.start;
        expect(started.state).toBe("error");
        expect(started.fps).toBe(0);
        expect(started.handCount).toBe(0);
        expect(started.cameraAvailable).toBe(false);
        expect(started.mediapipeAvailable).toBe(false);
        expect(started.sidecarConnected).toBe(false);
        expect(started.lastError).toBe("MediaPipe ve kamera cihazı kullanılamıyor.");
      }).pipe(Effect.provide(makeVisionTestLayer({ sidecarLauncher: mock.launcher })));
    }),
  );

  it.effect(
    "transitions through start, mute, game-guard pause, resume, and stop while forwarding sidecar commands",
    () =>
      Effect.gen(function* () {
        const mock = yield* makeMockSidecar({ autoEmitRunningOnStart: true });
        yield* Effect.gen(function* () {
          const vision = yield* LunaxVisionService.LunaxVisionService;

          const running = yield* vision.start;
          expect(running.state).toBe("running");
          expect(running.sidecarConnected).toBe(true);
          expect(running.fps).toBe(58.5);

          const muted = yield* vision.setMuted(true);
          expect(muted.state).toBe("muted");
          expect(muted.muted).toBe(true);

          const unmuted = yield* vision.setMuted(false);
          expect(unmuted.state).toBe("running");
          expect(unmuted.muted).toBe(false);

          const guarded = yield* vision.setGameGuardPaused(true, "cs2.exe");
          expect(guarded.state).toBe("paused_game_guard");
          expect(guarded.gameGuardPaused).toBe(true);
          expect(guarded.gameGuardReason).toBe("cs2.exe");

          const unguarded = yield* vision.setGameGuardPaused(false);
          expect(unguarded.state).toBe("running");
          expect(unguarded.gameGuardPaused).toBe(false);
          expect(unguarded.gameGuardReason).toBeNull();

          const stopped = yield* vision.stop;
          expect(stopped.state).toBe("stopped");
          expect(stopped.fps).toBe(0);
          expect(stopped.sidecarConnected).toBe(false);
        }).pipe(Effect.provide(makeVisionTestLayer({ sidecarLauncher: mock.launcher })));

        const sent = yield* Ref.get(mock.commands);
        expect(sent.map((c) => c.type)).toEqual([
          "start",
          "mute",
          "mute",
          "game_guard",
          "game_guard",
        ]);
      }),
  );

  it.effect("reads and updates gesture bindings persistently", () =>
    Effect.gen(function* () {
      const vision = yield* LunaxVisionService.LunaxVisionService;
      const initial = yield* vision.getGestures;
      expect(initial.length).toBe(DEFAULT_LUNAX_GESTURE_BINDINGS.length);

      const modified = initial.map((binding) =>
        binding.gesture === "window_fling"
          ? { ...binding, enabled: false, cooldownMs: 900 }
          : binding,
      );
      const saved = yield* vision.updateGestures(modified);
      const updatedBinding = saved.find((b) => b.gesture === "window_fling");
      expect(updatedBinding?.enabled).toBe(false);
      expect(updatedBinding?.cooldownMs).toBe(900);

      const fromConfig = yield* vision.getConfig;
      expect(fromConfig.bindings.find((b) => b.gesture === "window_fling")?.enabled).toBe(false);
    }).pipe(Effect.provide(makeVisionTestLayer())),
  );

  it.effect("ingests NDJSON sidecar events, broadcasts via SSE pubsub, and rejects bad lines", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const vision = yield* LunaxVisionService.LunaxVisionService;
        const events = yield* vision.subscribeEvents;

        // Blank lines are ignored gracefully.
        expect(yield* vision.ingestSidecarLine("   ")).toBeNull();

        // Gesture event updates status and publishes to SSE subscribers.
        const parsedGesture = yield* vision.ingestSidecarLine(
          JSON.stringify({
            type: "gesture",
            event: {
              id: "g_1",
              timestampMs: 12345,
              gesture: "pinch_click",
              phase: "trigger",
              hand: "right",
              confidence: 0.94,
              pointer: { x: 0.42, y: 0.61, frozen: true },
              action: "mouse.left_click",
            },
          }),
        );
        expect(parsedGesture?.type).toBe("gesture");

        const statusAfterGesture = yield* vision.getStatus;
        expect(statusAfterGesture.activeGesture).toBe("pinch_click");
        expect(statusAfterGesture.pointer).toEqual({ x: 0.42, y: 0.61, frozen: true });
        expect(statusAfterGesture.lastEventAtMs).toBe(12345);

        // Non-recoverable error transitions state to "error" with zero FPS.
        const parsedError = yield* vision.ingestSidecarLine(
          JSON.stringify({
            type: "error",
            code: "camera_lost",
            message: "Kamera bağlantısı kesildi.",
            recoverable: false,
            timestampMs: 12400,
          }),
        );
        expect(parsedError?.type).toBe("error");
        const statusAfterError = yield* vision.getStatus;
        expect(statusAfterError.state).toBe("error");
        expect(statusAfterError.fps).toBe(0);
        expect(statusAfterError.lastError).toBe("Kamera bağlantısı kesildi.");

        // Malformed JSON fails with LunaxVisionError(parse_sidecar).
        const badResult = yield* Effect.flip(vision.ingestSidecarLine("{not-json"));
        assert.equal(badResult._tag, "LunaxVisionError");
        assert.equal(badResult.operation, "parse_sidecar");

        const firstEvent = Option.getOrUndefined(yield* Stream.runHead(events));
        expect(firstEvent?.type).toBe("gesture");
      }),
    ).pipe(Effect.provide(makeVisionTestLayer())),
  );

  it.effect("serves all /api/lunax/vision/* HTTP routes including SSE stream", () =>
    Effect.gen(function* () {
      const mock = yield* makeMockSidecar({ autoEmitRunningOnStart: true });
      const appLayer = layerLunaxVisionRoutes.pipe(
        Layer.provide(makeVisionTestLayer({ sidecarLauncher: mock.launcher })),
        Layer.provide(NodeServices.layer),
      );
      const { handler, dispose } = HttpRouter.toWebHandler(appLayer, { disableLogger: true });

      try {
        const statusRes = yield* Effect.promise(() =>
          handler(new Request("http://localhost/api/lunax/vision/status")),
        );
        expect(statusRes.status).toBe(200);
        const statusJson = (yield* Effect.promise(() => statusRes.json())) as VisionStatusSnapshot;
        expect(statusJson.state).toBe("stopped");

        const startRes = yield* Effect.promise(() =>
          handler(new Request("http://localhost/api/lunax/vision/start", { method: "POST" })),
        );
        expect(startRes.status).toBe(200);
        const startedJson = (yield* Effect.promise(() => startRes.json())) as VisionStatusSnapshot;
        expect(startedJson.state).toBe("running");

        const muteRes = yield* Effect.promise(() =>
          handler(
            new Request("http://localhost/api/lunax/vision/mute", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ muted: true }),
            }),
          ),
        );
        expect(muteRes.status).toBe(200);
        const mutedJson = (yield* Effect.promise(() => muteRes.json())) as VisionStatusSnapshot;
        expect(mutedJson.state).toBe("muted");

        const configPostRes = yield* Effect.promise(() =>
          handler(
            new Request("http://localhost/api/lunax/vision/config", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ handMode: "single_hand", targetFps: 30 }),
            }),
          ),
        );
        expect(configPostRes.status).toBe(200);
        const configJson = (yield* Effect.promise(() => configPostRes.json())) as VisionConfig;
        expect(configJson.handMode).toBe("single_hand");
        expect(configJson.targetFps).toBe(30);

        const gesturesPutRes = yield* Effect.promise(() =>
          handler(
            new Request("http://localhost/api/lunax/vision/gestures", {
              method: "PUT",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({
                bindings: DEFAULT_LUNAX_GESTURE_BINDINGS.map((b) =>
                  b.gesture === "scroll" ? { ...b, enabled: false } : b,
                ),
              }),
            }),
          ),
        );
        expect(gesturesPutRes.status).toBe(200);
        const gesturesGetRes = yield* Effect.promise(() =>
          handler(new Request("http://localhost/api/lunax/vision/gestures")),
        );
        const gesturesBody = (yield* Effect.promise(() => gesturesGetRes.json())) as {
          bindings: typeof DEFAULT_LUNAX_GESTURE_BINDINGS;
        };
        expect(gesturesBody.bindings.find((b) => b.gesture === "scroll")?.enabled).toBe(false);

        const sseRes = yield* Effect.promise(() =>
          handler(new Request("http://localhost/api/lunax/vision/events")),
        );
        expect(sseRes.status).toBe(200);
        expect(sseRes.headers.get("content-type")).toContain("text/event-stream");
        const reader = sseRes.body!.getReader();
        const firstChunk = yield* Effect.promise(() => reader.read());
        yield* Effect.promise(() => reader.cancel());
        const sseText = new TextDecoder().decode(firstChunk.value);
        expect(sseText).toContain("data:");
        expect(sseText).toContain('"type":"status"');

        const stopRes = yield* Effect.promise(() =>
          handler(new Request("http://localhost/api/lunax/vision/stop", { method: "POST" })),
        );
        expect(stopRes.status).toBe(200);
        const stoppedJson = (yield* Effect.promise(() => stopRes.json())) as VisionStatusSnapshot;
        expect(stoppedJson.state).toBe("stopped");
      } finally {
        yield* Effect.promise(() => dispose());
      }
    }),
  );

  it.effect(
    "handleLunaxVisionHttpRequest returns Option.none for unrelated paths and handles vision routes",
    () =>
      Effect.gen(function* () {
        const otherReq = HttpServerRequest.fromWeb(new Request("http://localhost/api/health"));
        const otherRes = yield* handleLunaxVisionHttpRequest(otherReq, "/api/health");
        expect(Option.isNone(otherRes)).toBe(true);

        const statusReq = HttpServerRequest.fromWeb(
          new Request("http://localhost/api/lunax/vision/status"),
        );
        const statusRes = yield* handleLunaxVisionHttpRequest(
          statusReq,
          "/api/lunax/vision/status",
        );
        expect(Option.isSome(statusRes)).toBe(true);
        if (Option.isSome(statusRes)) {
          const webRes = HttpServerResponse.toWeb(statusRes.value);
          expect(webRes.status).toBe(200);
          const payload = (yield* Effect.promise(() => webRes.json())) as VisionStatusSnapshot;
          expect(payload.state).toBe("stopped");
        }
      }).pipe(Effect.provide(makeVisionTestLayer())),
  );

  it.effect("authorizes read vs operate scopes before serving vision routes", () =>
    Effect.gen(function* () {
      const scopes: Array<string> = [];
      const appLayer = makeLunaxVisionRoutes({
        authorize: (scope) =>
          Effect.sync(() => {
            scopes.push(scope);
          }),
      }).pipe(Layer.provide(makeVisionTestLayer()), Layer.provide(NodeServices.layer));
      const { handler, dispose } = HttpRouter.toWebHandler(appLayer, { disableLogger: true });
      try {
        yield* Effect.promise(() =>
          handler(new Request("http://localhost/api/lunax/vision/status")),
        );
        yield* Effect.promise(() =>
          handler(new Request("http://localhost/api/lunax/vision/stop", { method: "POST" })),
        );
        expect(scopes).toEqual(["read", "operate"]);
      } finally {
        yield* Effect.promise(() => dispose());
      }
    }),
  );

  it.effect(
    "reconciles mute and game-guard status without latching true across in-flight or sidecar-cleared updates",
    () =>
      Effect.gen(function* () {
        const mock = yield* makeMockSidecar({ autoEmitRunningOnStart: true });
        const makeSnapshot = (overrides: Partial<VisionStatusSnapshot>): VisionStatusSnapshot => ({
          state: "running",
          handMode: "two_hand",
          muted: false,
          gameGuardPaused: false,
          gameGuardReason: null,
          clutchActive: false,
          faceGuardSuppressed: false,
          pinchFrozen: false,
          activeGesture: "none",
          handCount: 1,
          fps: 60,
          cameraAvailable: true,
          mediapipeAvailable: true,
          sidecarConnected: true,
          osControlEnabled: false,
          autoGameGuard: true,
          venvPath: null,
          pointer: { x: 0.5, y: 0.5, frozen: false },
          lastError: null,
          lastEventAtMs: null,
          updatedAtMs: 1_700_000_000_000,
          ...overrides,
        });

        yield* Effect.gen(function* () {
          const vision = yield* LunaxVisionService.LunaxVisionService;
          yield* vision.start;

          // Mute -> sidecar acks muted -> unmute -> in-flight stale muted status MUST NOT re-latch!
          yield* vision.setMuted(true);
          yield* mock.emitLine(
            JSON.stringify({
              type: "status",
              snapshot: makeSnapshot({ state: "muted", muted: true, fps: 42 }),
            }),
          );
          expect((yield* vision.getStatus).muted).toBe(true);

          yield* vision.setMuted(false);
          expect((yield* vision.getStatus).muted).toBe(false);
          expect((yield* vision.getStatus).state).toBe("running");

          // Stale in-flight sidecar status emitted prior to processing unmute.
          yield* mock.emitLine(
            JSON.stringify({
              type: "status",
              snapshot: makeSnapshot({ state: "muted", muted: true, fps: 48 }),
            }),
          );
          const afterStaleMute = yield* vision.getStatus;
          expect(afterStaleMute.muted).toBe(false);
          expect(afterStaleMute.state).toBe("running");
          expect(afterStaleMute.fps).toBe(48);

          // Sidecar catches up with unmuted status -> clears pending ack.
          yield* mock.emitLine(
            JSON.stringify({
              type: "status",
              snapshot: makeSnapshot({ state: "running", muted: false, fps: 59 }),
            }),
          );
          expect((yield* vision.getStatus).muted).toBe(false);

          // Sidecar can still independently set and later clear mute cleanly.
          yield* mock.emitLine(
            JSON.stringify({
              type: "status",
              snapshot: makeSnapshot({ state: "muted", muted: true }),
            }),
          );
          expect((yield* vision.getStatus).muted).toBe(true);
          expect((yield* vision.getStatus).state).toBe("muted");

          yield* mock.emitLine(
            JSON.stringify({
              type: "status",
              snapshot: makeSnapshot({ state: "running", muted: false }),
            }),
          );
          expect((yield* vision.getStatus).muted).toBe(false);
          expect((yield* vision.getStatus).state).toBe("running");

          // Same reconciliation check for GameGuard pause/unpause & reason clearing.
          yield* vision.setGameGuardPaused(true, "valorant.exe");
          yield* mock.emitLine(
            JSON.stringify({
              type: "status",
              snapshot: makeSnapshot({
                state: "paused_game_guard",
                gameGuardPaused: true,
                gameGuardReason: "valorant.exe",
              }),
            }),
          );
          expect((yield* vision.getStatus).gameGuardPaused).toBe(true);
          expect((yield* vision.getStatus).gameGuardReason).toBe("valorant.exe");

          yield* vision.setGameGuardPaused(false);
          // In-flight stale paused status MUST NOT re-latch pause or sticky reason!
          yield* mock.emitLine(
            JSON.stringify({
              type: "status",
              snapshot: makeSnapshot({
                state: "paused_game_guard",
                gameGuardPaused: true,
                gameGuardReason: "valorant.exe",
                fps: 52,
              }),
            }),
          );
          const afterStaleGuard = yield* vision.getStatus;
          expect(afterStaleGuard.gameGuardPaused).toBe(false);
          expect(afterStaleGuard.gameGuardReason).toBeNull();
          expect(afterStaleGuard.state).toBe("running");
          expect(afterStaleGuard.fps).toBe(52);

          // Sidecar acks unpaused, then autonomously toggles GameGuard on and off.
          yield* mock.emitLine(
            JSON.stringify({
              type: "status",
              snapshot: makeSnapshot({
                state: "running",
                gameGuardPaused: false,
                gameGuardReason: null,
              }),
            }),
          );
          yield* mock.emitLine(
            JSON.stringify({
              type: "status",
              snapshot: makeSnapshot({
                state: "paused_game_guard",
                gameGuardPaused: true,
                gameGuardReason: "cs2.exe",
              }),
            }),
          );
          expect((yield* vision.getStatus).gameGuardPaused).toBe(true);
          expect((yield* vision.getStatus).gameGuardReason).toBe("cs2.exe");

          yield* mock.emitLine(
            JSON.stringify({
              type: "status",
              snapshot: makeSnapshot({
                state: "running",
                gameGuardPaused: false,
                gameGuardReason: null,
              }),
            }),
          );
          const afterSidecarClear = yield* vision.getStatus;
          expect(afterSidecarClear.gameGuardPaused).toBe(false);
          expect(afterSidecarClear.gameGuardReason).toBeNull();
          expect(afterSidecarClear.state).toBe("running");
        }).pipe(Effect.provide(makeVisionTestLayer({ sidecarLauncher: mock.launcher })));
      }),
  );

  it.effect("syncs pre-existing muted and game-guard state to sidecar on start", () =>
    Effect.gen(function* () {
      const mock = yield* makeMockSidecar({ autoEmitRunningOnStart: true });
      yield* Effect.gen(function* () {
        const vision = yield* LunaxVisionService.LunaxVisionService;
        yield* vision.setMuted(true);
        yield* vision.setGameGuardPaused(true, "cs2.exe");

        const started = yield* vision.start;
        expect(started.muted).toBe(true);
        expect(started.gameGuardPaused).toBe(true);
        expect(started.gameGuardReason).toBe("cs2.exe");
        expect(started.state).toBe("muted");
      }).pipe(Effect.provide(makeVisionTestLayer({ sidecarLauncher: mock.launcher })));

      const sent = yield* Ref.get(mock.commands);
      expect(sent).toEqual([
        expect.objectContaining({ type: "start" }),
        { type: "mute", muted: true },
        { type: "game_guard", active: true, reason: "cs2.exe" },
      ]);
    }),
  );

  it.effect("drains child stderr stream in default sidecar launcher to prevent pipe deadlock", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const tempDir = yield* fs.makeTempDirectoryScoped({ prefix: "lunax-vision-stderr-" });
      const fakeBinary = path.join(tempDir, "lunax-vision.exe");
      yield* fs.writeFileString(fakeBinary, "");
      const spawnedCommands = yield* Ref.make<ReadonlyArray<unknown>>([]);

      const stderrChunksDrained = yield* Ref.make(0);
      const stderrDone = yield* Deferred.make<void>();
      const stdoutDone = yield* Deferred.make<void>();
      const exitDeferred = yield* Deferred.make<ChildProcessSpawner.ExitCode>();

      const runningSnapshot: VisionStatusSnapshot = {
        state: "running",
        handMode: "two_hand",
        muted: false,
        gameGuardPaused: false,
        gameGuardReason: null,
        clutchActive: false,
        faceGuardSuppressed: false,
        pinchFrozen: false,
        activeGesture: "none",
        handCount: 1,
        fps: 60,
        cameraAvailable: true,
        mediapipeAvailable: true,
        sidecarConnected: true,
        osControlEnabled: false,
        autoGameGuard: true,
        venvPath: null,
        pointer: null,
        lastError: null,
        lastEventAtMs: null,
        updatedAtMs: 1_700_000_000_000,
      };
      const statusPayload = `${JSON.stringify({ type: "status", snapshot: runningSnapshot })}\n`;
      const encoder = new TextEncoder();

      const stderrChunks = Array.from({ length: 16 }, (_, idx) =>
        encoder.encode(`INFO: MediaPipe diagnostic line ${idx} ${"x".repeat(512)}\n`),
      );

      const mockSpawner = ChildProcessSpawner.make((command) =>
        Ref.update(spawnedCommands, (list) => [...list, command]).pipe(
          Effect.as(
            ChildProcessSpawner.makeHandle({
              pid: ChildProcessSpawner.ProcessId(4242),
              exitCode: Deferred.await(exitDeferred),
              isRunning: Effect.succeed(true),
              kill: () =>
                Deferred.succeed(exitDeferred, ChildProcessSpawner.ExitCode(1)).pipe(Effect.asVoid),
              unref: Effect.succeed(Effect.void),
              stdin: Sink.drain,
              stdout: Stream.make(encoder.encode(statusPayload)).pipe(
                Stream.ensuring(Deferred.succeed(stdoutDone, undefined).pipe(Effect.asVoid)),
              ),
              stderr: Stream.fromIterable(stderrChunks).pipe(
                Stream.tap(() => Ref.update(stderrChunksDrained, (n) => n + 1)),
                Stream.ensuring(Deferred.succeed(stderrDone, undefined).pipe(Effect.asVoid)),
              ),
              all: Stream.empty,
              getInputFd: () => Sink.drain,
              getOutputFd: () => Stream.empty,
            }),
          ),
        ),
      );

      const testLayer = LunaxVisionService.layerWithOptions({
        binaryPath: fakeBinary,
      }).pipe(
        Layer.provideMerge(
          Layer.fresh(ServerConfig.layerTest(tempDir, { prefix: "lunax-vision-stderr-state-" })),
        ),
        Layer.provide(Layer.succeed(ChildProcessSpawner.ChildProcessSpawner, mockSpawner)),
      );

      yield* Effect.gen(function* () {
        const vision = yield* LunaxVisionService.LunaxVisionService;
        yield* vision.start;
        yield* Deferred.await(stderrDone);
        yield* Deferred.await(stdoutDone);
        expect(yield* Ref.get(stderrChunksDrained)).toBe(stderrChunks.length);
        // The native exe is spawned directly (no Python interpreter) with daemon args.
        const [spawned] = yield* Ref.get(spawnedCommands);
        expect(spawned).toMatchObject({
          command: fakeBinary,
          args: ["--camera-index", "0"],
        });

        const stopped = yield* vision.stop;
        // Resolve child exit with non-zero after intentional stop; status must remain "stopped".
        yield* Deferred.succeed(exitDeferred, ChildProcessSpawner.ExitCode(1)).pipe(Effect.ignore);
        expect(stopped.state).toBe("stopped");
        expect((yield* vision.getStatus).state).toBe("stopped");
      }).pipe(Effect.provide(testLayer));
    }),
  );

  it.effect(
    "resolves the native lunax-vision binary from explicit, env, cwd, resources and dist",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const root = yield* fs.makeTempDirectoryScoped({ prefix: "lunax-vision-paths-" });
        const emptyCwd = path.join(root, "empty-cwd");
        yield* fs.makeDirectory(emptyCwd, { recursive: true });
        const touch = (file: string) =>
          fs
            .makeDirectory(path.dirname(file), { recursive: true })
            .pipe(Effect.andThen(fs.writeFileString(file, "")));
        const resolveWith = (
          cwd: string,
          options: LunaxVisionService.ResolveVisionBinaryPathOptions | string,
          env: Record<string, string> = {},
          platform: NodeJS.Platform = "win32",
        ) =>
          LunaxVisionService.resolveVisionBinaryPath(cwd, options).pipe(
            Effect.provideService(HostProcess.Environment, env),
            Effect.provideService(HostProcess.Platform, platform),
          );

        // Nothing on disk -> undefined (honest "not found").
        expect(yield* resolveWith(emptyCwd, { moduleDir: null })).toBeUndefined();

        // 1) Explicit path wins.
        const explicitExe = path.join(root, "explicit", "lunax-vision.exe");
        yield* touch(explicitExe);
        expect(yield* resolveWith(emptyCwd, explicitExe)).toBe(explicitExe);

        // 2) LUNAX_VISION_BINARY_PATH / LUNAX_VISION_BINARY.
        const envExe = path.join(root, "custom", "lunax-vision.exe");
        yield* touch(envExe);
        expect(
          yield* resolveWith(emptyCwd, { moduleDir: null }, { LUNAX_VISION_BINARY: envExe }),
        ).toBe(envExe);
        const envPathExe = path.join(root, "custom-path", "lunax-vision.exe");
        yield* touch(envPathExe);
        expect(
          yield* resolveWith(
            emptyCwd,
            { moduleDir: null },
            { LUNAX_VISION_BINARY_PATH: envPathExe },
          ),
        ).toBe(envPathExe);

        // 2b) resourceMonitorPath sibling (../lunax-vision/lunax-vision.exe).
        const pkgResDir = path.join(root, "pkg-resources");
        const pkgMonitorExe = path.join(pkgResDir, "resource-monitor", "t3-resource-monitor.exe");
        const pkgVisionExe = path.join(pkgResDir, "lunax-vision", "lunax-vision.exe");
        yield* touch(pkgMonitorExe);
        yield* touch(pkgVisionExe);
        expect(
          yield* resolveWith(emptyCwd, {
            resourceMonitorPath: pkgMonitorExe,
            moduleDir: null,
          }),
        ).toBe(pkgVisionExe);

        // 3) Repo cargo target under cwd (msvc triple preferred over host target dir).
        const repo = path.join(root, "repo");
        const hostTargetExe = path.join(
          repo,
          "native",
          "lunax-vision",
          "target",
          "release",
          "lunax-vision.exe",
        );
        yield* touch(hostTargetExe);
        expect(yield* resolveWith(repo, { moduleDir: null })).toBe(hostTargetExe);
        const msvcExe = path.join(
          repo,
          "native",
          "lunax-vision",
          "target",
          "x86_64-pc-windows-msvc",
          "release",
          "lunax-vision.exe",
        );
        yield* touch(msvcExe);
        expect(yield* resolveWith(repo, { moduleDir: null })).toBe(msvcExe);

        // 4) Packaged Electron resourcesPath/lunax-vision/lunax-vision.exe.
        const resourcesDir = path.join(root, "resources");
        const resourcesExe = path.join(resourcesDir, "lunax-vision", "lunax-vision.exe");
        yield* touch(resourcesExe);
        expect(yield* resolveWith(emptyCwd, { resourcesPath: resourcesDir, moduleDir: null })).toBe(
          resourcesExe,
        );

        // 5) Dist bundle layout (apps/server/dist -> ../../../native/lunax-vision/target/...).
        const distRepoRoot = path.join(root, "dist-repo");
        const distModuleDir = path.join(distRepoRoot, "apps", "server", "dist");
        const distExe = path.join(
          distRepoRoot,
          "native",
          "lunax-vision",
          "target",
          "x86_64-pc-windows-msvc",
          "release",
          "lunax-vision.exe",
        );
        yield* fs.makeDirectory(distModuleDir, { recursive: true });
        yield* touch(distExe);
        expect(yield* resolveWith(emptyCwd, { moduleDir: distModuleDir })).toBe(distExe);

        // 6) Non-Windows hosts look for the extension-less binary name.
        const linuxExe = path.join(
          repo,
          "native",
          "lunax-vision",
          "target",
          "release",
          "lunax-vision",
        );
        yield* touch(linuxExe);
        expect(yield* resolveWith(repo, { moduleDir: null }, {}, "linux")).toBe(linuxExe);

        expect(LunaxVisionService.visionDaemonArgs(2)).toEqual(["--camera-index", "2"]);
        expect(LunaxVisionService.visionProbeArgs(2)).toEqual(["--probe", "--camera-index", "2"]);
      }),
  );

  it.effect(
    "updates osControlEnabled, autoGameGuard, venvPath, and serves /api/lunax/vision/game-guard",
    () =>
      Effect.gen(function* () {
        const mock = yield* makeMockSidecar({ autoEmitRunningOnStart: true });
        const appLayer = layerLunaxVisionRoutes.pipe(
          Layer.provide(makeVisionTestLayer({ sidecarLauncher: mock.launcher })),
          Layer.provide(NodeServices.layer),
        );
        const { handler, dispose } = HttpRouter.toWebHandler(appLayer, { disableLogger: true });

        try {
          const initStatusRes = yield* Effect.promise(() =>
            handler(new Request("http://localhost/api/lunax/vision/status")),
          );
          const initStatus = (yield* Effect.promise(() =>
            initStatusRes.json(),
          )) as VisionStatusSnapshot;
          expect(initStatus.osControlEnabled).toBe(false);
          expect(initStatus.autoGameGuard).toBe(true);

          const cfgRes = yield* Effect.promise(() =>
            handler(
              new Request("http://localhost/api/lunax/vision/config", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ osControlEnabled: true, autoGameGuard: false }),
              }),
            ),
          );
          expect(cfgRes.status).toBe(200);
          const updatedCfg = (yield* Effect.promise(() => cfgRes.json())) as VisionConfig;
          expect(updatedCfg.osControlEnabled).toBe(true);
          expect(updatedCfg.autoGameGuard).toBe(false);

          const statusAfterCfgRes = yield* Effect.promise(() =>
            handler(new Request("http://localhost/api/lunax/vision/status")),
          );
          const statusAfterCfg = (yield* Effect.promise(() =>
            statusAfterCfgRes.json(),
          )) as VisionStatusSnapshot;
          expect(statusAfterCfg.osControlEnabled).toBe(true);
          expect(statusAfterCfg.autoGameGuard).toBe(false);

          const startRes = yield* Effect.promise(() =>
            handler(new Request("http://localhost/api/lunax/vision/start", { method: "POST" })),
          );
          expect(startRes.status).toBe(200);
          const startedStatus = (yield* Effect.promise(() =>
            startRes.json(),
          )) as VisionStatusSnapshot;
          expect(startedStatus.state).toBe("running");

          const guardOnRes = yield* Effect.promise(() =>
            handler(
              new Request("http://localhost/api/lunax/vision/game-guard", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ paused: true, reason: "process:obs64.exe" }),
              }),
            ),
          );
          expect(guardOnRes.status).toBe(200);
          const guardOn = (yield* Effect.promise(() => guardOnRes.json())) as VisionStatusSnapshot;
          expect(guardOn.state).toBe("paused_game_guard");
          expect(guardOn.gameGuardPaused).toBe(true);
          expect(guardOn.gameGuardReason).toBe("process:obs64.exe");

          const guardOffRes = yield* Effect.promise(() =>
            handler(
              new Request("http://localhost/api/lunax/vision/game-guard", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ paused: false }),
              }),
            ),
          );
          expect(guardOffRes.status).toBe(200);
          const guardOff = (yield* Effect.promise(() =>
            guardOffRes.json(),
          )) as VisionStatusSnapshot;
          expect(guardOff.state).toBe("running");
          expect(guardOff.gameGuardPaused).toBe(false);
          expect(guardOff.gameGuardReason).toBeNull();
        } finally {
          yield* Effect.promise(() => dispose());
        }
      }),
  );

  it.effect(
    "validates config/gestures HTTP payloads and ignores prefix-colliding paths outside /api/lunax/vision",
    () =>
      Effect.gen(function* () {
        const visionLayer = makeVisionTestLayer();

        // Prefix collision check: /api/lunax/visionary must return Option.none().
        yield* Effect.gen(function* () {
          const req = HttpServerRequest.fromWeb(
            new Request("http://localhost/api/lunax/visionary"),
          );
          const res = yield* handleLunaxVisionHttpRequest(req, "/api/lunax/visionary");
          expect(Option.isNone(res)).toBe(true);
        }).pipe(Effect.provide(visionLayer));

        const appLayer = layerLunaxVisionRoutes.pipe(
          Layer.provide(visionLayer),
          Layer.provide(NodeServices.layer),
        );
        const { handler, dispose } = HttpRouter.toWebHandler(appLayer, { disableLogger: true });
        try {
          const badConfigRes = yield* Effect.promise(() =>
            handler(
              new Request("http://localhost/api/lunax/vision/config", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ cameraIndex: -1, targetFps: 0 }),
              }),
            ),
          );
          expect(badConfigRes.status).toBe(400);

          const badGesturesRes = yield* Effect.promise(() =>
            handler(
              new Request("http://localhost/api/lunax/vision/gestures", {
                method: "PUT",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({
                  bindings: DEFAULT_LUNAX_GESTURE_BINDINGS.map((b, idx) =>
                    idx === 0 ? { ...b, cooldownMs: -5 } : b,
                  ),
                }),
              }),
            ),
          );
          expect(badGesturesRes.status).toBe(400);
        } finally {
          yield* Effect.promise(() => dispose());
        }
      }),
  );

  it.effect(
    "propagates faceBox, tracks Desk Presence FSM (unknown -> present -> away_grace -> absent), and fires onAutoLock only when autoLockOnDeparture is true",
    () =>
      Effect.gen(function* () {
        const mock = yield* makeMockSidecar();
        const autoLockCalls = yield* Ref.make(0);
        const makeSnapshot = (overrides: Partial<VisionStatusSnapshot>): VisionStatusSnapshot => ({
          state: "running",
          handMode: "two_hand",
          muted: false,
          gameGuardPaused: false,
          gameGuardReason: null,
          clutchActive: false,
          faceGuardSuppressed: false,
          pinchFrozen: false,
          activeGesture: "none",
          handCount: 0,
          fps: 60,
          cameraAvailable: true,
          mediapipeAvailable: true,
          sidecarConnected: true,
          osControlEnabled: false,
          autoGameGuard: true,
          venvPath: null,
          pointer: null,
          faceBox: null,
          lastError: null,
          lastEventAtMs: null,
          updatedAtMs: 1_000,
          ...overrides,
        });

        yield* Effect.gen(function* () {
          const vision = yield* LunaxVisionService.LunaxVisionService;
          const initialConfig = yield* vision.getConfig;
          expect(initialConfig.autoLockOnDeparture).toBe(false);

          yield* vision.start;
          expect((yield* vision.getStatus).presenceState).toBe("unknown");

          // Empty frame before anyone is ever seen remains "unknown".
          yield* mock.emitLine(
            JSON.stringify({
              type: "status",
              snapshot: makeSnapshot({ handCount: 0, faceBox: null, updatedAtMs: 1_000 }),
            }),
          );
          expect((yield* vision.getStatus).presenceState).toBe("unknown");

          // Face detected -> transitions to "present" and exposes faceBox.
          const detectedFace = { x1: 0.35, y1: 0.2, x2: 0.65, y2: 0.55 };
          yield* mock.emitLine(
            JSON.stringify({
              type: "status",
              snapshot: makeSnapshot({
                handCount: 0,
                faceBox: detectedFace,
                updatedAtMs: 10_000,
              }),
            }),
          );
          const presentStatus = yield* vision.getStatus;
          expect(presentStatus.presenceState).toBe("present");
          expect(presentStatus.faceBox).toEqual(detectedFace);

          // 20s empty (< 30s) -> stays "present".
          yield* mock.emitLine(
            JSON.stringify({
              type: "status",
              snapshot: makeSnapshot({ handCount: 0, faceBox: null, updatedAtMs: 30_000 }),
            }),
          );
          expect((yield* vision.getStatus).presenceState).toBe("present");

          // 35s empty (>= 30s, < 90s) -> transitions to "away_grace".
          yield* mock.emitLine(
            JSON.stringify({
              type: "status",
              snapshot: makeSnapshot({ handCount: 0, faceBox: null, updatedAtMs: 45_000 }),
            }),
          );
          expect((yield* vision.getStatus).presenceState).toBe("away_grace");

          // 95s empty (>= 90s) with autoLockOnDeparture=false -> transitions to "absent", does NOT auto-lock.
          yield* mock.emitLine(
            JSON.stringify({
              type: "status",
              snapshot: makeSnapshot({ handCount: 0, faceBox: null, updatedAtMs: 105_000 }),
            }),
          );
          expect((yield* vision.getStatus).presenceState).toBe("absent");
          expect(yield* Ref.get(autoLockCalls)).toBe(0);

          // User returns (hand detected) -> back to "present".
          yield* mock.emitLine(
            JSON.stringify({
              type: "status",
              snapshot: makeSnapshot({ handCount: 1, faceBox: null, updatedAtMs: 110_000 }),
            }),
          );
          expect((yield* vision.getStatus).presenceState).toBe("present");

          // Enable 1-click autoLockOnDeparture.
          const updatedCfg = yield* vision.updateConfig({ autoLockOnDeparture: true });
          expect(updatedCfg.autoLockOnDeparture).toBe(true);

          // User leaves again for 90s+ -> transitions to "absent" and invokes onAutoLock ONCE.
          yield* mock.emitLine(
            JSON.stringify({
              type: "status",
              snapshot: makeSnapshot({ handCount: 0, faceBox: null, updatedAtMs: 205_000 }),
            }),
          );
          expect((yield* vision.getStatus).presenceState).toBe("absent");
          expect(yield* Ref.get(autoLockCalls)).toBe(1);

          // Subsequent absent frames must NOT re-trigger onAutoLock.
          yield* mock.emitLine(
            JSON.stringify({
              type: "status",
              snapshot: makeSnapshot({ handCount: 0, faceBox: null, updatedAtMs: 250_000 }),
            }),
          );
          expect(yield* Ref.get(autoLockCalls)).toBe(1);
        }).pipe(
          Effect.provide(
            makeVisionTestLayer({
              sidecarLauncher: mock.launcher,
              onAutoLock: () => Ref.update(autoLockCalls, (n) => n + 1),
            }),
          ),
        );
      }),
  );

  it.effect(
    "captures clean snapshots from active sidecar, one-shot CLI when stopped, and blocks when muted",
    () =>
      Effect.gen(function* () {
        const mock = yield* makeMockSidecar({
          autoEmitRunningOnStart: true,
          autoRespondSnapshot: true,
        });
        const appLayer = layerLunaxVisionRoutes.pipe(
          Layer.provide(makeVisionTestLayer({ sidecarLauncher: mock.launcher })),
          Layer.provide(NodeServices.layer),
        );
        const { handler, dispose } = HttpRouter.toWebHandler(appLayer, { disableLogger: true });

        try {
          // 1) Snapshot while stopped uses fallback / one-shot capture.
          const stoppedSnapRes = yield* Effect.promise(() =>
            handler(
              new Request("http://localhost/api/lunax/vision/snapshot", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ maxWidth: 640, quality: 85 }),
              }),
            ),
          );
          expect(stoppedSnapRes.status).toBe(200);
          const stoppedSnapJson = (yield* Effect.promise(() => stoppedSnapRes.json())) as {
            ok: boolean;
            jpegBase64: string;
            frameDataUrl: string;
            width: number;
            height: number;
          };
          expect(stoppedSnapJson.ok).toBe(true);
          expect(stoppedSnapJson.jpegBase64).toBe("CLEAN_JPEG_B64");
          expect(stoppedSnapJson.frameDataUrl).toBe("data:image/jpeg;base64,CLEAN_JPEG_B64");
          expect(stoppedSnapJson.width).toBe(640);

          // 2) Snapshot while running correlates via Deferred id on active sidecar.
          yield* Effect.promise(() =>
            handler(new Request("http://localhost/api/lunax/vision/start", { method: "POST" })),
          );
          const activeSnapRes = yield* Effect.promise(() =>
            handler(
              new Request("http://localhost/api/lunax/vision/snapshot", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ maxWidth: 960, quality: 90 }),
              }),
            ),
          );
          expect(activeSnapRes.status).toBe(200);
          const activeSnapJson = (yield* Effect.promise(() => activeSnapRes.json())) as {
            ok: boolean;
            width: number;
          };
          expect(activeSnapJson.ok).toBe(true);
          expect(activeSnapJson.width).toBe(960);

          // 3) Snapshot while privacy-muted returns 409 vision_muted.
          yield* Effect.promise(() =>
            handler(
              new Request("http://localhost/api/lunax/vision/mute", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ muted: true }),
              }),
            ),
          );
          const mutedSnapRes = yield* Effect.promise(() =>
            handler(new Request("http://localhost/api/lunax/vision/snapshot", { method: "POST" })),
          );
          expect(mutedSnapRes.status).toBe(409);
          const mutedSnapErr = (yield* Effect.promise(() => mutedSnapRes.json())) as {
            error: string;
          };
          expect(mutedSnapErr.error).toBe("vision_muted");
        } finally {
          yield* Effect.promise(() => dispose());
        }
      }),
  );
});

// The HTTP router web handler runs on its own live-clock runtime, so frame freshness needs live time.
it.live("serves /api/lunax/vision/frame while active and clears frame on mute or stop", () =>
  Effect.gen(function* () {
    const mock = yield* makeMockSidecar({ autoEmitRunningOnStart: true });
    const visionLayer = makeVisionTestLayer({ sidecarLauncher: mock.launcher });
    const appLayer = layerLunaxVisionRoutes.pipe(
      Layer.provide(visionLayer),
      Layer.provide(NodeServices.layer),
    );
    const { handler, dispose } = HttpRouter.toWebHandler(appLayer, { disableLogger: true });
    try {
      const startRes = yield* Effect.promise(() =>
        handler(new Request("http://localhost/api/lunax/vision/start", { method: "POST" })),
      );
      expect(startRes.status).toBe(200);

      yield* mock.emitLine(
        JSON.stringify({
          type: "frame",
          jpegBase64: "AAAA",
          width: 480,
          height: 360,
          timestampMs: 1_700_000_000_000,
        }),
      );

      const frameRes = yield* Effect.promise(() =>
        handler(new Request("http://localhost/api/lunax/vision/frame")),
      );
      expect(frameRes.status).toBe(200);
      const frameJson = (yield* Effect.promise(() => frameRes.json())) as {
        available: boolean;
        frameDataUrl: string | null;
        width: number | null;
        height: number | null;
      };
      expect(frameJson.available).toBe(true);
      expect(frameJson.frameDataUrl).toBe("data:image/jpeg;base64,AAAA");
      expect(frameJson.width).toBe(480);
      expect(frameJson.height).toBe(360);

      yield* Effect.promise(() =>
        handler(
          new Request("http://localhost/api/lunax/vision/mute", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ muted: true }),
          }),
        ),
      );
      const mutedFrameRes = yield* Effect.promise(() =>
        handler(new Request("http://localhost/api/lunax/vision/frame")),
      );
      const mutedJson = (yield* Effect.promise(() => mutedFrameRes.json())) as {
        available: boolean;
        frameDataUrl: string | null;
      };
      expect(mutedJson.available).toBe(false);
      expect(mutedJson.frameDataUrl).toBeNull();
    } finally {
      yield* Effect.promise(() => dispose());
    }
  }).pipe(Effect.provide(NodeServices.layer)),
);

// Real-exe integration tests spawn the native binary, so they need live time.
it.live("real lunax-vision exe: --probe reports honest JSON without touching the camera", () =>
  Effect.gen(function* () {
    const binaryPath = yield* LunaxVisionService.resolveVisionBinaryPath(process.cwd());
    if (binaryPath === undefined) {
      yield* Effect.logWarning("lunax-vision binary not built; skipping real-exe probe test.");
      return;
    }
    const probe = yield* LunaxVisionService.probeVisionBinary(binaryPath, 0, ["--no-camera-check"]);
    expect(probe.cameraIndex).toBe(0);
    expect(probe.cameraAvailable).toBe(false);
    expect(probe.ready).toBe(false);
    expect(probe.venvPath).toBeNull();
    expect(typeof probe.mediapipeAvailable).toBe("boolean");
    // Honesty: when the tracker/capture stack is not usable there must be an error message.
    if (!probe.cv2Available || !probe.mediapipeAvailable) {
      expect(probe.error).toEqual(expect.any(String));
    } else {
      expect(probe.error).toBeNull();
    }
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.live(
  "real lunax-vision exe: daemon start reports honest error with zero FPS when the camera is disabled",
  () =>
    Effect.gen(function* () {
      const binaryPath = yield* LunaxVisionService.resolveVisionBinaryPath(process.cwd());
      if (binaryPath === undefined) {
        yield* Effect.logWarning("lunax-vision binary not built; skipping real-exe daemon test.");
        return;
      }
      const fs = yield* FileSystem.FileSystem;
      const tempDir = yield* fs.makeTempDirectoryScoped({ prefix: "lunax-vision-real-exe-" });
      // Disable the camera in the child so the test is deterministic on any machine.
      const testLayer = LunaxVisionService.layerWithOptions({
        binaryPath,
        binaryEnv: { LUNAX_VISION_DISABLE_CAMERA: "1" },
      }).pipe(
        Layer.provideMerge(
          Layer.fresh(ServerConfig.layerTest(tempDir, { prefix: "lunax-vision-real-exe-state-" })),
        ),
      );

      yield* Effect.gen(function* () {
        const vision = yield* LunaxVisionService.LunaxVisionService;
        // Subscribe before starting so the sidecar's error status cannot be missed.
        const events = yield* vision.subscribeEvents;
        yield* vision.start;
        const erroredEvent = yield* events.pipe(
          Stream.filter((event) => event.type === "status" && event.snapshot.state === "error"),
          Stream.runHead,
          Effect.timeout("20 seconds"),
        );
        assert(Option.isSome(erroredEvent) && erroredEvent.value.type === "status");
        const errored = erroredEvent.value.snapshot;
        expect(errored.state).toBe("error");
        expect(errored.fps).toBe(0);
        expect(errored.handCount).toBe(0);
        expect(errored.cameraAvailable).toBe(false);
        expect(errored.lastError).toContain("LUNAX_VISION_DISABLE_CAMERA=1");

        const stopped = yield* vision.stop;
        expect(stopped.state).toBe("stopped");
        expect(stopped.fps).toBe(0);
      }).pipe(Effect.provide(testLayer));
    }).pipe(Effect.provide(NodeServices.layer)),
);
