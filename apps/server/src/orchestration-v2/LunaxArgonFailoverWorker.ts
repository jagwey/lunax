import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import { ProviderRegistry } from "../provider/ProviderRegistry.ts";
import { Scheduler } from "../scheduling/Scheduler.ts";
import {
  ARGON_FAILOVER_WINDOW_MS,
  argonFailoverCommand,
  findArgonBackup,
} from "./LunaxArgonFailover.ts";
import { lunaxBrainPath, readLunaxBrain } from "./LunaxBrain.ts";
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

    yield* scheduler.register(
      "lunax-argon-failover",
      Effect.gen(function* () {
        const backup = findArgonBackup(yield* registry.getProviders);
        if (!backup) return;
        const now = yield* DateTime.now;
        const candidates = yield* projections.getLimitRecoveryCandidates({
          now,
          autoResume: false,
          snooze: false,
          argonFailoverSince: DateTime.subtract(now, { milliseconds: ARGON_FAILOVER_WINDOW_MS }),
        });
        const eligible = candidates.filter(
          (thread) => thread.argonFailoverRuntimeMode !== undefined && thread.latestRunId !== null,
        );
        if (eligible.length === 0) return;
        const brain = yield* readLunaxBrain(brainPath);
        if (brain === null) return;
        for (const thread of eligible) {
          if (thread.argonFailoverRuntimeMode === undefined || thread.latestRunId === null)
            continue;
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
