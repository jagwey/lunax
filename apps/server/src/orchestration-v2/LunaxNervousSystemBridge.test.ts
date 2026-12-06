// @effect-diagnostics nodeBuiltinImport:off -- Test creates isolated temp directories for approval/routine stores.
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import * as NodeServices from "@effect/platform-node/NodeServices";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";

import {
  LunaxApprovalBroker,
  layerTest as approvalBrokerLayerTest,
} from "../mcp/lunaxOs/LunaxApprovalBroker.ts";
import {
  LunaxOsMcpServer,
  layerWithOptions as osMcpLayerWithOptions,
} from "../mcp/lunaxOs/LunaxOsMcpServer.ts";
import { LunaxEventBus, layerFromConfig as eventBusLayer } from "./LunaxEventBus.ts";
import {
  executePreAuthorizedLockScreen,
  extractSpeakableSentences,
  layerWithOptions as bridgeLayerWithOptions,
} from "./LunaxNervousSystemBridge.ts";
import {
  LunaxProactiveScheduler,
  layerFromConfig as proactiveLayerFromConfig,
} from "./LunaxProactiveScheduler.ts";

describe("LunaxNervousSystemBridge", () => {
  it("extractSpeakableSentences strips code blocks, links, and markdown noise cleanly", () => {
    const markdown = [
      "## Build Finished",
      "",
      "All checks passed in [LunaxServer](file:///C:/repo/server.ts). Here is the summary:",
      "",
      "```ts",
      "const secret = 42;",
      "console.log(secret);",
      "```",
      "",
      "- Updated `LunaxVoiceLoopService` for **hybrid TTS**.",
      "Ready for deployment! What should we test next?",
    ].join("\n");

    const sentences = extractSpeakableSentences(markdown, 3);
    expect(sentences).toEqual([
      "Build Finished",
      "All checks passed in LunaxServer.",
      "Here is the summary:",
    ]);
    expect(sentences.join(" ")).not.toContain("const secret");
    expect(sentences.join(" ")).not.toContain("file:///");
  });

  it.effect(
    "executePreAuthorizedLockScreen mints a single-use approval ticket when power_control requires approval",
    () =>
      Effect.gen(function* () {
        const dir = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "lunax-bridge-lock-"));
        const calls: Array<{ command: string; args: readonly string[] }> = [];
        try {
          yield* Effect.gen(function* () {
            const osMcp = yield* LunaxOsMcpServer;
            const broker = yield* LunaxApprovalBroker;

            const result = yield* executePreAuthorizedLockScreen(osMcp, broker, "vision-autolock");
            expect(result.ok).toBe(true);
            expect(result.reason).toBe("approved_once");
            expect(calls).toHaveLength(1);
            expect((yield* osMcp.getPolicy).scopes.power_control).toBe("approval");

            const approvals = yield* broker.listApprovals();
            expect(approvals).toHaveLength(1);
            expect(approvals[0]).toMatchObject({
              tool: "lunax_power_control",
              scope: "power_control",
              source: "vision-autolock",
              status: "approved",
            });
          }).pipe(
            Effect.provide(
              osMcpLayerWithOptions({
                baseDir: dir,
                platform: "win32",
                nativeBinaryPath: null,
                runner: {
                  run: (req) =>
                    Effect.sync(() => {
                      calls.push({ command: req.command, args: req.args });
                      return { stdout: "locked", stderr: "", exitCode: 0, timedOut: false };
                    }),
                },
              }).pipe(
                Layer.provideMerge(approvalBrokerLayerTest()),
                Layer.provide(NodeServices.layer),
              ),
            ),
          );
        } finally {
          NodeFS.rmSync(dir, { recursive: true, force: true });
        }
      }),
  );

  it.effect(
    "forwards non-proactive EventBus events to LunaxProactiveScheduler and skips source='proactive'",
    () =>
      Effect.gen(function* () {
        const dir = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "lunax-bridge-events-"));
        const storePath = NodePath.join(dir, "routines.json");
        try {
          const eventBusBase = eventBusLayer({ startSensordWatcher: false });
          const proactiveBase = proactiveLayerFromConfig({ storePath, eventCooldownMs: 0 }).pipe(
            Layer.provideMerge(eventBusBase),
          );
          const fullLayer = bridgeLayerWithOptions({ startSensord: false }).pipe(
            Layer.provideMerge(proactiveBase),
          );

          yield* Effect.gen(function* () {
            const eventBus = yield* LunaxEventBus;
            const proactive = yield* LunaxProactiveScheduler;

            yield* proactive.upsertRoutine({
              name: "Departure Greeting",
              kind: "daily_briefing",
              enabled: true,
              requiresApproval: false,
              triggerEvent: "presence_absent",
              triggerMatch: "state=absent",
            });

            const triggeredFiber = yield* eventBus.stream.pipe(
              Stream.filter((ev) => ev.type === "routine_triggered"),
              Stream.runHead,
              Effect.forkChild,
            );

            // Yield so both the bridge subscriber and triggered listener attach to PubSub.
            yield* Effect.yieldNow;

            // Event from source='proactive' must be ignored to avoid loops.
            yield* eventBus.publish({
              type: "presence_changed",
              source: "proactive",
              present: false,
              state: "absent",
            });
            yield* Effect.yieldNow;
            expect((yield* proactive.getSnapshot).runs).toHaveLength(0);

            // Event from source='vision' triggers the matching routine once.
            yield* eventBus.publish({
              type: "presence_changed",
              source: "vision",
              present: false,
              state: "absent",
            });
            const triggeredEvent = Option.getOrThrow(yield* Fiber.join(triggeredFiber));
            expect(triggeredEvent.type).toBe("routine_triggered");

            const snapshot = yield* proactive.getSnapshot;
            expect(snapshot.runs.some((run) => run.routineName === "Departure Greeting")).toBe(
              true,
            );
          }).pipe(Effect.provide(fullLayer));
        } finally {
          NodeFS.rmSync(dir, { recursive: true, force: true });
        }
      }),
  );
});
