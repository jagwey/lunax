import { normalizeServerAddressUrl } from "./pairing";

const LUNAX_DEFAULT_PORT = 3888;
const WELL_KNOWN_ENVIRONMENT_PATH = "/.well-known/t3/environment";
const DEFAULT_PRIORITY_PROBE_TIMEOUT_MS = 1_200;
const DEFAULT_SUBNET_PROBE_TIMEOUT_MS = 450;
const DEFAULT_DISCOVERY_CONCURRENCY = 24;

export type DiscoveredServerTransport = "tailscale-https" | "tailnet" | "lan";
export type DiscoveryCandidateSource = "known-host" | "tailscale-hint" | "lan-subnet";

export interface DiscoveryCandidate {
  readonly baseUrl: string;
  readonly source: DiscoveryCandidateSource;
}

export interface DiscoveredLunaxServer {
  readonly environmentId: string;
  readonly label: string;
  readonly baseUrl: string;
  readonly displayAddress: string;
  readonly serverVersion: string;
  readonly platformOs: string;
  readonly transport: DiscoveredServerTransport;
  readonly isTailscaleHttps: boolean;
  readonly latencyMs: number;
  readonly source: DiscoveryCandidateSource;
}

export interface BuildDiscoveryCandidatesOptions {
  readonly knownUrls?: ReadonlyArray<string> | undefined;
  readonly tailscaleHints?: ReadonlyArray<string> | undefined;
  readonly localIpv4?: string | null | undefined;
  readonly subnetPrefixes?: ReadonlyArray<string> | undefined;
  readonly port?: number | undefined;
  readonly maxSubnetHosts?: number | undefined;
}

export interface ProbeLunaxEnvironmentOptions {
  readonly fetchImpl?: typeof fetch | undefined;
  readonly timeoutMs?: number | undefined;
  readonly signal?: AbortSignal | undefined;
  readonly now?: (() => number) | undefined;
}

export interface DiscoverLunaxServersOptions extends BuildDiscoveryCandidatesOptions {
  readonly fetchImpl?: typeof fetch | undefined;
  readonly priorityTimeoutMs?: number | undefined;
  readonly subnetTimeoutMs?: number | undefined;
  readonly concurrency?: number | undefined;
  readonly signal?: AbortSignal | undefined;
  readonly now?: (() => number) | undefined;
  readonly onUpdate?: ((servers: ReadonlyArray<DiscoveredLunaxServer>) => void) | undefined;
}

const TRANSPORT_RANK: Record<DiscoveredServerTransport, number> = {
  "tailscale-https": 0,
  tailnet: 1,
  lan: 2,
};

function stripTrailingSlash(url: string): string {
  return url.replace(/\/+$/u, "");
}

function parseIpv4Octets(address: string): readonly [number, number, number, number] | null {
  const parts = address.trim().split(".");
  if (parts.length !== 4) return null;
  const nums = parts.map((part) => (/^\d{1,3}$/u.test(part) ? Number(part) : -1));
  if (nums.some((n) => n < 0 || n > 255)) return null;
  return [nums[0]!, nums[1]!, nums[2]!, nums[3]!];
}

function isTailscaleCgnatIpv4(hostname: string): boolean {
  const octets = parseIpv4Octets(hostname);
  return octets !== null && octets[0] === 100 && octets[1] >= 64 && octets[1] <= 127;
}

/**
 * Extracts a private RFC1918 /24 subnet prefix (e.g. `192.168.1`) from a device's local IPv4.
 * Ignores loopback, link-local, public IPs, and Tailscale 100.64/10 CGNAT addresses.
 */
export function parsePrivateSubnetPrefix(
  ipv4: string | null | undefined,
): { readonly prefix: string; readonly selfOctet: number } | null {
  if (!ipv4) return null;
  const octets = parseIpv4Octets(ipv4);
  if (octets === null) return null;
  const [a, b, c, d] = octets;
  const isRfc1918 = a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
  if (!isRfc1918) return null;
  return {
    prefix: `${a}.${b}.${c}`,
    selfOctet: d,
  };
}

/**
 * Classifies a candidate server base URL as Tailscale HTTPS (`https://*.ts.net`), Tailnet, or LAN.
 */
export function classifyDiscoveredTransport(baseUrl: string): {
  readonly transport: DiscoveredServerTransport;
  readonly isTailscaleHttps: boolean;
} {
  try {
    const parsed = new URL(baseUrl);
    const hostname = parsed.hostname
      .toLowerCase()
      .replace(/^\[|\]$/gu, "")
      .replace(/\.+$/u, "");
    const isTsNet = hostname.endsWith(".ts.net");
    if (parsed.protocol === "https:" && isTsNet) {
      return { transport: "tailscale-https", isTailscaleHttps: true };
    }
    if (isTsNet || isTailscaleCgnatIpv4(hostname)) {
      return { transport: "tailnet", isTailscaleHttps: false };
    }
    return { transport: "lan", isTailscaleHttps: false };
  } catch {
    return { transport: "lan", isTailscaleHttps: false };
  }
}

export function formatDiscoveredDisplayAddress(baseUrl: string): string {
  try {
    const parsed = new URL(baseUrl);
    return parsed.host;
  } catch {
    return stripTrailingSlash(baseUrl);
  }
}

function normalizeCandidateOrigin(raw: string, preferHttps: boolean): string | null {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return null;
  const withScheme = /^[a-zA-Z][a-zA-Z\d+.-]*:\/\//u.test(trimmed)
    ? trimmed
    : preferHttps
      ? `https://${trimmed}`
      : normalizeServerAddressUrl(trimmed);
  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    return stripTrailingSlash(parsed.origin);
  } catch {
    return null;
  }
}

/**
 * Generates deduplicated, prioritized discovery candidates from Tailscale URL hints, last-known
 * server hosts, and optional local RFC1918 `/24` subnet addresses.
 */
export function buildDiscoveryCandidates(
  options: BuildDiscoveryCandidatesOptions,
): ReadonlyArray<DiscoveryCandidate> {
  const port = options.port ?? LUNAX_DEFAULT_PORT;
  const maxSubnetHosts = options.maxSubnetHosts ?? 254;
  const seen = new Set<string>();
  const candidates: Array<DiscoveryCandidate> = [];

  const pushUnique = (baseUrl: string | null, source: DiscoveryCandidateSource) => {
    if (baseUrl === null) return;
    const key = baseUrl.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    candidates.push({ baseUrl, source });
  };

  // 1) Explicit Tailscale HTTPS / MagicDNS hints get top priority.
  for (const hint of options.tailscaleHints ?? []) {
    pushUnique(normalizeCandidateOrigin(hint, true), "tailscale-hint");
  }

  // 2) Last-known hosts (and their Lunax default port sibling when coming from an older port).
  for (const known of options.knownUrls ?? []) {
    const origin = normalizeCandidateOrigin(known, false);
    if (origin === null) continue;
    const { isTailscaleHttps } = classifyDiscoveredTransport(origin);
    pushUnique(origin, isTailscaleHttps ? "tailscale-hint" : "known-host");
    try {
      const parsed = new URL(origin);
      if (parsed.protocol === "http:" && parsed.port !== String(port)) {
        pushUnique(`http://${parsed.hostname}:${port}`, "known-host");
      }
      if (parsed.hostname.toLowerCase().endsWith(".ts.net") && parsed.protocol !== "https:") {
        pushUnique(`https://${parsed.hostname}`, "tailscale-hint");
      }
    } catch {
      // Ignore unparseable sibling derivation.
    }
  }

  // 3) Local RFC1918 /24 subnet hints (from device Wi-Fi IP or explicit prefixes).
  const subnetSpecs: Array<{ readonly prefix: string; readonly selfOctet: number | null }> = [];
  const seenPrefixes = new Set<string>();
  const localSubnet = parsePrivateSubnetPrefix(options.localIpv4);
  if (localSubnet !== null) {
    seenPrefixes.add(localSubnet.prefix);
    subnetSpecs.push(localSubnet);
  }
  for (const rawPrefix of options.subnetPrefixes ?? []) {
    const cleaned = rawPrefix.trim().replace(/\.+$/u, "");
    const parts = cleaned.split(".");
    if (parts.length !== 3) continue;
    if (parsePrivateSubnetPrefix(`${cleaned}.1`) === null) continue;
    if (seenPrefixes.has(cleaned)) continue;
    seenPrefixes.add(cleaned);
    subnetSpecs.push({ prefix: cleaned, selfOctet: null });
  }

  let subnetAdded = 0;
  for (const spec of subnetSpecs) {
    for (let octet = 1; octet <= 254 && subnetAdded < maxSubnetHosts; octet += 1) {
      if (spec.selfOctet !== null && octet === spec.selfOctet) continue;
      const beforeSize = candidates.length;
      pushUnique(`http://${spec.prefix}.${octet}:${port}`, "lan-subnet");
      if (candidates.length > beforeSize) {
        subnetAdded += 1;
      }
    }
  }

  return candidates;
}

interface RawEnvironmentDescriptor {
  readonly environmentId?: unknown;
  readonly label?: unknown;
  readonly serverVersion?: unknown;
  readonly capabilities?: unknown;
  readonly platform?: {
    readonly os?: unknown;
  };
}

function parseDescriptorPayload(payload: unknown): {
  readonly environmentId: string;
  readonly label: string;
  readonly serverVersion: string;
  readonly platformOs: string;
} | null {
  if (typeof payload !== "object" || payload === null) return null;
  const candidate = payload as RawEnvironmentDescriptor;
  if (
    typeof candidate.environmentId !== "string" ||
    candidate.environmentId.trim().length === 0 ||
    typeof candidate.label !== "string" ||
    candidate.label.trim().length === 0 ||
    typeof candidate.serverVersion !== "string" ||
    candidate.serverVersion.trim().length === 0 ||
    typeof candidate.capabilities !== "object" ||
    candidate.capabilities === null
  ) {
    return null;
  }
  const platformOs =
    typeof candidate.platform?.os === "string" && candidate.platform.os.trim().length > 0
      ? candidate.platform.os.trim()
      : "unknown";
  return {
    environmentId: candidate.environmentId.trim(),
    label: candidate.label.trim(),
    serverVersion: candidate.serverVersion.trim(),
    platformOs,
  };
}

/**
 * Probes a single candidate's `/.well-known/t3/environment` endpoint with a bounded Hermes-safe
 * timeout and returns a normalized `DiscoveredLunaxServer` if it answers with a valid descriptor.
 */
export async function probeLunaxEnvironment(
  candidate: DiscoveryCandidate,
  options: ProbeLunaxEnvironmentOptions = {},
): Promise<DiscoveredLunaxServer | null> {
  if (options.signal?.aborted) {
    return null;
  }
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  if (typeof fetchImpl !== "function") {
    return null;
  }

  const timeoutMs = options.timeoutMs ?? DEFAULT_SUBNET_PROBE_TIMEOUT_MS;
  const now = options.now ?? (() => Date.now());
  const controller = new AbortController();
  const onParentAbort = () => controller.abort();
  options.signal?.addEventListener("abort", onParentAbort, { once: true });
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const startedAt = now();

  try {
    const probeUrl = `${stripTrailingSlash(candidate.baseUrl)}${WELL_KNOWN_ENVIRONMENT_PATH}`;
    const response = await fetchImpl(probeUrl, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: controller.signal,
    });
    if (!response.ok) {
      return null;
    }
    const json: unknown = await response.json();
    const descriptor = parseDescriptorPayload(json);
    if (descriptor === null) {
      return null;
    }
    const { transport, isTailscaleHttps } = classifyDiscoveredTransport(candidate.baseUrl);
    return {
      environmentId: descriptor.environmentId,
      label: descriptor.label,
      baseUrl: stripTrailingSlash(candidate.baseUrl),
      displayAddress: formatDiscoveredDisplayAddress(candidate.baseUrl),
      serverVersion: descriptor.serverVersion,
      platformOs: descriptor.platformOs,
      transport,
      isTailscaleHttps,
      latencyMs: Math.max(0, Math.round(now() - startedAt)),
      source: candidate.source,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener("abort", onParentAbort);
  }
}

function isPreferredDiscovery(
  candidate: DiscoveredLunaxServer,
  existing: DiscoveredLunaxServer,
): boolean {
  const candidateRank = TRANSPORT_RANK[candidate.transport];
  const existingRank = TRANSPORT_RANK[existing.transport];
  if (candidateRank !== existingRank) {
    return candidateRank < existingRank;
  }
  return candidate.latencyMs < existing.latencyMs;
}

/**
 * Deduplicates discovered PCs by `environmentId` (preferring Tailscale HTTPS over plain Tailnet
 * over LAN) and returns a deterministically sorted list.
 */
export function rankDiscoveredServers(
  servers: ReadonlyArray<DiscoveredLunaxServer>,
): ReadonlyArray<DiscoveredLunaxServer> {
  const bestById = new Map<string, DiscoveredLunaxServer>();
  for (const server of servers) {
    const current = bestById.get(server.environmentId);
    if (current === undefined || isPreferredDiscovery(server, current)) {
      bestById.set(server.environmentId, server);
    }
  }
  return [...bestById.values()].sort((a, b) => {
    const rankDiff = TRANSPORT_RANK[a.transport] - TRANSPORT_RANK[b.transport];
    if (rankDiff !== 0) return rankDiff;
    if (a.latencyMs !== b.latencyMs) return a.latencyMs - b.latencyMs;
    return a.label.localeCompare(b.label);
  });
}

/**
 * Discovers Lunax servers across Tailscale hints, last-known hosts, and local LAN subnets using
 * bounded parallel probes and fast per-host timeouts.
 */
export async function discoverLunaxServers(
  options: DiscoverLunaxServersOptions = {},
): Promise<ReadonlyArray<DiscoveredLunaxServer>> {
  const candidates = buildDiscoveryCandidates(options);
  if (candidates.length === 0 || options.signal?.aborted) {
    return [];
  }

  const concurrency = Math.max(
    1,
    Math.min(options.concurrency ?? DEFAULT_DISCOVERY_CONCURRENCY, candidates.length),
  );
  const priorityTimeoutMs = options.priorityTimeoutMs ?? DEFAULT_PRIORITY_PROBE_TIMEOUT_MS;
  const subnetTimeoutMs = options.subnetTimeoutMs ?? DEFAULT_SUBNET_PROBE_TIMEOUT_MS;

  const discovered: Array<DiscoveredLunaxServer> = [];
  let cursor = 0;

  const worker = async () => {
    while (!options.signal?.aborted) {
      const index = cursor;
      cursor += 1;
      if (index >= candidates.length) {
        return;
      }
      const candidate = candidates[index]!;
      const timeoutMs = candidate.source === "lan-subnet" ? subnetTimeoutMs : priorityTimeoutMs;
      const found = await probeLunaxEnvironment(candidate, {
        fetchImpl: options.fetchImpl,
        timeoutMs,
        signal: options.signal,
        now: options.now,
      });
      if (found !== null && !options.signal?.aborted) {
        discovered.push(found);
        options.onUpdate?.(rankDiscoveredServers(discovered));
      }
    }
  };

  const workers: Array<Promise<void>> = [];
  for (let i = 0; i < concurrency; i += 1) {
    workers.push(worker());
  }
  await Promise.all(workers);
  return rankDiscoveredServers(discovered);
}
