// @effect-diagnostics nodeBuiltinImport:off -- Atomic local JSON policy persistence.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

import {
  CommandId,
  MessageId,
  ProviderInstanceId,
  type OrchestrationV2Command,
  type OrchestrationV2Run,
  type OrchestrationV2ThreadProjection,
  type RunId,
  type RuntimeMode,
  type ServerProvider,
  type ThreadId,
} from "@t3tools/contracts";
import { latestRootProviderFailure } from "@t3tools/shared/orchestrationV2ThreadError";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";

import { ServerConfig } from "../config.ts";
import { ANTIGRAVITY_QUOTA_EXHAUSTED_MESSAGE } from "../provider/acp/AntigravityTurnOutcome.ts";
import { isActiveRun } from "./CommandPolicy.ts";
import {
  ARGON_FAILOVER_WINDOW_MS,
  ARGON_MODEL,
  BACKUP_ARGON,
  PRIMARY_ARGON,
} from "./LunaxArgonFailover.ts";
import { resolveLunaxHomeDir } from "./LunaxBrain.ts";

export const FailoverChainEntrySchema = Schema.Struct({
  instanceId: Schema.String,
  model: Schema.String,
});
export type FailoverChainEntry = Schema.Schema.Type<typeof FailoverChainEntrySchema>;

export const LunaxFailoverPolicySchema = Schema.Struct({
  enabled: Schema.Boolean,
  cooldownMs: Schema.Number,
  windowMs: Schema.Number,
  chain: Schema.Array(FailoverChainEntrySchema),
});
export type LunaxFailoverPolicy = Schema.Schema.Type<typeof LunaxFailoverPolicySchema>;

export interface ProviderCooldownState {
  readonly instanceId: string;
  readonly reason: string;
  readonly untilIso: string;
  readonly untilMs: number;
}

const DEFAULT_FAILOVER_CHAIN: ReadonlyArray<FailoverChainEntry> = [
  { instanceId: "claudeAgent", model: "claude-opus-5-5" },
  { instanceId: "antigravity", model: "gemini-4-argon" },
  { instanceId: "antigravity_2", model: "gemini-4-argon" },
  { instanceId: "codex", model: "gpt-6.2-sol" },
];

export const DEFAULT_FAILOVER_POLICY: LunaxFailoverPolicy = {
  enabled: true,
  cooldownMs: 15 * 60 * 1_000,
  windowMs: ARGON_FAILOVER_WINDOW_MS,
  chain: [...DEFAULT_FAILOVER_CHAIN],
};

const QUOTA_ERROR_PATTERNS: ReadonlyArray<RegExp> = [
  /individual quota reached/i,
  /quota[\s_-]*exhausted/i,
  /rate[\s_-]*limit/i,
  /too many requests/i,
  /capacity[\s_-]*(?:exhausted|exceeded|unavailable)/i,
  /usage[\s_-]*limit/i,
  /\b429\b/,
];

export function isQuotaOrCapacityFailure(
  failure:
    | {
        readonly class?: string | null | undefined;
        readonly message?: string | null | undefined;
        readonly code?: string | null | undefined;
      }
    | null
    | undefined,
): boolean {
  if (!failure) return false;
  if (failure.class === "usage_limit") return true;
  if (failure.message === ANTIGRAVITY_QUOTA_EXHAUSTED_MESSAGE) return true;
  const combined = `${failure.code ?? ""} ${failure.message ?? ""}`;
  return QUOTA_ERROR_PATTERNS.some((pattern) => pattern.test(combined));
}

export interface SelectFailoverCandidateInput {
  readonly providers: ReadonlyArray<ServerProvider>;
  readonly currentInstanceId: string;
  readonly currentModel?: string | undefined;
  readonly mode?: RuntimeMode | undefined;
  readonly policy: LunaxFailoverPolicy;
  readonly cooldowns: Readonly<Record<string, ProviderCooldownState>>;
  readonly nowMs: number;
}

export interface ResolvedFailoverTarget {
  readonly provider: ServerProvider;
  readonly instanceId: ProviderInstanceId;
  readonly model: string;
}

function isProviderHealthyForModel(
  candidate: ServerProvider,
  model: string,
  primary: ServerProvider | undefined,
  mode: RuntimeMode | undefined,
): boolean {
  if (
    !candidate.enabled ||
    !candidate.installed ||
    candidate.status !== "ready" ||
    candidate.availability === "unavailable" ||
    candidate.auth.status !== "authenticated"
  ) {
    return false;
  }
  if (
    mode !== undefined &&
    candidate.supportedRuntimeModes !== undefined &&
    !candidate.supportedRuntimeModes.includes(mode)
  ) {
    return false;
  }
  const hasModel = candidate.models.some(
    (entry) => entry.slug === model || entry.aliases?.includes(model),
  );
  if (!hasModel) return false;

  if (candidate.usageLimits?.zeroSpendCap) return false;
  if (
    candidate.usageLimits?.windows.some(
      (window) =>
        window.usedPercent >= 100 &&
        (window.modelIds === undefined || window.modelIds.includes(model)),
    )
  ) {
    return false;
  }

  // Prevent failing over to a duplicate credential on the same driver.
  if (primary && primary.driver === candidate.driver) {
    const primaryFp = primary.usageLimits?.credentialFingerprint;
    const primaryEmail = primary.auth.email?.toLowerCase();
    const primaryHome = primary.runtimePaths?.homePath?.toLowerCase();
    if (
      (primaryFp !== undefined && primaryFp === candidate.usageLimits?.credentialFingerprint) ||
      (primaryEmail !== undefined && primaryEmail === candidate.auth.email?.toLowerCase()) ||
      (primaryHome !== undefined && primaryHome === candidate.runtimePaths?.homePath?.toLowerCase())
    ) {
      return false;
    }
  }

  return true;
}

export function selectNextFailoverCandidate(
  input: SelectFailoverCandidateInput,
): ResolvedFailoverTarget | undefined {
  if (!input.policy.enabled || input.policy.chain.length === 0) return undefined;

  const currentProvider = input.providers.find(
    (provider) => provider.instanceId === input.currentInstanceId,
  );
  const currentIndex = input.policy.chain.findIndex(
    (entry) =>
      entry.instanceId === input.currentInstanceId &&
      (input.currentModel === undefined || entry.model === input.currentModel),
  );

  // Try entries after the failed slot first, then wrap around earlier slots so full rotation works.
  const ordered =
    currentIndex >= 0
      ? [
          ...input.policy.chain.slice(currentIndex + 1),
          ...input.policy.chain.slice(0, currentIndex),
        ]
      : input.policy.chain;

  for (const entry of ordered) {
    if (entry.instanceId === input.currentInstanceId) continue;
    const cooldown = input.cooldowns[entry.instanceId];
    if (cooldown && cooldown.untilMs > input.nowMs) continue;
    const candidate = input.providers.find((provider) => provider.instanceId === entry.instanceId);
    if (!candidate) continue;
    if (!isProviderHealthyForModel(candidate, entry.model, currentProvider, input.mode)) continue;
    return {
      provider: candidate,
      instanceId: candidate.instanceId,
      model: entry.model,
    };
  }
  return undefined;
}

export function canFailoverThread(
  projection: OrchestrationV2ThreadProjection,
  source: OrchestrationV2Run,
  now: DateTime.Utc,
  windowMs: number = ARGON_FAILOVER_WINDOW_MS,
): boolean {
  const thread = projection.thread;
  if (
    source.status !== "failed" ||
    source.completedAt === null ||
    DateTime.toEpochMillis(now) - DateTime.toEpochMillis(source.completedAt) > windowMs ||
    thread.deletedAt !== null ||
    thread.archivedAt !== null ||
    thread.settledOverride === "settled" ||
    (thread.snoozedUntil != null && DateTime.isGreaterThan(thread.snoozedUntil, now)) ||
    projection.runs.some((run) => isActiveRun(run) || run.status === "queued") ||
    projection.runtimeRequests.some((request) => request.status === "pending") ||
    projection.subagents.some(
      (subagent) =>
        subagent.runId === source.id ||
        subagent.status === "pending" ||
        subagent.status === "running" ||
        subagent.status === "waiting",
    )
  ) {
    return false;
  }

  const failure = latestRootProviderFailure(source, projection.turnItems);
  return (
    isQuotaOrCapacityFailure(failure) &&
    !projection.turnItems.some(
      (item) =>
        item.runId === source.id &&
        (item.type === "dynamic_tool" ||
          (item.type === "command_execution" && item.status !== "completed")),
    )
  );
}

export function buildProviderFailoverCommand(input: {
  readonly threadId: ThreadId;
  readonly runId: RunId;
  readonly fromInstanceId: string;
  readonly mode: RuntimeMode;
  readonly target: ResolvedFailoverTarget;
  readonly brain?: string | null | undefined;
  readonly memorySummary?: string | null | undefined;
}): Extract<OrchestrationV2Command, { type: "message.dispatch" }> | null {
  if (
    input.target.provider.supportedRuntimeModes !== undefined &&
    !input.target.provider.supportedRuntimeModes.includes(input.mode)
  ) {
    return null;
  }
  const id = `lunax-provider-failover:${input.threadId}:${input.runId}:${input.target.instanceId}`;
  const sections = [
    `Önceki sağlayıcı (${input.fromInstanceId}) kota/kapasite sınırına ulaştı. ${input.target.instanceId} (${input.target.model}) ile aynı çalışma klasöründe önceki değişiklikleri ve commit'leri koruyarak kaldığın yerden kayıpsız devam et. Durum değiştiren bir komutu yeniden çalıştırmadan önce önceki etkisini doğrula.`,
  ];
  if (input.brain && input.brain.trim().length > 0) {
    sections.push(`Lunax ortak beyin dosyası:\n${input.brain.trim()}`);
  }
  if (input.memorySummary && input.memorySummary.trim().length > 0) {
    sections.push(`Lunax episodic memory:\n${input.memorySummary.trim()}`);
  }

  const isLegacyArgonPair =
    input.fromInstanceId === PRIMARY_ARGON &&
    input.target.instanceId === BACKUP_ARGON &&
    input.target.model === ARGON_MODEL;

  return {
    type: "message.dispatch",
    commandId: CommandId.make(id),
    messageId: MessageId.make(id),
    threadId: input.threadId,
    ...(isLegacyArgonPair ? { argonFailoverOfRunId: input.runId } : {}),
    modelSelection: { instanceId: input.target.instanceId, model: input.target.model },
    text: sections.join("\n\n"),
    attachments: [],
    dispatchMode: { type: "start_immediately" },
    createdBy: "agent",
    creationSource: "server",
    notification: {
      source: { kind: "system" },
      outcome: "updated",
      summary: `Kota devri · ${input.fromInstanceId} → ${input.target.instanceId} (${input.target.model})`,
    },
  };
}

export interface LunaxFailoverPolicyPatch {
  readonly enabled?: boolean | undefined;
  readonly cooldownMs?: number | undefined;
  readonly windowMs?: number | undefined;
  readonly chain?: ReadonlyArray<FailoverChainEntry> | undefined;
}

export interface LunaxProviderFailoverServiceShape {
  readonly getPolicy: Effect.Effect<LunaxFailoverPolicy>;
  readonly updatePolicy: (patch: LunaxFailoverPolicyPatch) => Effect.Effect<LunaxFailoverPolicy>;
  readonly getCooldowns: Effect.Effect<ReadonlyArray<ProviderCooldownState>>;
  readonly recordCooldown: (
    instanceId: string,
    reason: string,
    cooldownMs?: number,
  ) => Effect.Effect<ProviderCooldownState>;
  readonly clearCooldown: (instanceId?: string) => Effect.Effect<void>;
  readonly resolveNextBackup: (input: {
    readonly providers: ReadonlyArray<ServerProvider>;
    readonly currentInstanceId: string;
    readonly currentModel?: string | undefined;
    readonly mode?: RuntimeMode | undefined;
  }) => Effect.Effect<ResolvedFailoverTarget | undefined>;
}

export class LunaxProviderFailoverService extends Context.Service<
  LunaxProviderFailoverService,
  LunaxProviderFailoverServiceShape
>()("t3/orchestration-v2/LunaxProviderFailover/LunaxProviderFailoverService") {}

const sanitizePolicy = (raw: LunaxFailoverPolicyPatch | undefined): LunaxFailoverPolicy => {
  const enabled = typeof raw?.enabled === "boolean" ? raw.enabled : DEFAULT_FAILOVER_POLICY.enabled;
  const cooldownMs =
    typeof raw?.cooldownMs === "number" &&
    Number.isFinite(raw.cooldownMs) &&
    raw.cooldownMs >= 1_000
      ? Math.min(24 * 60 * 60 * 1_000, Math.round(raw.cooldownMs))
      : DEFAULT_FAILOVER_POLICY.cooldownMs;
  const windowMs =
    typeof raw?.windowMs === "number" && Number.isFinite(raw.windowMs) && raw.windowMs >= 10_000
      ? Math.min(24 * 60 * 60 * 1_000, Math.round(raw.windowMs))
      : DEFAULT_FAILOVER_POLICY.windowMs;
  const chain =
    Array.isArray(raw?.chain) && raw.chain.length > 0
      ? raw.chain
          .filter(
            (entry): entry is FailoverChainEntry =>
              typeof entry?.instanceId === "string" &&
              entry.instanceId.trim().length > 0 &&
              typeof entry?.model === "string" &&
              entry.model.trim().length > 0,
          )
          .map((entry) => ({
            instanceId: entry.instanceId.trim(),
            model: entry.model.trim(),
          }))
      : [...DEFAULT_FAILOVER_CHAIN];
  return { enabled, cooldownMs, windowMs, chain };
};

const loadPolicyFile = (policyPath: string): LunaxFailoverPolicy => {
  try {
    if (!NodeFS.existsSync(policyPath)) return DEFAULT_FAILOVER_POLICY;
    const raw = JSON.parse(NodeFS.readFileSync(policyPath, "utf8")) as LunaxFailoverPolicyPatch;
    return sanitizePolicy(raw);
  } catch {
    return DEFAULT_FAILOVER_POLICY;
  }
};

const persistPolicyFile = (policyPath: string, policy: LunaxFailoverPolicy): void => {
  try {
    NodeFS.mkdirSync(NodePath.dirname(policyPath), { recursive: true });
    const tmp = `${policyPath}.tmp`;
    NodeFS.writeFileSync(tmp, `${JSON.stringify(policy, null, 2)}\n`, "utf8");
    NodeFS.renameSync(tmp, policyPath);
  } catch {
    // Best-effort persistence.
  }
};

const makeLunaxProviderFailoverService = Effect.fn("makeLunaxProviderFailoverService")(function* (
  policyPath: string,
) {
  const policyRef = yield* Ref.make<LunaxFailoverPolicy>(loadPolicyFile(policyPath));
  const cooldownsRef = yield* Ref.make<Record<string, ProviderCooldownState>>({});

  const pruneExpired = (map: Record<string, ProviderCooldownState>, nowMs: number) => {
    const next: Record<string, ProviderCooldownState> = {};
    for (const [key, entry] of Object.entries(map)) {
      if (entry.untilMs > nowMs) {
        next[key] = entry;
      }
    }
    return next;
  };

  const getPolicy = Ref.get(policyRef);

  const updatePolicy: LunaxProviderFailoverServiceShape["updatePolicy"] = Effect.fn(
    "lunaxFailover.updatePolicy",
  )(function* (patch) {
    const current = yield* Ref.get(policyRef);
    const next = sanitizePolicy({ ...current, ...patch });
    yield* Ref.set(policyRef, next);
    persistPolicyFile(policyPath, next);
    return next;
  });

  const getCooldowns: LunaxProviderFailoverServiceShape["getCooldowns"] = Effect.gen(function* () {
    const nowMs = yield* Clock.currentTimeMillis;
    const active = yield* Ref.modify(cooldownsRef, (current) => {
      const pruned = pruneExpired(current, nowMs);
      return [Object.values(pruned), pruned] as const;
    });
    return active;
  });

  const recordCooldown: LunaxProviderFailoverServiceShape["recordCooldown"] = Effect.fn(
    "lunaxFailover.recordCooldown",
  )(function* (instanceId, reason, overrideCooldownMs) {
    const policy = yield* Ref.get(policyRef);
    const nowMs = yield* Clock.currentTimeMillis;
    const duration = overrideCooldownMs ?? policy.cooldownMs;
    const untilMs = nowMs + duration;
    const entry: ProviderCooldownState = {
      instanceId,
      reason,
      untilIso: DateTime.formatIso(DateTime.makeUnsafe(untilMs)),
      untilMs,
    };
    yield* Ref.update(cooldownsRef, (current) => ({
      ...pruneExpired(current, nowMs),
      [instanceId]: entry,
    }));
    return entry;
  });

  const clearCooldown: LunaxProviderFailoverServiceShape["clearCooldown"] = (instanceId) =>
    instanceId === undefined
      ? Ref.set(cooldownsRef, {})
      : Ref.update(cooldownsRef, (current) => {
          const next = { ...current };
          delete next[instanceId];
          return next;
        });

  const resolveNextBackup: LunaxProviderFailoverServiceShape["resolveNextBackup"] = Effect.fn(
    "lunaxFailover.resolveNextBackup",
  )(function* (input) {
    const policy = yield* Ref.get(policyRef);
    const nowMs = yield* Clock.currentTimeMillis;
    const cooldowns = yield* Ref.modify(cooldownsRef, (current) => {
      const pruned = pruneExpired(current, nowMs);
      return [pruned, pruned] as const;
    });
    return selectNextFailoverCandidate({
      providers: input.providers,
      currentInstanceId: input.currentInstanceId,
      currentModel: input.currentModel,
      mode: input.mode,
      policy,
      cooldowns,
      nowMs,
    });
  });

  return {
    getPolicy,
    updatePolicy,
    getCooldowns,
    recordCooldown,
    clearCooldown,
    resolveNextBackup,
  } satisfies LunaxProviderFailoverServiceShape;
});

export const layerFromPath = (policyPath: string) =>
  Layer.effect(LunaxProviderFailoverService, makeLunaxProviderFailoverService(policyPath));

export const layer = Layer.effect(
  LunaxProviderFailoverService,
  Effect.gen(function* () {
    const config = yield* ServerConfig;
    const homeDir = resolveLunaxHomeDir(config.baseDir);
    return yield* makeLunaxProviderFailoverService(NodePath.join(homeDir, "failover-policy.json"));
  }),
);
