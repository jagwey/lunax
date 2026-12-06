import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { EnvironmentId, ProjectId, ProviderInstanceId, RunId, ThreadId } from "@t3tools/contracts";
import { GTProvider, initializeGT } from "gt-react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vite-plus/test";

import {
  buildLunaxNeuralNetwork,
  LunaxNeuralNetworkCanvas,
  type LunaxNeuralGraph,
  type LunaxNeuralNode,
  NEURAL_VIEW_HEIGHT,
  NEURAL_VIEW_WIDTH,
  planNeuralAgentThreads,
} from "./LunaxNeuralNetwork";

initializeGT({ defaultLocale: "en", locales: ["en"] });

const ENV = EnvironmentId.make("env-local");
const PROJECT = ProjectId.make("proj-1");

function runningThread(
  id: string,
  title: string,
  parentId: string | null,
  updatedAt: string,
): EnvironmentThreadShell {
  const threadId = ThreadId.make(id);
  return {
    environmentId: ENV,
    id: threadId,
    projectId: PROJECT,
    title,
    providerInstanceId: ProviderInstanceId.make("provider-1"),
    modelSelection: {
      provider: "claudeAgent",
      model: "claude-opus-5-5",
      instanceId: ProviderInstanceId.make("provider-1"),
    },
    runtimeMode: "full-access",
    interactionMode: "default",
    branch: null,
    worktreePath: null,
    lineage: {
      parentThreadId: parentId === null ? null : ThreadId.make(parentId),
      rootThreadId: threadId,
      relationshipToParent: parentId === null ? null : "subagent",
    },
    forkedFrom: null,
    linkOrigin: null,
    delegatedFrom: null,
    workflowRun: null,
    activeProviderThreadId: null,
    latestRun: null,
    runtime: {
      status: "running",
      activeRunId: RunId.make(`run-${id}`),
      providerInstanceId: ProviderInstanceId.make("provider-1"),
      providerName: "Claude",
      lastError: null,
      updatedAt,
    },
    blockedOnThreadWait: false,
    latestUserMessageAt: updatedAt,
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
    createdAt: "2026-12-06T10:00:00.000Z",
    updatedAt,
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
    issues: [],
    deletedAt: null,
    source: {} as EnvironmentThreadShell["source"],
  } as EnvironmentThreadShell;
}

/** One coordinator, three subagents and one grandchild under the first subagent. */
function subagentFixture(): EnvironmentThreadShell[] {
  return [
    runningThread("parent", "Ana koordinatör", null, "2026-12-06T12:00:00.000Z"),
    runningThread("sub-a", "UI alt ajanı", "parent", "2026-12-06T12:05:00.000Z"),
    runningThread("sub-b", "Test alt ajanı", "parent", "2026-12-06T12:04:00.000Z"),
    runningThread("sub-c", "Dokümantasyon", "parent", "2026-12-06T12:03:00.000Z"),
    runningThread("grand", "Ekran görüntüsü", "sub-a", "2026-12-06T12:06:00.000Z"),
  ];
}

const nodeId = (id: string) => `thread:env-local:${id}`;

function distance(a: LunaxNeuralNode, b: LunaxNeuralNode): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function expectCleanLayout(graph: LunaxNeuralGraph) {
  for (const node of graph.nodes) {
    expect(node.x - node.r, node.id).toBeGreaterThanOrEqual(0);
    expect(node.y - node.r, node.id).toBeGreaterThanOrEqual(0);
    expect(node.x + node.r, node.id).toBeLessThanOrEqual(NEURAL_VIEW_WIDTH);
    expect(node.y + node.r, node.id).toBeLessThanOrEqual(NEURAL_VIEW_HEIGHT);
  }
  for (let i = 0; i < graph.nodes.length; i += 1) {
    for (let j = i + 1; j < graph.nodes.length; j += 1) {
      const a = graph.nodes[i]!;
      const b = graph.nodes[j]!;
      expect(distance(a, b), `${a.id} vs ${b.id}`).toBeGreaterThan(a.r + b.r);
    }
  }
  for (const chip of graph.overflow) {
    for (const node of graph.nodes) {
      expect(
        Math.hypot(chip.x - node.x, chip.y - node.y),
        `${chip.id} vs ${node.id}`,
      ).toBeGreaterThan(chip.r + node.r);
    }
  }
}

describe("LunaxNeuralNetwork subagent satellites", () => {
  it("places subagents as satellites around their parent, inside the view and without collisions", () => {
    const graph = buildLunaxNeuralNetwork({ threads: subagentFixture() });
    const byId = new Map(graph.nodes.map((node) => [node.id, node]));
    const core = byId.get("core:lunax")!;

    const parent = byId.get(nodeId("parent"))!;
    expect(parent.kind).toBe("agent");
    expect(parent.depth).toBe(0);
    expect(parent.parentId).toBeNull();

    for (const id of ["sub-a", "sub-b", "sub-c", "grand"]) {
      const node = byId.get(nodeId(id))!;
      expect(node.kind).toBe("subagent");
      const owner = byId.get(node.parentId!)!;
      expect(distance(node, owner), id).toBeLessThan(distance(node, core));
      expect(node.r).toBeLessThan(owner.r);
    }
    expect(byId.get(nodeId("sub-a"))!.parentId).toBe(nodeId("parent"));
    expect(byId.get(nodeId("grand"))!.parentId).toBe(nodeId("sub-a"));
    expect(byId.get(nodeId("grand"))!.depth).toBe(2);
    expect(byId.get(nodeId("sub-b"))!.parentLabel).toEqual({
      kind: "raw",
      value: "Ana koordinatör",
    });

    // Parent-to-child edges carry the subagent flow, not core-to-child.
    const subagentEdges = graph.edges.filter((edge) => edge.subagent);
    expect(subagentEdges.map((edge) => [edge.fromId, edge.toId])).toEqual(
      expect.arrayContaining([
        [nodeId("parent"), nodeId("sub-a")],
        [nodeId("parent"), nodeId("sub-b")],
        [nodeId("parent"), nodeId("sub-c")],
        [nodeId("sub-a"), nodeId("grand")],
      ]),
    );
    expect(subagentEdges.every((edge) => edge.active)).toBe(true);
    expect(
      graph.edges.some((edge) => edge.fromId === "core:lunax" && edge.toId === nodeId("sub-a")),
    ).toBe(false);

    expectCleanLayout(graph);
  });

  it("counts ring agents and subagents separately", () => {
    const graph = buildLunaxNeuralNetwork({ threads: subagentFixture() });
    expect(graph.agentCount).toBe(5);
    expect(graph.rootAgentCount).toBe(1);
    expect(graph.subagentCount).toBe(4);
    expect(graph.hiddenSubagentCount).toBe(0);
    expect(graph.overflow).toHaveLength(0);
  });

  it("keeps ring agents first under the cap and shows a +N chip for hidden subagents", () => {
    const threads = [
      ...subagentFixture(),
      runningThread("other-root", "İkinci ajan", null, "2026-12-06T11:00:00.000Z"),
    ];
    const plan = planNeuralAgentThreads(threads, 3);
    expect(
      plan.entries.filter((entry) => entry.depth === 0).map((entry) => entry.thread.id),
    ).toEqual(["parent", "other-root"]);
    expect(plan.entries).toHaveLength(3);

    const graph = buildLunaxNeuralNetwork({ threads, maxAgents: 3 });
    expect(graph.rootAgentCount).toBe(2);
    expect(graph.subagentCount).toBe(1);
    expect(graph.hiddenSubagentCount).toBe(3);
    expect(graph.overflow.reduce((sum, chip) => sum + chip.count, 0)).toBe(3);
    expect(graph.overflow.every((chip) => chip.ownerId.startsWith("thread:"))).toBe(true);
    expectCleanLayout(graph);

    const html = renderToStaticMarkup(
      <GTProvider locale="en" translations={{}}>
        <LunaxNeuralNetworkCanvas graph={graph} onSelectThread={() => {}} />
      </GTProvider>,
    );
    for (const chip of graph.overflow) {
      expect(html).toContain(`data-neural-overflow="${chip.ownerId}"`);
      expect(html).toContain(`+${chip.count}`);
    }
    expect(html).toContain("data-lunax-neural-legend-subagent");
    expect(html).toContain("Alt ajan");
    expect(html).toContain('data-node-kind="subagent"');
    expect(html).toContain("data-nn-subagent-ring");
    expect(html).toContain('data-edge-kind="subagent"');
  });
});
