import {
  ProviderInstanceId,
  RunId,
  ThreadId,
  TurnItemId,
  type OrchestrationV2Run,
  type OrchestrationV2ThreadProjection,
  type ServerProvider,
} from "@t3tools/contracts";
import { assert, describe, it } from "@effect/vitest";
import * as DateTime from "effect/DateTime";

import { ANTIGRAVITY_QUOTA_EXHAUSTED_MESSAGE } from "../provider/acp/AntigravityTurnOutcome.ts";
import {
  ARGON_FAILOVER_WINDOW_MS,
  ARGON_MODEL,
  BACKUP_ARGON,
  PRIMARY_ARGON,
  argonFailoverCommand,
  checkArgonFailover,
  findArgonBackup,
} from "./LunaxArgonFailover.ts";

function makeProvider(
  instanceId: ProviderInstanceId,
  overrides: Record<string, unknown> = {},
): ServerProvider {
  return {
    instanceId,
    driver: "antigravity",
    enabled: true,
    installed: true,
    status: "ready",
    availability: "available",
    auth: { status: "authenticated", email: `${instanceId}@example.com` },
    models: [{ slug: ARGON_MODEL, name: "Gemini 4 Argon" }],
    supportedRuntimeModes: ["full-access", "approval-required"],
    runtimePaths: { homePath: `/home/${instanceId}` },
    usageLimits: {
      credentialFingerprint: `fp-${instanceId}`,
      zeroSpendCap: false,
      windows: [{ usedPercent: 25 }],
    },
    ...overrides,
  } as unknown as ServerProvider;
}

function makeFailoverFixtures(now: DateTime.Utc) {
  const threadId = ThreadId.make("thread:argon-test");
  const runId = RunId.make("run:argon-test-1");
  const run = {
    id: runId,
    threadId,
    providerInstanceId: PRIMARY_ARGON,
    modelSelection: { instanceId: PRIMARY_ARGON, model: ARGON_MODEL },
    status: "failed",
    completedAt: DateTime.subtract(now, { minutes: 2 }),
  } as unknown as OrchestrationV2Run;

  const projection = {
    thread: {
      id: threadId,
      providerInstanceId: PRIMARY_ARGON,
      modelSelection: { instanceId: PRIMARY_ARGON, model: ARGON_MODEL },
      deletedAt: null,
      archivedAt: null,
      settledOverride: null,
      snoozedUntil: null,
    },
    runs: [run],
    runtimeRequests: [],
    subagents: [],
    turnItems: [
      {
        id: TurnItemId.make("item:error"),
        runId,
        type: "error",
        ordinal: 1,
        status: "failed",
        subagentId: null,
        failure: {
          class: "usage_limit",
          message: ANTIGRAVITY_QUOTA_EXHAUSTED_MESSAGE,
          retryable: null,
          code: "QUOTA_EXHAUSTED",
        },
      },
    ],
  } as unknown as OrchestrationV2ThreadProjection;

  return { threadId, runId, run, projection };
}

describe("LunaxArgonFailover", () => {
  it("selects a healthy distinct backup provider and rejects duplicate or exhausted backups", () => {
    const primary = makeProvider(PRIMARY_ARGON);
    const backup = makeProvider(BACKUP_ARGON);

    assert.equal(findArgonBackup([primary, backup])?.instanceId, BACKUP_ARGON);

    // Same email as primary -> rejected
    assert.isUndefined(
      findArgonBackup([
        primary,
        makeProvider(BACKUP_ARGON, {
          auth: { status: "authenticated", email: "ANTIGRAVITY@example.com" },
        }),
      ]),
    );

    // Same credential fingerprint -> rejected
    assert.isUndefined(
      findArgonBackup([
        primary,
        makeProvider(BACKUP_ARGON, {
          usageLimits: {
            credentialFingerprint: "fp-antigravity",
            zeroSpendCap: false,
            windows: [],
          },
        }),
      ]),
    );

    // Same home path -> rejected
    assert.isUndefined(
      findArgonBackup([
        primary,
        makeProvider(BACKUP_ARGON, {
          runtimePaths: { homePath: "/home/antigravity" },
        }),
      ]),
    );

    // Zero spend cap or 100% Argon window -> rejected
    assert.isUndefined(
      findArgonBackup([
        primary,
        makeProvider(BACKUP_ARGON, {
          usageLimits: {
            credentialFingerprint: "fp-backup",
            zeroSpendCap: true,
            windows: [],
          },
        }),
      ]),
    );
    assert.isUndefined(
      findArgonBackup([
        primary,
        makeProvider(BACKUP_ARGON, {
          usageLimits: {
            credentialFingerprint: "fp-backup",
            zeroSpendCap: false,
            windows: [{ usedPercent: 100, modelIds: [ARGON_MODEL] }],
          },
        }),
      ]),
    );

    // 100% on an unrelated model window -> still accepted
    assert.equal(
      findArgonBackup([
        primary,
        makeProvider(BACKUP_ARGON, {
          usageLimits: {
            credentialFingerprint: "fp-backup",
            zeroSpendCap: false,
            windows: [{ usedPercent: 100, modelIds: ["claude-opus-5-5"] }],
          },
        }),
      ])?.instanceId,
      BACKUP_ARGON,
    );
  });

  it("evaluates checkArgonFailover guards for window, active work, and error class", () => {
    const now = DateTime.makeUnsafe("2026-11-25T00:00:00Z");
    const { run, projection } = makeFailoverFixtures(now);

    assert.isTrue(checkArgonFailover(projection, run, now));

    // Outside failover window
    const expiredRun = {
      ...run,
      completedAt: DateTime.subtract(now, { milliseconds: ARGON_FAILOVER_WINDOW_MS + 1 }),
    } as OrchestrationV2Run;
    assert.isFalse(checkArgonFailover(projection, expiredRun, now));

    // Unfinished command_execution blocks automatic failover
    const withRunningCommand = {
      ...projection,
      turnItems: [
        ...projection.turnItems,
        {
          id: TurnItemId.make("item:cmd"),
          runId: run.id,
          type: "command_execution",
          status: "running",
        },
      ],
    } as unknown as OrchestrationV2ThreadProjection;
    assert.isFalse(checkArgonFailover(withRunningCommand, run, now));

    // Active subagent blocks failover
    const withSubagent = {
      ...projection,
      subagents: [{ runId: run.id, status: "completed" }],
    } as unknown as OrchestrationV2ThreadProjection;
    assert.isFalse(checkArgonFailover(withSubagent, run, now));

    // Non-quota error message blocks failover
    const nonQuotaError = {
      ...projection,
      turnItems: [
        {
          ...projection.turnItems[0]!,
          failure: {
            class: "usage_limit",
            message: "Some other limit",
            retryable: null,
            code: null,
          },
        },
      ],
    } as unknown as OrchestrationV2ThreadProjection;
    assert.isFalse(checkArgonFailover(nonQuotaError, run, now));
  });

  it("builds argonFailoverCommand only for supported runtime modes", () => {
    const backup = makeProvider(BACKUP_ARGON);
    const threadId = ThreadId.make("thread:1");
    const runId = RunId.make("run:1");

    const command = argonFailoverCommand({
      threadId,
      runId,
      mode: "full-access",
      backup,
      brain: "# Brain content",
    });
    assert.isNotNull(command);
    assert.equal(command?.modelSelection?.instanceId, BACKUP_ARGON);
    assert.equal(command?.modelSelection?.model, ARGON_MODEL);
    assert.equal(command?.argonFailoverOfRunId, runId);
    assert.include(command?.text ?? "", "# Brain content");

    const unsupported = argonFailoverCommand({
      threadId,
      runId,
      mode: "plan" as unknown as Parameters<typeof argonFailoverCommand>[0]["mode"],
      backup,
      brain: "# Brain content",
    });
    assert.isNull(unsupported);
  });
});
