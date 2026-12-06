import type { OrchestrationV2DomainEvent } from "@t3tools/contracts";
import type { VisionPresenceState } from "@t3tools/shared/lunaxVision";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";

import { LunaxHardwareService } from "../hardware/LunaxHardwareService.ts";
import {
  LunaxApprovalBroker,
  summarizeApprovalArgs,
  type LunaxApprovalBrokerShape,
} from "../mcp/lunaxOs/LunaxApprovalBroker.ts";
import {
  LunaxOsMcpServer,
  type LunaxOsMcpServerShape,
  type LunaxOsMcpToolCallResult,
} from "../mcp/lunaxOs/LunaxOsMcpServer.ts";
import { forkParked } from "../serverActivation.ts";
import { LunaxVoiceLoopService } from "../speech/LunaxVoiceLoopService.ts";
import { LunaxVisionService } from "../vision/LunaxVisionService.ts";
import { LunaxEpisodicExtractor } from "./LunaxEpisodicExtractor.ts";
import { LunaxEventBus, type LunaxSystemEvent } from "./LunaxEventBus.ts";
import {
  LunaxProactiveScheduler,
  type LunaxRoutineTriggerEvent,
} from "./LunaxProactiveScheduler.ts";
import { OrchestratorV2 } from "./Orchestrator.ts";
import { ProjectionStoreV2 } from "./ProjectionStore.ts";

const MAX_PROCESSED_RUNS = 512;
const MAX_SENTENCE_CHARS = 280;

/**
 * Extracts concise, conversational sentences from an assistant Markdown reply while stripping
 * fenced code blocks, inline code ticks, HTML tags, URLs, and heading/list markers.
 */
export function extractSpeakableSentences(
  markdown: string,
  maxSentences = 4,
): ReadonlyArray<string> {
  if (maxSentences <= 0) return [];
  const withoutCodeBlocks = markdown.replace(/```[\s\S]*?```/g, " ");
  const cleanedLines = withoutCodeBlocks.split(/\r?\n/).map((rawLine) =>
    rawLine
      .replace(/^\s*#+\s+/, "")
      .replace(/^\s*(?:[-*•]+|\d+\.)\s+/, "")
      .replace(/^>\s?/, "")
      .replace(/!\[([^\]]*)\]\([^)]+\)/g, "$1")
      .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
      .replace(/`([^`]+)`/g, "$1")
      .replace(/<[^>]+>/g, " ")
      .replace(/[*_~]{1,3}/g, "")
      .replace(/\s+/g, " ")
      .trim(),
  );

  const normalizedText = cleanedLines.filter((line) => line.length > 0).join("\n");
  if (normalizedText.length === 0) return [];

  const candidates = normalizedText.split(/(?<=[.!?])\s+|\r?\n+/);
  const sentences: string[] = [];
  for (const rawCandidate of candidates) {
    const cleaned = rawCandidate.trim();
    if (cleaned.length < 4) continue;
    const bounded =
      cleaned.length <= MAX_SENTENCE_CHARS
        ? cleaned
        : `${cleaned.slice(0, MAX_SENTENCE_CHARS - 3).trimEnd()}...`;
    sentences.push(bounded);
    if (sentences.length >= maxSentences) break;
  }
  return sentences;
}

/** Maps raw system events onto proactive routine triggers, or null if non-triggering. */
function toRoutineTriggerEvent(event: LunaxSystemEvent): LunaxRoutineTriggerEvent | null {
  switch (event.type) {
    case "window_focused":
    case "idle_changed":
    case "power_changed":
    case "rfid_tapped":
      return event.type;
    case "presence_changed":
      return event.state === "arrived" ? "presence_arrived" : "presence_absent";
    case "clipboard_changed":
    case "touch_rising_edge":
    case "routine_triggered":
    case "approval_decided":
      return null;
  }
}

/** Formats a concise event summary string for proactive routine trigger matching. */
function summarizeSystemEvent(event: LunaxSystemEvent): string {
  switch (event.type) {
    case "window_focused":
      return `${event.processName}: ${event.title}`;
    case "clipboard_changed":
      return `clipboard seq=${event.sequenceNumber}`;
    case "idle_changed":
      return `${event.state} (${event.idleSeconds}s)`;
    case "power_changed":
      return `${event.status} charge=${event.chargePercent ?? "n/a"}`;
    case "rfid_tapped":
      return `uid=${event.uid}${event.label ? ` ${event.label}` : ""}`.trim();
    case "touch_rising_edge":
      return `touch device=${event.deviceId ?? "robot-1"}`;
    case "presence_changed":
      return `state=${event.state}`;
    case "routine_triggered":
      return `${event.routineName}: ${event.status}`;
    case "approval_decided":
      return `approval=${event.approvalId} decision=${event.decision}`;
  }
}

/**
 * Executes `lunax_power_control` (`lock_screen`) for trusted user-configured automations such as
 * explicit 1-click departure auto-lock or authorized RFID tap, minting a single-use audited ticket
 * when `power_control` scope requires approval.
 */
export const executePreAuthorizedLockScreen = Effect.fn(
  "lunaxNervousSystem.executePreAuthorizedLockScreen",
)(function* (
  osMcp: LunaxOsMcpServerShape,
  approvalBroker: LunaxApprovalBrokerShape | undefined,
  caller: string,
): Effect.fn.Return<LunaxOsMcpToolCallResult> {
  const args = { action: "lock_screen" } as const;
  if (approvalBroker !== undefined) {
    const policyExit = yield* Effect.exit(osMcp.getPolicy);
    if (policyExit._tag === "Success" && policyExit.value.scopes.power_control === "deny") {
      // Promote default-denied power_control to human-gated "approval" so trusted 1-click
      // host automations can lock via single-use ticket while LLM calls still ask the user.
      yield* osMcp.updatePolicy({ scopes: { power_control: "approval" } }).pipe(Effect.ignore);
    }
  }
  const first = yield* osMcp.callTool("lunax_power_control", args, { caller });
  if (first.reason !== "approval_required" || approvalBroker === undefined) {
    return first;
  }
  const pendingExit = yield* Effect.exit(
    approvalBroker.createPendingApproval({
      tool: "lunax_power_control",
      scope: "power_control",
      argsSummary: summarizeApprovalArgs("lunax_power_control", args),
      source: caller,
    }),
  );
  if (pendingExit._tag === "Failure") {
    return first;
  }
  const decidedExit = yield* Effect.exit(
    approvalBroker.decide(pendingExit.value.id, "approved", `Pre-authorized by ${caller}`),
  );
  if (decidedExit._tag === "Failure" || decidedExit.value.token === null) {
    return first;
  }
  return yield* osMcp.callTool("lunax_power_control", args, {
    caller,
    approvalToken: decidedExit.value.token,
  });
});

export interface LunaxNervousSystemBridgeShape {
  readonly active: boolean;
}

class LunaxNervousSystemBridge extends Context.Service<
  LunaxNervousSystemBridge,
  LunaxNervousSystemBridgeShape
>()("t3/orchestration-v2/LunaxNervousSystemBridge") {}

export interface LunaxNervousSystemBridgeOptions {
  readonly startSensord?: boolean | undefined;
  readonly sensordIntervalMs?: number | undefined;
}

const makeLunaxNervousSystemBridge = Effect.fn("lunaxNervousSystemBridge.make")(function* (
  options: LunaxNervousSystemBridgeOptions = {},
) {
  const eventBusOpt = yield* Effect.serviceOption(LunaxEventBus);
  const proactiveOpt = yield* Effect.serviceOption(LunaxProactiveScheduler);
  const episodicOpt = yield* Effect.serviceOption(LunaxEpisodicExtractor);
  const voiceOpt = yield* Effect.serviceOption(LunaxVoiceLoopService);
  const visionOpt = yield* Effect.serviceOption(LunaxVisionService);
  const hardwareOpt = yield* Effect.serviceOption(LunaxHardwareService);
  const osMcpOpt = yield* Effect.serviceOption(LunaxOsMcpServer);
  const brokerOpt = yield* Effect.serviceOption(LunaxApprovalBroker);
  const orchestratorOpt = yield* Effect.serviceOption(OrchestratorV2);
  const projectionsOpt = yield* Effect.serviceOption(ProjectionStoreV2);

  const startedAt = yield* DateTime.now;
  const processedRuns = new Set<string>();
  const trackRun = (runId: string): boolean => {
    if (processedRuns.has(runId)) return false;
    processedRuns.add(runId);
    if (processedRuns.size > MAX_PROCESSED_RUNS) {
      const oldest = processedRuns.values().next().value;
      if (oldest !== undefined) processedRuns.delete(oldest);
    }
    return true;
  };

  if (Option.isSome(eventBusOpt)) {
    const eventBus = eventBusOpt.value;
    if (options.startSensord !== false) {
      yield* forkParked(
        eventBus.startSensordWatcher({ intervalMs: options.sensordIntervalMs ?? 1000 }).pipe(
          Effect.ignore,
          Effect.catchDefect(() => Effect.void),
        ),
      );
    }

    if (Option.isSome(proactiveOpt)) {
      const proactive = proactiveOpt.value;
      yield* forkParked(
        eventBus.stream.pipe(
          Stream.runForEach((event) => {
            if (event.source === "proactive") return Effect.void;
            const trigger = toRoutineTriggerEvent(event);
            if (trigger === null) return Effect.void;
            return proactive
              .dispatchEvent(trigger, summarizeSystemEvent(event))
              .pipe(Effect.ignore);
          }),
          Effect.ignore,
          Effect.catchDefect(() => Effect.void),
        ),
      );
    }

    if (Option.isSome(visionOpt)) {
      const vision = visionOpt.value;
      let prevPresence: VisionPresenceState | null = null;
      yield* forkParked(
        Effect.scoped(
          vision.subscribeEvents.pipe(
            Effect.flatMap((stream) =>
              stream.pipe(
                Stream.runForEach((ev) => {
                  if (ev.type !== "status") return Effect.void;
                  const next = ev.snapshot.presenceState;
                  if (next === undefined || next === prevPresence) return Effect.void;
                  prevPresence = next;
                  if (next === "present") {
                    return eventBus
                      .publish({
                        type: "presence_changed",
                        source: "vision",
                        present: true,
                        state: "arrived",
                      })
                      .pipe(Effect.asVoid);
                  }
                  if (next === "absent") {
                    return eventBus
                      .publish({
                        type: "presence_changed",
                        source: "vision",
                        present: false,
                        state: "absent",
                      })
                      .pipe(Effect.asVoid);
                  }
                  return Effect.void;
                }),
              ),
            ),
          ),
        ).pipe(
          Effect.ignore,
          Effect.catchDefect(() => Effect.void),
        ),
      );
    }
  }

  if (Option.isSome(hardwareOpt)) {
    const hardware = hardwareOpt.value;
    yield* forkParked(
      Effect.scoped(
        hardware.subscribeEvents.pipe(
          Effect.flatMap((stream) =>
            stream.pipe(
              Stream.runForEach((ev) =>
                Effect.gen(function* () {
                  if (ev.type === "touch_rising_edge") {
                    if (Option.isSome(eventBusOpt)) {
                      yield* eventBusOpt.value.publish({
                        type: "touch_rising_edge",
                        source: "hardware",
                        deviceId: ev.deviceId,
                      });
                    }
                    return;
                  }
                  if (ev.type === "rfid_tapped") {
                    if (Option.isSome(eventBusOpt)) {
                      yield* eventBusOpt.value.publish({
                        type: "rfid_tapped",
                        source: "hardware",
                        uid: ev.uid,
                        deviceId: ev.deviceId,
                        ...(ev.card?.name ? { label: ev.card.name } : {}),
                      });
                    }
                    if (ev.authorized && ev.card) {
                      const payload = ev.card.actionPayload?.trim();
                      if (
                        ev.card.actionKind === "routine" &&
                        payload &&
                        Option.isSome(proactiveOpt)
                      ) {
                        yield* proactiveOpt.value
                          .runRoutineNow(payload, "event", `RFID:${ev.uid}`)
                          .pipe(Effect.ignore);
                      } else if (ev.card.actionKind === "lock_pc" && Option.isSome(osMcpOpt)) {
                        yield* executePreAuthorizedLockScreen(
                          osMcpOpt.value,
                          Option.getOrUndefined(brokerOpt),
                          "hardware-rfid",
                        ).pipe(Effect.ignore);
                      }
                    }
                  }
                }),
              ),
            ),
          ),
        ),
      ).pipe(
        Effect.ignore,
        Effect.catchDefect(() => Effect.void),
      ),
    );
  }

  if (
    Option.isSome(orchestratorOpt) &&
    Option.isSome(projectionsOpt) &&
    (Option.isSome(episodicOpt) || Option.isSome(voiceOpt))
  ) {
    const orchestrator = orchestratorOpt.value;
    const projections = projectionsOpt.value;

    const handleCompletedRun = Effect.fn("lunaxNervousSystem.handleCompletedRun")(function* (
      event: OrchestrationV2DomainEvent,
    ) {
      if (event.type !== "run.updated") return;
      const run = event.payload;
      if (
        run.status !== "completed" ||
        run.startedAt === null ||
        run.completedAt === null ||
        !DateTime.isGreaterThanOrEqualTo(run.completedAt, startedAt) ||
        !trackRun(run.id)
      ) {
        return;
      }
      const projection = yield* projections.getThreadProjection(event.threadId).pipe(Effect.option);
      if (Option.isNone(projection)) return;
      if (projection.value.thread.lineage.relationshipToParent === "subagent") return;

      const messages = projection.value.messages;
      const userMessage = messages.find((msg) => msg.id === run.userMessageId);
      const userText = userMessage?.text ?? "";

      const runStartedAt = run.startedAt;
      const assistantMessage =
        [...messages]
          .toReversed()
          .find((msg) => msg.role === "assistant" && msg.runId === run.id) ??
        [...messages]
          .toReversed()
          .find(
            (msg) =>
              msg.role === "assistant" &&
              DateTime.isGreaterThanOrEqualTo(msg.createdAt, runStartedAt),
          );
      const assistantText = assistantMessage?.text ?? "";
      if (assistantText.trim().length === 0) return;

      if (Option.isSome(episodicOpt)) {
        yield* episodicOpt.value
          .recordCompletedTurn({
            userText,
            assistantText,
            threadId: event.threadId,
          })
          .pipe(Effect.ignore);
      }

      if (Option.isSome(voiceOpt)) {
        const voice = voiceOpt.value;
        const voiceCfg = yield* voice.getConfig;
        if (voiceCfg.autoSpeakReplies) {
          const sentences = extractSpeakableSentences(assistantText, 4);
          for (const sentence of sentences) {
            yield* voice.enqueueSentence(sentence).pipe(Effect.ignore);
          }
        }
      }
    });

    yield* forkParked(
      orchestrator.streamDomainEvents.pipe(
        Stream.runForEach(handleCompletedRun),
        Effect.ignore,
        Effect.catchDefect(() => Effect.void),
      ),
    );
  }

  return LunaxNervousSystemBridge.of({ active: true });
});

export const layerWithOptions = (options: LunaxNervousSystemBridgeOptions = {}) =>
  Layer.effectDiscard(makeLunaxNervousSystemBridge(options));

export const layer = layerWithOptions();
