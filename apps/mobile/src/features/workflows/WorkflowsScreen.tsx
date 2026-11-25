import {
  defaultWorkflowListTab,
  groupWorkflowRuns,
  listedWorkflowRuns,
  workflowChip,
  workflowRunLists,
  workflowRunNow,
  workflowRunState,
  type WorkflowListTab,
  type WorkflowRunNode,
  type WorkflowRunTone,
} from "@t3tools/client-runtime/workflows";
import type { EnvironmentId, WorkflowRunsSnapshot } from "@t3tools/contracts";
import { useAtomValue } from "@effect/atom-react";
import * as Option from "effect/Option";
import { AsyncResult } from "effect/reactivity";
import { useNavigation } from "@react-navigation/native";
import { msg, T, useGT, useMessages } from "gt-react-native";
import { useEffect, useState } from "react";
import { Pressable, View } from "react-native";
import Svg, { Circle, Line } from "react-native-svg";

import { RelativeTime } from "../../components/RelativeTime";
import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText as Text } from "../../components/ui/AppText";
import { ScreenScrollView } from "../../components/ui/ScreenScrollView";
import { SegmentedControl } from "../../components/ui/SegmentedControl";
import { useReduceMotionEnabled } from "../../lib/appState";
import { cn } from "../../lib/cn";
import { useEnvironments } from "../../state/environments";
import { environmentProjects } from "../../state/projects";
import { formatEnvironmentQueryError } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { steadyNavigationThreadShellsAtom } from "../../state/threads";
import { useLaunchingThreads, usePendingNewTasks } from "../../state/use-pending-new-tasks";
import { usePendingTaskListActions } from "../home/usePendingTaskListActions";
import { useThreadListActions } from "../home/useThreadListActions";
import { useAdaptiveWorkspaceLayout } from "../layout/adaptive-workspace-context";
import { useSelectWorkspaceDetail } from "../layout/workspace/useSelectWorkspaceDetail";
import { useSelectWorkspaceTab } from "../layout/workspace/useSelectWorkspaceTab";
import { useAppearancePreferences } from "../settings/appearance/AppearancePreferencesProvider";
import { SettingsScreen } from "../settings/components/SettingsScreen";
import { openSettings } from "../settings/settings-navigation";
import { PullRequestGlyph } from "../pull-requests/pullRequestGlyphs";
import type { ThreadListV2Status } from "../threads/threadListV2";
import {
  buildLunaxNeuralGraph,
  LUNAX_NEURAL_CANVAS_HEIGHT,
  LUNAX_NEURAL_CANVAS_WIDTH,
  type LunaxNeuralGraph,
  type LunaxNeuralListItem,
  type LunaxNeuralNode,
  type LunaxNeuralTone,
} from "./lunaxNeuralOverview";

const TABS = [
  {
    value: "needs-you",
    label: msg("Needs you", { $context: "tab, workflow runs waiting on the user" }),
  },
  { value: "running", label: msg("Running", { $context: "tab, workflow runs under way" }) },
  { value: "all", label: msg("All", { $context: "tab, all workflow runs" }) },
] as const satisfies ReadonlyArray<{ readonly value: WorkflowListTab; readonly label: string }>;

const NOTHING: Record<WorkflowListTab, string> = {
  "needs-you": msg("Nothing waits on you."),
  running: msg("Nothing is running."),
  all: msg("No runs yet."),
};

export const WORKFLOW_TONE_CLASS: Record<WorkflowRunTone, string> = {
  input: "text-warning-foreground",
  failed: "text-danger-foreground",
  working: "text-primary",
  quiet: "text-foreground-muted",
  done: "text-foreground-muted",
};

const CHIP_CLASS = [
  "bg-primary/15 text-primary",
  "bg-warning/20 text-warning-foreground",
  "bg-danger/15 text-danger-foreground",
  "bg-subtle-strong text-foreground-secondary",
  "bg-foreground/10 text-foreground",
] as const;

export function WorkflowChip(props: { readonly name: string }) {
  const chip = workflowChip(props.name);
  const [surface, text] = (CHIP_CLASS[chip.tone % CHIP_CLASS.length] ?? CHIP_CLASS[0]).split(" ");
  return (
    <View className={cn("h-5 w-6 items-center justify-center rounded-md", surface)}>
      <Text className={cn("font-t3-bold text-3xs", text)}>{chip.letters}</Text>
    </View>
  );
}

const STATUS_LABELS: Record<ThreadListV2Status, string> = {
  approval: msg("Approval", { $context: "compact thread row status" }),
  input: msg("Question", { $context: "compact thread row status" }),
  request: msg("Request", { $context: "compact thread row status, guest message waiting" }),
  working: msg("Working", { $context: "compact thread row status" }),
  waiting: msg("Waiting", { $context: "compact thread row status" }),
  failed: msg("Failed", { $context: "compact thread row status" }),
  limited: msg("Limit reached", { $context: "compact thread row status" }),
  ready: msg("Ready", { $context: "compact thread row status" }),
};

const TONE_BADGE_CLASS: Record<LunaxNeuralTone, string> = {
  active: "bg-primary/15 text-primary",
  attention: "bg-warning/20 text-warning-foreground",
  danger: "bg-danger/15 text-danger-foreground",
  ready: "bg-subtle text-foreground-muted",
};

function resolveToneStroke(
  tone: LunaxNeuralTone,
  variables: Readonly<Record<string, string>>,
): string {
  switch (tone) {
    case "active":
      return variables["--color-primary"] ?? "#60a5fa";
    case "attention":
      return variables["--color-warning-foreground"] ?? "#fbbf24";
    case "danger":
      return variables["--color-danger-foreground"] ?? "#f87171";
    case "ready":
      return variables["--color-foreground-muted"] ?? "#94a3b8";
  }
}

function LunaxNeuralCanvas(props: {
  readonly graph: LunaxNeuralGraph;
  readonly reduceMotion: boolean;
  readonly onPressNode: (node: LunaxNeuralNode) => void;
}) {
  const { themeVariables } = useAppearancePreferences();
  const [pulsePhase, setPulsePhase] = useState(0);
  const shouldAnimate = !props.reduceMotion && props.graph.activeNodeCount > 0;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- discrete neural pulse tick for active agent nodes when reduced motion is off
  useEffect(() => {
    if (!shouldAnimate) return;
    const timer = setInterval(() => {
      setPulsePhase((previous) => (previous + 1) % 3);
    }, 900);
    return () => clearInterval(timer);
  }, [shouldAnimate]);

  const borderStroke = themeVariables["--color-border"] ?? "#334155";
  const cardFill = themeVariables["--color-card"] ?? "#0f172a";
  const primaryColor = themeVariables["--color-primary"] ?? "#60a5fa";
  const pulseRadiusOffset = shouldAnimate ? (pulsePhase === 1 ? 5 : pulsePhase === 2 ? 3 : 1) : 0;

  return (
    <View className="overflow-hidden rounded-2xl border border-border bg-grouped-card">
      <View className="flex-row items-center justify-between border-b border-border-subtle px-4 py-2.5">
        <View className="flex-row items-center gap-2">
          <SymbolView
            name="point.3.connected.trianglepath.dotted"
            size={16}
            tintColorClassName="accent-primary"
          />
          <Text className="font-t3-semibold text-sm text-foreground">
            <T>Lunax</T>
          </Text>
        </View>
        <View className="flex-row items-center gap-3">
          <View className="flex-row items-center gap-1.5">
            <View className="h-2 w-2 rounded-full bg-primary" />
            <Text className="font-t3-medium text-xs text-foreground-muted">
              {props.graph.workingCount}
            </Text>
          </View>
          {props.graph.attentionCount > 0 ? (
            <View className="flex-row items-center gap-1.5">
              <View className="h-2 w-2 rounded-full bg-warning" />
              <Text className="font-t3-medium text-xs text-warning-foreground">
                {props.graph.attentionCount}
              </Text>
            </View>
          ) : null}
          <Text className="text-xs text-foreground-muted">{props.graph.totalThreadCount}</Text>
        </View>
      </View>

      <View
        className="relative w-full items-center justify-center"
        style={{ height: LUNAX_NEURAL_CANVAS_HEIGHT }}
      >
        <Svg
          width={LUNAX_NEURAL_CANVAS_WIDTH}
          height={LUNAX_NEURAL_CANVAS_HEIGHT}
          viewBox={`0 0 ${LUNAX_NEURAL_CANVAS_WIDTH} ${LUNAX_NEURAL_CANVAS_HEIGHT}`}
        >
          <Circle
            cx={LUNAX_NEURAL_CANVAS_WIDTH / 2}
            cy={LUNAX_NEURAL_CANVAS_HEIGHT / 2}
            r={74}
            stroke={borderStroke}
            strokeWidth={1}
            strokeDasharray="3 5"
            fill="none"
            opacity={0.45}
          />
          <Circle
            cx={LUNAX_NEURAL_CANVAS_WIDTH / 2}
            cy={LUNAX_NEURAL_CANVAS_HEIGHT / 2}
            r={126}
            stroke={borderStroke}
            strokeWidth={1}
            strokeDasharray="2 6"
            fill="none"
            opacity={0.3}
          />
          {props.graph.edges.map((edge) => {
            const stroke = edge.active
              ? resolveToneStroke(edge.tone, themeVariables)
              : borderStroke;
            return (
              <Line
                key={edge.id}
                x1={edge.x1}
                y1={edge.y1}
                x2={edge.x2}
                y2={edge.y2}
                stroke={stroke}
                strokeWidth={edge.active ? 2 : 1.25}
                strokeDasharray={edge.active && shouldAnimate ? "5 3" : undefined}
                opacity={edge.active ? 0.85 : 0.45}
              />
            );
          })}
          {props.graph.nodes.map((node) => {
            const stroke =
              node.kind === "core"
                ? primaryColor
                : resolveToneStroke(node.tone, themeVariables);
            return (
              <Circle
                key={`halo:${node.id}`}
                cx={node.x}
                cy={node.y}
                r={node.radius + (node.active ? 4 + pulseRadiusOffset : 2)}
                fill={stroke}
                opacity={node.active ? (shouldAnimate && pulsePhase === 1 ? 0.28 : 0.18) : 0.08}
              />
            );
          })}
          {props.graph.nodes.map((node) => {
            const stroke =
              node.kind === "core"
                ? primaryColor
                : resolveToneStroke(node.tone, themeVariables);
            return (
              <Circle
                key={node.id}
                cx={node.x}
                cy={node.y}
                r={node.radius}
                fill={node.active || node.kind === "core" ? stroke : cardFill}
                stroke={stroke}
                strokeWidth={node.kind === "core" ? 2.5 : 2}
              />
            );
          })}
        </Svg>

        <View
          pointerEvents="box-none"
          style={{
            width: LUNAX_NEURAL_CANVAS_WIDTH,
            height: LUNAX_NEURAL_CANVAS_HEIGHT,
            position: "absolute",
          }}
        >
          {props.graph.nodes.map((node) => {
            const touchSize = Math.max(36, node.radius * 2 + 12);
            return (
              <Pressable
                key={`hit:${node.id}`}
                accessibilityRole="button"
                accessibilityLabel={node.label}
                onPress={() => props.onPressNode(node)}
                style={{
                  position: "absolute",
                  left: node.x - touchSize / 2,
                  top: node.y - touchSize / 2,
                  width: touchSize,
                  height: touchSize,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                {node.kind === "core" ? (
                  <SymbolView
                    name="brain"
                    size={14}
                    tintColorClassName="accent-primary-foreground"
                  />
                ) : null}
              </Pressable>
            );
          })}
        </View>
      </View>
    </View>
  );
}

function QuickRoutesBar(props: {
  readonly onNewTask: () => void;
  readonly onOpenThreads: () => void;
  readonly onOpenPullRequests: () => void;
  readonly onOpenIssues: () => void;
  readonly onOpenUsage: () => void;
  readonly onOpenConnections: () => void;
}) {
  const gt = useGT();
  const actions = [
    {
      key: "new-task",
      label: gt("New task"),
      icon: "square.and.pencil" as const,
      onPress: props.onNewTask,
      primary: true,
    },
    {
      key: "threads",
      label: gt("Threads", { $context: "navigation tab, list of chat threads" }),
      icon: "bubble.left.and.bubble.right" as const,
      onPress: props.onOpenThreads,
      primary: false,
    },
    {
      key: "pullRequests",
      label: gt("Pulls", { $context: "navigation tab, pull requests" }),
      icon: PullRequestGlyph.pullRequest,
      onPress: props.onOpenPullRequests,
      primary: false,
    },
    {
      key: "issues",
      label: gt("Issues", { $context: "navigation tab, issues from an issue tracker" }),
      icon: "git.issue" as const,
      onPress: props.onOpenIssues,
      primary: false,
    },
    {
      key: "usage",
      label: gt("Usage", { $context: "navigation tab, provider usage limits" }),
      icon: "chart.bar.xaxis" as const,
      onPress: props.onOpenUsage,
      primary: false,
    },
    {
      key: "connections",
      label: gt("Environments"),
      icon: "server.rack" as const,
      onPress: props.onOpenConnections,
      primary: false,
    },
  ];

  return (
    <View className="flex-row flex-wrap gap-2">
      {actions.map((action) => (
        <Pressable
          key={action.key}
          accessibilityRole="button"
          accessibilityLabel={action.label}
          onPress={action.onPress}
          className={cn(
            "flex-row items-center gap-1.5 rounded-xl border px-3 py-2",
            action.primary
              ? "border-primary bg-primary/15 active:bg-primary/25"
              : "border-border bg-grouped-card active:bg-subtle",
          )}
        >
          <SymbolView
            name={action.icon}
            size={14}
            tintColorClassName={action.primary ? "accent-primary" : "accent-foreground-secondary"}
          />
          <Text
            className={cn(
              "font-t3-medium text-xs",
              action.primary ? "text-primary" : "text-foreground",
            )}
          >
            {action.label}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

function NeuralActivityRow(props: {
  readonly item: LunaxNeuralListItem;
  readonly onOpen: () => void;
  readonly onDelete: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const { item } = props;
  const title = item.kind === "thread" ? item.thread.title : item.pendingTask.title;
  const branch =
    item.kind === "thread"
      ? item.thread.branch
      : item.pendingTask.kind === "pending"
        ? item.pendingTask.branch
        : null;
  const statusText =
    item.kind === "pending" && item.pendingTask.kind === "draft"
      ? gt("Draft", { $context: "thread row badge for an unsent new-task draft" })
      : m(STATUS_LABELS[item.status]);
  const badgeClass = TONE_BADGE_CLASS[item.tone];
  const [badgeSurface, badgeText] = badgeClass.split(" ");
  const deleteLabel = gt("Delete", { $context: "verb, thread action" });

  return (
    <View className="flex-row items-center border-b border-border-subtle px-4 py-2.5">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${title}, ${statusText}`}
        className="min-w-0 flex-1 flex-row items-center gap-3 py-1 pr-2 active:opacity-75"
        onPress={props.onOpen}
      >
        <View
          className={cn(
            "h-2.5 w-2.5 rounded-full",
            item.tone === "active"
              ? "bg-primary"
              : item.tone === "attention"
                ? "bg-warning"
                : item.tone === "danger"
                  ? "bg-danger"
                  : item.kind === "thread" && item.unseenDone
                    ? "bg-primary"
                    : "bg-foreground-muted/40",
          )}
        />
        <View className="min-w-0 flex-1 gap-0.5">
          <View className="flex-row items-center gap-2">
            <Text className="min-w-0 flex-1 font-t3-medium text-sm text-foreground" numberOfLines={1}>
              {title}
            </Text>
            <View className={cn("rounded-md px-1.5 py-0.5", badgeSurface)}>
              <Text className={cn("font-t3-medium text-2xs", badgeText)}>{statusText}</Text>
            </View>
          </View>
          <View className="flex-row items-center gap-2">
            {item.projectTitle ? (
              <Text className="text-xs text-foreground-muted" numberOfLines={1}>
                {item.projectTitle}
              </Text>
            ) : null}
            {branch ? (
              <Text className="min-w-0 flex-1 text-xs text-foreground-muted" numberOfLines={1}>
                {branch}
              </Text>
            ) : null}
            {item.kind === "thread" && item.backgroundTaskCount > 0 ? (
              <Text className="font-t3-medium text-xs text-primary">
                +{item.backgroundTaskCount}
              </Text>
            ) : null}
            <Text className="text-xs text-foreground-muted">
              <RelativeTime
                timestamp={
                  item.kind === "thread" ? item.thread.updatedAt : item.pendingTask.createdAt
                }
              />
            </Text>
          </View>
        </View>
      </Pressable>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={gt("Delete {title}", { title })}
        onPress={props.onDelete}
        hitSlop={8}
        className="flex-row items-center gap-1 rounded-lg bg-danger/10 px-2.5 py-1.5 active:bg-danger/20"
      >
        <SymbolView name="trash" size={13} tintColorClassName="accent-danger-foreground" />
        <Text className="font-t3-medium text-xs text-danger-foreground">{deleteLabel}</Text>
      </Pressable>
    </View>
  );
}

function RunRow(props: { readonly node: WorkflowRunNode; readonly onOpen: () => void }) {
  const { run } = props.node;
  const m = useMessages();
  const state = workflowRunState(props.node, m);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${run.title}, ${state.word}`}
      className="gap-1 border-b border-border-subtle px-4 py-3 active:bg-subtle"
      onPress={props.onOpen}
    >
      <View className="flex-row items-center gap-2">
        <WorkflowChip name={run.workflow} />
        <Text className="min-w-0 flex-1 text-xs text-foreground-muted" numberOfLines={1}>
          {run.workflow}
        </Text>
        <Text className={cn("font-t3-medium text-xs", WORKFLOW_TONE_CLASS[state.tone])}>
          {state.word}
        </Text>
      </View>
      <Text className="font-t3-medium text-sm text-foreground" numberOfLines={1}>
        {run.title}
      </Text>
      <View className="flex-row items-center gap-2">
        <Text className="min-w-0 flex-1 text-xs text-foreground-muted" numberOfLines={1}>
          {workflowRunNow(props.node, m)}
        </Text>
        <Text className="text-xs text-foreground-muted">
          <RelativeTime timestamp={run.updatedAt} />
        </Text>
      </View>
    </Pressable>
  );
}

function EnvironmentRuns(props: {
  readonly environmentId: EnvironmentId;
  readonly label: string | null;
  readonly snapshot: WorkflowRunsSnapshot;
  readonly tab: WorkflowListTab;
}) {
  const navigation = useNavigation();
  const gt = useGT();
  const m = useMessages();
  const [showSkipped, setShowSkipped] = useState(false);
  const { snapshot, tab } = props;
  const visible = listedWorkflowRuns(snapshot.runs, showSkipped);
  const listed = workflowRunLists(
    groupWorkflowRuns(snapshot.workflows, visible.runs, snapshot.questions),
  )[tab];
  return (
    <View>
      {props.label === null ? null : (
        <Text className="px-4 pb-1 pt-3 font-t3-medium text-xs text-foreground-muted">
          {props.label}
        </Text>
      )}
      {listed.length === 0 ? (
        <Text className="px-4 py-6 text-center text-sm text-foreground-muted">
          {m(NOTHING[tab])}
        </Text>
      ) : (
        listed.map((node) => (
          <RunRow
            key={node.run.runId}
            node={node}
            onOpen={() =>
              navigation.navigate("WorkflowRun", {
                environmentId: props.environmentId,
                runId: node.run.runId,
              })
            }
          />
        ))
      )}
      {tab === "all" && visible.skipped > 0 ? (
        <Pressable
          accessibilityRole="button"
          className="items-center px-4 py-3"
          onPress={() => setShowSkipped(!showSkipped)}
        >
          <Text className="text-xs text-foreground-muted">
            {showSkipped
              ? gt("Hide skipped")
              : gt("Show {count} skipped", { count: visible.skipped })}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const TAB_ORDER: ReadonlyArray<WorkflowListTab> = ["needs-you", "running", "all"];

export function WorkflowsScreen() {
  const navigation = useNavigation();
  const { environments } = useEnvironments();
  const [tab, setTab] = useState<WorkflowListTab | null>(null);
  const gt = useGT();
  const m = useMessages();
  const reduceMotion = useReduceMotionEnabled();
  const selectDetail = useSelectWorkspaceDetail();
  const selectTab = useSelectWorkspaceTab();
  const { startNewTask } = useAdaptiveWorkspaceLayout();

  const steadyShells = useAtomValue(steadyNavigationThreadShellsAtom);
  const threads = useLaunchingThreads(steadyShells);
  const pendingTasks = usePendingNewTasks();
  const projects = useAtomValue(environmentProjects.projectsAtom);
  const { confirmDeleteThread } = useThreadListActions();
  const { openPendingTask, confirmDeletePendingTask } = usePendingTaskListActions((params) =>
    selectDetail({ name: "Thread", params }),
  );

  const graph = buildLunaxNeuralGraph({ threads, pendingTasks, projects }, m);

  const live = useAtomValue(
    serverEnvironment.workflowsLiveAcross(
      JSON.stringify(environments.map((environment) => environment.environmentId)),
    ),
  );
  const sections = environments.map((environment) => {
    const result = live.find((entry) => entry.environmentId === environment.environmentId)?.result;
    return {
      environment,
      snapshot: result === undefined ? null : Option.getOrNull(AsyncResult.value(result)),
      error: result?._tag === "Failure" ? formatEnvironmentQueryError(result.cause, m) : null,
    };
  });
  const withRuns = sections.flatMap(({ environment, snapshot }) =>
    snapshot !== null && snapshot.runs.length > 0 ? [{ environment, snapshot }] : [],
  );
  const opening =
    TAB_ORDER.find((candidate) =>
      withRuns.some(
        ({ snapshot }) =>
          defaultWorkflowListTab(
            groupWorkflowRuns(snapshot.workflows, snapshot.runs, snapshot.questions),
          ) === candidate,
      ),
    ) ?? "all";
  const shown = tab ?? opening;

  const handlePressNode = (node: LunaxNeuralNode) => {
    if (node.kind === "core") {
      startNewTask();
      return;
    }
    if (node.pendingTaskKey !== undefined) {
      const target = pendingTasks.find((task) => task.key === node.pendingTaskKey);
      if (target) openPendingTask(target);
      return;
    }
    if (node.environmentId !== undefined && node.threadId !== undefined) {
      selectDetail({
        name: "Thread",
        params: {
          environmentId: String(node.environmentId),
          threadId: String(node.threadId),
        },
      });
    }
  };

  return (
    <SettingsScreen workspaceRoot title={gt("Lunax")}>
      <ScreenScrollView contentContainerClassName="gap-4 px-4 pb-10 pt-2">
        <LunaxNeuralCanvas
          graph={graph}
          reduceMotion={reduceMotion}
          onPressNode={handlePressNode}
        />

        <QuickRoutesBar
          onNewTask={startNewTask}
          onOpenThreads={() => selectTab("threads")}
          onOpenPullRequests={() => selectTab("pullRequests")}
          onOpenIssues={() => selectTab("issues")}
          onOpenUsage={() => selectTab("usage")}
          onOpenConnections={() => openSettings(navigation, "SettingsEnvironments")}
        />

        <View className="overflow-hidden rounded-2xl border border-border bg-grouped-card">
          <View className="flex-row items-center justify-between border-b border-border-subtle px-4 py-2.5">
            <Text className="font-t3-semibold text-xs uppercase tracking-wider text-foreground-muted">
              <T>Threads</T>
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => selectTab("threads")}
              hitSlop={8}
            >
              <Text className="font-t3-medium text-xs text-primary">
                <T>All</T>
              </Text>
            </Pressable>
          </View>
          {graph.listItems.length === 0 ? (
            <View className="items-center gap-2 px-4 py-6">
              <Text className="text-center text-sm text-foreground-muted">
                <T>Nothing is running.</T>
              </Text>
            </View>
          ) : (
            graph.listItems.map((item) => (
              <NeuralActivityRow
                key={item.key}
                item={item}
                onOpen={() => {
                  if (item.kind === "pending") {
                    openPendingTask(item.pendingTask);
                  } else {
                    selectDetail({
                      name: "Thread",
                      params: {
                        environmentId: String(item.thread.environmentId),
                        threadId: String(item.thread.id),
                      },
                    });
                  }
                }}
                onDelete={() => {
                  if (item.kind === "pending") {
                    confirmDeletePendingTask(item.pendingTask);
                  } else {
                    confirmDeleteThread(item.thread);
                  }
                }}
              />
            ))
          )}
        </View>

        {withRuns.length > 0 ? (
          <View className="overflow-hidden rounded-2xl border border-border bg-grouped-card">
            <View className="px-4 pb-2 pt-3">
              <SegmentedControl
                options={TABS.map((option) => ({ ...option, label: m(option.label) }))}
                selected={shown}
                onSelect={setTab}
                role="tab"
              />
            </View>
            {withRuns.map(({ environment, snapshot }) => (
              <EnvironmentRuns
                key={environment.environmentId}
                environmentId={environment.environmentId}
                label={environments.length > 1 ? environment.label : null}
                snapshot={snapshot}
                tab={shown}
              />
            ))}
          </View>
        ) : null}
      </ScreenScrollView>
    </SettingsScreen>
  );
}
