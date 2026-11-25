import {
  DEFAULT_LUNAX_HUB_URL,
  type LunaxCloudHubStatusSnapshot,
} from "@t3tools/shared/lunaxCloudHub";

import { lunaxFetch } from "../components/lunax/LunaxVoiceHud";

export interface LunaxCloudPairingTicket {
  readonly pairingUrl: string;
  readonly pairingAppLink: string;
  readonly directWebUrl: string;
  readonly code: string;
}

type LunaxCloudActionResult<T> =
  | { readonly ok: true; readonly data: T }
  | { readonly ok: false; readonly error: string };

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

export function normalizeLunaxCloudStatus(raw: unknown): LunaxCloudHubStatusSnapshot | null {
  const rec = asRecord(raw);
  if (!rec) return null;
  if (typeof rec.linked !== "boolean" && typeof rec.hubUrl !== "string") {
    return null;
  }
  const tunnelState =
    rec.tunnelState === "running" || rec.tunnelState === "starting" || rec.tunnelState === "error"
      ? rec.tunnelState
      : "stopped";
  return {
    linked: rec.linked === true,
    hubUrl: asString(rec.hubUrl) ?? DEFAULT_LUNAX_HUB_URL,
    hostId: asString(rec.hostId),
    isPrimary: rec.isPrimary !== false,
    role: rec.role === "cloud_fallback" ? "cloud_fallback" : "primary",
    githubLogin: asString(rec.githubLogin),
    avatarUrl: asString(rec.avatarUrl),
    tunnelEnabled: rec.tunnelEnabled === true,
    tunnelState,
    tunnelUrl: asString(rec.tunnelUrl),
    pairingAppLink: asString(rec.pairingAppLink),
    directWebUrl: asString(rec.directWebUrl),
    lastHeartbeatAt: asString(rec.lastHeartbeatAt),
    lastSyncProjectCount:
      typeof rec.lastSyncProjectCount === "number" && Number.isFinite(rec.lastSyncProjectCount)
        ? rec.lastSyncProjectCount
        : 0,
    pendingQueueCount:
      typeof rec.pendingQueueCount === "number" && Number.isFinite(rec.pendingQueueCount)
        ? rec.pendingQueueCount
        : 0,
    cloudflaredAvailable: rec.cloudflaredAvailable !== false,
    error: asString(rec.error),
  };
}

async function readLunaxCloudErrorMessage(response: Response, fallback: string): Promise<string> {
  const rec = asRecord(await response.json().catch(() => null));
  return asString(rec?.message) ?? asString(rec?.error) ?? fallback;
}

export async function openLunaxExternalUrl(url: string): Promise<boolean> {
  if (typeof window === "undefined") {
    return false;
  }
  if (window.desktopBridge) {
    return window.desktopBridge.openExternal(url).catch(() => false);
  }
  return window.open(url, "_blank", "noopener,noreferrer") !== null;
}

export async function fetchLunaxCloudStatus(
  httpBaseUrl: string | null,
  signal?: AbortSignal,
): Promise<LunaxCloudHubStatusSnapshot | null> {
  try {
    const response = await lunaxFetch(
      httpBaseUrl,
      "/api/lunax/cloud/status",
      signal ? { signal } : undefined,
    );
    if (!response.ok) return null;
    const raw: unknown = await response.json().catch(() => null);
    return normalizeLunaxCloudStatus(raw);
  } catch {
    return null;
  }
}

export async function startLunaxGithubOAuth(
  httpBaseUrl: string | null,
  hubUrl: string,
  fallbackError: string,
): Promise<LunaxCloudActionResult<string | null>> {
  try {
    const response = await lunaxFetch(httpBaseUrl, "/api/lunax/cloud/start-oauth", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ hubUrl }),
    });
    if (!response.ok) {
      return { ok: false, error: await readLunaxCloudErrorMessage(response, fallbackError) };
    }
    const rec = asRecord(await response.json().catch(() => null));
    return { ok: true, data: asString(rec?.authUrl) };
  } catch {
    return { ok: false, error: fallbackError };
  }
}

export async function setLunaxCloudTunnelEnabled(
  httpBaseUrl: string | null,
  enabled: boolean,
  fallbackError: string,
): Promise<LunaxCloudActionResult<LunaxCloudHubStatusSnapshot | null>> {
  try {
    const response = await lunaxFetch(httpBaseUrl, "/api/lunax/cloud/tunnel", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ enabled }),
    });
    if (!response.ok) {
      return { ok: false, error: await readLunaxCloudErrorMessage(response, fallbackError) };
    }
    const raw: unknown = await response.json().catch(() => null);
    return { ok: true, data: normalizeLunaxCloudStatus(raw) };
  } catch {
    return { ok: false, error: fallbackError };
  }
}

export async function createLunaxCloudPairingLink(
  httpBaseUrl: string | null,
  fallbackError: string,
): Promise<LunaxCloudActionResult<LunaxCloudPairingTicket | null>> {
  try {
    const response = await lunaxFetch(httpBaseUrl, "/api/lunax/cloud/pairing-link", {
      method: "POST",
    });
    if (!response.ok) {
      return { ok: false, error: await readLunaxCloudErrorMessage(response, fallbackError) };
    }
    const rec = asRecord(await response.json().catch(() => null));
    const pairingUrl = asString(rec?.pairingUrl);
    const pairingAppLink = asString(rec?.pairingAppLink);
    const directWebUrl = asString(rec?.directWebUrl);
    const code = asString(rec?.code);
    if (!pairingUrl || !pairingAppLink || !directWebUrl || !code) {
      return { ok: true, data: null };
    }
    return {
      ok: true,
      data: { pairingUrl, pairingAppLink, directWebUrl, code },
    };
  } catch {
    return { ok: false, error: fallbackError };
  }
}
