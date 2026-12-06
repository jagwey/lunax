import { OrchestratorMcpFailure } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { Tool, Toolkit } from "effect/ai";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";

const shared = {
  failure: OrchestratorMcpFailure,
  failureMode: "return" as const,
  dependencies: [
    McpInvocationContext.McpInvocationContext,
    ThreadManagementService.ThreadManagementService,
  ],
};

const opt = <S extends Schema.Top>(schema: S, description: string) =>
  Schema.optionalKey(schema.annotate({ description }));

/** Uniform result: `ok` false is an honest, non-throwing refusal or unavailability. */
export const LunaxToolResult = Schema.Struct({
  ok: Schema.Boolean,
  status: Schema.String,
  message: Schema.String,
  data: Schema.optionalKey(Schema.Unknown),
});
export type LunaxToolResult = typeof LunaxToolResult.Type;

const DESKTOP_OS_ACTIONS = [
  "list_windows",
  "active_window",
  "focus_window",
  "clipboard_get",
  "clipboard_set",
  "media_audio",
  "system_status",
  "app_launch",
  "power_control",
] as const;
export const DESKTOP_OS_READ_ACTIONS: ReadonlySet<string> = new Set([
  "list_windows",
  "active_window",
  "system_status",
]);

const DesktopOsTool = Tool.make("lunax_desktop_os", {
  ...shared,
  description:
    "Host desktop: windows, clipboard, media keys, status, app launch, power. Gated scopes ask the user and wait.",
  parameters: Schema.Struct({
    action: Schema.Literals(DESKTOP_OS_ACTIONS),
    filter: opt(Schema.String, "list_windows: title/process substring."),
    maxResults: opt(Schema.Number, "list_windows: 1-200."),
    pid: opt(Schema.Number, "focus_window: process id."),
    title: opt(Schema.String, "focus_window: title substring."),
    text: opt(Schema.String, "clipboard_set: text."),
    mediaAction: opt(
      Schema.Literals([
        "mute",
        "volume_up",
        "volume_down",
        "play_pause",
        "next_track",
        "prev_track",
      ]),
      "media_audio key.",
    ),
    steps: opt(Schema.Number, "media_audio volume steps 1-20."),
    app: opt(Schema.String, "app_launch: executable."),
    args: opt(Schema.Array(Schema.String), "app_launch: literal args."),
    powerAction: opt(Schema.Literals(["lock_screen", "sleep", "display_off"]), "power_control."),
  }),
  success: LunaxToolResult,
}).annotate(Tool.Destructive, true);

const ScreenCaptureTool = Tool.make("lunax_screen_capture", {
  ...shared,
  description: "Screenshot the screen or active window to a PNG file.",
  parameters: Schema.Struct({
    mode: opt(Schema.Literals(["primary_screen", "active_window"]), "Default primary_screen."),
    maxWidth: opt(Schema.Number, "64-2560 px."),
  }),
  success: LunaxToolResult,
})
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false);

const CameraSnapshotTool = Tool.make("lunax_camera_snapshot", {
  ...shared,
  description: "Capture a clean webcam JPEG frame to a file, if camera vision is available.",
  // An empty struct serializes as `anyOf [object, array]`, which McpSchema.Tool rejects.
  parameters: Schema.Struct({
    maxWidth: opt(Schema.Number, "320-1920 px. Default 1280."),
    quality: opt(Schema.Number, "JPEG quality 30-95. Default 85."),
  }),
  success: LunaxToolResult,
})
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false);

const MEMORY_ACTIONS = ["search", "save", "forget", "list"] as const;

const MemoryTool = Tool.make("lunax_memory", {
  ...shared,
  description: "Lunax long-term memory: search, list, save, forget.",
  parameters: Schema.Struct({
    action: Schema.Literals(MEMORY_ACTIONS),
    query: opt(Schema.String, "search text."),
    content: opt(Schema.String, "save: memory text."),
    title: opt(Schema.String, "save: short title."),
    kind: opt(
      Schema.Literals(["preference", "goal", "decision", "fact", "task"]),
      "save/list kind.",
    ),
    tags: opt(Schema.Array(Schema.String), "save: tags."),
    importance: opt(Schema.Number, "save: 1-5."),
    id: opt(Schema.String, "forget/save: memory id."),
    limit: opt(Schema.Number, "search/list max results."),
  }),
  success: LunaxToolResult,
}).annotate(Tool.Destructive, true);

const HARDWARE_ACTIONS = [
  "status",
  "set_expression",
  "set_led",
  "set_servo",
  "send_ir",
  "set_relay",
] as const;

const HardwareTool = Tool.make("lunax_hardware", {
  ...shared,
  description: "Lunax robot/ESP32: status, face, LED, servo; IR and relay ask the user first.",
  parameters: Schema.Struct({
    action: Schema.Literals(HARDWARE_ACTIONS),
    deviceId: opt(Schema.String, "Default robot-1."),
    expression: opt(Schema.String, "set_expression value."),
    ledMode: opt(Schema.String, "set_led mode."),
    color: opt(Schema.String, "set_led hex color."),
    brightness: opt(Schema.Number, "set_led 0-255."),
    pan: opt(Schema.Number, "set_servo pan deg."),
    tilt: opt(Schema.Number, "set_servo tilt deg."),
    speed: opt(Schema.Number, "set_servo speed."),
    irId: opt(Schema.String, "send_ir saved command id."),
    relayOn: opt(Schema.Boolean, "set_relay state."),
  }),
  success: LunaxToolResult,
}).annotate(Tool.Destructive, true);

const VOICE_ACTIONS = ["speak", "interrupt", "status"] as const;

const VoiceTool = Tool.make("lunax_voice", {
  ...shared,
  description: "Speak aloud via local TTS, interrupt, or read voice status.",
  parameters: Schema.Struct({
    action: Schema.Literals(VOICE_ACTIONS),
    text: opt(Schema.String, "speak text."),
    voice: opt(Schema.String, "speak voice name."),
    rate: opt(Schema.Number, "speak rate."),
    interruptExisting: opt(Schema.Boolean, "speak: cut current utterance."),
    reason: opt(Schema.String, "interrupt reason."),
  }),
  success: LunaxToolResult,
}).annotate(Tool.Destructive, false);

export const LunaxToolkit = Toolkit.make(
  DesktopOsTool,
  ScreenCaptureTool,
  CameraSnapshotTool,
  MemoryTool,
  HardwareTool,
  VoiceTool,
);
