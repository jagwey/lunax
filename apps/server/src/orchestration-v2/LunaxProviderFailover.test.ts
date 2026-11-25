// @effect-diagnostics nodeBuiltinImport:off -- Test creates isolated temp directories for failover policy persistence.
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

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
import * as Effect from "effect/Effect";

import {
  DEFAULT_FAILOVER_POLICY,
  LunaxProviderFailoverService,
  buildProviderFailoverCommand,
  canFailoverThread,
  isQuotaOrCapacityFailure,
  layerFromPath,
  selectNextFailoverCandidate,
} from "./LunaxProviderFailover.ts";

function makeProvider(
  instanceId: string,
  driver: string,
  modelSlug: string,
  overrides: Record<string, unknown> = {},
): ServerProvider {
  return {
    instanceId: ProviderInstanceId.make(instanceId),
    driver,
    enabled: true,
    installed: true,
    status: "ready",
    availability: "available",
    auth: { status: "authenticated", email: `${instanceId}@example.com` },
    models: [{ slug: modelSlug, name: modelSlug }],
    supportedRuntimeModes: ["full-access", "approval-required"],
    runtimePaths: { homePath: `/home/${instanceId}` },
    usageLimits: {
      credentialFingerprint: `fp-${instanceId}`,
      zeroSpendCap: false,
      windows: [{ usedPercent: 20 }],
    },
    ...overrides,
  } as unknown as ServerProvider;
}

describe("LunaxProviderFailover", () => {
  it("recognizes quota, rate-limit, and capacity failures", () => {
    assert.isTrue(isQuotaOrCapacityFailure({ class: "usage_limit", message: "limit" }));
    assert.isTrue(isQuotaOrCapacityFailure({ message: "Individual quota reached for model" }));
    assert.isTrue(isQuotaOrCapacityFailure({ code: "429", message: "Rate limit exceeded" }));
    assert.isTrue(isQuotaOrCapacityFailure({ message: "Service capacity exhausted" }));
    assert.isFalse(isQuotaOrCapacityFailure({ class: "network", message: "ECONNRESET" }));
    assert.isFalse(isQuotaOrCapacityFailure(null));
  });

  it("rotates across the ranked multi-provider chain respecting cooldowns, health, and duplicate credentials", () => {
    const claude = makeProvider("claudeAgent", "claudeAgent", "claude-opus-5-5");
    const agy1 = makeProvider("antigravity", "antigravity", "gemini-4-argon");
    const agy2 = makeProvider("antigravity_2", "antigravity", "gemini-4-argon");
    const codex = makeProvider("codex", "codex", "gpt-6.2-sol");
    const providers = [claude, agy1, agy2, codex];
    const nowMs = Date.parse("2026-11-25T10:00:00Z");

    // claudeAgent fails -> selects antigravity
    const first = selectNextFailoverCandidate({
      providers,
      currentInstanceId: "claudeAgent",
      currentModel: "claude-opus-5-5",
      mode: "full-access",
      policy: DEFAULT_FAILOVER_POLICY,
      cooldowns: {},
      nowMs,
    });
    assert.equal(first?.instanceId, "antigravity");
    assert.equal(first?.model, "gemini-4-argon");

    // antigravity fails & antigravity_2 is in cooldown -> skips to codex
    const skipCooldown = selectNextFailoverCandidate({
      providers,
      currentInstanceId: "antigravity",
      currentModel: "gemini-4-argon",
      mode: "full-access",
      policy: DEFAULT_FAILOVER_POLICY,
      cooldowns: {
        antigravity_2: {
          instanceId: "antigravity_2",
          reason: "quota",
          untilIso: "2026-11-25T10:15:00Z",
          untilMs: nowMs + 900_000,
        },
      },
      nowMs,
    });
    assert.equal(skipCooldown?.instanceId, "codex");
    assert.equal(skipCooldown?.model, "gpt-6.2-sol");

    // Same email on same driver is blocked from failover
    const agy2Duplicate = makeProvider("antigravity_2", "antigravity", "gemini-4-argon", {
      auth: { status: "authenticated", email: "antigravity@example.com" },
    });
    const skipDup = selectNextFailoverCandidate({
      providers: [claude, agy1, agy2Duplicate, codex],
      currentInstanceId: "antigravity",
      currentModel: "gemini-4-argon",
      mode: "full-access",
      policy: DEFAULT_FAILOVER_POLICY,
      cooldowns: {},
      nowMs,
    });
    assert.equal(skipDup?.instanceId, "codex");

    // Wrap-around from codex back to healthy claudeAgent
    const wrapped = selectNextFailoverCandidate({
      providers,
      currentInstanceId: "codex",
      currentModel: "gpt-6.2-sol",
      mode: "full-access",
      policy: DEFAULT_FAILOVER_POLICY,
      cooldowns: {},
      nowMs,
    });
    assert.equal(wrapped?.instanceId, "claudeAgent");
    assert.equal(wrapped?.model, "claude-opus-5-5");
  });

  it("enforces thread safety guards and builds checkpointed resume commands", () => {
    const now = DateTime.makeUnsafe("2026-11-25T10:00:00Z");
    const threadId = ThreadId.make("thread:chain-1");
    const runId = RunId.make("run:chain-1");
    const run = {
      id: runId,
      threadId,
      providerInstanceId: ProviderInstanceId.make("claudeAgent"),
      modelSelection: {
        instanceId: ProviderInstanceId.make("claudeAgent"),
        model: "claude-opus-5-5",
      },
      status: "failed",
      completedAt: DateTime.subtract(now, { minutes: 1 }),
    } as unknown as OrchestrationV2Run;
    const projection = {
      thread: {
        id: threadId,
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
          id: TurnItemId.make("item:err"),
          runId,
          type: "error",
          ordinal: 1,
          status: "failed",
          subagentId: null,
          failure: {
            class: "usage_limit",
            message: "429 rate limit exceeded",
            retryable: null,
            code: "429",
          },
        },
      ],
    } as unknown as OrchestrationV2ThreadProjection;

    assert.isTrue(canFailoverThread(projection, run, now));

    const target = {
      provider: makeProvider("antigravity", "antigravity", "gemini-4-argon"),
      instanceId: ProviderInstanceId.make("antigravity"),
      model: "gemini-4-argon",
    };
    const cmd = buildProviderFailoverCommand({
      threadId,
      runId,
      fromInstanceId: "claudeAgent",
      mode: "full-access",
      target,
      brain: "# Shared brain",
      memorySummary: "- (preference) Never use Sonnet",
    });
    assert.isNotNull(cmd);
    assert.equal(cmd?.modelSelection?.instanceId, "antigravity");
    assert.equal(cmd?.modelSelection?.model, "gemini-4-argon");
    assert.include(cmd?.text ?? "", "# Shared brain");
    assert.include(cmd?.text ?? "", "Never use Sonnet");
  });

  it.effect("persists policy updates and tracks/clears provider cooldowns", () =>
    Effect.gen(function* () {
      const dir = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "lunax-failover-test-"));
      const policyPath = NodePath.join(dir, "failover-policy.json");

      try {
        yield* Effect.gen(function* () {
          const service = yield* LunaxProviderFailoverService;
          const initial = yield* service.getPolicy;
          assert.isTrue(initial.enabled);
          assert.equal(initial.chain.length, 4);

          const updated = yield* service.updatePolicy({
            cooldownMs: 30_000,
            chain: [
              { instanceId: "antigravity", model: "gemini-4-argon" },
              { instanceId: "codex", model: "gpt-6.2-sol" },
            ],
          });
          assert.equal(updated.cooldownMs, 30_000);
          assert.equal(updated.chain.length, 2);

          yield* service.recordCooldown("antigravity", "quota_reached", 60_000);
          const cooldowns = yield* service.getCooldowns;
          assert.equal(cooldowns.length, 1);
          assert.equal(cooldowns[0]?.instanceId, "antigravity");

          const agy = makeProvider("antigravity", "antigravity", "gemini-4-argon");
          const codex = makeProvider("codex", "codex", "gpt-6.2-sol");
          const next = yield* service.resolveNextBackup({
            providers: [agy, codex],
            currentInstanceId: "claudeAgent",
            mode: "full-access",
          });
          // antigravity is in cooldown so codex is chosen
          assert.equal(next?.instanceId, "codex");

          yield* service.clearCooldown("antigravity");
          assert.equal((yield* service.getCooldowns).length, 0);
        }).pipe(Effect.provide(layerFromPath(policyPath)));

        // Re-load confirms persistence on disk
        yield* Effect.gen(function* () {
          const service = yield* LunaxProviderFailoverService;
          const loaded = yield* service.getPolicy;
          assert.equal(loaded.cooldownMs, 30_000);
          assert.equal(loaded.chain.length, 2);
        }).pipe(Effect.provide(layerFromPath(policyPath)));
      } finally {
        NodeFS.rmSync(dir, { recursive: true, force: true });
      }
    }),
  );
});
