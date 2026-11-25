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
import * as DateTime from "effect/DateTime";

import { ANTIGRAVITY_QUOTA_EXHAUSTED_MESSAGE } from "../provider/acp/AntigravityTurnOutcome.ts";
import { isActiveRun } from "./CommandPolicy.ts";

export const PRIMARY_ARGON = ProviderInstanceId.make("antigravity");
export const BACKUP_ARGON = ProviderInstanceId.make("antigravity_2");
export const ARGON_MODEL = "gemini-4-argon";
export const ARGON_FAILOVER_WINDOW_MS = 15 * 60 * 1_000;

export function findArgonBackup(providers: ReadonlyArray<ServerProvider>) {
  const primary = providers.find((provider) => provider.instanceId === PRIMARY_ARGON);
  const backup = providers.find((provider) => provider.instanceId === BACKUP_ARGON);
  if (
    primary?.driver !== "antigravity" ||
    backup?.driver !== "antigravity" ||
    !backup.enabled ||
    !backup.installed ||
    backup.status !== "ready" ||
    backup.availability === "unavailable" ||
    backup.auth.status !== "authenticated" ||
    !backup.models.some(
      (model) => model.slug === ARGON_MODEL || model.aliases?.includes(ARGON_MODEL),
    )
  ) {
    return undefined;
  }
  const fingerprint = primary.usageLimits?.credentialFingerprint;
  const primaryEmail = primary.auth.email?.toLowerCase();
  const primaryHome = primary.runtimePaths?.homePath;
  if (
    (fingerprint !== undefined && fingerprint === backup.usageLimits?.credentialFingerprint) ||
    (primaryEmail !== undefined && primaryEmail === backup.auth.email?.toLowerCase()) ||
    (primaryHome !== undefined && primaryHome === backup.runtimePaths?.homePath) ||
    backup.usageLimits?.zeroSpendCap ||
    backup.usageLimits?.windows.some(
      (window) =>
        window.usedPercent >= 100 &&
        (window.modelIds === undefined || window.modelIds.includes(ARGON_MODEL)),
    )
  ) {
    return undefined;
  }
  return backup;
}

export function checkArgonFailover(
  projection: OrchestrationV2ThreadProjection,
  source: OrchestrationV2Run,
  now: DateTime.Utc,
): boolean {
  const thread = projection.thread;
  if (
    thread.providerInstanceId !== PRIMARY_ARGON ||
    thread.modelSelection.model !== ARGON_MODEL ||
    source.providerInstanceId !== PRIMARY_ARGON ||
    source.modelSelection.model !== ARGON_MODEL ||
    source.status !== "failed" ||
    source.completedAt === null ||
    DateTime.toEpochMillis(now) - DateTime.toEpochMillis(source.completedAt) >
      ARGON_FAILOVER_WINDOW_MS ||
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
    failure?.class === "usage_limit" &&
    failure.message === ANTIGRAVITY_QUOTA_EXHAUSTED_MESSAGE &&
    !projection.turnItems.some(
      (item) =>
        item.runId === source.id &&
        (item.type === "dynamic_tool" ||
          (item.type === "command_execution" && item.status !== "completed")),
    )
  );
}

export function argonFailoverCommand(input: {
  readonly threadId: ThreadId;
  readonly runId: RunId;
  readonly mode: RuntimeMode;
  readonly backup: ServerProvider;
  readonly brain: string;
}): Extract<OrchestrationV2Command, { type: "message.dispatch" }> | null {
  if (!input.backup.supportedRuntimeModes?.includes(input.mode)) return null;
  const id = `lunax-argon-failover:${input.threadId}:${input.runId}`;
  return {
    type: "message.dispatch",
    commandId: CommandId.make(id),
    messageId: MessageId.make(id),
    threadId: input.threadId,
    argonFailoverOfRunId: input.runId,
    modelSelection: { instanceId: BACKUP_ARGON, model: ARGON_MODEL },
    text: `Önceki Argon oturumu kotaya ulaştı. Sohbet devrinde kullanıcının isteğini ve önceki çalışmayı incele, aynı klasörde kaldığın yerden devam et. Durum değiştiren bir komutu yeniden çalıştırmadan önce önceki etkisini doğrula.

Lunax ortak beyin dosyası:
${input.brain}`,
    attachments: [],
    dispatchMode: { type: "start_immediately" },
    createdBy: "agent",
    creationSource: "server",
    notification: {
      source: { kind: "system" },
      outcome: "updated",
      summary: "Kota doldu · Lunax, Antigravity 2 Argon ile devam ediyor",
    },
  };
}
