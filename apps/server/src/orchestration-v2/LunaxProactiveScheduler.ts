// @effect-diagnostics nodeBuiltinImport:off -- Atomic local JSON persistence & host disk statfs check.
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";

import { ServerConfig } from "../config.ts";
import { Scheduler } from "../scheduling/Scheduler.ts";
import { resolveLunaxHomeDir } from "./LunaxBrain.ts";
import { LunaxEventBus } from "./LunaxEventBus.ts";

const ROUTINE_KINDS = ["daily_briefing", "disk_watchdog", "repo_status", "custom_prompt"] as const;
export type LunaxRoutineKind = (typeof ROUTINE_KINDS)[number];
export const LunaxRoutineKindSchema = Schema.Literals(ROUTINE_KINDS);

const ROUTINE_TRIGGER_EVENTS = [
  "window_focused",
  "idle_changed",
  "presence_arrived",
  "presence_absent",
  "rfid_tapped",
  "power_changed",
] as const;
export type LunaxRoutineTriggerEvent = (typeof ROUTINE_TRIGGER_EVENTS)[number];
export const LunaxRoutineTriggerEventSchema = Schema.Literals(ROUTINE_TRIGGER_EVENTS);

export const APPROVAL_DECISIONS = ["approved", "rejected"] as const;
export type LunaxApprovalDecision = (typeof APPROVAL_DECISIONS)[number];
export const LunaxApprovalDecisionSchema = Schema.Literals(APPROVAL_DECISIONS);

export interface LunaxRoutineDefinition {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly kind: LunaxRoutineKind;
  readonly intervalMinutes: number;
  readonly enabled: boolean;
  readonly requiresApproval: boolean;
  readonly builtin: boolean;
  readonly targetPath?: string | undefined;
  readonly prompt?: string | undefined;
  readonly triggerEvent?: LunaxRoutineTriggerEvent | undefined;
  readonly triggerMatch?: string | undefined;
  readonly lastRunAt: string | null;
  readonly nextRunAt: string | null;
  readonly lastStatus: "idle" | "ok" | "warning" | "error" | "awaiting_approval";
  readonly lastSummary: string | null;
}

export interface LunaxRoutineRunRecord {
  readonly id: string;
  readonly routineId: string;
  readonly routineName: string;
  readonly triggeredBy: "schedule" | "manual" | "event";
  readonly startedAt: string;
  readonly completedAt: string;
  readonly status: "ok" | "warning" | "error" | "awaiting_approval";
  readonly summary: string;
  readonly approvalId: string | null;
}

export interface LunaxPendingApprovalAction {
  readonly routineId: string;
  readonly kind: LunaxRoutineKind;
  readonly prompt?: string | undefined;
  readonly targetPath?: string | undefined;
  readonly actionKind?: string | undefined;
}

export interface LunaxRoutineApproval {
  readonly id: string;
  readonly routineId: string;
  readonly routineName: string;
  readonly title: string;
  readonly summary: string;
  readonly actionKind: string;
  readonly pendingAction?: LunaxPendingApprovalAction | undefined;
  readonly status: "pending" | "approved" | "rejected";
  readonly createdAt: string;
  readonly decidedAt: string | null;
  readonly decisionNote: string | null;
  readonly executionStatus?: "ok" | "warning" | "error" | undefined;
  readonly executionSummary?: string | undefined;
}

export interface LunaxProactiveStateSnapshot {
  readonly routines: ReadonlyArray<LunaxRoutineDefinition>;
  readonly runs: ReadonlyArray<LunaxRoutineRunRecord>;
  readonly approvals: ReadonlyArray<LunaxRoutineApproval>;
  readonly pendingApprovalsCount: number;
  readonly storePath: string;
}

export interface LunaxRoutineUpsertInput {
  readonly id?: string | undefined;
  readonly name: string;
  readonly description?: string | undefined;
  readonly kind?: LunaxRoutineKind | undefined;
  readonly intervalMinutes?: number | undefined;
  readonly enabled?: boolean | undefined;
  readonly requiresApproval?: boolean | undefined;
  readonly targetPath?: string | undefined;
  readonly prompt?: string | undefined;
  readonly triggerEvent?: LunaxRoutineTriggerEvent | undefined;
  readonly triggerMatch?: string | undefined;
}

export interface LunaxRoutineExecutionResult {
  readonly status: "ok" | "warning" | "error" | "awaiting_approval";
  readonly summary: string;
  readonly approvalProposal?: {
    readonly title: string;
    readonly summary: string;
    readonly actionKind: string;
    readonly pendingAction?: LunaxPendingApprovalAction | undefined;
  };
}

export interface LunaxPromptExecutionRequest {
  readonly routineId: string;
  readonly routineName: string;
  readonly kind: LunaxRoutineKind;
  readonly prompt: string;
  readonly targetPath?: string | undefined;
  readonly triggeredBy: "schedule" | "manual" | "event" | "approval";
  readonly eventSummary?: string | undefined;
}

export interface LunaxPromptExecutionResult {
  readonly status: "ok" | "warning" | "error";
  readonly summary: string;
}

export type LunaxPromptExecutor = (
  request: LunaxPromptExecutionRequest,
) => Effect.Effect<LunaxPromptExecutionResult>;

export type LunaxRoutineExecutor = (
  routine: LunaxRoutineDefinition,
) => Effect.Effect<LunaxRoutineExecutionResult>;

export class LunaxProactiveError extends Schema.TaggedError<LunaxProactiveError>()(
  "LunaxProactiveError",
  {
    operation: Schema.String,
    detail: Schema.String,
  },
) {
  override get message(): string {
    return `${this.operation}: ${this.detail}`;
  }
}

export interface LunaxProactiveSchedulerShape {
  readonly getSnapshot: Effect.Effect<LunaxProactiveStateSnapshot>;
  readonly upsertRoutine: (
    input: LunaxRoutineUpsertInput,
  ) => Effect.Effect<LunaxRoutineDefinition, LunaxProactiveError>;
  readonly toggleRoutine: (
    id: string,
    enabled?: boolean,
  ) => Effect.Effect<LunaxRoutineDefinition, LunaxProactiveError>;
  readonly deleteRoutine: (id: string) => Effect.Effect<boolean, LunaxProactiveError>;
  readonly runRoutineNow: (
    id: string,
    triggeredBy?: "schedule" | "manual" | "event",
    eventSummary?: string,
  ) => Effect.Effect<
    {
      readonly routine: LunaxRoutineDefinition;
      readonly run: LunaxRoutineRunRecord;
      readonly approval: LunaxRoutineApproval | null;
    },
    LunaxProactiveError
  >;
  readonly dispatchEvent: (
    eventType: string,
    summary?: string,
  ) => Effect.Effect<ReadonlyArray<LunaxRoutineRunRecord>>;
  readonly listApprovals: Effect.Effect<ReadonlyArray<LunaxRoutineApproval>>;
  readonly decideApproval: (
    id: string,
    decision: LunaxApprovalDecision,
    note?: string,
  ) => Effect.Effect<LunaxRoutineApproval, LunaxProactiveError>;
  readonly runDueRoutines: Effect.Effect<ReadonlyArray<LunaxRoutineRunRecord>>;
  readonly setPromptExecutor: (executor: LunaxPromptExecutor) => Effect.Effect<void>;
}

export class LunaxProactiveScheduler extends Context.Service<
  LunaxProactiveScheduler,
  LunaxProactiveSchedulerShape
>()("t3/orchestration-v2/LunaxProactiveScheduler") {}

interface PersistedState {
  readonly version: 1;
  readonly routines: ReadonlyArray<LunaxRoutineDefinition>;
  readonly runs: ReadonlyArray<LunaxRoutineRunRecord>;
  readonly approvals: ReadonlyArray<LunaxRoutineApproval>;
}

const MAX_RUN_HISTORY = 100;
const MAX_APPROVALS = 100;

const computeNextRunIso = (fromMs: number, intervalMinutes: number): string =>
  DateTime.formatIso(DateTime.makeUnsafe(fromMs + Math.max(1, intervalMinutes) * 60_000));

const makeDefaultRoutines = (nowMs: number): ReadonlyArray<LunaxRoutineDefinition> => [
  {
    id: "routine_daily_briefing",
    name: "Daily System Briefing",
    description: "Summarizes host health, uptime, and pending Lunax approvals each day.",
    kind: "daily_briefing",
    intervalMinutes: 1_440,
    enabled: true,
    requiresApproval: false,
    builtin: true,
    lastRunAt: null,
    nextRunAt: computeNextRunIso(nowMs, 1_440),
    lastStatus: "idle",
    lastSummary: null,
  },
  {
    id: "routine_disk_watchdog",
    name: "Disk & Service Watchdog",
    description: "Monitors free disk space and memory pressure on the Lunax host.",
    kind: "disk_watchdog",
    intervalMinutes: 60,
    enabled: true,
    requiresApproval: false,
    builtin: true,
    lastRunAt: null,
    nextRunAt: computeNextRunIso(nowMs, 60),
    lastStatus: "idle",
    lastSummary: null,
  },
  {
    id: "routine_repo_ci_check",
    name: "Workspace Repo Check",
    description: "Inspects workspace cleanliness and queues approval before automated cleanup.",
    kind: "repo_status",
    intervalMinutes: 120,
    enabled: false,
    requiresApproval: true,
    builtin: true,
    lastRunAt: null,
    nextRunAt: null,
    lastStatus: "idle",
    lastSummary: null,
  },
];

const loadPersistedState = (storePath: string, nowMs: number): PersistedState => {
  try {
    if (!NodeFS.existsSync(storePath)) {
      return {
        version: 1,
        routines: makeDefaultRoutines(nowMs),
        runs: [],
        approvals: [],
      };
    }
    const parsed = JSON.parse(NodeFS.readFileSync(storePath, "utf8")) as Partial<PersistedState>;
    const routines =
      Array.isArray(parsed.routines) && parsed.routines.length > 0
        ? parsed.routines
        : makeDefaultRoutines(nowMs);
    const runs = Array.isArray(parsed.runs) ? parsed.runs.slice(0, MAX_RUN_HISTORY) : [];
    const approvals = Array.isArray(parsed.approvals)
      ? parsed.approvals.slice(0, MAX_APPROVALS)
      : [];
    return { version: 1, routines, runs, approvals };
  } catch {
    return {
      version: 1,
      routines: makeDefaultRoutines(nowMs),
      runs: [],
      approvals: [],
    };
  }
};

const savePersistedState = (storePath: string, state: PersistedState): void => {
  try {
    NodeFS.mkdirSync(NodePath.dirname(storePath), { recursive: true });
    const tmp = `${storePath}.tmp`;
    NodeFS.writeFileSync(tmp, `${JSON.stringify(state, null, 2)}\n`, "utf8");
    NodeFS.renameSync(tmp, storePath);
  } catch {
    // Ignore best-effort write errors.
  }
};

const DEFAULT_EVENT_COOLDOWN_MS = 60_000;

const performSafeCacheCleanup = (targetDir: string, nowMs: number): LunaxPromptExecutionResult => {
  try {
    if (!NodeFS.existsSync(targetDir)) {
      return {
        status: "ok",
        summary: `Cache directory ${targetDir} already clean (not present).`,
      };
    }
    const entries = NodeFS.readdirSync(targetDir, { withFileTypes: true });
    let removedFiles = 0;
    let freedBytes = 0;
    const staleCutoffMs = nowMs - 7 * 86_400_000;
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const lower = entry.name.toLowerCase();
      if (!lower.endsWith(".tmp") && !lower.endsWith(".log") && !lower.endsWith(".cache")) {
        continue;
      }
      const fullPath = NodePath.join(targetDir, entry.name);
      try {
        const stat = NodeFS.statSync(fullPath);
        if (lower.endsWith(".tmp") || stat.mtimeMs <= staleCutoffMs) {
          NodeFS.unlinkSync(fullPath);
          removedFiles += 1;
          freedBytes += stat.size;
        }
      } catch {
        // Ignore single-file permission or lock errors.
      }
    }
    const freedKb = (freedBytes / 1_024).toFixed(1);
    return {
      status: "ok",
      summary: `Cleaned ${removedFiles} cache/temp file(s) in ${NodePath.basename(targetDir)} (${freedKb} KB freed).`,
    };
  } catch (cause) {
    return {
      status: "warning",
      summary: `Cache cleanup skipped: ${cause instanceof Error ? cause.message : String(cause)}`,
    };
  }
};

const verifyRepoPathStatus = (targetPath: string): LunaxPromptExecutionResult => {
  if (!NodeFS.existsSync(targetPath)) {
    return {
      status: "warning",
      summary: `Target repository path not found: ${targetPath}`,
    };
  }
  const hasGit = NodeFS.existsSync(NodePath.join(targetPath, ".git"));
  let entryCount = 0;
  try {
    entryCount = NodeFS.readdirSync(targetPath).length;
  } catch {
    // Best-effort directory count.
  }
  return {
    status: "ok",
    summary: `Verified repository ${NodePath.basename(targetPath)} (${hasGit ? "git repo" : "directory"}, ${entryCount} entries).`,
  };
};

const defaultRoutineExecutor: LunaxRoutineExecutor = (routine) =>
  Effect.sync(() => {
    const totalMemGb = (NodeOS.totalmem() / 1_073_741_824).toFixed(1);
    const freeMemGb = (NodeOS.freemem() / 1_073_741_824).toFixed(1);
    const uptimeHours = (NodeOS.uptime() / 3_600).toFixed(1);

    switch (routine.kind) {
      case "daily_briefing":
        return {
          status: "ok",
          summary: `Host ${NodeOS.hostname()} up ${uptimeHours}h · Free RAM ${freeMemGb}/${totalMemGb} GB.`,
        };

      case "disk_watchdog": {
        const freeRatio = NodeOS.freemem() / Math.max(1, NodeOS.totalmem());
        let diskNote = "";
        try {
          const stat = NodeFS.statfsSync(routine.targetPath ?? NodeOS.homedir());
          const freeGb = (Number(stat.bavail) * Number(stat.bsize)) / 1_073_741_824;
          diskNote = ` · Free disk ${freeGb.toFixed(1)} GB`;
          if (freeGb < 10) {
            return {
              status: "awaiting_approval",
              summary: `Low disk space detected (${freeGb.toFixed(1)} GB free).`,
              approvalProposal: {
                title: "Clean Lunax caches (low disk space)",
                summary: `Only ${freeGb.toFixed(1)} GB remains on disk. Approve clearing old temp/log caches?`,
                actionKind: "disk_cleanup",
                pendingAction: {
                  routineId: routine.id,
                  kind: routine.kind,
                  targetPath: routine.targetPath,
                  actionKind: "disk_cleanup",
                },
              },
            };
          }
        } catch {
          // statfs may be unavailable on some virtual paths.
        }
        return {
          status: freeRatio < 0.08 ? "warning" : "ok",
          summary: `RAM ${freeMemGb}/${totalMemGb} GB free${diskNote}.`,
        };
      }

      case "repo_status": {
        const target = routine.targetPath ?? process.cwd();
        const exists = NodeFS.existsSync(target);
        if (!exists) {
          return {
            status: "warning",
            summary: `Target repository path not found: ${target}`,
          };
        }
        if (routine.requiresApproval) {
          return {
            status: "awaiting_approval",
            summary: `Repository ${NodePath.basename(target)} checked; awaiting approval for follow-up action.`,
            approvalProposal: {
              title: `Review routine action for ${NodePath.basename(target)}`,
              summary: `Run status & health check queued an actionable follow-up for ${target}.`,
              actionKind: "repo_followup",
              pendingAction: {
                routineId: routine.id,
                kind: routine.kind,
                prompt: routine.prompt ?? `Inspect repository status and health for ${target}.`,
                targetPath: target,
                actionKind: "repo_followup",
              },
            },
          };
        }
        return verifyRepoPathStatus(target);
      }

      case "custom_prompt": {
        const promptPreview = (routine.prompt ?? routine.description).slice(0, 140);
        if (routine.requiresApproval) {
          return {
            status: "awaiting_approval",
            summary: `Routine "${routine.name}" queued for approval.`,
            approvalProposal: {
              title: `Approve routine: ${routine.name}`,
              summary: promptPreview,
              actionKind: "custom_prompt",
              pendingAction: {
                routineId: routine.id,
                kind: routine.kind,
                prompt: routine.prompt ?? routine.description,
                targetPath: routine.targetPath,
                actionKind: "custom_prompt",
              },
            },
          };
        }
        return {
          status: "ok",
          summary: `Executed routine "${routine.name}": ${promptPreview}`,
        };
      }
    }
  });

export interface LunaxProactiveSchedulerConfig {
  readonly storePath: string;
  readonly executor?: LunaxRoutineExecutor | undefined;
  readonly promptExecutor?: LunaxPromptExecutor | undefined;
  readonly eventCooldownMs?: number | undefined;
}

const makeLunaxProactiveScheduler = Effect.fn("makeLunaxProactiveScheduler")(function* (
  config: LunaxProactiveSchedulerConfig,
) {
  const executor = config.executor ?? defaultRoutineExecutor;
  const eventCooldownMs = Math.max(
    0,
    Math.round(config.eventCooldownMs ?? DEFAULT_EVENT_COOLDOWN_MS),
  );
  const promptExecutorRef = yield* Ref.make<Option.Option<LunaxPromptExecutor>>(
    config.promptExecutor ? Option.some(config.promptExecutor) : Option.none(),
  );
  const eventCooldownRef = yield* Ref.make<Record<string, number>>({});
  const eventBusOpt = yield* Effect.serviceOption(LunaxEventBus);

  const initMs = yield* Clock.currentTimeMillis;
  const initial = loadPersistedState(config.storePath, initMs);
  if (!NodeFS.existsSync(config.storePath)) {
    savePersistedState(config.storePath, initial);
  }
  const stateRef = yield* Ref.make<PersistedState>(initial);

  const commit = (updater: (current: PersistedState) => PersistedState) =>
    Ref.updateAndGet(stateRef, updater).pipe(
      Effect.tap((next) => Effect.sync(() => savePersistedState(config.storePath, next))),
    );

  const getSnapshot: LunaxProactiveSchedulerShape["getSnapshot"] = Ref.get(stateRef).pipe(
    Effect.map((state) => ({
      routines: state.routines,
      runs: state.runs,
      approvals: state.approvals,
      pendingApprovalsCount: state.approvals.filter((item) => item.status === "pending").length,
      storePath: config.storePath,
    })),
  );

  const upsertRoutine: LunaxProactiveSchedulerShape["upsertRoutine"] = Effect.fn(
    "lunaxProactive.upsertRoutine",
  )(function* (input) {
    const name = input.name.trim();
    if (name.length === 0) {
      return yield* new LunaxProactiveError({
        operation: "validate",
        detail: "Routine name cannot be empty.",
      });
    }
    const kind = input.kind ?? "custom_prompt";
    if (!ROUTINE_KINDS.includes(kind)) {
      return yield* new LunaxProactiveError({
        operation: "validate",
        detail: `Unsupported routine kind: ${String(kind)}`,
      });
    }
    if (input.triggerEvent !== undefined && !ROUTINE_TRIGGER_EVENTS.includes(input.triggerEvent)) {
      return yield* new LunaxProactiveError({
        operation: "validate",
        detail: `Unsupported triggerEvent: ${String(input.triggerEvent)}`,
      });
    }
    const intervalMinutes = Math.max(1, Math.min(10_080, Math.round(input.intervalMinutes ?? 60)));
    const nowMs = yield* Clock.currentTimeMillis;
    let saved!: LunaxRoutineDefinition;
    yield* commit((current) => {
      const existing = input.id ? current.routines.find((item) => item.id === input.id) : undefined;
      const enabled = input.enabled ?? existing?.enabled ?? true;
      const triggerMatch =
        input.triggerMatch !== undefined
          ? input.triggerMatch.trim() || undefined
          : existing?.triggerMatch;
      saved = {
        id:
          existing?.id ??
          input.id?.trim() ??
          `routine_${NodeCrypto.randomUUID().replace(/-/g, "").slice(0, 12)}`,
        name,
        description: (input.description ?? existing?.description ?? "").trim(),
        kind,
        intervalMinutes,
        enabled,
        requiresApproval: input.requiresApproval ?? existing?.requiresApproval ?? false,
        builtin: existing?.builtin ?? false,
        targetPath: input.targetPath ?? existing?.targetPath,
        prompt: input.prompt ?? existing?.prompt,
        triggerEvent: input.triggerEvent ?? existing?.triggerEvent,
        triggerMatch,
        lastRunAt: existing?.lastRunAt ?? null,
        nextRunAt: enabled ? computeNextRunIso(nowMs, intervalMinutes) : null,
        lastStatus: existing?.lastStatus ?? "idle",
        lastSummary: existing?.lastSummary ?? null,
      };
      const routines = existing
        ? current.routines.map((item) => (item.id === saved.id ? saved : item))
        : [...current.routines, saved];
      return { ...current, routines };
    });
    return saved;
  });

  const toggleRoutine: LunaxProactiveSchedulerShape["toggleRoutine"] = Effect.fn(
    "lunaxProactive.toggleRoutine",
  )(function* (id, explicitEnabled) {
    const current = yield* Ref.get(stateRef);
    const existing = current.routines.find((item) => item.id === id);
    if (!existing) {
      return yield* new LunaxProactiveError({
        operation: "not_found",
        detail: `Routine not found: ${id}`,
      });
    }
    const enabled = explicitEnabled ?? !existing.enabled;
    const nowMs = yield* Clock.currentTimeMillis;
    const updated: LunaxRoutineDefinition = {
      ...existing,
      enabled,
      nextRunAt: enabled ? computeNextRunIso(nowMs, existing.intervalMinutes) : null,
    };
    yield* commit((state) => ({
      ...state,
      routines: state.routines.map((item) => (item.id === id ? updated : item)),
    }));
    return updated;
  });

  const deleteRoutine: LunaxProactiveSchedulerShape["deleteRoutine"] = Effect.fn(
    "lunaxProactive.deleteRoutine",
  )(function* (id) {
    const current = yield* Ref.get(stateRef);
    const existing = current.routines.find((item) => item.id === id);
    if (!existing) return false;
    if (existing.builtin) {
      return yield* new LunaxProactiveError({
        operation: "forbidden",
        detail: "Built-in routines cannot be deleted; disable them instead.",
      });
    }
    yield* commit((state) => ({
      ...state,
      routines: state.routines.filter((item) => item.id !== id),
    }));
    return true;
  });

  const setPromptExecutor: LunaxProactiveSchedulerShape["setPromptExecutor"] = (nextExecutor) =>
    Ref.set(promptExecutorRef, Option.some(nextExecutor));

  const executeRoutineOutcome = Effect.fn("lunaxProactive.executeRoutineOutcome")(function* (
    routine: LunaxRoutineDefinition,
    triggeredBy: "schedule" | "manual" | "event",
    eventSummary?: string,
  ) {
    if (config.executor) {
      return yield* executor(routine);
    }
    if (!routine.requiresApproval && routine.kind === "custom_prompt") {
      const promptExecOpt = yield* Ref.get(promptExecutorRef);
      if (Option.isSome(promptExecOpt)) {
        const res = yield* promptExecOpt.value({
          routineId: routine.id,
          routineName: routine.name,
          kind: routine.kind,
          prompt: routine.prompt ?? routine.description,
          targetPath: routine.targetPath,
          triggeredBy,
          eventSummary,
        });
        return {
          status: res.status,
          summary: res.summary,
        } satisfies LunaxRoutineExecutionResult;
      }
    }
    return yield* executor(routine);
  });

  const runRoutineNow: LunaxProactiveSchedulerShape["runRoutineNow"] = Effect.fn(
    "lunaxProactive.runRoutineNow",
  )(function* (id, triggeredBy = "manual", eventSummary) {
    const current = yield* Ref.get(stateRef);
    const routine = current.routines.find((item) => item.id === id);
    if (!routine) {
      return yield* new LunaxProactiveError({
        operation: "not_found",
        detail: `Routine not found: ${id}`,
      });
    }
    const startedAt = DateTime.formatIso(yield* DateTime.now);
    const outcome = yield* executeRoutineOutcome(routine, triggeredBy, eventSummary);
    const completedMs = yield* Clock.currentTimeMillis;
    const completedAt = DateTime.formatIso(DateTime.makeUnsafe(completedMs));

    const approval: LunaxRoutineApproval | null = outcome.approvalProposal
      ? {
          id: `appr_${NodeCrypto.randomUUID().replace(/-/g, "").slice(0, 12)}`,
          routineId: routine.id,
          routineName: routine.name,
          title: outcome.approvalProposal.title,
          summary: outcome.approvalProposal.summary,
          actionKind: outcome.approvalProposal.actionKind,
          pendingAction: outcome.approvalProposal.pendingAction ?? {
            routineId: routine.id,
            kind: routine.kind,
            prompt: routine.prompt,
            targetPath: routine.targetPath,
            actionKind: outcome.approvalProposal.actionKind,
          },
          status: "pending",
          createdAt: completedAt,
          decidedAt: null,
          decisionNote: null,
        }
      : null;

    const run: LunaxRoutineRunRecord = {
      id: `run_${NodeCrypto.randomUUID().replace(/-/g, "").slice(0, 12)}`,
      routineId: routine.id,
      routineName: routine.name,
      triggeredBy,
      startedAt,
      completedAt,
      status: outcome.status,
      summary: outcome.summary,
      approvalId: approval?.id ?? null,
    };

    const updatedRoutine: LunaxRoutineDefinition = {
      ...routine,
      lastRunAt: completedAt,
      nextRunAt: routine.enabled ? computeNextRunIso(completedMs, routine.intervalMinutes) : null,
      lastStatus: outcome.status,
      lastSummary: outcome.summary,
    };

    yield* commit((state) => ({
      ...state,
      routines: state.routines.map((item) => (item.id === routine.id ? updatedRoutine : item)),
      runs: [run, ...state.runs].slice(0, MAX_RUN_HISTORY),
      approvals: approval
        ? [approval, ...state.approvals].slice(0, MAX_APPROVALS)
        : state.approvals,
    }));

    if (Option.isSome(eventBusOpt)) {
      yield* eventBusOpt.value.publish({
        type: "routine_triggered",
        routineId: routine.id,
        routineName: routine.name,
        triggeredBy,
        status: outcome.status,
        summary: outcome.summary,
      });
    }

    return { routine: updatedRoutine, run, approval };
  });

  const dispatchEvent: LunaxProactiveSchedulerShape["dispatchEvent"] = Effect.fn(
    "lunaxProactive.dispatchEvent",
  )(function* (eventType, summary) {
    const nowMs = yield* Clock.currentTimeMillis;
    const state = yield* Ref.get(stateRef);
    const cooldowns = yield* Ref.get(eventCooldownRef);
    const normalizedSummary = (summary ?? "").toLowerCase();

    const matching = state.routines.filter((routine) => {
      if (!routine.enabled || routine.triggerEvent !== eventType) return false;
      const matchPattern = routine.triggerMatch?.trim().toLowerCase();
      if (matchPattern && matchPattern.length > 0 && !normalizedSummary.includes(matchPattern)) {
        return false;
      }
      const lastTriggerMs = cooldowns[routine.id];
      if (lastTriggerMs !== undefined && nowMs - lastTriggerMs < eventCooldownMs) {
        return false;
      }
      return true;
    });

    const executed: LunaxRoutineRunRecord[] = [];
    for (const routine of matching) {
      yield* Ref.update(eventCooldownRef, (current) => ({
        ...current,
        [routine.id]: nowMs,
      }));
      const result = yield* runRoutineNow(routine.id, "event", summary).pipe(Effect.option);
      if (Option.isSome(result)) {
        executed.push(result.value.run);
      }
    }
    return executed;
  });

  const listApprovals: LunaxProactiveSchedulerShape["listApprovals"] = Ref.get(stateRef).pipe(
    Effect.map((state) => state.approvals),
  );

  const executeApprovedAction = Effect.fn("lunaxProactive.executeApprovedAction")(function* (
    approval: LunaxRoutineApproval,
  ) {
    const action = approval.pendingAction ?? {
      routineId: approval.routineId,
      kind: "custom_prompt" as const,
      prompt: approval.summary,
      actionKind: approval.actionKind,
    };
    const promptExecOpt = yield* Ref.get(promptExecutorRef);
    const nowMs = yield* Clock.currentTimeMillis;

    if (action.kind === "disk_watchdog" || approval.actionKind === "disk_cleanup") {
      const cleanupDir =
        action.targetPath ?? NodePath.join(NodePath.dirname(config.storePath), "cache");
      return performSafeCacheCleanup(cleanupDir, nowMs);
    }

    if (action.kind === "custom_prompt" || action.kind === "repo_status") {
      if (Option.isSome(promptExecOpt)) {
        return yield* promptExecOpt.value({
          routineId: action.routineId,
          routineName: approval.routineName,
          kind: action.kind,
          prompt: action.prompt ?? approval.summary,
          targetPath: action.targetPath,
          triggeredBy: "approval",
        });
      }
      if (action.kind === "repo_status") {
        return verifyRepoPathStatus(action.targetPath ?? process.cwd());
      }
      const promptPreview = (action.prompt ?? approval.summary).slice(0, 140);
      return {
        status: "ok" as const,
        summary: `Executed approved prompt action: ${promptPreview}`,
      };
    }

    const freeMemGb = (NodeOS.freemem() / 1_073_741_824).toFixed(1);
    const totalMemGb = (NodeOS.totalmem() / 1_073_741_824).toFixed(1);
    return {
      status: "ok" as const,
      summary: `Verified host status (${freeMemGb}/${totalMemGb} GB RAM free).`,
    };
  });

  const decideApproval: LunaxProactiveSchedulerShape["decideApproval"] = Effect.fn(
    "lunaxProactive.decideApproval",
  )(function* (id, decision, note) {
    const current = yield* Ref.get(stateRef);
    const existing = current.approvals.find((item) => item.id === id);
    if (!existing) {
      return yield* new LunaxProactiveError({
        operation: "not_found",
        detail: `Approval not found: ${id}`,
      });
    }
    const decidedAt = DateTime.formatIso(yield* DateTime.now);
    let executionStatus = existing.executionStatus;
    let executionSummary = existing.executionSummary;

    if (decision === "approved" && existing.status === "pending") {
      const execResult = yield* executeApprovedAction(existing);
      executionStatus = execResult.status;
      executionSummary = execResult.summary;
    }

    const updated: LunaxRoutineApproval = {
      ...existing,
      status: decision,
      decidedAt,
      decisionNote: note?.trim() || null,
      ...(executionStatus !== undefined ? { executionStatus } : {}),
      ...(executionSummary !== undefined ? { executionSummary } : {}),
    };
    yield* commit((state) => ({
      ...state,
      approvals: state.approvals.map((item) => (item.id === id ? updated : item)),
    }));

    if (Option.isSome(eventBusOpt)) {
      yield* eventBusOpt.value.publish({
        type: "approval_decided",
        approvalId: updated.id,
        routineId: updated.routineId,
        decision,
        note: updated.decisionNote,
        executionSummary: updated.executionSummary,
      });
    }

    return updated;
  });

  const runDueRoutines: LunaxProactiveSchedulerShape["runDueRoutines"] = Effect.gen(function* () {
    const nowMs = yield* Clock.currentTimeMillis;
    const state = yield* Ref.get(stateRef);
    const due = state.routines.filter(
      (routine) =>
        routine.enabled &&
        routine.nextRunAt !== null &&
        Number.isFinite(Date.parse(routine.nextRunAt)) &&
        Date.parse(routine.nextRunAt) <= nowMs,
    );
    const executed: LunaxRoutineRunRecord[] = [];
    for (const routine of due) {
      const result = yield* runRoutineNow(routine.id, "schedule").pipe(Effect.option);
      if (Option.isSome(result)) {
        executed.push(result.value.run);
      }
    }
    return executed;
  });

  const schedulerOpt = yield* Effect.serviceOption(Scheduler);
  if (Option.isSome(schedulerOpt)) {
    yield* schedulerOpt.value.register(
      "lunax-proactive-routines",
      runDueRoutines.pipe(Effect.asVoid),
    );
  }

  return {
    getSnapshot,
    upsertRoutine,
    toggleRoutine,
    deleteRoutine,
    runRoutineNow,
    dispatchEvent,
    listApprovals,
    decideApproval,
    runDueRoutines,
    setPromptExecutor,
  } satisfies LunaxProactiveSchedulerShape;
});

export const layerFromConfig = (config: LunaxProactiveSchedulerConfig) =>
  Layer.effect(LunaxProactiveScheduler, makeLunaxProactiveScheduler(config));

export const layer = Layer.effect(
  LunaxProactiveScheduler,
  Effect.gen(function* () {
    const config = yield* ServerConfig;
    const homeDir = resolveLunaxHomeDir(config.baseDir);
    return yield* makeLunaxProactiveScheduler({
      storePath: NodePath.join(homeDir, "routines.json"),
    });
  }),
);
