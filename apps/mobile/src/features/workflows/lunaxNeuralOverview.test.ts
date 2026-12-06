import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/shell";
import { resolveLocaleSelection } from "@t3tools/client-runtime/locales";
import { EnvironmentId, ProjectId, ProviderInstanceId, RunId, ThreadId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { SUPPORTED_LOCALES } from "../../i18n/locales";
import enCatalog from "../../i18n/translations/en.json";
import trCatalog from "../../i18n/translations/tr.json";
import type { PendingNewTask } from "../../state/use-pending-new-tasks";
import {
  NAVIGATION_TAB_LABELS,
  NAVIGATION_TAB_ORDER,
} from "../layout/workspace/navigation-tab-order";
import {
  buildLunaxNeuralGraph,
  LUNAX_NEURAL_MAX_LIST_ITEMS,
  LUNAX_NEURAL_MAX_TASK_NODES,
  LUNAX_NEURAL_MAX_THREAD_NODES,
} from "./lunaxNeuralOverview";

const envId = EnvironmentId.make("env-1");
const projectId = ProjectId.make("proj-1");

function makeThread(
  id: string,
  overrides: Partial<EnvironmentThreadShell> = {},
): EnvironmentThreadShell {
  return {
    environmentId: envId,
    id: ThreadId.make(id),
    projectId,
    title: `Thread ${id}`,
    providerInstanceId: ProviderInstanceId.make("provider-1"),
    modelSelection: {
      instanceId: ProviderInstanceId.make("provider-1"),
      model: "claude-opus-4-6",
      options: [],
    },
    runtimeMode: "full-access",
    interactionMode: "default",
    branch: "feat/lunax-4",
    worktreePath: null,
    lineage: {
      rootThreadId: ThreadId.make(id),
      parentThreadId: null,
      relationshipToParent: null,
    },
    forkedFrom: null,
    linkOrigin: null,
    delegatedFrom: null,
    workflowRun: null,
    activeProviderThreadId: null,
    latestRun: null,
    runtime: null,
    blockedOnThreadWait: false,
    latestUserMessageAt: "2026-04-17T10:00:00.000Z",
    hasPendingApprovals: false,
    hasPendingUserInput: false,
    pendingSubagentRequest: null,
    pendingGuestMessageCount: 0,
    hasActionableProposedPlan: false,
    pendingBackgroundTasks: [],
    providerInstanceHistory: [],
    goal: null,
    itemCount: 2,
    visibleItemCount: 2,
    createdAt: "2026-04-17T10:00:00.000Z",
    updatedAt: "2026-04-17T10:05:00.000Z",
    archivedAt: null,
    settledOverride: null,
    settledAt: null,
    unsettledAt: null,
    snoozedUntil: null,
    snoozedAt: null,
    pinnedAt: null,
    pinOrderKey: null,
    activeOrderKey: null,
    pullRequests: [],
    deletedAt: null,
    source: {} as EnvironmentThreadShell["source"],
    ...overrides,
  };
}

const projects: ReadonlyArray<EnvironmentProject> = [
  {
    environmentId: envId,
    id: projectId,
    title: "lunax-dev",
    workspaceRoot: "/workspace/lunax-dev",
    repositoryIdentity: null,
    defaultModelSelection: null,
    scripts: [],
    createdAt: "2026-04-17T09:00:00.000Z" as unknown as EnvironmentProject["createdAt"],
    updatedAt: "2026-04-17T09:00:00.000Z" as unknown as EnvironmentProject["updatedAt"],
  },
];

describe("buildLunaxNeuralGraph", () => {
  it("builds connected nodes from actual thread status, background tasks, and pending tasks", () => {
    const workingThread = makeThread("t-working", {
      title: "Neural overview task",
      runtime: {
        status: "running",
        activeRunId: RunId.make("run-1"),
        providerInstanceId: ProviderInstanceId.make("provider-1"),
        providerName: "Claude",
        lastError: null,
        updatedAt: "2026-04-17T10:06:00.000Z",
      },
      pendingBackgroundTasks: [
        {
          taskId: "bg-1",
          kind: "subagent",
          childThreadId: ThreadId.make("t-child"),
        },
      ],
    });
    const approvalThread = makeThread("t-approval", {
      title: "Confirm deployment",
      hasPendingApprovals: true,
    });
    const pendingTasks: ReadonlyArray<PendingNewTask> = [
      {
        kind: "draft",
        key: "draft-task:1",
        environmentId: envId,
        projectId,
        projectTitle: undefined,
        projectCwd: undefined,
        title: "Draft prompt",
        createdAt: "2026-04-17T10:07:00.000Z",
        draftKey: "new-task:1",
        draft: {
          text: "Draft prompt",
          attachments: [],
        },
      },
    ];

    const graph = buildLunaxNeuralGraph({
      threads: [workingThread, approvalThread],
      pendingTasks,
      projects,
    });

    expect(graph.workingCount).toBe(1);
    expect(graph.attentionCount).toBe(1);
    expect(graph.nodes.map((node) => node.kind)).toEqual([
      "core",
      "thread",
      "thread",
      "subagent",
      "pending",
    ]);
    expect(graph.edges.length).toBeGreaterThanOrEqual(4);
    expect(graph.listItems.map((item) => item.status)).toEqual(["ready", "approval", "working"]);
  });

  it("enforces thread, task, and list item limits", () => {
    const manyThreads = Array.from({ length: 16 }, (_, index) =>
      makeThread(`t-${index}`, {
        updatedAt: new Date(Date.UTC(2026, 3, 17, 10, index)).toISOString(),
        pendingBackgroundTasks: [
          {
            taskId: `bg-${index}`,
            kind: "command",
            command: `Task ${index}`,
          },
        ],
      }),
    );

    const graph = buildLunaxNeuralGraph({
      threads: manyThreads,
      pendingTasks: [],
      projects,
    });

    const threadNodes = graph.nodes.filter((node) => node.kind === "thread");
    const subagentNodes = graph.nodes.filter((node) => node.kind === "subagent");
    expect(threadNodes).toHaveLength(LUNAX_NEURAL_MAX_THREAD_NODES);
    expect(subagentNodes).toHaveLength(LUNAX_NEURAL_MAX_TASK_NODES);
    expect(graph.listItems).toHaveLength(LUNAX_NEURAL_MAX_LIST_ITEMS);
  });

  it("exposes the Lunax tab in main navigation alongside existing Threads and translates Delete to Turkish Sil", () => {
    expect(NAVIGATION_TAB_ORDER).toContain("threads");
    expect(NAVIGATION_TAB_ORDER).toContain("workflows");
    expect(NAVIGATION_TAB_LABELS.workflows).toBeTruthy();

    expect(SUPPORTED_LOCALES).toContain("tr");
    const trSelection = resolveLocaleSelection("tr", ["tr-TR"], SUPPORTED_LOCALES, "en");
    expect(trSelection.catalogLocale).toBe("tr");

    const enRecord = enCatalog as unknown as Record<string, unknown>;
    const trRecord = trCatalog as unknown as Record<string, unknown>;
    const deleteKeys = Object.keys(enRecord).filter((key) => enRecord[key] === "Delete");
    expect(deleteKeys.length).toBeGreaterThan(0);
    for (const key of deleteKeys) {
      expect(trRecord[key]).toBe("Sil");
    }
  });
});
