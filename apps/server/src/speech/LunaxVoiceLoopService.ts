// @effect-diagnostics nodeBuiltinImport:off globalFetch:off - local OS and hybrid TTS invokes platform binaries (PowerShell SAPI, say, espeak-ng) and optional cloud synthesis with direct kill/abort support for instant barge-in.
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import * as HostProcess from "@t3tools/shared/HostProcess";
import { writeFileStringAtomically } from "@t3tools/shared/atomicWrite";
import { fromJsonStringPretty, fromLenientJson } from "@t3tools/shared/schemaJson";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as PubSub from "effect/PubSub";
import * as Schema from "effect/Schema";
import * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";

import * as ServerConfig from "../config.ts";
import { resolveLunaxOsBinaryPath } from "../mcp/lunaxOs/LunaxOsTools.ts";

export const LUNAX_VOICE_WAKE_HOTKEY = "CommandOrControl+Shift+Space" as const;
const MAX_VOICE_SPEAK_TEXT_LENGTH = 4_000;
const MAX_VOICE_NAME_LENGTH = 128;
const VOICE_LOOP_CONFIG_FILENAME = "voice-loop.json";

export const VoiceTtsEngine = Schema.Literals([
  "windows-sapi",
  "macos-say",
  "linux-espeak-ng",
  "linux-espeak",
  "linux-spd-say",
  "none",
]);
export type VoiceTtsEngine = typeof VoiceTtsEngine.Type;

export const VoiceTtsMode = Schema.Literals(["hybrid", "local", "openai", "elevenlabs"]);
export type VoiceTtsMode = typeof VoiceTtsMode.Type;

export const VoiceLoopState = Schema.Literals(["idle", "speaking", "error"]);
export type VoiceLoopState = typeof VoiceLoopState.Type;

export const VoiceSpeakRequest = Schema.Struct({
  text: Schema.String,
  voice: Schema.optional(Schema.NullOr(Schema.String)),
  rate: Schema.optional(Schema.NullOr(Schema.Number)),
  volume: Schema.optional(Schema.NullOr(Schema.Number)),
  interruptExisting: Schema.optional(Schema.Boolean),
  queue: Schema.optional(Schema.Boolean),
});
export type VoiceSpeakRequest = typeof VoiceSpeakRequest.Type;

export const VoiceInterruptRequest = Schema.Struct({
  reason: Schema.optional(Schema.NullOr(Schema.String)),
});
export type VoiceInterruptRequest = typeof VoiceInterruptRequest.Type;

export const VoiceConfigPatch = Schema.Struct({
  ttsMode: Schema.optional(VoiceTtsMode),
  autoSpeakReplies: Schema.optional(Schema.Boolean),
  voice: Schema.optional(Schema.NullOr(Schema.String)),
  rate: Schema.optional(Schema.NullOr(Schema.Number)),
  volume: Schema.optional(Schema.NullOr(Schema.Number)),
});
export type VoiceConfigPatch = typeof VoiceConfigPatch.Type;

export const VoiceLoopConfig = Schema.Struct({
  ttsMode: VoiceTtsMode,
  autoSpeakReplies: Schema.Boolean,
  voice: Schema.NullOr(Schema.String),
  rate: Schema.Number,
  volume: Schema.Number,
});
export type VoiceLoopConfig = typeof VoiceLoopConfig.Type;

const DEFAULT_VOICE_LOOP_CONFIG: VoiceLoopConfig = {
  ttsMode: "hybrid",
  autoSpeakReplies: false,
  voice: null,
  rate: 0,
  volume: 100,
};

const decodePersistedVoiceConfigExit = Schema.decodeUnknownExit(fromLenientJson(VoiceConfigPatch));
const encodeVoiceConfigPretty = Schema.encodeUnknownEffect(fromJsonStringPretty(VoiceLoopConfig));

export const VoiceLoopStatusSnapshot = Schema.Struct({
  state: VoiceLoopState,
  ttsAvailable: Schema.Boolean,
  ttsEngine: VoiceTtsEngine,
  ttsMode: VoiceTtsMode,
  autoSpeakReplies: Schema.Boolean,
  queuedCount: Schema.Number,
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
  readonly queued?: boolean;
  readonly snapshot: VoiceLoopStatusSnapshot;
}

export interface VoiceInterruptResult {
  readonly ok: true;
  readonly interrupted: boolean;
  readonly clearedQueueCount?: number;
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
  readonly queue?: boolean | undefined;
  readonly ttsMode?: VoiceTtsMode | undefined;
}

export interface LunaxVoiceLoopServiceShape {
  readonly getStatus: Effect.Effect<VoiceLoopStatusSnapshot>;
  readonly getConfig: Effect.Effect<VoiceLoopConfig>;
  readonly updateConfig: (
    patch: VoiceConfigPatch,
  ) => Effect.Effect<VoiceLoopStatusSnapshot, LunaxVoiceLoopError>;
  readonly speak: (
    request: VoiceSpeakRequest,
  ) => Effect.Effect<VoiceSpeakResult, LunaxVoiceLoopError>;
  readonly enqueueSentence: (
    text: string,
    options?: Omit<VoiceSpeakRequest, "text" | "queue">,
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
  nativeBinaryPath?: string | null,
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
      const trimmedNativePath = nativeBinaryPath?.trim();
      if (trimmedNativePath && trimmedNativePath.length > 0) {
        return {
          command: trimmedNativePath,
          args: ["tts-speak"],
          env,
        };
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

function spawnProcessSpec(spec: VoiceTtsSpawnCommand): VoiceTtsProcessHandle {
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
}

function buildWindowsWavPlayerSpec(wavFilePath: string): VoiceTtsSpawnCommand {
  return {
    command: "powershell.exe",
    args: [
      "-NoProfile",
      "-NonInteractive",
      "-WindowStyle",
      "Hidden",
      "-Command",
      "$p = New-Object System.Media.SoundPlayer $env:LUNAX_TTS_WAV_FILE; try { $p.PlaySync() } finally { $p.Dispose() }",
    ],
    env: {
      LUNAX_TTS_WAV_FILE: wavFilePath,
    },
  };
}

function resolveLocalPiperPaths(
  platform: NodeJS.Platform,
): { readonly binaryPath: string; readonly modelPath: string } | null {
  const piperDir = NodePath.join(NodeOS.homedir(), ".lunax", "tts");
  const binaryPath =
    process.env.LUNAX_PIPER_BINARY?.trim() ||
    NodePath.join(piperDir, platform === "win32" ? "piper.exe" : "piper");
  const modelPath = process.env.LUNAX_PIPER_MODEL?.trim() || NodePath.join(piperDir, "voice.onnx");
  try {
    if (NodeFS.existsSync(binaryPath) && NodeFS.existsSync(modelPath)) {
      return { binaryPath, modelPath };
    }
  } catch {
    // Ignore filesystem check errors.
  }
  return null;
}

async function synthesizeOpenAiWav(
  apiKey: string,
  options: NormalizedSpeakOptions,
  signal: AbortSignal,
): Promise<Buffer | null> {
  try {
    const speed = Math.max(0.5, Math.min(2.0, 1 + options.rate * 0.05));
    const response = await fetch("https://api.openai.com/v1/audio/speech", {
      method: "POST",
      headers: {
        authorization: `Bearer ${apiKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: "gpt-4o-mini-tts",
        voice: options.voice || "alloy",
        input: options.text,
        speed,
        response_format: "wav",
      }),
      signal,
    });
    if (!response.ok) return null;
    const arrayBuffer = await response.arrayBuffer();
    return arrayBuffer.byteLength > 44 ? Buffer.from(arrayBuffer) : null;
  } catch {
    return null;
  }
}

async function synthesizeElevenLabsWav(
  apiKey: string,
  options: NormalizedSpeakOptions,
  signal: AbortSignal,
): Promise<Buffer | null> {
  try {
    const voiceId =
      options.voice || process.env.ELEVENLABS_VOICE_ID?.trim() || "21m00Tcm4TlvDq8ikWAM";
    const response = await fetch(
      `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}?output_format=pcm_22050`,
      {
        method: "POST",
        headers: {
          "xi-api-key": apiKey,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          text: options.text,
          model_id: "eleven_turbo_v2_5",
        }),
        signal,
      },
    );
    if (!response.ok) return null;
    const pcm = Buffer.from(await response.arrayBuffer());
    if (pcm.byteLength === 0) return null;
    // Wrap 22050Hz 16-bit mono PCM into a standard 44-byte RIFF WAV header for SoundPlayer.
    const header = Buffer.alloc(44);
    const sampleRate = 22050;
    const byteRate = sampleRate * 2;
    header.write("RIFF", 0);
    header.writeUInt32LE(36 + pcm.byteLength, 4);
    header.write("WAVE", 8);
    header.write("fmt ", 12);
    header.writeUInt32LE(16, 16);
    header.writeUInt16LE(1, 20);
    header.writeUInt16LE(1, 22);
    header.writeUInt32LE(sampleRate, 24);
    header.writeUInt32LE(byteRate, 28);
    header.writeUInt16LE(2, 32);
    header.writeUInt16LE(16, 34);
    header.write("data", 36);
    header.writeUInt32LE(pcm.byteLength, 40);
    return Buffer.concat([header, pcm]);
  } catch {
    return null;
  }
}

function makeDefaultVoiceTtsLauncher(
  platform: NodeJS.Platform,
  nativeBinaryPath?: string | null,
): VoiceTtsLauncher {
  return {
    platform,
    detectEngine: () => detectDefaultTtsEngine(platform),
    spawnTts: (engine, options) => {
      const mode: VoiceTtsMode = options.ttsMode ?? "hybrid";
      const openAiKey = process.env.OPENAI_API_KEY?.trim() || "";
      const elevenLabsKey = process.env.ELEVENLABS_API_KEY?.trim() || "";
      const piper = resolveLocalPiperPaths(platform);

      const wantsCloud =
        mode === "openai" ||
        mode === "elevenlabs" ||
        (mode === "hybrid" && (elevenLabsKey.length > 0 || openAiKey.length > 0));
      const canUseCloud =
        platform === "win32" &&
        wantsCloud &&
        ((mode === "openai" && openAiKey.length > 0) ||
          (mode === "elevenlabs" && elevenLabsKey.length > 0) ||
          (mode === "hybrid" && (elevenLabsKey.length > 0 || openAiKey.length > 0)));

      if (!canUseCloud && piper === null) {
        return spawnProcessSpec(buildVoiceTtsSpawnCommand(engine, options, nativeBinaryPath));
      }

      let killed = false;
      let activeChild: VoiceTtsProcessHandle | null = null;
      const abortController = new AbortController();

      const runHybridOrFallback = async (): Promise<{
        readonly exitCode: number | null;
        readonly stderr: string;
      }> => {
        if (canUseCloud && !killed) {
          const wavBuffer =
            mode === "openai" || (mode === "hybrid" && elevenLabsKey.length === 0)
              ? await synthesizeOpenAiWav(openAiKey, options, abortController.signal)
              : await synthesizeElevenLabsWav(elevenLabsKey, options, abortController.signal);
          if (killed) {
            return { exitCode: 0, stderr: "" };
          }
          if (wavBuffer !== null) {
            const tempWav = NodePath.join(
              NodeOS.tmpdir(),
              `lunax-tts-${NodeCrypto.randomUUID()}.wav`,
            );
            try {
              NodeFS.writeFileSync(tempWav, wavBuffer);
              activeChild = spawnProcessSpec(buildWindowsWavPlayerSpec(tempWav));
              const res = await activeChild.done;
              if (res.exitCode === 0 || killed) {
                return res;
              }
            } catch {
              // Fall through to local offline TTS fallback.
            } finally {
              try {
                NodeFS.rmSync(tempWav, { force: true });
              } catch {
                // Ignore temp file cleanup errors.
              }
            }
          }
        }

        if (piper !== null && !killed && (mode === "hybrid" || mode === "local")) {
          const tempWav = NodePath.join(
            NodeOS.tmpdir(),
            `lunax-piper-${NodeCrypto.randomUUID()}.wav`,
          );
          try {
            const piperChild = NodeChildProcess.spawn(
              piper.binaryPath,
              ["--model", piper.modelPath, "--output_file", tempWav],
              { stdio: ["pipe", "ignore", "ignore"], windowsHide: true, shell: false },
            );
            piperChild.stdin?.write(options.text);
            piperChild.stdin?.end();
            const piperCode = await new Promise<number | null>((resolve) => {
              piperChild.once("error", () => resolve(1));
              piperChild.once("close", (code) => resolve(code));
            });
            if (!killed && piperCode === 0 && NodeFS.existsSync(tempWav) && platform === "win32") {
              activeChild = spawnProcessSpec(buildWindowsWavPlayerSpec(tempWav));
              const res = await activeChild.done;
              if (res.exitCode === 0 || killed) {
                return res;
              }
            }
          } catch {
            // Fall through to native lunax-os.exe tts-speak / SAPI fallback.
          } finally {
            try {
              NodeFS.rmSync(tempWav, { force: true });
            } catch {
              // Ignore temp file cleanup errors.
            }
          }
        }

        if (killed) {
          return { exitCode: 0, stderr: "" };
        }
        // Seamless offline fallback to native lunax-os.exe tts-speak / local SAPI.
        activeChild = spawnProcessSpec(
          buildVoiceTtsSpawnCommand(engine, options, nativeBinaryPath),
        );
        return await activeChild.done;
      };

      return {
        done: runHybridOrFallback(),
        kill: () => {
          if (killed) return;
          killed = true;
          abortController.abort();
          activeChild?.kill();
        },
      };
    },
  };
}

function normalizeSpeakRequest(
  request: VoiceSpeakRequest,
  defaults: VoiceLoopConfig = DEFAULT_VOICE_LOOP_CONFIG,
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

  const rawVoice = request.voice !== undefined ? (request.voice?.trim() ?? null) : defaults.voice;
  if (rawVoice !== null && rawVoice.length > MAX_VOICE_NAME_LENGTH) {
    return Effect.fail(
      new LunaxVoiceLoopError({
        code: "invalid_options",
        message: `Voice name exceeds ${MAX_VOICE_NAME_LENGTH} characters.`,
      }),
    );
  }
  const voice = rawVoice && rawVoice.length > 0 ? rawVoice : null;

  const rate = request.rate ?? defaults.rate;
  if (!Number.isFinite(rate) || rate < -10 || rate > 10) {
    return Effect.fail(
      new LunaxVoiceLoopError({
        code: "invalid_options",
        message: "Speech rate must be a finite number between -10 and 10.",
      }),
    );
  }

  const volume = request.volume ?? defaults.volume;
  if (!Number.isFinite(volume) || volume < 0 || volume > 100) {
    return Effect.fail(
      new LunaxVoiceLoopError({
        code: "invalid_options",
        message: "Speech volume must be a finite number between 0 and 100.",
      }),
    );
  }

  const queue = request.queue === true;
  return Effect.succeed({
    text,
    voice,
    rate,
    volume,
    interruptExisting: request.interruptExisting ?? !queue,
    queue,
    ttsMode: defaults.ttsMode,
  });
}

function makeTextPreview(text: string): string {
  const collapsed = text.replace(/\s+/g, " ").trim();
  return collapsed.length <= 120 ? collapsed : `${collapsed.slice(0, 117)}...`;
}

export interface MakeLunaxVoiceLoopServiceOptions {
  readonly launcher?: VoiceTtsLauncher;
  readonly nativeBinaryPath?: string | null | undefined;
  readonly configPath?: string | null | undefined;
  readonly initialConfig?: Partial<VoiceLoopConfig> | undefined;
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

interface QueuedSentenceItem {
  readonly id: string;
  readonly options: NormalizedSpeakOptions;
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
  const fsOption = yield* Effect.serviceOption(FileSystem.FileSystem);
  const pathOption = yield* Effect.serviceOption(Path.Path);
  const serverConfigOption = yield* Effect.serviceOption(ServerConfig.ServerConfig);

  let resolvedConfigPath: string | null = null;
  if (options.configPath !== undefined) {
    resolvedConfigPath = options.configPath;
  } else if (Option.isSome(serverConfigOption) && Option.isSome(pathOption)) {
    resolvedConfigPath = pathOption.value.join(
      serverConfigOption.value.stateDir,
      VOICE_LOOP_CONFIG_FILENAME,
    );
  }

  let config: VoiceLoopConfig = {
    ...DEFAULT_VOICE_LOOP_CONFIG,
    ...options.initialConfig,
  };
  if (resolvedConfigPath !== null && Option.isSome(fsOption)) {
    const exists = yield* fsOption.value
      .exists(resolvedConfigPath)
      .pipe(Effect.orElseSucceed(() => false));
    if (exists) {
      const raw = yield* fsOption.value.readFileString(resolvedConfigPath).pipe(Effect.option);
      if (Option.isSome(raw)) {
        const decoded = decodePersistedVoiceConfigExit(raw.value);
        if (Exit.isSuccess(decoded)) {
          config = {
            ...config,
            ...(decoded.value.ttsMode !== undefined ? { ttsMode: decoded.value.ttsMode } : {}),
            ...(decoded.value.autoSpeakReplies !== undefined
              ? { autoSpeakReplies: decoded.value.autoSpeakReplies }
              : {}),
            ...(decoded.value.voice !== undefined ? { voice: decoded.value.voice } : {}),
            ...(decoded.value.rate !== undefined && decoded.value.rate !== null
              ? { rate: decoded.value.rate }
              : {}),
            ...(decoded.value.volume !== undefined && decoded.value.volume !== null
              ? { volume: decoded.value.volume }
              : {}),
          };
        }
      }
    }
  }

  let resolvedNativeBinaryPath: string | null = null;
  if (!options.launcher) {
    if (options.nativeBinaryPath === null) {
      resolvedNativeBinaryPath = null;
    } else if (
      typeof options.nativeBinaryPath === "string" &&
      options.nativeBinaryPath.trim().length > 0
    ) {
      resolvedNativeBinaryPath = options.nativeBinaryPath.trim();
    } else if (platform === "win32" && Option.isSome(fsOption) && Option.isSome(pathOption)) {
      const cwd = Option.isSome(serverConfigOption)
        ? serverConfigOption.value.cwd
        : yield* HostProcess.WorkingDirectory;
      const resourceMonitorPath = Option.isSome(serverConfigOption)
        ? serverConfigOption.value.resourceMonitorPath
        : undefined;
      resolvedNativeBinaryPath =
        (yield* resolveLunaxOsBinaryPath(cwd, undefined, resourceMonitorPath).pipe(
          Effect.provideService(FileSystem.FileSystem, fsOption.value),
          Effect.provideService(Path.Path, pathOption.value),
        )) ?? null;
    }
  }
  const launcher =
    options.launcher ?? makeDefaultVoiceTtsLauncher(platform, resolvedNativeBinaryPath);
  const nowIso = options.nowIso ?? (() => DateTime.formatIso(DateTime.nowUnsafe()));
  const nextId = options.nextId ?? (() => NodeCrypto.randomUUID());
  const ttsEngine = launcher.detectEngine();
  const ttsAvailable = ttsEngine !== "none";
  const eventBus = yield* PubSub.sliding<VoiceLoopSseEvent>(64);

  let state: VoiceLoopState = "idle";
  let active: ActiveUtterance | null = null;
  const sentenceQueue: QueuedSentenceItem[] = [];
  let lastInterruptedAt: string | null = null;
  let lastInterruptReason: string | null = null;
  let interruptedCount = 0;
  let spokenCount = 0;
  let lastError: string | null = null;

  const buildSnapshot = (): VoiceLoopStatusSnapshot => ({
    state,
    ttsAvailable,
    ttsEngine,
    ttsMode: config.ttsMode,
    autoSpeakReplies: config.autoSpeakReplies,
    queuedCount: sentenceQueue.length,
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
  ): { interrupted: boolean; previousId: string | null; clearedQueueCount: number } => {
    const clearedQueueCount = sentenceQueue.length;
    sentenceQueue.length = 0;
    const current = active;
    if (!current) {
      if (clearedQueueCount > 0) {
        const timestamp = nowIso();
        lastInterruptedAt = timestamp;
        lastInterruptReason = reason;
        interruptedCount += 1;
        publishEvent({ type: "status", snapshot: buildSnapshot() });
        return { interrupted: true, previousId: null, clearedQueueCount };
      }
      return { interrupted: false, previousId: null, clearedQueueCount: 0 };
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
    return { interrupted: true, previousId: current.id, clearedQueueCount };
  };

  const launchUtteranceSync = (
    utteranceId: string,
    normalized: NormalizedSpeakOptions,
  ):
    | { readonly ok: true; readonly snapshot: VoiceLoopStatusSnapshot }
    | { readonly ok: false; readonly error: LunaxVoiceLoopError } => {
    const startedAt = nowIso();
    const textPreview = makeTextPreview(normalized.text);
    const spawned = trySpawnTts(launcher, ttsEngine as Exclude<VoiceTtsEngine, "none">, normalized);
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
      return {
        ok: false,
        error: new LunaxVoiceLoopError({
          code: "spawn_failed",
          message: `Could not launch local TTS engine (${ttsEngine}): ${message}`,
        }),
      };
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
        publishEvent({
          type: "completed",
          utteranceId: utterance.id,
          completedAt: finishedAt,
        });
      }

      // Drain the next FIFO sentence in queue if available.
      const nextQueued = sentenceQueue.shift();
      if (nextQueued !== undefined) {
        const nextLaunched = launchUtteranceSync(nextQueued.id, nextQueued.options);
        if (nextLaunched.ok) {
          return;
        }
      }

      if (exitCode === 0 || exitCode === null) {
        state = "idle";
      }
      publishEvent({ type: "status", snapshot: buildSnapshot() });
    });

    return { ok: true, snapshot };
  };

  yield* Effect.addFinalizer(() =>
    Effect.sync(() => {
      if (active || sentenceQueue.length > 0) {
        interruptActiveSync("shutdown");
      }
    }),
  );

  const getStatus = Effect.sync(buildSnapshot);
  const getConfig = Effect.sync(() => config);

  const persistVoiceConfig = Effect.fn("lunaxVoiceLoop.persistConfig")(function* (
    nextConfig: VoiceLoopConfig,
  ) {
    if (resolvedConfigPath === null || Option.isNone(fsOption) || Option.isNone(pathOption)) {
      return;
    }
    const serialized = yield* encodeVoiceConfigPretty(nextConfig).pipe(Effect.option);
    if (Option.isNone(serialized)) {
      return;
    }
    yield* writeFileStringAtomically({
      filePath: resolvedConfigPath,
      contents: `${serialized.value}\n`,
    }).pipe(
      Effect.provideService(FileSystem.FileSystem, fsOption.value),
      Effect.provideService(Path.Path, pathOption.value),
      Effect.ignore,
    );
  });

  const updateConfig = Effect.fn("lunaxVoiceLoop.updateConfig")(function* (
    patch: VoiceConfigPatch,
  ) {
    if (patch.rate !== undefined && patch.rate !== null) {
      if (!Number.isFinite(patch.rate) || patch.rate < -10 || patch.rate > 10) {
        return yield* new LunaxVoiceLoopError({
          code: "invalid_options",
          message: "Speech rate must be a finite number between -10 and 10.",
        });
      }
    }
    if (patch.volume !== undefined && patch.volume !== null) {
      if (!Number.isFinite(patch.volume) || patch.volume < 0 || patch.volume > 100) {
        return yield* new LunaxVoiceLoopError({
          code: "invalid_options",
          message: "Speech volume must be a finite number between 0 and 100.",
        });
      }
    }
    if (
      patch.voice !== undefined &&
      patch.voice !== null &&
      patch.voice.trim().length > MAX_VOICE_NAME_LENGTH
    ) {
      return yield* new LunaxVoiceLoopError({
        code: "invalid_options",
        message: `Voice name exceeds ${MAX_VOICE_NAME_LENGTH} characters.`,
      });
    }

    const nextConfig: VoiceLoopConfig = {
      ttsMode: patch.ttsMode ?? config.ttsMode,
      autoSpeakReplies: patch.autoSpeakReplies ?? config.autoSpeakReplies,
      voice:
        patch.voice !== undefined
          ? patch.voice && patch.voice.trim().length > 0
            ? patch.voice.trim()
            : null
          : config.voice,
      rate: patch.rate !== undefined && patch.rate !== null ? patch.rate : config.rate,
      volume: patch.volume !== undefined && patch.volume !== null ? patch.volume : config.volume,
    };
    config = nextConfig;
    yield* persistVoiceConfig(nextConfig);
    const snapshot = buildSnapshot();
    publishEvent({ type: "status", snapshot });
    return snapshot;
  });

  const interrupt = (reason?: string | null) =>
    Effect.sync((): VoiceInterruptResult => {
      const normalizedReason = reason?.trim() || "barge-in";
      const { interrupted, previousId, clearedQueueCount } = interruptActiveSync(normalizedReason);
      return {
        ok: true,
        interrupted,
        clearedQueueCount,
        previousUtteranceId: previousId,
        reason: normalizedReason,
        snapshot: buildSnapshot(),
      };
    });

  const speak = Effect.fn("lunaxVoiceLoop.speak")(function* (request: VoiceSpeakRequest) {
    const normalized = yield* normalizeSpeakRequest(request, config);
    if (ttsEngine === "none") {
      return yield* new LunaxVoiceLoopError({
        code: "tts_unavailable",
        message: `No local speech synthesis engine is available on ${launcher.platform}.`,
      });
    }

    if (normalized.queue === true && active !== null) {
      const utteranceId = nextId();
      sentenceQueue.push({ id: utteranceId, options: normalized });
      const snapshot = buildSnapshot();
      publishEvent({ type: "status", snapshot });
      return {
        ok: true as const,
        utteranceId,
        engine: ttsEngine,
        interruptedPrevious: false,
        queued: true,
        snapshot,
      };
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
    const launched = launchUtteranceSync(utteranceId, normalized);
    if (!launched.ok) {
      return yield* launched.error;
    }

    return {
      ok: true as const,
      utteranceId,
      engine: ttsEngine,
      interruptedPrevious,
      queued: false,
      snapshot: launched.snapshot,
    };
  });

  const enqueueSentence = Effect.fn("lunaxVoiceLoop.enqueueSentence")(function* (
    text: string,
    speakOptions?: Omit<VoiceSpeakRequest, "text" | "queue">,
  ) {
    return yield* speak({
      ...speakOptions,
      text,
      queue: true,
      interruptExisting: false,
    });
  });

  const subscribeEvents: Effect.Effect<
    Stream.Stream<VoiceLoopSseEvent>,
    never,
    Scope.Scope
  > = Effect.map(PubSub.subscribe(eventBus), Stream.fromSubscription);

  return LunaxVoiceLoopService.of({
    getStatus,
    getConfig,
    updateConfig,
    speak,
    enqueueSentence,
    interrupt,
    subscribeEvents,
  });
});

export const layer = Layer.effect(LunaxVoiceLoopService, makeLunaxVoiceLoopService());
