import { msg, T, useGT, useMessages, Var } from "gt-react";
import {
  HandIcon,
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

export type LunaxVoiceLoopPhase = "idle" | "listening" | "speaking" | "error" | "offline";
export type LunaxVoiceWakeSource =
  | "global-hotkey"
  | "keyboard"
  | "vision-gesture"
  | "button"
  | "barge-in";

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
}

export interface LunaxVoiceWakeBridgePayload {
  readonly source: string;
  readonly accelerator: string;
  readonly triggeredAt: string;
}

interface LunaxVoiceBridgeGlobal {
  readonly onVoiceWake?: (listener: (payload: LunaxVoiceWakeBridgePayload) => void) => () => void;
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

const VISION_WAKE_GESTURES = new Set([
  "open_palm",
  "open_palm_wake",
  "pinch",
  "pinch_click",
  "pinch_drag",
  "radial_menu",
  "voice_wake",
]);

const EXTERNAL_WAKE_DEDUPE_MS = 180;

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
}

export function LunaxVoiceHud({
  variant,
  hidden = false,
  initialStatus,
  onTranscriptCommitted,
}: LunaxVoiceHudProps) {
  const gt = useGT();
  const resolveMsg = useMessages();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const httpBaseUrl = useEnvironmentHttpBaseUrl(primaryEnvironmentId);

  const [status, setStatus] = useState<LunaxVoiceLoopStatus>(
    () => initialStatus ?? createOfflineVoiceLoopStatus(),
  );
  const [listening, setListening] = useState(false);
  const [continuousVad, setContinuousVad] = useState(true);
  const [visionWakeEnabled, setVisionWakeEnabled] = useState(true);
  const [expanded, setExpanded] = useState(variant === "card");
  const [transcript, setTranscript] = useState("");
  const [speakDraft, setSpeakDraft] = useState("");
  const [lastWakeSource, setLastWakeSource] = useState<LunaxVoiceWakeSource | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [browserSpeaking, setBrowserSpeaking] = useState(false);

  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const listeningRef = useRef(false);
  const lastExternalWakeAtRef = useRef(0);
  const isSpeakingNow = status.state === "speaking" || browserSpeaking;

  const refreshStatus = async () => {
    const next = await fetchVoiceLoopStatus(httpBaseUrl);
    setStatus(next);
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
  };

  function startListening(source: LunaxVoiceWakeSource) {
    setLastWakeSource(source);
    setExpanded(true);
    setLocalError(null);

    // Instant barge-in if Lunax is currently speaking!
    if (isSpeakingNow) {
      void triggerBargeIn(`barge-in:${source}`);
    }

    const RecognitionCtor = getSpeechRecognitionCtor();
    if (!RecognitionCtor) {
      setLocalError(gt("Tarayıcı konuşma tanıma API'si bu ortamda kullanılamıyor."));
      return;
    }

    if (recognitionRef.current) {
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
        if (code !== "aborted" && code !== "no-speech") {
          setLocalError(gt("Ses tanıma hatası: {code}", { code }));
        }
      };

      recognition.onend = () => {
        if (listeningRef.current && continuousVad) {
          window.setTimeout(() => {
            if (!listeningRef.current || recognitionRef.current !== recognition) return;
            try {
              recognition.start();
            } catch {
              recognitionRef.current = null;
              listeningRef.current = false;
              setListening(false);
            }
          }, 220);
        } else {
          recognitionRef.current = null;
          listeningRef.current = false;
          setListening(false);
        }
      };

      recognitionRef.current = recognition;
      listeningRef.current = true;
      setListening(true);
      recognition.start();
    } catch (cause) {
      recognitionRef.current = null;
      listeningRef.current = false;
      setListening(false);
      setLocalError(cause instanceof Error ? cause.message : String(cause));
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

  const onExternalWake = useEffectEvent((source: LunaxVoiceWakeSource) => {
    const now = Date.now();
    if (now - lastExternalWakeAtRef.current < EXTERNAL_WAKE_DEDUPE_MS) {
      return;
    }
    lastExternalWakeAtRef.current = now;
    handleWakeSignal(source);
  });

  const onRefreshFromSse = useEffectEvent(() => {
    void refreshStatus();
  });

  const onUnmountCleanup = useEffectEvent(() => {
    stopListening();
  });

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
      if (!cancelled) setStatus(next);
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
            setStatus(normalizeVoiceLoopStatus(ev.snapshot));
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

    const handleDomWake = () => onExternalWake("global-hotkey");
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
    const unsubscribeBridge = bridge?.onVoiceWake?.(() => {
      onExternalWake("global-hotkey");
    });

    return () => {
      window.removeEventListener(LUNAX_VOICE_WAKE_EVENT, handleDomWake);
      window.removeEventListener("keydown", handleKeydown);
      unsubscribeBridge?.();
    };
  }, [hidden]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- bridges Vision v2 SSE open_palm_wake / pinch gestures to wake/barge-in the voice loop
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
          aria-label={gt("Lunax Ses Döngüsünü Aç ({hotkey})", { hotkey: LUNAX_VOICE_HOTKEY_LABEL })}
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
      </div>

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
