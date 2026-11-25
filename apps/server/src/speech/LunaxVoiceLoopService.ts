// @effect-diagnostics nodeBuiltinImport:off - local OS TTS invokes platform binaries (PowerShell SAPI, say, espeak-ng) with direct kill support for instant barge-in.
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";

import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as PubSub from "effect/PubSub";
import * as Schema from "effect/Schema";
import * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";

export const LUNAX_VOICE_WAKE_HOTKEY = "CommandOrControl+Shift+Space" as const;
const MAX_VOICE_SPEAK_TEXT_LENGTH = 4_000;
const MAX_VOICE_NAME_LENGTH = 128;

export const VoiceTtsEngine = Schema.Literals([
  "windows-sapi",
  "macos-say",
  "linux-espeak-ng",
  "linux-espeak",
  "linux-spd-say",
  "none",
]);
export type VoiceTtsEngine = typeof VoiceTtsEngine.Type;

export const VoiceLoopState = Schema.Literals(["idle", "speaking", "error"]);
export type VoiceLoopState = typeof VoiceLoopState.Type;

export const VoiceSpeakRequest = Schema.Struct({
  text: Schema.String,
  voice: Schema.optional(Schema.NullOr(Schema.String)),
  rate: Schema.optional(Schema.NullOr(Schema.Number)),
  volume: Schema.optional(Schema.NullOr(Schema.Number)),
  interruptExisting: Schema.optional(Schema.Boolean),
});
export type VoiceSpeakRequest = typeof VoiceSpeakRequest.Type;

export const VoiceInterruptRequest = Schema.Struct({
  reason: Schema.optional(Schema.NullOr(Schema.String)),
});
export type VoiceInterruptRequest = typeof VoiceInterruptRequest.Type;

export const VoiceLoopStatusSnapshot = Schema.Struct({
  state: VoiceLoopState,
  ttsAvailable: Schema.Boolean,
  ttsEngine: VoiceTtsEngine,
  platform: Schema.String,
  hotkey: Schema.String,
  activeUtteranceId: Schema.NullOr(Schema.String),
  activeTextPreview: Schema.NullOr(Schema.String),
  speakingSince: Schema.NullOr(Schema.String),
  lastInterruptedAt: Schema.NullOr(Schema.String),
  lastInterruptReason: Schema.NullOr(Schema.String),
  interruptedCount: Schema.Number,
  spokenCount: Schema.Number,
  lastError: Schema.NullOr(Schema.String),
});
export type VoiceLoopStatusSnapshot = typeof VoiceLoopStatusSnapshot.Type;

export const VoiceLoopSseEvent = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("status"),
    snapshot: VoiceLoopStatusSnapshot,
  }),
  Schema.Struct({
    type: Schema.Literal("speaking"),
    utteranceId: Schema.String,
    textPreview: Schema.String,
    engine: VoiceTtsEngine,
    startedAt: Schema.String,
  }),
  Schema.Struct({
    type: Schema.Literal("interrupted"),
    utteranceId: Schema.String,
    reason: Schema.String,
    interruptedAt: Schema.String,
  }),
  Schema.Struct({
    type: Schema.Literal("completed"),
    utteranceId: Schema.String,
    completedAt: Schema.String,
  }),
  Schema.Struct({
    type: Schema.Literal("error"),
    utteranceId: Schema.NullOr(Schema.String),
    message: Schema.String,
    timestamp: Schema.String,
  }),
]);
export type VoiceLoopSseEvent = typeof VoiceLoopSseEvent.Type;

export interface VoiceSpeakResult {
  readonly ok: true;
  readonly utteranceId: string;
  readonly engine: VoiceTtsEngine;
  readonly interruptedPrevious: boolean;
  readonly snapshot: VoiceLoopStatusSnapshot;
}

export interface VoiceInterruptResult {
  readonly ok: true;
  readonly interrupted: boolean;
  readonly previousUtteranceId: string | null;
  readonly reason: string;
  readonly snapshot: VoiceLoopStatusSnapshot;
}

export class LunaxVoiceLoopError extends Schema.TaggedError<LunaxVoiceLoopError>()(
  "LunaxVoiceLoopError",
  {
    code: Schema.Literals(["invalid_text", "invalid_options", "tts_unavailable", "spawn_failed"]),
    message: Schema.String,
  },
) {}

export interface VoiceTtsSpawnCommand {
  readonly command: string;
  readonly args: readonly string[];
  readonly env?: Readonly<Record<string, string>>;
}

export interface VoiceTtsProcessHandle {
  readonly done: Promise<{ readonly exitCode: number | null; readonly stderr: string }>;
  readonly kill: () => void;
}

export interface VoiceTtsLauncher {
  readonly platform: NodeJS.Platform;
  readonly detectEngine: () => VoiceTtsEngine;
  readonly spawnTts: (
    engine: Exclude<VoiceTtsEngine, "none">,
    options: NormalizedSpeakOptions,
  ) => VoiceTtsProcessHandle;
}

export interface NormalizedSpeakOptions {
  readonly text: string;
  readonly voice: string | null;
  readonly rate: number;
  readonly volume: number;
  readonly interruptExisting: boolean;
}

export interface LunaxVoiceLoopServiceShape {
  readonly getStatus: Effect.Effect<VoiceLoopStatusSnapshot>;
  readonly speak: (
    request: VoiceSpeakRequest,
  ) => Effect.Effect<VoiceSpeakResult, LunaxVoiceLoopError>;
  readonly interrupt: (reason?: string | null) => Effect.Effect<VoiceInterruptResult>;
  readonly subscribeEvents: Effect.Effect<Stream.Stream<VoiceLoopSseEvent>, never, Scope.Scope>;
}

export class LunaxVoiceLoopService extends Context.Service<
  LunaxVoiceLoopService,
  LunaxVoiceLoopServiceShape
>()("t3/speech/LunaxVoiceLoopService") {}

// Safe PowerShell SAPI script: reads UTF-8 text and parameters strictly from environment variables.
const WINDOWS_SAPI_SCRIPT = [
  "[Console]::InputEncoding = [System.Text.UTF8Encoding]::new($false)",
  "[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)",
  "Add-Type -AssemblyName System.Speech",
  "$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer",
  "try {",
  "  if ($env:LUNAX_TTS_VOICE) { try { $synth.SelectVoice($env:LUNAX_TTS_VOICE) } catch {} }",
  "  if ($env:LUNAX_TTS_RATE) { $synth.Rate = [Math]::Max(-10, [Math]::Min(10, [int]$env:LUNAX_TTS_RATE)) }",
  "  if ($env:LUNAX_TTS_VOLUME) { $synth.Volume = [Math]::Max(0, [Math]::Min(100, [int]$env:LUNAX_TTS_VOLUME)) }",
  "  $synth.Speak($env:LUNAX_TTS_TEXT)",
  "} finally {",
  "  $synth.Dispose()",
  "}",
].join("; ");

export function buildVoiceTtsSpawnCommand(
  engine: Exclude<VoiceTtsEngine, "none">,
  options: NormalizedSpeakOptions,
): VoiceTtsSpawnCommand {
  switch (engine) {
    case "windows-sapi": {
      const env: Record<string, string> = {
        LUNAX_TTS_TEXT: options.text,
        LUNAX_TTS_RATE: String(Math.round(options.rate)),
        LUNAX_TTS_VOLUME: String(Math.round(options.volume)),
      };
      if (options.voice) {
        env.LUNAX_TTS_VOICE = options.voice;
      }
      return {
        command: "powershell.exe",
        args: [
          "-NoProfile",
          "-NonInteractive",
          "-WindowStyle",
          "Hidden",
          "-Command",
          WINDOWS_SAPI_SCRIPT,
        ],
        env,
      };
    }
    case "macos-say": {
      // Map SAPI rate (-10..10) to macOS `say` words-per-minute (110..270, default 190).
      const wpm = Math.max(90, Math.min(320, Math.round(190 + options.rate * 10)));
      const args = ["-r", String(wpm)];
      if (options.voice) {
        args.push("-v", options.voice);
      }
      args.push("--", options.text);
      return { command: "say", args };
    }
    case "linux-espeak-ng":
    case "linux-espeak": {
      const binary = engine === "linux-espeak-ng" ? "espeak-ng" : "espeak";
      const wpm = Math.max(90, Math.min(320, Math.round(175 + options.rate * 10)));
      const amp = Math.max(0, Math.min(200, Math.round(options.volume * 2)));
      const args = ["-s", String(wpm), "-a", String(amp)];
      if (options.voice) {
        args.push("-v", options.voice);
      }
      args.push("--", options.text);
      return { command: binary, args };
    }
    case "linux-spd-say": {
      const ratePct = Math.max(-100, Math.min(100, Math.round(options.rate * 10)));
      const volPct = Math.max(-100, Math.min(100, Math.round((options.volume - 50) * 2)));
      const args = ["--wait", "-r", String(ratePct), "-i", String(volPct)];
      if (options.voice) {
        args.push("-o", options.voice);
      }
      args.push("--", options.text);
      return { command: "spd-say", args };
    }
  }
}

function commandExists(command: string): boolean {
  const probe = NodeChildProcess.spawnSync(command, ["--version"], {
    stdio: "ignore",
    timeout: 1_500,
    windowsHide: true,
  });
  return probe.error == null;
}

function detectDefaultTtsEngine(platform: NodeJS.Platform): VoiceTtsEngine {
  if (platform === "win32") return "windows-sapi";
  if (platform === "darwin") return "macos-say";
  if (platform === "linux") {
    if (commandExists("espeak-ng")) return "linux-espeak-ng";
    if (commandExists("espeak")) return "linux-espeak";
    if (commandExists("spd-say")) return "linux-spd-say";
  }
  return "none";
}

function makeDefaultVoiceTtsLauncher(platform: NodeJS.Platform): VoiceTtsLauncher {
  return {
    platform,
    detectEngine: () => detectDefaultTtsEngine(platform),
    spawnTts: (engine, options) => {
      const spec = buildVoiceTtsSpawnCommand(engine, options);
      const child = NodeChildProcess.spawn(spec.command, [...spec.args], {
        stdio: ["ignore", "ignore", "pipe"],
        windowsHide: true,
        shell: false,
        env: spec.env ? { ...process.env, ...spec.env } : process.env,
      });

      const stderrChunks: Buffer[] = [];
      child.stderr?.on("data", (chunk: Buffer) => {
        if (stderrChunks.length < 32) {
          stderrChunks.push(chunk);
        }
      });

      let killed = false;
      const done = new Promise<{ readonly exitCode: number | null; readonly stderr: string }>(
        (resolve) => {
          child.once("error", (error) => {
            resolve({ exitCode: 1, stderr: error.message });
          });
          child.once("close", (code) => {
            const stderr = Buffer.concat(stderrChunks).toString("utf8").trim();
            resolve({ exitCode: killed ? 0 : code, stderr });
          });
        },
      );

      return {
        done,
        kill: () => {
          if (killed) return;
          killed = true;
          try {
            child.kill("SIGKILL");
          } catch {
            try {
              child.kill();
            } catch {
              // Child may already have exited.
            }
          }
        },
      };
    },
  };
}

function normalizeSpeakRequest(
  request: VoiceSpeakRequest,
): Effect.Effect<NormalizedSpeakOptions, LunaxVoiceLoopError> {
  const text = request.text.trim();
  if (text.length === 0) {
    return Effect.fail(
      new LunaxVoiceLoopError({
        code: "invalid_text",
        message: "Text to speak must not be empty.",
      }),
    );
  }
  if (text.length > MAX_VOICE_SPEAK_TEXT_LENGTH) {
    return Effect.fail(
      new LunaxVoiceLoopError({
        code: "invalid_text",
        message: `Text exceeds maximum length of ${MAX_VOICE_SPEAK_TEXT_LENGTH} characters.`,
      }),
    );
  }

  const rawVoice = request.voice?.trim() ?? null;
  if (rawVoice !== null && rawVoice.length > MAX_VOICE_NAME_LENGTH) {
    return Effect.fail(
      new LunaxVoiceLoopError({
        code: "invalid_options",
        message: `Voice name exceeds ${MAX_VOICE_NAME_LENGTH} characters.`,
      }),
    );
  }
  const voice = rawVoice && rawVoice.length > 0 ? rawVoice : null;

  const rate = request.rate ?? 0;
  if (!Number.isFinite(rate) || rate < -10 || rate > 10) {
    return Effect.fail(
      new LunaxVoiceLoopError({
        code: "invalid_options",
        message: "Speech rate must be a finite number between -10 and 10.",
      }),
    );
  }

  const volume = request.volume ?? 100;
  if (!Number.isFinite(volume) || volume < 0 || volume > 100) {
    return Effect.fail(
      new LunaxVoiceLoopError({
        code: "invalid_options",
        message: "Speech volume must be a finite number between 0 and 100.",
      }),
    );
  }

  return Effect.succeed({
    text,
    voice,
    rate,
    volume,
    interruptExisting: request.interruptExisting ?? true,
  });
}

function makeTextPreview(text: string): string {
  const collapsed = text.replace(/\s+/g, " ").trim();
  return collapsed.length <= 120 ? collapsed : `${collapsed.slice(0, 117)}...`;
}

export interface MakeLunaxVoiceLoopServiceOptions {
  readonly launcher?: VoiceTtsLauncher;
  readonly nowIso?: () => string;
  readonly nextId?: () => string;
}

interface ActiveUtterance {
  readonly id: string;
  readonly textPreview: string;
  readonly startedAt: string;
  readonly handle: VoiceTtsProcessHandle;
  interrupted: boolean;
}

function trySpawnTts(
  launcher: VoiceTtsLauncher,
  engine: Exclude<VoiceTtsEngine, "none">,
  options: NormalizedSpeakOptions,
):
  | { readonly ok: true; readonly handle: VoiceTtsProcessHandle }
  | { readonly ok: false; readonly error: string } {
  try {
    return { ok: true, handle: launcher.spawnTts(engine, options) };
  } catch (cause) {
    return { ok: false, error: cause instanceof Error ? cause.message : String(cause) };
  }
}

export const makeLunaxVoiceLoopService = Effect.fn("lunaxVoiceLoop.make")(function* (
  options: MakeLunaxVoiceLoopServiceOptions = {},
) {
  const platform = yield* HostProcess.Platform;
  const launcher = options.launcher ?? makeDefaultVoiceTtsLauncher(platform);
  const nowIso = options.nowIso ?? (() => DateTime.formatIso(DateTime.nowUnsafe()));
  const nextId = options.nextId ?? (() => NodeCrypto.randomUUID());
  const ttsEngine = launcher.detectEngine();
  const ttsAvailable = ttsEngine !== "none";
  const eventBus = yield* PubSub.sliding<VoiceLoopSseEvent>(64);

  let state: VoiceLoopState = "idle";
  let active: ActiveUtterance | null = null;
  let lastInterruptedAt: string | null = null;
  let lastInterruptReason: string | null = null;
  let interruptedCount = 0;
  let spokenCount = 0;
  let lastError: string | null = null;

  const buildSnapshot = (): VoiceLoopStatusSnapshot => ({
    state,
    ttsAvailable,
    ttsEngine,
    platform: launcher.platform,
    hotkey: LUNAX_VOICE_WAKE_HOTKEY,
    activeUtteranceId: active?.id ?? null,
    activeTextPreview: active?.textPreview ?? null,
    speakingSince: active?.startedAt ?? null,
    lastInterruptedAt,
    lastInterruptReason,
    interruptedCount,
    spokenCount,
    lastError,
  });

  const publishEvent = (event: VoiceLoopSseEvent) => {
    PubSub.publishUnsafe(eventBus, event);
  };

  const interruptActiveSync = (
    reason: string,
  ): { interrupted: boolean; previousId: string | null } => {
    const current = active;
    if (!current) {
      return { interrupted: false, previousId: null };
    }
    current.interrupted = true;
    active = null;
    state = "idle";
    const timestamp = nowIso();
    lastInterruptedAt = timestamp;
    lastInterruptReason = reason;
    interruptedCount += 1;
    try {
      current.handle.kill();
    } catch {
      // Ignore kill failures if process already exited.
    }
    publishEvent({
      type: "interrupted",
      utteranceId: current.id,
      reason,
      interruptedAt: timestamp,
    });
    publishEvent({ type: "status", snapshot: buildSnapshot() });
    return { interrupted: true, previousId: current.id };
  };

  yield* Effect.addFinalizer(() =>
    Effect.sync(() => {
      if (active) {
        interruptActiveSync("shutdown");
      }
    }),
  );

  const getStatus = Effect.sync(buildSnapshot);

  const interrupt = (reason?: string | null) =>
    Effect.sync((): VoiceInterruptResult => {
      const normalizedReason = reason?.trim() || "barge-in";
      const { interrupted, previousId } = interruptActiveSync(normalizedReason);
      return {
        ok: true,
        interrupted,
        previousUtteranceId: previousId,
        reason: normalizedReason,
        snapshot: buildSnapshot(),
      };
    });

  const speak = Effect.fn("lunaxVoiceLoop.speak")(function* (request: VoiceSpeakRequest) {
    const normalized = yield* normalizeSpeakRequest(request);
    if (ttsEngine === "none") {
      return yield* new LunaxVoiceLoopError({
        code: "tts_unavailable",
        message: `No local speech synthesis engine is available on ${launcher.platform}.`,
      });
    }

    let interruptedPrevious = false;
    if (active) {
      if (normalized.interruptExisting) {
        interruptedPrevious = interruptActiveSync("replaced-by-new-utterance").interrupted;
      } else {
        return yield* new LunaxVoiceLoopError({
          code: "spawn_failed",
          message:
            "Another utterance is already speaking; set interruptExisting=true or call /api/voice/interrupt first.",
        });
      }
    }

    const utteranceId = nextId();
    const startedAt = nowIso();
    const textPreview = makeTextPreview(normalized.text);

    const spawned = trySpawnTts(launcher, ttsEngine, normalized);
    if (!spawned.ok) {
      const message = spawned.error;
      state = "error";
      lastError = message;
      publishEvent({
        type: "error",
        utteranceId,
        message,
        timestamp: startedAt,
      });
      publishEvent({ type: "status", snapshot: buildSnapshot() });
      return yield* new LunaxVoiceLoopError({
        code: "spawn_failed",
        message: `Could not launch local TTS engine (${ttsEngine}): ${message}`,
      });
    }
    const handle = spawned.handle;

    const utterance: ActiveUtterance = {
      id: utteranceId,
      textPreview,
      startedAt,
      handle,
      interrupted: false,
    };
    active = utterance;
    state = "speaking";
    lastError = null;
    spokenCount += 1;

    publishEvent({
      type: "speaking",
      utteranceId,
      textPreview,
      engine: ttsEngine,
      startedAt,
    });
    const snapshot = buildSnapshot();
    publishEvent({ type: "status", snapshot });

    void handle.done.then(({ exitCode, stderr }) => {
      // Ignore stale completion if this utterance was already interrupted or replaced.
      if (utterance.interrupted || active?.id !== utterance.id) {
        return;
      }
      active = null;
      const finishedAt = nowIso();
      if (exitCode !== 0 && exitCode !== null) {
        const detail = stderr.length > 0 ? stderr : `TTS exited with code ${exitCode}`;
        state = "error";
        lastError = detail;
        publishEvent({
          type: "error",
          utteranceId: utterance.id,
          message: detail,
          timestamp: finishedAt,
        });
      } else {
        state = "idle";
        publishEvent({
          type: "completed",
          utteranceId: utterance.id,
          completedAt: finishedAt,
        });
      }
      publishEvent({ type: "status", snapshot: buildSnapshot() });
    });

    return {
      ok: true as const,
      utteranceId,
      engine: ttsEngine,
      interruptedPrevious,
      snapshot,
    };
  });

  const subscribeEvents: Effect.Effect<
    Stream.Stream<VoiceLoopSseEvent>,
    never,
    Scope.Scope
  > = Effect.map(PubSub.subscribe(eventBus), Stream.fromSubscription);

  return LunaxVoiceLoopService.of({
    getStatus,
    speak,
    interrupt,
    subscribeEvents,
  });
});

export const layer = Layer.effect(LunaxVoiceLoopService, makeLunaxVoiceLoopService());
