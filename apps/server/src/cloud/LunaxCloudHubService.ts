// @effect-diagnostics nodeBuiltinImport:off globalTimers:off -- Manages the local cloudflared quick tunnel, atomic ~/.lunax/cloud-hub.json persistence, and Git remote inspection.
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeUtil from "node:util";

import * as HostProcess from "@t3tools/shared/HostProcess";
import {
  DEFAULT_LUNAX_HUB_URL,
  type LunaxCloudHubStatusSnapshot,
  type LunaxCloudProjectSyncEntry,
} from "@t3tools/shared/lunaxCloudHub";
import { buildPairingAppLink } from "@t3tools/shared/remote";
import { getServeStatus } from "@t3tools/tailscale";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

import packageJson from "../../package.json" with { type: "json" };
import * as EnvironmentAuth from "../auth/EnvironmentAuth.ts";
import * as ServerConfig from "../config.ts";
import * as PublicTunnel from "../environment/PublicTunnel.ts";
import * as ServerEnvironment from "../environment/ServerEnvironment.ts";
import * as LunaxMdnsAdvertiser from "../network/LunaxMdnsAdvertiser.ts";
import { resolveLunaxHomeDir } from "../orchestration-v2/LunaxBrain.ts";
import * as ProjectStoreV2 from "../orchestration-v2/ProjectStore.ts";

const execFileAsync = NodeUtil.promisify(NodeChildProcess.execFile);

const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;
const HEARTBEAT_INTERVAL_MS = 25 * 1000;
const BRIDGE_NONCE_TTL_MS = 120 * 1000;
const BRIDGE_TIMESTAMP_WINDOW_MS = 60 * 1000;
const TUNNEL_STARTUP_WAIT_MS = 12 * 1000;
/** Quick-tunnel liveness probe: the process can outlive its trycloudflare hostname. */
const TUNNEL_PROBE_INTERVAL_MS = 60 * 1000;
const TUNNEL_PROBE_RETRY_MS = 15 * 1000;
const TUNNEL_PROBE_TIMEOUT_MS = 8 * 1000;
/** A freshly issued hostname can take a few seconds to resolve in DNS. */
const TUNNEL_PROBE_GRACE_MS = 20 * 1000;
const TUNNEL_PROBE_MAX_FAILURES = 3;
/** Issues quick-tunnel addresses: while it is unreachable a restart only loses the current one. */
const QUICK_TUNNEL_API_URL = "https://api.trycloudflare.com/";
const MAX_OFFLINE_QUEUE_ITEMS = 200;
const MAX_OFFLINE_PROMPT_CHARS = 16_000;

/** A command the hub queued for this host while it was offline. */
export interface LunaxCloudOfflineCommand {
  readonly id: string;
  readonly prompt: string;
  readonly createdAt: string;
  readonly source: string;
  readonly targetThreadId?: string;
}

const OfflineCommandSchema = Schema.Struct({
  id: Schema.String,
  prompt: Schema.String,
  createdAt: Schema.String,
  source: Schema.optional(Schema.String),
  targetThreadId: Schema.optional(Schema.NullOr(Schema.String)),
});
const decodeOfflineCommandExit = Schema.decodeUnknownExit(OfflineCommandSchema);

/** Decodes the hub's `pendingQueue` payload, dropping malformed entries. */
export function decodeOfflineQueue(raw: unknown): ReadonlyArray<LunaxCloudOfflineCommand> {
  if (!Array.isArray(raw)) return [];
  const out: Array<LunaxCloudOfflineCommand> = [];
  for (const entry of raw) {
    const decoded = decodeOfflineCommandExit(entry);
    if (Exit.isFailure(decoded)) continue;
    const item = decoded.value;
    const id = item.id.trim();
    const prompt = item.prompt.trim();
    if (id.length === 0 || prompt.length === 0) continue;
    const targetThreadId = item.targetThreadId?.trim();
    const source = item.source?.trim();
    out.push({
      id,
      prompt: prompt.slice(0, MAX_OFFLINE_PROMPT_CHARS),
      createdAt: item.createdAt,
      source: source !== undefined && source.length > 0 ? source : "cloud",
      ...(targetThreadId ? { targetThreadId } : {}),
    });
  }
  return out;
}

/** Merges new commands into the queue by id, keeping at most the newest `max`. */
export function mergeOfflineQueue(
  current: ReadonlyArray<LunaxCloudOfflineCommand>,
  incoming: ReadonlyArray<LunaxCloudOfflineCommand>,
  acknowledged: ReadonlySet<string> = new Set(),
  max = MAX_OFFLINE_QUEUE_ITEMS,
): ReadonlyArray<LunaxCloudOfflineCommand> {
  const seen = new Set(current.map((item) => item.id));
  const merged = [...current];
  for (const item of incoming) {
    if (seen.has(item.id) || acknowledged.has(item.id)) continue;
    seen.add(item.id);
    merged.push(item);
  }
  return merged.length > max ? merged.slice(merged.length - max) : merged;
}

export class LunaxCloudHubError extends Schema.TaggedError<LunaxCloudHubError>()(
  "LunaxCloudHubError",
  {
    code: Schema.String,
    detail: Schema.String,
  },
) {
  override get message(): string {
    return this.detail;
  }
}

export interface PersistedCloudHubConfig {
  readonly hubUrl: string;
  readonly hostId: string | null;
  readonly hostToken: string | null;
  readonly bridgeSecret: string | null;
  readonly isPrimary: boolean;
  readonly role: "primary" | "cloud_fallback";
  readonly githubLogin: string | null;
  readonly avatarUrl: string | null;
  readonly autoStartTunnel: boolean;
}

export interface LunaxCloudPairingLinkResult {
  readonly pairingUrl: string;
  readonly pairingAppLink: string;
  readonly directWebUrl: string;
  readonly code: string;
  readonly expiresAt: string;
}

export interface LunaxCloudHubOptions {
  readonly configPath?: string;
  readonly autoStart?: boolean;
  readonly fetchImpl?: typeof fetch;
}

type TunnelLifecycleState = "stopped" | "starting" | "running" | "error";

interface CloudHubRuntimeState {
  readonly tunnelState: TunnelLifecycleState;
  readonly tunnelUrl: string | null;
  readonly lastHeartbeatAt: string | null;
  readonly lastSyncProjectCount: number;
  readonly pendingQueueCount: number;
  readonly error: string | null;
}

const DEFAULT_PERSISTED_CONFIG: PersistedCloudHubConfig = {
  hubUrl: DEFAULT_LUNAX_HUB_URL,
  hostId: null,
  hostToken: null,
  bridgeSecret: null,
  isPrimary: true,
  role: "primary",
  githubLogin: null,
  avatarUrl: null,
  autoStartTunnel: false,
};

function isVitestRuntime(): boolean {
  return process.env.VITEST === "true";
}

function readCloudflaredEnvOverride(): string | undefined {
  return process.env.LUNAX_CLOUDFLARED_PATH?.trim() || undefined;
}

export function extractTryCloudflareUrl(output: string): string | null {
  const match = /https:\/\/[a-z0-9-]+\.trycloudflare\.com\b/i.exec(output);
  return match ? match[0].replace(/\/+$/g, "") : null;
}

export function parseGitHubRemoteUrl(
  rawUrl: string,
): { readonly githubFullName: string; readonly cloneUrl: string } | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  const sshMatch =
    /^(?:ssh:\/\/)?(?:[^@]+@)?github\.com[:/]([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i.exec(trimmed);
  if (sshMatch?.[1] && sshMatch[2]) {
    const fullName = `${sshMatch[1]}/${sshMatch[2]}`;
    return {
      githubFullName: fullName,
      cloneUrl: `https://github.com/${fullName}.git`,
    };
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.hostname.toLowerCase() !== "github.com") return null;
    const segments = parsed.pathname.replace(/^\/+|\/+$/g, "").split("/");
    if (segments.length < 2 || !segments[0] || !segments[1]) return null;
    const repo = segments[1].replace(/\.git$/i, "");
    if (!repo) return null;
    const fullName = `${segments[0]}/${repo}`;
    return {
      githubFullName: fullName,
      cloneUrl: `https://github.com/${fullName}.git`,
    };
  } catch {
    return null;
  }
}

export function verifyBridgeSignature(input: {
  readonly bridgeSecret: string;
  readonly timestamp: string;
  readonly nonce: string;
  readonly clientKind: string;
  readonly signatureHex: string;
  readonly nowMs: number;
  readonly seenNonces: Map<string, number>;
}): { readonly ok: true } | { readonly ok: false; readonly reason: string } {
  const tsSec = Number.parseInt(input.timestamp.trim(), 10);
  if (
    !Number.isFinite(tsSec) ||
    Math.abs(input.nowMs - tsSec * 1000) > BRIDGE_TIMESTAMP_WINDOW_MS
  ) {
    return { ok: false, reason: "timestamp_out_of_window" };
  }

  const nonce = input.nonce.trim();
  if (nonce.length < 8 || nonce.length > 128) {
    return { ok: false, reason: "invalid_nonce" };
  }

  for (const [key, seenAt] of input.seenNonces.entries()) {
    if (input.nowMs - seenAt > BRIDGE_NONCE_TTL_MS) {
      input.seenNonces.delete(key);
    }
  }
  if (input.seenNonces.has(nonce)) {
    return { ok: false, reason: "replayed_nonce" };
  }

  const expectedHex = NodeCrypto.createHmac("sha256", input.bridgeSecret)
    .update(`${input.timestamp.trim()}.${nonce}.${input.clientKind}`)
    .digest("hex");

  const providedBuf = Buffer.from(input.signatureHex.trim().toLowerCase(), "utf8");
  const expectedBuf = Buffer.from(expectedHex.toLowerCase(), "utf8");
  if (
    providedBuf.length !== expectedBuf.length ||
    !NodeCrypto.timingSafeEqual(providedBuf, expectedBuf)
  ) {
    return { ok: false, reason: "invalid_signature" };
  }

  input.seenNonces.set(nonce, input.nowMs);
  return { ok: true };
}

function resolveCloudflaredBinary(platform: NodeJS.Platform): string | null {
  const envOverride = readCloudflaredEnvOverride();
  if (envOverride && NodeFS.existsSync(envOverride)) {
    return envOverride;
  }

  const candidates =
    platform === "win32"
      ? [
          "C:\\Program Files (x86)\\cloudflared\\cloudflared.exe",
          "C:\\Program Files\\cloudflared\\cloudflared.exe",
        ]
      : ["/usr/local/bin/cloudflared", "/usr/bin/cloudflared", "/opt/homebrew/bin/cloudflared"];

  for (const candidate of candidates) {
    if (NodeFS.existsSync(candidate)) {
      return candidate;
    }
  }

  const exeName = platform === "win32" ? "cloudflared.exe" : "cloudflared";
  const rawPath = process.env.PATH ?? "";
  for (const dir of rawPath.split(NodePath.delimiter)) {
    if (!dir) continue;
    const full = NodePath.join(dir, exeName);
    if (NodeFS.existsSync(full)) {
      return full;
    }
  }
  return null;
}

function normalizeHubUrl(raw: string | null | undefined): string {
  const trimmed = raw?.trim().replace(/\/+$/g, "") ?? "";
  if (!trimmed) return DEFAULT_LUNAX_HUB_URL;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return DEFAULT_LUNAX_HUB_URL;
    }
    return parsed.toString().replace(/\/+$/g, "");
  } catch {
    return DEFAULT_LUNAX_HUB_URL;
  }
}

function loadPersistedConfig(filePath: string): PersistedCloudHubConfig {
  try {
    if (!NodeFS.existsSync(filePath)) return DEFAULT_PERSISTED_CONFIG;
    const raw = JSON.parse(NodeFS.readFileSync(filePath, "utf8")) as Record<string, unknown>;
    return {
      hubUrl: normalizeHubUrl(typeof raw.hubUrl === "string" ? raw.hubUrl : undefined),
      hostId: typeof raw.hostId === "string" && raw.hostId.trim() ? raw.hostId.trim() : null,
      hostToken:
        typeof raw.hostToken === "string" && raw.hostToken.trim() ? raw.hostToken.trim() : null,
      bridgeSecret:
        typeof raw.bridgeSecret === "string" && raw.bridgeSecret.trim()
          ? raw.bridgeSecret.trim()
          : null,
      isPrimary: raw.isPrimary !== false,
      role: raw.role === "cloud_fallback" ? "cloud_fallback" : "primary",
      githubLogin:
        typeof raw.githubLogin === "string" && raw.githubLogin.trim()
          ? raw.githubLogin.trim()
          : null,
      avatarUrl:
        typeof raw.avatarUrl === "string" && raw.avatarUrl.trim() ? raw.avatarUrl.trim() : null,
      autoStartTunnel: raw.autoStartTunnel === true,
    };
  } catch {
    return DEFAULT_PERSISTED_CONFIG;
  }
}

function savePersistedConfig(filePath: string, config: PersistedCloudHubConfig): void {
  const dir = NodePath.dirname(filePath);
  NodeFS.mkdirSync(dir, { recursive: true });
  const tempPath = `${filePath}.tmp-${process.pid}-${NodeCrypto.randomUUID()}`;
  NodeFS.writeFileSync(tempPath, `${JSON.stringify(config, null, 2)}\n`, {
    encoding: "utf8",
    mode: 0o600,
  });
  NodeFS.renameSync(tempPath, filePath);
}

async function inspectProjectGitMeta(workspaceRoot: string): Promise<{
  readonly githubFullName: string | null;
  readonly cloneUrl: string | null;
  readonly defaultBranch: string;
}> {
  let githubFullName: string | null = null;
  let cloneUrl: string | null = null;
  let defaultBranch = "main";

  try {
    const remoteOut = await execFileAsync(
      "git",
      ["-C", workspaceRoot, "remote", "get-url", "origin"],
      { timeout: 3000, windowsHide: true },
    );
    const parsed = parseGitHubRemoteUrl(remoteOut.stdout);
    if (parsed) {
      githubFullName = parsed.githubFullName;
      cloneUrl = parsed.cloneUrl;
    } else if (remoteOut.stdout.trim()) {
      cloneUrl = remoteOut.stdout.trim();
    }
  } catch {
    // Non-git folder or missing origin remote
  }

  try {
    const branchOut = await execFileAsync(
      "git",
      ["-C", workspaceRoot, "rev-parse", "--abbrev-ref", "HEAD"],
      { timeout: 3000, windowsHide: true },
    );
    const branch = branchOut.stdout.trim();
    if (branch && branch !== "HEAD") {
      defaultBranch = branch;
    }
  } catch {
    // Keep default branch fallback
  }

  return { githubFullName, cloneUrl, defaultBranch };
}

async function postHubJson(
  fetchImpl: typeof fetch,
  url: string,
  body: unknown,
  bearerToken?: string,
): Promise<Record<string, unknown>> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (bearerToken) {
    headers.Authorization = `Bearer ${bearerToken}`;
  }
  const response = await fetchImpl(url, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
  const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    throw new Error(
      typeof payload.message === "string"
        ? payload.message
        : `Hub request failed (${response.status})`,
    );
  }
  return payload;
}

/** Injectable seams for {@link CloudflareTunnelRunner}; production uses the defaults. */
export interface CloudflareTunnelRunnerDeps {
  readonly fetchImpl?: typeof fetch;
  readonly resolveBinary?: (platform: NodeJS.Platform) => string | null;
  readonly spawnTunnel?: (
    bin: string,
    args: ReadonlyArray<string>,
  ) => NodeChildProcess.ChildProcess;
  readonly now?: () => number;
  readonly startupWaitMs?: number;
  readonly probeIntervalMs?: number;
  readonly probeRetryMs?: number;
  readonly probeTimeoutMs?: number;
  readonly probeGraceMs?: number;
  readonly maxProbeFailures?: number;
}

export class CloudflareTunnelRunner {
  private readonly serverPort: number;
  private readonly platform: NodeJS.Platform;
  private readonly onTunnelUrl?: (url: string) => void;
  private readonly fetchImpl: typeof fetch;
  private readonly resolveBinary: (platform: NodeJS.Platform) => string | null;
  private readonly spawnTunnel: (
    bin: string,
    args: ReadonlyArray<string>,
  ) => NodeChildProcess.ChildProcess;
  private readonly now: () => number;
  private readonly startupWaitMs: number;
  private readonly probeIntervalMs: number;
  private readonly probeRetryMs: number;
  private readonly probeTimeoutMs: number;
  private readonly probeGraceMs: number;
  private readonly maxProbeFailures: number;
  private shouldRun = false;
  private disposed = false;
  private child: NodeChildProcess.ChildProcess | null = null;
  private waiters: Array<(url: string | null) => void> = [];
  private restartTimer: ReturnType<typeof setTimeout> | null = null;
  private restartAttempt = 0;
  private probeTimer: ReturnType<typeof setTimeout> | null = null;
  private probeInFlight: { readonly url: string; readonly result: Promise<boolean> } | null = null;
  private healthRestartInFlight: Promise<string | null> | null = null;
  private consecutiveProbeFailures = 0;
  /** Health restarts since the last passing probe; backs off the probe interval. */
  private healthRestartStreak = 0;
  private urlIssuedAtMs = 0;

  public tunnelState: TunnelLifecycleState = "stopped";
  public tunnelUrl: string | null = null;
  public lastError: string | null = null;

  constructor(
    serverPort: number,
    platform: NodeJS.Platform,
    initialEnabled: boolean,
    onTunnelUrl?: (url: string) => void,
    deps: CloudflareTunnelRunnerDeps = {},
  ) {
    this.serverPort = serverPort;
    this.platform = platform;
    this.shouldRun = initialEnabled;
    if (onTunnelUrl) {
      this.onTunnelUrl = onTunnelUrl;
    }
    this.fetchImpl = deps.fetchImpl ?? fetch;
    this.resolveBinary = deps.resolveBinary ?? resolveCloudflaredBinary;
    this.spawnTunnel =
      deps.spawnTunnel ??
      ((bin, args) =>
        NodeChildProcess.spawn(bin, [...args], {
          stdio: ["ignore", "pipe", "pipe"],
          windowsHide: true,
        }));
    this.now = deps.now ?? Date.now;
    this.startupWaitMs = deps.startupWaitMs ?? TUNNEL_STARTUP_WAIT_MS;
    this.probeIntervalMs = deps.probeIntervalMs ?? TUNNEL_PROBE_INTERVAL_MS;
    this.probeRetryMs = deps.probeRetryMs ?? TUNNEL_PROBE_RETRY_MS;
    this.probeTimeoutMs = deps.probeTimeoutMs ?? TUNNEL_PROBE_TIMEOUT_MS;
    this.probeGraceMs = deps.probeGraceMs ?? TUNNEL_PROBE_GRACE_MS;
    this.maxProbeFailures = deps.maxProbeFailures ?? TUNNEL_PROBE_MAX_FAILURES;
  }

  /** The tunnel URL, or null while the last liveness probe against it failed. */
  public get healthyTunnelUrl(): string | null {
    return this.consecutiveProbeFailures > 0 ? null : this.tunnelUrl;
  }

  private resolveWaiters(url: string | null) {
    const list = this.waiters;
    this.waiters = [];
    for (const resolve of list) {
      resolve(url);
    }
  }

  private clearProbeTimer(): void {
    if (this.probeTimer) {
      clearTimeout(this.probeTimer);
      this.probeTimer = null;
    }
  }

  private inProbeGracePeriod(): boolean {
    return this.now() - this.urlIssuedAtMs < this.probeGraceMs;
  }

  public stop(): void {
    this.shouldRun = false;
    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
    this.clearProbeTimer();
    this.consecutiveProbeFailures = 0;
    this.healthRestartStreak = 0;
    if (this.child) {
      const proc = this.child;
      this.child = null;
      try {
        proc.kill("SIGTERM");
      } catch {
        // Process already exited
      }
    }
    this.tunnelState = "stopped";
    this.tunnelUrl = null;
    this.lastError = null;
    this.resolveWaiters(null);
  }

  public dispose(): void {
    this.disposed = true;
    this.stop();
  }

  /**
   * `GET {url}/.well-known/t3/environment`: any non-5xx response passes; a
   * transport/DNS error, timeout or Cloudflare 5xx (530 = error 1033) fails.
   * Concurrent callers for the same URL share one in-flight request.
   */
  public probe(url: string): Promise<boolean> {
    if (this.probeInFlight && this.probeInFlight.url === url) {
      return this.probeInFlight.result;
    }
    const result = this.runProbe(url).finally(() => {
      if (this.probeInFlight?.result === result) {
        this.probeInFlight = null;
      }
    });
    this.probeInFlight = { url, result };
    return result;
  }

  private runProbe(url: string): Promise<boolean> {
    return this.answers(`${url}/.well-known/t3/environment`, (status) => status < 500);
  }

  private async answers(url: string, accept: (status: number) => boolean): Promise<boolean> {
    const controller = new AbortController();
    let timeoutHandle: ReturnType<typeof setTimeout> | null = null;
    const timedOut = new Promise<boolean>((resolve) => {
      timeoutHandle = setTimeout(() => {
        controller.abort();
        resolve(false);
      }, this.probeTimeoutMs);
    });
    const attempt = this.fetchImpl(url, {
      method: "GET",
      headers: { accept: "application/json" },
      signal: controller.signal,
    }).then(
      (response) => {
        try {
          void response.body?.cancel().catch(() => undefined);
        } catch {
          // Body already consumed or locked
        }
        return accept(response.status);
      },
      () => false,
    );
    try {
      return await Promise.race([attempt, timedOut]);
    } finally {
      if (timeoutHandle) clearTimeout(timeoutHandle);
    }
  }

  private scheduleHealthProbe(delayMs: number): void {
    this.clearProbeTimer();
    if (this.disposed || !this.shouldRun || !this.tunnelUrl) return;
    this.probeTimer = setTimeout(() => {
      this.probeTimer = null;
      void this.runHealthProbe();
    }, delayMs);
    this.probeTimer.unref?.();
  }

  private nextProbeDelayMs(): number {
    if (this.consecutiveProbeFailures > 0) return this.probeRetryMs;
    // Back off when fresh URLs keep failing (e.g. this machine's DNS blocks
    // trycloudflare.com) so we do not churn the tunnel every minute.
    return this.probeIntervalMs * 2 ** Math.min(this.healthRestartStreak, 3);
  }

  private async runHealthProbe(): Promise<void> {
    const url = this.tunnelUrl;
    if (!url || this.tunnelState !== "running" || this.disposed || !this.shouldRun) return;
    const ok = await this.probe(url);
    if (this.tunnelUrl !== url || this.disposed || !this.shouldRun) return;
    if (ok) {
      this.markProbePassed();
    } else if (!this.inProbeGracePeriod()) {
      this.consecutiveProbeFailures += 1;
      this.lastError = "Tünel adresi yanıt vermiyor, kontrol ediliyor…";
      if (this.consecutiveProbeFailures >= this.maxProbeFailures) {
        const online = await this.answers(QUICK_TUNNEL_API_URL, () => true);
        if (this.tunnelUrl !== url || this.disposed || !this.shouldRun) return;
        if (online) {
          void this.restartForHealth();
          return;
        }
        // This computer is offline. cloudflared reconnects to the same address by itself,
        // so give it a fresh set of probes once the network returns.
        this.consecutiveProbeFailures = 1;
        this.lastError = "İnternet bağlantısı yok, tünel bağlantının dönmesini bekliyor…";
      }
    }
    this.scheduleHealthProbe(this.nextProbeDelayMs());
  }

  private markProbePassed(): void {
    this.consecutiveProbeFailures = 0;
    this.healthRestartStreak = 0;
    if (this.tunnelState === "running") this.lastError = null;
  }

  /**
   * Kills the child (whose quick-tunnel hostname is dead even though the
   * process is alive) and spawns a fresh one. The new URL flows through
   * `onTunnelUrl` like any other. Concurrent callers share one restart.
   */
  public restartForHealth(): Promise<string | null> {
    if (this.healthRestartInFlight) return this.healthRestartInFlight;
    if (this.disposed || !this.shouldRun) return Promise.resolve(null);
    this.clearProbeTimer();
    this.consecutiveProbeFailures = 0;
    this.healthRestartStreak += 1;
    const stale = this.child;
    this.child = null;
    this.tunnelUrl = null;
    if (stale) {
      try {
        stale.kill("SIGTERM");
      } catch {
        // Already exited
      }
    }
    const restart = this.start().finally(() => {
      if (this.healthRestartInFlight === restart) this.healthRestartInFlight = null;
    });
    this.healthRestartInFlight = restart;
    if (this.tunnelState === "starting") {
      this.lastError = "Tünel adresi yanıt vermedi, yeni adres alınıyor…";
    }
    return restart;
  }

  /**
   * Returns a tunnel URL that is safe to put in a QR code / pairing link: a
   * URL inside its DNS grace window, one that just passed a probe, or a fresh
   * URL from a restart. Returns null when no live URL could be obtained.
   */
  public async ensureHealthyUrl(): Promise<string | null> {
    if (this.healthRestartInFlight) return this.healthRestartInFlight;
    const url = this.tunnelUrl;
    if (!url || this.tunnelState !== "running") return null;
    if (this.inProbeGracePeriod()) return url;
    if (await this.probe(url)) {
      if (this.tunnelUrl === url) this.markProbePassed();
      return this.tunnelUrl;
    }
    if (this.tunnelUrl !== url) {
      return this.healthRestartInFlight ?? this.tunnelUrl;
    }
    return this.restartForHealth();
  }

  public start(): Promise<string | null> {
    if (this.disposed) return Promise.resolve(null);
    this.shouldRun = true;
    if (this.child && this.tunnelUrl) {
      return Promise.resolve(this.tunnelUrl);
    }

    const bin = this.resolveBinary(this.platform);
    if (!bin) {
      this.tunnelState = "error";
      this.tunnelUrl = null;
      this.lastError = "cloudflared ikili dosyası bulunamadı.";
      return Promise.resolve(null);
    }

    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
    this.clearProbeTimer();
    if (this.child) {
      const stale = this.child;
      this.child = null;
      try {
        stale.kill("SIGTERM");
      } catch {
        // Ignore stale handle
      }
    }

    this.tunnelState = "starting";
    this.tunnelUrl = null;
    this.lastError = null;

    return new Promise<string | null>((resolve) => {
      const timer = setTimeout(() => {
        resolve(null);
      }, this.startupWaitMs);
      this.waiters.push((url) => {
        clearTimeout(timer);
        resolve(url);
      });

      const proc = this.spawnTunnel(bin, [
        "tunnel",
        "--url",
        `http://127.0.0.1:${this.serverPort}`,
        "--no-autoupdate",
      ]);
      this.child = proc;

      const handleChunk = (chunk: Buffer) => {
        // Ignore output from a process we already replaced.
        if (this.child !== proc) return;
        const foundUrl = extractTryCloudflareUrl(chunk.toString("utf8"));
        if (foundUrl) {
          const isNewUrl = this.tunnelUrl !== foundUrl;
          this.restartAttempt = 0;
          this.tunnelState = "running";
          this.tunnelUrl = foundUrl;
          this.lastError = null;
          if (isNewUrl) {
            this.urlIssuedAtMs = this.now();
            this.consecutiveProbeFailures = 0;
            this.scheduleHealthProbe(Math.max(this.probeGraceMs, this.nextProbeDelayMs()));
          }
          this.resolveWaiters(foundUrl);
          if (isNewUrl) {
            this.onTunnelUrl?.(foundUrl);
          }
        }
      };

      proc.stdout?.on("data", handleChunk);
      proc.stderr?.on("data", handleChunk);
      proc.on("error", (err) => {
        if (this.child !== proc) return;
        this.clearProbeTimer();
        this.tunnelState = "error";
        this.tunnelUrl = null;
        this.lastError = err.message;
        this.resolveWaiters(null);
      });
      proc.on("exit", (code) => {
        // A process killed by stop()/restart was already detached; the
        // replacement owns the state and waiters now.
        if (this.child !== proc) return;
        this.child = null;
        this.clearProbeTimer();
        this.resolveWaiters(null);
        if (this.disposed || !this.shouldRun) {
          this.tunnelState = "stopped";
          this.tunnelUrl = null;
          return;
        }
        const delayMs = Math.min(30_000, 5_000 * 2 ** Math.min(this.restartAttempt, 3));
        this.restartAttempt += 1;
        this.tunnelState = "starting";
        this.tunnelUrl = null;
        this.lastError = `Tünel kapandı (kod ${code ?? "?"}), yeniden bağlanıyor…`;
        this.restartTimer = setTimeout(() => {
          void this.start();
        }, delayMs);
      });
    });
  }
}

export class LunaxCloudHubService extends Context.Service<
  LunaxCloudHubService,
  {
    readonly getStatus: Effect.Effect<LunaxCloudHubStatusSnapshot>;
    readonly getActiveTunnelUrl: Effect.Effect<string | null>;
    readonly startDesktopOAuth: (input?: {
      readonly hubUrl?: string;
    }) => Effect.Effect<{ readonly authUrl: string; readonly hubUrl: string }>;
    readonly completeDesktopOAuth: (input: {
      readonly code: string;
      readonly state: string;
    }) => Effect.Effect<
      { readonly githubLogin: string; readonly hubUrl: string },
      LunaxCloudHubError
    >;
    readonly setTunnelEnabled: (
      enabled: boolean,
    ) => Effect.Effect<LunaxCloudHubStatusSnapshot, LunaxCloudHubError>;
    readonly createQuickTunnelPairingLink: () => Effect.Effect<
      LunaxCloudPairingLinkResult,
      LunaxCloudHubError
    >;
    readonly verifyAndMintBridgePairing: (input: {
      readonly timestamp: string;
      readonly nonce: string;
      readonly clientKind: string;
      readonly signatureHex: string;
    }) => Effect.Effect<
      { readonly credential: string; readonly expiresAt: string },
      LunaxCloudHubError
    >;
    readonly syncNow: Effect.Effect<LunaxCloudHubStatusSnapshot, LunaxCloudHubError>;
    readonly disconnect: Effect.Effect<LunaxCloudHubStatusSnapshot>;
    /** Commands the hub queued while this host was offline, oldest first. */
    readonly listPendingOfflineCommands: Effect.Effect<ReadonlyArray<LunaxCloudOfflineCommand>>;
    /** Removes a queued command once handled; `false` when the id is not queued. */
    readonly acknowledgeOfflineCommand: (id: string) => Effect.Effect<boolean>;
  }
>()("t3/cloud/LunaxCloudHubService") {}

const makeWithOptions = Effect.fn("LunaxCloudHubService.makeWithOptions")(function* (
  options: LunaxCloudHubOptions = {},
) {
  const serverConfigOpt = yield* Effect.serviceOption(ServerConfig.ServerConfig);
  const serverEnvOpt = yield* Effect.serviceOption(ServerEnvironment.ServerEnvironment);
  const projectStoreOpt = yield* Effect.serviceOption(ProjectStoreV2.ProjectStoreV2);
  const serverAuthOpt = yield* Effect.serviceOption(EnvironmentAuth.EnvironmentAuth);
  const platformOpt = yield* Effect.serviceOption(HostProcess.Platform);
  const spawnerOpt = yield* Effect.serviceOption(ChildProcessSpawner.ChildProcessSpawner);

  const fetchImpl = options.fetchImpl ?? fetch;
  const serverPort = Option.isSome(serverConfigOpt)
    ? serverConfigOpt.value.port
    : ServerConfig.DEFAULT_PORT;
  const servePort = Option.isSome(serverConfigOpt) ? serverConfigOpt.value.tailscaleServePort : 443;
  const platform: NodeJS.Platform = Option.isSome(platformOpt) ? platformOpt.value : "win32";
  const configPath =
    options.configPath ??
    (Option.isSome(serverConfigOpt)
      ? NodePath.join(resolveLunaxHomeDir(serverConfigOpt.value.baseDir), "cloud-hub.json")
      : NodePath.join(NodeOS.homedir(), ".lunax", "cloud-hub.json"));

  const initialPersisted = loadPersistedConfig(configPath);
  const configRef = yield* Ref.make<PersistedCloudHubConfig>(initialPersisted);
  const runtimeRef = yield* Ref.make<CloudHubRuntimeState>({
    tunnelState: "stopped",
    tunnelUrl: null,
    lastHeartbeatAt: null,
    lastSyncProjectCount: 0,
    pendingQueueCount: 0,
    error: null,
  });

  const offlineQueueRef = yield* Ref.make<ReadonlyArray<LunaxCloudOfflineCommand>>([]);
  // Ids handled here, so a hub that still lists them does not queue them again.
  const acknowledgedOfflineIds = new Set<string>();

  const heartbeatWakeResolvers = new Set<() => void>();
  const wakeHeartbeat = () => {
    for (const resolve of heartbeatWakeResolvers) {
      resolve();
    }
    heartbeatWakeResolvers.clear();
  };

  const runner = new CloudflareTunnelRunner(
    serverPort,
    platform,
    initialPersisted.autoStartTunnel,
    () => {
      wakeHeartbeat();
    },
    { fetchImpl },
  );
  const publicTunnel = yield* Effect.serviceOption(PublicTunnel.PublicTunnel);
  if (Option.isSome(publicTunnel)) {
    yield* publicTunnel.value.provideFrom(() => runner.healthyTunnelUrl);
  }
  const pendingOAuthStates = new Map<
    string,
    { readonly hubUrl: string; readonly expiresAtMs: number }
  >();
  const seenBridgeNonces = new Map<string, number>();

  const readTailscaleHttpsUrl = Effect.fn("LunaxCloudHubService.readTailscale")(function* () {
    if (Option.isNone(spawnerOpt)) return null;
    const status = yield* getServeStatus({
      localPort: serverPort,
      servePort,
    }).pipe(
      Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawnerOpt.value),
      Effect.orElseSucceed(() => null),
    );
    return status?.serveActive && status.httpsUrl ? status.httpsUrl : null;
  });

  const collectSyncProjects = Effect.gen(function* () {
    if (Option.isNone(projectStoreOpt)) return [] as LunaxCloudProjectSyncEntry[];
    const projects = yield* projectStoreOpt.value
      .list({ includeDeleted: false })
      .pipe(Effect.orElseSucceed(() => []));
    return yield* Effect.promise(async () => {
      const out: LunaxCloudProjectSyncEntry[] = [];
      for (const proj of projects.slice(0, 60)) {
        const meta = await inspectProjectGitMeta(proj.workspaceRoot);
        out.push({
          id: proj.projectId,
          name: proj.title,
          githubFullName: meta.githubFullName,
          cloneUrl: meta.cloneUrl,
          defaultBranch: meta.defaultBranch,
          localPath: proj.workspaceRoot,
        });
      }
      return out;
    });
  });

  const getLanUrls = () =>
    LunaxMdnsAdvertiser.collectLanIpv4Addresses({ platform }).map(
      (ip) => `http://${ip}:${serverPort}`,
    );

  const getStatus = Effect.gen(function* () {
    const cfg = yield* Ref.get(configRef);
    const rt = yield* Ref.get(runtimeRef);
    const linked = Boolean(cfg.hostId && cfg.hostToken);
    const tunnelUrl = runner.tunnelUrl ?? rt.tunnelUrl;
    const tunnelState = runner.tunnelState;
    return {
      linked,
      hubUrl: cfg.hubUrl,
      hostId: cfg.hostId,
      isPrimary: cfg.isPrimary,
      role: cfg.role,
      githubLogin: cfg.githubLogin,
      avatarUrl: cfg.avatarUrl,
      tunnelEnabled: cfg.autoStartTunnel,
      tunnelState,
      tunnelUrl,
      pairingAppLink: null,
      directWebUrl: tunnelUrl ? `${tunnelUrl}/pair` : null,
      lastHeartbeatAt: rt.lastHeartbeatAt,
      lastSyncProjectCount: rt.lastSyncProjectCount,
      pendingQueueCount: rt.pendingQueueCount,
      cloudflaredAvailable: resolveCloudflaredBinary(platform) !== null,
      error: runner.lastError ?? rt.error,
    } satisfies LunaxCloudHubStatusSnapshot;
  });

  const performHeartbeat = Effect.gen(function* () {
    const cfg = yield* Ref.get(configRef);
    if (!cfg.hostId || !cfg.hostToken) {
      return yield* new LunaxCloudHubError({
        code: "not_linked",
        detail: "Bulut hesabı henüz bağlı değil.",
      });
    }
    const projects = yield* collectSyncProjects;
    const tailscaleUrl = yield* readTailscaleHttpsUrl();
    const lanUrls = getLanUrls();
    const currentTunnelUrl = runner.tunnelUrl;

    const res = yield* Effect.tryPromise({
      try: () =>
        postHubJson(
          fetchImpl,
          `${cfg.hubUrl}/api/hosts/${encodeURIComponent(cfg.hostId!)}/heartbeat`,
          {
            tunnelUrl: currentTunnelUrl,
            tailscaleUrl,
            lanUrls,
            platform,
            version: packageJson.version,
            projects,
          },
          cfg.hostToken!,
        ),
      catch: (cause) =>
        new LunaxCloudHubError({
          code: "heartbeat_failed",
          detail: cause instanceof Error ? cause.message : String(cause),
        }),
    });

    const nowUtc = yield* DateTime.now;
    const incoming = decodeOfflineQueue(res.pendingQueue);
    const queue = yield* Ref.updateAndGet(offlineQueueRef, (current) =>
      mergeOfflineQueue(current, incoming, acknowledgedOfflineIds),
    );
    const pendingQueue = queue.length;
    yield* Ref.update(runtimeRef, (r) => ({
      ...r,
      tunnelState: runner.tunnelState,
      tunnelUrl: runner.tunnelUrl,
      lastHeartbeatAt: DateTime.formatIso(nowUtc),
      lastSyncProjectCount: projects.length,
      pendingQueueCount: pendingQueue,
      error: null,
    }));
  });

  const startDesktopOAuth = Effect.fn("LunaxCloudHubService.startDesktopOAuth")(function* (input?: {
    readonly hubUrl?: string;
  }) {
    const cfg = yield* Ref.get(configRef);
    const hubUrl = normalizeHubUrl(input?.hubUrl ?? cfg.hubUrl);
    if (hubUrl !== cfg.hubUrl) {
      const next = { ...cfg, hubUrl };
      yield* Ref.set(configRef, next);
      savePersistedConfig(configPath, next);
    }

    const nowMs = yield* Clock.currentTimeMillis;
    for (const [k, v] of pendingOAuthStates.entries()) {
      if (v.expiresAtMs <= nowMs) pendingOAuthStates.delete(k);
    }
    const localState = NodeCrypto.randomBytes(24).toString("base64url");
    pendingOAuthStates.set(localState, {
      hubUrl,
      expiresAtMs: nowMs + OAUTH_STATE_TTL_MS,
    });

    const redirectUrl = `http://127.0.0.1:${serverPort}/api/lunax/cloud/oauth-callback`;
    const authUrl = `${hubUrl}/auth/github?client=desktop&redirect=${encodeURIComponent(redirectUrl)}&localState=${encodeURIComponent(localState)}`;
    return { authUrl, hubUrl };
  });

  const completeDesktopOAuth = Effect.fn("LunaxCloudHubService.completeDesktopOAuth")(
    function* (input: { readonly code: string; readonly state: string }) {
      const nowMs = yield* Clock.currentTimeMillis;
      const entry = pendingOAuthStates.get(input.state);
      pendingOAuthStates.delete(input.state);
      if (!entry || entry.expiresAtMs <= nowMs) {
        return yield* new LunaxCloudHubError({
          code: "invalid_oauth_state",
          detail: "OAuth doğrulama oturumu geçersiz veya süresi doldu.",
        });
      }

      const exchange = yield* Effect.tryPromise({
        try: async () => {
          const data = await postHubJson(fetchImpl, `${entry.hubUrl}/api/auth/exchange`, {
            code: input.code,
          });
          if (typeof data.token !== "string") {
            throw new Error("OAuth code exchange did not return a token.");
          }
          const user = (data.user as Record<string, unknown> | undefined) ?? {};
          return {
            token: data.token,
            githubLogin: typeof user.githubLogin === "string" ? user.githubLogin : "github-user",
            avatarUrl: typeof user.avatarUrl === "string" ? user.avatarUrl : null,
          };
        },
        catch: (cause) =>
          new LunaxCloudHubError({
            code: "oauth_exchange_failed",
            detail: cause instanceof Error ? cause.message : String(cause),
          }),
      });

      const cfg = yield* Ref.get(configRef);
      const withTunnelCfg: PersistedCloudHubConfig = { ...cfg, autoStartTunnel: true };
      yield* Ref.set(configRef, withTunnelCfg);
      savePersistedConfig(configPath, withTunnelCfg);

      const tunnelUrl = yield* Effect.promise(() => runner.start());
      const environmentId = Option.isSome(serverEnvOpt)
        ? yield* serverEnvOpt.value.getEnvironmentId
        : NodeOS.hostname();
      const lanUrls = getLanUrls();
      const tailscaleUrl = yield* readTailscaleHttpsUrl();

      const registration = yield* Effect.tryPromise({
        try: async () => {
          const data = await postHubJson(
            fetchImpl,
            `${entry.hubUrl}/api/hosts/register`,
            {
              environmentId,
              label: NodeOS.hostname() || "Lunax PC",
              isPrimary: true,
              role: "primary",
              platform,
              version: packageJson.version,
              tunnelUrl,
              lanUrls,
              tailscaleUrl,
            },
            exchange.token,
          );
          if (
            typeof data.hostId !== "string" ||
            typeof data.hostToken !== "string" ||
            typeof data.bridgeSecret !== "string"
          ) {
            throw new Error("Host registration returned incomplete credentials.");
          }
          return {
            hostId: data.hostId,
            hostToken: data.hostToken,
            bridgeSecret: data.bridgeSecret,
            isPrimary: data.isPrimary !== false,
          };
        },
        catch: (cause) =>
          new LunaxCloudHubError({
            code: "host_register_failed",
            detail: cause instanceof Error ? cause.message : String(cause),
          }),
      });

      const nextConfig: PersistedCloudHubConfig = {
        hubUrl: entry.hubUrl,
        hostId: registration.hostId,
        hostToken: registration.hostToken,
        bridgeSecret: registration.bridgeSecret,
        isPrimary: registration.isPrimary,
        role: "primary",
        githubLogin: exchange.githubLogin,
        avatarUrl: exchange.avatarUrl,
        autoStartTunnel: true,
      };
      yield* Ref.set(configRef, nextConfig);
      savePersistedConfig(configPath, nextConfig);

      yield* performHeartbeat.pipe(Effect.ignore);
      return { githubLogin: exchange.githubLogin, hubUrl: entry.hubUrl };
    },
  );

  const setTunnelEnabled = Effect.fn("LunaxCloudHubService.setTunnelEnabled")(function* (
    enabled: boolean,
  ) {
    const cfg = yield* Ref.get(configRef);
    const nextConfig: PersistedCloudHubConfig = { ...cfg, autoStartTunnel: enabled };
    yield* Ref.set(configRef, nextConfig);
    savePersistedConfig(configPath, nextConfig);

    if (enabled) {
      yield* Effect.promise(() => runner.start());
    } else {
      runner.stop();
    }
    yield* Ref.update(runtimeRef, (r) => ({
      ...r,
      tunnelState: runner.tunnelState,
      tunnelUrl: runner.tunnelUrl,
      error: runner.lastError,
    }));
    if (nextConfig.hostId && nextConfig.hostToken) {
      yield* performHeartbeat.pipe(Effect.ignore);
    }
    return yield* getStatus;
  });

  const createQuickTunnelPairingLink = Effect.fn(
    "LunaxCloudHubService.createQuickTunnelPairingLink",
  )(function* () {
    if (!runner.tunnelUrl) {
      return yield* new LunaxCloudHubError({
        code: "tunnel_not_running",
        detail: "Önce Cloudflare Tünelini başlatmalısın.",
      });
    }
    // The cloudflared process can outlive its trycloudflare hostname (sleep,
    // network change). Never mint a QR/pairing link for a URL that fails a
    // probe: restart the tunnel and use the fresh URL instead.
    const tunnelUrl = yield* Effect.promise(() => runner.ensureHealthyUrl());
    yield* Ref.update(runtimeRef, (r) => ({
      ...r,
      tunnelState: runner.tunnelState,
      tunnelUrl: runner.tunnelUrl,
      error: runner.lastError,
    }));
    if (!tunnelUrl) {
      return yield* new LunaxCloudHubError({
        code: "tunnel_unhealthy",
        detail:
          "Cloudflare tünel adresi yanıt vermiyor ve yeni adres alınamadı. İnternet bağlantını kontrol edip tüneli yeniden başlat.",
      });
    }
    if (Option.isNone(serverAuthOpt)) {
      return yield* new LunaxCloudHubError({
        code: "auth_unavailable",
        detail: "EnvironmentAuth servisi kullanılamıyor.",
      });
    }
    const issued = yield* serverAuthOpt.value
      .createPairingLink({
        ttl: Duration.minutes(5),
        label: "Lunax Cloud Tunnel QR",
      })
      .pipe(
        Effect.mapError(
          (err) => new LunaxCloudHubError({ code: "pairing_failed", detail: String(err) }),
        ),
      );
    const cfg = yield* Ref.get(configRef);
    if (cfg.hostId && cfg.hostToken) {
      wakeHeartbeat();
    }
    const pairingUrl = `${tunnelUrl}#token=${issued.credential}`;
    return {
      pairingUrl,
      pairingAppLink: buildPairingAppLink(pairingUrl),
      directWebUrl: `${tunnelUrl}/pair#token=${issued.credential}`,
      code: issued.credential,
      expiresAt: DateTime.formatIso(issued.expiresAt),
    };
  });

  const verifyAndMintBridgePairing = Effect.fn("LunaxCloudHubService.verifyAndMintBridgePairing")(
    function* (input: {
      readonly timestamp: string;
      readonly nonce: string;
      readonly clientKind: string;
      readonly signatureHex: string;
    }) {
      const cfg = yield* Ref.get(configRef);
      if (!cfg.bridgeSecret) {
        return yield* new LunaxCloudHubError({
          code: "not_linked",
          detail: "Host is not linked to Hub.",
        });
      }
      const nowMs = yield* Clock.currentTimeMillis;
      const check = verifyBridgeSignature({
        bridgeSecret: cfg.bridgeSecret,
        timestamp: input.timestamp,
        nonce: input.nonce,
        clientKind: input.clientKind,
        signatureHex: input.signatureHex,
        nowMs,
        seenNonces: seenBridgeNonces,
      });
      if (!check.ok) {
        return yield* new LunaxCloudHubError({
          code: check.reason,
          detail: `Bridge signature rejected (${check.reason}).`,
        });
      }
      if (Option.isNone(serverAuthOpt)) {
        return yield* new LunaxCloudHubError({
          code: "auth_unavailable",
          detail: "Auth service unavailable.",
        });
      }
      const issued = yield* serverAuthOpt.value
        .createPairingLink({
          ttl: Duration.minutes(5),
          // A plain pairing link, so the device's session renews. Connect sessions last one hour.
          label: `Lunax Cloud (${input.clientKind})`,
        })
        .pipe(
          Effect.mapError(
            (err) => new LunaxCloudHubError({ code: "pairing_failed", detail: String(err) }),
          ),
        );
      return {
        credential: issued.credential,
        expiresAt: DateTime.formatIso(issued.expiresAt),
      };
    },
  );

  const syncNow = Effect.gen(function* () {
    yield* performHeartbeat;
    return yield* getStatus;
  });

  const disconnect = Effect.gen(function* () {
    runner.stop();
    const cfg = yield* Ref.get(configRef);
    const cleared: PersistedCloudHubConfig = {
      ...DEFAULT_PERSISTED_CONFIG,
      hubUrl: cfg.hubUrl,
    };
    yield* Ref.set(configRef, cleared);
    savePersistedConfig(configPath, cleared);
    yield* Ref.set(offlineQueueRef, []);
    acknowledgedOfflineIds.clear();
    yield* Ref.set(runtimeRef, {
      tunnelState: "stopped",
      tunnelUrl: null,
      lastHeartbeatAt: null,
      lastSyncProjectCount: 0,
      pendingQueueCount: 0,
      error: null,
    });
    return yield* getStatus;
  });

  const listPendingOfflineCommands = Ref.get(offlineQueueRef);

  const acknowledgeOfflineCommand = Effect.fn("LunaxCloudHubService.acknowledgeOfflineCommand")(
    function* (id: string) {
      const key = id.trim();
      if (key.length === 0) return false;
      const before = yield* Ref.get(offlineQueueRef);
      if (!before.some((item) => item.id === key)) return false;
      const after = before.filter((item) => item.id !== key);
      yield* Ref.set(offlineQueueRef, after);
      acknowledgedOfflineIds.add(key);
      if (acknowledgedOfflineIds.size > MAX_OFFLINE_QUEUE_ITEMS * 4) {
        const oldest = acknowledgedOfflineIds.values().next().value;
        if (oldest !== undefined) acknowledgedOfflineIds.delete(oldest);
      }
      yield* Ref.update(runtimeRef, (r) => ({ ...r, pendingQueueCount: after.length }));
      return true;
    },
  );

  const autoStartEnabled = options.autoStart ?? !isVitestRuntime();
  if (autoStartEnabled && initialPersisted.autoStartTunnel) {
    yield* Effect.sync(() => {
      void runner.start();
    });
  }

  const waitForNextHeartbeat = Effect.raceFirst(
    Effect.callback<void>((resume) => {
      const done = () => {
        heartbeatWakeResolvers.delete(done);
        resume(Effect.void);
      };
      heartbeatWakeResolvers.add(done);
      return Effect.sync(() => {
        heartbeatWakeResolvers.delete(done);
      });
    }),
    Effect.sleep(Duration.millis(HEARTBEAT_INTERVAL_MS)),
  );

  const heartbeatFiber = autoStartEnabled
    ? yield* Effect.forever(
        Effect.gen(function* () {
          yield* waitForNextHeartbeat;
          const cfg = yield* Ref.get(configRef);
          if (cfg.hostId && cfg.hostToken) {
            yield* performHeartbeat.pipe(
              Effect.catch((err) => Ref.update(runtimeRef, (r) => ({ ...r, error: err.detail }))),
            );
          }
        }),
      ).pipe(Effect.forkScoped)
    : null;

  yield* Effect.addFinalizer(() =>
    Effect.gen(function* () {
      runner.dispose();
      wakeHeartbeat();
      if (heartbeatFiber) {
        yield* Fiber.interrupt(heartbeatFiber);
      }
    }),
  );

  return LunaxCloudHubService.of({
    getStatus,
    getActiveTunnelUrl: Effect.sync(() => runner.healthyTunnelUrl),
    startDesktopOAuth,
    completeDesktopOAuth,
    setTunnelEnabled,
    createQuickTunnelPairingLink,
    verifyAndMintBridgePairing,
    syncNow,
    disconnect,
    listPendingOfflineCommands,
    acknowledgeOfflineCommand,
  });
});

export const layer = Layer.effect(LunaxCloudHubService, makeWithOptions());

export const layerWithOptions = (options: LunaxCloudHubOptions) =>
  Layer.effect(LunaxCloudHubService, makeWithOptions(options));
