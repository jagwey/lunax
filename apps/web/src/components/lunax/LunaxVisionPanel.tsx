import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import { useNavigate } from "@tanstack/react-router";
import { msg, T, useGT, useMessages, Var } from "gt-react";
import {
  ActivityIcon,
  AlertTriangleIcon,
  ArrowLeftIcon,
  CameraIcon,
  CameraOffIcon,
  Code2Icon,
  EyeOffIcon,
  Gamepad2Icon,
  HandIcon,
  LockIcon,
  MousePointerClickIcon,
  OctagonXIcon,
  PlayIcon,
  ShieldCheckIcon,
  SlidersHorizontalIcon,
  SquareIcon,
  TerminalIcon,
  VideoIcon,
  WifiOffIcon,
} from "lucide-react";
import type { CSSProperties } from "react";
import { useEffect, useRef, useState } from "react";

import { openCommandPalette } from "../../commandPaletteBus";
import { isElectron } from "../../env";
import { useNewThreadHandler } from "../../hooks/useHandleNewThread";
import { workspaceAreaProps } from "../../lib/workspaceFocus";
import { lunaxFetchUrl } from "./LunaxVoiceHud";
import { LunaxVisionPreviewHud, useCameraPermission } from "./LunaxVisionPreviewHud";
import { useProjects, useVisibleThreadShells } from "../../state/entities";
import { useEnvironmentHttpBaseUrl, usePrimaryEnvironmentId } from "../../state/environments";
import { sortScopedProjectsForSidebar } from "../Sidebar.logic";
import { Alert, AlertDescription, AlertTitle } from "../ui/alert";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { RefreshIcon } from "../ui/refresh-icon";
import { ScrollArea } from "../ui/scroll-area";
import { SidebarInset } from "../ui/sidebar";
import { Switch } from "../ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../ui/table";
import { WorkspaceBreadcrumb, WorkspaceBreadcrumbItem } from "../WorkspaceBreadcrumb";
import { WorkspacePageContainer } from "../WorkspacePageContainer";
import { WorkspacePageHeader } from "../WorkspacePageHeader";

export type LunaxVisionConnectionState =
  | "loading"
  | "active"
  | "muted"
  | "stopped"
  | "degraded"
  | "offline";

export type LunaxVisionHandProfile = "single_hand" | "two_hand";
export type LunaxVisionPresenceState = "present" | "away";

export interface LunaxVisionStatusSnapshot {
  readonly state: LunaxVisionConnectionState;
  readonly privacyMuted: boolean;
  readonly gameProtection: boolean;
  readonly gameGuardPaused: boolean;
  readonly gameGuardReason: string | null;
  readonly autoGameGuard: boolean | null;
  readonly osControlEnabled: boolean | null;
  readonly autoLockOnDeparture: boolean | null;
  readonly presenceState: LunaxVisionPresenceState | null;
  readonly venvPath: string | null;
  readonly mediapipeAvailable: boolean | null;
  readonly sidecarConnected: boolean;
  readonly profile: LunaxVisionHandProfile;
  readonly smoothing: number | null;
  readonly sensitivity: number | null;
  readonly fps: number | null;
  readonly cameraName: string | null;
  readonly activeGesture: string | null;
  readonly reason: string | null;
  readonly httpStatus: number | null;
}

const DEFAULT_SMOOTHING = 45;
const DEFAULT_SENSITIVITY = 120;
const MIN_SMOOTHING = 0;
const MAX_SMOOTHING = 100;
const MIN_SENSITIVITY = 50;
const MAX_SENSITIVITY = 250;
const VISION_POLL_INTERVAL_MS = 5_000;
const VISION_FRAME_POLL_INTERVAL_MS = 140;
const VISION_SETTINGS_STORAGE_KEY = "lunax.vision_v2_prefs";

export interface LunaxVisionFrameSnapshot {
  readonly available: boolean;
  readonly frameDataUrl: string | null;
  readonly width: number | null;
  readonly height: number | null;
  readonly timestampMs: number | null;
  /** Optional object labels from the sidecar, boxes normalized to 0..1 of the frame. */
  readonly detections?: readonly LunaxVisionDetection[];
}

export interface LunaxVisionDetection {
  readonly label: string;
  readonly confidence: number | null;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

function clampUnit(value: number): number {
  return Math.min(1, Math.max(0, value));
}

/** Parses `detections` / `objects` from a frame payload; tolerant of missing or malformed entries. */
export function parseLunaxVisionDetections(raw: unknown): LunaxVisionDetection[] {
  if (!Array.isArray(raw)) return [];
  const detections: LunaxVisionDetection[] = [];
  for (const entry of raw.slice(0, 24)) {
    const record = readRecord(entry);
    if (!record) continue;
    const label = readStringField(record, ["label", "name", "class"]);
    const box = readRecord(record.box) ?? readRecord(record.bbox) ?? record;
    const x = readFiniteNumberField(box, ["x", "left"]);
    const y = readFiniteNumberField(box, ["y", "top"]);
    const width = readFiniteNumberField(box, ["width", "w"]);
    const height = readFiniteNumberField(box, ["height", "h"]);
    if (!label || x === null || y === null || width === null || height === null) continue;
    if (width <= 0 || height <= 0) continue;
    const confidence = readFiniteNumberField(record, ["confidence", "score"]);
    detections.push({
      label,
      confidence: confidence === null ? null : clampUnit(confidence),
      x: clampUnit(x),
      y: clampUnit(y),
      width: clampUnit(width),
      height: clampUnit(height),
    });
  }
  return detections;
}

async function fetchLunaxVisionFrame(
  httpBaseUrl: string | null,
  signal?: AbortSignal,
): Promise<LunaxVisionFrameSnapshot | null> {
  if (typeof fetch !== "function") {
    return null;
  }
  const url = resolveLunaxVisionUrl(httpBaseUrl, "/api/lunax/vision/frame");
  try {
    const response = await lunaxFetchUrl(url, {
      method: "GET",
      ...(signal ? { signal } : {}),
    });
    if (!response.ok) {
      return null;
    }
    const payload = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    if (!payload) {
      return null;
    }
    const available = payload.available === true;
    const frameDataUrl = typeof payload.frameDataUrl === "string" ? payload.frameDataUrl : null;
    return {
      available: available && frameDataUrl !== null,
      frameDataUrl,
      width: typeof payload.width === "number" ? payload.width : null,
      height: typeof payload.height === "number" ? payload.height : null,
      timestampMs: typeof payload.timestampMs === "number" ? payload.timestampMs : null,
      detections: parseLunaxVisionDetections(payload.detections ?? payload.objects),
    };
  } catch {
    return null;
  }
}

interface LocalVisionPreferences {
  readonly profile: LunaxVisionHandProfile;
  readonly smoothing: number;
  readonly sensitivity: number;
  readonly gameProtection: boolean;
  readonly osControlEnabled: boolean;
  readonly autoLockOnDeparture: boolean;
}

const DEFAULT_LOCAL_VISION_PREFS: LocalVisionPreferences = {
  profile: "single_hand",
  smoothing: DEFAULT_SMOOTHING,
  sensitivity: DEFAULT_SENSITIVITY,
  gameProtection: true,
  osControlEnabled: false,
  autoLockOnDeparture: false,
};

function readLocalVisionPreferences(): LocalVisionPreferences {
  try {
    if (typeof window === "undefined" || !window.localStorage) return DEFAULT_LOCAL_VISION_PREFS;
    const raw = window.localStorage.getItem(VISION_SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_LOCAL_VISION_PREFS;
    const parsed = JSON.parse(raw) as Partial<LocalVisionPreferences>;
    const profile: LunaxVisionHandProfile =
      parsed.profile === "two_hand" ? "two_hand" : "single_hand";
    const smoothing =
      typeof parsed.smoothing === "number" && Number.isFinite(parsed.smoothing)
        ? Math.min(MAX_SMOOTHING, Math.max(MIN_SMOOTHING, Math.round(parsed.smoothing)))
        : DEFAULT_SMOOTHING;
    const sensitivity =
      typeof parsed.sensitivity === "number" && Number.isFinite(parsed.sensitivity)
        ? Math.min(MAX_SENSITIVITY, Math.max(MIN_SENSITIVITY, Math.round(parsed.sensitivity)))
        : DEFAULT_SENSITIVITY;
    const gameProtection =
      typeof parsed.gameProtection === "boolean" ? parsed.gameProtection : true;
    const osControlEnabled =
      typeof parsed.osControlEnabled === "boolean" ? parsed.osControlEnabled : false;
    const autoLockOnDeparture =
      typeof parsed.autoLockOnDeparture === "boolean" ? parsed.autoLockOnDeparture : false;
    return {
      profile,
      smoothing,
      sensitivity,
      gameProtection,
      osControlEnabled,
      autoLockOnDeparture,
    };
  } catch {
    return DEFAULT_LOCAL_VISION_PREFS;
  }
}

function saveLocalVisionPreferences(prefs: LocalVisionPreferences): void {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    window.localStorage.setItem(VISION_SETTINGS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage write failures in restricted environments.
  }
}

function resolveLunaxVisionUrl(httpBaseUrl: string | null, endpointPath: string): string {
  const normalizedPath = endpointPath.startsWith("/") ? endpointPath : `/${endpointPath}`;
  if (!httpBaseUrl) return normalizedPath;
  return `${httpBaseUrl.replace(/\/+$/, "")}${normalizedPath}`;
}

export function createOfflineVisionStatus(
  reason: string | null = null,
  httpStatus: number | null = null,
): LunaxVisionStatusSnapshot {
  return {
    state: "offline",
    privacyMuted: false,
    gameProtection: false,
    gameGuardPaused: false,
    gameGuardReason: null,
    autoGameGuard: null,
    osControlEnabled: null,
    autoLockOnDeparture: null,
    presenceState: null,
    venvPath: null,
    mediapipeAvailable: null,
    sidecarConnected: false,
    profile: "single_hand",
    smoothing: null,
    sensitivity: null,
    fps: null,
    cameraName: null,
    activeGesture: null,
    reason,
    httpStatus,
  };
}

function readRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function readStringField(record: Record<string, unknown>, keys: readonly string[]): string | null {
  for (const key of keys) {
    const candidate = record[key];
    if (typeof candidate === "string" && candidate.trim().length > 0) {
      return candidate.trim();
    }
  }
  return null;
}

function readBooleanField(
  record: Record<string, unknown>,
  keys: readonly string[],
): boolean | null {
  for (const key of keys) {
    const candidate = record[key];
    if (typeof candidate === "boolean") {
      return candidate;
    }
  }
  return null;
}

function readFiniteNumberField(
  record: Record<string, unknown>,
  keys: readonly string[],
): number | null {
  for (const key of keys) {
    const candidate = record[key];
    if (typeof candidate === "number" && Number.isFinite(candidate)) {
      return candidate;
    }
  }
  return null;
}

function parseProfileValue(raw: string | null): LunaxVisionHandProfile {
  if (!raw) return "single_hand";
  const normalized = raw.toLowerCase();
  if (normalized === "two_hand" || normalized === "two-hand" || normalized === "dual") {
    return "two_hand";
  }
  return "single_hand";
}

function normalizeScalePercentage(
  raw: number | null,
  unitRatioThreshold: number,
  min: number,
  max: number,
): number | null {
  if (raw === null) return null;
  const scaled = raw <= unitRatioThreshold ? Math.round(raw * 100) : Math.round(raw);
  return Math.min(max, Math.max(min, scaled));
}

export function normalizeLunaxVisionStatus(
  payload: unknown,
  httpStatus = 200,
): LunaxVisionStatusSnapshot {
  const root = readRecord(payload);
  if (root === null) {
    return createOfflineVisionStatus(null, httpStatus);
  }
  const nested = readRecord(root.vision) ?? readRecord(root.data) ?? root;
  const rawState = readStringField(nested, ["state", "status"])?.toLowerCase() ?? null;
  const privacyMuted =
    readBooleanField(nested, ["privacyMuted", "privacy_muted", "muted"]) ?? false;
  const gameGuardPaused =
    readBooleanField(nested, ["gameGuardPaused", "game_guard_paused"]) ??
    rawState === "paused_game_guard";
  const autoGameGuard = readBooleanField(nested, [
    "autoGameGuard",
    "auto_game_guard",
    "gameGuardEnabled",
  ]);
  const osControlEnabled = readBooleanField(nested, ["osControlEnabled", "os_control_enabled"]);
  const autoLockOnDeparture = readBooleanField(nested, [
    "autoLockOnDeparture",
    "auto_lock_on_departure",
  ]);
  const rawPresenceState = readStringField(nested, [
    "presenceState",
    "presence_state",
    "presence",
  ])?.toLowerCase();
  const presenceState: LunaxVisionPresenceState | null =
    rawPresenceState === "present" ||
    rawPresenceState === "at_desk" ||
    rawPresenceState === "masada"
      ? "present"
      : rawPresenceState === "away" ||
          rawPresenceState === "departed" ||
          rawPresenceState === "uzakta"
        ? "away"
        : null;
  const gameProtection =
    autoGameGuard ??
    readBooleanField(nested, [
      "gameGuardEnabled",
      "gameProtection",
      "game_protection",
      "obsProtection",
      "gameObsGuard",
    ]) ??
    gameGuardPaused;
  const degradedFlag = readBooleanField(nested, ["degraded"]) ?? false;
  const runningFlag = readBooleanField(nested, ["running", "active"]);
  const availableFlag = readBooleanField(nested, ["available", "connected"]);
  const cameraAvailable = readBooleanField(nested, ["cameraAvailable"]);
  const gameGuardReason = gameGuardPaused
    ? readStringField(nested, ["gameGuardReason", "game_guard_reason"])
    : null;
  const reason = readStringField(nested, [
    "lastError",
    "gameGuardReason",
    "reason",
    "message",
    "error",
  ]);

  let state: LunaxVisionConnectionState;
  if (rawState === "offline" || rawState === "disconnected" || rawState === "unavailable") {
    state = "offline";
  } else if (rawState === "degraded" || rawState === "error" || degradedFlag) {
    state = "degraded";
  } else if (
    rawState === "muted" ||
    rawState === "paused" ||
    rawState === "paused_game_guard" ||
    privacyMuted ||
    gameGuardPaused
  ) {
    state = "muted";
  } else if (
    rawState === "stopped" ||
    rawState === "idle" ||
    rawState === "off" ||
    rawState === "starting"
  ) {
    state = "stopped";
  } else if (rawState === "active" || rawState === "running" || rawState === "tracking") {
    state = "active";
  } else if (availableFlag === false) {
    state = "offline";
  } else if (runningFlag === true) {
    state = "active";
  } else if (runningFlag === false) {
    state = "stopped";
  } else {
    state = "stopped";
  }

  const rawFps = readFiniteNumberField(nested, ["fps", "actualFps", "frameRate"]);
  // Never report FPS unless Vision v2 is genuinely active and the server returned a positive finite value.
  const fps = state === "active" && rawFps !== null && rawFps > 0 ? Math.round(rawFps) : null;
  const explicitCameraName =
    state === "offline" ? null : readStringField(nested, ["cameraName", "camera", "deviceName"]);
  const cameraName =
    explicitCameraName ?? (state === "active" && cameraAvailable === true ? "Kamera aktif" : null);
  const rawGesture =
    state === "active"
      ? readStringField(nested, ["activeGesture", "active_gesture", "gesture"])
      : null;
  const activeGesture = rawGesture && rawGesture.toLowerCase() !== "none" ? rawGesture : null;
  const venvPath = state === "offline" ? null : readStringField(nested, ["venvPath", "venv_path"]);
  const mediapipeAvailable =
    state === "offline"
      ? null
      : readBooleanField(nested, ["mediapipeAvailable", "mediapipe_available"]);
  const sidecarConnected =
    readBooleanField(nested, ["sidecarConnected", "sidecar_connected"]) ??
    (state === "active" || state === "muted");

  return {
    state,
    privacyMuted: rawState === "muted" || privacyMuted,
    gameProtection,
    gameGuardPaused,
    gameGuardReason,
    autoGameGuard,
    osControlEnabled,
    autoLockOnDeparture,
    presenceState: state === "offline" ? null : presenceState,
    venvPath,
    mediapipeAvailable,
    sidecarConnected,
    profile: parseProfileValue(
      readStringField(nested, ["handMode", "profile", "handProfile", "hand_profile"]),
    ),
    smoothing: normalizeScalePercentage(
      readFiniteNumberField(nested, ["smoothing", "smoothingFactor"]),
      1,
      MIN_SMOOTHING,
      MAX_SMOOTHING,
    ),
    sensitivity: normalizeScalePercentage(
      readFiniteNumberField(nested, ["sensitivity", "cursorSensitivity"]),
      3,
      MIN_SENSITIVITY,
      MAX_SENSITIVITY,
    ),
    fps,
    cameraName,
    activeGesture,
    reason,
    httpStatus,
  };
}

export async function fetchLunaxVisionStatus(
  httpBaseUrl: string | null,
  signal?: AbortSignal,
): Promise<LunaxVisionStatusSnapshot> {
  if (typeof fetch !== "function") {
    return createOfflineVisionStatus(null, null);
  }
  const url = resolveLunaxVisionUrl(httpBaseUrl, "/api/lunax/vision/status");
  try {
    const response = await lunaxFetchUrl(url, {
      method: "GET",
      ...(signal ? { signal } : {}),
    });
    if (response.status === 404 || response.status === 502 || response.status === 503) {
      return createOfflineVisionStatus(null, response.status);
    }
    const contentType = response.headers.get("content-type") ?? "";
    const parsed: unknown = contentType.includes("application/json")
      ? await response.json().catch(() => null)
      : null;
    if (!response.ok) {
      const record = readRecord(parsed);
      const serverReason = record ? readStringField(record, ["error", "message", "reason"]) : null;
      return {
        ...createOfflineVisionStatus(serverReason, response.status),
        state: "degraded",
      };
    }
    if (parsed === null) {
      return createOfflineVisionStatus(null, response.status);
    }
    return normalizeLunaxVisionStatus(parsed, response.status);
  } catch {
    return createOfflineVisionStatus(null, null);
  }
}

export function useLunaxVisionStatus(initialOverride?: LunaxVisionStatusSnapshot) {
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const httpBaseUrl = useEnvironmentHttpBaseUrl(primaryEnvironmentId);
  const [status, setStatus] = useState<LunaxVisionStatusSnapshot>(
    () => initialOverride ?? createOfflineVisionStatus(),
  );
  const [refreshing, setRefreshing] = useState(false);

  const pollNow = async (signal?: AbortSignal) => {
    setRefreshing(true);
    const next = await fetchLunaxVisionStatus(httpBaseUrl, signal);
    if (!signal?.aborted) {
      setStatus(next);
      setRefreshing(false);
    }
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- polls GET /api/lunax/vision/status while mounted to reflect real camera service state
  useEffect(() => {
    if (initialOverride !== undefined) return;
    let disposed = false;
    let activeController: AbortController | null = null;

    const run = () => {
      if (disposed) return;
      activeController?.abort();
      const controller = new AbortController();
      activeController = controller;
      void fetchLunaxVisionStatus(httpBaseUrl, controller.signal).then((next) => {
        if (!disposed && !controller.signal.aborted) {
          setStatus(next);
        }
      });
    };

    run();
    const timer = window.setInterval(run, VISION_POLL_INTERVAL_MS);
    return () => {
      disposed = true;
      activeController?.abort();
      window.clearInterval(timer);
    };
  }, [httpBaseUrl, initialOverride]);

  return {
    httpBaseUrl,
    status: initialOverride ?? status,
    setStatus,
    refreshing,
    refresh: () => void pollNow(),
  };
}

interface GestureBindingRow {
  readonly id: string;
  readonly name: string;
  readonly gesture: string;
  readonly action: string;
  readonly profile: string;
  readonly safety: string;
}

const GESTURE_BINDINGS: ReadonlyArray<GestureBindingRow> = [
  {
    id: "cursor",
    name: msg("İmleç"),
    gesture: msg("İşaret parmağı ucu serbest hareketi"),
    action: msg("Ekran imlecini yumuşatma filtresi ile taşır"),
    profile: msg("Her ikisi"),
    safety: msg("Ölü bölge + titreşim sönümleme"),
  },
  {
    id: "pinch-left-click",
    name: msg("Kıstır-Dondur Sol Tık"),
    gesture: msg("Başparmak ve işaret parmağı kıstırma"),
    action: msg("İmleci hedefte kilitler ve sol tık / sürükleme uygular"),
    profile: msg("Her ikisi"),
    safety: msg("Kıstırma anında imleç kaymasını dondurur"),
  },
  {
    id: "right-click",
    name: msg("Sağ Tık"),
    gesture: msg("Başparmak ve orta parmak kıstırma"),
    action: msg("Bağlam menüsünü ve ikincil işlemleri açar"),
    profile: msg("Her ikisi"),
    safety: msg("Kısa bekleme eşiği ile yanlış tetik koruması"),
  },
  {
    id: "double-click",
    name: msg("Çift Tık"),
    gesture: msg("Arka arkaya iki hızlı başparmak + işaret kıstırması"),
    action: msg("Dosya, klasör veya satır açma komutu gönderir"),
    profile: msg("Her ikisi"),
    safety: msg("320 ms pencere içi çift kıstırma"),
  },
  {
    id: "clutch-pause",
    name: msg("Debriyaj Duraklatma"),
    gesture: msg("Kapalı yumruk tutuşu (iki elde yardımcı el yumruğu)"),
    action: msg("İmleç ve tıklamayı anlık duraklatarak eli yeniden konumlandırır"),
    profile: msg("Her ikisi"),
    safety: msg("Bırakıldığında yumuşak devam"),
  },
  {
    id: "air-scroll",
    name: msg("Hava Kaydırma"),
    gesture: msg("İşaret ve orta parmak bitişik dikey/yatay hareket"),
    action: msg("Kod editörü, sohbet geçmişi ve belgelerde kaydırma yapar"),
    profile: msg("Her ikisi"),
    safety: msg("İvme sınırlı pürüzsüz tekerlek"),
  },
  {
    id: "spider-window",
    name: msg("Örümcek / Pencere Taşı & Fırlat"),
    gesture: msg("Başparmak, işaret ve serçe parmak açık tutuş + sürükleme"),
    action: msg("Etkin pencereyi sürükler, ekran kenarına yaslar veya monitör değiştirir"),
    profile: msg("İki El Üretim"),
    safety: msg("Yalnızca pencere başlık bölgesi kilidi ile"),
  },
  {
    id: "lunax-radial",
    name: msg("Lunax Radyal Menü"),
    gesture: msg("Açık avuç kameraya dönük 600 ms sabit tutuş"),
    action: msg("Lunax Core hızlı komut ve mod geçiş radyal menüsünü açar"),
    profile: msg("Her ikisi"),
    safety: msg("Gizlilik susturmada devre dışı"),
  },
  {
    id: "estop",
    name: msg("Acil Durdur E-STOP"),
    gesture: msg("Çift el çapraz veya üç parmak uzun basılı tutma"),
    action: msg("Tüm Vision v2 girişlerini anında keser ve gizlilik kilidine geçer"),
    profile: msg("Her ikisi"),
    safety: msg("Her durumda en yüksek öncelik"),
  },
];

export function visionBadgeVariant(
  state: LunaxVisionConnectionState,
): "success" | "warning" | "error" | "secondary" | "outline" {
  switch (state) {
    case "active":
      return "success";
    case "muted":
      return "warning";
    case "degraded":
      return "error";
    case "stopped":
      return "secondary";
    case "offline":
    case "loading":
      return "outline";
  }
}

export function visionStateSummaryCopy(state: LunaxVisionConnectionState): string {
  switch (state) {
    case "active":
      return msg("Vision v2 etkin");
    case "muted":
      return msg("Gizlilik susturma etkin");
    case "stopped":
      return msg("Vision v2 durduruldu");
    case "degraded":
      return msg("Vision v2 kısıtlı / kamera hatası");
    case "offline":
    case "loading":
      return msg("Kamera servisi çevrimdışı / kapalı");
  }
}

export function LunaxVisionPanel({
  initialStatusOverride,
}: {
  readonly initialStatusOverride?: LunaxVisionStatusSnapshot;
} = {}) {
  const gt = useGT();
  const resolveMsg = useMessages();
  const navigate = useNavigate();
  const projects = useProjects();
  const threads = useVisibleThreadShells();
  const handleNewThread = useNewThreadHandler();
  const { httpBaseUrl, status, setStatus, refreshing, refresh } =
    useLunaxVisionStatus(initialStatusOverride);

  const [prefs, setPrefs] = useState<LocalVisionPreferences>(readLocalVisionPreferences);
  const [commandPending, setCommandPending] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<{
    readonly tone: "info" | "warning" | "error" | "success";
    readonly message: string;
  } | null>(null);
  const [liveFrame, setLiveFrame] = useState<{
    readonly frameDataUrl: string;
    readonly width: number | null;
    readonly height: number | null;
    readonly detections: readonly LunaxVisionDetection[];
  } | null>(null);
  const [browserPreviewActive, setBrowserPreviewActive] = useState(false);
  const [browserPreviewError, setBrowserPreviewError] = useState<string | null>(null);
  const browserVideoRef = useRef<HTMLVideoElement | null>(null);
  const browserStreamRef = useRef<MediaStream | null>(null);
  const [cameraPermission, setCameraPermission] = useCameraPermission();

  const stopBrowserPreview = () => {
    const stream = browserStreamRef.current;
    if (stream !== null) {
      for (const track of stream.getTracks()) {
        track.stop();
      }
      browserStreamRef.current = null;
    }
    if (browserVideoRef.current !== null) {
      browserVideoRef.current.srcObject = null;
    }
    setBrowserPreviewActive(false);
  };

  const startBrowserPreview = async () => {
    setBrowserPreviewError(null);
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setBrowserPreviewError(gt("Bu ortamda tarayıcı kamerası API'si kullanılamıyor."));
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      browserStreamRef.current = stream;
      setBrowserPreviewActive(true);
      if (browserVideoRef.current !== null) {
        browserVideoRef.current.srcObject = stream;
        void browserVideoRef.current.play().catch(() => {});
      }
    } catch (error) {
      if (error instanceof Error && error.name === "NotAllowedError") {
        setCameraPermission("denied");
      }
      setBrowserPreviewError(
        error instanceof Error
          ? error.message
          : gt("Kamera izni verilmedi veya cihaz başka bir uygulama tarafından kullanılıyor."),
      );
    }
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Attaches an active local camera MediaStream to the preview <video> element and releases tracks on unmount.
  useEffect(() => {
    if (browserPreviewActive && browserVideoRef.current && browserStreamRef.current) {
      browserVideoRef.current.srcObject = browserStreamRef.current;
      void browserVideoRef.current.play().catch(() => {});
    }
  }, [browserPreviewActive]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Releases browser camera stream tracks cleanly on unmount so hardware camera LED turns off.
  useEffect(() => {
    return () => {
      const stream = browserStreamRef.current;
      if (stream !== null) {
        for (const track of stream.getTracks()) {
          track.stop();
        }
        browserStreamRef.current = null;
      }
    };
  }, []);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Polls /api/lunax/vision/frame while Vision v2 is actively tracking and unmuted to render live camera + hand skeleton feed.
  useEffect(() => {
    if (initialStatusOverride !== undefined || status.state !== "active" || status.privacyMuted) {
      return;
    }
    let disposed = false;
    let inFlight = false;
    let activeController: AbortController | null = null;

    const pullFrame = () => {
      if (disposed || inFlight) return;
      inFlight = true;
      const controller = new AbortController();
      activeController = controller;
      void fetchLunaxVisionFrame(httpBaseUrl, controller.signal)
        .then((next) => {
          if (disposed || controller.signal.aborted) return;
          if (next?.available && next.frameDataUrl) {
            setLiveFrame({
              frameDataUrl: next.frameDataUrl,
              width: next.width,
              height: next.height,
              detections: next.detections ?? [],
            });
          } else {
            setLiveFrame(null);
          }
        })
        .finally(() => {
          inFlight = false;
        });
    };

    pullFrame();
    const timer = window.setInterval(pullFrame, VISION_FRAME_POLL_INTERVAL_MS);
    return () => {
      disposed = true;
      activeController?.abort();
      window.clearInterval(timer);
    };
  }, [httpBaseUrl, initialStatusOverride, status.privacyMuted, status.state]);

  const displayedLiveFrame = status.state === "active" && !status.privacyMuted ? liveFrame : null;

  const effectiveProfile =
    status.state === "active" || status.state === "muted" || status.state === "stopped"
      ? status.profile
      : prefs.profile;
  const effectiveSmoothing = status.smoothing ?? prefs.smoothing;
  const effectiveSensitivity = status.sensitivity ?? prefs.sensitivity;
  const effectiveGameProtection =
    status.state !== "offline" && status.autoGameGuard !== null
      ? status.autoGameGuard
      : status.state === "active" || status.state === "muted"
        ? status.gameProtection
        : prefs.gameProtection;
  const effectiveOsControlEnabled =
    status.state !== "offline" && status.osControlEnabled !== null
      ? status.osControlEnabled
      : prefs.osControlEnabled;
  const effectiveAutoLockOnDeparture =
    status.state !== "offline" && status.autoLockOnDeparture !== null
      ? status.autoLockOnDeparture
      : prefs.autoLockOnDeparture;

  const activeProjects = projects.filter((project) => project.archivedAt == null);
  const recentProject =
    sortScopedProjectsForSidebar(activeProjects, threads, "updated_at")[0] ?? null;
  const latestThread =
    [...threads]
      .filter((thread) => thread.archivedAt == null)
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))[0] ?? null;

  const postVisionCommand = async (
    actionId: string,
    endpointPath: string,
    body: Record<string, unknown> | null,
    successMessage: string,
    parseResponseAsStatus = true,
  ) => {
    if (actionId === "start" || actionId === "stop" || actionId === "estop") {
      stopBrowserPreview();
    }
    setCommandPending(actionId);
    setActionFeedback(null);
    const url = resolveLunaxVisionUrl(httpBaseUrl, endpointPath);
    try {
      const response = await lunaxFetchUrl(url, {
        method: "POST",
        ...(body !== null ? { headers: { "Content-Type": "application/json" } } : {}),
        ...(body !== null ? { body: JSON.stringify(body) } : {}),
      });
      if (!response.ok) {
        setActionFeedback({
          tone: "warning",
          message: gt(
            "Vision v2 servisi yanıt vermedi (HTTP {code}). Arka uç servisi çevrimdışı veya kısıtlı olabilir.",
            { code: response.status },
          ),
        });
        setCommandPending(null);
        return;
      }
      if (parseResponseAsStatus) {
        const contentType = response.headers.get("content-type") ?? "";
        if (contentType.includes("application/json")) {
          const payload: unknown = await response.json().catch(() => null);
          if (payload !== null) {
            setStatus(normalizeLunaxVisionStatus(payload, response.status));
          }
        }
      }
      setActionFeedback({ tone: "success", message: successMessage });
      refresh();
    } catch {
      setActionFeedback({
        tone: "warning",
        message: gt(
          "Vision v2 arka uç servisine bağlanılamadı. Servis çevrimdışı / kapalı görünüyor; yerel tercihler korundu.",
        ),
      });
    }
    setCommandPending(null);
  };

  const applyPreferences = (patch: Partial<LocalVisionPreferences>) => {
    const next: LocalVisionPreferences = { ...prefs, ...patch };
    setPrefs(next);
    saveLocalVisionPreferences(next);
    const oneEuroMinCutoff = Number((2.4 - (next.smoothing / 100) * 2.0).toFixed(2));
    if (status.state !== "offline") {
      void postVisionCommand(
        "config",
        "/api/lunax/vision/config",
        {
          handMode: next.profile,
          oneEuroMinCutoff,
          sensitivity: Number((next.sensitivity / 100).toFixed(2)),
          gameGuardEnabled: next.gameProtection,
          autoGameGuard: next.gameProtection,
          osControlEnabled: next.osControlEnabled,
          autoLockOnDeparture: next.autoLockOnDeparture,
        },
        gt("Vision v2 yapılandırması güncellendi."),
        false,
      );
    } else {
      setActionFeedback({
        tone: "info",
        message: gt(
          "Ayar tercihi yerel olarak kaydedildi; Vision v2 servisi açıldığında uygulanır.",
        ),
      });
    }
  };

  const handleOpenCoding = () => {
    if (latestThread !== null) {
      void navigate({
        to: "/$environmentId/$threadId",
        params: { environmentId: latestThread.environmentId, threadId: latestThread.id },
      });
      return;
    }
    if (recentProject !== null) {
      void handleNewThread(scopeProjectRef(recentProject.environmentId, recentProject.id));
      return;
    }
    openCommandPalette({ open: "add-project" });
  };

  const smoothingRatio = (effectiveSmoothing - MIN_SMOOTHING) / (MAX_SMOOTHING - MIN_SMOOTHING);
  const smoothingSliderStyle = {
    "--settings-slider-progress": `${smoothingRatio * 100}%`,
    "--settings-slider-fill-offset": `${0.5 - smoothingRatio}rem`,
  } as CSSProperties;

  const sensitivityRatio =
    (effectiveSensitivity - MIN_SENSITIVITY) / (MAX_SENSITIVITY - MIN_SENSITIVITY);
  const sensitivitySliderStyle = {
    "--settings-slider-progress": `${sensitivityRatio * 100}%`,
    "--settings-slider-fill-offset": `${0.5 - sensitivityRatio}rem`,
  } as CSSProperties;

  const contentArea = workspaceAreaProps(
    "vision",
    1,
    gt("Lunax Vision v2 Kamera ve El Kontrol Merkezi"),
  );
  const statusLabel = resolveMsg(visionStateSummaryCopy(status.state));

  return (
    <SidebarInset
      {...contentArea}
      role="main"
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
        <WorkspacePageHeader electron={isElectron} className="border-b">
          <WorkspaceBreadcrumb ariaLabel={gt("Vision v2 gezinme")} className="flex-1">
            <WorkspaceBreadcrumbItem current>
              <h1 className="flex items-center gap-2 truncate text-sm font-semibold text-foreground">
                <HandIcon className="size-4 shrink-0 text-primary" aria-hidden />
                <span className="truncate">
                  <T>Lunax Vision v2: Kamera &amp; El Kontrol Merkezi</T>
                </span>
              </h1>
            </WorkspaceBreadcrumbItem>
          </WorkspaceBreadcrumb>
          <div className="flex shrink-0 items-center gap-2">
            {status.gameGuardPaused ? (
              <Badge variant="warning" size="default" data-testid="vision-game-guard-badge">
                <Gamepad2Icon className="size-3.5" aria-hidden />
                {status.gameGuardReason ? (
                  <T>
                    Oyun/OBS Koruması Duraklatıldı: <Var>{status.gameGuardReason}</Var>
                  </T>
                ) : (
                  <T>Oyun/OBS Koruması Duraklatıldı</T>
                )}
              </Badge>
            ) : null}
            {status.presenceState !== null ? (
              <Badge
                variant={status.presenceState === "present" ? "success" : "warning"}
                size="default"
                data-testid="vision-presence-badge"
              >
                {status.presenceState === "present" ? <T>Masada</T> : <T>Uzakta</T>}
              </Badge>
            ) : null}
            <Badge variant={visionBadgeVariant(status.state)} size="default">
              {statusLabel}
            </Badge>
            <Button size="sm" variant="outline" onClick={() => void navigate({ to: "/lunax" })}>
              <ArrowLeftIcon />
              <T>Lunax Ana Ekrana Dön</T>
            </Button>
            <Button size="sm" variant="default" onClick={handleOpenCoding}>
              <Code2Icon />
              <T>Kodlama Alanına Geç</T>
            </Button>
          </div>
        </WorkspacePageHeader>

        <ScrollArea className="min-h-0 flex-1">
          <WorkspacePageContainer width="expanded">
            {/* Live status banner */}
            <Alert
              variant={
                status.state === "active"
                  ? "success"
                  : status.state === "muted"
                    ? "warning"
                    : status.state === "degraded"
                      ? "error"
                      : "default"
              }
            >
              {status.state === "offline" || status.state === "loading" ? (
                <WifiOffIcon aria-hidden />
              ) : status.state === "degraded" ? (
                <AlertTriangleIcon aria-hidden />
              ) : status.gameGuardPaused && !status.privacyMuted ? (
                <Gamepad2Icon aria-hidden />
              ) : status.state === "muted" ? (
                <EyeOffIcon aria-hidden />
              ) : (
                <CameraIcon aria-hidden />
              )}
              <AlertTitle>
                {status.gameGuardPaused && !status.privacyMuted ? (
                  <T>Oyun/OBS Koruması Duraklatıldı</T>
                ) : (
                  statusLabel
                )}
              </AlertTitle>
              <AlertDescription>
                {status.state === "offline" || status.state === "loading" ? (
                  <T>
                    /api/lunax/vision/status uç noktasına ulaşılamıyor. Kamera akışı kapalıdır;
                    yapay FPS veya sahte el algılama verisi gösterilmez.
                  </T>
                ) : status.state === "degraded" ? (
                  (status.reason ?? (
                    <T>
                      Vision v2 arka ucu kısıtlı modda yanıt verdi. Kamera izinlerini veya servis
                      günlüklerini kontrol edin.
                    </T>
                  ))
                ) : status.state === "stopped" ? (
                  <T>
                    Vision v2 servisi erişilebilir ancak el takibi şu anda durduruldu. Başlat ile
                    oturumu açabilirsiniz.
                  </T>
                ) : status.gameGuardPaused && !status.privacyMuted ? (
                  status.gameGuardReason ? (
                    <T>
                      Otomatik Oyun/OBS koruması etkin (<Var>{status.gameGuardReason}</Var>). Tam
                      ekran oyun veya yayın yakalama sonlandığında OS girişleri otomatik devam eder.
                    </T>
                  ) : (
                    <T>
                      Otomatik Oyun/OBS koruması etkin. Tam ekran oyun veya yayın yakalama
                      sonlandığında OS girişleri otomatik devam eder.
                    </T>
                  )
                ) : status.state === "muted" ? (
                  <T>
                    Gizlilik susturma etkin. Kamera takibi ve el hareketleri geçici olarak askıya
                    alındı.
                  </T>
                ) : (
                  <T>
                    Vision v2 etkin. El hareketleri seçili profil ve güvenlik eşikleriyle izleniyor.
                  </T>
                )}
              </AlertDescription>
            </Alert>

            {/* Live camera + hand skeleton HUD preview */}
            <section className="flex flex-col gap-3 rounded-2xl border border-primary/25 bg-card p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <VideoIcon className="size-4 text-primary" aria-hidden />
                  <div>
                    <h2 className="text-sm font-semibold text-foreground">
                      <T>Canlı Kamera &amp; El İskeleti Önizlemesi</T>
                    </h2>
                    <p className="text-xs text-muted-foreground">
                      <T>
                        El noktalarını, pinç kilidini ve kamera açınızı gerçek zamanlı olarak
                        buradan izleyin.
                      </T>
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {displayedLiveFrame ? (
                    <Badge variant="success" size="sm">
                      {status.fps !== null ? (
                        <T>
                          CANLI · <Var>{status.fps}</Var> FPS
                        </T>
                      ) : (
                        <T>CANLI KAMERA</T>
                      )}
                    </Badge>
                  ) : browserPreviewActive ? (
                    <Badge variant="default" size="sm">
                      <T>Tarayıcı Testi Açık</T>
                    </Badge>
                  ) : status.privacyMuted ? (
                    <Badge variant="warning" size="sm">
                      <T>Gizlilik Kilidi</T>
                    </Badge>
                  ) : (
                    <Badge variant="outline" size="sm">
                      <T>Kamera Beklemede</T>
                    </Badge>
                  )}

                  {browserPreviewActive ? (
                    <Button size="xs" variant="outline" onClick={stopBrowserPreview}>
                      <CameraOffIcon />
                      <T>Testi Kapat</T>
                    </Button>
                  ) : status.state !== "active" ? (
                    <Button size="xs" variant="outline" onClick={() => void startBrowserPreview()}>
                      <CameraIcon />
                      <T>Tarayıcı Kamera Testi</T>
                    </Button>
                  ) : null}
                </div>
              </div>

              <div className="relative mx-auto aspect-video w-full max-w-3xl overflow-hidden rounded-xl border border-primary/25 bg-background">
                {displayedLiveFrame ? (
                  <>
                    <img
                      src={displayedLiveFrame.frameDataUrl}
                      alt={gt("Lunax Vision v2 canlı kamera ve el iskeleti önizlemesi")}
                      className="size-full object-contain"
                    />
                  </>
                ) : browserPreviewActive ? (
                  <>
                    <video
                      ref={browserVideoRef}
                      autoPlay
                      playsInline
                      muted
                      className="size-full -scale-x-100 object-contain"
                    />
                    <span className="pointer-events-none absolute bottom-12 left-1/2 -translate-x-1/2 rounded-md bg-card/85 px-2 py-0.5 text-2xs text-muted-foreground">
                      <T>El kontrolü için Başlat&apos;a basın</T>
                    </span>
                  </>
                ) : (
                  <div
                    className="flex size-full flex-col items-center justify-center gap-3 px-6 pt-12 pb-14 text-center"
                    style={{
                      backgroundImage:
                        "linear-gradient(color-mix(in srgb, var(--primary) 7%, transparent) 1px, transparent 1px), linear-gradient(90deg, color-mix(in srgb, var(--primary) 7%, transparent) 1px, transparent 1px)",
                      backgroundSize: "28px 28px",
                      backgroundPosition: "center",
                    }}
                  >
                    <span className="inline-flex size-12 items-center justify-center rounded-2xl border border-border bg-card text-primary">
                      {status.privacyMuted ? (
                        <EyeOffIcon className="size-6" aria-hidden />
                      ) : cameraPermission === "denied" ? (
                        <CameraOffIcon className="size-6 text-destructive" aria-hidden />
                      ) : status.state === "offline" ? (
                        <WifiOffIcon className="size-6 text-muted-foreground" aria-hidden />
                      ) : status.state === "degraded" ? (
                        <AlertTriangleIcon className="size-6 text-warning" aria-hidden />
                      ) : (
                        <CameraIcon className="size-6" aria-hidden />
                      )}
                    </span>
                    <div className="max-w-md space-y-1">
                      <p className="text-sm font-medium text-foreground">
                        {status.privacyMuted ? (
                          <T>Gizlilik Susturma Etkin: Kamera Görüntüsü Kapatıldı</T>
                        ) : cameraPermission === "denied" ? (
                          <T>Kamera izni reddedildi</T>
                        ) : status.state === "active" ? (
                          <T>Kamera karesi alınıyor…</T>
                        ) : status.state === "loading" ? (
                          <T>Vision v2 durumu okunuyor…</T>
                        ) : status.state === "offline" ? (
                          <T>Vision servisi çevrimdışı</T>
                        ) : status.state === "degraded" ? (
                          <T>Kamera açılamadı</T>
                        ) : (
                          <T>Kamera Önizlemesi Kapalı</T>
                        )}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {status.privacyMuted ? (
                          <T>
                            Gizlilik nedeniyle tüm görüntüler durduruldu. Devam etmek için
                            Susturmayı Kaldır&apos;a basın.
                          </T>
                        ) : cameraPermission === "denied" ? (
                          <T>
                            Windows Ayarları &gt; Gizlilik ve güvenlik &gt; Kamera bölümünden
                            masaüstü uygulamalarına kamera izni verip tekrar deneyin.
                          </T>
                        ) : status.state === "offline" ? (
                          <T>
                            Lunax sunucusundaki Vision v2 yan servisine ulaşılamıyor. Başlat ile
                            servisi açmayı deneyin.
                          </T>
                        ) : status.state === "degraded" && status.reason ? (
                          <Var>{status.reason}</Var>
                        ) : status.state === "active" ? (
                          <T>
                            Vision v2 yan servisinden ilk canlı kare ve MediaPipe el iskeleti
                            bekleniyor.
                          </T>
                        ) : (
                          <T>
                            Kamerayı açıp el hareketleriyle kontrolü görmek için Başlat&apos;a basın
                            veya hızlı Tarayıcı Kamera Testi&apos;ni kullanın.
                          </T>
                        )}
                      </p>
                    </div>
                    {status.state !== "active" && !status.privacyMuted ? (
                      <div className="flex flex-wrap items-center justify-center gap-2">
                        <Button
                          size="sm"
                          disabled={commandPending !== null}
                          onClick={() =>
                            void postVisionCommand(
                              "start",
                              "/api/lunax/vision/start",
                              null,
                              gt("Vision v2 başlatma isteği gönderildi."),
                            )
                          }
                        >
                          <PlayIcon />
                          <T>Kamerayı Aç &amp; Vision Başlat</T>
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => void startBrowserPreview()}
                        >
                          <VideoIcon />
                          <T>Sadece Kamerayı Gör (Test)</T>
                        </Button>
                      </div>
                    ) : null}
                  </div>
                )}

                <LunaxVisionPreviewHud
                  status={status}
                  mode={displayedLiveFrame ? "live" : browserPreviewActive ? "browser" : "idle"}
                  permission={cameraPermission}
                  detections={displayedLiveFrame?.detections ?? []}
                  frameAspect={
                    displayedLiveFrame?.width && displayedLiveFrame.height
                      ? displayedLiveFrame.width / displayedLiveFrame.height
                      : null
                  }
                />
              </div>

              {browserPreviewError ? (
                <p
                  role="status"
                  className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
                >
                  {browserPreviewError}
                </p>
              ) : null}
            </section>

            {/* Primary controls & real telemetry */}
            <section className="grid gap-5 lg:grid-cols-12">
              <div className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-5 lg:col-span-7">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-semibold text-foreground">
                      <T>Kamera &amp; Güvenlik Kontrolleri</T>
                    </h2>
                    <p className="text-xs text-muted-foreground">
                      <T>Vision v2 motorunu başlatın, durdurun veya gizlilik kilidine alın.</T>
                    </p>
                  </div>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label={gt("Vision durumunu yenile")}
                    disabled={refreshing}
                    onClick={refresh}
                  >
                    <RefreshIcon size="sm" refreshing={refreshing} />
                  </Button>
                </div>

                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="default"
                    disabled={commandPending !== null || status.state === "active"}
                    onClick={() =>
                      void postVisionCommand(
                        "start",
                        "/api/lunax/vision/start",
                        null,
                        gt("Vision v2 başlatma isteği gönderildi."),
                      )
                    }
                  >
                    <PlayIcon />
                    <T>Başlat</T>
                  </Button>

                  <Button
                    size="sm"
                    variant="outline"
                    disabled={commandPending !== null || status.state === "stopped"}
                    onClick={() =>
                      void postVisionCommand(
                        "stop",
                        "/api/lunax/vision/stop",
                        null,
                        gt("Vision v2 durdurma isteği gönderildi."),
                      )
                    }
                  >
                    <SquareIcon />
                    <T>Durdur</T>
                  </Button>

                  <Button
                    size="sm"
                    variant={status.privacyMuted ? "warning-outline" : "outline"}
                    disabled={commandPending !== null}
                    onClick={() =>
                      void postVisionCommand(
                        "mute",
                        "/api/lunax/vision/mute",
                        { muted: !status.privacyMuted },
                        status.privacyMuted
                          ? gt("Gizlilik susturma kaldırıldı.")
                          : gt("Gizlilik susturma etkinleştirildi."),
                      )
                    }
                  >
                    <EyeOffIcon />
                    {status.privacyMuted ? <T>Susturmayı Kaldır</T> : <T>Gizlilik Sustur</T>}
                  </Button>

                  <Button
                    size="sm"
                    variant={effectiveGameProtection ? "secondary" : "outline"}
                    disabled={commandPending !== null}
                    onClick={() => applyPreferences({ gameProtection: !effectiveGameProtection })}
                  >
                    <Gamepad2Icon />
                    <T>Oyun/OBS Koruması</T>
                  </Button>

                  <Button
                    size="sm"
                    variant="destructive-outline"
                    disabled={commandPending !== null}
                    onClick={() =>
                      void postVisionCommand(
                        "estop",
                        "/api/lunax/vision/stop",
                        null,
                        gt("Acil Durdur (E-STOP) komutu gönderildi."),
                      )
                    }
                  >
                    <OctagonXIcon />
                    <T>Acil Durdur E-STOP</T>
                  </Button>
                </div>

                {actionFeedback ? (
                  <p
                    role="status"
                    className="rounded-lg border border-border bg-muted/60 px-3 py-2 text-xs text-muted-foreground"
                  >
                    {actionFeedback.message}
                  </p>
                ) : null}

                {/* Honest telemetry cards */}
                <div className="grid grid-cols-2 gap-3 pt-1 sm:grid-cols-4">
                  <div className="rounded-xl border border-border/80 bg-background/70 p-3">
                    <div className="text-2xs font-medium text-muted-foreground">
                      <T>Servis Durumu</T>
                    </div>
                    <div className="mt-1 truncate text-sm font-semibold text-foreground">
                      {status.state === "active" ? (
                        <T>Etkin</T>
                      ) : status.state === "muted" ? (
                        <T>Susturuldu</T>
                      ) : status.state === "stopped" ? (
                        <T>Durduruldu</T>
                      ) : status.state === "degraded" ? (
                        <T>Kısıtlı</T>
                      ) : (
                        <T>Çevrimdışı</T>
                      )}
                    </div>
                  </div>
                  <div className="rounded-xl border border-border/80 bg-background/70 p-3">
                    <div className="text-2xs font-medium text-muted-foreground">
                      <T>Kamera</T>
                    </div>
                    <div className="mt-1 truncate text-sm font-semibold text-foreground">
                      {status.cameraName ?? <T>Kapalı</T>}
                    </div>
                  </div>
                  <div className="rounded-xl border border-border/80 bg-background/70 p-3">
                    <div className="text-2xs font-medium text-muted-foreground">
                      <T>Kare Hızı</T>
                    </div>
                    <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-foreground">
                      {status.fps !== null ? (
                        <T>
                          <Var>{status.fps}</Var> FPS
                        </T>
                      ) : (
                        "--"
                      )}
                    </div>
                  </div>
                  <div className="rounded-xl border border-border/80 bg-background/70 p-3">
                    <div className="text-2xs font-medium text-muted-foreground">
                      <T>Aktif Hareket</T>
                    </div>
                    <div className="mt-1 truncate text-sm font-semibold text-foreground">
                      {status.activeGesture ?? "--"}
                    </div>
                  </div>
                </div>

                {/* Native Rust runtime & OS control status strip */}
                <div className="flex flex-col gap-2 rounded-xl border border-border/80 bg-background/70 p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-medium text-foreground">
                      <TerminalIcon className="size-3.5 text-primary" aria-hidden />
                      <T>Yerel Görüntü Motoru (Rust)</T>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge
                        variant={
                          status.venvPath && status.mediapipeAvailable === true
                            ? "success"
                            : status.venvPath
                              ? "secondary"
                              : status.state === "offline"
                                ? "outline"
                                : "warning"
                        }
                        size="sm"
                      >
                        {status.venvPath && status.mediapipeAvailable === true ? (
                          <T>Hazır</T>
                        ) : status.venvPath ? (
                          <T>Motor Algılandı</T>
                        ) : status.state === "offline" ? (
                          <T>Çevrimdışı</T>
                        ) : (
                          <T>Kurulum Gerekli</T>
                        )}
                      </Badge>
                      <Badge
                        variant={
                          effectiveOsControlEnabled &&
                          !status.gameGuardPaused &&
                          !status.privacyMuted
                            ? "success"
                            : "outline"
                        }
                        size="sm"
                      >
                        {effectiveOsControlEnabled ? (
                          <T>Win32 OS Kontrolü Açık</T>
                        ) : (
                          <T>Salt İzleme (Güvenli)</T>
                        )}
                      </Badge>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-2xs text-muted-foreground">
                    <span className="truncate font-mono text-foreground/90">
                      {status.venvPath ?? "lunax-vision"}
                    </span>
                    <span>
                      {status.mediapipeAvailable === true ? (
                        <T>MediaPipe hazır</T>
                      ) : status.mediapipeAvailable === false ? (
                        <T>MediaPipe doğrulanmadı</T>
                      ) : (
                        <T>Bağlantı bekleniyor</T>
                      )}
                    </span>
                  </div>
                  {status.mediapipeAvailable === false && status.state !== "offline" ? (
                    <div className="rounded-md bg-muted/60 px-2.5 py-1.5 font-mono text-2xs text-muted-foreground">
                      <T>
                        Model dizini: <Var>{"~/.lunax/models/hand_landmarker.task"}</Var>
                      </T>
                    </div>
                  ) : null}
                </div>
              </div>

              {/* Hand profile & smoothing/sensitivity tuning */}
              <div className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-5 lg:col-span-5">
                <div className="flex items-center gap-2">
                  <SlidersHorizontalIcon className="size-4 text-primary" aria-hidden />
                  <h2 className="text-sm font-semibold text-foreground">
                    <T>El Profili &amp; Hassasiyet Ayarları</T>
                  </h2>
                </div>

                <div
                  role="radiogroup"
                  aria-label={gt("El kontrol profili")}
                  className="grid gap-2.5 sm:grid-cols-2"
                >
                  <button
                    type="button"
                    role="radio"
                    aria-checked={effectiveProfile === "single_hand"}
                    onClick={() => applyPreferences({ profile: "single_hand" })}
                    className={`flex flex-col gap-1 rounded-xl border p-3 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring ${
                      effectiveProfile === "single_hand"
                        ? "border-primary bg-primary/10 text-foreground"
                        : "border-border bg-background/60 text-foreground hover:bg-accent/50"
                    }`}
                  >
                    <span className="text-xs font-semibold">
                      <T>Tek El Ergonomik</T>
                    </span>
                    <span className="text-2xs text-muted-foreground">
                      <T>Tek baskın el ile imleç, tıklama, kaydırma ve radyal menü.</T>
                    </span>
                  </button>

                  <button
                    type="button"
                    role="radio"
                    aria-checked={effectiveProfile === "two_hand"}
                    onClick={() => applyPreferences({ profile: "two_hand" })}
                    className={`flex flex-col gap-1 rounded-xl border p-3 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring ${
                      effectiveProfile === "two_hand"
                        ? "border-primary bg-primary/10 text-foreground"
                        : "border-border bg-background/60 text-foreground hover:bg-accent/50"
                    }`}
                  >
                    <span className="text-xs font-semibold">
                      <T>İki El Üretim</T>
                    </span>
                    <span className="text-2xs text-muted-foreground">
                      <T>Baskın el hassas imleç, yardımcı el debriyaj ve pencere yönetimi.</T>
                    </span>
                  </button>
                </div>

                <div className="flex flex-col gap-3">
                  <div className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <label htmlFor="vision-smoothing" className="font-medium text-foreground">
                        <T>Yumuşatma (Titreme Sönümleme)</T>
                      </label>
                      <output
                        htmlFor="vision-smoothing"
                        className="rounded-md bg-muted px-2 py-0.5 font-mono text-xs tabular-nums text-foreground"
                      >
                        {effectiveSmoothing}%
                      </output>
                    </div>
                    <input
                      id="vision-smoothing"
                      type="range"
                      aria-label={gt("Yumuşatma")}
                      className="settings-slider w-full"
                      min={MIN_SMOOTHING}
                      max={MAX_SMOOTHING}
                      step={5}
                      value={effectiveSmoothing}
                      style={smoothingSliderStyle}
                      onChange={(event) => {
                        const value = Number(event.currentTarget.value);
                        if (Number.isFinite(value)) {
                          applyPreferences({ smoothing: value });
                        }
                      }}
                    />
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <label htmlFor="vision-sensitivity" className="font-medium text-foreground">
                        <T>İmleç Hassasiyeti</T>
                      </label>
                      <output
                        htmlFor="vision-sensitivity"
                        className="rounded-md bg-muted px-2 py-0.5 font-mono text-xs tabular-nums text-foreground"
                      >
                        {effectiveSensitivity}%
                      </output>
                    </div>
                    <input
                      id="vision-sensitivity"
                      type="range"
                      aria-label={gt("İmleç hassasiyeti")}
                      className="settings-slider w-full"
                      min={MIN_SENSITIVITY}
                      max={MAX_SENSITIVITY}
                      step={10}
                      value={effectiveSensitivity}
                      style={sensitivitySliderStyle}
                      onChange={(event) => {
                        const value = Number(event.currentTarget.value);
                        if (Number.isFinite(value)) {
                          applyPreferences({ sensitivity: value });
                        }
                      }}
                    />
                  </div>

                  <div className="flex items-center justify-between gap-3 rounded-xl border border-border/80 bg-background/60 px-3.5 py-2.5">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <MousePointerClickIcon className="size-4 shrink-0 text-primary" aria-hidden />
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-foreground">
                          <T>OS Uzamsal Kontrol (Win32)</T>
                        </div>
                        <div className="text-2xs text-muted-foreground">
                          <T>
                            İmleç, tıklama, kaydırma ve pencere yönetimini Windows üzerinde uygular
                            (varsayılan güvenli kapalı).
                          </T>
                        </div>
                      </div>
                    </div>
                    <Switch
                      aria-label={gt("OS uzamsal kontrol (Win32)")}
                      checked={effectiveOsControlEnabled}
                      onCheckedChange={(checked) => applyPreferences({ osControlEnabled: checked })}
                    />
                  </div>

                  <div className="flex items-center justify-between gap-3 rounded-xl border border-border/80 bg-background/60 px-3.5 py-2.5">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <ShieldCheckIcon className="size-4 shrink-0 text-primary" aria-hidden />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-foreground">
                          <T>Otomatik Oyun/OBS Koruması</T>
                          {status.gameGuardPaused ? (
                            <Badge variant="warning" size="sm">
                              {status.gameGuardReason ?? <T>Duraklatıldı</T>}
                            </Badge>
                          ) : null}
                        </div>
                        <div className="text-2xs text-muted-foreground">
                          <T>
                            Tam ekran oyun veya aktif OBS yakalamada hareketleri otomatik duraklatır
                            ve çıkınca devam eder.
                          </T>
                        </div>
                      </div>
                    </div>
                    <Switch
                      aria-label={gt("Otomatik oyun ve OBS koruması")}
                      checked={effectiveGameProtection}
                      onCheckedChange={(checked) => applyPreferences({ gameProtection: checked })}
                    />
                  </div>

                  <div
                    data-testid="vision-auto-lock-card"
                    className="flex items-center justify-between gap-3 rounded-xl border border-border/80 bg-background/60 px-3.5 py-2.5"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <LockIcon className="size-4 shrink-0 text-primary" aria-hidden />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-foreground">
                          <T>Masadan Kalkınca PC Otomatik Kilitle</T>
                          {status.presenceState !== null ? (
                            <Badge
                              variant={status.presenceState === "present" ? "success" : "warning"}
                              size="sm"
                            >
                              {status.presenceState === "present" ? <T>Masada</T> : <T>Uzakta</T>}
                            </Badge>
                          ) : null}
                        </div>
                        <div className="text-2xs text-muted-foreground">
                          <T>
                            Kamera masadan ayrıldığınızı algıladığında Windows oturumunu otomatik
                            olarak kilitler.
                          </T>
                        </div>
                      </div>
                    </div>
                    <Switch
                      aria-label={gt("Masadan kalkınca PC otomatik kilitle")}
                      checked={effectiveAutoLockOnDeparture}
                      onCheckedChange={(checked) =>
                        applyPreferences({ autoLockOnDeparture: checked })
                      }
                    />
                  </div>
                </div>
              </div>
            </section>

            {/* Turkish gesture dictionary & binding table */}
            <section className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ActivityIcon className="size-4 text-primary" aria-hidden />
                  <h2 className="text-sm font-semibold text-foreground">
                    <T>El Hareketi Sözlüğü &amp; Komut Atamaları</T>
                  </h2>
                </div>
                <Badge variant="outline" size="sm">
                  <T>
                    <Var>{GESTURE_BINDINGS.length}</Var> tanımlı hareket
                  </T>
                </Badge>
              </div>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>
                      <T>Komut</T>
                    </TableHead>
                    <TableHead>
                      <T>El Hareketi</T>
                    </TableHead>
                    <TableHead>
                      <T>Sistem Etkisi</T>
                    </TableHead>
                    <TableHead>
                      <T>Profil</T>
                    </TableHead>
                    <TableHead>
                      <T>Güvenlik / Koruma</T>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {GESTURE_BINDINGS.map((row) => (
                    <TableRow key={row.id}>
                      <TableCell>
                        <span className="font-medium text-foreground">{resolveMsg(row.name)}</span>
                      </TableCell>
                      <TableCell>
                        <span className="block whitespace-normal text-muted-foreground">
                          {resolveMsg(row.gesture)}
                        </span>
                      </TableCell>
                      <TableCell>
                        <span className="block whitespace-normal text-foreground">
                          {resolveMsg(row.action)}
                        </span>
                      </TableCell>
                      <TableCell>
                        <Badge variant="secondary" size="sm">
                          {resolveMsg(row.profile)}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <span className="block whitespace-normal text-muted-foreground">
                          {resolveMsg(row.safety)}
                        </span>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </section>
          </WorkspacePageContainer>
        </ScrollArea>
      </div>
    </SidebarInset>
  );
}
