import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";

import { ProviderRegistry } from "../provider/ProviderRegistry.ts";
import { Scheduler } from "../scheduling/Scheduler.ts";
import {
  ARGON_FAILOVER_WINDOW_MS,
  argonFailoverCommand,
  findArgonBackup,
} from "./LunaxArgonFailover.ts";
import { lunaxBrainPath, readLunaxBrain } from "./LunaxBrain.ts";
import { LunaxMemoryStore, formatMemoriesForPrompt } from "./LunaxMemoryStore.ts";
import {
  LunaxProviderFailoverService,
  buildProviderFailoverCommand,
  canFailoverThread,
} from "./LunaxProviderFailover.ts";
import { ProjectionStoreV2 } from "./ProjectionStore.ts";
import { ThreadManagementService } from "./ThreadManagementService.ts";

export const layer = Layer.effectDiscard(
  Effect.gen(function* () {
    const brainPath = yield* lunaxBrainPath;
    if (brainPath === null) return;

    const scheduler = yield* Scheduler;
    const registry = yield* ProviderRegistry;
    const projections = yield* ProjectionStoreV2;
    const threads = yield* ThreadManagementService;
    const failoverServiceOpt = yield* Effect.serviceOption(LunaxProviderFailoverService);
    const memoryStoreOpt = yield* Effect.serviceOption(LunaxMemoryStore);

    yield* scheduler.register(
      "lunax-argon-failover",
      Effect.gen(function* () {
        const providers = yield* registry.getProviders;
        const now = yield* DateTime.now;
        const policy = Option.isSome(failoverServiceOpt)
          ? yield* failoverServiceOpt.value.getPolicy
          : null;
        if (policy && !policy.enabled) return;

        const windowMs = policy?.windowMs ?? ARGON_FAILOVER_WINDOW_MS;
        const candidates = yield* projections.getLimitRecoveryCandidates({
          now,
          autoResume: false,
          snooze: false,
          argonFailoverSince: DateTime.subtract(now, { milliseconds: windowMs }),
        });
        const eligible = candidates.filter(
          (thread) => thread.argonFailoverRuntimeMode !== undefined && thread.latestRunId !== null,
        );
        if (eligible.length === 0) return;

        const brain = yield* readLunaxBrain(brainPath);
        if (brain === null) return;

        const memorySummary = Option.isSome(memoryStoreOpt)
          ? formatMemoriesForPrompt(
              yield* memoryStoreOpt.value
                .recallForPrompt("failover active task plan", { limit: 4, maxChars: 1_000 })
                .pipe(Effect.orElseSucceed(() => [])),
              1_000,
            )
          : "";

        for (const thread of eligible) {
          if (thread.argonFailoverRuntimeMode === undefined || thread.latestRunId === null)
            continue;

          if (Option.isSome(failoverServiceOpt)) {
            const projection = yield* projections
              .getThreadProjection(thread.id)
              .pipe(Effect.option);
            const failedRun = Option.isSome(projection)
              ? projection.value.runs.find((run) => run.id === thread.latestRunId)
              : undefined;
            if (
              Option.isSome(projection) &&
              failedRun &&
              canFailoverThread(projection.value, failedRun, now, windowMs)
            ) {
              const target = yield* failoverServiceOpt.value.resolveNextBackup({
                providers,
                currentInstanceId: failedRun.providerInstanceId,
                currentModel: failedRun.modelSelection.model,
                mode: thread.argonFailoverRuntimeMode,
              });
              if (target) {
                yield* failoverServiceOpt.value.recordCooldown(
                  failedRun.providerInstanceId,
                  "quota_exhausted",
                );
                const command = buildProviderFailoverCommand({
                  threadId: thread.id,
                  runId: thread.latestRunId,
                  fromInstanceId: failedRun.providerInstanceId,
                  mode: thread.argonFailoverRuntimeMode,
                  target,
                  brain,
                  memorySummary,
                });
                if (command !== null) {
                  yield* threads.dispatch(command).pipe(
                    Effect.catch((error) =>
                      Effect.logWarning("lunax.provider-failover.dispatch-failed", {
                        threadId: thread.id,
                        target: target.instanceId,
                        error,
                      }),
                    ),
                  );
                  continue;
                }
              }
            }
          }

          // Fallback to direct Argon backup path when failover service isn't mounted.
          const backup = findArgonBackup(providers);
          if (!backup) continue;
          const command = argonFailoverCommand({
            threadId: thread.id,
            runId: thread.latestRunId,
            mode: thread.argonFailoverRuntimeMode,
            backup,
            brain,
          });
          if (command === null) continue;
          yield* threads.dispatch(command).pipe(
            Effect.catch((error) =>
              Effect.logWarning("lunax.argon-failover.dispatch-failed", {
                threadId: thread.id,
                error,
              }),
            ),
          );
        }
      }),
    );
  }),
);
