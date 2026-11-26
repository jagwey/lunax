import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  scopeProjectRef,
  scopeThreadRef,
  scopedThreadKey,
} from "@t3tools/client-runtime/environment";
import {
  type AtomCommandResult,
  isAtomCommandInterrupted,
  settlePromise,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import {
  threadRuntimeIsActive,
  type EnvironmentProject,
  type EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/shell";
import {
  ProviderInstanceId,
  type EnvironmentId,
  type ScopedThreadRef,
  type ThreadId,
} from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { msg, T, useGT, useMessages, Var } from "gt-react";
import {
  ActivityIcon,
  ArrowRightIcon,
  BotIcon,
  ChartNoAxesColumnIcon,
  ChevronRightIcon,
  Code2Icon,
  CpuIcon,
  FolderGit2Icon,
  GitBranchIcon,
  HandIcon,
  LayersIcon,
  MessageSquareDashedIcon,
  NetworkIcon,
  PlusIcon,
  SendIcon,
  ServerIcon,
  SettingsIcon,
  TerminalIcon,
  Trash2Icon,
} from "lucide-react";
import { useRef, useState, type FormEvent } from "react";

import { openCommandPalette } from "../../commandPaletteBus";
import { isElectron } from "../../env";
import { useNewThreadHandler } from "../../hooks/useHandleNewThread";
import { useScratchProject } from "../../hooks/useScratchProject";
import { useThreadActions } from "../../hooks/useThreadActions";
import { m as resolveI18nMessage } from "../../i18n/messages";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { useProjects, useVisibleThreadShells } from "../../state/entities";
import {
  useConnectedEnvironmentIds,
  useEnvironments,
  usePrimaryEnvironmentId,
} from "../../state/environments";
import { environmentServerConfigsAtom } from "../../state/server";
import {
  resolveSidebarThreadStatus,
  sortScopedProjectsForSidebar,
  type SidebarThreadStatus,
} from "../Sidebar.logic";
import { LunaxCloudWelcomeSection } from "../onboarding/LunaxCloudWelcomeSection";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { RefreshIcon } from "../ui/refresh-icon";
import { ScrollArea } from "../ui/scroll-area";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { stackedThreadToast, toastManager } from "../ui/toast";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import { WorkspacePageContainer } from "../WorkspacePageContainer";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { useLunaxHomeMode, type LunaxHomeMode } from "./lunaxModePreference";
import {
  LunaxControlCenterTabs,
  type LunaxControlCenterInitialData,
} from "./LunaxControlCenterTabs";
import { LunaxVoiceHud, type LunaxVoiceLoopStatus } from "./LunaxVoiceHud";
import {
  useLunaxVisionStatus,
  visionBadgeVariant,
  visionStateSummaryCopy,
  type LunaxVisionConnectionState,
  type LunaxVisionStatusSnapshot,
} from "./LunaxVisionPanel";

const MANAGER_ARGON = {
  instanceId: ProviderInstanceId.make("antigravity"),
  model: "gemini-4-argon",
};

const ARC_TICKS = Array.from({ length: 24 }, (_, index) => {
  const angleDeg = index * 15;
  const isMajor = index % 6 === 0;
  return { id: `tick-${angleDeg}`, angleDeg, isMajor };
});

export type LunaxNeuralNodeKind = "core" | "vision" | "project" | "thread" | "subagent" | "job";

export interface LunaxNeuralNode {
  readonly id: string;
  readonly kind: LunaxNeuralNodeKind;
  readonly label: string;
  readonly status: SidebarThreadStatus;
  readonly active: boolean;
  readonly x: number;
  readonly y: number;
  readonly r: number;
  readonly environmentId: EnvironmentId | null;
  readonly threadId: ThreadId | null;
  readonly subtitle: string | null;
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
}

export interface LunaxNeuralGraph {
  readonly nodes: ReadonlyArray<LunaxNeuralNode>;
  readonly edges: ReadonlyArray<LunaxNeuralEdge>;
  readonly activeNodeCount: number;
}

function clampCoord(value: number, min: number, max: number): number {
  return Math.round(Math.min(max, Math.max(min, value)));
}

function truncateGraphLabel(text: string, maxChars: number): string {
  const clean = text.trim();
  if (clean.length <= maxChars) return clean;
  return `${clean.slice(0, maxChars - 1)}…`;
}

function resolveNeuralThreadKind(thread: EnvironmentThreadShell): "thread" | "subagent" | "job" {
  if (thread.lineage.relationshipToParent === "subagent" || thread.delegatedFrom != null) {
    return "subagent";
  }
  if (thread.lineage.workflowStep === true || thread.workflowRun != null) {
    return "job";
  }
  return "thread";
}

function resolveParentThreadId(thread: EnvironmentThreadShell): ThreadId | null {
  if (thread.lineage.parentThreadId != null) return thread.lineage.parentThreadId;
  if (thread.delegatedFrom != null) return thread.delegatedFrom.threadId;
  if (thread.forkedFrom?.type === "run") return thread.forkedFrom.threadId;
  return null;
}

function resolveProjectAggregateStatus(
  projectThreads: ReadonlyArray<EnvironmentThreadShell>,
): SidebarThreadStatus {
  let hasWaiting = false;
  for (const thread of projectThreads) {
    const status = resolveSidebarThreadStatus(thread);
    if (status === "working" || status === "preparing") return "working";
    if (status === "approval" || status === "input" || status === "request") return status;
    if (status === "failed" || status === "limited") return status;
    if (status === "waiting") hasWaiting = true;
  }
  return hasWaiting ? "waiting" : "ready";
}

export function buildLunaxNeuralNetwork(input: {
  readonly projects: ReadonlyArray<EnvironmentProject>;
  readonly threads: ReadonlyArray<EnvironmentThreadShell>;
  readonly visionState: LunaxVisionConnectionState;
}): LunaxNeuralGraph {
  const centerX = 360;
  const centerY = 165;
  const nodes: LunaxNeuralNode[] = [];
  const edges: LunaxNeuralEdge[] = [];
  const nodeById = new Map<string, LunaxNeuralNode>();

  const registerNode = (node: LunaxNeuralNode) => {
    nodes.push(node);
    nodeById.set(node.id, node);
    return node;
  };

  const connectNodes = (
    id: string,
    from: LunaxNeuralNode,
    to: LunaxNeuralNode,
    active: boolean,
    secondary = false,
  ) => {
    edges.push({
      id,
      fromId: from.id,
      toId: to.id,
      x1: from.x,
      y1: from.y,
      x2: to.x,
      y2: to.y,
      active,
      ...(secondary ? { secondary: true } : {}),
    });
  };

  const runningCount = input.threads.filter((thread) =>
    threadRuntimeIsActive(thread.runtime),
  ).length;
  const coreActive = runningCount > 0 || input.visionState === "active";
  const coreNode = registerNode({
    id: "core:lunax",
    kind: "core",
    label: msg("Lunax Core"),
    status: runningCount > 0 ? "working" : "ready",
    active: coreActive,
    x: centerX,
    y: centerY,
    r: 22,
    environmentId: null,
    threadId: null,
    subtitle: "LUNAX",
  });

  const visionNodeStatus: SidebarThreadStatus =
    input.visionState === "active"
      ? "working"
      : input.visionState === "muted"
        ? "approval"
        : input.visionState === "degraded"
          ? "failed"
          : "ready";
  const visionNode = registerNode({
    id: "sensor:vision-v2",
    kind: "vision",
    label: msg("Vision v2"),
    status: visionNodeStatus,
    active: input.visionState === "active",
    x: centerX,
    y: 44,
    r: 13,
    environmentId: null,
    threadId: null,
    subtitle: input.visionState,
  });
  connectNodes("edge:core->vision", coreNode, visionNode, input.visionState === "active");

  const projectSlice = input.projects.slice(0, 4);
  const projectAngles = [-145, -35, 145, 35];
  for (const [index, project] of projectSlice.entries()) {
    const angleRad = ((projectAngles[index] ?? index * 90) * Math.PI) / 180;
    const px = clampCoord(centerX + Math.cos(angleRad) * 128, 76, 644);
    const py = clampCoord(centerY + Math.sin(angleRad) * 78, 52, 278);
    const projectThreads = input.threads.filter(
      (thread) => thread.environmentId === project.environmentId && thread.projectId === project.id,
    );
    const projectStatus = resolveProjectAggregateStatus(projectThreads);
    const projectActive = projectThreads.some((thread) => threadRuntimeIsActive(thread.runtime));
    const pNode = registerNode({
      id: `project:${project.environmentId}:${project.id}`,
      kind: "project",
      label: truncateGraphLabel(project.title, 18),
      status: projectStatus,
      active: projectActive,
      x: px,
      y: py,
      r: 14,
      environmentId: project.environmentId,
      threadId: null,
      subtitle: null,
    });
    connectNodes(`edge:core->${pNode.id}`, coreNode, pNode, projectActive);
  }

  const threadSlice = input.threads.slice(0, 8);
  const threadAngles = [-165, -15, 165, 15, -118, -62, 118, 62];
  const threadNodes: Array<{
    readonly thread: EnvironmentThreadShell;
    readonly node: LunaxNeuralNode;
  }> = [];

  for (const [index, thread] of threadSlice.entries()) {
    const angleRad = ((threadAngles[index] ?? index * 45) * Math.PI) / 180;
    const radiusX = index < 4 ? 255 : 225;
    const radiusY = index < 4 ? 112 : 124;
    const tx = clampCoord(centerX + Math.cos(angleRad) * radiusX, 58, 662);
    const ty = clampCoord(centerY + Math.sin(angleRad) * radiusY, 38, 294);
    const status = resolveSidebarThreadStatus(thread);
    const active = threadRuntimeIsActive(thread.runtime);
    const kind = resolveNeuralThreadKind(thread);
    const tNode = registerNode({
      id: `thread:${thread.environmentId}:${thread.id}`,
      kind,
      label: truncateGraphLabel(thread.title, 22),
      status,
      active,
      x: tx,
      y: ty,
      r: kind === "subagent" || kind === "job" ? 12 : 14,
      environmentId: thread.environmentId,
      threadId: thread.id,
      subtitle: thread.branch ?? thread.modelSelection.model,
    });
    threadNodes.push({ thread, node: tNode });
  }

  for (const { thread, node } of threadNodes) {
    const parentThreadId = resolveParentThreadId(thread);
    const parentEnvId = thread.delegatedFrom?.environmentId ?? thread.environmentId;
    const parentThreadNode =
      parentThreadId !== null
        ? (nodeById.get(`thread:${parentEnvId}:${parentThreadId}`) ??
          nodeById.get(`thread:${thread.environmentId}:${parentThreadId}`))
        : undefined;
    const projectNode = nodeById.get(`project:${thread.environmentId}:${thread.projectId}`);
    const anchor = parentThreadNode ?? projectNode ?? coreNode;
    connectNodes(`edge:${anchor.id}->${node.id}`, anchor, node, node.active || anchor.active);
  }

  // Connect concurrently active threads that share a project or root lineage.
  for (let i = 0; i < threadNodes.length; i += 1) {
    const left = threadNodes[i]!;
    if (!left.node.active) continue;
    for (let j = i + 1; j < threadNodes.length; j += 1) {
      const right = threadNodes[j]!;
      if (!right.node.active) continue;
      const sameProject =
        left.thread.environmentId === right.thread.environmentId &&
        left.thread.projectId === right.thread.projectId;
      const sameRoot = left.thread.lineage.rootThreadId === right.thread.lineage.rootThreadId;
      if (sameProject || sameRoot) {
        connectNodes(
          `edge:synapse:${left.node.id}<->${right.node.id}`,
          left.node,
          right.node,
          true,
          true,
        );
      }
    }
  }

  let backgroundTaskNodeCount = 0;
  for (const [threadIndex, { thread, node: ownerNode }] of threadNodes.entries()) {
    for (const [taskIndex, bgTask] of thread.pendingBackgroundTasks.entries()) {
      if (backgroundTaskNodeCount >= 4) break;
      backgroundTaskNodeCount += 1;
      const offsetAngle = ((threadIndex * 55 + taskIndex * 40 - 25) * Math.PI) / 180;
      const bx = clampCoord(ownerNode.x + Math.cos(offsetAngle) * 58, 42, 678);
      const by = clampCoord(ownerNode.y + Math.sin(offsetAngle) * 44, 28, 306);
      const taskNode = registerNode({
        id: `task:${thread.environmentId}:${thread.id}:${bgTask.taskId}`,
        kind: "job",
        label: truncateGraphLabel(bgTask.description ?? bgTask.command ?? bgTask.taskId, 18),
        status: "working",
        active: true,
        x: bx,
        y: by,
        r: 9,
        environmentId: thread.environmentId,
        threadId: thread.id,
        subtitle: bgTask.kind,
      });
      connectNodes(`edge:${ownerNode.id}->${taskNode.id}`, ownerNode, taskNode, true);
    }
  }

  const activeNodeCount = nodes.filter((node) => node.active).length;
  return { nodes, edges, activeNodeCount };
}

function threadStatusCopy(status: SidebarThreadStatus): {
  readonly label: string;
  readonly variant: "default" | "warning" | "error" | "secondary" | "outline";
} {
  switch (status) {
    case "working":
    case "preparing":
      return { label: msg("Çalışıyor"), variant: "default" };
    case "approval":
      return { label: msg("Onay bekliyor"), variant: "warning" };
    case "input":
    case "request":
      return { label: msg("Girdi bekliyor"), variant: "warning" };
    case "failed":
    case "limited":
      return { label: msg("Dikkat"), variant: "error" };
    case "waiting":
      return { label: msg("Beklemede"), variant: "secondary" };
    case "ready":
      return { label: msg("Hazır"), variant: "outline" };
  }
}

function neuralNodeStrokeColor(node: LunaxNeuralNode): string {
  if (node.kind === "core") return "var(--primary)";
  switch (node.status) {
    case "working":
    case "preparing":
      return node.kind === "vision" ? "var(--success)" : "var(--primary)";
    case "approval":
    case "input":
    case "request":
      return "var(--warning)";
    case "failed":
    case "limited":
      return "var(--error)";
    case "waiting":
      return "var(--muted-foreground)";
    case "ready":
      return "var(--border)";
  }
}

function LunaxArcCore({
  runningCount,
  visionState,
}: {
  readonly runningCount: number;
  readonly visionState: LunaxVisionConnectionState;
}) {
  const gt = useGT();
  const isEnergized = runningCount > 0 || visionState === "active";
  const ringStroke =
    visionState === "active"
      ? "var(--success)"
      : visionState === "muted"
        ? "var(--warning)"
        : visionState === "degraded"
          ? "var(--error)"
          : "var(--primary)";

  const ariaLabel = gt(
    "Lunax Arc Core durum göstergesi: {running} çalışan oturum, Vision durumu {vision}",
    {
      running: runningCount,
      vision: visionState,
    },
  );

  return (
    <div className="relative flex size-32 shrink-0 items-center justify-center sm:size-36">
      <svg
        role="img"
        aria-label={ariaLabel}
        viewBox="0 0 200 200"
        fill="none"
        className="size-full"
      >
        <style>{`
          @keyframes lunax-arc-cw {
            from { transform: rotate(0deg); }
            to { transform: rotate(360deg); }
          }
          @keyframes lunax-arc-ccw {
            from { transform: rotate(360deg); }
            to { transform: rotate(0deg); }
          }
          @keyframes lunax-core-pulse {
            0%, 100% { opacity: 0.45; }
            50% { opacity: 0.92; }
          }
          [data-lunax-ring="outer"] {
            transform-origin: 100px 100px;
            animation: ${isEnergized ? "lunax-arc-cw 14s linear infinite" : "lunax-arc-cw 36s linear infinite"};
          }
          [data-lunax-ring="mid"] {
            transform-origin: 100px 100px;
            animation: ${isEnergized ? "lunax-arc-ccw 9s linear infinite" : "none"};
          }
          [data-lunax-ring="inner"] {
            transform-origin: 100px 100px;
            animation: ${isEnergized ? "lunax-arc-cw 6s linear infinite" : "none"};
          }
          [data-lunax-ring="halo"] {
            animation: ${isEnergized ? "lunax-core-pulse 2.2s ease-in-out infinite" : "none"};
          }
          @media (prefers-reduced-motion: reduce) {
            [data-lunax-ring="outer"],
            [data-lunax-ring="mid"],
            [data-lunax-ring="inner"],
            [data-lunax-ring="halo"] {
              animation: none !important;
            }
          }
        `}</style>
        <defs>
          <radialGradient id="lunax-core-glow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="var(--primary)" stopOpacity="0.28" />
            <stop offset="65%" stopColor="var(--primary)" stopOpacity="0.06" />
            <stop offset="100%" stopColor="var(--primary)" stopOpacity="0" />
          </radialGradient>
        </defs>

        <circle cx="100" cy="100" r="92" fill="url(#lunax-core-glow)" data-lunax-ring="halo" />
        <circle
          cx="100"
          cy="100"
          r="86"
          stroke="var(--border)"
          strokeWidth="1"
          strokeOpacity="0.85"
        />

        <g data-lunax-ring="outer">
          {ARC_TICKS.map((tick) => (
            <line
              key={tick.id}
              x1="100"
              y1={tick.isMajor ? "12" : "16"}
              x2="100"
              y2="22"
              stroke={tick.isMajor ? "var(--primary)" : "var(--muted-foreground)"}
              strokeOpacity={tick.isMajor ? "0.9" : "0.4"}
              strokeWidth={tick.isMajor ? "2" : "1"}
              strokeLinecap="round"
              transform={`rotate(${tick.angleDeg} 100 100)`}
            />
          ))}
        </g>

        <g data-lunax-ring="mid">
          <circle
            cx="100"
            cy="100"
            r="68"
            stroke="var(--primary)"
            strokeWidth="2.5"
            strokeOpacity={runningCount > 0 ? "0.95" : "0.55"}
            strokeDasharray="64 26 24 26"
            strokeLinecap="round"
          />
          <circle
            cx="100"
            cy="100"
            r="60"
            stroke="var(--border)"
            strokeWidth="1"
            strokeDasharray="6 10"
          />
        </g>

        <g data-lunax-ring="inner">
          <circle
            cx="100"
            cy="100"
            r="50"
            stroke={ringStroke}
            strokeWidth="2"
            strokeOpacity={visionState === "offline" || visionState === "loading" ? "0.35" : "0.85"}
            strokeDasharray={visionState === "active" ? "96 18 42 18" : "28 24"}
            strokeLinecap="round"
          />
        </g>

        <circle
          cx="100"
          cy="100"
          r="38"
          fill="var(--card)"
          stroke="var(--border)"
          strokeWidth="1.25"
        />
      </svg>
      <img
        src="/lunax-logo-transparent.png"
        alt="Lunax"
        className="pointer-events-none absolute size-11 object-contain"
      />
    </div>
  );
}

function LunaxNeuralNetworkCanvas({
  graph,
  onSelectThread,
}: {
  readonly graph: LunaxNeuralGraph;
  readonly onSelectThread: (environmentId: EnvironmentId, threadId: ThreadId) => void;
}) {
  const gt = useGT();
  const isEnergized = graph.activeNodeCount > 0;

  return (
    <div
      data-lunax-neural-graph
      className="relative w-full overflow-hidden rounded-xl border border-border/80 bg-background/60 p-2 sm:p-3"
    >
      <svg
        role="img"
        aria-label={gt("Canlı ajan sinir ağı: {nodes} düğüm, {edges} bağlantı", {
          nodes: graph.nodes.length,
          edges: graph.edges.length,
        })}
        viewBox="0 0 720 330"
        fill="none"
        className="h-52 w-full sm:h-64"
      >
        <style>{`
          @keyframes lunax-neural-flow {
            from { stroke-dashoffset: 24; }
            to { stroke-dashoffset: 0; }
          }
          @keyframes lunax-node-pulse {
            0%, 100% { opacity: 0.25; }
            50% { opacity: 0.75; }
          }
          [data-neural-pulse="active"] {
            animation: ${isEnergized ? "lunax-neural-flow 1.8s steps(12) infinite" : "none"};
          }
          [data-neural-halo="active"] {
            animation: ${isEnergized ? "lunax-node-pulse 2.2s steps(8) infinite" : "none"};
          }
          @media (prefers-reduced-motion: reduce) {
            [data-neural-pulse="active"],
            [data-neural-halo="active"] {
              animation: none !important;
            }
          }
        `}</style>

        <circle
          cx="360"
          cy="165"
          r="58"
          stroke="var(--border)"
          strokeOpacity="0.28"
          strokeDasharray="3 6"
        />
        <circle
          cx="360"
          cy="165"
          r="118"
          stroke="var(--border)"
          strokeOpacity="0.24"
          strokeDasharray="4 8"
        />
        <circle
          cx="360"
          cy="165"
          r="178"
          stroke="var(--border)"
          strokeOpacity="0.18"
          strokeDasharray="2 8"
        />
        <line
          x1="20"
          y1="165"
          x2="700"
          y2="165"
          stroke="var(--border)"
          strokeOpacity="0.18"
          strokeDasharray="2 6"
        />
        <line
          x1="360"
          y1="12"
          x2="360"
          y2="318"
          stroke="var(--border)"
          strokeOpacity="0.18"
          strokeDasharray="2 6"
        />

        {graph.edges.map((edge) => (
          <g key={edge.id} data-neural-edge={edge.id}>
            <line
              x1={edge.x1}
              y1={edge.y1}
              x2={edge.x2}
              y2={edge.y2}
              stroke={edge.active ? "var(--primary)" : "var(--border)"}
              strokeOpacity={edge.secondary ? "0.35" : edge.active ? "0.45" : "0.65"}
              strokeWidth={edge.secondary ? "1" : "1.5"}
              strokeDasharray={edge.secondary ? "4 6" : undefined}
            />
            {edge.active ? (
              <line
                x1={edge.x1}
                y1={edge.y1}
                x2={edge.x2}
                y2={edge.y2}
                stroke="var(--primary)"
                strokeOpacity="0.95"
                strokeWidth="2"
                strokeDasharray="6 18"
                strokeLinecap="round"
                data-neural-pulse="active"
              />
            ) : null}
          </g>
        ))}

        {graph.nodes.map((node) => {
          const stroke = neuralNodeStrokeColor(node);
          const clickable = node.environmentId !== null && node.threadId !== null;
          return (
            <g
              key={node.id}
              data-neural-node={node.id}
              data-node-kind={node.kind}
              data-node-status={node.status}
              transform={`translate(${node.x} ${node.y})`}
              className={clickable ? "cursor-pointer" : undefined}
              onClick={
                clickable ? () => onSelectThread(node.environmentId!, node.threadId!) : undefined
              }
            >
              {node.active ? (
                <circle
                  r={node.r + 7}
                  fill="none"
                  stroke={stroke}
                  strokeWidth="1.5"
                  strokeOpacity="0.55"
                  data-neural-halo="active"
                />
              ) : null}
              <circle
                r={node.r}
                fill="var(--card)"
                stroke={stroke}
                strokeWidth={node.kind === "core" ? "2.5" : node.active ? "2" : "1.5"}
              />
              <circle
                r={node.kind === "core" ? 6 : node.active ? 4.5 : 3}
                fill={node.active || node.kind === "core" ? stroke : "var(--muted-foreground)"}
              />
              <text
                y={node.r + 13}
                textAnchor="middle"
                fill="var(--foreground)"
                fontSize="10"
                fontWeight={node.active || node.kind === "core" ? "600" : "500"}
              >
                {node.label}
              </text>
            </g>
          );
        })}
      </svg>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 px-2 pt-2 text-2xs text-muted-foreground">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2 rounded-full bg-primary" />
            <T>Çekirdek &amp; Aktif Ajan</T>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2 rounded-full bg-warning" />
            <T>Onay / Dikkat</T>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2 rounded-full bg-success" />
            <T>Optik Vision</T>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2 rounded-full bg-muted-foreground" />
            <T>Beklemede</T>
          </span>
        </div>
        <span className="hidden sm:inline">
          <T>Oturuma gitmek için düğüme tıklayın</T>
        </span>
      </div>
    </div>
  );
}

export function LunaxCoreHome({
  initialVisionStatus,
  initialVoiceStatus,
  initialControlCenterData,
  onDeleteThread,
}: {
  readonly initialVisionStatus?: LunaxVisionStatusSnapshot;
  readonly initialVoiceStatus?: LunaxVoiceLoopStatus;
  readonly initialControlCenterData?: LunaxControlCenterInitialData;
  readonly onDeleteThread?: (
    target: ScopedThreadRef,
    title: string,
  ) => Promise<AtomCommandResult<unknown, unknown> | void>;
} = {}) {
  const gt = useGT();
  const resolveMsg = useMessages();
  const navigate = useNavigate();
  const [homeMode, setHomeMode] = useLunaxHomeMode();
  const projects = useProjects();
  const threads = useVisibleThreadShells();
  const { environments } = useEnvironments();
  const connectedEnvironmentIds = useConnectedEnvironmentIds();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const handleNewThread = useNewThreadHandler();
  const { scratchEnvironmentId, startScratchThread } = useScratchProject();
  const { confirmAndDeleteThread } = useThreadActions();
  const {
    status: visionStatus,
    refreshing: visionRefreshing,
    refresh: refreshVision,
  } = useLunaxVisionStatus(initialVisionStatus);

  const [selectedProjectKey, setSelectedProjectKey] = useState<string | null>(null);
  const [commandText, setCommandText] = useState("");
  const [launching, setLaunching] = useState(false);
  const pendingDeletesRef = useRef(new Set<string>());
  const [pendingDeleteKeys, setPendingDeleteKeys] = useState<ReadonlySet<string>>(() => new Set());

  const activeProjects = sortScopedProjectsForSidebar(
    projects.filter((project) => project.archivedAt == null && project.isScratch !== true),
    threads,
    "updated_at",
  );
  const allNonArchivedProjects = sortScopedProjectsForSidebar(
    projects.filter((project) => project.archivedAt == null),
    threads,
    "updated_at",
  );
  const selectableProjects = activeProjects.length > 0 ? activeProjects : allNonArchivedProjects;
  const projectKeyOf = (project: { readonly environmentId: string; readonly id: string }) =>
    `${project.environmentId}:${project.id}`;
  const selectedProject =
    selectableProjects.find((project) => projectKeyOf(project) === selectedProjectKey) ??
    selectableProjects[0] ??
    null;

  const projectTitleByKey = new Map(
    projects.map((project) => [projectKeyOf(project), project.title]),
  );

  const nonArchivedThreads = threads.filter((thread) => thread.archivedAt == null);
  const runningThreads = nonArchivedThreads.filter((thread) =>
    threadRuntimeIsActive(thread.runtime),
  );
  const subagentThreads = nonArchivedThreads.filter(
    (thread) =>
      resolveNeuralThreadKind(thread) !== "thread" || thread.pendingBackgroundTasks.length > 0,
  );
  const runningSubagents = subagentThreads.filter((thread) =>
    threadRuntimeIsActive(thread.runtime),
  );
  const totalBackgroundTasks = nonArchivedThreads.reduce(
    (sum, thread) => sum + thread.pendingBackgroundTasks.length,
    0,
  );
  const threadTitleByScopedKey = new Map(
    nonArchivedThreads.map((thread) => [`${thread.environmentId}:${thread.id}`, thread.title]),
  );
  const agentStreamThreads = [...nonArchivedThreads]
    .filter(
      (thread) =>
        resolveNeuralThreadKind(thread) !== "thread" ||
        thread.pendingBackgroundTasks.length > 0 ||
        threadRuntimeIsActive(thread.runtime),
    )
    .sort((left, right) => {
      const leftActive = threadRuntimeIsActive(left.runtime) ? 1 : 0;
      const rightActive = threadRuntimeIsActive(right.runtime) ? 1 : 0;
      if (leftActive !== rightActive) return rightActive - leftActive;
      return right.updatedAt.localeCompare(left.updatedAt);
    })
    .slice(0, 6);
  const prioritizedThreads = [...nonArchivedThreads]
    .sort((left, right) => {
      const leftActive = threadRuntimeIsActive(left.runtime) ? 1 : 0;
      const rightActive = threadRuntimeIsActive(right.runtime) ? 1 : 0;
      if (leftActive !== rightActive) return rightActive - leftActive;
      return right.updatedAt.localeCompare(left.updatedAt);
    })
    .slice(0, 8);

  const neuralGraph = buildLunaxNeuralNetwork({
    projects: selectableProjects,
    threads: prioritizedThreads,
    visionState: visionStatus.state,
  });

  const latestThread = prioritizedThreads[0] ?? null;
  const connectedSet = new Set(connectedEnvironmentIds);
  const connectedEnvironmentsCount = environments.filter((environment) =>
    connectedSet.has(environment.environmentId),
  ).length;
  const scratchTargetEnvironmentId = scratchEnvironmentId(primaryEnvironmentId);

  const openThread = (environmentId: EnvironmentId, threadId: ThreadId) => {
    void navigate({
      to: "/$environmentId/$threadId",
      params: { environmentId, threadId },
    });
  };

  const launchCodingWorkspace = async (prompt?: string, useManager = false) => {
    if (selectedProject === null) {
      openCommandPalette({ open: "add-project" });
      return;
    }
    if (useManager) {
      const provider = appAtomRegistry
        .get(environmentServerConfigsAtom)
        .get(selectedProject.environmentId)
        ?.providers.find(({ instanceId }) => instanceId === MANAGER_ARGON.instanceId);
      if (!provider?.enabled || !provider.models.some(({ slug }) => slug === MANAGER_ARGON.model)) {
        toastManager.add({
          type: "error",
          title: gt("Yönetici Argon hazır değil"),
          description: gt("Projenin bağlı olduğu bilgisayarda Antigravity Argon’u etkinleştirin."),
        });
        return;
      }
    }
    setLaunching(true);
    const trimmed = prompt?.trim();
    const result = await settlePromise(() =>
      handleNewThread(
        scopeProjectRef(selectedProject.environmentId, selectedProject.id),
        useManager
          ? { ...(trimmed ? { prompt: trimmed } : {}), modelSelection: MANAGER_ARGON }
          : trimmed
            ? { prompt: trimmed }
            : undefined,
      ),
    );
    setLaunching(false);
    if (result._tag === "Success" && trimmed) {
      setCommandText("");
    }
  };

  const handleCommandSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (launching) return;
    void launchCodingWorkspace(commandText);
  };

  const handleCodingHubClick = () => {
    if (latestThread !== null) {
      openThread(latestThread.environmentId, latestThread.id);
      return;
    }
    void launchCodingWorkspace();
  };

  const handleHomeModeChange = (nextValues: readonly string[]) => {
    const next = nextValues[0];
    if (next === "lunax" || next === "coding") {
      setHomeMode(next satisfies LunaxHomeMode);
    }
  };

  const handleDeleteThread = async (thread: EnvironmentThreadShell) => {
    const target = scopeThreadRef(thread.environmentId, thread.id);
    const key = scopedThreadKey(target);
    const pending = pendingDeletesRef.current;
    if (pending.has(key)) return;
    pending.add(key);
    setPendingDeleteKeys(new Set(pending));
    const deleteAction = onDeleteThread ?? confirmAndDeleteThread;
    const outcome = await settlePromise(() => deleteAction(target, thread.title)).finally(() => {
      pending.delete(key);
      setPendingDeleteKeys(new Set(pending));
    });
    const commandResult =
      outcome._tag === "Failure"
        ? outcome
        : outcome.value && typeof outcome.value === "object" && "_tag" in outcome.value
          ? outcome.value
          : null;
    if (commandResult?._tag === "Failure" && !isAtomCommandInterrupted(commandResult)) {
      const error = squashAtomCommandFailure(commandResult);
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt("Oturum silinemedi"),
          description:
            error instanceof Error
              ? (thrownErrorMessage(error, resolveI18nMessage) ?? error.message)
              : gt("Bir hata oluştu."),
        }),
      );
    }
  };

  const visionStatusLabel = resolveMsg(visionStateSummaryCopy(visionStatus.state));

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background">
      <WorkspacePageHeader electron={isElectron} className="border-b">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-xl border border-primary/30 bg-card/90 shadow-sm shadow-primary/20">
            <img src="/lunax-logo-transparent.png" alt="Lunax" className="size-5 object-contain" />
          </span>
          <div className="flex min-w-0 items-center gap-2">
            <h1 className="truncate text-sm font-semibold tracking-tight text-foreground">
              <T>Lunax Core</T>
            </h1>
            <Badge variant="outline" size="sm">
              <T>Sinir Ağı</T>
            </Badge>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => void navigate({ to: "/vision" })}
            className="hidden items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1 text-xs text-muted-foreground transition-colors outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:inline-flex"
          >
            <HandIcon className="size-3.5 text-primary" aria-hidden />
            <span className="truncate">{visionStatusLabel}</span>
          </button>

          <ToggleGroup
            aria-label={gt("Varsayılan açılış modu")}
            variant="segmented"
            value={[homeMode]}
            onValueChange={handleHomeModeChange}
          >
            <Toggle value="lunax">
              <T>Lunax Ana Ekran</T>
            </Toggle>
            <Toggle value="coding">
              <T>Doğrudan Kodlama</T>
            </Toggle>
          </ToggleGroup>
        </div>
      </WorkspacePageHeader>

      <div className="flex min-h-0 flex-1 flex-col">
        <ScrollArea>
          <WorkspacePageContainer width="expanded">
            <section className="relative overflow-hidden rounded-2xl border border-primary/25 bg-card/95 p-4 shadow-xl shadow-primary/10 sm:p-6">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -top-24 -left-24 size-72 rounded-full bg-primary/12 blur-3xl"
              />
              <div className="grid gap-5 lg:grid-cols-[auto_minmax(0,1fr)] lg:items-center lg:gap-7">
                <div className="flex flex-col items-center gap-2.5">
                  <LunaxArcCore
                    runningCount={runningThreads.length}
                    visionState={visionStatus.state}
                  />
                  <div className="flex flex-wrap items-center justify-center gap-1.5">
                    <Badge variant={runningThreads.length > 0 ? "default" : "secondary"} size="sm">
                      {runningThreads.length > 0 ? (
                        <T>
                          <Var>{runningThreads.length}</Var> aktif görev
                        </T>
                      ) : (
                        <T>Sistem beklemede</T>
                      )}
                    </Badge>
                    <Badge variant={visionBadgeVariant(visionStatus.state)} size="sm">
                      {visionStatus.state === "active" ? (
                        <T>Vision Etkin</T>
                      ) : visionStatus.state === "muted" ? (
                        <T>Vision Susturuldu</T>
                      ) : visionStatus.state === "stopped" ? (
                        <T>Vision Kapalı</T>
                      ) : visionStatus.state === "degraded" ? (
                        <T>Vision Kısıtlı</T>
                      ) : (
                        <T>Kamera Çevrimdışı</T>
                      )}
                    </Badge>
                  </div>
                </div>

                <div className="flex min-w-0 flex-col gap-3.5">
                  <div className="flex flex-col gap-1">
                    <p className="text-xs font-medium tracking-wide uppercase text-primary">
                      <T>Lunax Core Sinir Ağı</T>
                    </p>
                    <h2 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
                      <T>Canlı Ajan &amp; Görev Komuta Merkezi</T>
                    </h2>
                  </div>

                  {selectableProjects.length > 0 && selectedProject !== null ? (
                    <form onSubmit={handleCommandSubmit} className="flex flex-col gap-2.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <div className="w-full sm:w-64">
                          <Select
                            value={projectKeyOf(selectedProject)}
                            onValueChange={(value) => {
                              if (value !== null) setSelectedProjectKey(value);
                            }}
                          >
                            <SelectTrigger size="sm" aria-label={gt("Hedef proje seçimi")}>
                              <SelectValue>{selectedProject.title}</SelectValue>
                            </SelectTrigger>
                            <SelectPopup>
                              {selectableProjects.map((project) => (
                                <SelectItem
                                  key={projectKeyOf(project)}
                                  value={projectKeyOf(project)}
                                >
                                  {project.title}
                                </SelectItem>
                              ))}
                            </SelectPopup>
                          </Select>
                        </div>
                        <span className="truncate font-mono text-2xs text-muted-foreground">
                          {selectedProject.workspaceRoot}
                        </span>
                      </div>

                      <div className="flex flex-col gap-2 sm:flex-row">
                        <div className="min-w-0 flex-1">
                          <Input
                            value={commandText}
                            onChange={(event) => setCommandText(event.currentTarget.value)}
                            placeholder={gt("Bir kodlama görevi veya komut yazın...")}
                            aria-label={gt("Hızlı Lunax komutu")}
                          />
                        </div>
                        <Button type="submit" disabled={launching}>
                          <SendIcon />
                          <T>Oturum Başlat</T>
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          disabled={launching}
                          onClick={() => void launchCodingWorkspace(commandText, true)}
                        >
                          <CpuIcon />
                          <T>Yönetici Argon</T>
                        </Button>
                      </div>
                    </form>
                  ) : (
                    <div className="flex flex-col gap-3 rounded-xl border border-dashed border-border bg-background/60 p-4">
                      <p className="text-xs text-muted-foreground">
                        <T>Kodlama başlatmak için ilk projenizi ekleyin.</T>
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <Button
                          size="sm"
                          onClick={() => openCommandPalette({ open: "add-project" })}
                        >
                          <PlusIcon />
                          <T>Proje Ekle</T>
                        </Button>
                        {scratchTargetEnvironmentId !== null ? (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => void startScratchThread(scratchTargetEnvironmentId)}
                          >
                            <MessageSquareDashedIcon />
                            <T>Projesiz Başlat</T>
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <div className="mt-5 flex flex-col gap-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <NetworkIcon className="size-4 text-primary" aria-hidden />
                    <span className="text-xs font-semibold tracking-wide uppercase text-muted-foreground">
                      <T>Canlı Sinir Ağı Topolojisi</T>
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge variant="outline" size="sm">
                      <T>
                        <Var>{neuralGraph.nodes.length}</Var> düğüm
                      </T>
                    </Badge>
                    <Badge variant="outline" size="sm">
                      <T>
                        <Var>{neuralGraph.edges.length}</Var> bağlantı
                      </T>
                    </Badge>
                  </div>
                </div>
                <LunaxNeuralNetworkCanvas graph={neuralGraph} onSelectThread={openThread} />
              </div>
            </section>

            <section aria-label={gt("Mod geçiş merkezi")} className="flex flex-col gap-3">
              <h2 className="text-xs font-semibold tracking-wide uppercase text-muted-foreground">
                <T>Çalışma Modları</T>
              </h2>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <button
                  type="button"
                  onClick={handleCodingHubClick}
                  className="group flex flex-col justify-between gap-3 rounded-xl border border-border bg-card p-4 text-left transition-colors outline-none hover:border-primary/40 hover:bg-accent/40 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
                      <Code2Icon className="size-4" aria-hidden />
                    </span>
                    <ArrowRightIcon
                      className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground"
                      aria-hidden
                    />
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <span className="text-sm font-semibold text-foreground">
                      <T>Kodlama Alanı</T>
                    </span>
                    <span className="line-clamp-1 text-xs text-muted-foreground">
                      {latestThread !== null ? (
                        <T>
                          Son oturum: <Var>{latestThread.title}</Var>
                        </T>
                      ) : selectedProject !== null ? (
                        <T>
                          <Var>{selectedProject.title}</Var>
                        </T>
                      ) : (
                        <T>Proje ekleyin</T>
                      )}
                    </span>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => void navigate({ to: "/vision" })}
                  className="group flex flex-col justify-between gap-3 rounded-xl border border-border bg-card p-4 text-left transition-colors outline-none hover:border-primary/40 hover:bg-accent/40 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
                      <HandIcon className="size-4" aria-hidden />
                    </span>
                    <Badge variant={visionBadgeVariant(visionStatus.state)} size="sm">
                      {visionStatus.state === "active" ? (
                        <T>Etkin</T>
                      ) : visionStatus.state === "muted" ? (
                        <T>Susturuldu</T>
                      ) : visionStatus.state === "stopped" ? (
                        <T>Kapalı</T>
                      ) : visionStatus.state === "degraded" ? (
                        <T>Kısıtlı</T>
                      ) : (
                        <T>Çevrimdışı</T>
                      )}
                    </Badge>
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <span className="text-sm font-semibold text-foreground">
                      <T>Kamera &amp; El Kontrolü (Vision v2)</T>
                    </span>
                    <span className="line-clamp-1 text-xs text-muted-foreground">
                      {visionStatusLabel}
                    </span>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => void navigate({ to: "/settings" })}
                  className="group flex flex-col justify-between gap-3 rounded-xl border border-border bg-card p-4 text-left transition-colors outline-none hover:border-primary/40 hover:bg-accent/40 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
                      <SettingsIcon className="size-4" aria-hidden />
                    </span>
                    <ArrowRightIcon
                      className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground"
                      aria-hidden
                    />
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <span className="text-sm font-semibold text-foreground">
                      <T>Ayarlar &amp; Temalar</T>
                    </span>
                    <span className="line-clamp-1 text-xs text-muted-foreground">
                      <T>Temalar, sağlayıcılar ve kısayollar</T>
                    </span>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => void navigate({ to: "/usage" })}
                  className="group flex flex-col justify-between gap-3 rounded-xl border border-border bg-card p-4 text-left transition-colors outline-none hover:border-primary/40 hover:bg-accent/40 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
                      <ChartNoAxesColumnIcon className="size-4" aria-hidden />
                    </span>
                    <ArrowRightIcon
                      className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground"
                      aria-hidden
                    />
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <span className="text-sm font-semibold text-foreground">
                      <T>Kullanım</T>
                    </span>
                    <span className="line-clamp-1 text-xs text-muted-foreground">
                      <T>Oturum ve sağlayıcı limitleri</T>
                    </span>
                  </div>
                </button>
              </div>
            </section>

            <section
              aria-label={gt("Canlı sistem telemetrisi")}
              className="grid gap-5 lg:grid-cols-12"
            >
              <div className="flex flex-col gap-4 lg:col-span-7">
                <div className="flex flex-col gap-3 rounded-2xl border border-primary/25 bg-card p-4 sm:p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <BotIcon className="size-4 text-primary" aria-hidden />
                      <h2 className="text-sm font-semibold text-foreground">
                        <T>Alt Ajan &amp; Koordinatör Akışı</T>
                      </h2>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge
                        variant={runningSubagents.length > 0 ? "default" : "secondary"}
                        size="sm"
                      >
                        <T>
                          <Var>{runningSubagents.length}</Var> aktif alt ajan
                        </T>
                      </Badge>
                      <Badge variant="outline" size="sm">
                        <T>
                          <Var>{totalBackgroundTasks}</Var> arka plan görevi
                        </T>
                      </Badge>
                    </div>
                  </div>

                  {agentStreamThreads.length > 0 ? (
                    <ul className="grid gap-2 sm:grid-cols-2">
                      {agentStreamThreads.map((agentThread) => {
                        const agentStatus = resolveSidebarThreadStatus(agentThread);
                        const agentPill = threadStatusCopy(agentStatus);
                        const kind = resolveNeuralThreadKind(agentThread);
                        const parentId = resolveParentThreadId(agentThread);
                        const parentEnvId =
                          agentThread.delegatedFrom?.environmentId ?? agentThread.environmentId;
                        const parentTitle = parentId
                          ? threadTitleByScopedKey.get(`${parentEnvId}:${parentId}`)
                          : undefined;
                        const projTitle = projectTitleByKey.get(
                          `${agentThread.environmentId}:${agentThread.projectId}`,
                        );
                        return (
                          <li key={`agent:${agentThread.environmentId}:${agentThread.id}`}>
                            <button
                              type="button"
                              onClick={() => openThread(agentThread.environmentId, agentThread.id)}
                              className="flex w-full flex-col gap-1.5 rounded-xl border border-border/80 bg-background/70 p-3 text-left transition-colors outline-none hover:border-primary/40 hover:bg-accent/40 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="truncate text-xs font-semibold text-foreground">
                                  {agentThread.title}
                                </span>
                                <Badge variant={agentPill.variant} size="sm">
                                  {resolveMsg(agentPill.label)}
                                </Badge>
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5 text-2xs text-muted-foreground">
                                <Badge variant="outline" size="sm">
                                  {kind === "subagent" ? (
                                    <T>Alt Ajan</T>
                                  ) : kind === "job" ? (
                                    <T>İş Akışı</T>
                                  ) : (
                                    <T>Koordinatör</T>
                                  )}
                                </Badge>
                                <span className="truncate font-mono">
                                  {agentThread.modelSelection.model}
                                </span>
                                {projTitle ? <span className="truncate">· {projTitle}</span> : null}
                              </div>
                              {parentTitle ? (
                                <div className="truncate text-2xs text-muted-foreground">
                                  <T>
                                    Üst koordinatör: <Var>{parentTitle}</Var>
                                  </T>
                                </div>
                              ) : null}
                              {agentThread.pendingBackgroundTasks.length > 0 ? (
                                <div className="truncate font-mono text-2xs text-primary">
                                  {agentThread.pendingBackgroundTasks[0]?.description ??
                                    agentThread.pendingBackgroundTasks[0]?.command ??
                                    agentThread.pendingBackgroundTasks[0]?.taskId}
                                </div>
                              ) : null}
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  ) : (
                    <div className="rounded-xl border border-dashed border-border/80 bg-background/40 px-4 py-4 text-xs text-muted-foreground">
                      <T>
                        Şu an çalışan alt ajan veya arka plan görevi yok. Çok ajanlı bir görev
                        başlattığınızda koordinatörler ve alt ajanlar burada canlı izlenir.
                      </T>
                    </div>
                  )}
                </div>

                <div className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-4 sm:p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <TerminalIcon className="size-4 text-primary" aria-hidden />
                      <h2 className="text-sm font-semibold text-foreground">
                        <T>Son &amp; Çalışan Oturumlar</T>
                      </h2>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Badge variant="outline" size="sm">
                        <T>
                          <Var>{selectableProjects.length}</Var> proje
                        </T>
                      </Badge>
                      <Badge
                        variant={runningThreads.length > 0 ? "default" : "secondary"}
                        size="sm"
                      >
                        <T>
                          <Var>{runningThreads.length}</Var> çalışan
                        </T>
                      </Badge>
                    </div>
                  </div>

                  {prioritizedThreads.length > 0 ? (
                    <ul className="flex flex-col divide-y divide-border/70 rounded-xl border border-border/80 bg-background/50">
                      {prioritizedThreads.map((thread) => {
                        const status = resolveSidebarThreadStatus(thread);
                        const pill = threadStatusCopy(status);
                        const nodeKind = resolveNeuralThreadKind(thread);
                        const projectTitle = projectTitleByKey.get(
                          `${thread.environmentId}:${thread.projectId}`,
                        );
                        const threadKey = scopedThreadKey(
                          scopeThreadRef(thread.environmentId, thread.id),
                        );
                        const isDeleting = pendingDeleteKeys.has(threadKey);
                        return (
                          <li
                            key={threadKey}
                            className="flex items-center justify-between gap-2 px-3 py-2.5 sm:px-3.5"
                          >
                            <button
                              type="button"
                              onClick={() => openThread(thread.environmentId, thread.id)}
                              className="flex min-w-0 flex-1 items-center justify-between gap-2 rounded-lg text-left transition-colors outline-none hover:text-primary focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                            >
                              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                                <div className="flex min-w-0 items-center gap-1.5">
                                  <span className="truncate text-sm font-medium text-foreground">
                                    {thread.title}
                                  </span>
                                  {nodeKind === "subagent" ? (
                                    <Badge variant="secondary" size="sm">
                                      <T>Alt Ajan</T>
                                    </Badge>
                                  ) : nodeKind === "job" ? (
                                    <Badge variant="secondary" size="sm">
                                      <T>İş Akışı</T>
                                    </Badge>
                                  ) : null}
                                </div>
                                <span className="flex flex-wrap items-center gap-2 truncate text-xs text-muted-foreground">
                                  {projectTitle ? (
                                    <span className="truncate">{projectTitle}</span>
                                  ) : null}
                                  {thread.branch ? (
                                    <span className="inline-flex items-center gap-0.5 truncate font-mono text-2xs">
                                      <GitBranchIcon className="size-3" aria-hidden />
                                      {thread.branch}
                                    </span>
                                  ) : null}
                                  {thread.pendingBackgroundTasks.length > 0 ? (
                                    <span className="truncate text-2xs text-primary">
                                      <T>
                                        <Var>{thread.pendingBackgroundTasks.length}</Var> alt görev
                                      </T>
                                    </span>
                                  ) : null}
                                </span>
                              </div>
                              <div className="flex shrink-0 items-center gap-1.5">
                                <Badge variant={pill.variant} size="sm">
                                  {resolveMsg(pill.label)}
                                </Badge>
                                <ChevronRightIcon
                                  className="hidden size-3.5 text-muted-foreground sm:inline"
                                  aria-hidden
                                />
                              </div>
                            </button>

                            <Button
                              size="xs"
                              variant="ghost-destructive"
                              aria-label={gt("{title} oturumunu sil", { title: thread.title })}
                              disabled={isDeleting}
                              onClick={() => void handleDeleteThread(thread)}
                            >
                              <Trash2Icon />
                              <T>Sil</T>
                            </Button>
                          </li>
                        );
                      })}
                    </ul>
                  ) : (
                    <div className="rounded-xl border border-dashed border-border/80 bg-background/40 px-4 py-6 text-center text-xs text-muted-foreground">
                      <T>Henüz açık veya çalışan oturum bulunmuyor.</T>
                    </div>
                  )}

                  <div className="flex flex-col gap-2.5 pt-1">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                        <LayersIcon className="size-3.5 text-primary" aria-hidden />
                        <span>
                          <T>Aktif Projeler &amp; Çalışma Alanları</T>
                        </span>
                      </div>
                      <Button
                        size="xs"
                        variant="ghost"
                        onClick={() => openCommandPalette({ open: "add-project" })}
                      >
                        <PlusIcon />
                        <T>Proje Ekle</T>
                      </Button>
                    </div>
                    {selectableProjects.length > 0 ? (
                      <div className="grid gap-2 sm:grid-cols-2">
                        {selectableProjects.slice(0, 6).map((project) => {
                          const pKey = projectKeyOf(project);
                          const pThreads = nonArchivedThreads.filter(
                            (thread) =>
                              thread.environmentId === project.environmentId &&
                              thread.projectId === project.id,
                          );
                          const pRunning = pThreads.filter((thread) =>
                            threadRuntimeIsActive(thread.runtime),
                          ).length;
                          const isSelected =
                            selectedProject !== null && projectKeyOf(selectedProject) === pKey;
                          return (
                            <div
                              key={pKey}
                              className={`flex flex-col gap-2 rounded-xl border p-3 transition-colors ${
                                isSelected
                                  ? "border-primary/50 bg-primary/5"
                                  : "border-border/80 bg-background/60"
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                                    <FolderGit2Icon
                                      className="size-3.5 shrink-0 text-primary"
                                      aria-hidden
                                    />
                                    <span className="truncate">{project.title}</span>
                                  </div>
                                  <div className="mt-0.5 truncate font-mono text-2xs text-muted-foreground">
                                    {project.workspaceRoot}
                                  </div>
                                </div>
                                <Badge variant={pRunning > 0 ? "default" : "outline"} size="sm">
                                  {pRunning > 0 ? (
                                    <T>
                                      <Var>{pRunning}</Var> çalışan
                                    </T>
                                  ) : (
                                    <T>
                                      <Var>{pThreads.length}</Var> oturum
                                    </T>
                                  )}
                                </Badge>
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5">
                                <Button
                                  size="xs"
                                  variant={isSelected ? "secondary" : "outline"}
                                  onClick={() =>
                                    void handleNewThread(
                                      scopeProjectRef(project.environmentId, project.id),
                                    )
                                  }
                                >
                                  <PlusIcon />
                                  <T>Yeni Oturum</T>
                                </Button>
                                <Button
                                  size="xs"
                                  variant="ghost"
                                  onClick={() => setSelectedProjectKey(pKey)}
                                >
                                  <T>Komut Hedefle</T>
                                </Button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <p className="text-xs text-muted-foreground">
                        <T>Kayıtlı proje yok.</T>
                      </p>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex flex-col gap-4 lg:col-span-5">
                <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 sm:p-5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <ServerIcon className="size-4 text-primary" aria-hidden />
                      <h2 className="text-sm font-semibold text-foreground">
                        <T>Bağlı Ortamlar</T>
                      </h2>
                    </div>
                    <Badge
                      variant={connectedEnvironmentsCount > 0 ? "success" : "outline"}
                      size="sm"
                    >
                      <T>
                        <Var>{connectedEnvironmentsCount}</Var> / <Var>{environments.length}</Var>{" "}
                        bağlı
                      </T>
                    </Badge>
                  </div>
                  {environments.length > 0 ? (
                    <ul className="flex flex-col gap-2">
                      {environments.map((environment) => {
                        const isConnected = connectedSet.has(environment.environmentId);
                        return (
                          <li
                            key={environment.environmentId}
                            className="flex items-center justify-between gap-2 rounded-lg border border-border/70 bg-background/60 px-3 py-2"
                          >
                            <div className="flex min-w-0 flex-col">
                              <span className="truncate text-xs font-medium text-foreground">
                                {environment.label}
                              </span>
                              {environment.displayUrl ? (
                                <span className="truncate font-mono text-2xs text-muted-foreground">
                                  {environment.displayUrl}
                                </span>
                              ) : null}
                            </div>
                            <Badge variant={isConnected ? "success" : "outline"} size="sm">
                              {isConnected ? <T>Bağlı</T> : <T>Çevrimdışı</T>}
                            </Badge>
                          </li>
                        );
                      })}
                    </ul>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      <T>Kayıtlı ortam bulunamadı.</T>
                    </p>
                  )}
                </div>

                <LunaxVoiceHud
                  variant="card"
                  {...(initialVoiceStatus !== undefined
                    ? { initialStatus: initialVoiceStatus }
                    : {})}
                />

                <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 sm:p-5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <ActivityIcon className="size-4 text-primary" aria-hidden />
                      <h2 className="text-sm font-semibold text-foreground">
                        <T>Vision v2 Durumu</T>
                      </h2>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Badge variant={visionBadgeVariant(visionStatus.state)} size="sm">
                        {visionStatusLabel}
                      </Badge>
                      <Button
                        size="icon-xs"
                        variant="ghost"
                        aria-label={gt("Vision durumunu yenile")}
                        disabled={visionRefreshing}
                        onClick={refreshVision}
                      >
                        <RefreshIcon size="sm" refreshing={visionRefreshing} />
                      </Button>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="rounded-lg border border-border/70 bg-background/60 px-3 py-2">
                      <div className="text-2xs text-muted-foreground">
                        <T>Kamera</T>
                      </div>
                      <div className="truncate text-xs font-medium text-foreground">
                        {visionStatus.cameraName ?? <T>Kapalı</T>}
                      </div>
                    </div>
                    <div className="rounded-lg border border-border/70 bg-background/60 px-3 py-2">
                      <div className="text-2xs text-muted-foreground">
                        <T>Kare Hızı</T>
                      </div>
                      <div className="font-mono text-xs font-medium tabular-nums text-foreground">
                        {visionStatus.fps !== null ? (
                          <T>
                            <Var>{visionStatus.fps}</Var> FPS
                          </T>
                        ) : (
                          "--"
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="grid grid-cols-1">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void navigate({ to: "/vision" })}
                    >
                      <HandIcon />
                      <T>Vision v2 Kontrol Panelini Aç</T>
                    </Button>
                  </div>
                </div>

                <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 sm:p-5">
                  <div className="flex items-center gap-2">
                    <CpuIcon className="size-4 text-primary" aria-hidden />
                    <h2 className="text-sm font-semibold text-foreground">
                      <T>Varsayılan açılış</T>
                    </h2>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      variant={homeMode === "lunax" ? "default" : "outline"}
                      onClick={() => setHomeMode("lunax")}
                    >
                      <T>Lunax Ana Ekran</T>
                    </Button>
                    <Button
                      size="sm"
                      variant={homeMode === "coding" ? "default" : "outline"}
                      onClick={() => setHomeMode("coding")}
                    >
                      <T>Doğrudan Kodlama</T>
                    </Button>
                  </div>
                </div>
              </div>
            </section>

            {primaryEnvironmentId !== null ? (
              <section className="rounded-2xl border border-border bg-card px-4 sm:px-6">
                <LunaxCloudWelcomeSection environmentId={primaryEnvironmentId} />
              </section>
            ) : null}

            <LunaxControlCenterTabs
              {...(initialControlCenterData !== undefined
                ? { initialData: initialControlCenterData }
                : {})}
            />
          </WorkspacePageContainer>
        </ScrollArea>
      </div>
    </div>
  );
}
