import * as NodeServices from "@effect/platform-node/NodeServices";
import { describe, expect, it } from "@effect/vitest";
import { EnvironmentId, ProviderInstanceId, ThreadId } from "@t3tools/contracts";
import { McpServer } from "effect/ai";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";

import { AnalyticsService } from "../../../telemetry/AnalyticsService.ts";
import {
  LunaxHardwareError,
  LunaxHardwareService,
} from "../../../hardware/LunaxHardwareService.ts";
import {
  LunaxMemoryStore,
  type LunaxMemoryRecord,
} from "../../../orchestration-v2/LunaxMemoryStore.ts";
import * as ThreadCommandExecutor from "../../../orchestration-v2/ThreadCommandExecutor.ts";
import * as ThreadManagement from "../../../orchestration-v2/ThreadManagementService.ts";
import {
  LunaxVoiceLoopError,
  LunaxVoiceLoopService,
} from "../../../speech/LunaxVoiceLoopService.ts";
import { LunaxVisionError, LunaxVisionService } from "../../../vision/LunaxVisionService.ts";
import * as LunaxApprovalBroker from "../../lunaxOs/LunaxApprovalBroker.ts";
import {
  LunaxOsMcpServer,
  type LunaxOsMcpToolCallResult,
  type LunaxOsToolCallOptions,
} from "../../lunaxOs/LunaxOsMcpServer.ts";
import * as McpHttpServer from "../../McpHttpServer.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { liveThreadShell } from "../../McpToolAccess.testkit.ts";
import * as LunaxHandlers from "./handlers.ts";
import { LunaxToolkit } from "./tools.ts";

const environmentId = EnvironmentId.make("environment:lunax");
const threadId = ThreadId.make("thread:lunax");

const osCall = (
  tool: string,
  overrides: Partial<LunaxOsMcpToolCallResult> = {},
): LunaxOsMcpToolCallResult => ({
  ok: true,
  tool,
  scope: "read_context",
  decision: "allow",
  reason: "scope_allowed",
  outcome: "ok",
  durationMs: 1,
  isError: false,
  content: [{ type: "text", text: `${tool} ok` }],
  auditId: "audit-1",
  ...overrides,
});

const contextLayer = (access?: "read-only") =>
  Layer.mergeAll(
    ThreadCommandExecutor.layer,
    Layer.succeed(McpInvocationContext.McpInvocationContext, {
      environmentId,
      requestNamespace: "provider:lunax",
      thread: {
        threadId,
        providerSessionId: "provider:lunax",
        providerInstanceId: ProviderInstanceId.make("codex"),
      },
      client: access === undefined ? undefined : ({ access } as never),
      capabilities: new Set(["orchestration" as const]),
      issuedAt: 0,
    }),
    Layer.mock(ThreadManagement.ThreadManagementService)({
      getThreadShell: () => Effect.succeed(liveThreadShell(threadId)),
    }),
  );

const memoryRecord = (id: string, content: string): LunaxMemoryRecord => ({
  id,
  kind: "fact",
  title: content.slice(0, 20),
  content,
  tags: [],
  importance: 3,
  source: "agent",
  dedupeKey: id,
  topicKey: null,
  accessCount: 0,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  lastAccessedAt: null,
});

interface Recorded {
  readonly osCalls: Array<{
    tool: string;
    args: unknown;
    options: LunaxOsToolCallOptions | undefined;
  }>;
  readonly hardwareCommands: Array<{
    readonly deviceId?: string | undefined;
    readonly command: string;
    readonly payload?: Record<string, unknown> | undefined;
  }>;
  readonly spoken: Array<string>;
  readonly memories: Map<string, LunaxMemoryRecord>;
}

const makeRecorded = (): Recorded => ({
  osCalls: [],
  hardwareCommands: [],
  spoken: [],
  memories: new Map(),
});

const hardwareStatus = {
  ok: true,
  bridgeAvailable: true,
  devices: [{ deviceId: "robot-1" }],
  telemetry: {},
  allowlist: ["robot-1"],
  aiSync: false,
  serialActive: [],
  irCommands: [],
} as never;

const serviceLayers = (recorded: Recorded, broker: LunaxApprovalBroker.LunaxApprovalBrokerShape) =>
  Layer.mergeAll(
    Layer.succeed(LunaxApprovalBroker.LunaxApprovalBroker, broker),
    Layer.mock(LunaxOsMcpServer)({
      paths: {} as never,
      callTool: (tool, args, options) =>
        Effect.gen(function* () {
          recorded.osCalls.push({ tool, args, options });
          if (tool === "lunax_capture_screen") {
            return osCall(tool, {
              structuredContent: {
                width: 640,
                height: 360,
                byteLength: 99,
                filePath: "C:/tmp/s.png",
              },
            });
          }
          if (tool === "lunax_clipboard_set" || tool === "lunax_power_control") {
            const token = options?.approvalToken;
            if (token === undefined) {
              return osCall(tool, {
                ok: false,
                scope: "clipboard_write",
                decision: "deny",
                reason: "approval_required",
                outcome: "denied",
                isError: true,
                error: { code: "approval_required", message: "needs approval" },
              });
            }
            const verified = yield* broker.verifyTicket({
              token,
              tool,
              argsSummary: LunaxApprovalBroker.summarizeApprovalArgs(tool, args ?? {}),
              threadId: options?.threadId ?? null,
            });
            return verified
              ? osCall(tool, { scope: "clipboard_write", reason: "approved_once" })
              : osCall(tool, { ok: false, reason: "approval_token_invalid", isError: true });
          }
          return osCall(tool, { structuredContent: { windows: [] } });
        }),
    }),
    Layer.mock(LunaxMemoryStore)({
      list: () => Effect.succeed([...recorded.memories.values()]),
      upsert: (input) =>
        Effect.sync(() => {
          const id = input.id ?? `mem-${recorded.memories.size + 1}`;
          const created = !recorded.memories.has(id);
          const record = { ...memoryRecord(id, input.content), source: input.source ?? "manual" };
          recorded.memories.set(id, record);
          return { record, created };
        }),
      remove: (id) => Effect.sync(() => recorded.memories.delete(id)),
      recallForPrompt: (prompt) =>
        Effect.succeed(
          [...recorded.memories.values()].filter((record) => record.content.includes(prompt)),
        ),
      stats: Effect.sync(() => ({
        total: recorded.memories.size,
        byKind: { preference: 0, goal: 0, decision: 0, fact: recorded.memories.size, task: 0 },
        dbPath: ":memory:",
        brainSeeded: false,
      })),
    }),
    Layer.mock(LunaxHardwareService)({
      getStatus: () => Effect.succeed(hardwareStatus),
      sendCommand: (input) =>
        input.command === "servo" && input.deviceId === "broken"
          ? Effect.fail(
              new LunaxHardwareError({ operation: "bridge_unavailable", detail: "device offline" }),
            )
          : Effect.sync(() => {
              recorded.hardwareCommands.push(input);
              return hardwareStatus;
            }),
    }),
    Layer.mock(LunaxVoiceLoopService)({
      getStatus: Effect.succeed({ state: "idle", ttsEngine: "sapi" } as never),
      speak: (request) =>
        Effect.gen(function* () {
          if (request.text === "fail") {
            return yield* new LunaxVoiceLoopError({
              code: "tts_unavailable",
              message: "no tts",
            } as never);
          }
          recorded.spoken.push(request.text);
          return {
            ok: true as const,
            utteranceId: "utt-1",
            engine: "sapi",
            interruptedPrevious: false,
            snapshot: {} as never,
          } as never;
        }),
      interrupt: () =>
        Effect.succeed({
          ok: true as const,
          interrupted: true,
          previousUtteranceId: "utt-1",
          reason: "agent",
          snapshot: {} as never,
        }),
    }),
  );

type ToolCall = (name: string, params: Record<string, unknown>) => Effect.Effect<any>;

type ToolkitDeps =
  | McpInvocationContext.McpInvocationContext
  | ThreadManagement.ThreadManagementService
  | ThreadCommandExecutor.ThreadCommandExecutor;

const withToolkit = <A, E>(
  layers: Layer.Layer<ToolkitDeps>,
  body: (call: ToolCall) => Effect.Effect<A, E>,
) =>
  Effect.gen(function* () {
    const toolkit = yield* LunaxToolkit;
    const call: ToolCall = (name, params) =>
      (toolkit.handle as (n: string, p: unknown) => any)(name, params).pipe(
        Stream.unwrap,
        Stream.runCollect,
        Effect.map((parts: ReadonlyArray<{ readonly result: unknown }>) => parts.at(-1)?.result),
      ) as Effect.Effect<any>;
    return yield* body(call);
  }).pipe(
    Effect.provide(
      McpToolAccess.HandlersLayer.layer(LunaxHandlers.layer).pipe(Layer.provideMerge(layers)),
    ),
  );

/**
 * Runs a tool call that needs approval: subscribes to `requested` events before the call starts,
 * decides the approval it raises, and returns that approval with the call's final result.
 */
const callWithDecision = (
  broker: LunaxApprovalBroker.LunaxApprovalBrokerShape,
  run: Effect.Effect<any>,
  decision: "approved" | "rejected",
) =>
  Effect.gen(function* () {
    const requested = yield* broker.subscribeEvents.pipe(
      Stream.filter((event) => event.type === "requested"),
      Stream.map((event) => event.approval),
      Stream.runHead,
      Effect.forkChild,
    );
    yield* Effect.yieldNow;
    const fiber = yield* run.pipe(Effect.forkChild);
    const approval = Option.getOrThrow(yield* Fiber.join(requested));
    yield* broker.decide(approval.id, decision).pipe(Effect.orDie);
    const outcome = yield* Fiber.join(fiber);
    return { approval, outcome };
  });

describe("LunaxToolkit", () => {
  it.effect("desktop_os read actions pass through and validate inputs", () =>
    Effect.gen(function* () {
      const recorded = makeRecorded();
      const broker = yield* LunaxApprovalBroker.makeLunaxApprovalBroker({ secret: "t" });
      yield* withToolkit(Layer.mergeAll(contextLayer(), serviceLayers(recorded, broker)), (call) =>
        Effect.gen(function* () {
          const listed = yield* call("lunax_desktop_os", {
            action: "list_windows",
            filter: "code",
            maxResults: 5,
          });
          expect(listed).toMatchObject({ ok: true, status: "ok" });
          expect(recorded.osCalls[0]).toMatchObject({
            tool: "lunax_list_windows",
            args: { filter: "code", maxResults: 5 },
            options: { caller: "agent", threadId },
          });
          expect(yield* call("lunax_desktop_os", { action: "focus_window" })).toMatchObject({
            code: "invalid_request",
          });
        }),
      );
    }),
  );

  it.effect("desktop_os asks the broker, waits, and replays with the verified ticket", () =>
    Effect.gen(function* () {
      const recorded = makeRecorded();
      const broker = yield* LunaxApprovalBroker.makeLunaxApprovalBroker({ secret: "t" });
      yield* withToolkit(Layer.mergeAll(contextLayer(), serviceLayers(recorded, broker)), (call) =>
        Effect.gen(function* () {
          const { approval, outcome } = yield* callWithDecision(
            broker,
            call("lunax_desktop_os", { action: "clipboard_set", text: "hello" }),
            "approved",
          );
          expect(approval.tool).toBe("lunax_clipboard_set");
          expect(approval.threadId).toBe(threadId);
          expect(approval.argsSummary).not.toContain("hello");
          expect(outcome).toMatchObject({ ok: true, data: { reason: "approved_once" } });
          expect(recorded.osCalls).toHaveLength(2);
          expect(recorded.osCalls[1]!.options?.approvalToken).toEqual(expect.any(String));

          // Rejection: the tool is not re-run.
          const rejected = yield* callWithDecision(
            broker,
            call("lunax_desktop_os", { action: "power_control", powerAction: "lock_screen" }),
            "rejected",
          );
          expect(rejected.outcome).toMatchObject({
            ok: false,
            status: "approval_rejected",
          });
          expect(recorded.osCalls).toHaveLength(3);
        }),
      );
    }),
  );

  it.effect("read-only MCP clients may read but not change the desktop", () =>
    Effect.gen(function* () {
      const recorded = makeRecorded();
      const broker = yield* LunaxApprovalBroker.makeLunaxApprovalBroker({ secret: "t" });
      yield* withToolkit(
        Layer.mergeAll(contextLayer("read-only"), serviceLayers(recorded, broker)),
        (call) =>
          Effect.gen(function* () {
            expect(yield* call("lunax_desktop_os", { action: "active_window" })).toMatchObject({
              ok: true,
            });
            expect(
              yield* call("lunax_desktop_os", { action: "clipboard_set", text: "x" }),
            ).toMatchObject({ code: "capability_denied" });
            expect(
              yield* call("lunax_hardware", { action: "set_relay", relayOn: true }),
            ).toMatchObject({ code: "capability_denied" });
          }),
      );
    }),
  );

  it.effect("screen capture returns the file path and dimensions", () =>
    Effect.gen(function* () {
      const recorded = makeRecorded();
      const broker = yield* LunaxApprovalBroker.makeLunaxApprovalBroker({ secret: "t" });
      yield* withToolkit(Layer.mergeAll(contextLayer(), serviceLayers(recorded, broker)), (call) =>
        Effect.gen(function* () {
          const shot = yield* call("lunax_screen_capture", {
            mode: "active_window",
            maxWidth: 800,
          });
          expect(shot).toMatchObject({
            ok: true,
            data: { path: "C:/tmp/s.png", width: 640, height: 360 },
          });
          expect(recorded.osCalls[0]).toMatchObject({
            tool: "lunax_capture_screen",
            args: { output: "file", mode: "active_window", maxWidth: 800 },
          });
        }),
      );
    }),
  );

  it.effect("services that are not running answer honestly instead of failing", () =>
    withToolkit(contextLayer(), (call) =>
      Effect.gen(function* () {
        for (const [name, params] of [
          ["lunax_desktop_os", { action: "active_window" }],
          ["lunax_screen_capture", {}],
          ["lunax_camera_snapshot", {}],
          ["lunax_memory", { action: "list" }],
          ["lunax_hardware", { action: "status" }],
          ["lunax_voice", { action: "status" }],
        ] as const) {
          expect(yield* call(name, params)).toMatchObject({ ok: false, status: "unavailable" });
        }
      }),
    ),
  );

  it.effect("camera snapshot writes the latest frame as JPEG, or explains why it cannot", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9]);
      const visionWith = (frame: unknown) =>
        Layer.mock(LunaxVisionService)({
          configPath: "vision.test.json",
          getStatus: Effect.succeed({
            state: "running",
            cameraAvailable: false,
            lastError: "no camera",
          } as never),
          getLatestFrame: Effect.succeed(frame as never),
        });

      const noFrame = yield* withToolkit(
        Layer.mergeAll(contextLayer(), visionWith(null), NodeServices.layer),
        (call) => call("lunax_camera_snapshot", {}),
      );
      expect(noFrame).toMatchObject({ ok: false, status: "unavailable" });
      expect(noFrame.message).toContain("no camera");

      const saved = yield* withToolkit(
        Layer.mergeAll(
          contextLayer(),
          visionWith({
            jpegBase64: Buffer.from(jpeg).toString("base64"),
            width: 320,
            height: 240,
            timestampMs: 0,
            receivedAtMs: 0,
          }),
          NodeServices.layer,
        ),
        (call) => call("lunax_camera_snapshot", {}),
      );
      expect(saved).toMatchObject({ ok: true, data: { width: 320, height: 240, byteLength: 9 } });
      const filePath = saved.data.path as string;
      expect(filePath.endsWith(".jpg")).toBe(true);
      expect(Array.from(yield* fs.readFile(filePath))).toEqual(Array.from(jpeg));
      yield* fs.remove(filePath);

      const cleanVision = Layer.mock(LunaxVisionService)({
        configPath: "vision.test.json",
        getStatus: Effect.succeed({
          state: "stopped",
          cameraAvailable: true,
          lastError: null,
        } as never),
        captureSnapshot: () =>
          Effect.succeed({
            jpegBase64: Buffer.from(jpeg).toString("base64"),
            frameDataUrl: `data:image/jpeg;base64,${Buffer.from(jpeg).toString("base64")}`,
            mimeType: "image/jpeg" as const,
            width: 1280,
            height: 720,
            timestampMs: 10,
          }),
        getLatestFrame: Effect.succeed(null),
      });
      const cleanSaved = yield* withToolkit(
        Layer.mergeAll(contextLayer(), cleanVision, NodeServices.layer),
        (call) => call("lunax_camera_snapshot", {}),
      );
      expect(cleanSaved).toMatchObject({
        ok: true,
        data: { width: 1280, height: 720, byteLength: 9, cleanSnapshot: true },
      });
      yield* fs.remove(cleanSaved.data.path as string);

      const mutedVision = Layer.mock(LunaxVisionService)({
        configPath: "vision.test.json",
        getStatus: Effect.succeed({
          state: "muted",
          cameraAvailable: true,
          lastError: null,
        } as never),
        captureSnapshot: () =>
          Effect.fail(new LunaxVisionError({ operation: "vision_muted", detail: "muted" })),
      });
      const muted = yield* withToolkit(
        Layer.mergeAll(contextLayer(), mutedVision, NodeServices.layer),
        (call) => call("lunax_camera_snapshot", {}),
      );
      expect(muted).toMatchObject({ ok: false, status: "muted" });
    }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect("memory saves as agent, searches, lists, and forgets", () =>
    Effect.gen(function* () {
      const recorded = makeRecorded();
      const broker = yield* LunaxApprovalBroker.makeLunaxApprovalBroker({ secret: "t" });
      yield* withToolkit(Layer.mergeAll(contextLayer(), serviceLayers(recorded, broker)), (call) =>
        Effect.gen(function* () {
          const saved = yield* call("lunax_memory", {
            action: "save",
            content: "User likes green tea",
            kind: "preference",
          });
          expect(saved).toMatchObject({ ok: true, status: "created" });
          expect(recorded.memories.get("mem-1")?.source).toBe("agent");
          expect(yield* call("lunax_memory", { action: "search", query: "green" })).toMatchObject({
            ok: true,
            data: { records: [{ id: "mem-1" }] },
          });
          expect(yield* call("lunax_memory", { action: "list" })).toMatchObject({
            ok: true,
            data: { total: 1 },
          });
          expect(yield* call("lunax_memory", { action: "forget", id: "mem-1" })).toMatchObject({
            ok: true,
            status: "removed",
          });
          expect(yield* call("lunax_memory", { action: "forget", id: "mem-1" })).toMatchObject({
            ok: false,
            status: "not_found",
          });
          expect(yield* call("lunax_memory", { action: "save", content: "  " })).toMatchObject({
            code: "invalid_request",
          });
          expect(yield* call("lunax_memory", { action: "search" })).toMatchObject({
            code: "invalid_request",
          });
        }),
      );
    }),
  );

  it.effect("hardware sends safe commands directly and gates relay/IR behind approval", () =>
    Effect.gen(function* () {
      const recorded = makeRecorded();
      const broker = yield* LunaxApprovalBroker.makeLunaxApprovalBroker({ secret: "t" });
      yield* withToolkit(Layer.mergeAll(contextLayer(), serviceLayers(recorded, broker)), (call) =>
        Effect.gen(function* () {
          expect(yield* call("lunax_hardware", { action: "status" })).toMatchObject({ ok: true });
          expect(
            yield* call("lunax_hardware", { action: "set_expression", expression: "happy" }),
          ).toMatchObject({ ok: true });
          expect(recorded.hardwareCommands[0]).toEqual({
            deviceId: "robot-1",
            command: "expression",
            payload: { value: "happy" },
          });
          expect(
            yield* call("lunax_hardware", { action: "set_servo", pan: 10, deviceId: "broken" }),
          ).toMatchObject({ ok: false, status: "command_failed", message: "device offline" });

          const relay = yield* callWithDecision(
            broker,
            call("lunax_hardware", { action: "set_relay", relayOn: true }),
            "approved",
          );
          expect(relay.approval).toMatchObject({
            tool: "lunax_hardware.set_relay",
            scope: "hardware",
          });
          expect(relay.outcome).toMatchObject({ ok: true });
          expect(recorded.hardwareCommands.at(-1)).toEqual({
            deviceId: "robot-1",
            command: "relay",
            payload: { state: true },
          });

          const before = recorded.hardwareCommands.length;
          const ir = yield* callWithDecision(
            broker,
            call("lunax_hardware", { action: "send_ir", irId: "tv-power" }),
            "rejected",
          );
          expect(ir.outcome).toMatchObject({ ok: false, status: "approval_rejected" });
          expect(recorded.hardwareCommands.length).toBe(before);
        }),
      );
    }),
  );

  it.effect("hardware gated actions fail closed without a broker", () =>
    Effect.gen(function* () {
      const recorded = makeRecorded();
      const broker = yield* LunaxApprovalBroker.makeLunaxApprovalBroker({ secret: "t" });
      const withoutBroker = Layer.mock(LunaxHardwareService)({
        getStatus: () => Effect.succeed(hardwareStatus),
        sendCommand: (input) =>
          Effect.sync(() => {
            recorded.hardwareCommands.push(input);
            return hardwareStatus;
          }),
      });
      void broker;
      yield* withToolkit(Layer.mergeAll(contextLayer(), withoutBroker), (call) =>
        Effect.gen(function* () {
          expect(
            yield* call("lunax_hardware", { action: "set_relay", relayOn: true }),
          ).toMatchObject({ ok: false, status: "approval_unavailable" });
          expect(recorded.hardwareCommands).toHaveLength(0);
        }),
      );
    }),
  );

  it.effect("voice speaks, interrupts, reports status, and surfaces TTS errors", () =>
    Effect.gen(function* () {
      const recorded = makeRecorded();
      const broker = yield* LunaxApprovalBroker.makeLunaxApprovalBroker({ secret: "t" });
      yield* withToolkit(Layer.mergeAll(contextLayer(), serviceLayers(recorded, broker)), (call) =>
        Effect.gen(function* () {
          expect(yield* call("lunax_voice", { action: "speak", text: "Merhaba" })).toMatchObject({
            ok: true,
            status: "speaking",
            data: { utteranceId: "utt-1" },
          });
          expect(recorded.spoken).toEqual(["Merhaba"]);
          expect(yield* call("lunax_voice", { action: "speak", text: "fail" })).toMatchObject({
            ok: false,
            status: "tts_unavailable",
          });
          expect(yield* call("lunax_voice", { action: "interrupt" })).toMatchObject({
            ok: true,
            status: "interrupted",
          });
          expect(yield* call("lunax_voice", { action: "status" })).toMatchObject({
            ok: true,
            status: "idle",
          });
          expect(yield* call("lunax_voice", { action: "speak" })).toMatchObject({
            code: "invalid_request",
          });
        }),
      );
    }),
  );

  it.effect(
    "registers all 6 Lunax tools in McpHttpServer.layerLunaxToolkit with valid object inputSchemas",
    () =>
      Effect.gen(function* () {
        const mcp = yield* McpServer.McpServer;
        const names = mcp.tools.map(({ tool }) => tool.name);
        expect(names).toEqual([
          "lunax_desktop_os",
          "lunax_screen_capture",
          "lunax_camera_snapshot",
          "lunax_memory",
          "lunax_hardware",
          "lunax_voice",
        ]);
        for (const { tool } of mcp.tools) {
          expect(tool.inputSchema.type).toBe("object");
        }
      }).pipe(
        Effect.provide(
          McpHttpServer.layerLunaxToolkit.pipe(
            Layer.provideMerge(McpHttpServer.layerInProcessMcpServer),
            Layer.provide(
              Layer.mergeAll(
                Layer.mock(AnalyticsService)({}),
                Layer.mock(ThreadManagement.ThreadManagementService)({}),
              ),
            ),
          ),
        ),
      ),
  );
});
