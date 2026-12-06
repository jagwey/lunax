import { T, Var } from "gt-react";
import { useEffect, useState, type ReactNode } from "react";

import type { LunaxVisionDetection, LunaxVisionStatusSnapshot } from "./LunaxVisionPanel";

export type LunaxCameraPermission = "granted" | "denied" | "prompt" | "unknown";

/**
 * Reads the browser camera permission without prompting. Falls back to "unknown" where the
 * Permissions API does not know the "camera" name (Electron/Firefox variants).
 */
export function useCameraPermission(): readonly [
  LunaxCameraPermission,
  (next: LunaxCameraPermission) => void,
] {
  const [permission, setPermission] = useState<LunaxCameraPermission>("unknown");

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- mirrors the browser camera permission (and its change events) so the preview can explain a denied camera
  useEffect(() => {
    if (typeof navigator === "undefined" || !navigator.permissions?.query) return;
    let disposed = false;
    let status: PermissionStatus | null = null;
    const sync = () => {
      if (disposed || status === null) return;
      const value = status.state;
      setPermission(
        value === "granted" || value === "denied" || value === "prompt" ? value : "unknown",
      );
    };
    void navigator.permissions
      .query({ name: "camera" as PermissionName })
      .then((result) => {
        status = result;
        sync();
        result.addEventListener("change", sync);
      })
      .catch(() => {});
    return () => {
      disposed = true;
      status?.removeEventListener("change", sync);
    };
  }, []);

  return [permission, setPermission] as const;
}

export type LunaxVisionPreviewMode = "live" | "browser" | "idle";

type HudTone = "live" | "info" | "warning" | "error" | "muted";

const TONE_COLOR: Record<HudTone, string> = {
  live: "var(--primary)",
  info: "var(--info, var(--primary))",
  warning: "var(--warning)",
  error: "var(--error)",
  muted: "var(--muted-foreground)",
};

const HUD_STYLES = `
  @keyframes lunax-vhud-scan { from { transform: translateY(-120%); } to { transform: translateY(520%); } }
  @keyframes lunax-vhud-blink { 0%, 100% { opacity: 1; } 50% { opacity: 0.25; } }
  @keyframes lunax-vhud-spin { to { transform: rotate(360deg); } }
  [data-lunax-vision-hud] [data-vhud-scan] { animation: lunax-vhud-scan 3.6s linear infinite; }
  [data-lunax-vision-hud] [data-vhud-blink] { animation: lunax-vhud-blink 1.2s ease-in-out infinite; }
  [data-lunax-vision-hud] [data-vhud-spin] { transform-box: fill-box; transform-origin: center; animation: lunax-vhud-spin 9s linear infinite; }
  @media (prefers-reduced-motion: reduce) {
    [data-lunax-vision-hud] [data-vhud-scan],
    [data-lunax-vision-hud] [data-vhud-blink],
    [data-lunax-vision-hud] [data-vhud-spin] { animation: none !important; }
  }
`;

function HudChip({
  tone,
  pulse = false,
  children,
}: {
  readonly tone: HudTone;
  readonly pulse?: boolean;
  readonly children: ReactNode;
}) {
  const color = TONE_COLOR[tone];
  return (
    <span
      className="inline-flex max-w-full items-center gap-1.5 truncate rounded-md border bg-background/80 px-2 py-0.5 font-mono text-3xs font-semibold tracking-wider uppercase backdrop-blur-sm"
      style={{ borderColor: `color-mix(in srgb, ${color} 55%, transparent)`, color }}
    >
      <span
        className="size-1.5 shrink-0 rounded-full"
        style={{ backgroundColor: color }}
        {...(pulse ? { "data-vhud-blink": "" } : {})}
      />
      {children}
    </span>
  );
}

function StateChip({
  status,
  mode,
}: {
  readonly status: LunaxVisionStatusSnapshot;
  readonly mode: LunaxVisionPreviewMode;
}) {
  if (mode === "live") {
    return (
      <HudChip tone="live" pulse>
        <T>CANLI · EL İSKELETİ</T>
      </HudChip>
    );
  }
  if (mode === "browser") {
    return (
      <HudChip tone="info" pulse>
        <T>YEREL KAMERA TESTİ</T>
      </HudChip>
    );
  }
  if (status.privacyMuted || status.state === "muted") {
    return (
      <HudChip tone="warning">
        <T>GİZLİLİK KİLİDİ</T>
      </HudChip>
    );
  }
  switch (status.state) {
    case "active":
      return (
        <HudChip tone="live" pulse>
          <T>KARE BEKLENİYOR</T>
        </HudChip>
      );
    case "loading":
      return (
        <HudChip tone="muted" pulse>
          <T>BAĞLANIYOR</T>
        </HudChip>
      );
    case "degraded":
      return (
        <HudChip tone="error">
          <T>KAMERA HATASI</T>
        </HudChip>
      );
    case "offline":
      return (
        <HudChip tone="muted">
          <T>SERVİS ÇEVRİMDIŞI</T>
        </HudChip>
      );
    default:
      return (
        <HudChip tone="muted">
          <T>KAMERA KAPALI</T>
        </HudChip>
      );
  }
}

/** Preview container is aspect-video; the frame inside it is drawn with object-contain. */
const PREVIEW_ASPECT = 16 / 9;

/** Size of the object-contain frame rectangle inside the 16:9 preview, in percent. */
export function containedFrameRect(frameAspect: number | null): { width: number; height: number } {
  if (frameAspect === null || !Number.isFinite(frameAspect) || frameAspect <= 0) {
    return { width: 100, height: 100 };
  }
  return frameAspect >= PREVIEW_ASPECT
    ? { width: 100, height: (PREVIEW_ASPECT / frameAspect) * 100 }
    : { width: (frameAspect / PREVIEW_ASPECT) * 100, height: 100 };
}

function DetectionOverlay({
  detections,
  frameAspect,
}: {
  readonly detections: readonly LunaxVisionDetection[];
  readonly frameAspect: number | null;
}) {
  if (detections.length === 0) return null;
  const rect = containedFrameRect(frameAspect);
  return (
    <div className="absolute inset-0 flex items-center justify-center">
      <div
        data-lunax-vision-detections
        className="relative"
        style={{ width: `${rect.width}%`, height: `${rect.height}%` }}
      >
        {detections.map((detection) => {
          const confidence =
            detection.confidence === null ? null : Math.round(detection.confidence * 100);
          const labelBelow = detection.y < 0.08;
          return (
            <div
              key={`${detection.label}:${detection.x}:${detection.y}`}
              data-lunax-vision-detection={detection.label}
              className="absolute"
              style={{
                left: `${detection.x * 100}%`,
                top: `${detection.y * 100}%`,
                width: `${Math.min(detection.width, 1 - detection.x) * 100}%`,
                height: `${Math.min(detection.height, 1 - detection.y) * 100}%`,
              }}
            >
              <span className="absolute inset-0 rounded-sm border border-primary/40 bg-primary/5" />
              <span className="absolute -top-px -left-px size-2.5 border-t-2 border-l-2 border-primary" />
              <span className="absolute -top-px -right-px size-2.5 border-t-2 border-r-2 border-primary" />
              <span className="absolute -bottom-px -left-px size-2.5 border-b-2 border-l-2 border-primary" />
              <span className="absolute -right-px -bottom-px size-2.5 border-r-2 border-b-2 border-primary" />
              <span
                className={`absolute left-0 max-w-[14rem] truncate rounded-sm bg-primary px-1.5 py-px font-mono text-3xs font-semibold tracking-wider text-primary-foreground uppercase ${labelBelow ? "top-full mt-1" : "bottom-full mb-1"}`}
              >
                {detection.label}
                {confidence === null ? null : <span className="opacity-75"> {confidence}%</span>}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Overlay drawn on top of the camera frame: status, presence, gesture, objects, link and FPS. */
export function LunaxVisionPreviewHud({
  status,
  mode,
  permission,
  detections = [],
  frameAspect = null,
}: {
  readonly status: LunaxVisionStatusSnapshot;
  readonly mode: LunaxVisionPreviewMode;
  readonly permission: LunaxCameraPermission;
  readonly detections?: readonly LunaxVisionDetection[];
  readonly frameAspect?: number | null;
}) {
  const live = mode === "live";
  const tracking = status.state === "active" && !status.privacyMuted;
  const showFps = live && status.fps !== null && status.fps > 0;

  return (
    <div data-lunax-vision-hud aria-hidden="true" className="pointer-events-none absolute inset-0">
      <style>{HUD_STYLES}</style>

      {/* Scanlines */}
      <div
        className="absolute inset-0 opacity-5"
        style={{
          backgroundImage:
            "repeating-linear-gradient(0deg, var(--foreground) 0px, var(--foreground) 1px, transparent 1px, transparent 3px)",
        }}
      />
      {live || mode === "browser" ? (
        <div
          data-vhud-scan
          className="absolute inset-x-0 top-0 h-1/5"
          style={{
            background:
              "linear-gradient(180deg, transparent, color-mix(in srgb, var(--primary) 10%, transparent), transparent)",
          }}
        />
      ) : null}

      {/* Corner brackets */}
      <span className="absolute top-2 left-2 size-5 border-t-2 border-l-2 border-primary/70" />
      <span className="absolute top-2 right-2 size-5 border-t-2 border-r-2 border-primary/70" />
      <span className="absolute bottom-2 left-2 size-5 border-b-2 border-l-2 border-primary/70" />
      <span className="absolute right-2 bottom-2 size-5 border-r-2 border-b-2 border-primary/70" />

      {live ? <DetectionOverlay detections={detections} frameAspect={frameAspect} /> : null}

      {/* Center reticle while tracking */}
      {live ? (
        <svg
          viewBox="-50 -50 100 100"
          className="absolute top-1/2 left-1/2 size-16 -translate-1/2 opacity-60"
        >
          <circle r="30" fill="none" stroke="var(--primary)" strokeWidth="1" strokeOpacity="0.5" />
          <circle
            r="40"
            fill="none"
            stroke="var(--primary)"
            strokeWidth="1.5"
            strokeDasharray="20 80"
            pathLength="100"
            data-vhud-spin
          />
          <path d="M-6 0 H6 M0 -6 V6" stroke="var(--primary)" strokeWidth="1.2" />
        </svg>
      ) : null}

      {/* Top bar */}
      <div className="absolute inset-x-4 top-4 flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <StateChip status={status} mode={mode} />
          {permission === "denied" ? (
            <HudChip tone="error">
              <T>KAMERA İZNİ YOK</T>
            </HudChip>
          ) : null}
        </div>
        {tracking ? (
          <div className="flex min-w-0 flex-wrap items-center justify-end gap-1.5">
            {status.presenceState === "present" ? (
              <HudChip tone="live">
                <T>KULLANICI VAR</T>
              </HudChip>
            ) : status.presenceState === "away" ? (
              <HudChip tone="warning">
                <T>KULLANICI UZAKTA</T>
              </HudChip>
            ) : null}
            {live && detections.length > 0 ? (
              <HudChip tone="info">
                <T>
                  NESNE: <Var>{detections.length}</Var>
                </T>
              </HudChip>
            ) : null}
            {status.activeGesture ? (
              <HudChip tone="info">
                <T>
                  HAREKET: <Var>{status.activeGesture}</Var>
                </T>
              </HudChip>
            ) : (
              <HudChip tone="muted">
                <T>HAREKET YOK</T>
              </HudChip>
            )}
          </div>
        ) : null}
      </div>

      {/* Bottom bar */}
      <div className="absolute inset-x-4 bottom-4 flex items-end justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          {status.state === "offline" ? (
            <HudChip tone="muted">
              <T>BAĞLANTI YOK</T>
            </HudChip>
          ) : status.sidecarConnected ? (
            <HudChip tone="live">
              <T>YAN SERVİS BAĞLI</T>
            </HudChip>
          ) : (
            <HudChip tone="warning">
              <T>YAN SERVİS KOPUK</T>
            </HudChip>
          )}
          {status.cameraName ? <HudChip tone="muted">{status.cameraName}</HudChip> : null}
        </div>
        {showFps ? (
          <HudChip tone="live">
            <T>
              <Var>{Math.round(status.fps ?? 0)}</Var> FPS
            </T>
          </HudChip>
        ) : (
          <HudChip tone="muted">
            <T>FPS --</T>
          </HudChip>
        )}
      </div>
    </div>
  );
}
