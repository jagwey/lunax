import { encodeSpeechPcmRequest } from "@t3tools/shared/speech";
import { msg, T, useGT, useMessages, Var } from "gt-react";
import {
  HandIcon,
  HeadphonesIcon,
  KeyboardIcon,
  MicIcon,
  MicOffIcon,
  RadioIcon,
  SendIcon,
  SquareIcon,
  Volume2Icon,
  VolumeXIcon,
  XIcon,
} from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState, type FormEvent } from "react";

import { readDesktopPrimaryBearerToken } from "../../environments/primary/desktopAuth";
import { useEnvironmentHttpBaseUrl, usePrimaryEnvironmentId } from "../../state/environments";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Input } from "../ui/input";

const LUNAX_VOICE_WAKE_EVENT = "lunax:voice-wake" as const;
export const LUNAX_VOICE_HOTKEY_LABEL = "Ctrl+Shift+Space" as const;
const AUTO_SPEAK_STORAGE_KEY = "lunax.voice_auto_speak_replies";
const MIC_ENERGY_BAR_IDS = [
  "energy-0",
  "energy-1",
  "energy-2",
  "energy-3",
  "energy-4",
  "energy-5",
  "energy-6",
  "energy-7",
] as const;
const MIC_ENERGY_BAR_COUNT = MIC_ENERGY_BAR_IDS.length;
const IDLE_ENERGY_BARS: readonly number[] = [12, 16, 20, 24, 24, 20, 16, 12];
const SPEECH_FALLBACK_ERROR_CODES = new Set(["network", "not-allowed", "service-not-allowed"]);

export type LunaxVoiceLoopPhase = "idle" | "listening" | "speaking" | "error" | "offline";
export type LunaxVoiceWakeSource =
  | "global-hotkey"
  | "keyboard"
  | "vision-gesture"
  | "button"
  | "barge-in";

export interface LunaxForegroundWindowContext {
  readonly title: string | null;
  readonly appName: string | null;
  readonly pid: number | null;
  readonly processPath: string | null;
  readonly blockedByPrivacy: boolean;
}

export interface LunaxVoiceLoopStatus {
  readonly state: "idle" | "speaking" | "error" | "offline";
  readonly ttsAvailable: boolean;
  readonly ttsEngine: string;
  readonly platform: string | null;
  readonly hotkey: string;
  readonly activeUtteranceId: string | null;
  readonly activeTextPreview: string | null;
  readonly interruptedCount: number;
  readonly spokenCount: number;
  readonly lastError: string | null;
  readonly autoSpeakReplies?: boolean;
}

export interface LunaxVoiceWakeBridgePayload {
  readonly source: string;
  readonly accelerator: string;
  readonly triggeredAt: string;
  readonly foregroundWindow?: LunaxForegroundWindowContext | null;
}

export interface LunaxVoiceBridgeGlobal {
  readonly onVoiceWake?: (listener: (payload: LunaxVoiceWakeBridgePayload) => void) => () => void;
  readonly dismissHud?: () => void;
  readonly openMainWindow?: () => void;
}

interface BrowserSpeechRecognitionResultItem {
  readonly transcript?: string;
}

interface BrowserSpeechRecognitionResult {
  readonly isFinal?: boolean;
  readonly 0?: BrowserSpeechRecognitionResultItem;
}

interface BrowserSpeechRecognitionEvent {
  readonly resultIndex?: number;
  readonly results?: ArrayLike<BrowserSpeechRecognitionResult>;
}

interface BrowserSpeechRecognition {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: BrowserSpeechRecognitionEvent) => void) | null;
  onerror: ((event: { readonly error?: string }) => void) | null;
  onend: (() => void) | null;
  onspeechstart?: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type BrowserSpeechRecognitionCtor = new () => BrowserSpeechRecognition;

// Air-mouse pinch/click/drag gestures are intentionally excluded so clicking never toggles the mic.
const VISION_WAKE_GESTURES = new Set(["open_palm", "open_palm_wake", "radial_menu", "voice_wake"]);

const EXTERNAL_WAKE_DEDUPE_MS = 180;

function readStoredAutoSpeakReplies(): boolean {
  try {
    if (typeof window === "undefined" || !window.localStorage) return false;
    return window.localStorage.getItem(AUTO_SPEAK_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

function saveStoredAutoSpeakReplies(enabled: boolean): void {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    window.localStorage.setItem(AUTO_SPEAK_STORAGE_KEY, enabled ? "true" : "false");
  } catch {
    // Ignore storage errors in restricted environments.
  }
}

export function createOfflineVoiceLoopStatus(): LunaxVoiceLoopStatus {
  return {
    state: "offline",
    ttsAvailable: false,
    ttsEngine: "none",
    platform: null,
    hotkey: LUNAX_VOICE_HOTKEY_LABEL,
    activeUtteranceId: null,
    activeTextPreview: null,
    interruptedCount: 0,
    spokenCount: 0,
    lastError: null,
    autoSpeakReplies: false,
  };
}

export function normalizeVoiceLoopStatus(raw: unknown): LunaxVoiceLoopStatus {
  if (typeof raw !== "object" || raw === null) {
    return createOfflineVoiceLoopStatus();
  }
  const obj = raw as Record<string, unknown>;
  const rawState = obj.state;
  const state: LunaxVoiceLoopStatus["state"] =
    rawState === "speaking" || rawState === "error" || rawState === "idle" ? rawState : "idle";
  return {
    state,
    ttsAvailable: typeof obj.ttsAvailable === "boolean" ? obj.ttsAvailable : false,
    ttsEngine:
      typeof obj.ttsEngine === "string" && obj.ttsEngine.length > 0 ? obj.ttsEngine : "none",
    platform: typeof obj.platform === "string" ? obj.platform : null,
    hotkey:
      typeof obj.hotkey === "string" && obj.hotkey.length > 0
        ? obj.hotkey
        : LUNAX_VOICE_HOTKEY_LABEL,
    activeUtteranceId: typeof obj.activeUtteranceId === "string" ? obj.activeUtteranceId : null,
    activeTextPreview: typeof obj.activeTextPreview === "string" ? obj.activeTextPreview : null,
    interruptedCount:
      typeof obj.interruptedCount === "number" && Number.isFinite(obj.interruptedCount)
        ? obj.interruptedCount
        : 0,
    spokenCount:
      typeof obj.spokenCount === "number" && Number.isFinite(obj.spokenCount) ? obj.spokenCount : 0,
    lastError: typeof obj.lastError === "string" ? obj.lastError : null,
    ...(typeof obj.autoSpeakReplies === "boolean"
      ? { autoSpeakReplies: obj.autoSpeakReplies }
      : {}),
  };
}

export function isVoiceWakeKeydown(event: {
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey?: boolean;
  readonly code?: string;
  readonly key?: string;
}): boolean {
  if (event.altKey) return false;
  if (!(event.ctrlKey || event.metaKey) || !event.shiftKey) return false;
  return event.code === "Space" || event.key === " " || event.key === "Spacebar";
}

export function isVisionWakeGesture(gesture: unknown): boolean {
  if (typeof gesture !== "string") return false;
  return VISION_WAKE_GESTURES.has(gesture.trim().toLowerCase());
}

export function extractVisionWakeGesture(payload: unknown): string | null {
  if (typeof payload !== "object" || payload === null) return null;
  const ev = payload as {
    readonly type?: unknown;
    readonly gesture?: unknown;
    readonly kind?: unknown;
    readonly event?: unknown;
  };
  if (ev.type !== "gesture") return null;

  if (typeof ev.event === "object" && ev.event !== null) {
    const nested = ev.event as {
      readonly gesture?: unknown;
      readonly phase?: unknown;
      readonly suppressedBy?: unknown;
    };
    if (nested.suppressedBy != null) return null;
    if (nested.phase === "end") return null;
    if (typeof nested.gesture === "string" && isVisionWakeGesture(nested.gesture)) {
      return nested.gesture;
    }
    return null;
  }

  if (typeof ev.gesture === "string" && isVisionWakeGesture(ev.gesture)) {
    return ev.gesture;
  }
  if (typeof ev.kind === "string" && isVisionWakeGesture(ev.kind)) {
    return ev.kind;
  }
  return null;
}

export function resolveVoiceApiUrl(baseUrl: string | null, path: string): string {
  const effectiveBase =
    baseUrl ??
    (typeof window !== "undefined" && !window.location.origin.startsWith("http")
      ? (window.desktopBridge?.getLocalEnvironmentBootstraps?.()[0]?.httpBaseUrl ?? null)
      : null);
  if (!effectiveBase) return path;
  const trimmed = effectiveBase.endsWith("/") ? effectiveBase.slice(0, -1) : effectiveBase;
  return `${trimmed}${path}`;
}

export async function lunaxFetchUrl(url: string, init: RequestInit = {}): Promise<Response> {
  const bearerToken = await readDesktopPrimaryBearerToken().catch(() => null);
  const headers = new Headers(init.headers);
  if (bearerToken && !headers.has("authorization")) {
    headers.set("authorization", `Bearer ${bearerToken}`);
  }
  const isDesktopOrBearer =
    bearerToken !== null || (typeof window !== "undefined" && window.desktopBridge !== undefined);
  return fetch(url, {
    ...init,
    headers,
    credentials: isDesktopOrBearer ? "omit" : (init.credentials ?? "include"),
  });
}

export async function lunaxFetch(
  baseUrl: string | null,
  path: string,
  init: RequestInit = {},
): Promise<Response> {
  return lunaxFetchUrl(resolveVoiceApiUrl(baseUrl, path), init);
}

export async function fetchVoiceLoopStatus(baseUrl: string | null): Promise<LunaxVoiceLoopStatus> {
  try {
    const response = await lunaxFetch(baseUrl, "/api/voice/loop/status", {
      method: "GET",
    });
    if (!response.ok) {
      return createOfflineVoiceLoopStatus();
    }
    const data: unknown = await response.json();
    return normalizeVoiceLoopStatus(data);
  } catch {
    return createOfflineVoiceLoopStatus();
  }
}

export async function updateVoiceLoopConfig(
  baseUrl: string | null,
  patch: { readonly autoSpeakReplies: boolean },
): Promise<{
  readonly ok: boolean;
  readonly synced: boolean;
  readonly autoSpeakReplies: boolean;
}> {
  saveStoredAutoSpeakReplies(patch.autoSpeakReplies);
  try {
    const response = await lunaxFetch(baseUrl, "/api/voice/config", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(patch),
    });
    if (!response.ok) {
      return {
        ok: response.status === 404,
        synced: false,
        autoSpeakReplies: patch.autoSpeakReplies,
      };
    }
    const data: unknown = await response.json().catch(() => null);
    const syncedValue =
      typeof data === "object" &&
      data !== null &&
      "autoSpeakReplies" in data &&
      typeof (data as { autoSpeakReplies?: unknown }).autoSpeakReplies === "boolean"
        ? (data as { autoSpeakReplies: boolean }).autoSpeakReplies
        : patch.autoSpeakReplies;
    saveStoredAutoSpeakReplies(syncedValue);
    return { ok: true, synced: true, autoSpeakReplies: syncedValue };
  } catch {
    return { ok: false, synced: false, autoSpeakReplies: patch.autoSpeakReplies };
  }
}

export async function speakVoiceLoop(
  baseUrl: string | null,
  text: string,
): Promise<{
  readonly ok: boolean;
  readonly status: LunaxVoiceLoopStatus | null;
  readonly error: string | null;
}> {
  try {
    const response = await lunaxFetch(baseUrl, "/api/voice/speak", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text, interruptExisting: true }),
    });
    const data: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      const message =
        typeof data === "object" &&
        data !== null &&
        "message" in data &&
        typeof data.message === "string"
          ? data.message
          : `HTTP ${response.status}`;
      return { ok: false, status: null, error: message };
    }
    const snapshot =
      typeof data === "object" && data !== null && "snapshot" in data
        ? normalizeVoiceLoopStatus((data as { snapshot: unknown }).snapshot)
        : null;
    return { ok: true, status: snapshot, error: null };
  } catch (cause) {
    return {
      ok: false,
      status: null,
      error: cause instanceof Error ? cause.message : String(cause),
    };
  }
}

export async function interruptVoiceLoop(
  baseUrl: string | null,
  reason: string,
): Promise<{
  readonly ok: boolean;
  readonly interrupted: boolean;
  readonly status: LunaxVoiceLoopStatus | null;
}> {
  stopBrowserSpeechSynthesis();
  try {
    const response = await lunaxFetch(baseUrl, "/api/voice/interrupt", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ reason }),
    });
    const data: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      return { ok: false, interrupted: false, status: null };
    }
    const obj = typeof data === "object" && data !== null ? (data as Record<string, unknown>) : {};
    return {
      ok: true,
      interrupted: obj.interrupted === true,
      status: "snapshot" in obj ? normalizeVoiceLoopStatus(obj.snapshot) : null,
    };
  } catch {
    return { ok: false, interrupted: false, status: null };
  }
}

function downsampleTo16kInt16Pcm(samples: Float32Array, inputSampleRate: number): Uint8Array {
  const targetRate = 16_000;
  const ratio = inputSampleRate / targetRate;
  const outputLength = Math.max(1, Math.floor(samples.length / ratio));
  const buffer = new ArrayBuffer(outputLength * 2);
  const view = new DataView(buffer);
  for (let i = 0; i < outputLength; i += 1) {
    const sourceIndex = Math.min(samples.length - 1, Math.floor(i * ratio));
    const sample = Math.max(-1, Math.min(1, samples[sourceIndex] ?? 0));
    view.setInt16(i * 2, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
  }
  return new Uint8Array(buffer);
}

async function decodeBlobTo16kPcm(blob: Blob): Promise<Uint8Array | null> {
  if (typeof window === "undefined") return null;
  const AudioCtx =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  const audioContext = new AudioCtx();
  try {
    const arrayBuffer = await blob.arrayBuffer();
    const audioBuffer = await audioContext.decodeAudioData(arrayBuffer.slice(0));
    const channelData = audioBuffer.getChannelData(0);
    return downsampleTo16kInt16Pcm(channelData, audioBuffer.sampleRate);
  } catch {
    return null;
  } finally {
    await audioContext.close().catch(() => undefined);
  }
}

async function transcribeVoiceAudio(
  baseUrl: string | null,
  input: {
    readonly blob?: Blob;
    readonly pcm?: Uint8Array;
    readonly lang?: string;
  },
): Promise<{ readonly ok: boolean; readonly text: string | null; readonly error: string | null }> {
  const languageCode = (input.lang ?? "tr").split("-")[0]?.toLowerCase() || "auto";
  const pcm = input.pcm ?? (input.blob ? await decodeBlobTo16kPcm(input.blob) : null);

  if (pcm && pcm.byteLength > 0) {
    try {
      const payload = encodeSpeechPcmRequest(pcm, {
        speechLanguage: languageCode,
        speechTranslateToEnglish: false,
        speechCustomWords: [],
        speechHints: [],
        speechRemoveFillerWords: false,
        speechSilenceFiltering: false,
      });
      const response = await lunaxFetch(baseUrl, "/api/voice/transcribe", {
        method: "POST",
        headers: { "content-type": "application/octet-stream" },
        body: payload,
      });
      if (response.ok) {
        const data: unknown = await response.json().catch(() => null);
        const text =
          typeof data === "object" &&
          data !== null &&
          "text" in data &&
          typeof (data as { text?: unknown }).text === "string"
            ? (data as { text: string }).text.trim()
            : "";
        return { ok: true, text: text.length > 0 ? text : null, error: null };
      }
    } catch {
      // Fall through to /api/speech/transcribe fallback.
    }
  }

  if (input.blob) {
    try {
      const form = new FormData();
      form.append("audio", input.blob, "lunax-voice.webm");
      form.append("lang", input.lang ?? "tr-TR");
      const response = await lunaxFetch(baseUrl, "/api/speech/transcribe", {
        method: "POST",
        body: form,
      });
      if (response.ok) {
        const data: unknown = await response.json().catch(() => null);
        const text =
          typeof data === "object" &&
          data !== null &&
          "text" in data &&
          typeof (data as { text?: unknown }).text === "string"
            ? (data as { text: string }).text.trim()
            : "";
        return { ok: true, text: text.length > 0 ? text : null, error: null };
      }
    } catch {
      // Fall through to structured error.
    }
  }

  return { ok: false, text: null, error: "transcribe_unavailable" };
}

function computeAnalyserBars(bins: Uint8Array, barCount: number): number[] {
  if (bins.length === 0) return [...IDLE_ENERGY_BARS];
  const step = Math.max(1, Math.floor(bins.length / barCount));
  const bars: number[] = [];
  for (let i = 0; i < barCount; i += 1) {
    let sum = 0;
    const start = i * step;
    const end = Math.min(bins.length, start + step);
    for (let j = start; j < end; j += 1) {
      sum += bins[j] ?? 0;
    }
    const avg = sum / Math.max(1, end - start);
    bars.push(Math.max(12, Math.min(100, Math.round((avg / 255) * 100))));
  }
  return bars;
}

function stopBrowserSpeechSynthesis(): void {
  if (typeof window === "undefined") return;
  try {
    window.speechSynthesis?.cancel();
  } catch {
    // Ignore synthesis cancel errors in restricted browser environments.
  }
}

function getSpeechRecognitionCtor(): BrowserSpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const win = window as unknown as {
    SpeechRecognition?: BrowserSpeechRecognitionCtor;
    webkitSpeechRecognition?: BrowserSpeechRecognitionCtor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

function voicePhaseLabel(phase: LunaxVoiceLoopPhase) {
  switch (phase) {
    case "listening":
      return msg("Dinliyor");
    case "speaking":
      return msg("Konuşuyor");
    case "error":
      return msg("Hata");
    case "offline":
      return msg("Çevrimdışı");
    case "idle":
      return msg("Hazır");
  }
}

function voicePhaseBadgeVariant(
  phase: LunaxVoiceLoopPhase,
): "default" | "success" | "warning" | "destructive" | "outline" {
  switch (phase) {
    case "listening":
      return "success";
    case "speaking":
      return "default";
    case "error":
      return "destructive";
    case "offline":
      return "outline";
    case "idle":
      return "outline";
  }
}

function formatTtsEngineLabel(engine: string) {
  switch (engine) {
    case "windows-sapi":
      return msg("Windows SAPI");
    case "macos-say":
      return msg("macOS Say");
    case "linux-espeak-ng":
      return msg("eSpeak NG");
    case "linux-espeak":
      return msg("eSpeak");
    case "linux-spd-say":
      return msg("Speech Dispatcher");
    default:
      return msg("Web Speech");
  }
}

export interface LunaxVoiceHudProps {
  readonly variant: "card" | "floating";
  readonly hidden?: boolean;
  readonly initialStatus?: LunaxVoiceLoopStatus;
  readonly onTranscriptCommitted?: (transcript: string) => void;
  readonly onWakePayload?: (payload: LunaxVoiceWakeBridgePayload) => void;
}

export function LunaxVoiceHud({
  variant,
  hidden = false,
  initialStatus,
  onTranscriptCommitted,
  onWakePayload,
}: LunaxVoiceHudProps) {
  const gt = useGT();
  const resolveMsg = useMessages();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const httpBaseUrl = useEnvironmentHttpBaseUrl(primaryEnvironmentId);

  const [status, setStatus] = useState<LunaxVoiceLoopStatus>(
    () => initialStatus ?? createOfflineVoiceLoopStatus(),
  );
  const [listening, setListening] = useState(false);
  const [transcribingFallback, setTranscribingFallback] = useState(false);
  const [continuousVad, setContinuousVad] = useState(true);
  const [visionWakeEnabled, setVisionWakeEnabled] = useState(true);
  const [autoSpeakReplies, setAutoSpeakReplies] = useState<boolean>(
    () => initialStatus?.autoSpeakReplies ?? readStoredAutoSpeakReplies(),
  );
  const [expanded, setExpanded] = useState(variant === "card");
  const [transcript, setTranscript] = useState("");
  const [speakDraft, setSpeakDraft] = useState("");
  const [lastWakeSource, setLastWakeSource] = useState<LunaxVoiceWakeSource | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [browserSpeaking, setBrowserSpeaking] = useState(false);
  const [micEnergyBars, setMicEnergyBars] = useState<readonly number[]>(IDLE_ENERGY_BARS);

  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const micStreamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRafRef = useRef<number | null>(null);
  const speechFallbackActiveRef = useRef(false);
  const listeningRef = useRef(false);
  const lastExternalWakeAtRef = useRef(0);
  const isSpeakingNow = status.state === "speaking" || browserSpeaking;

  const refreshStatus = async () => {
    const next = await fetchVoiceLoopStatus(httpBaseUrl);
    setStatus(next);
    if (typeof next.autoSpeakReplies === "boolean") {
      setAutoSpeakReplies(next.autoSpeakReplies);
    }
  };

  const triggerBargeIn = async (reason: string) => {
    setBrowserSpeaking(false);
    const res = await interruptVoiceLoop(httpBaseUrl, reason);
    if (res.status) {
      setStatus(res.status);
    } else {
      setStatus((prev) =>
        prev.state === "speaking"
          ? {
              ...prev,
              state: "idle",
              activeUtteranceId: null,
              activeTextPreview: null,
              interruptedCount: prev.interruptedCount + 1,
            }
          : prev,
      );
    }
  };

  const stopMicAnalyser = () => {
    if (analyserRafRef.current !== null) {
      window.cancelAnimationFrame(analyserRafRef.current);
      analyserRafRef.current = null;
    }
    const ctx = audioContextRef.current;
    audioContextRef.current = null;
    if (ctx) {
      void ctx.close().catch(() => undefined);
    }
    const stream = micStreamRef.current;
    micStreamRef.current = null;
    if (stream) {
      for (const track of stream.getTracks()) {
        track.stop();
      }
    }
    setMicEnergyBars(IDLE_ENERGY_BARS);
  };

  const startMicAnalyser = async (): Promise<MediaStream | null> => {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      return null;
    }
    try {
      const stream =
        micStreamRef.current ??
        (await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true },
          video: false,
        }));
      if (!listeningRef.current) {
        for (const track of stream.getTracks()) {
          track.stop();
        }
        return null;
      }
      micStreamRef.current = stream;

      const AudioCtx =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx && !audioContextRef.current) {
        const audioContext = new AudioCtx();
        const source = audioContext.createMediaStreamSource(stream);
        const analyser = audioContext.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.72;
        source.connect(analyser);
        audioContextRef.current = audioContext;

        const bins = new Uint8Array(analyser.frequencyBinCount);
        let lastFrameAt = 0;
        const sampleEnergy = (now: number) => {
          if (!listeningRef.current || audioContextRef.current !== audioContext) return;
          if (now - lastFrameAt >= 55) {
            lastFrameAt = now;
            analyser.getByteFrequencyData(bins);
            setMicEnergyBars(computeAnalyserBars(bins, MIC_ENERGY_BAR_COUNT));
          }
          analyserRafRef.current = window.requestAnimationFrame(sampleEnergy);
        };
        analyserRafRef.current = window.requestAnimationFrame(sampleEnergy);
      }
      return stream;
    } catch {
      return null;
    }
  };

  const startMediaRecorderFallback = async () => {
    speechFallbackActiveRef.current = true;
    const stream = await startMicAnalyser();
    if (!stream || !listeningRef.current) {
      listeningRef.current = false;
      setListening(false);
      setLocalError(gt("Mikrofon erişimi veya yerel ses yakalama başlatılamadı."));
      return;
    }
    if (typeof MediaRecorder === "undefined") {
      stopMicAnalyser();
      listeningRef.current = false;
      setListening(false);
      setLocalError(gt("Bu ortamda ses kaydı desteklenmiyor."));
      return;
    }
    try {
      recordedChunksRef.current = [];
      const recorder = new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;
      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          recordedChunksRef.current.push(event.data);
        }
      };
      recorder.onstop = () => {
        const chunks = recordedChunksRef.current;
        recordedChunksRef.current = [];
        mediaRecorderRef.current = null;
        stopMicAnalyser();
        if (chunks.length === 0) return;
        const blob = new Blob(chunks, { type: recorder.mimeType || "audio/webm" });
        const lang =
          typeof navigator !== "undefined" && navigator.language ? navigator.language : "tr-TR";
        setTranscribingFallback(true);
        void transcribeVoiceAudio(httpBaseUrl, { blob, lang })
          .then((result) => {
            if (result.ok && result.text) {
              setLocalError(null);
              setTranscript(result.text);
              onTranscriptCommitted?.(result.text);
            } else if (!result.ok) {
              setLocalError(gt("Yerel ses tanıma servisi yanıt vermedi."));
            }
          })
          .finally(() => {
            setTranscribingFallback(false);
          });
      };
      recorder.start();
    } catch (cause) {
      stopMicAnalyser();
      listeningRef.current = false;
      setListening(false);
      setLocalError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  const stopListening = () => {
    listeningRef.current = false;
    setListening(false);
    const activeRec = recognitionRef.current;
    recognitionRef.current = null;
    if (activeRec) {
      try {
        activeRec.onend = null;
        activeRec.stop();
      } catch {
        // Ignore stop errors if already ended.
      }
    }
    const activeRecorder = mediaRecorderRef.current;
    if (activeRecorder && activeRecorder.state !== "inactive") {
      try {
        activeRecorder.stop();
        return;
      } catch {
        mediaRecorderRef.current = null;
      }
    }
    stopMicAnalyser();
  };

  function startListening(source: LunaxVoiceWakeSource) {
    setLastWakeSource(source);
    setExpanded(true);
    setLocalError(null);

    // Instant barge-in if Lunax is currently speaking!
    if (isSpeakingNow) {
      void triggerBargeIn(`barge-in:${source}`);
    }

    if (recognitionRef.current || mediaRecorderRef.current) {
      return;
    }

    const RecognitionCtor = speechFallbackActiveRef.current ? null : getSpeechRecognitionCtor();
    if (!RecognitionCtor) {
      listeningRef.current = true;
      setListening(true);
      void startMediaRecorderFallback();
      return;
    }

    try {
      const recognition = new RecognitionCtor();
      recognition.continuous = continuousVad;
      recognition.interimResults = true;
      recognition.lang =
        typeof navigator !== "undefined" && navigator.language ? navigator.language : "tr-TR";

      recognition.onspeechstart = () => {
        // Automatic barge-in the instant user speech energy is detected!
        onSpeechBargeIn("vad-barge-in");
      };

      recognition.onresult = (event) => {
        onSpeechBargeIn("speech-barge-in");
        const results = event.results;
        if (!results) return;
        let interim = "";
        let finalText = "";
        const startIdx = event.resultIndex ?? 0;
        for (let i = startIdx; i < results.length; i += 1) {
          const item = results[i];
          const text = item?.[0]?.transcript ?? "";
          if (item?.isFinal) {
            finalText += text;
          } else {
            interim += text;
          }
        }
        const combined = (finalText || interim).trim();
        if (combined.length > 0) {
          setTranscript(combined);
        }
        if (finalText.trim().length > 0) {
          onTranscriptCommitted?.(finalText.trim());
        }
      };

      recognition.onerror = (event) => {
        const code = event.error ?? "unknown";
        if (SPEECH_FALLBACK_ERROR_CODES.has(code)) {
          recognitionRef.current = null;
          try {
            recognition.onend = null;
            recognition.abort();
          } catch {
            // Ignore abort errors during fallback switch.
          }
          if (listeningRef.current) {
            void startMediaRecorderFallback();
          }
          return;
        }
        if (code !== "aborted" && code !== "no-speech") {
          setLocalError(gt("Ses tanıma hatası oluştu."));
        }
      };

      recognition.onend = () => {
        if (listeningRef.current && continuousVad && !speechFallbackActiveRef.current) {
          window.setTimeout(() => {
            if (!listeningRef.current || recognitionRef.current !== recognition) return;
            try {
              recognition.start();
            } catch {
              recognitionRef.current = null;
              listeningRef.current = false;
              setListening(false);
              stopMicAnalyser();
            }
          }, 220);
        } else if (!speechFallbackActiveRef.current) {
          recognitionRef.current = null;
          listeningRef.current = false;
          setListening(false);
          stopMicAnalyser();
        }
      };

      recognitionRef.current = recognition;
      listeningRef.current = true;
      setListening(true);
      void startMicAnalyser();
      recognition.start();
    } catch {
      recognitionRef.current = null;
      listeningRef.current = true;
      setListening(true);
      void startMediaRecorderFallback();
    }
  }

  const onSpeechBargeIn = useEffectEvent((reason: string) => {
    if (isSpeakingNow) {
      void triggerBargeIn(reason);
    }
  });

  const handleWakeSignal = (source: LunaxVoiceWakeSource) => {
    if (isSpeakingNow) {
      startListening(source);
      return;
    }
    if (listeningRef.current) {
      stopListening();
      return;
    }
    startListening(source);
  };

  const onExternalWake = useEffectEvent(
    (source: LunaxVoiceWakeSource, payload?: LunaxVoiceWakeBridgePayload) => {
      if (payload) {
        onWakePayload?.(payload);
      }
      const now = Date.now();
      if (now - lastExternalWakeAtRef.current < EXTERNAL_WAKE_DEDUPE_MS) {
        return;
      }
      lastExternalWakeAtRef.current = now;
      handleWakeSignal(source);
    },
  );

  const onRefreshFromSse = useEffectEvent(() => {
    void refreshStatus();
  });

  const onUnmountCleanup = useEffectEvent(() => {
    stopListening();
  });

  const handleToggleAutoSpeakReplies = async () => {
    const nextValue = !autoSpeakReplies;
    setAutoSpeakReplies(nextValue);
    const result = await updateVoiceLoopConfig(httpBaseUrl, { autoSpeakReplies: nextValue });
    setAutoSpeakReplies(result.autoSpeakReplies);
  };

  const handleSpeakSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const text = speakDraft.trim();
    if (text.length === 0) return;
    setLocalError(null);

    const result = await speakVoiceLoop(httpBaseUrl, text);
    if (result.ok) {
      setSpeakDraft("");
      if (result.status) {
        setStatus(result.status);
      }
      return;
    }

    // Fallback to browser Web Speech synthesis if server TTS endpoint is offline/unavailable.
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      try {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.lang = navigator.language || "tr-TR";
        utterance.onstart = () => setBrowserSpeaking(true);
        utterance.onend = () => setBrowserSpeaking(false);
        utterance.onerror = () => setBrowserSpeaking(false);
        window.speechSynthesis.speak(utterance);
        setBrowserSpeaking(true);
        setSpeakDraft("");
        return;
      } catch {
        // Fall through to report server error.
      }
    }
    setLocalError(result.error ?? gt("Yerel ses sentezi başlatılamadı."));
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes to initial voice-loop status and live SSE events when visible
  useEffect(() => {
    if (hidden || initialStatus !== undefined) return;
    let cancelled = false;
    void fetchVoiceLoopStatus(httpBaseUrl).then((next) => {
      if (!cancelled) {
        setStatus(next);
        if (typeof next.autoSpeakReplies === "boolean") {
          setAutoSpeakReplies(next.autoSpeakReplies);
        }
      }
    });

    if (typeof EventSource === "undefined") {
      return () => {
        cancelled = true;
      };
    }

    const source = new EventSource(resolveVoiceApiUrl(httpBaseUrl, "/api/voice/loop/events"), {
      withCredentials: true,
    });
    source.onmessage = (message) => {
      if (cancelled) return;
      try {
        const parsed: unknown = JSON.parse(message.data);
        if (typeof parsed === "object" && parsed !== null && "type" in parsed) {
          const ev = parsed as { type?: unknown; snapshot?: unknown };
          if (ev.type === "status" && ev.snapshot) {
            const normalized = normalizeVoiceLoopStatus(ev.snapshot);
            setStatus(normalized);
            if (typeof normalized.autoSpeakReplies === "boolean") {
              setAutoSpeakReplies(normalized.autoSpeakReplies);
            }
          } else if (ev.type === "completed" || ev.type === "interrupted") {
            onRefreshFromSse();
          }
        }
      } catch {
        // Ignore malformed SSE frames.
      }
    };
    source.onerror = () => {
      source.close();
    };

    return () => {
      cancelled = true;
      source.close();
    };
  }, [hidden, httpBaseUrl, initialStatus]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes to Electron global voice-wake IPC bridge and keyboard shortcut when visible
  useEffect(() => {
    if (hidden || typeof window === "undefined") return;

    const handleDomWake = (event: Event) => {
      const detail =
        event instanceof CustomEvent && typeof event.detail === "object" && event.detail !== null
          ? (event.detail as LunaxVoiceWakeBridgePayload)
          : undefined;
      onExternalWake("global-hotkey", detail);
    };
    const handleKeydown = (event: KeyboardEvent) => {
      if (isVoiceWakeKeydown(event)) {
        event.preventDefault();
        onExternalWake("keyboard");
      }
    };

    window.addEventListener(LUNAX_VOICE_WAKE_EVENT, handleDomWake);
    window.addEventListener("keydown", handleKeydown);

    const bridge = (window as unknown as { lunaxVoiceBridge?: LunaxVoiceBridgeGlobal })
      .lunaxVoiceBridge;
    const unsubscribeBridge = bridge?.onVoiceWake?.((payload) => {
      onExternalWake("global-hotkey", payload);
    });

    return () => {
      window.removeEventListener(LUNAX_VOICE_WAKE_EVENT, handleDomWake);
      window.removeEventListener("keydown", handleKeydown);
      unsubscribeBridge?.();
    };
  }, [hidden]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- bridges Vision v2 SSE open_palm_wake / radial_menu gestures to wake/barge-in the voice loop
  useEffect(() => {
    if (
      hidden ||
      !visionWakeEnabled ||
      typeof EventSource === "undefined" ||
      initialStatus !== undefined
    ) {
      return;
    }
    const visionSource = new EventSource(
      resolveVoiceApiUrl(httpBaseUrl, "/api/lunax/vision/events"),
      {
        withCredentials: true,
      },
    );
    visionSource.onmessage = (message) => {
      try {
        const parsed: unknown = JSON.parse(message.data);
        if (extractVisionWakeGesture(parsed) !== null) {
          onExternalWake("vision-gesture");
        }
      } catch {
        // Ignore malformed SSE frames.
      }
    };
    visionSource.onerror = () => {
      visionSource.close();
    };
    return () => {
      visionSource.close();
    };
  }, [hidden, httpBaseUrl, initialStatus, visionWakeEnabled]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- releases microphone recognizer when hidden or unmounted
  useEffect(() => {
    if (hidden) return;
    return () => onUnmountCleanup();
  }, [hidden]);

  if (hidden) return null;

  const phase: LunaxVoiceLoopPhase = listening
    ? "listening"
    : isSpeakingNow
      ? "speaking"
      : status.state === "error" || localError !== null
        ? "error"
        : status.state;

  const phaseLabel = resolveMsg(voicePhaseLabel(phase));
  const engineLabel = resolveMsg(formatTtsEngineLabel(status.ttsEngine));

  if (variant === "floating" && !expanded && !listening && !isSpeakingNow) {
    return (
      <div
        data-lunax-voice-hud="floating-pill"
        className="pointer-events-none fixed right-4 bottom-4 z-50 flex items-center"
      >
        <button
          type="button"
          onClick={() => setExpanded(true)}
          aria-label={gt("Lunax Ses Döngüsünü Aç")}
          className="pointer-events-auto inline-flex items-center gap-2 rounded-full border border-border bg-card/95 px-3 py-1.5 text-xs font-medium text-foreground shadow-lg backdrop-blur transition-colors hover:border-primary/50 hover:bg-accent"
        >
          <MicIcon className="size-3.5 text-primary" aria-hidden />
          <span>
            <T>Ses Döngüsü</T>
          </span>
          <span className="hidden rounded bg-muted px-1.5 py-0.5 font-mono text-2xs text-muted-foreground sm:inline">
            {LUNAX_VOICE_HOTKEY_LABEL}
          </span>
        </button>
      </div>
    );
  }

  const content = (
    <div
      data-lunax-voice-hud={variant}
      data-voice-phase={phase}
      className={
        variant === "floating"
          ? "pointer-events-auto flex w-80 max-w-sm flex-col gap-3 rounded-2xl border border-primary/30 bg-card/95 p-4 shadow-2xl backdrop-blur"
          : "flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 sm:p-5"
      }
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <RadioIcon
            className={
              listening || isSpeakingNow
                ? "size-4 shrink-0 text-primary motion-safe:animate-pulse"
                : "size-4 shrink-0 text-primary"
            }
            aria-hidden
          />
          <h2 className="truncate text-sm font-semibold text-foreground">
            <T>Yerel Ses Döngüsü</T>
          </h2>
          <Badge variant={voicePhaseBadgeVariant(phase)} size="sm">
            {phaseLabel}
          </Badge>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <Badge variant="outline" size="sm" className="hidden sm:inline-flex">
            {engineLabel}
          </Badge>
          {variant === "floating" ? (
            <Button
              size="icon-xs"
              variant="ghost"
              aria-label={gt("Ses panelini küçült")}
              onClick={() => setExpanded(false)}
            >
              <XIcon className="size-3.5" aria-hidden />
            </Button>
          ) : null}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          variant={listening ? "destructive" : "default"}
          onClick={() => handleWakeSignal("button")}
        >
          {listening ? <MicOffIcon aria-hidden /> : <MicIcon aria-hidden />}
          {listening ? <T>Dinlemeyi Durdur</T> : <T>Dinlemeye Başla</T>}
        </Button>

        <Button
          size="sm"
          variant={isSpeakingNow ? "destructive" : "outline"}
          disabled={!isSpeakingNow}
          onClick={() => void triggerBargeIn("manual-barge-in")}
        >
          {isSpeakingNow ? <SquareIcon aria-hidden /> : <VolumeXIcon aria-hidden />}
          <T>Kes (Barge-In)</T>
        </Button>

        <Button
          size="sm"
          variant={continuousVad ? "secondary" : "outline"}
          onClick={() => setContinuousVad((prev) => !prev)}
        >
          <Volume2Icon aria-hidden />
          {continuousVad ? <T>Sürekli VAD: Açık</T> : <T>Sürekli VAD: Kapalı</T>}
        </Button>

        <Button
          size="sm"
          variant={visionWakeEnabled ? "secondary" : "outline"}
          onClick={() => setVisionWakeEnabled((prev) => !prev)}
        >
          <HandIcon aria-hidden />
          {visionWakeEnabled ? <T>El Uyandırma: Açık</T> : <T>El Uyandırma: Kapalı</T>}
        </Button>

        <Button
          size="sm"
          variant={autoSpeakReplies ? "secondary" : "outline"}
          onClick={() => void handleToggleAutoSpeakReplies()}
        >
          <HeadphonesIcon aria-hidden />
          {autoSpeakReplies ? <T>Hibrit Sesli Yanıt: Açık</T> : <T>Hibrit Sesli Yanıt: Kapalı</T>}
        </Button>
      </div>

      {listening ? (
        <div
          data-voice-energy-meter="true"
          aria-label={gt("Mikrofon ses seviyesi")}
          className="flex h-7 items-end gap-1 rounded-xl border border-primary/25 bg-primary/5 px-3 py-1.5"
        >
          {MIC_ENERGY_BAR_IDS.map((barId, barIndex) => {
            const level = micEnergyBars[barIndex] ?? 12;
            return (
              <span
                key={barId}
                className="flex-1 rounded-full bg-primary transition-all duration-75"
                style={{ height: `${Math.max(12, Math.min(100, level))}%` }}
              />
            );
          })}
        </div>
      ) : null}

      {transcribingFallback ? (
        <div className="rounded-xl border border-border/70 bg-background/60 px-3 py-1.5 text-2xs text-muted-foreground">
          <T>Yerel ses kaydı yazıya çevriliyor…</T>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2 text-2xs text-muted-foreground">
        <span className="inline-flex items-center gap-1 rounded-md border border-border/70 bg-background/60 px-2 py-0.5 font-mono">
          <KeyboardIcon className="size-3 text-primary" aria-hidden />
          {LUNAX_VOICE_HOTKEY_LABEL}
        </span>
        <span className="rounded-md border border-border/70 bg-background/60 px-2 py-0.5">
          <T>
            Kesinti: <Var>{status.interruptedCount}</Var>
          </T>
        </span>
        {lastWakeSource ? (
          <span className="rounded-md border border-border/70 bg-background/60 px-2 py-0.5 font-mono">
            {lastWakeSource}
          </span>
        ) : null}
      </div>

      {transcript.length > 0 ? (
        <div className="rounded-xl border border-primary/25 bg-primary/5 px-3 py-2 text-xs text-foreground">
          <div className="text-2xs font-medium text-primary">
            <T>Canlı Transkript</T>
          </div>
          <p className="mt-0.5 break-words">{transcript}</p>
        </div>
      ) : null}

      {status.activeTextPreview ? (
        <div className="rounded-xl border border-border/70 bg-background/60 px-3 py-2 text-xs text-muted-foreground">
          <span className="font-medium text-foreground">
            <T>Konuşuluyor:</T>{" "}
          </span>
          {status.activeTextPreview}
        </div>
      ) : null}

      {localError || status.lastError ? (
        <div className="rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
          {localError ?? status.lastError}
        </div>
      ) : null}

      <form onSubmit={(event) => void handleSpeakSubmit(event)} className="flex items-center gap-2">
        <Input
          aria-label={gt("Yerel sesle oku")}
          placeholder={gt("Yerel TTS testi için metin yaz…")}
          value={speakDraft}
          onChange={(event) => setSpeakDraft(event.target.value)}
        />
        <Button type="submit" size="sm" variant="outline" disabled={speakDraft.trim().length === 0}>
          <SendIcon aria-hidden />
          <T>Seslendir</T>
        </Button>
      </form>
    </div>
  );

  if (variant === "floating") {
    return (
      <div className="pointer-events-none fixed right-4 bottom-4 z-50 flex flex-col items-end">
        {content}
      </div>
    );
  }

  return content;
}
