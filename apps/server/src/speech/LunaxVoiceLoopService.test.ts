import { it as effectIt } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";
import * as HttpServerRequest from "effect/http/HttpServerRequest";
import { describe, expect, it, vi } from "vite-plus/test";

import {
  buildVoiceTtsSpawnCommand,
  LUNAX_VOICE_WAKE_HOTKEY,
  LunaxVoiceLoopService,
  makeLunaxVoiceLoopService,
  type NormalizedSpeakOptions,
  type VoiceTtsEngine,
  type VoiceTtsLauncher,
  type VoiceTtsProcessHandle,
} from "./LunaxVoiceLoopService.ts";
import {
  handleLunaxVoiceLoopHttpRequest,
  LUNAX_VOICE_INTERRUPT_PATH,
  LUNAX_VOICE_LOOP_STATUS_PATH,
  LUNAX_VOICE_SPEAK_PATH,
} from "./voiceLoopHttpRoutes.ts";

interface ControlledHandle {
  readonly engine: Exclude<VoiceTtsEngine, "none">;
  readonly options: NormalizedSpeakOptions;
  readonly handle: VoiceTtsProcessHandle;
  readonly killSpy: ReturnType<typeof vi.fn>;
  readonly resolveDone: (result: {
    readonly exitCode: number | null;
    readonly stderr: string;
  }) => void;
}

function makeFakeLauncher(
  engine: VoiceTtsEngine = "windows-sapi",
  platform: NodeJS.Platform = "win32",
) {
  const spawned: ControlledHandle[] = [];
  const launcher: VoiceTtsLauncher = {
    platform,
    detectEngine: () => engine,
    spawnTts: (selectedEngine, options) => {
      const deferred = Promise.withResolvers<{
        readonly exitCode: number | null;
        readonly stderr: string;
      }>();
      const killSpy = vi.fn(() => {
        deferred.resolve({ exitCode: 0, stderr: "" });
      });
      const handle: VoiceTtsProcessHandle = {
        done: deferred.promise,
        kill: killSpy,
      };
      spawned.push({
        engine: selectedEngine,
        options,
        handle,
        killSpy,
        resolveDone: deferred.resolve,
      });
      return handle;
    },
  };
  return { launcher, spawned };
}

function makeFakeRequest(
  method: string,
  url: string,
  body = "",
): HttpServerRequest.HttpServerRequest {
  return HttpServerRequest.fromWeb(
    new Request(url, {
      method,
      ...(method !== "GET" && method !== "HEAD"
        ? { body, headers: { "content-type": "application/json" } }
        : {}),
    }),
  );
}

describe("buildVoiceTtsSpawnCommand", () => {
  it("passes Windows SAPI text and options strictly via env vars with zero shell interpolation", () => {
    const spec = buildVoiceTtsSpawnCommand("windows-sapi", {
      text: "Merhaba $(whoami); 'test' \"quote\"",
      voice: "Microsoft Tolga",
      rate: 2,
      volume: 85,
      interruptExisting: true,
    });
    expect(spec.command).toBe("powershell.exe");
    expect(spec.args).toContain("-NoProfile");
    expect(spec.args).toContain("-NonInteractive");
    expect(spec.env).toEqual({
      LUNAX_TTS_TEXT: "Merhaba $(whoami); 'test' \"quote\"",
      LUNAX_TTS_VOICE: "Microsoft Tolga",
      LUNAX_TTS_RATE: "2",
      LUNAX_TTS_VOLUME: "85",
    });
    expect(spec.args.join(" ")).not.toContain("whoami");
  });

  it("maps macOS say and Linux espeak-ng options cleanly", () => {
    const mac = buildVoiceTtsSpawnCommand("macos-say", {
      text: "Hello Lunax",
      voice: "Yelda",
      rate: 1,
      volume: 100,
      interruptExisting: true,
    });
    expect(mac.command).toBe("say");
    expect(mac.args).toEqual(["-r", "200", "-v", "Yelda", "--", "Hello Lunax"]);

    const linux = buildVoiceTtsSpawnCommand("linux-espeak-ng", {
      text: "Hello Linux",
      voice: null,
      rate: 0,
      volume: 50,
      interruptExisting: true,
    });
    expect(linux.command).toBe("espeak-ng");
    expect(linux.args).toEqual(["-s", "175", "-a", "100", "--", "Hello Linux"]);
  });
});

describe("LunaxVoiceLoopService & HTTP routes", () => {
  effectIt.effect(
    "reports readiness, speaks locally, and supports instant barge-in interrupt",
    () =>
      Effect.scoped(
        Effect.gen(function* () {
          const { launcher, spawned } = makeFakeLauncher("windows-sapi", "win32");
          let idCounter = 0;
          const service = yield* makeLunaxVoiceLoopService({
            launcher,
            nextId: () => `utt-${++idCounter}`,
            nowIso: () => "2026-11-25T10:00:00.000Z",
          });

          const initial = yield* service.getStatus;
          expect(initial.state).toBe("idle");
          expect(initial.ttsAvailable).toBe(true);
          expect(initial.ttsEngine).toBe("windows-sapi");
          expect(initial.hotkey).toBe(LUNAX_VOICE_WAKE_HOTKEY);

          const spoken = yield* service.speak({ text: "Lunax dinliyor", rate: 1, volume: 90 });
          expect(spoken.utteranceId).toBe("utt-1");
          expect(spoken.interruptedPrevious).toBe(false);
          expect(spoken.snapshot.state).toBe("speaking");
          expect(spoken.snapshot.activeUtteranceId).toBe("utt-1");
          expect(spawned).toHaveLength(1);

          // Instant barge-in kills the active TTS process immediately.
          const interrupted = yield* service.interrupt("user-speech-detected");
          expect(interrupted.interrupted).toBe(true);
          expect(interrupted.previousUtteranceId).toBe("utt-1");
          expect(interrupted.reason).toBe("user-speech-detected");
          expect(interrupted.snapshot.state).toBe("idle");
          expect(interrupted.snapshot.interruptedCount).toBe(1);
          expect(spawned[0]!.killSpy).toHaveBeenCalledTimes(1);

          // Interrupting while idle is a safe no-op.
          const idleInterrupt = yield* service.interrupt("hotkey");
          expect(idleInterrupt.interrupted).toBe(false);
          expect(idleInterrupt.previousUtteranceId).toBeNull();
        }),
      ),
  );

  effectIt.effect(
    "automatically interrupts active speech when a new utterance arrives and ignores stale exit",
    () =>
      Effect.scoped(
        Effect.gen(function* () {
          const { launcher, spawned } = makeFakeLauncher("windows-sapi", "win32");
          let idCounter = 0;
          const service = yield* makeLunaxVoiceLoopService({
            launcher,
            nextId: () => `utt-${++idCounter}`,
          });

          yield* service.speak({ text: "Birinci cevap" });
          const second = yield* service.speak({ text: "İkinci cevap" });

          expect(second.utteranceId).toBe("utt-2");
          expect(second.interruptedPrevious).toBe(true);
          expect(spawned[0]!.killSpy).toHaveBeenCalledTimes(1);
          expect((yield* service.getStatus).activeUtteranceId).toBe("utt-2");

          // Complete second utterance cleanly.
          spawned[1]!.resolveDone({ exitCode: 0, stderr: "" });
          yield* Effect.promise(() => Promise.resolve());
          const after = yield* service.getStatus;
          expect(after.state).toBe("idle");
          expect(after.activeUtteranceId).toBeNull();
          expect(after.spokenCount).toBe(2);
        }),
      ),
  );

  effectIt.effect(
    "dispatches /api/voice/speak, /api/voice/interrupt, and /api/voice/loop/status cleanly while ignoring /api/voice/status",
    () =>
      Effect.scoped(
        Effect.gen(function* () {
          const { launcher } = makeFakeLauncher("windows-sapi", "win32");
          const layer = Layer.effect(
            LunaxVoiceLoopService,
            makeLunaxVoiceLoopService({ launcher, nextId: () => "utt-http-1" }),
          );

          return yield* Effect.gen(function* () {
            // Existing EnvironmentHttpApi GET /api/voice/status must NOT be intercepted.
            const sttStatus = yield* handleLunaxVoiceLoopHttpRequest(
              makeFakeRequest("GET", "http://127.0.0.1:3888/api/voice/status"),
              "/api/voice/status",
            );
            expect(Option.isNone(sttStatus)).toBe(true);

            const loopStatus = yield* handleLunaxVoiceLoopHttpRequest(
              makeFakeRequest("GET", `http://127.0.0.1:3888${LUNAX_VOICE_LOOP_STATUS_PATH}`),
              LUNAX_VOICE_LOOP_STATUS_PATH,
            );
            expect(Option.isSome(loopStatus)).toBe(true);
            expect(Option.getOrThrow(loopStatus).status).toBe(200);

            const badSpeak = yield* handleLunaxVoiceLoopHttpRequest(
              makeFakeRequest(
                "POST",
                `http://127.0.0.1:3888${LUNAX_VOICE_SPEAK_PATH}`,
                JSON.stringify({ text: "   " }),
              ),
              LUNAX_VOICE_SPEAK_PATH,
            );
            expect(Option.getOrThrow(badSpeak).status).toBe(400);

            const speakRes = yield* handleLunaxVoiceLoopHttpRequest(
              makeFakeRequest(
                "POST",
                `http://127.0.0.1:3888${LUNAX_VOICE_SPEAK_PATH}`,
                JSON.stringify({ text: "Hazırım Osman." }),
              ),
              LUNAX_VOICE_SPEAK_PATH,
            );
            expect(Option.getOrThrow(speakRes).status).toBe(200);

            const interruptRes = yield* handleLunaxVoiceLoopHttpRequest(
              makeFakeRequest(
                "POST",
                `http://127.0.0.1:3888${LUNAX_VOICE_INTERRUPT_PATH}`,
                JSON.stringify({ reason: "vision-open-palm" }),
              ),
              LUNAX_VOICE_INTERRUPT_PATH,
            );
            expect(Option.getOrThrow(interruptRes).status).toBe(200);

            // Verify subscription stream receives live events.
            const voiceLoop = yield* LunaxVoiceLoopService;
            const events = yield* voiceLoop.subscribeEvents;
            yield* voiceLoop.speak({ text: "Stream check" });
            const firstEvent = yield* Stream.runHead(events);
            expect(Option.isSome(firstEvent)).toBe(true);
            expect(Option.getOrThrow(firstEvent).type).toBe("speaking");
          }).pipe(Effect.provide(layer));
        }),
      ),
  );

  effectIt.effect("returns 503 when no local TTS engine is available", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const { launcher } = makeFakeLauncher("none", "linux");
        const layer = Layer.effect(LunaxVoiceLoopService, makeLunaxVoiceLoopService({ launcher }));
        return yield* Effect.gen(function* () {
          const speakRes = yield* handleLunaxVoiceLoopHttpRequest(
            makeFakeRequest(
              "POST",
              `http://127.0.0.1:3888${LUNAX_VOICE_SPEAK_PATH}`,
              JSON.stringify({ text: "Hello" }),
            ),
            LUNAX_VOICE_SPEAK_PATH,
          );
          expect(Option.getOrThrow(speakRes).status).toBe(503);
        }).pipe(Effect.provide(layer));
      }),
    ),
  );
});
