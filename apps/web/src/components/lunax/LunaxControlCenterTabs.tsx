import {
  DEFAULT_LUNAX_HUB_URL,
  type LunaxCloudHubStatusSnapshot,
} from "@t3tools/shared/lunaxCloudHub";
import { T, useGT, Var } from "gt-react";
import {
  ArrowLeftRightIcon,
  BrainIcon,
  CheckIcon,
  ClockIcon,
  CloudIcon,
  CopyIcon,
  CpuIcon,
  ExternalLinkIcon,
  NetworkIcon,
  PlayIcon,
  PlusIcon,
  QrCodeIcon,
  ShieldCheckIcon,
  Trash2Icon,
  WifiIcon,
  WrenchIcon,
  XIcon,
} from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";

import {
  createLunaxCloudPairingLink,
  type LunaxCloudPairingTicket,
  normalizeLunaxCloudStatus,
  openLunaxExternalUrl,
  setLunaxCloudTunnelEnabled,
  startLunaxGithubOAuth,
} from "../../lib/lunaxCloud";
import { useEnvironmentHttpBaseUrl, usePrimaryEnvironmentId } from "../../state/environments";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { QRCodeSvg } from "../ui/qr-code";
import { RefreshIcon } from "../ui/refresh-icon";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import {
  LunaxHardwareCenterSection,
  normalizeHardwareData,
  type ControlCenterHardwareData,
} from "./LunaxHardwareCenterSection";
import { lunaxFetch, lunaxFetchUrl, resolveVoiceApiUrl } from "./LunaxVoiceHud";

export type ControlCenterTab =
  | "memory"
  | "routines"
  | "failover"
  | "mesh"
  | "cloud"
  | "os-mcp"
  | "hardware";

export interface ControlCenterMemoryRecord {
  readonly id: string;
  readonly kind: string;
  readonly title: string | null;
  readonly content: string;
  readonly tags: readonly string[];
  readonly importance: number;
  readonly updatedAt: string | null;
}

export interface ControlCenterRoutineRecord {
  readonly id: string;
  readonly name: string;
  readonly description: string | null;
  readonly kind: string;
  readonly enabled: boolean;
  readonly intervalMinutes: number | null;
  readonly lastRunAt: string | null;
}

export interface ControlCenterApprovalRecord {
  readonly id: string;
  readonly routineName: string;
  readonly summary: string;
  readonly status: string;
  readonly createdAt: string | null;
}

export interface ControlCenterFailoverChainEntry {
  readonly instanceId: string;
  readonly model: string;
}

export interface ControlCenterFailoverCooldown {
  readonly instanceId: string;
  readonly reason: string;
  readonly untilIso: string;
}

export interface ControlCenterFailoverStatus {
  readonly enabled: boolean;
  readonly cooldownMs: number;
  readonly windowMs: number;
  readonly chain: readonly ControlCenterFailoverChainEntry[];
  readonly cooldowns: readonly ControlCenterFailoverCooldown[];
}

export interface ControlCenterMeshStatus {
  readonly mdnsActive: boolean;
  readonly mdnsServiceName: string | null;
  readonly lanIps: readonly string[];
  readonly port: number | null;
  readonly tailscaleEnabled: boolean;
  readonly tailscaleUrl: string | null;
  readonly tailscaleError: string | null;
  readonly firewallRuleActive: boolean | null;
  readonly firewallSummary: string | null;
  readonly firewallElevatedCommand: string | null;
  readonly pairingUrls: readonly string[];
}

export interface ControlCenterOsTool {
  readonly name: string;
  readonly description: string;
  readonly scope: string;
  readonly mode: string;
}

export interface ControlCenterOsAuditEntry {
  readonly id: string;
  readonly timestamp: string;
  readonly tool: string;
  readonly decision: string;
  readonly outcome: string;
  readonly durationMs: number | null;
}

export interface ControlCenterOsApprovalRecord {
  readonly id: string;
  readonly tool: string;
  readonly summary: string;
  readonly status: string;
  readonly createdAt: string | null;
}

export interface LunaxControlCenterInitialData {
  readonly memories?: readonly ControlCenterMemoryRecord[];
  readonly routines?: readonly ControlCenterRoutineRecord[];
  readonly approvals?: readonly ControlCenterApprovalRecord[];
  readonly osApprovals?: readonly ControlCenterOsApprovalRecord[];
  readonly failover?: ControlCenterFailoverStatus | null;
  readonly mesh?: ControlCenterMeshStatus | null;
  readonly cloud?: LunaxCloudHubStatusSnapshot | null;
  readonly osTools?: readonly ControlCenterOsTool[];
  readonly osAudit?: readonly ControlCenterOsAuditEntry[];
  readonly hardware?: ControlCenterHardwareData | null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : null;
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

async function readServerErrorMessage(response: Response, fallback: string): Promise<string> {
  const payload = asRecord(await response.json().catch(() => null));
  const message = asString(payload?.message);
  return message ?? fallback;
}

export function normalizeMemoryResponse(raw: unknown): ControlCenterMemoryRecord[] {
  const obj = asRecord(raw);
  const list = Array.isArray(raw) ? raw : Array.isArray(obj?.memories) ? obj.memories : [];
  const items: ControlCenterMemoryRecord[] = [];
  for (const entry of list) {
    const rec = asRecord(entry);
    if (!rec) continue;
    const id = asString(rec.id);
    const content = asString(rec.content);
    if (!id || !content) continue;
    items.push({
      id,
      kind: asString(rec.kind) ?? "fact",
      title: asString(rec.title),
      content,
      tags: Array.isArray(rec.tags)
        ? rec.tags.filter((tag): tag is string => typeof tag === "string")
        : [],
      importance:
        typeof rec.importance === "number" && Number.isFinite(rec.importance)
          ? rec.importance
          : 0.5,
      updatedAt: asString(rec.updatedAt),
    });
  }
  return items;
}

export function normalizeRoutinesResponse(raw: unknown): {
  readonly routines: ControlCenterRoutineRecord[];
  readonly approvals: ControlCenterApprovalRecord[];
  readonly failover: ControlCenterFailoverStatus | null;
} {
  const obj = asRecord(raw);
  const rawRoutines = Array.isArray(obj?.routines) ? obj.routines : [];
  const rawApprovals = Array.isArray(obj?.approvals) ? obj.approvals : [];

  const routines: ControlCenterRoutineRecord[] = [];
  for (const entry of rawRoutines) {
    const rec = asRecord(entry);
    if (!rec) continue;
    const id = asString(rec.id);
    const name = asString(rec.name);
    if (!id || !name) continue;
    routines.push({
      id,
      name,
      description: asString(rec.description),
      kind: asString(rec.kind) ?? "custom",
      enabled: rec.enabled !== false,
      intervalMinutes:
        typeof rec.intervalMinutes === "number" && Number.isFinite(rec.intervalMinutes)
          ? rec.intervalMinutes
          : null,
      lastRunAt: asString(rec.lastRunAt),
    });
  }

  const approvals: ControlCenterApprovalRecord[] = [];
  for (const entry of rawApprovals) {
    const rec = asRecord(entry);
    if (!rec) continue;
    const id = asString(rec.id);
    if (!id) continue;
    const status = asString(rec.status) ?? "pending";
    approvals.push({
      id,
      routineName: asString(rec.routineName) ?? asString(rec.routineId) ?? id,
      summary: asString(rec.summary) ?? asString(rec.reason) ?? asString(rec.action) ?? id,
      status,
      createdAt: asString(rec.createdAt),
    });
  }

  const failover = obj?.failover ? normalizeFailoverResponse(obj.failover) : null;
  return { routines, approvals, failover };
}

export function normalizeFailoverResponse(raw: unknown): ControlCenterFailoverStatus | null {
  const obj = asRecord(raw);
  if (!obj) return null;
  const policy = asRecord(obj.policy) ?? obj;
  const rawChain = Array.isArray(policy.chain) ? policy.chain : [];
  const chain: ControlCenterFailoverChainEntry[] = [];
  for (const item of rawChain) {
    const rec = asRecord(item);
    if (!rec) continue;
    const instanceId = asString(rec.instanceId);
    const model = asString(rec.model);
    if (!instanceId || !model) continue;
    chain.push({ instanceId, model });
  }

  const rawCooldowns = Array.isArray(obj.cooldowns) ? obj.cooldowns : [];
  const cooldowns: ControlCenterFailoverCooldown[] = [];
  for (const item of rawCooldowns) {
    const rec = asRecord(item);
    if (!rec) continue;
    const instanceId = asString(rec.instanceId);
    if (!instanceId) continue;
    cooldowns.push({
      instanceId,
      reason: asString(rec.reason) ?? "quota",
      untilIso: asString(rec.untilIso) ?? "",
    });
  }

  return {
    enabled: policy.enabled !== false,
    cooldownMs:
      typeof policy.cooldownMs === "number" && Number.isFinite(policy.cooldownMs)
        ? policy.cooldownMs
        : 900_000,
    windowMs:
      typeof policy.windowMs === "number" && Number.isFinite(policy.windowMs)
        ? policy.windowMs
        : 300_000,
    chain,
    cooldowns,
  };
}

export function normalizeMeshResponse(raw: unknown): ControlCenterMeshStatus | null {
  const obj = asRecord(raw);
  if (!obj) return null;
  const mdns = asRecord(obj.mdns);
  const tailscale = asRecord(obj.tailscale) ?? asRecord(obj.tailscaleServe);
  const firewall = asRecord(obj.firewall);

  const lanIps = Array.isArray(obj.lanIps)
    ? obj.lanIps.filter((ip): ip is string => typeof ip === "string")
    : Array.isArray(obj.lanAddresses)
      ? obj.lanAddresses.filter((ip): ip is string => typeof ip === "string")
      : [];

  const pairingUrlsObj = asRecord(obj.pairingUrls);
  const pairingUrls = Array.isArray(obj.pairingUrls)
    ? obj.pairingUrls.filter((url): url is string => typeof url === "string")
    : Array.isArray(pairingUrlsObj?.all)
      ? pairingUrlsObj.all.filter((url): url is string => typeof url === "string")
      : Array.isArray(obj.pairUrls)
        ? obj.pairUrls.filter((url): url is string => typeof url === "string")
        : [];

  const firewallRuleActive =
    typeof firewall?.allowed === "boolean"
      ? firewall.allowed
      : firewall?.status === "allowed_private"
        ? true
        : typeof firewall?.ruleExists === "boolean"
          ? firewall.ruleExists
          : typeof firewall?.enabled === "boolean"
            ? firewall.enabled
            : null;

  return {
    mdnsActive: Boolean(mdns?.active ?? mdns?.advertising ?? obj.mdnsActive ?? false),
    mdnsServiceName:
      asString(mdns?.serviceType) ?? asString(mdns?.serviceName) ?? "_lunax._tcp.local",
    lanIps,
    port: typeof obj.port === "number" && Number.isFinite(obj.port) ? obj.port : null,
    tailscaleEnabled: Boolean(
      tailscale?.serveActive ??
      tailscale?.enabled ??
      tailscale?.serving ??
      tailscale?.active ??
      obj.tailscaleServeEnabled ??
      false,
    ),
    tailscaleUrl:
      asString(tailscale?.httpsUrl) ?? asString(tailscale?.url) ?? asString(obj.tailscaleUrl),
    tailscaleError: asString(tailscale?.errorMessage),
    firewallRuleActive,
    firewallSummary:
      asString(firewall?.summary) ?? asString(firewall?.message) ?? asString(firewall?.status),
    firewallElevatedCommand: asString(firewall?.elevatedCommand),
    pairingUrls,
  };
}

export function normalizeOsToolsResponse(raw: unknown): ControlCenterOsTool[] {
  const obj = asRecord(raw);
  const policy = asRecord(obj?.policy);
  const scopes = asRecord(policy?.scopes) ?? asRecord(obj?.scopes);
  const list = Array.isArray(obj?.tools) ? obj.tools : Array.isArray(raw) ? raw : [];
  const tools: ControlCenterOsTool[] = [];
  for (const entry of list) {
    const rec = asRecord(entry);
    if (!rec) continue;
    const name = asString(rec.name);
    if (!name) continue;
    const scope = asString(rec.scope) ?? asString(rec.permissionScope) ?? "read_context";
    const mode =
      asString(rec.policyMode) ??
      (scopes && typeof scopes[scope] === "string" ? String(scopes[scope]) : "deny");
    tools.push({
      name,
      description: asString(rec.description) ?? "",
      scope,
      mode,
    });
  }
  return tools;
}

export function normalizeOsAuditResponse(raw: unknown): ControlCenterOsAuditEntry[] {
  const obj = asRecord(raw);
  const list = Array.isArray(obj?.entries)
    ? obj.entries
    : Array.isArray(obj?.audit)
      ? obj.audit
      : Array.isArray(raw)
        ? raw
        : [];
  const entries: ControlCenterOsAuditEntry[] = [];
  for (const entry of list) {
    const rec = asRecord(entry);
    if (!rec) continue;
    const tool = asString(rec.tool);
    if (!tool) continue;
    entries.push({
      id: asString(rec.id) ?? `${tool}-${entries.length}`,
      timestamp: asString(rec.timestamp) ?? "",
      tool,
      decision: asString(rec.decision) ?? "deny",
      outcome: asString(rec.outcome) ?? "ok",
      durationMs:
        typeof rec.durationMs === "number" && Number.isFinite(rec.durationMs)
          ? Math.round(rec.durationMs)
          : null,
    });
  }
  return entries;
}

export function normalizeOsApprovalsResponse(raw: unknown): ControlCenterOsApprovalRecord[] {
  const obj = asRecord(raw);
  const list = Array.isArray(raw)
    ? raw
    : Array.isArray(obj?.approvals)
      ? obj.approvals
      : Array.isArray(obj?.pending)
        ? obj.pending
        : [];
  const items: ControlCenterOsApprovalRecord[] = [];
  for (const entry of list) {
    const rec = asRecord(entry);
    if (!rec) continue;
    const id = asString(rec.id);
    if (!id) continue;
    const tool = asString(rec.tool) ?? asString(rec.toolName) ?? asString(rec.action) ?? id;
    items.push({
      id,
      tool,
      summary: asString(rec.summary) ?? asString(rec.reason) ?? tool,
      status: asString(rec.status) ?? "pending",
      createdAt: asString(rec.createdAt),
    });
  }
  return items;
}

function scopeBadgeVariant(mode: string): "success" | "warning" | "outline" {
  if (mode === "allow") return "success";
  if (mode === "approval") return "warning";
  return "outline";
}

function nextScopePolicyMode(current: string): "allow" | "approval" | "deny" {
  if (current === "deny") return "approval";
  if (current === "approval") return "allow";
  return "deny";
}

type ControlCenterTabFetchResult =
  | {
      readonly tab: "memory";
      readonly ok: true;
      readonly memories: readonly ControlCenterMemoryRecord[];
    }
  | {
      readonly tab: "routines";
      readonly ok: true;
      readonly routines: readonly ControlCenterRoutineRecord[];
      readonly approvals: readonly ControlCenterApprovalRecord[];
      readonly failover: ControlCenterFailoverStatus | null;
    }
  | {
      readonly tab: "failover";
      readonly ok: true;
      readonly failover: ControlCenterFailoverStatus | null;
    }
  | { readonly tab: "mesh"; readonly ok: true; readonly mesh: ControlCenterMeshStatus | null }
  | {
      readonly tab: "cloud";
      readonly ok: true;
      readonly cloud: LunaxCloudHubStatusSnapshot | null;
    }
  | {
      readonly tab: "os-mcp";
      readonly ok: true;
      readonly osTools: readonly ControlCenterOsTool[];
      readonly osAudit: readonly ControlCenterOsAuditEntry[] | null;
      readonly osApprovals: readonly ControlCenterOsApprovalRecord[] | null;
    }
  | {
      readonly tab: "hardware";
      readonly ok: true;
      readonly hardware: ControlCenterHardwareData | null;
    }
  | { readonly tab: ControlCenterTab; readonly ok: false; readonly status: number | null };

async function requestControlCenterTab(
  httpBaseUrl: string | null,
  tab: ControlCenterTab,
  memoryQuery: string,
): Promise<ControlCenterTabFetchResult> {
  try {
    if (tab === "memory") {
      const q = memoryQuery.trim();
      const url = resolveVoiceApiUrl(
        httpBaseUrl,
        q.length > 0
          ? `/api/lunax/memory?q=${encodeURIComponent(q)}&limit=25`
          : "/api/lunax/memory?limit=25",
      );
      const response = await lunaxFetchUrl(url);
      if (!response.ok) return { tab, ok: false, status: response.status };
      return { tab, ok: true, memories: normalizeMemoryResponse(await response.json()) };
    }
    if (tab === "routines") {
      const response = await lunaxFetch(httpBaseUrl, "/api/lunax/routines");
      if (!response.ok) return { tab, ok: false, status: response.status };
      const parsed = normalizeRoutinesResponse(await response.json());
      return {
        tab,
        ok: true,
        routines: parsed.routines,
        approvals: parsed.approvals,
        failover: parsed.failover,
      };
    }
    if (tab === "failover") {
      const response = await lunaxFetch(httpBaseUrl, "/api/lunax/failover");
      if (!response.ok) return { tab, ok: false, status: response.status };
      return { tab, ok: true, failover: normalizeFailoverResponse(await response.json()) };
    }
    if (tab === "mesh") {
      const response = await lunaxFetch(httpBaseUrl, "/api/lunax/mesh/status");
      if (!response.ok) return { tab, ok: false, status: response.status };
      return { tab, ok: true, mesh: normalizeMeshResponse(await response.json()) };
    }
    if (tab === "cloud") {
      const response = await lunaxFetch(httpBaseUrl, "/api/lunax/cloud/status");
      if (!response.ok) return { tab, ok: false, status: response.status };
      return { tab, ok: true, cloud: normalizeLunaxCloudStatus(await response.json()) };
    }
    if (tab === "hardware") {
      const [statusRes, portsRes] = await Promise.all([
        lunaxFetch(httpBaseUrl, "/api/lunax/hardware/status"),
        lunaxFetch(httpBaseUrl, "/api/lunax/hardware/serial/ports"),
      ]);
      if (!statusRes.ok) return { tab, ok: false, status: statusRes.status };
      const statusRaw = await statusRes.json();
      const portsRaw = portsRes.ok ? await portsRes.json() : null;
      return { tab, ok: true, hardware: normalizeHardwareData(statusRaw, portsRaw) };
    }
    const [toolsRes, auditRes, osApprovalsRes] = await Promise.all([
      lunaxFetch(httpBaseUrl, "/api/lunax/os-mcp/tools"),
      lunaxFetch(httpBaseUrl, "/api/lunax/os-mcp/audit?limit=12"),
      lunaxFetch(httpBaseUrl, "/api/lunax/os-mcp/approvals").catch(() => null),
    ]);
    if (!toolsRes.ok) return { tab: "os-mcp", ok: false, status: toolsRes.status };
    const osTools = normalizeOsToolsResponse(await toolsRes.json());
    const osAudit = auditRes.ok ? normalizeOsAuditResponse(await auditRes.json()) : null;
    const osApprovals = osApprovalsRes?.ok
      ? normalizeOsApprovalsResponse(await osApprovalsRes.json().catch(() => null))
      : null;
    return { tab: "os-mcp", ok: true, osTools, osAudit, osApprovals };
  } catch {
    return { tab, ok: false, status: null };
  }
}

export interface LunaxControlCenterTabsProps {
  readonly initialTab?: ControlCenterTab;
  readonly initialData?: LunaxControlCenterInitialData;
  readonly onPendingApprovalsCountChange?: (count: number) => void;
  readonly onOpenArduino?: () => void;
}

export function LunaxControlCenterTabs({
  initialTab = "memory",
  initialData,
  onPendingApprovalsCountChange,
  onOpenArduino,
}: LunaxControlCenterTabsProps) {
  const gt = useGT();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const httpBaseUrl = useEnvironmentHttpBaseUrl(primaryEnvironmentId);

  const [activeTab, setActiveTab] = useState<ControlCenterTab>(initialTab);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [memories, setMemories] = useState<readonly ControlCenterMemoryRecord[]>(
    () => initialData?.memories ?? [],
  );
  const [memoryQuery, setMemoryQuery] = useState("");
  const [memoryDraft, setMemoryDraft] = useState("");

  const [routines, setRoutines] = useState<readonly ControlCenterRoutineRecord[]>(
    () => initialData?.routines ?? [],
  );
  const [approvals, setApprovals] = useState<readonly ControlCenterApprovalRecord[]>(
    () => initialData?.approvals ?? [],
  );
  const [failover, setFailover] = useState<ControlCenterFailoverStatus | null>(
    () => initialData?.failover ?? null,
  );
  const [mesh, setMesh] = useState<ControlCenterMeshStatus | null>(() => initialData?.mesh ?? null);
  const [cloud, setCloud] = useState<LunaxCloudHubStatusSnapshot | null>(
    () => initialData?.cloud ?? null,
  );
  const [cloudHubUrlInput, setCloudHubUrlInput] = useState(
    () => initialData?.cloud?.hubUrl ?? DEFAULT_LUNAX_HUB_URL,
  );
  const [cloudPairing, setCloudPairing] = useState<LunaxCloudPairingTicket | null>(null);
  const [cloudBusy, setCloudBusy] = useState(false);
  const [cloudCopied, setCloudCopied] = useState(false);
  const [osTools, setOsTools] = useState<readonly ControlCenterOsTool[]>(
    () => initialData?.osTools ?? [],
  );
  const [osAudit, setOsAudit] = useState<readonly ControlCenterOsAuditEntry[]>(
    () => initialData?.osAudit ?? [],
  );
  const [osApprovals, setOsApprovals] = useState<readonly ControlCenterOsApprovalRecord[]>(
    () => initialData?.osApprovals ?? [],
  );
  const [hardwareData, setHardwareData] = useState<ControlCenterHardwareData | null>(
    () => initialData?.hardware ?? null,
  );

  const formatFetchError = (tab: ControlCenterTab, status: number | null): string => {
    if (status === null) {
      return gt("Sunucu kontrol merkezi uç noktasına ulaşılamadı.");
    }
    if (tab === "memory") {
      return gt("Hafıza API'si şu an yanıt vermiyor (HTTP {status}).", { status });
    }
    if (tab === "routines") {
      return gt("Rutinler API'si şu an yanıt vermiyor (HTTP {status}).", { status });
    }
    if (tab === "failover") {
      return gt("Kota devri API'si şu an yanıt vermiyor (HTTP {status}).", { status });
    }
    if (tab === "mesh") {
      return gt("Mesh API'si şu an yanıt vermiyor (HTTP {status}).", { status });
    }
    if (tab === "cloud") {
      return gt("Bulut Hub API'si şu an yanıt vermiyor (HTTP {status}).", { status });
    }
    if (tab === "hardware") {
      return gt("Donanım API'si şu an yanıt vermiyor (HTTP {status}).", { status });
    }
    return gt("OS MCP API'si şu an yanıt vermiyor (HTTP {status}).", { status });
  };

  const applyTabResult = (result: ControlCenterTabFetchResult) => {
    if (!result.ok) {
      setError(formatFetchError(result.tab, result.status));
      return;
    }
    setError(null);
    if (result.tab === "memory") {
      setMemories(result.memories);
    } else if (result.tab === "routines") {
      setRoutines(result.routines);
      setApprovals(result.approvals);
      if (result.failover) setFailover(result.failover);
    } else if (result.tab === "failover") {
      setFailover(result.failover);
    } else if (result.tab === "mesh") {
      setMesh(result.mesh);
    } else if (result.tab === "cloud") {
      setCloud(result.cloud);
      if (result.cloud?.hubUrl) setCloudHubUrlInput(result.cloud.hubUrl);
    } else if (result.tab === "hardware") {
      setHardwareData(result.hardware);
    } else {
      setOsTools(result.osTools);
      if (result.osAudit) setOsAudit(result.osAudit);
      if (result.osApprovals) setOsApprovals(result.osApprovals);
    }
  };

  const loadTab = async (tab: ControlCenterTab, queryOverride?: string) => {
    setLoading(true);
    setError(null);
    const result = await requestControlCenterTab(httpBaseUrl, tab, queryOverride ?? memoryQuery);
    applyTabResult(result);
    setLoading(false);
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- fetches the active Control Center tab from the server when mounted or switched
  useEffect(() => {
    if (initialData !== undefined) return;
    let cancelled = false;
    void requestControlCenterTab(httpBaseUrl, activeTab, "").then((result) => {
      if (cancelled) return;
      if (!result.ok) {
        setError(
          result.status === null
            ? gt("Sunucu kontrol merkezi uç noktasına ulaşılamadı.")
            : result.tab === "memory"
              ? gt("Hafıza API'si şu an yanıt vermiyor (HTTP {status}).", { status: result.status })
              : result.tab === "routines"
                ? gt("Rutinler API'si şu an yanıt vermiyor (HTTP {status}).", {
                    status: result.status,
                  })
                : result.tab === "failover"
                  ? gt("Kota devri API'si şu an yanıt vermiyor (HTTP {status}).", {
                      status: result.status,
                    })
                  : result.tab === "mesh"
                    ? gt("Mesh API'si şu an yanıt vermiyor (HTTP {status}).", {
                        status: result.status,
                      })
                    : result.tab === "cloud"
                      ? gt("Bulut Hub API'si şu an yanıt vermiyor (HTTP {status}).", {
                          status: result.status,
                        })
                      : result.tab === "hardware"
                        ? gt("Donanım API'si şu an yanıt vermiyor (HTTP {status}).", {
                            status: result.status,
                          })
                        : gt("OS MCP API'si şu an yanıt vermiyor (HTTP {status}).", {
                            status: result.status,
                          }),
        );
        return;
      }
      setError(null);
      if (result.tab === "memory") {
        setMemories(result.memories);
      } else if (result.tab === "routines") {
        setRoutines(result.routines);
        setApprovals(result.approvals);
        if (result.failover) setFailover(result.failover);
      } else if (result.tab === "failover") {
        setFailover(result.failover);
      } else if (result.tab === "mesh") {
        setMesh(result.mesh);
      } else if (result.tab === "cloud") {
        setCloud(result.cloud);
        if (result.cloud?.hubUrl) setCloudHubUrlInput(result.cloud.hubUrl);
      } else if (result.tab === "hardware") {
        setHardwareData(result.hardware);
      } else {
        setOsTools(result.osTools);
        if (result.osAudit) setOsAudit(result.osAudit);
        if (result.osApprovals) setOsApprovals(result.osApprovals);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [activeTab, gt, httpBaseUrl, initialData]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- loads pending Routine and OS-MCP approval queues on mount so approval counts are visible across all tabs
  useEffect(() => {
    if (initialData !== undefined) return;
    let cancelled = false;
    void Promise.all([
      lunaxFetch(httpBaseUrl, "/api/lunax/routines").catch(() => null),
      lunaxFetch(httpBaseUrl, "/api/lunax/os-mcp/approvals").catch(() => null),
    ]).then(async ([routinesRes, osApprovalsRes]) => {
      if (cancelled) return;
      if (routinesRes?.ok) {
        const parsed = normalizeRoutinesResponse(await routinesRes.json().catch(() => null));
        if (!cancelled) {
          setApprovals(parsed.approvals);
        }
      }
      if (osApprovalsRes?.ok) {
        const parsedOs = normalizeOsApprovalsResponse(
          await osApprovalsRes.json().catch(() => null),
        );
        if (!cancelled) {
          setOsApprovals(parsedOs);
        }
      }
    });
    return () => {
      cancelled = true;
    };
  }, [httpBaseUrl, initialData]);

  const handleTabChange = (values: readonly string[]) => {
    const next = values[0];
    if (
      next === "memory" ||
      next === "routines" ||
      next === "failover" ||
      next === "mesh" ||
      next === "cloud" ||
      next === "os-mcp" ||
      next === "hardware"
    ) {
      setActiveTab(next);
    }
  };

  const handleAddMemory = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const content = memoryDraft.trim();
    if (content.length === 0) return;
    try {
      const response = await lunaxFetch(httpBaseUrl, "/api/lunax/memory", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ kind: "fact", content }),
      });
      if (!response.ok) {
        setError(await readServerErrorMessage(response, gt("Hafıza kaydı eklenemedi.")));
        return;
      }
      setMemoryDraft("");
      await loadTab("memory");
    } catch {
      setError(gt("Hafıza kaydı eklenemedi."));
    }
  };

  const handleDeleteMemory = async (id: string) => {
    try {
      const response = await lunaxFetch(
        httpBaseUrl,
        `/api/lunax/memory/${encodeURIComponent(id)}`,
        {
          method: "DELETE",
        },
      );
      if (!response.ok) {
        setError(await readServerErrorMessage(response, gt("Hafıza kaydı silinemedi.")));
        return;
      }
      setMemories((prev) => prev.filter((item) => item.id !== id));
    } catch {
      setError(gt("Hafıza kaydı silinemedi."));
    }
  };

  const handleRunRoutine = async (id: string) => {
    try {
      const response = await lunaxFetch(
        httpBaseUrl,
        `/api/lunax/routines/${encodeURIComponent(id)}/run`,
        { method: "POST" },
      );
      if (!response.ok) {
        setError(await readServerErrorMessage(response, gt("Rutin çalıştırılamadı.")));
        return;
      }
      await loadTab("routines");
    } catch {
      setError(gt("Rutin çalıştırılamadı."));
    }
  };

  const handleToggleRoutine = async (routine: ControlCenterRoutineRecord) => {
    try {
      const response = await lunaxFetch(
        httpBaseUrl,
        `/api/lunax/routines/${encodeURIComponent(routine.id)}/toggle`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ enabled: !routine.enabled }),
        },
      );
      if (!response.ok) {
        setError(await readServerErrorMessage(response, gt("Rutin durumu güncellenemedi.")));
        return;
      }
      await loadTab("routines");
    } catch {
      setError(gt("Rutin durumu güncellenemedi."));
    }
  };

  const handleApprovalDecision = async (id: string, decision: "approved" | "rejected") => {
    try {
      const response = await lunaxFetch(httpBaseUrl, "/api/lunax/routines/approvals", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id, decision }),
      });
      if (!response.ok) {
        setError(await readServerErrorMessage(response, gt("Onay kararı kaydedilemedi.")));
        return;
      }
      await loadTab("routines");
    } catch {
      setError(gt("Onay kararı kaydedilemedi."));
    }
  };

  const handleOsApprovalDecision = async (id: string, decision: "approved" | "rejected") => {
    try {
      const response = await lunaxFetch(httpBaseUrl, "/api/lunax/os-mcp/approvals", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id, decision }),
      });
      if (!response.ok) {
        setError(await readServerErrorMessage(response, gt("OS MCP onay kararı kaydedilemedi.")));
        return;
      }
      setOsApprovals((prev) => prev.filter((item) => item.id !== id));
      await loadTab("os-mcp");
    } catch {
      setError(gt("OS MCP onay kararı kaydedilemedi."));
    }
  };

  const handleUpdateFailover = async (patch: {
    readonly enabled?: boolean;
    readonly clearCooldown?: boolean | string;
  }) => {
    try {
      const response = await lunaxFetch(httpBaseUrl, "/api/lunax/failover", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(patch),
      });
      if (!response.ok) {
        setError(
          await readServerErrorMessage(response, gt("Kota devri politikası güncellenemedi.")),
        );
        return;
      }
      setError(null);
      setFailover(normalizeFailoverResponse(await response.json()));
    } catch {
      setError(gt("Kota devri politikası güncellenemedi."));
    }
  };

  const handleToggleTailscaleServe = async (enabled: boolean) => {
    try {
      const response = await lunaxFetch(httpBaseUrl, "/api/lunax/mesh/tailscale-serve", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ enabled }),
      });
      if (!response.ok) {
        setError(await readServerErrorMessage(response, gt("Tailscale Serve güncellenemedi.")));
      }
      await loadTab("mesh");
    } catch {
      setError(gt("Tailscale Serve güncellenemedi."));
    }
  };

  const handleEnsureFirewall = async () => {
    try {
      const response = await lunaxFetch(httpBaseUrl, "/api/lunax/mesh/firewall", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "ensure" }),
      });
      if (!response.ok) {
        setError(
          await readServerErrorMessage(response, gt("Güvenlik duvarı kuralı kontrol edilemedi.")),
        );
      }
      await loadTab("mesh");
    } catch {
      setError(gt("Güvenlik duvarı kuralı kontrol edilemedi."));
    }
  };

  const handleCycleOsScopeMode = async (scope: string, currentMode: string) => {
    const nextMode = nextScopePolicyMode(currentMode);
    try {
      const response = await lunaxFetch(httpBaseUrl, "/api/lunax/os-mcp/policy", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ scopes: { [scope]: nextMode } }),
      });
      if (!response.ok) {
        setError(
          await readServerErrorMessage(response, gt("OS MCP izin politikası güncellenemedi.")),
        );
        return;
      }
      await loadTab("os-mcp");
    } catch {
      setError(gt("OS MCP izin politikası güncellenemedi."));
    }
  };

  const handleStartCloudOAuth = async () => {
    setCloudBusy(true);
    setError(null);
    const run = async () => {
      const result = await startLunaxGithubOAuth(
        httpBaseUrl,
        cloudHubUrlInput,
        gt("GitHub OAuth başlatılamadı."),
      );
      if (!result.ok) {
        setError(result.error);
        return;
      }
      if (result.data) {
        const opened = await openLunaxExternalUrl(result.data);
        if (!opened) {
          setError(gt("GitHub OAuth başlatılamadı."));
        }
      }
    };
    await run().finally(() => {
      setCloudBusy(false);
    });
  };

  const handleToggleCloudTunnel = async (enabled: boolean) => {
    setCloudBusy(true);
    setError(null);
    const run = async () => {
      const result = await setLunaxCloudTunnelEnabled(
        httpBaseUrl,
        enabled,
        gt("Cloudflare tüneli değiştirilemedi."),
      );
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setCloud(result.data);
      if (!enabled) setCloudPairing(null);
    };
    await run().finally(() => {
      setCloudBusy(false);
    });
  };

  const handleMintCloudQr = async () => {
    setCloudBusy(true);
    setError(null);
    const run = async () => {
      const result = await createLunaxCloudPairingLink(
        httpBaseUrl,
        gt("QR bağlantı bileti üretilemedi."),
      );
      if (!result.ok) {
        setError(result.error);
        return;
      }
      if (result.data) {
        setCloudPairing(result.data);
        setCloudCopied(false);
      }
    };
    await run().finally(() => {
      setCloudBusy(false);
    });
  };

  const handleSyncCloud = async () => {
    setCloudBusy(true);
    setError(null);
    const run = async () => {
      const response = await lunaxFetch(httpBaseUrl, "/api/lunax/cloud/sync", {
        method: "POST",
      });
      if (!response.ok) {
        setError(await readServerErrorMessage(response, gt("Bulut senkronizasyonu başarısız.")));
        return;
      }
      setCloud(normalizeLunaxCloudStatus(await response.json()));
    };
    await run()
      .catch(() => {
        setError(gt("Bulut senkronizasyonu başarısız."));
      })
      .finally(() => {
        setCloudBusy(false);
      });
  };

  const handleDisconnectCloud = async () => {
    setCloudBusy(true);
    setError(null);
    const run = async () => {
      const response = await lunaxFetch(httpBaseUrl, "/api/lunax/cloud/disconnect", {
        method: "POST",
      });
      if (!response.ok) {
        setError(await readServerErrorMessage(response, gt("Bulut bağlantısı kesilemedi.")));
        return;
      }
      setCloudPairing(null);
      setCloud(normalizeLunaxCloudStatus(await response.json()));
    };
    await run()
      .catch(() => {
        setError(gt("Bulut bağlantısı kesilemedi."));
      })
      .finally(() => {
        setCloudBusy(false);
      });
  };

  const handleCopyCloudPairing = async () => {
    if (!cloudPairing) return;
    await navigator.clipboard?.writeText(cloudPairing.pairingUrl).catch(() => undefined);
    setCloudCopied(true);
  };

  const pendingApprovals = approvals.filter((item) => item.status === "pending");
  const pendingOsApprovals = osApprovals.filter((item) => item.status === "pending");
  const totalPendingApprovals = pendingApprovals.length + pendingOsApprovals.length;
  const cooldownByInstance = new Map(
    (failover?.cooldowns ?? []).map((entry) => [entry.instanceId, entry]),
  );

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- surfaces combined Routine + OS-MCP pending approval count to LunaxCoreHome banner
  useEffect(() => {
    onPendingApprovalsCountChange?.(totalPendingApprovals);
  }, [onPendingApprovalsCountChange, totalPendingApprovals]);

  return (
    <section
      data-lunax-control-center
      className="mt-4 flex flex-col gap-4 rounded-2xl border border-border bg-card p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <BrainIcon className="size-4 text-primary" aria-hidden />
          <h2 className="text-sm font-semibold text-foreground">
            <T>Lunax Kontrol Merkezi</T>
          </h2>
          <Badge variant="outline" size="sm">
            4.4
          </Badge>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <ToggleGroup
            aria-label={gt("Kontrol merkezi sekmeleri")}
            variant="segmented"
            value={[activeTab]}
            onValueChange={handleTabChange}
          >
            <Toggle value="memory">
              <BrainIcon className="size-3.5" aria-hidden />
              <T>Hafıza</T>
            </Toggle>
            <Toggle value="routines">
              <ClockIcon className="size-3.5" aria-hidden />
              <T>Rutinler</T>
            </Toggle>
            <Toggle value="failover">
              <ArrowLeftRightIcon className="size-3.5" aria-hidden />
              <T>Kota Devri</T>
            </Toggle>
            <Toggle value="mesh">
              <NetworkIcon className="size-3.5" aria-hidden />
              <T>Ağ &amp; Mesh</T>
            </Toggle>
            <Toggle value="cloud">
              <CloudIcon className="size-3.5" aria-hidden />
              <T>Bulut &amp; GitHub</T>
            </Toggle>
            <Toggle value="os-mcp">
              <WrenchIcon className="size-3.5" aria-hidden />
              <T>OS MCP</T>
            </Toggle>
            <Toggle value="hardware">
              <CpuIcon className="size-3.5" aria-hidden />
              <T>Donanım</T>
            </Toggle>
          </ToggleGroup>

          <Button
            size="icon-xs"
            variant="ghost"
            aria-label={gt("Kontrol merkezini yenile")}
            disabled={loading}
            onClick={() => void loadTab(activeTab)}
          >
            <RefreshIcon size="sm" refreshing={loading} />
          </Button>
        </div>
      </div>

      {error ? (
        <div className="rounded-xl border border-border bg-background/60 px-3 py-2 text-xs text-muted-foreground">
          {error}
        </div>
      ) : null}

      {totalPendingApprovals > 0 ? (
        <div
          data-control-center-pending-approvals="true"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/30 bg-primary/5 px-3 py-2"
        >
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="warning" size="sm">
              <T>
                Bekleyen Onay (<Var>{totalPendingApprovals}</Var>)
              </T>
            </Badge>
            <span className="text-xs text-foreground">
              {pendingOsApprovals.length > 0 && pendingApprovals.length > 0 ? (
                <T>
                  <Var>{pendingOsApprovals.length}</Var> OS MCP ve{" "}
                  <Var>{pendingApprovals.length}</Var> Rutin işlemi onayınızı bekliyor.
                </T>
              ) : pendingOsApprovals.length > 0 ? (
                <T>
                  <Var>{pendingOsApprovals.length}</Var> OS MCP işlemi onayınızı bekliyor.
                </T>
              ) : (
                <T>
                  <Var>{pendingApprovals.length}</Var> Rutin işlemi onayınızı bekliyor.
                </T>
              )}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {pendingOsApprovals.length > 0 && activeTab !== "os-mcp" ? (
              <Button size="xs" variant="outline" onClick={() => setActiveTab("os-mcp")}>
                <T>OS MCP Onaylarını Aç</T>
              </Button>
            ) : null}
            {pendingApprovals.length > 0 && activeTab !== "routines" ? (
              <Button size="xs" variant="outline" onClick={() => setActiveTab("routines")}>
                <T>Rutin Onaylarını Aç</T>
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}

      {activeTab === "memory" ? (
        <div className="flex flex-col gap-3">
          <div className="grid gap-2 sm:grid-cols-2">
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void loadTab("memory", memoryQuery);
              }}
              className="flex items-center gap-2"
            >
              <Input
                aria-label={gt("Hafızada ara")}
                placeholder={gt("Anı veya tercih ara…")}
                value={memoryQuery}
                onChange={(event) => setMemoryQuery(event.target.value)}
              />
              <Button type="submit" size="sm" variant="outline">
                <T>Ara</T>
              </Button>
            </form>

            <form
              onSubmit={(event) => void handleAddMemory(event)}
              className="flex items-center gap-2"
            >
              <Input
                aria-label={gt("Yeni hafıza kaydı")}
                placeholder={gt("Yeni kalıcı bilgi ekle…")}
                value={memoryDraft}
                onChange={(event) => setMemoryDraft(event.target.value)}
              />
              <Button type="submit" size="sm" disabled={memoryDraft.trim().length === 0}>
                <PlusIcon aria-hidden />
                <T>Ekle</T>
              </Button>
            </form>
          </div>

          {memories.length > 0 ? (
            <ul className="grid gap-2 sm:grid-cols-2">
              {memories.map((memory) => (
                <li
                  key={memory.id}
                  className="flex items-start justify-between gap-2 rounded-xl border border-border/70 bg-background/60 p-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <Badge variant="outline" size="sm">
                        {memory.kind}
                      </Badge>
                      {memory.title ? (
                        <span className="truncate text-xs font-medium text-foreground">
                          {memory.title}
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">{memory.content}</p>
                  </div>
                  <Button
                    size="icon-xs"
                    variant="ghost"
                    aria-label={gt("Hafıza kaydını sil")}
                    onClick={() => void handleDeleteMemory(memory.id)}
                  >
                    <Trash2Icon className="size-3.5" aria-hidden />
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-muted-foreground">
              <T>Henüz kayıtlı epizodik hafıza bulunmuyor.</T>
            </p>
          )}
        </div>
      ) : null}

      {activeTab === "routines" ? (
        <div className="flex flex-col gap-3">
          {pendingApprovals.length > 0 ? (
            <div className="flex flex-col gap-2 rounded-xl border border-primary/30 bg-primary/5 p-3">
              <div className="text-xs font-semibold text-primary">
                <T>
                  Bekleyen Onaylar (<Var>{pendingApprovals.length}</Var>)
                </T>
              </div>
              <ul className="flex flex-col gap-2">
                {pendingApprovals.map((approval) => (
                  <li
                    key={approval.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/70 bg-background/80 px-3 py-2"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-medium text-foreground">
                        {approval.routineName}
                      </div>
                      <div className="text-2xs text-muted-foreground">{approval.summary}</div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Button
                        size="xs"
                        onClick={() => void handleApprovalDecision(approval.id, "approved")}
                      >
                        <CheckIcon aria-hidden />
                        <T>Onayla</T>
                      </Button>
                      <Button
                        size="xs"
                        variant="outline"
                        onClick={() => void handleApprovalDecision(approval.id, "rejected")}
                      >
                        <XIcon aria-hidden />
                        <T>Reddet</T>
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {routines.length > 0 ? (
            <ul className="grid gap-2 sm:grid-cols-2">
              {routines.map((routine) => (
                <li
                  key={routine.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-border/70 bg-background/60 p-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-xs font-medium text-foreground">
                        {routine.name}
                      </span>
                      <Badge variant={routine.enabled ? "success" : "outline"} size="sm">
                        {routine.enabled ? <T>Aktif</T> : <T>Duraklatıldı</T>}
                      </Badge>
                    </div>
                    {routine.description ? (
                      <p className="mt-0.5 truncate text-2xs text-muted-foreground">
                        {routine.description}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <Button
                      size="xs"
                      variant="outline"
                      onClick={() => void handleRunRoutine(routine.id)}
                    >
                      <PlayIcon aria-hidden />
                      <T>Çalıştır</T>
                    </Button>
                    <Button
                      size="xs"
                      variant="ghost"
                      onClick={() => void handleToggleRoutine(routine)}
                    >
                      {routine.enabled ? <T>Duraklat</T> : <T>Aç</T>}
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-muted-foreground">
              <T>Tanımlı proaktif rutin bulunmuyor.</T>
            </p>
          )}
        </div>
      ) : null}

      {activeTab === "failover" ? (
        failover ? (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/70 bg-background/60 p-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium text-foreground">
                  <T>Otomatik Sağlayıcı Kota Devri</T>
                </span>
                <Badge variant={failover.enabled ? "success" : "outline"} size="sm">
                  {failover.enabled ? <T>Aktif</T> : <T>Kapalı</T>}
                </Badge>
                <span className="font-mono text-2xs text-muted-foreground">
                  <T>
                    Bekleme: <Var>{Math.max(1, Math.round(failover.cooldownMs / 60_000))}</Var> dk
                  </T>
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  size="xs"
                  variant="outline"
                  onClick={() => void handleUpdateFailover({ enabled: !failover.enabled })}
                >
                  {failover.enabled ? <T>Kota Devrini Kapat</T> : <T>Kota Devrini Aç</T>}
                </Button>
                <Button
                  size="xs"
                  variant="ghost"
                  disabled={failover.cooldowns.length === 0}
                  onClick={() => void handleUpdateFailover({ clearCooldown: true })}
                >
                  <T>Bekleme Sürelerini Temizle</T>
                </Button>
              </div>
            </div>

            {failover.chain.length > 0 ? (
              <ul className="grid gap-2 sm:grid-cols-2">
                {failover.chain.map((entry, index) => {
                  const cooldown = cooldownByInstance.get(entry.instanceId);
                  return (
                    <li
                      key={`${entry.instanceId}:${entry.model}`}
                      className="flex items-center justify-between gap-2 rounded-xl border border-border/70 bg-background/60 p-3"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <Badge variant="outline" size="sm">
                            {index + 1}
                          </Badge>
                          <span className="truncate font-mono text-xs font-medium text-foreground">
                            {entry.instanceId}
                          </span>
                        </div>
                        <div className="mt-0.5 truncate font-mono text-2xs text-muted-foreground">
                          {entry.model}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        {cooldown ? (
                          <>
                            <Badge variant="warning" size="sm">
                              <T>Beklemede</T>
                            </Badge>
                            <Button
                              size="xs"
                              variant="ghost"
                              onClick={() =>
                                void handleUpdateFailover({ clearCooldown: entry.instanceId })
                              }
                            >
                              <T>Temizle</T>
                            </Button>
                          </>
                        ) : (
                          <Badge variant="success" size="sm">
                            <T>Hazır</T>
                          </Badge>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="text-xs text-muted-foreground">
                <T>Tanımlı kota devri zinciri bulunmuyor.</T>
              </p>
            )}
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">
            <T>Kota devri politikası henüz yüklenmedi.</T>
          </p>
        )
      ) : null}

      {activeTab === "mesh" ? (
        mesh ? (
          <div className="flex flex-col gap-3">
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="flex flex-col gap-1.5 rounded-xl border border-border/70 bg-background/60 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-foreground">
                    <WifiIcon className="size-3.5 text-primary" aria-hidden />
                    <T>Yerel mDNS</T>
                  </span>
                  <Badge variant={mesh.mdnsActive ? "success" : "outline"} size="sm">
                    {mesh.mdnsActive ? <T>Yayında</T> : <T>Kapalı</T>}
                  </Badge>
                </div>
                <div className="font-mono text-2xs text-muted-foreground">
                  {mesh.mdnsServiceName ?? "_lunax._tcp.local"}
                </div>
                <div className="font-mono text-2xs text-foreground">
                  {mesh.lanIps.length > 0 ? mesh.lanIps.join(", ") : <T>Yerel IP bulunamadı</T>}
                </div>
              </div>

              <div className="flex flex-col gap-2 rounded-xl border border-border/70 bg-background/60 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-foreground">
                    <T>Tailscale Serve</T>
                  </span>
                  <Badge variant={mesh.tailscaleEnabled ? "success" : "outline"} size="sm">
                    {mesh.tailscaleEnabled ? <T>HTTPS Açık</T> : <T>Kapalı</T>}
                  </Badge>
                </div>
                <div className="truncate font-mono text-2xs text-muted-foreground">
                  {mesh.tailscaleUrl ?? mesh.tailscaleError ?? <T>HTTPS adresi yok</T>}
                </div>
                <Button
                  size="xs"
                  variant="outline"
                  onClick={() => void handleToggleTailscaleServe(!mesh.tailscaleEnabled)}
                >
                  {mesh.tailscaleEnabled ? <T>Tailscale Serve Kapat</T> : <T>Tailscale Serve Aç</T>}
                </Button>
              </div>

              <div className="flex flex-col gap-2 rounded-xl border border-border/70 bg-background/60 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-foreground">
                    <ShieldCheckIcon className="size-3.5 text-primary" aria-hidden />
                    <T>Güvenlik Duvarı</T>
                  </span>
                  <Badge variant={mesh.firewallRuleActive ? "success" : "outline"} size="sm">
                    {mesh.firewallRuleActive ? (
                      mesh.port && mesh.port !== 3888 ? (
                        <T>
                          TCP <Var>{mesh.port}</Var> Açık
                        </T>
                      ) : (
                        <T>TCP 3888 Açık</T>
                      )
                    ) : (
                      <T>Kontrol Gerekli</T>
                    )}
                  </Badge>
                </div>
                <div className="text-2xs text-muted-foreground">
                  {mesh.firewallSummary ?? <T>Özel ağda TCP 3888 erişimi</T>}
                </div>
                <Button size="xs" variant="outline" onClick={() => void handleEnsureFirewall()}>
                  <T>Kuralı Doğrula</T>
                </Button>
              </div>
            </div>

            {mesh.pairingUrls.length > 0 ? (
              <div className="flex flex-col gap-1 rounded-xl border border-border/70 bg-background/60 px-3 py-2">
                <span className="text-2xs font-medium text-muted-foreground">
                  <T>Eşleştirme Bağlantısı</T>
                </span>
                <code className="truncate font-mono text-2xs text-foreground">
                  {mesh.pairingUrls[0]}
                </code>
              </div>
            ) : null}

            {mesh.firewallElevatedCommand && !mesh.firewallRuleActive ? (
              <div className="flex flex-col gap-1 rounded-xl border border-border/70 bg-background/60 px-3 py-2">
                <span className="text-2xs font-medium text-muted-foreground">
                  <T>Yönetici PowerShell Komutu</T>
                </span>
                <code className="break-all font-mono text-2xs text-foreground">
                  {mesh.firewallElevatedCommand}
                </code>
              </div>
            ) : null}
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">
            <T>Mesh durum verisi henüz yüklenmedi.</T>
          </p>
        )
      ) : null}

      {activeTab === "cloud" ? (
        <div className="flex flex-col gap-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-2 rounded-xl border border-border/70 bg-background/60 p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-foreground">
                  <CloudIcon className="size-3.5 text-primary" aria-hidden />
                  <T>GitHub Bulut Hesabı</T>
                </span>
                {cloud?.linked ? (
                  <Badge variant="success" size="sm">
                    @{cloud.githubLogin ?? gt("bağlı")} ·{" "}
                    {cloud.isPrimary ? gt("Ana Bilgisayar") : gt("Ortam")}
                  </Badge>
                ) : (
                  <Badge variant="outline" size="sm">
                    <T>Bağlı Değil</T>
                  </Badge>
                )}
              </div>

              <div className="flex items-center gap-2">
                <Input
                  aria-label={gt("Lunax Cloud Hub adresi")}
                  value={cloudHubUrlInput}
                  onChange={(event) => setCloudHubUrlInput(event.target.value)}
                />
                <a
                  href={cloudHubUrlInput || DEFAULT_LUNAX_HUB_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-8 shrink-0 items-center gap-1 rounded-md border border-border bg-card px-2.5 text-xs font-medium text-foreground hover:bg-accent"
                >
                  <ExternalLinkIcon className="size-3.5" aria-hidden />
                  <T>Bulut Portalı</T>
                </a>
              </div>

              {cloud?.linked ? (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-2xs text-muted-foreground">
                    <T>
                      Eşitlenen proje: <Var>{cloud.lastSyncProjectCount}</Var> · Kuyruk:{" "}
                      <Var>{cloud.pendingQueueCount}</Var>
                    </T>
                  </span>
                  <div className="flex items-center gap-1.5">
                    <Button
                      size="xs"
                      variant="outline"
                      disabled={cloudBusy}
                      onClick={() => void handleSyncCloud()}
                    >
                      <T>Şimdi Senkronize Et</T>
                    </Button>
                    <Button
                      size="xs"
                      variant="ghost"
                      disabled={cloudBusy}
                      onClick={() => void handleDisconnectCloud()}
                    >
                      <T>Bağlantıyı Kes</T>
                    </Button>
                  </div>
                </div>
              ) : (
                <Button size="sm" disabled={cloudBusy} onClick={() => void handleStartCloudOAuth()}>
                  <CloudIcon className="size-3.5" aria-hidden />
                  <T>GitHub ile Bağla (Ana PC Yap)</T>
                </Button>
              )}
            </div>

            <div className="flex flex-col gap-2 rounded-xl border border-border/70 bg-background/60 p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-foreground">
                  <T>Cloudflare Hızlı Tünel (HTTPS)</T>
                </span>
                <Badge variant={cloud?.tunnelUrl ? "success" : "outline"} size="sm">
                  {cloud?.tunnelUrl ? (
                    <T>Aktif</T>
                  ) : cloud?.tunnelState === "starting" ? (
                    <T>Başlatılıyor…</T>
                  ) : (
                    <T>Kapalı</T>
                  )}
                </Badge>
              </div>

              <div className="truncate font-mono text-2xs text-muted-foreground">
                {cloud?.tunnelUrl ??
                  cloud?.error ??
                  (cloud?.cloudflaredAvailable === false
                    ? gt("cloudflared kurulu değil")
                    : gt("Okuldan / 4.5G'den VPN'siz erişim için aç"))}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  size="xs"
                  variant="outline"
                  disabled={cloudBusy}
                  onClick={() => void handleToggleCloudTunnel(!(cloud?.tunnelEnabled ?? false))}
                >
                  {cloud?.tunnelEnabled ? <T>Tüneli Kapat</T> : <T>Tüneli Aç</T>}
                </Button>
                {cloud?.tunnelUrl ? (
                  <Button size="xs" disabled={cloudBusy} onClick={() => void handleMintCloudQr()}>
                    <QrCodeIcon className="size-3.5" aria-hidden />
                    <T>Telefon QR Kodu Oluştur</T>
                  </Button>
                ) : null}
              </div>
            </div>
          </div>

          {cloudPairing ? (
            <div className="flex flex-wrap items-center gap-4 rounded-xl border border-primary/30 bg-primary/5 p-3">
              <div className="rounded-lg bg-white p-2">
                <QRCodeSvg value={cloudPairing.pairingAppLink} size={136} />
              </div>
              <div className="flex min-w-0 flex-1 flex-col gap-2">
                <div className="text-xs font-semibold text-foreground">
                  <T>Telefon ve Okul Tarayıcısı için Tek Kullanımlık Bağlantı</T>
                </div>
                <code className="truncate font-mono text-2xs text-muted-foreground">
                  {cloudPairing.directWebUrl}
                </code>
                <div className="flex flex-wrap items-center gap-2">
                  <Button size="xs" variant="outline" onClick={() => void handleCopyCloudPairing()}>
                    <CopyIcon className="size-3.5" aria-hidden />
                    {cloudCopied ? <T>Kopyalandı</T> : <T>Bağlantıyı Kopyala</T>}
                  </Button>
                  <Badge variant="outline" size="sm">
                    {cloudPairing.code}
                  </Badge>
                </div>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {activeTab === "os-mcp" ? (
        <div className="flex flex-col gap-3">
          {pendingOsApprovals.length > 0 ? (
            <div className="flex flex-col gap-2 rounded-xl border border-primary/30 bg-primary/5 p-3">
              <div className="text-xs font-semibold text-primary">
                <T>
                  Bekleyen OS MCP Onayları (<Var>{pendingOsApprovals.length}</Var>)
                </T>
              </div>
              <ul className="flex flex-col gap-2">
                {pendingOsApprovals.map((approval) => (
                  <li
                    key={approval.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/70 bg-background/80 px-3 py-2"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="font-mono text-xs font-medium text-foreground">
                        {approval.tool}
                      </div>
                      <div className="text-2xs text-muted-foreground">{approval.summary}</div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Button
                        size="xs"
                        onClick={() => void handleOsApprovalDecision(approval.id, "approved")}
                      >
                        <CheckIcon aria-hidden />
                        <T>Onayla</T>
                      </Button>
                      <Button
                        size="xs"
                        variant="outline"
                        onClick={() => void handleOsApprovalDecision(approval.id, "rejected")}
                      >
                        <XIcon aria-hidden />
                        <T>Reddet</T>
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <div className="grid gap-3 lg:grid-cols-2">
            <div className="flex flex-col gap-2">
              <h3 className="text-xs font-semibold text-foreground">
                <T>Yerel OS &amp; Android MCP Araçları</T>
              </h3>
              {osTools.length > 0 ? (
                <ul className="flex flex-col gap-1.5">
                  {osTools.map((tool) => (
                    <li
                      key={tool.name}
                      className="flex items-center justify-between gap-2 rounded-lg border border-border/70 bg-background/60 px-3 py-2"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-mono text-xs text-foreground">
                          {tool.name}
                        </div>
                        {tool.description ? (
                          <div className="truncate text-2xs text-muted-foreground">
                            {tool.description}
                          </div>
                        ) : null}
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleCycleOsScopeMode(tool.scope, tool.mode)}
                        aria-label={gt("{scope} izin kapsamını değiştir ({mode})", {
                          scope: tool.scope,
                          mode: tool.mode,
                        })}
                        className="shrink-0 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                      >
                        <Badge variant={scopeBadgeVariant(tool.mode)} size="sm">
                          {tool.scope} · {tool.mode}
                        </Badge>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-muted-foreground">
                  <T>OS MCP araç listesi yüklenmedi.</T>
                </p>
              )}
            </div>

            <div className="flex flex-col gap-2">
              <h3 className="text-xs font-semibold text-foreground">
                <T>Değişmez Denetim Kaydı</T>
              </h3>
              {osAudit.length > 0 ? (
                <ul className="flex flex-col gap-1.5">
                  {osAudit.map((entry) => (
                    <li
                      key={entry.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-border/70 bg-background/60 px-3 py-2"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-mono text-xs text-foreground">
                          {entry.tool}
                        </div>
                        <div className="truncate font-mono text-2xs text-muted-foreground">
                          {entry.timestamp}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <Badge
                          variant={entry.decision === "allow" ? "success" : "destructive"}
                          size="sm"
                        >
                          {entry.decision}
                        </Badge>
                        <Badge variant="outline" size="sm">
                          {entry.outcome}
                        </Badge>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-muted-foreground">
                  <T>Henüz OS MCP çağrı kaydı yok.</T>
                </p>
              )}
            </div>
          </div>
        </div>
      ) : null}

      {activeTab === "hardware" && onOpenArduino !== undefined ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card px-4 py-3">
          <p className="min-w-0 flex-1 text-sm text-pretty text-muted-foreground">
            <T>Write, wire and run your own sketches on any Arduino or ESP board.</T>
          </p>
          <Button size="sm" onClick={onOpenArduino}>
            <T>Open Arduino</T>
          </Button>
        </div>
      ) : null}

      {activeTab === "hardware" ? (
        <LunaxHardwareCenterSection
          httpBaseUrl={httpBaseUrl}
          data={hardwareData}
          onDataChange={setHardwareData}
          onRefresh={() => loadTab("hardware")}
          onError={setError}
        />
      ) : null}
    </section>
  );
}
