export const DEFAULT_LUNAX_HUB_URL = "https://lunax-hub.nakis-sitesi.workers.dev";

export interface LunaxCloudProjectSyncEntry {
  readonly id?: string;
  readonly name: string;
  readonly githubFullName: string | null;
  readonly cloneUrl: string | null;
  readonly defaultBranch: string;
  readonly isPrivate?: boolean;
  readonly localPath: string;
  readonly description?: string | null;
}

export interface LunaxCloudHubStatusSnapshot {
  readonly linked: boolean;
  readonly hubUrl: string;
  readonly hostId: string | null;
  readonly isPrimary: boolean;
  readonly role: "primary" | "cloud_fallback";
  readonly githubLogin: string | null;
  readonly avatarUrl: string | null;
  readonly tunnelEnabled: boolean;
  readonly tunnelState: "stopped" | "starting" | "running" | "error";
  readonly tunnelUrl: string | null;
  readonly pairingAppLink: string | null;
  readonly directWebUrl: string | null;
  readonly lastHeartbeatAt: string | null;
  readonly lastSyncProjectCount: number;
  readonly pendingQueueCount: number;
  readonly cloudflaredAvailable: boolean;
  readonly error: string | null;
}
