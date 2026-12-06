import { OrchestratorMcpFailure } from "@t3tools/contracts";
import * as Cause from "effect/Cause";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";

import {
  LunaxHardwareService,
  type LunaxHardwareServiceShape,
} from "../../../hardware/LunaxHardwareService.ts";
import {
  LunaxMemoryStore,
  type LunaxMemoryStoreShape,
} from "../../../orchestration-v2/LunaxMemoryStore.ts";
import {
  LunaxVoiceLoopService,
  type LunaxVoiceLoopServiceShape,
} from "../../../speech/LunaxVoiceLoopService.ts";
import {
  LunaxVisionService,
  type LunaxVisionServiceShape,
} from "../../../vision/LunaxVisionService.ts";
import {
  LunaxApprovalBroker,
  summarizeApprovalArgs,
  type LunaxApprovalBrokerShape,
} from "../../lunaxOs/LunaxApprovalBroker.ts";
import {
  LunaxOsMcpServer,
  type LunaxOsMcpServerShape,
  type LunaxOsMcpToolCallResult,
} from "../../lunaxOs/LunaxOsMcpServer.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { DESKTOP_OS_READ_ACTIONS, LunaxToolkit, type LunaxToolResult } from "./tools.ts";

interface CapturedLunaxServices {
  readonly osMcp: Option.Option<LunaxOsMcpServerShape>;
  readonly broker: Option.Option<LunaxApprovalBrokerShape>;
  readonly vision: Option.Option<LunaxVisionServiceShape>;
  readonly memory: Option.Option<LunaxMemoryStoreShape>;
  readonly hardware: Option.Option<LunaxHardwareServiceShape>;
  readonly voice: Option.Option<LunaxVoiceLoopServiceShape>;
  readonly fs: Option.Option<FileSystem.FileSystem>;
  readonly path: Option.Option<Path.Path>;
}

const captureLunaxServices = Effect.gen(function* (): Effect.fn.Return<CapturedLunaxServices> {
  return {
    osMcp: yield* Effect.serviceOption(LunaxOsMcpServer),
    broker: yield* Effect.serviceOption(LunaxApprovalBroker),
    vision: yield* Effect.serviceOption(LunaxVisionService),
    memory: yield* Effect.serviceOption(LunaxMemoryStore),
    hardware: yield* Effect.serviceOption(LunaxHardwareService),
    voice: yield* Effect.serviceOption(LunaxVoiceLoopService),
    fs: yield* Effect.serviceOption(FileSystem.FileSystem),
    path: yield* Effect.serviceOption(Path.Path),
  };
});

const result = (ok: boolean, status: string, message: string, data?: unknown): LunaxToolResult =>
  data === undefined ? { ok, status, message } : { ok, status, message, data };

const unavailableResult = (what: string) =>
  result(false, "unavailable", `${what} is not available on this Lunax host.`);

const failure = (message: string) =>
  new OrchestratorMcpFailure({ code: "orchestration_error", message });

const definedOnly = (record: Record<string, unknown>): Record<string, unknown> =>
  Object.fromEntries(Object.entries(record).filter(([, value]) => value !== undefined));

const callerThreadId = McpInvocationContext.McpInvocationContext.pipe(
  Effect.map((scope) => scope.thread?.threadId ?? null),
);

/** Text of an OS tool call result, trimmed for the agent. */
const osResult = (call: LunaxOsMcpToolCallResult, extra?: Record<string, unknown>) =>
  result(
    call.ok && !call.isError,
    call.ok && !call.isError ? "ok" : call.reason,
    call.error?.message ??
      call.content
        .map((part) => part.text)
        .join("\n")
        .slice(0, 4_000),
    definedOnly({
      tool: call.tool,
      scope: call.scope,
      decision: call.decision,
      reason: call.reason,
      auditId: call.auditId,
      structured: call.structuredContent,
      ...extra,
    }),
  );

interface DesktopOsParams {
  readonly action:
    | "list_windows"
    | "active_window"
    | "focus_window"
    | "clipboard_get"
    | "clipboard_set"
    | "media_audio"
    | "system_status"
    | "app_launch"
    | "power_control";
  readonly filter?: string;
  readonly maxResults?: number;
  readonly pid?: number;
  readonly title?: string;
  readonly text?: string;
  readonly mediaAction?: string;
  readonly steps?: number;
  readonly app?: string;
  readonly args?: ReadonlyArray<string>;
  readonly powerAction?: string;
}

const desktopOsCall = (
  params: DesktopOsParams,
): { readonly tool: string; readonly args: Record<string, unknown> } | string => {
  switch (params.action) {
    case "list_windows":
      return {
        tool: "lunax_list_windows",
        args: definedOnly({ filter: params.filter, maxResults: params.maxResults }),
      };
    case "active_window":
      return { tool: "lunax_active_window", args: {} };
    case "focus_window":
      return params.pid === undefined && params.title === undefined
        ? "focus_window needs `pid` or `title`."
        : {
            tool: "lunax_focus_window",
            args: definedOnly({ pid: params.pid, title: params.title }),
          };
    case "clipboard_get":
      return { tool: "lunax_clipboard_get", args: {} };
    case "clipboard_set":
      return params.text === undefined
        ? "clipboard_set needs `text`."
        : { tool: "lunax_clipboard_set", args: { text: params.text } };
    case "media_audio":
      return params.mediaAction === undefined
        ? "media_audio needs `mediaAction`."
        : {
            tool: "lunax_media_audio",
            args: definedOnly({ action: params.mediaAction, steps: params.steps }),
          };
    case "system_status":
      return { tool: "lunax_system_status", args: {} };
    case "app_launch":
      return params.app === undefined
        ? "app_launch needs `app`."
        : {
            tool: "lunax_app_launch",
            args: definedOnly({ app: params.app, args: params.args }),
          };
    case "power_control":
      return params.powerAction === undefined
        ? "power_control needs `powerAction`."
        : { tool: "lunax_power_control", args: { action: params.powerAction } };
  }
};

type MemoryKind = "preference" | "goal" | "decision" | "fact" | "task";

interface MemoryParams {
  readonly action: "search" | "save" | "forget" | "list";
  readonly query?: string;
  readonly content?: string;
  readonly title?: string;
  readonly kind?: MemoryKind;
  readonly tags?: ReadonlyArray<string>;
  readonly importance?: number;
  readonly id?: string;
  readonly limit?: number;
}

const clampLimit = (limit: number | undefined, fallback: number) =>
  Math.min(50, Math.max(1, Math.floor(limit ?? fallback)));

interface HardwareParams {
  readonly action: "status" | "set_expression" | "set_led" | "set_servo" | "send_ir" | "set_relay";
  readonly deviceId?: string;
  readonly expression?: string;
  readonly ledMode?: string;
  readonly color?: string;
  readonly brightness?: number;
  readonly pan?: number;
  readonly tilt?: number;
  readonly speed?: number;
  readonly irId?: string;
  readonly relayOn?: boolean;
}

/** Hardware actions that physically switch or emit to the outside world need the user's OK. */
const HARDWARE_GATED_ACTIONS: ReadonlySet<string> = new Set(["send_ir", "set_relay"]);

const hardwareCommand = (
  params: HardwareParams,
): { readonly command: string; readonly payload: Record<string, unknown> } | string => {
  switch (params.action) {
    case "status":
      return "status is not a command.";
    case "set_expression":
      return params.expression === undefined
        ? "set_expression needs `expression`."
        : { command: "expression", payload: { value: params.expression } };
    case "set_led":
      return params.ledMode === undefined
        ? "set_led needs `ledMode`."
        : {
            command: "led",
            payload: definedOnly({
              mode: params.ledMode,
              color: params.color,
              brightness: params.brightness,
            }),
          };
    case "set_servo":
      return params.pan === undefined && params.tilt === undefined
        ? "set_servo needs `pan` or `tilt`."
        : {
            command: "servo",
            payload: definedOnly({ pan: params.pan, tilt: params.tilt, speed: params.speed }),
          };
    case "send_ir":
      return params.irId === undefined
        ? "send_ir needs `irId`."
        : { command: "ir_send", payload: { id: params.irId } };
    case "set_relay":
      return params.relayOn === undefined
        ? "set_relay needs `relayOn`."
        : { command: "relay", payload: { state: params.relayOn } };
  }
};

function makeHandlers(
  captured: CapturedLunaxServices,
): McpToolAccess.Handlers<typeof LunaxToolkit.tools> {
  const resolveOsMcp = Effect.map(Effect.serviceOption(LunaxOsMcpServer), (v) =>
    Option.orElse(v, () => captured.osMcp),
  );
  const resolveBroker = Effect.map(Effect.serviceOption(LunaxApprovalBroker), (v) =>
    Option.orElse(v, () => captured.broker),
  );
  const resolveVision = Effect.map(Effect.serviceOption(LunaxVisionService), (v) =>
    Option.orElse(v, () => captured.vision),
  );
  const resolveMemory = Effect.map(Effect.serviceOption(LunaxMemoryStore), (v) =>
    Option.orElse(v, () => captured.memory),
  );
  const resolveHardware = Effect.map(Effect.serviceOption(LunaxHardwareService), (v) =>
    Option.orElse(v, () => captured.hardware),
  );
  const resolveVoice = Effect.map(Effect.serviceOption(LunaxVoiceLoopService), (v) =>
    Option.orElse(v, () => captured.voice),
  );
  const resolveFs = Effect.map(Effect.serviceOption(FileSystem.FileSystem), (v) =>
    Option.orElse(v, () => captured.fs),
  );
  const resolvePath = Effect.map(Effect.serviceOption(Path.Path), (v) =>
    Option.orElse(v, () => captured.path),
  );

  const handleDesktopOs = Effect.fn("lunaxToolkit.desktopOs")(function* (params: DesktopOsParams) {
    const call = desktopOsCall(params);
    if (typeof call === "string") {
      return yield* new OrchestratorMcpFailure({ code: "invalid_request", message: call });
    }
    const server = yield* resolveOsMcp;
    if (Option.isNone(server)) return unavailableResult("Lunax OS control");
    const threadId = yield* callerThreadId;

    const first = yield* server.value.callTool(call.tool, call.args, { caller: "agent", threadId });
    if (first.reason !== "approval_required") return osResult(first);

    const broker = yield* resolveBroker;
    if (Option.isNone(broker)) {
      return osResult(first, { approval: "no approval broker; the user must enable this scope." });
    }
    const resolution = yield* broker.value
      .requestApproval({
        tool: call.tool,
        scope: first.scope ?? "unknown",
        argsSummary: summarizeApprovalArgs(call.tool, call.args),
        threadId,
        source: "agent",
      })
      .pipe(Effect.mapError((error) => failure(error.message)));
    if (resolution.decision !== "approved" || resolution.token === null) {
      return result(
        false,
        `approval_${resolution.decision}`,
        `The user did not approve ${call.tool} (${resolution.decision}).`,
        { approvalId: resolution.id, note: resolution.note },
      );
    }
    const second = yield* server.value.callTool(call.tool, call.args, {
      caller: "agent",
      threadId,
      approvalToken: resolution.token,
    });
    return osResult(second, { approvalId: resolution.id });
  });

  const handleScreenCapture = Effect.fn("lunaxToolkit.screenCapture")(function* (params: {
    readonly mode?: "primary_screen" | "active_window";
    readonly maxWidth?: number;
  }) {
    const server = yield* resolveOsMcp;
    if (Option.isNone(server)) return unavailableResult("Screen capture");
    const threadId = yield* callerThreadId;
    const call = yield* server.value.callTool(
      "lunax_capture_screen",
      definedOnly({ output: "file", mode: params.mode, maxWidth: params.maxWidth }),
      { caller: "agent", threadId },
    );
    if (!call.ok || call.isError) return osResult(call);
    const structured = (call.structuredContent ?? {}) as {
      readonly filePath?: string | null;
      readonly width?: number;
      readonly height?: number;
      readonly byteLength?: number;
    };
    if (typeof structured.filePath !== "string" || structured.filePath.length === 0) {
      return result(false, "no_file", "Capture finished but no file path was returned.");
    }
    return result(true, "ok", `Saved ${structured.width}x${structured.height} PNG.`, {
      path: structured.filePath,
      width: structured.width ?? null,
      height: structured.height ?? null,
      byteLength: structured.byteLength ?? null,
    });
  });

  const handleCameraSnapshot = Effect.fn("lunaxToolkit.cameraSnapshot")(function* (params: {
    readonly maxWidth?: number;
    readonly quality?: number;
  }) {
    const vision = yield* resolveVision;
    if (Option.isNone(vision)) return unavailableResult("Camera vision");
    const status = yield* vision.value.getStatus;

    let jpegBase64: string | null = null;
    let width = 0;
    let height = 0;
    let ageMs = 0;
    let cleanSnapshot = false;

    if (typeof vision.value.captureSnapshot === "function") {
      const snapExit = yield* Effect.exit(
        vision.value.captureSnapshot({
          maxWidth: params.maxWidth ?? 1280,
          quality: params.quality ?? 85,
        }),
      );
      if (Exit.isSuccess(snapExit)) {
        jpegBase64 = snapExit.value.jpegBase64;
        width = snapExit.value.width;
        height = snapExit.value.height;
        cleanSnapshot = true;
      } else {
        const failureValue = Cause.squash(snapExit.cause) as {
          readonly operation?: unknown;
        } | null;
        if (failureValue?.operation === "vision_muted") {
          return result(false, "muted", "Camera privacy mute is enabled.", {
            visionState: "muted",
            cameraAvailable: status.cameraAvailable,
          });
        }
      }
    }

    const now = yield* Clock.currentTimeMillis;
    if (jpegBase64 === null) {
      const frame = yield* vision.value.getLatestFrame;
      if (frame === null) {
        return result(
          false,
          "unavailable",
          status.cameraAvailable
            ? "No camera frame yet. The vision sidecar has not streamed a frame."
            : `Camera unavailable (vision ${status.state}${status.lastError ? `: ${status.lastError}` : ""}).`,
          { visionState: status.state, cameraAvailable: status.cameraAvailable },
        );
      }
      jpegBase64 = frame.jpegBase64;
      width = frame.width;
      height = frame.height;
      ageMs = Math.max(0, now - frame.receivedAtMs);
    }

    const fsOption = yield* resolveFs;
    const pathOption = yield* resolvePath;
    if (Option.isNone(fsOption) || Option.isNone(pathOption)) {
      return unavailableResult("File output for camera snapshots");
    }
    const fs = fsOption.value;
    const written = yield* Effect.gen(function* () {
      const dir = yield* fs.makeTempDirectory({ prefix: "lunax-camera-" });
      const filePath = pathOption.value.join(dir, `camera-${now}.jpg`);
      const bytes = Uint8Array.from(Buffer.from(jpegBase64, "base64"));
      yield* fs.writeFile(filePath, bytes);
      return { filePath, byteLength: bytes.byteLength };
    }).pipe(Effect.result);
    if (written._tag === "Failure") {
      return result(
        false,
        "write_failed",
        `Could not save the camera frame: ${written.failure.message}`,
      );
    }
    return result(true, "ok", `Saved ${width}x${height} JPEG.`, {
      path: written.success.filePath,
      width,
      height,
      byteLength: written.success.byteLength,
      ageMs,
      cleanSnapshot,
    });
  });

  const handleMemory = Effect.fn("lunaxToolkit.memory")(function* (params: MemoryParams) {
    const memoryOption = yield* resolveMemory;
    if (Option.isNone(memoryOption)) return unavailableResult("Lunax memory");
    const memory = memoryOption.value;
    const storeFailure = (error: { readonly detail: string }) => failure(error.detail);

    switch (params.action) {
      case "search": {
        const query = params.query?.trim() ?? "";
        if (query.length === 0) {
          return yield* new OrchestratorMcpFailure({
            code: "invalid_request",
            message: "search needs `query`.",
          });
        }
        const records = yield* memory
          .recallForPrompt(query, { limit: clampLimit(params.limit, 8) })
          .pipe(Effect.mapError(storeFailure));
        return result(true, "ok", `${records.length} memories match.`, { records });
      }
      case "list": {
        const records = yield* memory
          .list(definedOnly({ kind: params.kind, limit: clampLimit(params.limit, 20) }))
          .pipe(Effect.mapError(storeFailure));
        const stats = yield* memory.stats.pipe(Effect.mapError(storeFailure));
        return result(true, "ok", `${records.length} of ${stats.total} memories.`, {
          records,
          total: stats.total,
          byKind: stats.byKind,
        });
      }
      case "save": {
        const content = params.content?.trim() ?? "";
        if (content.length === 0) {
          return yield* new OrchestratorMcpFailure({
            code: "invalid_request",
            message: "save needs `content`.",
          });
        }
        const saved = yield* memory
          .upsert({
            content,
            source: "agent",
            ...definedOnly({
              id: params.id,
              title: params.title,
              kind: params.kind,
              tags: params.tags,
              importance: params.importance,
            }),
          })
          .pipe(Effect.mapError(storeFailure));
        return result(
          true,
          saved.created ? "created" : "updated",
          `Memory ${saved.record.id} saved.`,
          {
            record: saved.record,
          },
        );
      }
      case "forget": {
        if (params.id === undefined || params.id.trim().length === 0) {
          return yield* new OrchestratorMcpFailure({
            code: "invalid_request",
            message: "forget needs `id`.",
          });
        }
        const removed = yield* memory.remove(params.id).pipe(Effect.mapError(storeFailure));
        return removed
          ? result(true, "removed", `Memory ${params.id} forgotten.`)
          : result(false, "not_found", `No memory with id ${params.id}.`);
      }
    }
  });

  const handleHardware = Effect.fn("lunaxToolkit.hardware")(function* (params: HardwareParams) {
    const hardwareOption = yield* resolveHardware;
    if (Option.isNone(hardwareOption)) return unavailableResult("Lunax hardware");
    const hardware = hardwareOption.value;

    if (params.action === "status") {
      const status = yield* hardware.getStatus(params.deviceId);
      return result(true, "ok", `${status.devices.length} device(s).`, status);
    }
    const command = hardwareCommand(params);
    if (typeof command === "string") {
      return yield* new OrchestratorMcpFailure({ code: "invalid_request", message: command });
    }
    const deviceId = params.deviceId ?? "robot-1";

    let approvalId: string | undefined;
    if (HARDWARE_GATED_ACTIONS.has(params.action)) {
      const brokerOption = yield* resolveBroker;
      if (Option.isNone(brokerOption)) {
        return result(
          false,
          "approval_unavailable",
          `${params.action} needs the user's approval, and no approval broker runs here.`,
        );
      }
      const broker = brokerOption.value;
      const tool = `lunax_hardware.${params.action}`;
      const argsSummary = summarizeApprovalArgs(tool, { deviceId, ...command });
      const threadId = yield* callerThreadId;
      const resolution = yield* broker
        .requestApproval({ tool, scope: "hardware", argsSummary, threadId, source: "agent" })
        .pipe(Effect.mapError((error) => failure(error.message)));
      // The ticket is bound to (tool, args, thread) and single use: consuming it here proves this
      // exact command was approved.
      const verified =
        resolution.decision === "approved" &&
        resolution.token !== null &&
        (yield* broker.verifyTicket({ token: resolution.token, tool, argsSummary, threadId }));
      if (!verified) {
        return result(
          false,
          `approval_${resolution.decision}`,
          `The user did not approve ${params.action} (${resolution.decision}).`,
          { approvalId: resolution.id, note: resolution.note },
        );
      }
      approvalId = resolution.id;
    }

    const sent = yield* hardware
      .sendCommand({ deviceId, command: command.command, payload: command.payload })
      .pipe(Effect.result);
    if (sent._tag === "Failure") {
      return result(false, "command_failed", sent.failure.detail, definedOnly({ approvalId }));
    }
    return result(
      true,
      "ok",
      `Sent ${command.command} to ${deviceId}.`,
      definedOnly({
        approvalId,
        deviceId,
        command: command.command,
        devices: sent.success.devices,
      }),
    );
  });

  const handleVoice = Effect.fn("lunaxToolkit.voice")(function* (params: {
    readonly action: "speak" | "interrupt" | "status";
    readonly text?: string;
    readonly voice?: string;
    readonly rate?: number;
    readonly interruptExisting?: boolean;
    readonly reason?: string;
  }) {
    const voiceOption = yield* resolveVoice;
    if (Option.isNone(voiceOption)) return unavailableResult("Lunax voice");
    const voice = voiceOption.value;
    switch (params.action) {
      case "status": {
        const snapshot = yield* voice.getStatus;
        return result(
          true,
          snapshot.state,
          `Voice ${snapshot.state}, engine ${snapshot.ttsEngine}.`,
          snapshot,
        );
      }
      case "interrupt": {
        const interrupted = yield* voice.interrupt(params.reason ?? "agent");
        return result(
          true,
          interrupted.interrupted ? "interrupted" : "idle",
          interrupted.interrupted ? "Stopped speaking." : "Nothing was playing.",
          interrupted,
        );
      }
      case "speak": {
        const text = params.text?.trim() ?? "";
        if (text.length === 0) {
          return yield* new OrchestratorMcpFailure({
            code: "invalid_request",
            message: "speak needs `text`.",
          });
        }
        const spoken = yield* voice
          .speak({
            text,
            ...definedOnly({
              voice: params.voice,
              rate: params.rate,
              interruptExisting: params.interruptExisting,
            }),
          })
          .pipe(Effect.result);
        if (spoken._tag === "Failure") {
          return result(false, spoken.failure.code, spoken.failure.message);
        }
        return result(true, "speaking", `Speaking via ${spoken.success.engine}.`, {
          utteranceId: spoken.success.utteranceId,
          engine: spoken.success.engine,
          interruptedPrevious: spoken.success.interruptedPrevious,
        });
      }
    }
  });

  return {
    lunax_desktop_os: McpToolAccess.either(
      (params: DesktopOsParams) => DESKTOP_OS_READ_ACTIONS.has(params.action),
      McpToolAccess.reads(handleDesktopOs),
      McpToolAccess.writesWithCapability(handleDesktopOs),
    ),
    lunax_screen_capture: McpToolAccess.reads(handleScreenCapture),
    lunax_camera_snapshot: McpToolAccess.reads(handleCameraSnapshot),
    lunax_memory: McpToolAccess.either(
      (params: MemoryParams) => params.action === "search" || params.action === "list",
      McpToolAccess.reads(handleMemory),
      McpToolAccess.writesWithCapability(handleMemory),
    ),
    lunax_hardware: McpToolAccess.either(
      (params: HardwareParams) => params.action === "status",
      McpToolAccess.reads(handleHardware),
      McpToolAccess.writesWithCapability(handleHardware),
    ),
    lunax_voice: McpToolAccess.either(
      (params: { readonly action: "speak" | "interrupt" | "status" }) => params.action === "status",
      McpToolAccess.reads(handleVoice),
      McpToolAccess.writesWithCapability(handleVoice),
    ),
  };
}

export const layer = McpToolAccess.toLayer(
  LunaxToolkit,
  Effect.map(captureLunaxServices, makeHandlers),
);
