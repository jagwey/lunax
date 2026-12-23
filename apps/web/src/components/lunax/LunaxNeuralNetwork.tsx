import { agentRoleName } from "@t3tools/client-runtime/state/agent-roles";
import {
  threadRuntimeIsActive,
  type EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/shell";
import type { EnvironmentId, OrchestrationV2AgentRole, ThreadId } from "@t3tools/contracts";
import { msg, T, useGT, useMessages } from "gt-react";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from "react";

import { normalizeLunaxCloudStatus } from "../../lib/lunaxCloud";
import { useEnvironmentHttpBaseUrl, usePrimaryEnvironmentId } from "../../state/environments";
import { resolveSidebarThreadStatus, type SidebarThreadStatus } from "../Sidebar.logic";
import {
  normalizeMemoryResponse,
  normalizeOsApprovalsResponse,
  normalizeOsToolsResponse,
  normalizeRoutinesResponse,
  type LunaxControlCenterInitialData,
} from "./LunaxControlCenterTabs";
import { normalizeHardwareStatus } from "./LunaxHardwareCenterSection";
import { fetchVoiceLoopStatus, lunaxFetch, type LunaxVoiceLoopStatus } from "./LunaxVoiceHud";
import type { LunaxVisionStatusSnapshot } from "./LunaxVisionPanel";

export type LunaxNeuralNodeKind = "core" | "agent" | "subagent" | "job" | "sensor";
export type LunaxNeuralState = "working" | "idle" | "approval" | "error" | "offline";
export type LunaxSensorId =
  | "voice"
  | "vision"
  | "os"
  | "hardware"
  | "memory"
  | "routines"
  | "cloud";

/** Text shown on the graph: `msg` values go through the i18n resolver, `raw` values are user data. */
export interface LunaxNeuralText {
  readonly kind: "msg" | "raw";
  readonly value: string;
}

export interface LunaxNeuralNode {
  readonly id: string;
  readonly kind: LunaxNeuralNodeKind;
  readonly sensorId: LunaxSensorId | null;
  readonly label: LunaxNeuralText;
  readonly state: LunaxNeuralState;
  readonly active: boolean;
  readonly x: number;
  readonly y: number;
  readonly r: number;
  readonly environmentId: EnvironmentId | null;
  readonly threadId: ThreadId | null;
  readonly provider: string | null;
  readonly model: string | null;
  readonly projectTitle: string | null;
  readonly activity: LunaxNeuralText | null;
  readonly metric: LunaxNeuralText | null;
  /** Changes whenever something observable happens on the node; drives the event pulses. */
  readonly signature: string;
  /** Graph node this one orbits (the parent agent for subagents and tasks), null for ring nodes. */
  readonly parentId: string | null;
  /** Title of the parent agent, shown on the hover card of subagents. */
  readonly parentLabel: LunaxNeuralText | null;
  readonly role?: OrchestrationV2AgentRole;
  /** 0 for the core, sensors and ring agents; 1 for subagents, 2 for their subagents. */
  readonly depth: number;
}

export interface LunaxNeuralEdge {
  readonly id: string;
  readonly fromId: string;
  readonly toId: string;
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
  readonly active: boolean;
  readonly secondary?: boolean;
  /** Parent agent to subagent link. */
  readonly subagent?: boolean;
}

/** Faint orbit drawn around an agent that has subagent satellites. */
export interface LunaxNeuralOrbit {
  readonly id: string;
  readonly ownerId: string;
  readonly x: number;
  readonly y: number;
  readonly r: number;
}

/** "+N" chip next to an agent whose subagents did not fit on the graph. */
export interface LunaxNeuralOverflow {
  readonly id: string;
  readonly ownerId: string;
  readonly x: number;
  readonly y: number;
  readonly r: number;
  readonly count: number;
}

export interface LunaxNeuralGraph {
  readonly nodes: ReadonlyArray<LunaxNeuralNode>;
  readonly edges: ReadonlyArray<LunaxNeuralEdge>;
  readonly orbits: ReadonlyArray<LunaxNeuralOrbit>;
  readonly overflow: ReadonlyArray<LunaxNeuralOverflow>;
  readonly activeNodeCount: number;
  /** Every agent thread on the graph, ring agents and subagents together. */
  readonly agentCount: number;
  /** Agents on the outer ring (no parent on the graph and not a subagent). */
  readonly rootAgentCount: number;
  /** Subagents on the graph, satellites and orphaned subagents together. */
  readonly subagentCount: number;
  /** Subagents that did not fit under MAX_AGENT_NODES. */
  readonly hiddenSubagentCount: number;
  readonly sensorOnlineCount: number;
  readonly sensorCount: number;
}

export interface LunaxSensorReadings {
  readonly vision: LunaxVisionStatusSnapshot | null;
  readonly voice: LunaxVoiceLoopStatus | null;
  readonly os: { readonly toolCount: number; readonly pendingApprovals: number } | null;
  readonly hardware: {
    readonly bridgeAvailable: boolean;
    readonly connected: number;
    readonly total: number;
  } | null;
  readonly memory: { readonly count: number; readonly capped: boolean } | null;
  readonly routines: {
    readonly enabled: number;
    readonly total: number;
    readonly pendingApprovals: number;
  } | null;
  readonly cloud: {
    readonly linked: boolean;
    readonly tunnelState: string;
    readonly queue: number;
    readonly error: string | null;
  } | null;
}

const EMPTY_LUNAX_SENSOR_READINGS: LunaxSensorReadings = {
  vision: null,
  voice: null,
  os: null,
  hardware: null,
  memory: null,
  routines: null,
  cloud: null,
};

export const NEURAL_VIEW_WIDTH = 760;
export const NEURAL_VIEW_HEIGHT = 400;
const CENTER_X = NEURAL_VIEW_WIDTH / 2;
const CENTER_Y = NEURAL_VIEW_HEIGHT / 2;
const CORE_RADIUS = 30;
const SENSOR_RING = { rx: 168, ry: 104 } as const;
const AGENT_RING = { rx: 318, ry: 158 } as const;
const MAX_AGENT_NODES = 10;
const MAX_TASK_NODES = 6;
/** Ring agents with satellites sit this much closer to the core so the fan has room outward. */
const PARENT_RING_SCALE = { rx: 0.8, ry: 0.78 } as const;
const SATELLITE = {
  /** depth 1: subagents of a ring agent */
  1: { radius: 54, r: 10, step: (42 * Math.PI) / 180 },
  /** depth 2: subagents of a subagent */
  2: { radius: 36, r: 7.5, step: (52 * Math.PI) / 180 },
} as const;
const SATELLITE_GAP = 10;
const VIEW_MARGIN = 16;
const MEMORY_FETCH_LIMIT = 25;

const SENSOR_ORDER: ReadonlyArray<LunaxSensorId> = [
  "vision",
  "voice",
  "os",
  "hardware",
  "cloud",
  "routines",
  "memory",
];

const raw = (value: string): LunaxNeuralText => ({ kind: "raw", value });
const message = (value: string): LunaxNeuralText => ({ kind: "msg", value });

function truncate(text: string, maxChars: number): string {
  const clean = text.replace(/\s+/gu, " ").trim();
  if (clean.length <= maxChars) return clean;
  return `${clean.slice(0, maxChars - 1)}…`;
}

function round(value: number): number {
  return Math.round(value * 10) / 10;
}

function ellipsePoint(ring: { rx: number; ry: number }, angleDeg: number) {
  const rad = (angleDeg * Math.PI) / 180;
  return {
    x: round(CENTER_X + Math.cos(rad) * ring.rx),
    y: round(CENTER_Y + Math.sin(rad) * ring.ry),
  };
}

export function resolveNeuralThreadKind(
  thread: EnvironmentThreadShell,
): "agent" | "subagent" | "job" {
  if (thread.lineage.relationshipToParent === "subagent" || thread.delegatedFrom != null) {
    return "subagent";
  }
  if (thread.lineage.workflowStep === true || thread.workflowRun != null) {
    return "job";
  }
  return "agent";
}

export function resolveParentThreadId(thread: EnvironmentThreadShell): ThreadId | null {
  if (thread.lineage.parentThreadId != null) return thread.lineage.parentThreadId;
  if (thread.delegatedFrom != null) return thread.delegatedFrom.threadId;
  if (thread.forkedFrom?.type === "run") return thread.forkedFrom.threadId;
  return null;
}

function neuralStateFromSidebarStatus(status: SidebarThreadStatus): LunaxNeuralState {
  switch (status) {
    case "working":
    case "preparing":
      return "working";
    case "approval":
    case "input":
    case "request":
      return "approval";
    case "failed":
    case "limited":
      return "error";
    case "waiting":
    case "ready":
      return "idle";
  }
}

function threadActivity(
  thread: EnvironmentThreadShell,
  status: SidebarThreadStatus,
): LunaxNeuralText {
  switch (status) {
    case "approval":
      return message(msg("Onayını bekliyor"));
    case "input":
      return message(msg("Yanıtını bekliyor"));
    case "request":
      return message(msg("Alt ajan isteği onay bekliyor"));
    case "failed": {
      const lastError = thread.runtime?.lastError;
      return lastError ? raw(truncate(lastError, 96)) : message(msg("Son çalıştırma hata verdi"));
    }
    case "limited":
      return message(msg("Kota sınırına takıldı"));
    case "preparing":
      return message(msg("Hazırlanıyor"));
    case "working": {
      const task = thread.pendingBackgroundTasks[0];
      const taskText = task?.description ?? task?.command ?? null;
      if (taskText) return raw(truncate(taskText, 96));
      const objective = thread.goal?.objective;
      if (objective) return raw(truncate(objective, 96));
      return message(msg("Yanıt üretiyor"));
    }
    case "waiting":
      return message(msg("Sırada bekliyor"));
    case "ready":
      return message(msg("Boşta"));
  }
}

export interface LunaxNeuralAgentPlanEntry {
  readonly thread: EnvironmentThreadShell;
  readonly key: string;
  /** Key of the parent entry on the graph, null for ring agents. */
  readonly parentKey: string | null;
  readonly depth: number;
}

export interface LunaxNeuralAgentPlan {
  /** Depth-first order: every parent is followed by its subtree. */
  readonly entries: ReadonlyArray<LunaxNeuralAgentPlanEntry>;
  /** Subagents left off the graph, counted under their closest ancestor that is on it. */
  readonly hiddenByParentKey: ReadonlyMap<string, number>;
}

const threadKey = (environmentId: string, threadId: string) => `${environmentId}:${threadId}`;

/**
 * Threads that belong on the live graph (running ones and ones that need the user), as a forest.
 * When the graph is full, ring agents win over subagents and shallow subagents over deep ones.
 */
export function planNeuralAgentThreads(
  threads: ReadonlyArray<EnvironmentThreadShell>,
  maxAgents = MAX_AGENT_NODES,
): LunaxNeuralAgentPlan {
  const candidates = threads.filter((thread) => {
    if (thread.archivedAt != null) return false;
    if (threadRuntimeIsActive(thread.runtime)) return true;
    const status = resolveSidebarThreadStatus(thread);
    return status !== "ready" && status !== "waiting";
  });
  const byRecency = [...candidates].sort((left, right) => {
    const leftActive = threadRuntimeIsActive(left.runtime) ? 1 : 0;
    const rightActive = threadRuntimeIsActive(right.runtime) ? 1 : 0;
    if (leftActive !== rightActive) return rightActive - leftActive;
    return right.updatedAt.localeCompare(left.updatedAt);
  });
  const candidateKeys = new Set(
    byRecency.map((thread) => threadKey(thread.environmentId, thread.id)),
  );
  const parentKeyOf = (thread: EnvironmentThreadShell): string | null => {
    const parentId = resolveParentThreadId(thread);
    if (parentId === null) return null;
    const delegatedKey =
      thread.delegatedFrom != null ? threadKey(thread.delegatedFrom.environmentId, parentId) : null;
    if (delegatedKey !== null && candidateKeys.has(delegatedKey)) return delegatedKey;
    const localKey = threadKey(thread.environmentId, parentId);
    return candidateKeys.has(localKey) ? localKey : null;
  };

  const childrenByParent = new Map<string, EnvironmentThreadShell[]>();
  const parentByKey = new Map<string, string>();
  const roots: EnvironmentThreadShell[] = [];
  for (const thread of byRecency) {
    const key = threadKey(thread.environmentId, thread.id);
    const parentKey = parentKeyOf(thread);
    if (parentKey !== null && parentKey !== key) {
      const list = childrenByParent.get(parentKey) ?? [];
      list.push(thread);
      childrenByParent.set(parentKey, list);
      parentByKey.set(key, parentKey);
    } else {
      roots.push(thread);
    }
  }

  // Walk the forest once so parent cycles cannot swallow threads: anything unreached becomes a root.
  const depthByKey = new Map<string, number>();
  const walk = (thread: EnvironmentThreadShell, depth: number) => {
    const key = threadKey(thread.environmentId, thread.id);
    if (depthByKey.has(key)) return;
    depthByKey.set(key, depth);
    for (const child of childrenByParent.get(key) ?? []) walk(child, depth + 1);
  };
  for (const root of roots) walk(root, 0);
  for (const thread of byRecency) {
    const key = threadKey(thread.environmentId, thread.id);
    if (depthByKey.has(key)) continue;
    parentByKey.delete(key);
    roots.push(thread);
    walk(thread, 0);
  }

  // Fill the graph level by level so ring agents come first, then their closest subagents.
  const selected = new Set<string>();
  let frontier = roots;
  while (frontier.length > 0 && selected.size < maxAgents) {
    const next: EnvironmentThreadShell[] = [];
    for (const thread of frontier) {
      if (selected.size >= maxAgents) break;
      const key = threadKey(thread.environmentId, thread.id);
      if (selected.has(key)) continue;
      selected.add(key);
      for (const child of childrenByParent.get(key) ?? []) {
        if (parentByKey.get(threadKey(child.environmentId, child.id)) === key) next.push(child);
      }
    }
    frontier = next;
  }

  const hiddenByParentKey = new Map<string, number>();
  for (const thread of byRecency) {
    const key = threadKey(thread.environmentId, thread.id);
    if (selected.has(key)) continue;
    let ancestor = parentByKey.get(key);
    while (ancestor !== undefined && !selected.has(ancestor)) ancestor = parentByKey.get(ancestor);
    if (ancestor !== undefined) {
      hiddenByParentKey.set(ancestor, (hiddenByParentKey.get(ancestor) ?? 0) + 1);
    }
  }

  const entries: LunaxNeuralAgentPlanEntry[] = [];
  const visit = (thread: EnvironmentThreadShell, parentKey: string | null, depth: number) => {
    const key = threadKey(thread.environmentId, thread.id);
    if (!selected.has(key)) return;
    entries.push({ thread, key, parentKey, depth });
    for (const child of childrenByParent.get(key) ?? []) {
      if (parentByKey.get(threadKey(child.environmentId, child.id)) === key) {
        visit(child, key, depth + 1);
      }
    }
  };
  for (const root of roots) visit(root, null, 0);
  return { entries, hiddenByParentKey };
}

/**
 * Threads that belong on the live graph, parents before their subagents.
 *
 * @public
 */
export function selectNeuralAgentThreads(
  threads: ReadonlyArray<EnvironmentThreadShell>,
  maxAgents = MAX_AGENT_NODES,
): EnvironmentThreadShell[] {
  return planNeuralAgentThreads(threads, maxAgents).entries.map((entry) => entry.thread);
}

interface PlacedCircle {
  readonly x: number;
  readonly y: number;
  readonly r: number;
}

function fitsInView(x: number, y: number, r: number): boolean {
  return (
    x - r >= VIEW_MARGIN &&
    x + r <= NEURAL_VIEW_WIDTH - VIEW_MARGIN &&
    y - r >= VIEW_MARGIN &&
    y + r <= NEURAL_VIEW_HEIGHT - VIEW_MARGIN
  );
}

function clampToView(value: number, r: number, size: number): number {
  return Math.min(size - VIEW_MARGIN - r, Math.max(VIEW_MARGIN + r, value));
}

/**
 * Puts a satellite on a small orbit around `anchor`, as close to `idealAngle` as it can while
 * staying inside the view, clear of every placed circle and nearer to its anchor than to the core.
 */
function placeSatellite(input: {
  readonly anchor: PlacedCircle;
  readonly idealAngle: number;
  readonly radius: number;
  readonly r: number;
  readonly step: number;
  readonly placed: ReadonlyArray<PlacedCircle>;
}): { x: number; y: number } {
  const { anchor, idealAngle, radius, r, step, placed } = input;
  const offsets = [0];
  for (let index = 1; index * step * 0.5 <= Math.PI; index += 1) {
    offsets.push(index * step * 0.5, -index * step * 0.5);
  }
  for (const orbit of [radius, radius * 1.3, radius * 1.6]) {
    for (const offset of offsets) {
      const angle = idealAngle + offset;
      const x = anchor.x + Math.cos(angle) * orbit;
      const y = anchor.y + Math.sin(angle) * orbit;
      if (!fitsInView(x, y, r)) continue;
      if (Math.hypot(x - CENTER_X, y - CENTER_Y) <= Math.hypot(x - anchor.x, y - anchor.y))
        continue;
      const clear = placed.every(
        (other) => Math.hypot(other.x - x, other.y - y) >= other.r + r + SATELLITE_GAP,
      );
      if (clear) return { x: round(x), y: round(y) };
    }
  }
  return {
    x: round(clampToView(anchor.x + Math.cos(idealAngle) * radius, r, NEURAL_VIEW_WIDTH)),
    y: round(clampToView(anchor.y + Math.sin(idealAngle) * radius, r, NEURAL_VIEW_HEIGHT)),
  };
}

interface SensorNodeSpec {
  readonly label: string;
  readonly state: LunaxNeuralState;
  readonly activity: LunaxNeuralText;
  readonly metric: LunaxNeuralText | null;
  readonly signature: string;
}

function describeVisionSensor(vision: LunaxVisionStatusSnapshot | null): SensorNodeSpec {
  const label = msg("Kamera / Vision");
  if (vision === null) {
    return {
      label,
      state: "offline",
      activity: message(msg("Veri bekleniyor")),
      metric: null,
      signature: "none",
    };
  }
  const metric =
    vision.state === "active" && vision.fps !== null && vision.fps > 0
      ? raw(`${Math.round(vision.fps)} FPS`)
      : null;
  const signature = `${vision.state}|${vision.presenceState ?? "-"}|${vision.activeGesture ?? "-"}`;
  switch (vision.state) {
    case "active": {
      const activity = vision.activeGesture
        ? message(msg("Hareket: {gesture}", { gesture: vision.activeGesture }))
        : vision.presenceState === "present"
          ? message(msg("Kullanıcı algılandı"))
          : vision.presenceState === "away"
            ? message(msg("Kullanıcı uzakta"))
            : message(msg("İzliyor"));
      return { label, state: "working", activity, metric, signature };
    }
    case "muted":
      return {
        label,
        state: "idle",
        activity: message(msg("Gizlilik kilidi açık")),
        metric: null,
        signature,
      };
    case "stopped":
      return {
        label,
        state: "idle",
        activity: message(msg("Kamera kapalı")),
        metric: null,
        signature,
      };
    case "degraded":
      return {
        label,
        state: "error",
        activity: vision.reason ? raw(truncate(vision.reason, 96)) : message(msg("Kamera hatası")),
        metric: null,
        signature,
      };
    case "loading":
      return {
        label,
        state: "idle",
        activity: message(msg("Bağlanıyor")),
        metric: null,
        signature,
      };
    case "offline":
      return {
        label,
        state: "offline",
        activity: message(msg("Kamera servisi çevrimdışı")),
        metric: null,
        signature,
      };
  }
}

function describeVoiceSensor(voice: LunaxVoiceLoopStatus | null): SensorNodeSpec {
  const label = msg("Ses");
  if (voice === null) {
    return {
      label,
      state: "offline",
      activity: message(msg("Veri bekleniyor")),
      metric: null,
      signature: "none",
    };
  }
  const signature = `${voice.state}|${voice.spokenCount}|${voice.interruptedCount}`;
  const metric = voice.ttsAvailable ? raw(voice.ttsEngine) : null;
  switch (voice.state) {
    case "speaking":
      return {
        label,
        state: "working",
        activity: voice.activeTextPreview
          ? raw(truncate(voice.activeTextPreview, 96))
          : message(msg("Konuşuyor")),
        metric,
        signature,
      };
    case "idle":
      return { label, state: "idle", activity: message(msg("Dinlemeye hazır")), metric, signature };
    case "error":
      return {
        label,
        state: "error",
        activity: voice.lastError ? raw(truncate(voice.lastError, 96)) : message(msg("Ses hatası")),
        metric,
        signature,
      };
    case "offline":
      return {
        label,
        state: "offline",
        activity: message(msg("Ses servisi çevrimdışı")),
        metric: null,
        signature,
      };
  }
}

function describeSensor(id: LunaxSensorId, readings: LunaxSensorReadings): SensorNodeSpec {
  const waiting = (label: string): SensorNodeSpec => ({
    label,
    state: "offline",
    activity: message(msg("Veri bekleniyor")),
    metric: null,
    signature: "none",
  });
  switch (id) {
    case "vision":
      return describeVisionSensor(readings.vision);
    case "voice":
      return describeVoiceSensor(readings.voice);
    case "os": {
      const label = msg("İşletim Sistemi");
      const os = readings.os;
      if (os === null) return waiting(label);
      const signature = `${os.toolCount}|${os.pendingApprovals}`;
      if (os.pendingApprovals > 0) {
        return {
          label,
          state: "approval",
          activity: message(msg("{count} işlem onay bekliyor", { count: os.pendingApprovals })),
          metric: null,
          signature,
        };
      }
      return {
        label,
        state: os.toolCount > 0 ? "idle" : "offline",
        activity: message(msg("{count} araç hazır", { count: os.toolCount })),
        metric: null,
        signature,
      };
    }
    case "hardware": {
      const label = msg("Donanım");
      const hw = readings.hardware;
      if (hw === null) return waiting(label);
      const signature = `${hw.bridgeAvailable}|${hw.connected}|${hw.total}`;
      if (!hw.bridgeAvailable) {
        return {
          label,
          state: "offline",
          activity: message(msg("Donanım köprüsü kapalı")),
          metric: null,
          signature,
        };
      }
      return {
        label,
        state: hw.connected > 0 ? "working" : "idle",
        activity: message(
          msg("{connected} / {total} cihaz bağlı", { connected: hw.connected, total: hw.total }),
        ),
        metric: null,
        signature,
      };
    }
    case "memory": {
      const label = msg("Hafıza");
      const memory = readings.memory;
      if (memory === null) return waiting(label);
      return {
        label,
        state: "idle",
        activity: memory.capped
          ? message(msg("{count}+ kayıt", { count: memory.count }))
          : message(msg("{count} kayıt", { count: memory.count })),
        metric: null,
        signature: `${memory.count}`,
      };
    }
    case "routines": {
      const label = msg("Rutinler");
      const routines = readings.routines;
      if (routines === null) return waiting(label);
      const signature = `${routines.enabled}|${routines.total}|${routines.pendingApprovals}`;
      if (routines.pendingApprovals > 0) {
        return {
          label,
          state: "approval",
          activity: message(
            msg("{count} rutin onay bekliyor", { count: routines.pendingApprovals }),
          ),
          metric: null,
          signature,
        };
      }
      return {
        label,
        state: "idle",
        activity: message(
          msg("{enabled} / {total} rutin etkin", {
            enabled: routines.enabled,
            total: routines.total,
          }),
        ),
        metric: null,
        signature,
      };
    }
    case "cloud": {
      const label = msg("Bulut");
      const cloud = readings.cloud;
      if (cloud === null) return waiting(label);
      const signature = `${cloud.linked}|${cloud.tunnelState}|${cloud.queue}`;
      if (cloud.tunnelState === "error") {
        return {
          label,
          state: "error",
          activity: cloud.error ? raw(truncate(cloud.error, 96)) : message(msg("Tünel hatası")),
          metric: null,
          signature,
        };
      }
      if (!cloud.linked) {
        return {
          label,
          state: "offline",
          activity: message(msg("Hesap bağlı değil")),
          metric: null,
          signature,
        };
      }
      return {
        label,
        state: cloud.tunnelState === "running" ? "working" : "idle",
        activity:
          cloud.tunnelState === "running"
            ? message(msg("Tünel açık"))
            : message(msg("Bağlı, tünel kapalı")),
        metric: cloud.queue > 0 ? message(msg("{count} kuyrukta", { count: cloud.queue })) : null,
        signature,
      };
    }
  }
}

function sensorNodeId(id: LunaxSensorId): string {
  return id === "vision" ? "sensor:vision-v2" : `sensor:${id}`;
}

export function buildLunaxNeuralNetwork(input: {
  readonly threads: ReadonlyArray<EnvironmentThreadShell>;
  readonly sensors?: Partial<LunaxSensorReadings>;
  readonly projectTitleByKey?: ReadonlyMap<string, string>;
  readonly maxAgents?: number;
}): LunaxNeuralGraph {
  const readings: LunaxSensorReadings = { ...EMPTY_LUNAX_SENSOR_READINGS, ...input.sensors };
  const nodes: LunaxNeuralNode[] = [];
  const edges: LunaxNeuralEdge[] = [];
  const orbits: LunaxNeuralOrbit[] = [];
  const overflow: LunaxNeuralOverflow[] = [];
  /** Everything already drawn, so satellites can steer clear of it. */
  const placed: PlacedCircle[] = [];

  const register = (node: LunaxNeuralNode) => {
    nodes.push(node);
    placed.push({ x: node.x, y: node.y, r: node.r });
    return node;
  };
  const connect = (
    from: LunaxNeuralNode,
    to: LunaxNeuralNode,
    active: boolean,
    options: { readonly secondary?: boolean; readonly subagent?: boolean } = {},
  ) => {
    edges.push({
      id: `edge:${from.id}->${to.id}`,
      fromId: from.id,
      toId: to.id,
      x1: from.x,
      y1: from.y,
      x2: to.x,
      y2: to.y,
      active,
      ...(options.secondary ? { secondary: true } : {}),
      ...(options.subagent ? { subagent: true } : {}),
    });
  };

  const plan = planNeuralAgentThreads(input.threads, input.maxAgents ?? MAX_AGENT_NODES);
  const agentThreads = plan.entries.map((entry) => entry.thread);
  const workingAgents = agentThreads.filter((thread) =>
    threadRuntimeIsActive(thread.runtime),
  ).length;
  const attentionAgents = agentThreads.filter((thread) => {
    const state = neuralStateFromSidebarStatus(resolveSidebarThreadStatus(thread));
    return state === "approval" || state === "error";
  }).length;

  const core = register({
    id: "core:lunax",
    kind: "core",
    sensorId: null,
    label: message(msg("Lunax Core")),
    state: workingAgents > 0 ? "working" : attentionAgents > 0 ? "approval" : "idle",
    active: workingAgents > 0,
    x: CENTER_X,
    y: CENTER_Y,
    r: CORE_RADIUS,
    environmentId: null,
    threadId: null,
    provider: null,
    model: null,
    projectTitle: null,
    activity:
      workingAgents > 0
        ? message(msg("{count} ajan çalışıyor", { count: workingAgents }))
        : message(msg("Komut bekliyor")),
    metric: null,
    signature: `${workingAgents}|${attentionAgents}`,
    parentId: null,
    parentLabel: null,
    depth: 0,
  });
  // The core's spinning rings reach further than its body.
  placed[placed.length - 1] = { x: CENTER_X, y: CENTER_Y, r: CORE_RADIUS + 22 };

  const sensorStep = 360 / SENSOR_ORDER.length;
  let sensorOnlineCount = 0;
  for (const [index, sensorId] of SENSOR_ORDER.entries()) {
    const spec = describeSensor(sensorId, readings);
    if (spec.state !== "offline") sensorOnlineCount += 1;
    const point = ellipsePoint(SENSOR_RING, -90 + index * sensorStep);
    const node = register({
      id: sensorNodeId(sensorId),
      kind: "sensor",
      sensorId,
      label: message(spec.label),
      state: spec.state,
      active: spec.state === "working",
      x: point.x,
      y: point.y,
      r: 13,
      environmentId: null,
      threadId: null,
      provider: null,
      model: null,
      projectTitle: null,
      activity: spec.activity,
      metric: spec.metric,
      signature: `${spec.state}|${spec.signature}`,
      parentId: null,
      parentLabel: null,
      depth: 0,
    });
    connect(core, node, node.active, { secondary: true });
  }

  const nodeIdOf = (key: string) => `thread:${key}`;
  const childCountByKey = new Map<string, number>();
  for (const entry of plan.entries) {
    if (entry.parentKey !== null) {
      childCountByKey.set(entry.parentKey, (childCountByKey.get(entry.parentKey) ?? 0) + 1);
    }
  }
  const hasSatellites = (key: string) =>
    (childCountByKey.get(key) ?? 0) > 0 || (plan.hiddenByParentKey.get(key) ?? 0) > 0;

  // Positions: ring agents first, then each satellite level, so every level sees what is placed.
  const positionByKey = new Map<string, { x: number; y: number; r: number }>();
  const roots = plan.entries.filter((entry) => entry.parentKey === null);
  const rootStep = roots.length > 0 ? 360 / roots.length : 0;
  for (const [index, entry] of roots.entries()) {
    // Offset by half a sensor step so agents sit between sensor spokes.
    const angle = -90 + sensorStep / 2 + index * rootStep;
    const ring = hasSatellites(entry.key)
      ? { rx: AGENT_RING.rx * PARENT_RING_SCALE.rx, ry: AGENT_RING.ry * PARENT_RING_SCALE.ry }
      : AGENT_RING;
    const point = ellipsePoint(ring, angle);
    const r = resolveNeuralThreadKind(entry.thread) === "agent" ? 15 : 12;
    positionByKey.set(entry.key, { ...point, r });
    placed.push({ ...point, r });
  }
  const maxDepth = plan.entries.reduce((max, entry) => Math.max(max, entry.depth), 0);
  const siblingIndex = new Map<string, number>();
  for (let depth = 1; depth <= maxDepth; depth += 1) {
    const spec = SATELLITE[depth >= 2 ? 2 : 1];
    for (const entry of plan.entries) {
      if (entry.depth !== depth || entry.parentKey === null) continue;
      const parent = positionByKey.get(entry.parentKey);
      if (!parent) continue;
      const parentEntry = plan.entries.find((candidate) => candidate.key === entry.parentKey);
      const grandparent =
        parentEntry?.parentKey != null ? positionByKey.get(parentEntry.parentKey) : undefined;
      const origin = grandparent ?? { x: CENTER_X, y: CENTER_Y };
      const outward = Math.atan2(parent.y - origin.y, parent.x - origin.x);
      const index = siblingIndex.get(entry.parentKey) ?? 0;
      siblingIndex.set(entry.parentKey, index + 1);
      const siblings = childCountByKey.get(entry.parentKey) ?? 1;
      const point = placeSatellite({
        anchor: parent,
        idealAngle: outward + (index - (siblings - 1) / 2) * spec.step,
        radius: spec.radius,
        r: spec.r,
        step: spec.step,
        placed,
      });
      positionByKey.set(entry.key, { ...point, r: spec.r });
      placed.push({ ...point, r: spec.r });
    }
  }

  const titleByKey = new Map(plan.entries.map((entry) => [entry.key, entry.thread.title]));
  const agentNodes: Array<{
    readonly thread: EnvironmentThreadShell;
    readonly node: LunaxNeuralNode;
  }> = [];
  for (const entry of plan.entries) {
    const { thread } = entry;
    const position = positionByKey.get(entry.key);
    if (!position) continue;
    const status = resolveSidebarThreadStatus(thread);
    const kind = entry.depth > 0 ? "subagent" : resolveNeuralThreadKind(thread);
    const state = neuralStateFromSidebarStatus(status);
    const parentTitle = entry.parentKey !== null ? titleByKey.get(entry.parentKey) : undefined;
    const node: LunaxNeuralNode = {
      id: nodeIdOf(entry.key),
      kind,
      sensorId: null,
      label: raw(truncate(thread.title, entry.depth > 0 ? 18 : 22)),
      state,
      active: threadRuntimeIsActive(thread.runtime),
      x: position.x,
      y: position.y,
      r: position.r,
      environmentId: thread.environmentId,
      threadId: thread.id,
      provider: thread.runtime?.providerName ?? thread.modelSelection.instanceId ?? null,
      model: thread.modelSelection.model ?? null,
      projectTitle:
        input.projectTitleByKey?.get(`${thread.environmentId}:${thread.projectId}`) ?? null,
      activity: threadActivity(thread, status),
      metric: null,
      signature: `${status}|${thread.runtime?.updatedAt ?? ""}|${thread.updatedAt}|${thread.pendingBackgroundTasks.length}`,
      parentId: entry.parentKey !== null ? nodeIdOf(entry.parentKey) : null,
      parentLabel: parentTitle !== undefined ? raw(truncate(parentTitle, 48)) : null,
      depth: entry.depth,
      ...(thread.lineage.role === undefined ? {} : { role: thread.lineage.role }),
    };
    nodes.push(node);
    agentNodes.push({ thread, node });
  }

  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  for (const { node } of agentNodes) {
    const parent = node.parentId !== null ? nodeById.get(node.parentId) : undefined;
    if (parent) {
      // Data flows down the delegation link while either end is running.
      connect(parent, node, node.active || parent.active, { subagent: true });
    } else {
      connect(core, node, node.active);
    }
  }

  for (const { node } of agentNodes) {
    const key = node.id.slice("thread:".length);
    const childCount = childCountByKey.get(key) ?? 0;
    const hidden = plan.hiddenByParentKey.get(key) ?? 0;
    if (childCount === 0 && hidden === 0) continue;
    const spec = SATELLITE[node.depth >= 1 ? 2 : 1];
    orbits.push({ id: `orbit:${node.id}`, ownerId: node.id, x: node.x, y: node.y, r: spec.radius });
    if (hidden > 0) {
      const parent = node.parentId !== null ? nodeById.get(node.parentId) : undefined;
      const origin = parent ?? core;
      const outward = Math.atan2(node.y - origin.y, node.x - origin.x);
      const chipR = 9;
      const point = placeSatellite({
        anchor: node,
        idealAngle: outward + ((childCount + 1) / 2) * spec.step,
        radius: spec.radius,
        r: chipR,
        step: spec.step,
        placed,
      });
      placed.push({ ...point, r: chipR });
      overflow.push({
        id: `overflow:${node.id}`,
        ownerId: node.id,
        x: point.x,
        y: point.y,
        r: chipR,
        count: hidden,
      });
    }
  }

  let taskCount = 0;
  for (const { thread, node: owner } of agentNodes) {
    const parent = owner.parentId !== null ? nodeById.get(owner.parentId) : undefined;
    const origin = parent ?? core;
    const outward = Math.atan2(owner.y - origin.y, owner.x - origin.x);
    for (const [taskIndex, task] of thread.pendingBackgroundTasks.entries()) {
      if (taskCount >= MAX_TASK_NODES) break;
      taskCount += 1;
      const angle =
        outward + (taskIndex - (thread.pendingBackgroundTasks.length - 1) / 2) * 0.7 - 0.9;
      const point = placeSatellite({
        anchor: owner,
        idealAngle: angle,
        radius: owner.depth > 0 ? 26 : 38,
        r: 7,
        step: 0.7,
        placed,
      });
      const taskText = task.description ?? task.command ?? task.taskId;
      const taskNode = register({
        id: `task:${thread.environmentId}:${thread.id}:${task.taskId}`,
        kind: "job",
        sensorId: null,
        label: raw(truncate(taskText, 18)),
        state: "working",
        active: true,
        x: point.x,
        y: point.y,
        r: 7,
        environmentId: thread.environmentId,
        threadId: thread.id,
        provider: owner.provider,
        model: owner.model,
        projectTitle: owner.projectTitle,
        activity: raw(truncate(taskText, 96)),
        metric: raw(task.kind),
        signature: task.taskId,
        parentId: owner.id,
        parentLabel: owner.label,
        depth: owner.depth + 1,
      });
      connect(owner, taskNode, true);
    }
  }

  const subagentCount = agentNodes.filter(
    ({ node }) => node.depth > 0 || node.kind === "subagent",
  ).length;
  return {
    nodes,
    edges,
    orbits,
    overflow,
    activeNodeCount: nodes.filter((node) => node.active).length,
    agentCount: agentNodes.length,
    rootAgentCount: agentNodes.length - subagentCount,
    subagentCount,
    hiddenSubagentCount: [...plan.hiddenByParentKey.values()].reduce(
      (sum, count) => sum + count,
      0,
    ),
    sensorOnlineCount,
    sensorCount: SENSOR_ORDER.length,
  };
}

const SENSOR_POLL_INTERVAL_MS = 20_000;

function sensorReadingsFromInitialData(
  data: LunaxControlCenterInitialData | undefined,
  voice: LunaxVoiceLoopStatus | undefined,
): Omit<LunaxSensorReadings, "vision"> {
  const osPending = (data?.osApprovals ?? []).filter((item) => item.status === "pending").length;
  const routinePending = (data?.approvals ?? []).filter((item) => item.status === "pending").length;
  const hardwareStatus = data?.hardware?.status ?? null;
  return {
    voice: voice ?? null,
    os: data?.osTools ? { toolCount: data.osTools.length, pendingApprovals: osPending } : null,
    hardware: hardwareStatus
      ? {
          bridgeAvailable: hardwareStatus.bridgeAvailable,
          connected: hardwareStatus.devices.filter((device) => device.connected).length,
          total: hardwareStatus.devices.length,
        }
      : null,
    memory: data?.memories
      ? { count: data.memories.length, capped: data.memories.length >= MEMORY_FETCH_LIMIT }
      : null,
    routines: data?.routines
      ? {
          enabled: data.routines.filter((routine) => routine.enabled).length,
          total: data.routines.length,
          pendingApprovals: routinePending,
        }
      : null,
    cloud: data?.cloud
      ? {
          linked: data.cloud.linked,
          tunnelState: data.cloud.tunnelState,
          queue: data.cloud.pendingQueueCount,
          error: data.cloud.error,
        }
      : null,
  };
}

async function readJson(httpBaseUrl: string | null, path: string): Promise<unknown> {
  const response = await lunaxFetch(httpBaseUrl, path);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

async function fetchSensorReadings(
  httpBaseUrl: string | null,
): Promise<Omit<LunaxSensorReadings, "vision">> {
  const [voice, memory, routines, osTools, osApprovals, hardware, cloud] = await Promise.allSettled(
    [
      fetchVoiceLoopStatus(httpBaseUrl),
      readJson(httpBaseUrl, `/api/lunax/memory?limit=${MEMORY_FETCH_LIMIT}`),
      readJson(httpBaseUrl, "/api/lunax/routines"),
      readJson(httpBaseUrl, "/api/lunax/os-mcp/tools"),
      readJson(httpBaseUrl, "/api/lunax/os-mcp/approvals"),
      readJson(httpBaseUrl, "/api/lunax/hardware/status"),
      readJson(httpBaseUrl, "/api/lunax/cloud/status"),
    ],
  );
  const memoryRecords =
    memory.status === "fulfilled" ? normalizeMemoryResponse(memory.value) : null;
  const routineData =
    routines.status === "fulfilled" ? normalizeRoutinesResponse(routines.value) : null;
  const tools = osTools.status === "fulfilled" ? normalizeOsToolsResponse(osTools.value) : null;
  const approvals =
    osApprovals.status === "fulfilled" ? normalizeOsApprovalsResponse(osApprovals.value) : [];
  const hardwareStatus =
    hardware.status === "fulfilled" ? normalizeHardwareStatus(hardware.value) : null;
  const cloudStatus = cloud.status === "fulfilled" ? normalizeLunaxCloudStatus(cloud.value) : null;
  return {
    voice: voice.status === "fulfilled" ? voice.value : null,
    os: tools
      ? {
          toolCount: tools.length,
          pendingApprovals: approvals.filter((item) => item.status === "pending").length,
        }
      : null,
    hardware: hardwareStatus
      ? {
          bridgeAvailable: hardwareStatus.bridgeAvailable,
          connected: hardwareStatus.devices.filter((device) => device.connected).length,
          total: hardwareStatus.devices.length,
        }
      : null,
    memory: memoryRecords
      ? { count: memoryRecords.length, capped: memoryRecords.length >= MEMORY_FETCH_LIMIT }
      : null,
    routines: routineData
      ? {
          enabled: routineData.routines.filter((routine) => routine.enabled).length,
          total: routineData.routines.length,
          pendingApprovals: routineData.approvals.filter((item) => item.status === "pending")
            .length,
        }
      : null,
    cloud: cloudStatus
      ? {
          linked: cloudStatus.linked,
          tunnelState: cloudStatus.tunnelState,
          queue: cloudStatus.pendingQueueCount,
          error: cloudStatus.error,
        }
      : null,
  };
}

/**
 * Subsystem readings for the neural graph. Uses the same endpoints the control center reads;
 * when the caller passes initial data (tests, previews) no request is made.
 */
export function useLunaxSensorReadings(input: {
  readonly initialControlCenterData?: LunaxControlCenterInitialData;
  readonly initialVoiceStatus?: LunaxVoiceLoopStatus;
}): Omit<LunaxSensorReadings, "vision"> {
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const httpBaseUrl = useEnvironmentHttpBaseUrl(primaryEnvironmentId);
  const hasInitial =
    input.initialControlCenterData !== undefined || input.initialVoiceStatus !== undefined;
  const [readings, setReadings] = useState(() =>
    sensorReadingsFromInitialData(input.initialControlCenterData, input.initialVoiceStatus),
  );

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- polls existing Lunax status endpoints while mounted so graph sensors reflect real subsystem state
  useEffect(() => {
    if (hasInitial) return;
    let disposed = false;
    const run = () => {
      void fetchSensorReadings(httpBaseUrl).then((next) => {
        if (!disposed) setReadings(next);
      });
    };
    run();
    const timer = window.setInterval(run, SENSOR_POLL_INTERVAL_MS);
    return () => {
      disposed = true;
      window.clearInterval(timer);
    };
  }, [hasInitial, httpBaseUrl]);

  return readings;
}

function stateColor(state: LunaxNeuralState): string {
  switch (state) {
    case "working":
      return "var(--primary)";
    case "approval":
      return "var(--warning)";
    case "error":
      return "var(--error)";
    case "idle":
      return "var(--muted-foreground)";
    case "offline":
      return "var(--border)";
  }
}

function stateLabel(state: LunaxNeuralState): string {
  switch (state) {
    case "working":
      return msg("Çalışıyor");
    case "approval":
      return msg("Onay bekliyor");
    case "error":
      return msg("Hata");
    case "idle":
      return msg("Boşta");
    case "offline":
      return msg("Çevrimdışı");
  }
}

function kindLabel(kind: LunaxNeuralNodeKind): string {
  switch (kind) {
    case "core":
      return msg("Çekirdek");
    case "agent":
      return msg("Ajan");
    case "subagent":
      return msg("Alt ajan");
    case "job":
      return msg("Arka plan görevi");
    case "sensor":
      return msg("Sensör");
  }
}

interface NeuralPulse {
  readonly key: string;
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
  readonly color: string;
}

const MAX_PULSES = 14;
const HOVER_RADIUS = 46;

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

const NEURAL_STYLES = `
  @keyframes lunax-nn-flow { from { stroke-dashoffset: 28; } to { stroke-dashoffset: 0; } }
  @keyframes lunax-nn-spin { to { transform: rotate(360deg); } }
  @keyframes lunax-nn-spin-rev { to { transform: rotate(-360deg); } }
  @keyframes lunax-nn-breathe { 0%, 100% { opacity: 0.25; transform: scale(0.96); } 50% { opacity: 0.7; transform: scale(1.04); } }
  @keyframes lunax-nn-travel {
    0% { transform: translate(var(--nn-x1), var(--nn-y1)) scale(0.6); opacity: 0; }
    12% { opacity: 1; }
    88% { opacity: 1; }
    100% { transform: translate(var(--nn-x2), var(--nn-y2)) scale(1.1); opacity: 0; }
  }
  @keyframes lunax-nn-card-in { from { opacity: 0; transform: var(--nn-card-from); } to { opacity: 1; transform: var(--nn-card-to); } }
  @keyframes lunax-nn-scan { from { transform: translateY(-100%); } to { transform: translateY(260%); } }
  @keyframes lunax-nn-flow-fast { from { stroke-dashoffset: 14; } to { stroke-dashoffset: 0; } }
  [data-lunax-neural-graph] [data-nn-flow="on"] { animation: lunax-nn-flow 1.6s linear infinite; }
  [data-lunax-neural-graph] [data-nn-flow="fast"] { animation: lunax-nn-flow-fast 0.9s linear infinite; }
  [data-lunax-neural-graph] [data-nn-spin] { transform-box: fill-box; transform-origin: center; }
  [data-lunax-neural-graph] [data-nn-spin="cw"] { animation: lunax-nn-spin 22s linear infinite; }
  [data-lunax-neural-graph] [data-nn-spin="ccw"] { animation: lunax-nn-spin-rev 34s linear infinite; }
  [data-lunax-neural-graph] [data-nn-spin="fast"] { animation: lunax-nn-spin 6s linear infinite; }
  [data-lunax-neural-graph] [data-nn-halo="on"] { transform-box: fill-box; transform-origin: center; animation: lunax-nn-breathe 2.4s ease-in-out infinite; }
  [data-lunax-neural-graph] [data-nn-pulse] { animation: lunax-nn-travel 0.95s cubic-bezier(0.4, 0, 0.2, 1) forwards; }
  [data-lunax-neural-graph] [data-nn-card] { animation: lunax-nn-card-in 160ms ease-out both; }
  [data-lunax-neural-graph] [data-nn-scanbar] { animation: lunax-nn-scan 2.8s linear infinite; }
  @media (prefers-reduced-motion: reduce) {
    [data-lunax-neural-graph] [data-nn-flow],
    [data-lunax-neural-graph] [data-nn-spin],
    [data-lunax-neural-graph] [data-nn-halo],
    [data-lunax-neural-graph] [data-nn-card],
    [data-lunax-neural-graph] [data-nn-scanbar] {
      animation: none !important;
    }
    [data-lunax-neural-graph] [data-nn-pulse] { display: none; }
  }
`;

function SensorGlyph({
  sensorId,
  color,
}: {
  readonly sensorId: LunaxSensorId;
  readonly color: string;
}) {
  const common = {
    fill: "none",
    stroke: color,
    strokeWidth: 1.4,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
  };
  switch (sensorId) {
    case "vision":
      return (
        <g {...common}>
          <path d="M-6 0 Q0 -5.5 6 0 Q0 5.5 -6 0 Z" />
          <circle r="1.8" fill={color} stroke="none" />
        </g>
      );
    case "voice":
      return (
        <g {...common}>
          <path d="M-5 -1.5 V1.5 M-2.5 -3.5 V3.5 M0 -5 V5 M2.5 -3 V3 M5 -1 V1" />
        </g>
      );
    case "os":
      return (
        <g {...common}>
          <rect x="-5.5" y="-4.5" width="11" height="8" rx="1.2" />
          <path d="M-2.5 5.5 H2.5" />
        </g>
      );
    case "hardware":
      return (
        <g {...common}>
          <rect x="-3.5" y="-3.5" width="7" height="7" rx="1" />
          <path d="M-1.5 -5.5 V-3.5 M1.5 -5.5 V-3.5 M-1.5 3.5 V5.5 M1.5 3.5 V5.5 M-5.5 -1.5 H-3.5 M-5.5 1.5 H-3.5 M3.5 -1.5 H5.5 M3.5 1.5 H5.5" />
        </g>
      );
    case "memory":
      return (
        <g {...common}>
          <ellipse cx="0" cy="-3.5" rx="5" ry="1.8" />
          <path d="M-5 -3.5 V3.5 Q0 6 5 3.5 V-3.5 M-5 0 Q0 2.4 5 0" />
        </g>
      );
    case "routines":
      return (
        <g {...common}>
          <circle r="5" />
          <path d="M0 -3 V0 L2.4 1.6" />
        </g>
      );
    case "cloud":
      return (
        <g {...common}>
          <path d="M-4.5 3 H4 A2.8 2.8 0 0 0 3.6 -2.6 A4 4 0 0 0 -3.8 -1.6 A2.4 2.4 0 0 0 -4.5 3 Z" />
        </g>
      );
  }
}

function NeuralDetailCard({
  node,
  resolveText,
}: {
  readonly node: LunaxNeuralNode;
  readonly resolveText: (text: LunaxNeuralText) => string;
}) {
  const resolveMsg = useMessages();
  const color = stateColor(node.state);
  const leftPct = (node.x / NEURAL_VIEW_WIDTH) * 100;
  const topPct = (node.y / NEURAL_VIEW_HEIGHT) * 100;
  const translateX =
    node.x < NEURAL_VIEW_WIDTH * 0.26
      ? "14px"
      : node.x > NEURAL_VIEW_WIDTH * 0.74
        ? "calc(-100% - 14px)"
        : "-50%";
  const below = node.y < NEURAL_VIEW_HEIGHT * 0.5;
  const translateY = below ? `${node.r + 14}px` : `calc(-100% - ${node.r + 14}px)`;
  const to = `translate(${translateX}, ${translateY})`;
  const from = `translate(${translateX}, calc(${translateY} + ${below ? "-6px" : "6px"})) scale(0.98)`;
  const clickable = node.environmentId !== null && node.threadId !== null;

  return (
    <div
      data-nn-card
      role="tooltip"
      className="pointer-events-none absolute z-20 w-64 max-w-[70%] overflow-hidden rounded-lg border bg-card/95 p-3 text-left shadow-xl shadow-primary/15 backdrop-blur-sm"
      style={
        {
          left: `${leftPct}%`,
          top: `${topPct}%`,
          transform: to,
          borderColor: `color-mix(in srgb, ${color} 55%, transparent)`,
          "--nn-card-from": from,
          "--nn-card-to": to,
        } as CSSProperties
      }
    >
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-5"
        style={{
          backgroundImage:
            "repeating-linear-gradient(0deg, var(--foreground) 0px, var(--foreground) 1px, transparent 1px, transparent 3px)",
        }}
      />
      <div
        aria-hidden
        data-nn-scanbar
        className="pointer-events-none absolute inset-x-0 top-0 h-1/3"
        style={{
          background: `linear-gradient(180deg, transparent, color-mix(in srgb, ${color} 14%, transparent), transparent)`,
        }}
      />
      <svg aria-hidden viewBox="-20 -20 40 40" className="absolute top-2 right-2 size-9">
        <circle r="16" fill="none" stroke={color} strokeOpacity="0.25" strokeWidth="1" />
        <circle
          r="16"
          fill="none"
          stroke={color}
          strokeWidth="1.6"
          strokeDasharray="18 82"
          pathLength="100"
          data-nn-spin="fast"
        />
        <circle
          r="10"
          fill="none"
          stroke={color}
          strokeOpacity="0.6"
          strokeWidth="1"
          strokeDasharray="3 4"
          data-nn-spin="ccw"
        />
        <circle r="3" fill={color} />
      </svg>

      <div className="relative flex flex-col gap-1.5 pr-9">
        <span className="font-mono text-3xs tracking-widest uppercase text-muted-foreground">
          {node.role === undefined
            ? resolveMsg(kindLabel(node.kind))
            : agentRoleName(node.role, resolveMsg)}
        </span>
        <span className="line-clamp-2 text-sm leading-tight font-semibold text-foreground">
          {resolveText(node.label)}
        </span>
        <span className="inline-flex items-center gap-1.5 text-xs font-medium" style={{ color }}>
          <span className="size-1.5 rounded-full" style={{ backgroundColor: color }} />
          {resolveMsg(stateLabel(node.state))}
          {node.metric ? (
            <span className="font-mono text-muted-foreground">· {resolveText(node.metric)}</span>
          ) : null}
        </span>
      </div>
      <div className="relative mt-2 flex flex-col gap-1 border-t border-border/60 pt-2 text-xs">
        {node.provider || node.model ? (
          <span className="truncate font-mono text-2xs text-muted-foreground">
            {[node.provider, node.model].filter(Boolean).join(" · ")}
          </span>
        ) : null}
        {node.kind === "subagent" && node.parentLabel ? (
          <span className="truncate text-2xs text-muted-foreground" data-nn-parent>
            {resolveMsg(msg("Ana ajan: {title}", { title: resolveText(node.parentLabel) }))}
          </span>
        ) : null}
        {node.projectTitle ? (
          <span className="truncate text-2xs text-muted-foreground">{node.projectTitle}</span>
        ) : null}
        {node.activity ? (
          <span className="line-clamp-2 text-foreground/90">{resolveText(node.activity)}</span>
        ) : null}
        {clickable ? (
          <span className="pt-0.5 text-3xs tracking-wide uppercase text-primary">
            <T>Açmak için tıkla</T>
          </span>
        ) : null}
      </div>
    </div>
  );
}

export function LunaxNeuralNetworkCanvas({
  graph,
  onSelectThread,
}: {
  readonly graph: LunaxNeuralGraph;
  readonly onSelectThread: (environmentId: EnvironmentId, threadId: ThreadId) => void;
}) {
  const gt = useGT();
  const resolveMsg = useMessages();
  const uid = useId().replace(/[^a-zA-Z0-9_-]/gu, "");
  const svgRef = useRef<SVGSVGElement>(null);
  const frameRef = useRef<number | null>(null);
  const pointerRef = useRef<{ x: number; y: number } | null>(null);
  const signaturesRef = useRef<Map<string, string> | null>(null);
  const pulseCounterRef = useRef(0);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [pulses, setPulses] = useState<ReadonlyArray<NeuralPulse>>([]);

  const resolveText = (text: LunaxNeuralText) =>
    text.kind === "msg" ? resolveMsg(text.value) : text.value;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- spawns one-shot pulse animations when a node's observable state changes between renders
  useEffect(() => {
    const previous = signaturesRef.current;
    const next = new Map(graph.nodes.map((node) => [node.id, node.signature]));
    signaturesRef.current = next;
    if (previous === null || prefersReducedMotion()) return;
    const spawned: NeuralPulse[] = [];
    for (const node of graph.nodes) {
      if (node.kind === "core") continue;
      if (previous.get(node.id) === node.signature) continue;
      const edge = graph.edges.find((candidate) => candidate.toId === node.id);
      if (!edge) continue;
      pulseCounterRef.current += 1;
      spawned.push({
        key: `${node.id}#${pulseCounterRef.current}`,
        x1: node.x,
        y1: node.y,
        x2: edge.x1,
        y2: edge.y1,
        color: stateColor(node.state === "offline" ? "idle" : node.state),
      });
    }
    if (spawned.length > 0) {
      // oxlint-disable-next-line react/set-state-in-effect -- pulses are one-shot animations triggered by a node signature change between renders
      setPulses((current) => [...current, ...spawned].slice(-MAX_PULSES));
    }
  }, [graph]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- cancels the pending hover requestAnimationFrame on unmount
  useEffect(
    () => () => {
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    },
    [],
  );

  const updateHoverFromPointer = () => {
    frameRef.current = null;
    const svg = svgRef.current;
    const pointer = pointerRef.current;
    if (!svg || !pointer) return;
    const matrix = svg.getScreenCTM();
    if (!matrix) return;
    const point = new DOMPoint(pointer.x, pointer.y).matrixTransform(matrix.inverse());
    let bestId: string | null = null;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (const node of graph.nodes) {
      const distance = Math.hypot(node.x - point.x, node.y - point.y) - node.r;
      if (distance < bestDistance) {
        bestDistance = distance;
        bestId = node.id;
      }
    }
    const nextId = bestDistance <= HOVER_RADIUS ? bestId : null;
    setHoverId((current) => (current === nextId ? current : nextId));
  };

  const handlePointerMove = (event: ReactPointerEvent<SVGSVGElement>) => {
    pointerRef.current = { x: event.clientX, y: event.clientY };
    if (frameRef.current !== null) return;
    frameRef.current = requestAnimationFrame(updateHoverFromPointer);
  };

  const handlePointerLeave = () => {
    pointerRef.current = null;
    if (frameRef.current !== null) {
      cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    }
    setHoverId(null);
  };

  const hoverNode =
    hoverId !== null ? (graph.nodes.find((node) => node.id === hoverId) ?? null) : null;
  const nodeById = new Map(graph.nodes.map((node) => [node.id, node]));
  const satelliteCountByParent = new Map<string, number>();
  for (const node of graph.nodes) {
    if (node.kind !== "subagent" || node.parentId === null) continue;
    satelliteCountByParent.set(node.parentId, (satelliteCountByParent.get(node.parentId) ?? 0) + 1);
  }
  const overflowOwners = new Set(graph.overflow.map((chip) => chip.ownerId));
  const core = graph.nodes.find((node) => node.kind === "core");
  const energized = graph.activeNodeCount > 0;
  const coreColor = core
    ? stateColor(core.state === "idle" ? "working" : core.state)
    : "var(--primary)";

  return (
    <div data-lunax-neural-graph className="flex w-full flex-col gap-2">
      <style>{NEURAL_STYLES}</style>
      <div
        className="relative mx-auto w-full max-w-[1040px] overflow-hidden rounded-xl border border-border/80 bg-background/60"
        style={{ aspectRatio: `${NEURAL_VIEW_WIDTH} / ${NEURAL_VIEW_HEIGHT}` }}
      >
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              "radial-gradient(ellipse at center, color-mix(in srgb, var(--primary) 12%, transparent) 0%, transparent 62%)",
          }}
        />
        <svg
          ref={svgRef}
          role="img"
          aria-label={gt("Canlı ajan sinir ağı: {agents} ajan, {sensors} sensör", {
            agents: graph.agentCount,
            sensors: graph.sensorCount,
          })}
          viewBox={`0 0 ${NEURAL_VIEW_WIDTH} ${NEURAL_VIEW_HEIGHT}`}
          fill="none"
          className="absolute inset-0 size-full"
          onPointerMove={handlePointerMove}
          onPointerLeave={handlePointerLeave}
        >
          <defs>
            <radialGradient id={`${uid}-moon`} cx="38%" cy="34%" r="70%">
              <stop offset="0%" stopColor="var(--primary)" stopOpacity="1" />
              <stop offset="55%" stopColor="var(--primary)" stopOpacity="0.78" />
              <stop offset="100%" stopColor="var(--primary)" stopOpacity="0.35" />
            </radialGradient>
            <radialGradient id={`${uid}-glow`} cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="var(--primary)" stopOpacity="0.45" />
              <stop offset="100%" stopColor="var(--primary)" stopOpacity="0" />
            </radialGradient>
            <clipPath id={`${uid}-moon-clip`}>
              <circle r={CORE_RADIUS} />
            </clipPath>
          </defs>

          {/* Orbit guides */}
          <ellipse
            cx={CENTER_X}
            cy={CENTER_Y}
            rx={SENSOR_RING.rx}
            ry={SENSOR_RING.ry}
            stroke="var(--border)"
            strokeOpacity="0.35"
            strokeDasharray="2 7"
          />
          <ellipse
            cx={CENTER_X}
            cy={CENTER_Y}
            rx={AGENT_RING.rx}
            ry={AGENT_RING.ry}
            stroke="var(--border)"
            strokeOpacity="0.25"
            strokeDasharray="3 9"
          />

          {graph.orbits.map((orbit) => (
            <circle
              key={orbit.id}
              data-neural-orbit={orbit.ownerId}
              cx={orbit.x}
              cy={orbit.y}
              r={orbit.r}
              stroke="var(--primary)"
              strokeOpacity="0.22"
              strokeWidth="1"
              strokeDasharray="2 5"
            />
          ))}

          {graph.edges.map((edge) => (
            <g
              key={edge.id}
              data-neural-edge={edge.id}
              data-edge-kind={edge.subagent ? "subagent" : edge.secondary ? "sensor" : "agent"}
            >
              <line
                x1={edge.x1}
                y1={edge.y1}
                x2={edge.x2}
                y2={edge.y2}
                stroke={edge.active || edge.subagent ? "var(--primary)" : "var(--border)"}
                strokeOpacity={
                  edge.active ? 0.5 : edge.subagent ? 0.35 : edge.secondary ? 0.45 : 0.7
                }
                strokeWidth={edge.secondary ? 1 : edge.subagent ? 1.2 : 1.4}
                strokeDasharray={
                  edge.secondary && !edge.active
                    ? "3 5"
                    : edge.subagent && !edge.active
                      ? "4 3"
                      : undefined
                }
              />
              {edge.active ? (
                <line
                  x1={edge.x1}
                  y1={edge.y1}
                  x2={edge.x2}
                  y2={edge.y2}
                  stroke="var(--primary)"
                  strokeOpacity="0.95"
                  strokeWidth={edge.subagent ? 1.6 : 2}
                  strokeDasharray={edge.subagent ? "3 11" : "5 23"}
                  strokeLinecap="round"
                  data-nn-flow={energized ? (edge.subagent ? "fast" : "on") : "off"}
                />
              ) : null}
            </g>
          ))}

          {pulses.map((pulse) => (
            <circle
              key={pulse.key}
              r="3.6"
              fill={pulse.color}
              data-nn-pulse
              style={
                {
                  "--nn-x1": `${pulse.x1}px`,
                  "--nn-y1": `${pulse.y1}px`,
                  "--nn-x2": `${pulse.x2}px`,
                  "--nn-y2": `${pulse.y2}px`,
                  filter: `drop-shadow(0 0 4px ${pulse.color})`,
                } as CSSProperties
              }
              onAnimationEnd={() =>
                setPulses((current) => current.filter((item) => item.key !== pulse.key))
              }
            />
          ))}

          {/* Red moon core */}
          {core ? (
            <g
              transform={`translate(${core.x} ${core.y})`}
              data-neural-node={core.id}
              data-node-kind="core"
              data-node-status={core.state}
              onPointerEnter={() => setHoverId(core.id)}
            >
              <circle r={CORE_RADIUS + 34} fill={`url(#${uid}-glow)`} />
              <circle
                r={CORE_RADIUS + 22}
                stroke={coreColor}
                strokeOpacity="0.55"
                strokeWidth="1.2"
                strokeDasharray="14 6 2 6"
                data-nn-spin="cw"
              />
              <circle
                r={CORE_RADIUS + 13}
                stroke={coreColor}
                strokeOpacity="0.4"
                strokeWidth="1"
                strokeDasharray="2 5"
                data-nn-spin="ccw"
              />
              {core.active ? (
                <circle
                  r={CORE_RADIUS + 6}
                  stroke={coreColor}
                  strokeWidth="1.5"
                  data-nn-halo="on"
                />
              ) : null}
              <circle r={CORE_RADIUS} fill={`url(#${uid}-moon)`} />
              <g clipPath={`url(#${uid}-moon-clip)`}>
                <circle
                  cx="11"
                  cy="-7"
                  r={CORE_RADIUS}
                  fill="var(--background)"
                  fillOpacity="0.38"
                />
                <circle cx="-9" cy="6" r="4.5" fill="var(--background)" fillOpacity="0.18" />
                <circle cx="-3" cy="-11" r="2.6" fill="var(--background)" fillOpacity="0.16" />
                <circle cx="6" cy="13" r="3.2" fill="var(--background)" fillOpacity="0.14" />
              </g>
              <circle r={CORE_RADIUS} stroke={coreColor} strokeOpacity="0.9" strokeWidth="1.5" />
            </g>
          ) : null}

          {graph.nodes.map((node) => {
            if (node.kind === "core") return null;
            const color = stateColor(node.state);
            const clickable = node.environmentId !== null && node.threadId !== null;
            const hovered = hoverId === node.id;
            const labelText = resolveText(node.label);
            const parent = node.parentId !== null ? nodeById.get(node.parentId) : undefined;
            const satellite = node.kind === "subagent" && parent !== undefined;
            const showLabel =
              node.kind === "job"
                ? hovered
                : satellite
                  ? hovered ||
                    (node.depth === 1 &&
                      (satelliteCountByParent.get(node.parentId ?? "") ?? 0) <= 2)
                  : true;
            // Satellites fan outward, so a parent's label goes on the core side to stay clear of them.
            const hasSatellites =
              (satelliteCountByParent.get(node.id) ?? 0) > 0 || overflowOwners.has(node.id);
            const labelBelow = satellite
              ? node.y >= parent.y
              : hasSatellites
                ? node.y < CENTER_Y
                : node.y >= CENTER_Y - 10 || node.kind === "sensor";
            return (
              <g
                key={node.id}
                data-neural-node={node.id}
                data-node-kind={node.kind}
                data-node-status={node.state}
                data-node-depth={node.depth}
                transform={`translate(${node.x} ${node.y})`}
                className={clickable ? "cursor-pointer outline-none" : "outline-none"}
                tabIndex={clickable ? 0 : -1}
                aria-label={`${labelText}: ${resolveMsg(stateLabel(node.state))}`}
                onFocus={() => setHoverId(node.id)}
                onBlur={() => setHoverId((current) => (current === node.id ? null : current))}
                onClick={
                  clickable ? () => onSelectThread(node.environmentId!, node.threadId!) : undefined
                }
                onKeyDown={
                  clickable
                    ? (event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          onSelectThread(node.environmentId!, node.threadId!);
                        }
                      }
                    : undefined
                }
              >
                {node.active ? (
                  <circle
                    r={node.r + 7}
                    stroke={color}
                    strokeWidth="1.4"
                    strokeOpacity="0.6"
                    data-nn-halo="on"
                  />
                ) : null}
                {hovered ? (
                  <circle
                    r={node.r + 11}
                    stroke={color}
                    strokeWidth="1"
                    strokeDasharray="6 4"
                    data-nn-spin="fast"
                  />
                ) : null}
                {node.kind === "sensor" ? (
                  <rect
                    x={-node.r}
                    y={-node.r}
                    width={node.r * 2}
                    height={node.r * 2}
                    rx="6"
                    fill="var(--card)"
                    stroke={color}
                    strokeWidth={node.active ? 2 : 1.4}
                    strokeDasharray={node.state === "offline" ? "3 3" : undefined}
                  />
                ) : node.kind === "subagent" ? (
                  <>
                    <circle r={node.r + 2.6} stroke={color} strokeOpacity="0.3" strokeWidth="0.8" />
                    <circle
                      r={node.r}
                      fill="var(--card)"
                      stroke={color}
                      strokeWidth={node.active ? 1.8 : 1.4}
                      strokeDasharray="3 2.2"
                      data-nn-subagent-ring
                    />
                  </>
                ) : (
                  <circle
                    r={node.r}
                    fill="var(--card)"
                    stroke={color}
                    strokeWidth={node.active ? 2 : 1.5}
                  />
                )}
                {node.kind === "sensor" && node.sensorId !== null ? (
                  <SensorGlyph sensorId={node.sensorId} color={color} />
                ) : (
                  <circle
                    r={
                      node.kind === "job"
                        ? 2.5
                        : node.kind === "subagent"
                          ? node.active
                            ? 3.2
                            : 2.4
                          : node.active
                            ? 4.5
                            : 3.2
                    }
                    fill={color}
                  />
                )}
                {node.state === "approval" || node.state === "error" ? (
                  <circle
                    cx={node.r * 0.75}
                    cy={-node.r * 0.75}
                    r="3.4"
                    fill={color}
                    stroke="var(--card)"
                    strokeWidth="1.2"
                  />
                ) : null}
                {showLabel ? (
                  <text
                    y={labelBelow ? node.r + 13 : -node.r - 7}
                    textAnchor="middle"
                    fill={
                      node.state === "offline" ? "var(--muted-foreground)" : "var(--foreground)"
                    }
                    fontSize={node.kind === "sensor" ? 10 : satellite ? 9 : 10.5}
                    fontWeight={node.active || hovered ? 600 : 500}
                  >
                    {labelText}
                  </text>
                ) : null}
              </g>
            );
          })}

          {graph.overflow.map((chip) => {
            const label = resolveMsg(
              msg("{count, plural, one {{count} subagent} other {{count} subagents}}", {
                count: chip.count,
              }),
            );
            return (
              <g
                key={chip.id}
                data-neural-overflow={chip.ownerId}
                transform={`translate(${chip.x} ${chip.y})`}
                role="img"
                aria-label={label}
              >
                <title>{label}</title>
                <circle
                  r={chip.r}
                  fill="var(--card)"
                  stroke="var(--primary)"
                  strokeOpacity="0.8"
                  strokeWidth="1.1"
                  strokeDasharray="2.4 1.8"
                />
                <text
                  y="3"
                  textAnchor="middle"
                  fill="var(--primary)"
                  fontSize="8.5"
                  fontWeight={700}
                >
                  +{chip.count}
                </text>
              </g>
            );
          })}
        </svg>

        {graph.agentCount === 0 ? (
          <div
            data-lunax-neural-empty
            className="pointer-events-none absolute inset-x-0 bottom-[5%] flex flex-col items-center gap-0.5 px-4 text-center"
          >
            <span className="text-xs font-semibold text-foreground/90">
              <T>Şu an çalışan ajan yok</T>
            </span>
            <span className="text-2xs text-muted-foreground">
              <T>Bir görev başlattığında ajanlar çekirdeğe bağlanır.</T>
            </span>
          </div>
        ) : null}

        {hoverNode ? (
          <NeuralDetailCard key={hoverNode.id} node={hoverNode} resolveText={resolveText} />
        ) : null}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-2xs text-muted-foreground">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1" data-lunax-neural-legend>
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2 rounded-full bg-primary" />
            <T>Çalışıyor</T>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2 rounded-full bg-warning" />
            <T>Onay bekliyor</T>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="size-2 rounded-full bg-destructive"
              style={{ backgroundColor: "var(--error)" }}
            />
            <T>Hata</T>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2 rounded-full bg-muted-foreground" />
            <T>Boşta</T>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2 rounded-full border border-dashed border-muted-foreground" />
            <T>Çevrimdışı</T>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-full border border-foreground/60" />
            <T>Ajan</T>
          </span>
          <span className="inline-flex items-center gap-1.5" data-lunax-neural-legend-subagent>
            <span className="size-2 rounded-full border border-dashed border-primary" />
            {resolveMsg(kindLabel("subagent"))}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-sm border border-foreground/60" />
            <T>Sensör</T>
          </span>
        </div>
        <span className="hidden sm:inline">
          <T>Ayrıntı için üzerine gel, oturumu açmak için tıkla</T>
        </span>
      </div>
    </div>
  );
}
