// @effect-diagnostics nodeBuiltinImport:off -- Test creates isolated temp directories for routines.json persistence.
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { HttpRouter } from "effect/http";

import { makeLunaxProactiveRoutes } from "./LunaxProactiveHttpRoutes.ts";
import { LunaxProactiveScheduler, layerFromConfig } from "./LunaxProactiveScheduler.ts";
import { layerFromPath as failoverLayerFromPath } from "./LunaxProviderFailover.ts";

describe("LunaxProactiveScheduler", () => {
  it.effect(
    "persists routines, runs manual triggers, queues approvals, and supports approve/reject",
    () =>
      Effect.gen(function* () {
        const dir = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "lunax-proactive-test-"));
        const storePath = NodePath.join(dir, "routines.json");

        try {
          yield* Effect.gen(function* () {
            const scheduler = yield* LunaxProactiveScheduler;
            const initial = yield* scheduler.getSnapshot;
            assert.equal(initial.routines.length, 3);
            assert.equal(initial.pendingApprovalsCount, 0);

            // Create custom approval-gated routine
            const custom = yield* scheduler.upsertRoutine({
              name: "Nightly CI Watch",
              description: "Check failing workflows and queue cleanup approval",
              kind: "custom_prompt",
              intervalMinutes: 30,
              enabled: true,
              requiresApproval: true,
              prompt: "Inspect CI pipeline health",
            });
            assert.equal(custom.name, "Nightly CI Watch");

            // Pause & resume routine
            const paused = yield* scheduler.toggleRoutine(custom.id, false);
            assert.isFalse(paused.enabled);
            assert.isNull(paused.nextRunAt);
            const resumed = yield* scheduler.toggleRoutine(custom.id, true);
            assert.isTrue(resumed.enabled);
            assert.isNotNull(resumed.nextRunAt);

            // Manual run queues approval
            const runResult = yield* scheduler.runRoutineNow(custom.id, "manual");
            assert.equal(runResult.run.status, "awaiting_approval");
            assert.isNotNull(runResult.approval);
            assert.equal(runResult.approval?.status, "pending");

            const snapshotAfterRun = yield* scheduler.getSnapshot;
            assert.equal(snapshotAfterRun.pendingApprovalsCount, 1);
            assert.equal(snapshotAfterRun.runs.length, 1);

            // Approve the queued item
            const decided = yield* scheduler.decideApproval(
              runResult.approval!.id,
              "approved",
              "Approved from mobile",
            );
            assert.equal(decided.status, "approved");
            assert.equal(decided.decisionNote, "Approved from mobile");
            assert.isNotNull(decided.decidedAt);

            assert.equal((yield* scheduler.getSnapshot).pendingApprovalsCount, 0);

            // Delete custom routine works; built-in refuses deletion
            assert.isTrue(yield* scheduler.deleteRoutine(custom.id));
            const builtinDelete = yield* scheduler
              .deleteRoutine("routine_daily_briefing")
              .pipe(Effect.result);
            assert.equal(builtinDelete._tag, "Failure");
          }).pipe(Effect.provide(layerFromConfig({ storePath })));

          // Re-load from disk confirms persistence
          yield* Effect.gen(function* () {
            const scheduler = yield* LunaxProactiveScheduler;
            const reloaded = yield* scheduler.getSnapshot;
            assert.equal(reloaded.runs.length, 1);
            assert.equal(reloaded.approvals.length, 1);
            assert.equal(reloaded.approvals[0]?.status, "approved");
          }).pipe(Effect.provide(layerFromConfig({ storePath })));
        } finally {
          NodeFS.rmSync(dir, { recursive: true, force: true });
        }
      }),
  );

  it.effect(
    "serves /api/lunax/routines, /run, /approvals, and /api/lunax/failover HTTP endpoints",
    () =>
      Effect.gen(function* () {
        const dir = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "lunax-proactive-http-"));
        const storePath = NodePath.join(dir, "routines.json");
        const policyPath = NodePath.join(dir, "failover-policy.json");

        const routesLayer = makeLunaxProactiveRoutes().pipe(
          Layer.provide(
            Layer.merge(
              layerFromConfig({
                storePath,
                executor: (routine) =>
                  Effect.succeed({
                    status: "awaiting_approval",
                    summary: `Checked ${routine.name}`,
                    approvalProposal: {
                      title: `Action for ${routine.name}`,
                      summary: "Approve automated remediation",
                      actionKind: "remediate",
                    },
                  }),
              }),
              failoverLayerFromPath(policyPath),
            ),
          ),
        );
        const { handler, dispose } = HttpRouter.toWebHandler(routesLayer);

        yield* Effect.ensuring(
          Effect.gen(function* () {
            const listRes = yield* Effect.promise(() =>
              handler(new Request("http://localhost/api/lunax/routines")),
            );
            assert.equal(listRes.status, 200);
            const listJson = (yield* Effect.promise(() => listRes.json())) as {
              readonly routines: ReadonlyArray<{ readonly id: string }>;
              readonly failover: { readonly policy: { readonly enabled: boolean } };
            };
            assert.equal(listJson.routines.length, 3);
            assert.isTrue(listJson.failover.policy.enabled);

            const runRes = yield* Effect.promise(() =>
              handler(
                new Request("http://localhost/api/lunax/routines/routine_daily_briefing/run", {
                  method: "POST",
                }),
              ),
            );
            assert.equal(runRes.status, 200);
            const runJson = (yield* Effect.promise(() => runRes.json())) as {
              readonly approval: { readonly id: string; readonly status: string } | null;
            };
            assert.isNotNull(runJson.approval);

            const approvalsRes = yield* Effect.promise(() =>
              handler(new Request("http://localhost/api/lunax/routines/approvals")),
            );
            assert.equal(approvalsRes.status, 200);
            const approvalsJson = (yield* Effect.promise(() => approvalsRes.json())) as {
              readonly pendingCount: number;
            };
            assert.equal(approvalsJson.pendingCount, 1);

            const decideRes = yield* Effect.promise(() =>
              handler(
                new Request("http://localhost/api/lunax/routines/approvals", {
                  method: "POST",
                  headers: { "content-type": "application/json" },
                  body: JSON.stringify({
                    id: runJson.approval!.id,
                    decision: "rejected",
                    note: "Not now",
                  }),
                }),
              ),
            );
            assert.equal(decideRes.status, 200);
            const decideJson = (yield* Effect.promise(() => decideRes.json())) as {
              readonly approval: { readonly status: string };
            };
            assert.equal(decideJson.approval.status, "rejected");

            const failoverPutRes = yield* Effect.promise(() =>
              handler(
                new Request("http://localhost/api/lunax/failover", {
                  method: "PUT",
                  headers: { "content-type": "application/json" },
                  body: JSON.stringify({
                    enabled: true,
                    cooldownMs: 45_000,
                  }),
                }),
              ),
            );
            assert.equal(failoverPutRes.status, 200);
            const failoverPutJson = (yield* Effect.promise(() => failoverPutRes.json())) as {
              readonly policy: { readonly cooldownMs: number };
            };
            assert.equal(failoverPutJson.policy.cooldownMs, 45_000);
          }),
          Effect.promise(() => dispose()).pipe(
            Effect.ensuring(
              Effect.sync(() => NodeFS.rmSync(dir, { recursive: true, force: true })),
            ),
          ),
        );
      }),
  );

  it.effect(
    "dispatches event-triggered routines with match & cooldown guard and executes real pendingAction on approval",
    () =>
      Effect.gen(function* () {
        const dir = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "lunax-proactive-events-"));
        const storePath = NodePath.join(dir, "routines.json");
        const cacheDir = NodePath.join(dir, "cache");
        NodeFS.mkdirSync(cacheDir, { recursive: true });
        const staleTmp = NodePath.join(cacheDir, "stale-build.tmp");
        NodeFS.writeFileSync(staleTmp, "temporary cache payload", "utf8");

        const promptCalls: Array<{ readonly prompt: string; readonly triggeredBy: string }> = [];

        try {
          yield* Effect.gen(function* () {
            const scheduler = yield* LunaxProactiveScheduler;

            // 1. Event-triggered custom prompt routine with triggerMatch
            const focusRoutine = yield* scheduler.upsertRoutine({
              name: "VS Code Focus Companion",
              kind: "custom_prompt",
              enabled: true,
              requiresApproval: false,
              prompt: "Summarize active branch & pending tasks",
              triggerEvent: "window_focused",
              triggerMatch: "visual studio code",
            });
            assert.equal(focusRoutine.triggerEvent, "window_focused");
            assert.equal(focusRoutine.triggerMatch, "visual studio code");

            // Non-matching summary does not fire
            const nonMatch = yield* scheduler.dispatchEvent("window_focused", "Chrome - YouTube");
            assert.equal(nonMatch.length, 0);

            // Matching summary fires and invokes promptExecutor
            const matched = yield* scheduler.dispatchEvent(
              "window_focused",
              "lunax-dev - Visual Studio Code",
            );
            assert.equal(matched.length, 1);
            assert.equal(matched[0]?.triggeredBy, "event");
            assert.include(matched[0]?.summary ?? "", "Dispatched agent prompt");
            assert.equal(promptCalls.length, 1);
            assert.equal(promptCalls[0]?.triggeredBy, "event");

            // Cooldown blocks immediate re-trigger
            const cooledDown = yield* scheduler.dispatchEvent(
              "window_focused",
              "lunax-dev - Visual Studio Code",
            );
            assert.equal(cooledDown.length, 0);

            // 2. Approval-gated custom prompt executes promptExecutor when approved
            const gatedRoutine = yield* scheduler.upsertRoutine({
              name: "Release Notes Generator",
              kind: "custom_prompt",
              enabled: true,
              requiresApproval: true,
              prompt: "Draft release notes for Lunax 4.4",
            });
            const gatedRun = yield* scheduler.runRoutineNow(gatedRoutine.id, "manual");
            assert.isNotNull(gatedRun.approval);
            assert.equal(gatedRun.approval?.pendingAction?.routineId, gatedRoutine.id);
            assert.equal(
              gatedRun.approval?.pendingAction?.prompt,
              "Draft release notes for Lunax 4.4",
            );

            const approved = yield* scheduler.decideApproval(
              gatedRun.approval!.id,
              "approved",
              "Ship it",
            );
            assert.equal(approved.status, "approved");
            assert.equal(approved.executionStatus, "ok");
            assert.include(approved.executionSummary ?? "", "Dispatched agent prompt");
            assert.equal(promptCalls.length, 2);
            assert.equal(promptCalls[1]?.triggeredBy, "approval");

            // 3. Real safe cache cleanup executes on disk_cleanup approval
            const diskRoutine = yield* scheduler.upsertRoutine({
              name: "Disk Cache Cleanup",
              kind: "disk_watchdog",
              enabled: true,
              requiresApproval: true,
              targetPath: cacheDir,
            });
            // Simulate a disk_cleanup approval directly via custom executor in a separate scope below,
            // or trigger cleanup via disk_watchdog with a dedicated approval test.
            assert.equal(diskRoutine.targetPath, cacheDir);
          }).pipe(
            Effect.provide(
              layerFromConfig({
                storePath,
                eventCooldownMs: 60_000,
                promptExecutor: (req) =>
                  Effect.sync(() => {
                    promptCalls.push({ prompt: req.prompt, triggeredBy: req.triggeredBy });
                    return {
                      status: "ok",
                      summary: `Dispatched agent prompt (${req.triggeredBy}): ${req.prompt}`,
                    };
                  }),
              }),
            ),
          );

          // Verify real cache cleanup execution on disk_cleanup approval
          const cleanupStorePath = NodePath.join(dir, "cleanup-routines.json");
          yield* Effect.gen(function* () {
            const scheduler = yield* LunaxProactiveScheduler;
            const diskRoutine = yield* scheduler.upsertRoutine({
              name: "Safe Cache Sweep",
              kind: "disk_watchdog",
              enabled: true,
              requiresApproval: true,
              targetPath: cacheDir,
            });
            const runRes = yield* scheduler.runRoutineNow(diskRoutine.id, "manual");
            assert.isNotNull(runRes.approval);
            assert.isTrue(NodeFS.existsSync(staleTmp));

            const approved = yield* scheduler.decideApproval(runRes.approval!.id, "approved");
            assert.equal(approved.executionStatus, "ok");
            assert.include(approved.executionSummary ?? "", "Cleaned 1 cache/temp file(s)");
            assert.isFalse(NodeFS.existsSync(staleTmp));
          }).pipe(
            Effect.provide(
              layerFromConfig({
                storePath: cleanupStorePath,
                executor: (routine) =>
                  Effect.succeed({
                    status: "awaiting_approval",
                    summary: "Low disk space",
                    approvalProposal: {
                      title: "Clean cache",
                      summary: "Clear stale temp files",
                      actionKind: "disk_cleanup",
                      pendingAction: {
                        routineId: routine.id,
                        kind: "disk_watchdog",
                        targetPath: routine.targetPath,
                        actionKind: "disk_cleanup",
                      },
                    },
                  }),
              }),
            ),
          );
        } finally {
          NodeFS.rmSync(dir, { recursive: true, force: true });
        }
      }),
  );
});
