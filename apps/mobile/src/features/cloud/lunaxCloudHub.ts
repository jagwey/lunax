import { DEFAULT_LUNAX_HUB_URL } from "@t3tools/shared/lunaxCloudHub";
import * as SecureStore from "expo-secure-store";
import * as WebBrowser from "expo-web-browser";

const CLOUD_HUB_SESSION_KEY = "lunax.cloud.hub.session.v1";

export interface LunaxCloudHubSession {
  readonly hubUrl: string;
  readonly sessionToken: string;
  readonly githubLogin: string;
  readonly avatarUrl: string | null;
}

export interface LunaxCloudHubHost {
  readonly id: string;
  readonly label: string;
  readonly role: string;
  readonly isPrimary: boolean;
  readonly platform: string | null;
  readonly version: string | null;
  readonly hasTunnel: boolean;
  readonly online: boolean;
  readonly lastSeenAt: string | null;
}

export interface LunaxCloudHubProject {
  readonly id: string;
  readonly name: string;
  readonly githubFullName: string | null;
  readonly defaultBranch: string;
  readonly isPrivate: boolean;
  readonly hasHostSync: boolean;
  readonly hasGithub: boolean;
  readonly pinned: boolean;
}

export interface LunaxCloudHubDashboard {
  readonly primaryHost: LunaxCloudHubHost | null;
  readonly hosts: ReadonlyArray<LunaxCloudHubHost>;
  readonly projects: ReadonlyArray<LunaxCloudHubProject>;
  readonly githubError: string | null;
}

function normalizeHubUrl(raw?: string | null): string {
  const trimmed = raw?.trim().replace(/\/+$/g, "") ?? "";
  if (!trimmed) return DEFAULT_LUNAX_HUB_URL;
  return /^https?:\/\//i.test(trimmed) ? trimmed : DEFAULT_LUNAX_HUB_URL;
}

export async function loadCloudHubSession(): Promise<LunaxCloudHubSession | null> {
  try {
    const raw = await SecureStore.getItemAsync(CLOUD_HUB_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (typeof parsed.sessionToken !== "string" || typeof parsed.githubLogin !== "string") {
      return null;
    }
    return {
      hubUrl: normalizeHubUrl(typeof parsed.hubUrl === "string" ? parsed.hubUrl : undefined),
      sessionToken: parsed.sessionToken,
      githubLogin: parsed.githubLogin,
      avatarUrl: typeof parsed.avatarUrl === "string" ? parsed.avatarUrl : null,
    };
  } catch {
    return null;
  }
}

async function saveCloudHubSession(session: LunaxCloudHubSession): Promise<void> {
  await SecureStore.setItemAsync(CLOUD_HUB_SESSION_KEY, JSON.stringify(session));
}

export async function signInToCloudHubWithGitHub(
  hubUrlInput?: string,
  redirectScheme = "lunax://cloud-auth",
): Promise<LunaxCloudHubSession> {
  const hubUrl = normalizeHubUrl(hubUrlInput);
  const authUrl = `${hubUrl}/auth/github?client=mobile&redirect=${encodeURIComponent(redirectScheme)}`;
  const result = await WebBrowser.openAuthSessionAsync(authUrl, redirectScheme);
  if (result.type !== "success" || !result.url) {
    throw new Error("GitHub ile giriş iptal edildi.");
  }

  const callbackUrl = new URL(result.url);
  const code = callbackUrl.searchParams.get("code")?.trim() ?? "";
  if (!code) {
    throw new Error("GitHub dönüş kodu alınamadı.");
  }

  const response = await fetch(`${hubUrl}/api/auth/exchange`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code }),
  });
  const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok || typeof payload.token !== "string") {
    throw new Error(
      typeof payload.message === "string" ? payload.message : "Lunax Cloud oturumu açılamadı.",
    );
  }
  const user = (payload.user as Record<string, unknown> | undefined) ?? {};
  const session: LunaxCloudHubSession = {
    hubUrl,
    sessionToken: payload.token,
    githubLogin: typeof user.githubLogin === "string" ? user.githubLogin : "github-user",
    avatarUrl: typeof user.avatarUrl === "string" ? user.avatarUrl : null,
  };
  await saveCloudHubSession(session);
  return session;
}

export async function signOutFromCloudHub(session: LunaxCloudHubSession | null): Promise<void> {
  if (session) {
    await fetch(`${session.hubUrl}/api/auth/logout`, {
      method: "POST",
      headers: { Authorization: `Bearer ${session.sessionToken}` },
    }).catch(() => undefined);
  }
  await SecureStore.deleteItemAsync(CLOUD_HUB_SESSION_KEY).catch(() => undefined);
}

export async function fetchCloudHubDashboard(
  session: LunaxCloudHubSession,
): Promise<LunaxCloudHubDashboard> {
  const headers = { Authorization: `Bearer ${session.sessionToken}` };
  const [meRes, projRes] = await Promise.all([
    fetch(`${session.hubUrl}/api/me`, { headers }),
    fetch(`${session.hubUrl}/api/projects`, { headers }),
  ]);

  if (meRes.status === 401) {
    await SecureStore.deleteItemAsync(CLOUD_HUB_SESSION_KEY).catch(() => undefined);
    throw new Error("Oturum süresi doldu, tekrar GitHub ile giriş yap.");
  }
  if (!meRes.ok) {
    throw new Error(`Bulut durumu alınamadı (HTTP ${meRes.status}).`);
  }

  const meJson = (await meRes.json()) as {
    readonly hosts?: ReadonlyArray<LunaxCloudHubHost>;
    readonly primaryHost?: LunaxCloudHubHost | null;
  };
  const projJson = projRes.ok
    ? ((await projRes.json()) as {
        readonly projects?: ReadonlyArray<LunaxCloudHubProject>;
        readonly githubError?: string | null;
      })
    : { projects: [], githubError: null };

  return {
    primaryHost: meJson.primaryHost ?? null,
    hosts: Array.isArray(meJson.hosts) ? meJson.hosts : [],
    projects: Array.isArray(projJson.projects) ? projJson.projects : [],
    githubError: projJson.githubError ?? null,
  };
}

/** Every address the account's computers last reported to the hub, newest tunnel included. */
export async function fetchCloudHubAddresses(
  session: LunaxCloudHubSession,
): Promise<ReadonlyArray<string>> {
  const response = await fetch(`${session.hubUrl}/api/me`, {
    headers: { Authorization: `Bearer ${session.sessionToken}` },
  });
  if (!response.ok) return [];
  const { hosts } = (await response.json()) as {
    readonly hosts?: ReadonlyArray<{
      readonly tunnelUrl?: string | null;
      readonly tailscaleUrl?: string | null;
      readonly lanUrls?: ReadonlyArray<string>;
    }>;
  };
  const addresses = (hosts ?? []).flatMap((host) => [
    host.tunnelUrl,
    host.tailscaleUrl,
    ...(host.lanUrls ?? []),
  ]);
  return [...new Set(addresses.filter((address) => typeof address === "string"))];
}

export async function mintCloudHubHostPairing(
  session: LunaxCloudHubSession,
  hostId: string,
): Promise<{
  readonly pairingUrl: string;
  readonly tunnelUrl: string;
  readonly code: string;
}> {
  const res = await fetch(
    `${session.hubUrl}/api/hosts/${encodeURIComponent(hostId)}/mint-pairing`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${session.sessionToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ clientKind: "mobile" }),
    },
  );
  const payload = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok || typeof payload.pairingUrl !== "string" || typeof payload.code !== "string") {
    throw new Error(
      typeof payload.message === "string"
        ? payload.message
        : "Ana bilgisayara uzaktan bağlantı bileti alınamadı.",
    );
  }
  return {
    pairingUrl: payload.pairingUrl,
    tunnelUrl: typeof payload.tunnelUrl === "string" ? payload.tunnelUrl : "",
    code: payload.code,
  };
}

export async function openCloudHubPortal(hubUrl?: string): Promise<void> {
  await WebBrowser.openBrowserAsync(normalizeHubUrl(hubUrl));
}
