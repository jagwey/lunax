import { presentPendingBackgroundWork } from "@t3tools/client-runtime/state/thread-execution";
import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/shell";
import { isListedThreadLineage, type EnvironmentId, type ThreadId } from "@t3tools/contracts";

import { m, type MessageResolver } from "../../i18n/messages";
import type { PendingNewTask } from "../../state/use-pending-new-tasks";
import {
  resolveThreadListV2RowStatus,
  threadHasUnseenCompletion,
  type ThreadListV2Status,
} from "../threads/threadListV2";

export const LUNAX_NEURAL_CANVAS_WIDTH = 360;
export const LUNAX_NEURAL_CANVAS_HEIGHT = 240;
export const LUNAX_NEURAL_CORE_X = 180;
export const LUNAX_NEURAL_CORE_Y = 120;
export const LUNAX_NEURAL_MAX_THREAD_NODES = 8;
export const LUNAX_NEURAL_MAX_TASK_NODES = 4;
export const LUNAX_NEURAL_MAX_LIST_ITEMS = 12;

export type LunaxNeuralNodeKind = "core" | "thread" | "subagent" | "pending";
export type LunaxNeuralTone = "active" | "attention" | "danger" | "ready";

export interface LunaxNeuralNode {
  readonly id: string;
  readonly kind: LunaxNeuralNodeKind;
  readonly label: string;
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly status: ThreadListV2Status;
  readonly tone: LunaxNeuralTone;
  readonly active: boolean;
  readonly unseenDone: boolean;
  readonly environmentId?: EnvironmentId;
  readonly threadId?: ThreadId;
  readonly pendingTaskKey?: string;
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
  readonly tone: LunaxNeuralTone;
}

export type LunaxNeuralListItem =
  | {
      readonly kind: "thread";
      readonly key: string;
      readonly thread: EnvironmentThreadShell;
      readonly status: ThreadListV2Status;
      readonly tone: LunaxNeuralTone;
      readonly active: boolean;
      readonly unseenDone: boolean;
      readonly projectTitle: string | null;
      readonly backgroundTaskCount: number;
    }
  | {
      readonly kind: "pending";
      readonly key: string;
      readonly pendingTask: PendingNewTask;
      readonly status: ThreadListV2Status;
      readonly tone: LunaxNeuralTone;
      readonly active: boolean;
      readonly projectTitle: string | null;
    };

export interface LunaxNeuralGraph {
  readonly nodes: ReadonlyArray<LunaxNeuralNode>;
  readonly edges: ReadonlyArray<LunaxNeuralEdge>;
  readonly listItems: ReadonlyArray<LunaxNeuralListItem>;
  readonly workingCount: number;
  readonly attentionCount: number;
  readonly activeNodeCount: number;
  readonly totalThreadCount: number;
  readonly pendingTaskCount: number;
}

export function resolveLunaxNeuralTone(status: ThreadListV2Status): LunaxNeuralTone {
  switch (status) {
    case "working":
    case "waiting":
      return "active";
    case "approval":
    case "input":
    case "request":
    case "limited":
      return "attention";
    case "failed":
      return "danger";
    case "ready":
      return "ready";
  }
}

export function isLunaxNeuralStatusActive(status: ThreadListV2Status): boolean {
  return (
    status === "working" ||
    status === "waiting" ||
    status === "approval" ||
    status === "input" ||
    status === "request"
  );
}

function statusPriority(status: ThreadListV2Status, unseenDone: boolean): number {
  switch (status) {
    case "approval":
    case "input":
    case "request":
      return 0;
    case "working":
      return 1;
    case "failed":
    case "limited":
      return 2;
    case "waiting":
      return 3;
    case "ready":
      return unseenDone ? 4 : 5;
  }
}

function parseMs(iso: string | null | undefined): number {
  if (!iso) return 0;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? 0 : ms;
}

function radialPoint(
  centerX: number,
  centerY: number,
  radiusX: number,
  radiusY: number,
  index: number,
  total: number,
  phaseRadians = -Math.PI / 2,
): { readonly x: number; readonly y: number } {
  const angle = phaseRadians + (index / Math.max(1, total)) * Math.PI * 2;
  return {
    x: Math.round((centerX + Math.cos(angle) * radiusX) * 10) / 10,
    y: Math.round((centerY + Math.sin(angle) * radiusY) * 10) / 10,
  };
}

export function buildLunaxNeuralGraph(
  input: {
    readonly threads: ReadonlyArray<EnvironmentThreadShell>;
    readonly pendingTasks: ReadonlyArray<PendingNewTask>;
    readonly projects: ReadonlyArray<EnvironmentProject>;
  },
  resolve: MessageResolver = m,
): LunaxNeuralGraph {
  const projectTitleByKey = new Map<string, string>();
  for (const project of input.projects) {
    projectTitleByKey.set(`${project.environmentId}:${project.id}`, project.title);
  }

  const eligibleThreads = input.threads.filter(
    (thread) =>
      thread.archivedAt === null &&
      thread.deletedAt === null &&
      isListedThreadLineage(thread.lineage),
  );

  const annotatedThreads = eligibleThreads.map((thread) => {
    const status = resolveThreadListV2RowStatus(thread);
    const unseenDone = threadHasUnseenCompletion(thread);
    const tone = resolveLunaxNeuralTone(status);
    const active = isLunaxNeuralStatusActive(status);
    const backgroundWork = presentPendingBackgroundWork(thread.pendingBackgroundTasks, resolve);
    const backgroundItems = backgroundWork?.items ?? [];
    return {
      thread,
      status,
      unseenDone,
      tone,
      active,
      backgroundItems,
      priority: statusPriority(status, unseenDone),
      updatedMs: parseMs(thread.updatedAt),
    };
  });

  const sortedThreads = [...annotatedThreads].sort(
    (left, right) =>
      left.priority - right.priority ||
      right.updatedMs - left.updatedMs ||
      left.thread.id.localeCompare(right.thread.id),
  );

  let workingCount = 0;
  let attentionCount = 0;
  for (const item of sortedThreads) {
    if (item.status === "working" || item.status === "waiting") {
      workingCount += 1;
    } else if (
      item.status === "approval" ||
      item.status === "input" ||
      item.status === "request" ||
      item.status === "failed" ||
      item.status === "limited"
    ) {
      attentionCount += 1;
    }
  }

  const coreStatus: ThreadListV2Status =
    attentionCount > 0 ? "approval" : workingCount > 0 ? "working" : "ready";
  const coreNode: LunaxNeuralNode = {
    id: "core:lunax",
    kind: "core",
    label: "Lunax",
    x: LUNAX_NEURAL_CORE_X,
    y: LUNAX_NEURAL_CORE_Y,
    radius: 20,
    status: coreStatus,
    tone: resolveLunaxNeuralTone(coreStatus),
    active: workingCount > 0 || attentionCount > 0 || input.pendingTasks.length > 0,
    unseenDone: false,
  };

  const sampledThreads = sortedThreads.slice(0, LUNAX_NEURAL_MAX_THREAD_NODES);
  const threadNodes: LunaxNeuralNode[] = sampledThreads.map((entry, index) => {
    const point = radialPoint(
      LUNAX_NEURAL_CORE_X,
      LUNAX_NEURAL_CORE_Y,
      88,
      58,
      index,
      sampledThreads.length,
    );
    return {
      id: `thread:${entry.thread.environmentId}:${entry.thread.id}`,
      kind: "thread",
      label: entry.thread.title,
      x: point.x,
      y: point.y,
      radius: entry.active ? 14 : 11,
      status: entry.status,
      tone: entry.tone,
      active: entry.active,
      unseenDone: entry.unseenDone,
      environmentId: entry.thread.environmentId,
      threadId: entry.thread.id,
    };
  });

  const taskCandidates: Array<{
    readonly id: string;
    readonly kind: "subagent" | "pending";
    readonly label: string;
    readonly parentNodeId: string;
    readonly status: ThreadListV2Status;
    readonly tone: LunaxNeuralTone;
    readonly active: boolean;
    readonly environmentId: EnvironmentId;
    readonly threadId?: ThreadId;
    readonly pendingTaskKey?: string;
  }> = [];

  for (const entry of sampledThreads) {
    const parentNodeId = `thread:${entry.thread.environmentId}:${entry.thread.id}`;
    for (const bg of entry.backgroundItems) {
      if (taskCandidates.length >= LUNAX_NEURAL_MAX_TASK_NODES) break;
      taskCandidates.push({
        id: `subagent:${entry.thread.environmentId}:${entry.thread.id}:${bg.taskId}`,
        kind: "subagent",
        label: bg.label,
        parentNodeId,
        status: "working",
        tone: "active",
        active: true,
        environmentId: entry.thread.environmentId,
        threadId: bg.childThreadId ?? entry.thread.id,
      });
    }
    if (taskCandidates.length >= LUNAX_NEURAL_MAX_TASK_NODES) break;
  }

  for (const pendingTask of input.pendingTasks) {
    if (taskCandidates.length >= LUNAX_NEURAL_MAX_TASK_NODES) break;
    const matchingThread = sampledThreads.find(
      (entry) =>
        entry.thread.environmentId === pendingTask.environmentId &&
        entry.thread.projectId === pendingTask.projectId,
    );
    const parentNodeId = matchingThread
      ? `thread:${matchingThread.thread.environmentId}:${matchingThread.thread.id}`
      : coreNode.id;
    const status: ThreadListV2Status = pendingTask.kind === "pending" ? "waiting" : "ready";
    taskCandidates.push({
      id: `pending:${pendingTask.key}`,
      kind: "pending",
      label: pendingTask.title,
      parentNodeId,
      status,
      tone: resolveLunaxNeuralTone(status),
      active: pendingTask.kind === "pending",
      environmentId: pendingTask.environmentId,
      pendingTaskKey: pendingTask.key,
    });
  }

  const outerNodes: LunaxNeuralNode[] = taskCandidates.map((task, index) => {
    const point = radialPoint(
      LUNAX_NEURAL_CORE_X,
      LUNAX_NEURAL_CORE_Y,
      144,
      92,
      index,
      taskCandidates.length,
      -Math.PI / 3,
    );
    return {
      id: task.id,
      kind: task.kind,
      label: task.label,
      x: point.x,
      y: point.y,
      radius: 9,
      status: task.status,
      tone: task.tone,
      active: task.active,
      unseenDone: false,
      environmentId: task.environmentId,
      ...(task.threadId === undefined ? {} : { threadId: task.threadId }),
      ...(task.pendingTaskKey === undefined ? {} : { pendingTaskKey: task.pendingTaskKey }),
    };
  });

  const nodes: LunaxNeuralNode[] = [coreNode, ...threadNodes, ...outerNodes];
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const edges: LunaxNeuralEdge[] = [];

  for (const threadNode of threadNodes) {
    edges.push({
      id: `edge:${coreNode.id}->${threadNode.id}`,
      fromId: coreNode.id,
      toId: threadNode.id,
      x1: coreNode.x,
      y1: coreNode.y,
      x2: threadNode.x,
      y2: threadNode.y,
      active: threadNode.active,
      tone: threadNode.tone,
    });
  }

  for (let i = 0; i < sampledThreads.length; i += 1) {
    const current = sampledThreads[i]!;
    const currentNode = threadNodes[i]!;
    for (let j = i + 1; j < sampledThreads.length; j += 1) {
      const other = sampledThreads[j]!;
      const otherNode = threadNodes[j]!;
      const sharesLineage =
        current.thread.lineage.parentThreadId === other.thread.id ||
        other.thread.lineage.parentThreadId === current.thread.id ||
        current.thread.delegatedFrom?.threadId === other.thread.id ||
        other.thread.delegatedFrom?.threadId === current.thread.id;
      const sharesProject =
        current.thread.environmentId === other.thread.environmentId &&
        current.thread.projectId === other.thread.projectId &&
        j === i + 1;
      if (!sharesLineage && !sharesProject) continue;
      edges.push({
        id: `edge:${currentNode.id}<->${otherNode.id}`,
        fromId: currentNode.id,
        toId: otherNode.id,
        x1: currentNode.x,
        y1: currentNode.y,
        x2: otherNode.x,
        y2: otherNode.y,
        active: currentNode.active || otherNode.active,
        tone: currentNode.active ? currentNode.tone : otherNode.tone,
      });
    }
  }

  for (let i = 0; i < taskCandidates.length; i += 1) {
    const candidate = taskCandidates[i]!;
    const outerNode = outerNodes[i]!;
    const parent = nodeById.get(candidate.parentNodeId) ?? coreNode;
    edges.push({
      id: `edge:${parent.id}->${outerNode.id}`,
      fromId: parent.id,
      toId: outerNode.id,
      x1: parent.x,
      y1: parent.y,
      x2: outerNode.x,
      y2: outerNode.y,
      active: outerNode.active,
      tone: outerNode.tone,
    });
  }

  const listItems: LunaxNeuralListItem[] = [];
  for (const pendingTask of input.pendingTasks) {
    if (listItems.length >= LUNAX_NEURAL_MAX_LIST_ITEMS) break;
    const status: ThreadListV2Status = pendingTask.kind === "pending" ? "waiting" : "ready";
    const projectTitle =
      pendingTask.projectTitle ??
      projectTitleByKey.get(`${pendingTask.environmentId}:${pendingTask.projectId}`) ??
      null;
    listItems.push({
      kind: "pending",
      key: pendingTask.key,
      pendingTask,
      status,
      tone: resolveLunaxNeuralTone(status),
      active: pendingTask.kind === "pending",
      projectTitle,
    });
  }

  for (const entry of sortedThreads) {
    if (listItems.length >= LUNAX_NEURAL_MAX_LIST_ITEMS) break;
    const projectTitle =
      projectTitleByKey.get(`${entry.thread.environmentId}:${entry.thread.projectId}`) ?? null;
    listItems.push({
      kind: "thread",
      key: `thread:${entry.thread.environmentId}:${entry.thread.id}`,
      thread: entry.thread,
      status: entry.status,
      tone: entry.tone,
      active: entry.active,
      unseenDone: entry.unseenDone,
      projectTitle,
      backgroundTaskCount: entry.backgroundItems.length,
    });
  }

  const activeNodeCount = nodes.filter((node) => node.kind !== "core" && node.active).length;

  return {
    nodes,
    edges,
    listItems,
    workingCount,
    attentionCount,
    activeNodeCount,
    totalThreadCount: sortedThreads.length,
    pendingTaskCount: input.pendingTasks.length,
  };
}
