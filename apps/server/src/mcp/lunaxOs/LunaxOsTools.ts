import * as NodeOS from "node:os";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as HostProcess from "@t3tools/shared/HostProcess";

import type * as ProcessRunner from "../../processRunner.ts";
import type { LunaxOsPermissionScope } from "./LunaxOsPolicy.ts";

export interface LunaxOsCommandRequest {
  readonly command: string;
  readonly args: ReadonlyArray<string>;
  readonly timeoutMs: number;
  readonly stdin?: string | undefined;
  readonly maxOutputBytes?: number | undefined;
}

export interface LunaxOsCommandResult {
  readonly stdout: string;
  readonly stderr: string;
  readonly exitCode: number | null;
  readonly timedOut: boolean;
}

export class LunaxOsCommandError extends Schema.TaggedError<LunaxOsCommandError>()(
  "LunaxOsCommandError",
  {
    command: Schema.String,
    detail: Schema.String,
    timedOut: Schema.Boolean,
    cause: Schema.optional(Schema.Defect()),
  },
) {
  override get message(): string {
    return `OS command '${this.command}' failed: ${this.detail}`;
  }
}

export interface LunaxOsCommandRunner {
  readonly run: (
    request: LunaxOsCommandRequest,
  ) => Effect.Effect<LunaxOsCommandResult, LunaxOsCommandError>;
}

export class LunaxOsToolError extends Schema.TaggedError<LunaxOsToolError>()("LunaxOsToolError", {
  code: Schema.Literals([
    "validation_error",
    "unsupported_platform",
    "timeout",
    "execution_failed",
    "not_found",
  ]),
  tool: Schema.String,
  detail: Schema.String,
  cause: Schema.optional(Schema.Defect()),
}) {
  override get message(): string {
    return `${this.tool} (${this.code}): ${this.detail}`;
  }
}

export interface LunaxOsSystemMetricsSnapshot {
  readonly platform: NodeJS.Platform;
  readonly arch: string;
  readonly hostname: string;
  readonly uptimeSeconds: number;
  readonly cpuCount: number;
  readonly cpuModel: string;
  readonly cpuUsagePercent: number | null;
  readonly memoryTotalBytes: number;
  readonly memoryFreeBytes: number;
  readonly memoryUsedBytes: number;
  readonly memoryUsedPercent: number;
}

export interface LunaxOsSystemMetricsProvider {
  readonly read: () => Effect.Effect<LunaxOsSystemMetricsSnapshot>;
}

export interface LunaxOsWindowInfo {
  readonly pid: number;
  readonly processName: string;
  readonly title: string;
  readonly handle: number;
}

export interface LunaxOsWindowBounds {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface LunaxOsActiveWindowInfo extends LunaxOsWindowInfo {
  readonly bounds: LunaxOsWindowBounds;
}

export interface LunaxOsBatteryInfo {
  readonly present: boolean;
  readonly percent: number | null;
  readonly charging: boolean | null;
  readonly status: string;
}

export interface LunaxOsAndroidDeviceInfo {
  readonly serial: string;
  readonly state: string;
  readonly product: string | null;
  readonly model: string | null;
  readonly device: string | null;
  readonly transportId: string | null;
}

export interface LunaxOsAndroidBatteryInfo {
  readonly level: number | null;
  readonly scale: number | null;
  readonly percent: number | null;
  readonly charging: boolean | null;
  readonly powerSource: "ac" | "usb" | "wireless" | "battery" | "unknown";
  readonly temperatureC: number | null;
}

export interface LunaxOsAndroidScreenInfo {
  readonly wakefulness: "awake" | "asleep" | "dozing" | "unknown";
  readonly screenOn: boolean | null;
}

export interface LunaxOsAndroidStatusResult {
  readonly adbAvailable: boolean;
  readonly connected: boolean;
  readonly status: "connected" | "offline" | "unauthorized" | "adb_unavailable" | "error";
  readonly devices: ReadonlyArray<LunaxOsAndroidDeviceInfo>;
  readonly selectedDevice: LunaxOsAndroidDeviceInfo | null;
  readonly battery: LunaxOsAndroidBatteryInfo | null;
  readonly screen: LunaxOsAndroidScreenInfo | null;
  readonly message: string;
}

const LUNAX_OS_TOOL_NAMES = [
  "lunax_list_windows",
  "lunax_active_window",
  "lunax_focus_window",
  "lunax_capture_screen",
  "lunax_clipboard_get",
  "lunax_clipboard_set",
  "lunax_media_audio",
  "lunax_system_status",
  "lunax_android_status",
  "lunax_app_launch",
  "lunax_power_control",
] as const;

export type LunaxOsToolName = (typeof LUNAX_OS_TOOL_NAMES)[number];

export interface LunaxOsToolDescriptor {
  readonly name: LunaxOsToolName;
  readonly title: string;
  readonly description: string;
  readonly scope: LunaxOsPermissionScope;
  readonly annotations: {
    readonly readOnlyHint: boolean;
    readonly destructiveHint: boolean;
    readonly idempotentHint: boolean;
    readonly openWorldHint: boolean;
  };
  readonly inputSchema: {
    readonly type: "object";
    readonly properties: Readonly<Record<string, unknown>>;
    readonly required?: ReadonlyArray<string>;
    readonly additionalProperties: boolean;
  };
}

export const LUNAX_OS_TOOL_DESCRIPTORS: ReadonlyArray<LunaxOsToolDescriptor> = [
  {
    name: "lunax_list_windows",
    title: "List visible windows",
    description:
      "Enumerate visible top-level desktop windows with title, process name, PID, and handle.",
    scope: "read_context",
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: "object",
      properties: {
        filter: {
          type: "string",
          description:
            "Optional case-insensitive substring filter matched against title or process.",
        },
        maxResults: {
          type: "integer",
          minimum: 1,
          maximum: 200,
          description: "Maximum number of windows to return (default 50).",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "lunax_active_window",
    title: "Active foreground window",
    description:
      "Return the active foreground window title, process name, PID, handle, and screen bounds.",
    scope: "read_context",
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: "lunax_focus_window",
    title: "Focus desktop window",
    description: "Restore and bring a desktop window to the foreground by PID or title substring.",
    scope: "window_control",
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: "object",
      properties: {
        pid: {
          type: "integer",
          minimum: 1,
          description: "Target process ID of the window to focus.",
        },
        title: {
          type: "string",
          minLength: 1,
          description: "Case-insensitive window title substring to match.",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "lunax_capture_screen",
    title: "Capture screen thumbnail",
    description:
      "Capture a resized PNG thumbnail of the primary screen or active foreground window as base64 or a temporary artifact file.",
    scope: "read_context",
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
    inputSchema: {
      type: "object",
      properties: {
        mode: {
          type: "string",
          enum: ["primary_screen", "active_window"],
          description: "Capture target (default primary_screen).",
        },
        output: {
          type: "string",
          enum: ["base64", "file"],
          description: "Return inline base64 PNG or save to a temp artifact path (default base64).",
        },
        maxWidth: {
          type: "integer",
          minimum: 64,
          maximum: 2560,
          description: "Maximum thumbnail width in pixels (default 1280).",
        },
        maxHeight: {
          type: "integer",
          minimum: 64,
          maximum: 2560,
          description: "Maximum thumbnail height in pixels (default 720).",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "lunax_clipboard_get",
    title: "Read clipboard text",
    description: "Read current plain-text clipboard contents with a bounded character limit.",
    scope: "clipboard_read",
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: "object",
      properties: {
        maxChars: {
          type: "integer",
          minimum: 1,
          maximum: 65_536,
          description: "Maximum number of characters to return.",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "lunax_clipboard_set",
    title: "Write clipboard text",
    description:
      "Write plain text to the system clipboard within the policy size cap (content is redacted in audit logs).",
    scope: "clipboard_write",
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: "object",
      properties: {
        text: {
          type: "string",
          description: "Plain text to place on the clipboard.",
        },
      },
      required: ["text"],
      additionalProperties: false,
    },
  },
  {
    name: "lunax_media_audio",
    title: "Control media & volume",
    description:
      "Send safe Win32 media/volume hardware key events (mute, volume_up, volume_down, play_pause, next_track, prev_track).",
    scope: "media_control",
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
    inputSchema: {
      type: "object",
      properties: {
        action: {
          type: "string",
          enum: ["mute", "volume_up", "volume_down", "play_pause", "next_track", "prev_track"],
          description: "Media or volume key action to send.",
        },
        steps: {
          type: "integer",
          minimum: 1,
          maximum: 20,
          description: "Repeat count for volume_up/volume_down (default 1).",
        },
      },
      required: ["action"],
      additionalProperties: false,
    },
  },
  {
    name: "lunax_system_status",
    title: "System status summary",
    description: "Read local host CPU, memory, uptime, and battery status summary.",
    scope: "read_context",
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: "object",
      properties: {
        includeBattery: {
          type: "boolean",
          description: "Query local battery telemetry when available (default true).",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "lunax_android_status",
    title: "Android companion status",
    description:
      "Query connected Android companion device(s) over ADB for connectivity, battery, and screen wakefulness with graceful offline fallback.",
    scope: "android_bridge",
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true,
    },
    inputSchema: {
      type: "object",
      properties: {
        serial: {
          type: "string",
          description: "Optional ADB device serial to target when multiple devices are attached.",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "lunax_app_launch",
    title: "Launch desktop application",
    description:
      "Launch a local desktop application executable (denied by default unless app_launch scope is explicitly enabled).",
    scope: "app_launch",
    annotations: {
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: true,
    },
    inputSchema: {
      type: "object",
      properties: {
        app: {
          type: "string",
          minLength: 1,
          maxLength: 260,
          description: "Executable name or full path to launch without shell interpolation.",
        },
        args: {
          type: "array",
          items: { type: "string" },
          description: "Optional list of literal arguments.",
        },
      },
      required: ["app"],
      additionalProperties: false,
    },
  },
  {
    name: "lunax_power_control",
    title: "System power control",
    description:
      "Execute an allowlisted host power action (lock_screen, sleep, display_off). Denied by default unless power_control is enabled.",
    scope: "power_control",
    annotations: {
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: false,
    },
    inputSchema: {
      type: "object",
      properties: {
        action: {
          type: "string",
          enum: ["lock_screen", "sleep", "display_off"],
          description: "Allowlisted power control action.",
        },
      },
      required: ["action"],
      additionalProperties: false,
    },
  },
];

export const LUNAX_OS_TOOL_MAP: ReadonlyMap<string, LunaxOsToolDescriptor> = new Map(
  LUNAX_OS_TOOL_DESCRIPTORS.map((descriptor) => [descriptor.name, descriptor]),
);

const WindowInfoSchema = Schema.Struct({
  pid: Schema.Number,
  processName: Schema.String,
  title: Schema.String,
  handle: Schema.Number,
});

const WindowBoundsSchema = Schema.Struct({
  x: Schema.Number,
  y: Schema.Number,
  width: Schema.Number,
  height: Schema.Number,
});

const ActiveWindowOutputSchema = Schema.NullOr(
  Schema.Struct({
    pid: Schema.Number,
    processName: Schema.String,
    title: Schema.String,
    handle: Schema.Number,
    bounds: WindowBoundsSchema,
  }),
);

const FocusWindowOutputSchema = Schema.Struct({
  focused: Schema.Boolean,
  window: Schema.NullOr(WindowInfoSchema),
  message: Schema.String,
});

const CaptureScreenOutputSchema = Schema.Struct({
  width: Schema.Number,
  height: Schema.Number,
  byteLength: Schema.Number,
  base64: Schema.optional(Schema.NullOr(Schema.String)),
  filePath: Schema.optional(Schema.NullOr(Schema.String)),
});

const BatteryOutputSchema = Schema.NullOr(
  Schema.Struct({
    present: Schema.Boolean,
    percent: Schema.NullOr(Schema.Number),
    charging: Schema.NullOr(Schema.Boolean),
    status: Schema.String,
  }),
);

const AppLaunchOutputSchema = Schema.Struct({
  launched: Schema.Boolean,
  pid: Schema.NullOr(Schema.Number),
});

const FocusWindowPayloadSchema = Schema.Struct({
  pid: Schema.NullOr(Schema.Number),
  title: Schema.NullOr(Schema.String),
});

const CaptureScreenPayloadSchema = Schema.Struct({
  mode: Schema.Literals(["primary_screen", "active_window"]),
  maxWidth: Schema.Number,
  maxHeight: Schema.Number,
  outputPath: Schema.NullOr(Schema.String),
});

const MediaKeyPayloadSchema = Schema.Struct({
  vk: Schema.Number,
  steps: Schema.Number,
});

const AppLaunchPayloadSchema = Schema.Struct({
  app: Schema.String,
  args: Schema.Array(Schema.String),
});

const PowerActionPayloadSchema = Schema.Struct({
  action: Schema.Literals(["lock_screen", "sleep", "display_off"]),
});

const NativeWindowEntrySchema = Schema.Struct({
  hwnd: Schema.Number,
  pid: Schema.Number,
  processName: Schema.String,
  title: Schema.String,
  className: Schema.String,
  isActive: Schema.Boolean,
  isMinimized: Schema.Boolean,
  bounds: WindowBoundsSchema,
});

const NativeActiveWindowOutputSchema = Schema.Struct({
  activeWindow: Schema.NullOr(NativeWindowEntrySchema),
});

const NativeFocusWindowPayloadSchema = Schema.Struct({
  hwnd: Schema.optional(Schema.NullOr(Schema.Number)),
  pid: Schema.optional(Schema.NullOr(Schema.Number)),
  titleContains: Schema.optional(Schema.NullOr(Schema.String)),
  processName: Schema.optional(Schema.NullOr(Schema.String)),
});

const NativeFocusWindowOutputSchema = Schema.Struct({
  focused: Schema.Boolean,
  matched: Schema.Boolean,
  window: Schema.optional(Schema.NullOr(NativeWindowEntrySchema)),
  reason: Schema.optional(Schema.NullOr(Schema.String)),
});

const NativeCaptureScreenPayloadSchema = Schema.Struct({
  monitorIndex: Schema.Number,
  mode: Schema.Literals(["primary_screen", "active_window"]),
  maxWidth: Schema.Number,
  maxHeight: Schema.Number,
  outputPath: Schema.NullOr(Schema.String),
});

const NativeCaptureScreenOutputSchema = Schema.Struct({
  monitorIndex: Schema.Number,
  monitorCount: Schema.Number,
  originalWidth: Schema.Number,
  originalHeight: Schema.Number,
  width: Schema.Number,
  height: Schema.Number,
  byteLength: Schema.optional(Schema.Number),
  mimeType: Schema.String,
  savedPath: Schema.NullOr(Schema.String),
  base64: Schema.NullOr(Schema.String),
});

const NativeClipboardGetOutputSchema = Schema.Struct({
  text: Schema.String,
  length: Schema.Number,
  truncated: Schema.Boolean,
});

const NativeMediaKeyPayloadSchema = Schema.Struct({
  vkCode: Schema.Number,
  steps: Schema.Number,
});

const NativeBatteryOutputSchema = Schema.Struct({
  hasBattery: Schema.Boolean,
  acPowerConnected: Schema.NullOr(Schema.Boolean),
  status: Schema.String,
  chargePercent: Schema.NullOr(Schema.Number),
  batterySaverEnabled: Schema.Boolean,
  estimatedRemainingSeconds: Schema.NullOr(Schema.Number),
  fullLifetimeSeconds: Schema.NullOr(Schema.Number),
});

const NativeAppLaunchPayloadSchema = Schema.Struct({
  target: Schema.String,
  args: Schema.Array(Schema.String),
  workingDirectory: Schema.NullOr(Schema.String),
});

const NativeAppLaunchOutputSchema = Schema.Struct({
  launched: Schema.Boolean,
  target: Schema.String,
  pid: Schema.NullOr(Schema.Number),
});

const NativePowerActionPayloadSchema = Schema.Struct({
  action: Schema.Literals(["lock", "sleep", "display_off"]),
});

const decodeWindowListJson = Schema.decodeUnknownExit(
  Schema.fromJsonString(Schema.Union([Schema.Array(WindowInfoSchema), WindowInfoSchema])),
);
const decodeActiveWindowJson = Schema.decodeUnknownExit(
  Schema.fromJsonString(ActiveWindowOutputSchema),
);
const decodeFocusWindowJson = Schema.decodeUnknownExit(
  Schema.fromJsonString(FocusWindowOutputSchema),
);
const decodeCaptureScreenJson = Schema.decodeUnknownExit(
  Schema.fromJsonString(CaptureScreenOutputSchema),
);
const decodeBatteryJson = Schema.decodeUnknownExit(Schema.fromJsonString(BatteryOutputSchema));
const decodeAppLaunchJson = Schema.decodeUnknownExit(Schema.fromJsonString(AppLaunchOutputSchema));

const decodeNativeWindowListJson = Schema.decodeUnknownExit(
  Schema.fromJsonString(Schema.Array(NativeWindowEntrySchema)),
);
const decodeNativeActiveWindowJson = Schema.decodeUnknownExit(
  Schema.fromJsonString(NativeActiveWindowOutputSchema),
);
const decodeNativeFocusWindowJson = Schema.decodeUnknownExit(
  Schema.fromJsonString(NativeFocusWindowOutputSchema),
);
const decodeNativeCaptureScreenJson = Schema.decodeUnknownExit(
  Schema.fromJsonString(NativeCaptureScreenOutputSchema),
);
const decodeNativeClipboardGetJson = Schema.decodeUnknownExit(
  Schema.fromJsonString(NativeClipboardGetOutputSchema),
);
const decodeNativeBatteryJson = Schema.decodeUnknownExit(
  Schema.fromJsonString(NativeBatteryOutputSchema),
);
const decodeNativeAppLaunchJson = Schema.decodeUnknownExit(
  Schema.fromJsonString(NativeAppLaunchOutputSchema),
);

const encodeFocusWindowPayload = Schema.encodeUnknownEffect(
  Schema.fromJsonString(FocusWindowPayloadSchema),
);
const encodeCaptureScreenPayload = Schema.encodeUnknownEffect(
  Schema.fromJsonString(CaptureScreenPayloadSchema),
);
const encodeMediaKeyPayload = Schema.encodeUnknownEffect(
  Schema.fromJsonString(MediaKeyPayloadSchema),
);
const encodeAppLaunchPayload = Schema.encodeUnknownEffect(
  Schema.fromJsonString(AppLaunchPayloadSchema),
);
const encodePowerActionPayload = Schema.encodeUnknownEffect(
  Schema.fromJsonString(PowerActionPayloadSchema),
);

const encodeNativeFocusWindowPayload = Schema.encodeUnknownEffect(
  Schema.fromJsonString(NativeFocusWindowPayloadSchema),
);
const encodeNativeCaptureScreenPayload = Schema.encodeUnknownEffect(
  Schema.fromJsonString(NativeCaptureScreenPayloadSchema),
);
const encodeNativeMediaKeyPayload = Schema.encodeUnknownEffect(
  Schema.fromJsonString(NativeMediaKeyPayloadSchema),
);
const encodeNativeAppLaunchPayload = Schema.encodeUnknownEffect(
  Schema.fromJsonString(NativeAppLaunchPayloadSchema),
);
const encodeNativePowerActionPayload = Schema.encodeUnknownEffect(
  Schema.fromJsonString(NativePowerActionPayloadSchema),
);

const PS_UTF8_HEADER =
  "$ErrorActionPreference = 'Stop'; " +
  "[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); " +
  "[Console]::InputEncoding = [System.Text.UTF8Encoding]::new($false); ";

const PS_LIST_WINDOWS_SCRIPT = `${PS_UTF8_HEADER}
Add-Type -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
public static class LunaxWinEnum {
  public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);
  [DllImport("user32.dll")] public static extern int GetWindowTextLength(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
  public static List<object> ListVisible() {
    var list = new List<object>();
    EnumWindows((hWnd, lParam) => {
      if (!IsWindowVisible(hWnd)) return true;
      int len = GetWindowTextLength(hWnd);
      if (len <= 0) return true;
      var sb = new StringBuilder(len + 1);
      GetWindowText(hWnd, sb, sb.Capacity);
      string title = sb.ToString().Trim();
      if (title.Length == 0) return true;
      uint pid = 0;
      GetWindowThreadProcessId(hWnd, out pid);
      string procName = "";
      try { procName = Process.GetProcessById((int)pid).ProcessName; } catch {}
      list.Add(new { pid = (int)pid, processName = procName, title = title, handle = hWnd.ToInt64() });
      return true;
    }, IntPtr.Zero);
    return list;
  }
}
"@
$items = [LunaxWinEnum]::ListVisible()
if ($items.Count -eq 0) { "[]" } else { ConvertTo-Json -InputObject $items -Compress -Depth 4 }
`;

const PS_ACTIVE_WINDOW_SCRIPT = `${PS_UTF8_HEADER}
Add-Type -TypeDefinition @"
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
public static class LunaxActiveWin {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);
  [DllImport("user32.dll")] public static extern int GetWindowTextLength(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT rect);
  public static object Read() {
    IntPtr hWnd = GetForegroundWindow();
    if (hWnd == IntPtr.Zero) return null;
    int len = GetWindowTextLength(hWnd);
    var sb = new StringBuilder(Math.Max(len + 1, 256));
    GetWindowText(hWnd, sb, sb.Capacity);
    uint pid = 0;
    GetWindowThreadProcessId(hWnd, out pid);
    string procName = "";
    try { procName = Process.GetProcessById((int)pid).ProcessName; } catch {}
    RECT rect;
    GetWindowRect(hWnd, out rect);
    return new {
      pid = (int)pid,
      processName = procName,
      title = sb.ToString(),
      handle = hWnd.ToInt64(),
      bounds = new { x = rect.Left, y = rect.Top, width = Math.Max(0, rect.Right - rect.Left), height = Math.Max(0, rect.Bottom - rect.Top) }
    };
  }
}
"@
$w = [LunaxActiveWin]::Read()
if ($null -eq $w) { "null" } else { ConvertTo-Json -InputObject $w -Compress -Depth 4 }
`;

const PS_FOCUS_WINDOW_SCRIPT = `${PS_UTF8_HEADER}
$payload = [Console]::In.ReadToEnd() | ConvertFrom-Json
Add-Type -TypeDefinition @"
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
public static class LunaxWinFocus {
  public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);
  [DllImport("user32.dll")] public static extern int GetWindowTextLength(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
  public static object Focus(int targetPid, string titleQuery) {
    IntPtr found = IntPtr.Zero;
    int foundPid = 0;
    string foundTitle = "";
    string foundProc = "";
    EnumWindows((hWnd, lParam) => {
      if (!IsWindowVisible(hWnd)) return true;
      int len = GetWindowTextLength(hWnd);
      var sb = new StringBuilder(Math.Max(len + 1, 256));
      GetWindowText(hWnd, sb, sb.Capacity);
      string t = sb.ToString().Trim();
      uint pid = 0;
      GetWindowThreadProcessId(hWnd, out pid);
      bool matches = false;
      if (targetPid > 0 && (int)pid == targetPid) matches = true;
      else if (!string.IsNullOrEmpty(titleQuery) && t.IndexOf(titleQuery, StringComparison.OrdinalIgnoreCase) >= 0) matches = true;
      if (!matches) return true;
      found = hWnd;
      foundPid = (int)pid;
      foundTitle = t;
      try { foundProc = Process.GetProcessById((int)pid).ProcessName; } catch {}
      return false;
    }, IntPtr.Zero);
    if (found == IntPtr.Zero) {
      return new { focused = false, window = (object)null, message = "No matching visible window found." };
    }
    if (IsIconic(found)) { ShowWindow(found, 9); }
    bool ok = SetForegroundWindow(found);
    return new {
      focused = ok,
      window = new { pid = foundPid, processName = foundProc, title = foundTitle, handle = found.ToInt64() },
      message = ok ? "Window brought to foreground." : "SetForegroundWindow returned false."
    };
  }
}
"@
$pidVal = if ($null -ne $payload.pid) { [int]$payload.pid } else { 0 }
$titleVal = if ($null -ne $payload.title) { [string]$payload.title } else { "" }
$res = [LunaxWinFocus]::Focus($pidVal, $titleVal)
ConvertTo-Json -InputObject $res -Compress -Depth 4
`;

const PS_CAPTURE_SCREEN_SCRIPT = `${PS_UTF8_HEADER}
$payload = [Console]::In.ReadToEnd() | ConvertFrom-Json
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Windows.Forms
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class LunaxScreenRect {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT rect);
}
"@
$bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
$x = $bounds.X; $y = $bounds.Y; $w = $bounds.Width; $h = $bounds.Height
if ($payload.mode -eq 'active_window') {
  $fg = [LunaxScreenRect]::GetForegroundWindow()
  if ($fg -ne [IntPtr]::Zero) {
    $rect = New-Object LunaxScreenRect+RECT
    if ([LunaxScreenRect]::GetWindowRect($fg, [ref]$rect)) {
      $rw = $rect.Right - $rect.Left
      $rh = $rect.Bottom - $rect.Top
      if ($rw -gt 0 -and $rh -gt 0) { $x = $rect.Left; $y = $rect.Top; $w = $rw; $h = $rh }
    }
  }
}
$src = New-Object System.Drawing.Bitmap($w, $h)
$gfx = [System.Drawing.Graphics]::FromImage($src)
try {
  $gfx.CopyFromScreen($x, $y, 0, 0, $src.Size)
  $scale = [Math]::Min(1.0, [Math]::Min(([double]$payload.maxWidth) / $w, ([double]$payload.maxHeight) / $h))
  $tw = [Math]::Max(1, [int][Math]::Round($w * $scale))
  $th = [Math]::Max(1, [int][Math]::Round($h * $scale))
  $dst = New-Object System.Drawing.Bitmap($tw, $th)
  $dgfx = [System.Drawing.Graphics]::FromImage($dst)
  try {
    $dgfx.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $dgfx.DrawImage($src, 0, 0, $tw, $th)
    $ms = New-Object System.IO.MemoryStream
    try {
      $dst.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
      $bytes = $ms.ToArray()
      if ($null -ne $payload.outputPath -and $payload.outputPath.Length -gt 0) {
        [System.IO.File]::WriteAllBytes($payload.outputPath, $bytes)
        ConvertTo-Json -InputObject @{ width = $tw; height = $th; byteLength = $bytes.Length; filePath = $payload.outputPath; base64 = $null } -Compress
      } else {
        ConvertTo-Json -InputObject @{ width = $tw; height = $th; byteLength = $bytes.Length; base64 = [Convert]::ToBase64String($bytes); filePath = $null } -Compress
      }
    } finally { $ms.Dispose() }
  } finally { $dgfx.Dispose(); $dst.Dispose() }
} finally { $gfx.Dispose(); $src.Dispose() }
`;

const PS_CLIPBOARD_GET_SCRIPT = `${PS_UTF8_HEADER}
$val = Get-Clipboard -Raw -ErrorAction SilentlyContinue
if ($null -eq $val) { "" } else { [Console]::Out.Write($val) }
`;

const PS_CLIPBOARD_SET_SCRIPT = `${PS_UTF8_HEADER}
$val = [Console]::In.ReadToEnd()
Set-Clipboard -Value $val
`;

const PS_MEDIA_KEY_SCRIPT = `${PS_UTF8_HEADER}
$payload = [Console]::In.ReadToEnd() | ConvertFrom-Json
Add-Type -TypeDefinition @"
using System.Runtime.InteropServices;
public static class LunaxMediaKeys {
  [DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, System.UIntPtr dwExtraInfo);
  public static void Tap(byte vk, int steps) {
    for (int i = 0; i < steps; i++) {
      keybd_event(vk, 0, 0, System.UIntPtr.Zero);
      keybd_event(vk, 0, 2, System.UIntPtr.Zero);
    }
  }
}
"@
[LunaxMediaKeys]::Tap([byte]$payload.vk, [int]$payload.steps)
`;

const PS_BATTERY_SCRIPT = `${PS_UTF8_HEADER}
$b = Get-CimInstance -ClassName Win32_Battery -ErrorAction SilentlyContinue | Select-Object -First 1
if ($null -eq $b) {
  ConvertTo-Json -InputObject @{ present = $false; percent = $null; charging = $null; status = 'not_present' } -Compress
} else {
  $charging = ($b.BatteryStatus -in @(2, 6, 7, 8, 9))
  $status = if ($charging) { 'charging' } elseif ($b.BatteryStatus -eq 3) { 'full' } else { 'discharging' }
  ConvertTo-Json -InputObject @{ present = $true; percent = [int]$b.EstimatedChargeRemaining; charging = [bool]$charging; status = $status } -Compress
}
`;

const PS_APP_LAUNCH_SCRIPT = `${PS_UTF8_HEADER}
$payload = [Console]::In.ReadToEnd() | ConvertFrom-Json
$argList = @()
if ($null -ne $payload.args) { $argList = @($payload.args | ForEach-Object { [string]$_ }) }
$p = if ($argList.Count -gt 0) {
  Start-Process -FilePath ([string]$payload.app) -ArgumentList $argList -PassThru
} else {
  Start-Process -FilePath ([string]$payload.app) -PassThru
}
ConvertTo-Json -InputObject @{ launched = $true; pid = if ($null -ne $p) { [int]$p.Id } else { $null } } -Compress
`;

const PS_POWER_CONTROL_SCRIPT = `${PS_UTF8_HEADER}
$payload = [Console]::In.ReadToEnd() | ConvertFrom-Json
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class LunaxPower {
  [DllImport("user32.dll")] public static extern bool LockWorkStation();
  [DllImport("powrprof.dll")] public static extern bool SetSuspendState(bool hibernate, bool forceCritical, bool disableWakeEvent);
  [DllImport("user32.dll")] public static extern IntPtr SendMessage(IntPtr hWnd, uint Msg, IntPtr wParam, IntPtr lParam);
}
"@
switch ($payload.action) {
  'lock_screen' { [void][LunaxPower]::LockWorkStation() }
  'sleep' { [void][LunaxPower]::SetSuspendState($false, $false, $false) }
  'display_off' { [void][LunaxPower]::SendMessage([IntPtr]0xFFFF, 0x0112, [IntPtr]0xF170, [IntPtr]2) }
  default { throw "Unsupported power action" }
}
`;

const MEDIA_ACTION_VK_MAP: Readonly<Record<string, number>> = {
  mute: 0xad,
  volume_down: 0xae,
  volume_up: 0xaf,
  next_track: 0xb0,
  prev_track: 0xb1,
  play_pause: 0xb3,
};

const VALID_POWER_ACTIONS = new Set(["lock_screen", "sleep", "display_off"]);
const SAFE_ADB_SERIAL_PATTERN = /^[A-Za-z0-9._:@-]{1,128}$/;
const UNSAFE_APP_CHAR_PATTERN = /[\r\n\0;&|`$<>]/;
const MAX_SCREEN_BASE64_BYTES = 2 * 1024 * 1024;

export function makeProcessRunnerAdapter(
  processRunner: ProcessRunner.ProcessRunner["Service"],
): LunaxOsCommandRunner {
  return {
    run: (request) =>
      processRunner
        .run({
          command: request.command,
          args: request.args,
          timeout: request.timeoutMs,
          stdin: request.stdin,
          maxOutputBytes: request.maxOutputBytes ?? 1024 * 1024,
          outputMode: "truncate",
          timeoutBehavior: "timedOutResult",
        })
        .pipe(
          Effect.map((res): LunaxOsCommandResult => ({
            stdout: res.stdout,
            stderr: res.stderr,
            exitCode: res.code === null ? null : Number(res.code),
            timedOut: res.timedOut,
          })),
          Effect.mapError(
            (err) =>
              new LunaxOsCommandError({
                command: request.command,
                detail: err.message,
                timedOut: err._tag === "ProcessTimeoutError",
                cause: err,
              }),
          ),
        ),
  };
}

export const defaultSystemMetricsProvider: LunaxOsSystemMetricsProvider = {
  read: Effect.fn("lunaxOs.tools.readSystemMetrics")(function* () {
    const platform = yield* HostProcess.Platform;
    const arch = yield* HostProcess.Architecture;
    return yield* Effect.sync((): LunaxOsSystemMetricsSnapshot => {
      const cpus = NodeOS.cpus();
      const totalMem = NodeOS.totalmem();
      const freeMem = NodeOS.freemem();
      const usedMem = Math.max(0, totalMem - freeMem);
      const usedPercent = totalMem > 0 ? Math.round((usedMem / totalMem) * 1000) / 10 : 0;

      let totalTicks = 0;
      let idleTicks = 0;
      for (const cpu of cpus) {
        const t = cpu.times;
        idleTicks += t.idle;
        totalTicks += t.user + t.nice + t.sys + t.idle + t.irq;
      }
      const cpuUsagePercent =
        totalTicks > 0 ? Math.round(((totalTicks - idleTicks) / totalTicks) * 1000) / 10 : null;

      return {
        platform,
        arch,
        hostname: NodeOS.hostname(),
        uptimeSeconds: Math.round(NodeOS.uptime()),
        cpuCount: cpus.length,
        cpuModel: cpus[0]?.model.trim() ?? "unknown",
        cpuUsagePercent,
        memoryTotalBytes: totalMem,
        memoryFreeBytes: freeMem,
        memoryUsedBytes: usedMem,
        memoryUsedPercent: usedPercent,
      };
    });
  }),
};

export function parseAdbDevicesOutput(stdout: string): ReadonlyArray<LunaxOsAndroidDeviceInfo> {
  const devices: Array<LunaxOsAndroidDeviceInfo> = [];
  for (const rawLine of stdout.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.length === 0 || line.startsWith("List of devices") || line.startsWith("*")) {
      continue;
    }
    const tokens = line.split(/\s+/);
    const serial = tokens[0];
    const state = tokens[1];
    if (!serial || !state) continue;
    let product: string | null = null;
    let model: string | null = null;
    let device: string | null = null;
    let transportId: string | null = null;
    for (const token of tokens.slice(2)) {
      const eq = token.indexOf(":");
      if (eq <= 0) continue;
      const key = token.slice(0, eq);
      const val = token.slice(eq + 1);
      if (key === "product") product = val;
      else if (key === "model") model = val;
      else if (key === "device") device = val;
      else if (key === "transport_id") transportId = val;
    }
    devices.push({ serial, state, product, model, device, transportId });
  }
  return devices;
}

export function parseAdbBatteryOutput(stdout: string): LunaxOsAndroidBatteryInfo {
  const readNum = (pattern: RegExp): number | null => {
    const match = pattern.exec(stdout)?.[1];
    if (match === undefined) return null;
    const parsed = Number(match);
    return Number.isFinite(parsed) ? parsed : null;
  };
  const readBool = (pattern: RegExp): boolean | null => {
    const match = pattern.exec(stdout)?.[1]?.toLowerCase();
    if (match === "true") return true;
    if (match === "false") return false;
    return null;
  };

  const level = readNum(/^\s*level:\s*(\d+)/im);
  const scale = readNum(/^\s*scale:\s*(\d+)/im);
  const statusCode = readNum(/^\s*status:\s*(\d+)/im);
  const tempTenths = readNum(/^\s*temperature:\s*(-?\d+)/im);
  const ac = readBool(/^\s*AC powered:\s*(true|false)/im);
  const usb = readBool(/^\s*USB powered:\s*(true|false)/im);
  const wireless = readBool(/^\s*Wireless powered:\s*(true|false)/im);

  const percent =
    level !== null && scale !== null && scale > 0 ? Math.round((level / scale) * 100) : level;
  const powerSource: LunaxOsAndroidBatteryInfo["powerSource"] =
    ac === true
      ? "ac"
      : usb === true
        ? "usb"
        : wireless === true
          ? "wireless"
          : ac === false && usb === false && wireless === false
            ? "battery"
            : "unknown";
  const charging =
    ac === true || usb === true || wireless === true || statusCode === 2
      ? true
      : statusCode === 3 || statusCode === 4 || powerSource === "battery"
        ? false
        : null;

  return {
    level,
    scale,
    percent,
    charging,
    powerSource,
    temperatureC: tempTenths !== null ? Math.round(tempTenths) / 10 : null,
  };
}

export function parseAdbPowerOutput(stdout: string): LunaxOsAndroidScreenInfo {
  const wakeMatch = /\bmWakefulness=([A-Za-z]+)/i.exec(stdout)?.[1]?.toLowerCase();
  const displayMatch = /Display Power:\s*state=([A-Z_]+)/i.exec(stdout)?.[1]?.toUpperCase();
  const interactiveMatch = /\bmHoldingDisplaySuspendBlocker=(true|false)/i
    .exec(stdout)?.[1]
    ?.toLowerCase();

  let wakefulness: LunaxOsAndroidScreenInfo["wakefulness"] = "unknown";
  if (wakeMatch === "awake") wakefulness = "awake";
  else if (wakeMatch === "asleep") wakefulness = "asleep";
  else if (wakeMatch === "dozing" || wakeMatch === "dreaming") wakefulness = "dozing";

  let screenOn: boolean | null = null;
  if (displayMatch === "ON") screenOn = true;
  else if (displayMatch === "OFF" || displayMatch === "DOZE") screenOn = false;
  else if (wakefulness === "awake") screenOn = true;
  else if (wakefulness === "asleep") screenOn = false;
  else if (interactiveMatch === "true") screenOn = true;
  else if (interactiveMatch === "false") screenOn = false;

  return { wakefulness, screenOn };
}

export const resolveLunaxOsBinaryPath = Effect.fn("lunaxOs.resolveBinaryPath")(function* (
  cwd: string,
  explicitPath?: string | undefined,
  resourceMonitorPath?: string | undefined,
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const env = yield* HostProcess.Environment;
  const platform = yield* HostProcess.Platform;
  const arch = yield* HostProcess.Architecture;

  const exeName = platform === "win32" ? "lunax-os.exe" : "lunax-os";
  const platformKey = `${platform}-${arch}`;
  const rawCandidates: string[] = [];

  if (explicitPath && explicitPath.trim().length > 0) {
    rawCandidates.push(explicitPath.trim());
  }
  const envPath = env.LUNAX_OS_BINARY_PATH?.trim();
  if (envPath) {
    rawCandidates.push(envPath);
  }
  if (resourceMonitorPath && resourceMonitorPath.trim().length > 0) {
    rawCandidates.push(
      path.resolve(path.dirname(resourceMonitorPath.trim()), "../lunax-os", exeName),
    );
  }
  if (cwd.trim().length > 0) {
    rawCandidates.push(
      path.resolve(
        cwd,
        "native",
        "lunax-os",
        "target",
        "x86_64-pc-windows-msvc",
        "release",
        exeName,
      ),
      path.resolve(cwd, "native", "lunax-os", "target", "release", exeName),
      path.resolve(cwd, "native", "lunax-os", "target", "debug", exeName),
    );
  }
  const resourcesPath = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath;
  if (resourcesPath) {
    rawCandidates.push(
      path.resolve(resourcesPath, "lunax-os", platformKey, exeName),
      path.resolve(resourcesPath, "lunax-os", exeName),
    );
  }
  const moduleDir = import.meta.dirname;
  if (moduleDir) {
    rawCandidates.push(
      path.resolve(
        moduleDir,
        "../../../../../native/lunax-os/target/x86_64-pc-windows-msvc/release",
        exeName,
      ),
      path.resolve(
        moduleDir,
        "../../../../native/lunax-os/target/x86_64-pc-windows-msvc/release",
        exeName,
      ),
      path.resolve(moduleDir, "../../../../../native/lunax-os/target/release", exeName),
      path.resolve(moduleDir, "../../../../native/lunax-os/target/release", exeName),
      path.resolve(moduleDir, "../../../native/lunax-os/target/release", exeName),
      path.resolve(moduleDir, "../../../../../native/lunax-os/target/debug", exeName),
      path.resolve(moduleDir, "../../../../native/lunax-os/target/debug", exeName),
      path.resolve(moduleDir, "../../lunax-os", platformKey, exeName),
      path.resolve(moduleDir, "../../lunax-os", exeName),
      path.resolve(moduleDir, "../lunax-os", platformKey, exeName),
      path.resolve(moduleDir, "../lunax-os", exeName),
    );
  }

  const seen = new Set<string>();
  for (const candidate of rawCandidates) {
    if (seen.has(candidate)) continue;
    seen.add(candidate);
    const exists = yield* fs.exists(candidate).pipe(Effect.orElseSucceed(() => false));
    if (exists) {
      return candidate;
    }
  }
  return undefined;
});

export interface LunaxOsToolExecutionContext {
  readonly runner: LunaxOsCommandRunner;
  readonly platform: NodeJS.Platform;
  readonly metricsProvider: LunaxOsSystemMetricsProvider;
  readonly artifactDir: string;
  readonly maxClipboardChars: number;
  readonly defaultTimeoutMs: number;
  readonly nextSequence: () => number;
  readonly nativeBinaryPath?: string | null | undefined;
}

function getNativeBinaryPath(ctx: LunaxOsToolExecutionContext): string | undefined {
  const raw = ctx.nativeBinaryPath?.trim();
  return raw && raw.length > 0 ? raw : undefined;
}

const requireWindows = (
  ctx: LunaxOsToolExecutionContext,
  tool: LunaxOsToolName,
): Effect.Effect<void, LunaxOsToolError> =>
  ctx.platform === "win32"
    ? Effect.void
    : Effect.fail(
        new LunaxOsToolError({
          code: "unsupported_platform",
          tool,
          detail: `${tool} requires Windows (current platform: ${ctx.platform}).`,
        }),
      );

const runNativeBinary = Effect.fn("lunaxOs.tools.runNativeBinary")(function* (
  ctx: LunaxOsToolExecutionContext,
  nativeBinaryPath: string,
  tool: LunaxOsToolName,
  subcommand: string,
  options?: {
    readonly stdin?: string | undefined;
    readonly timeoutMs?: number | undefined;
    readonly maxOutputBytes?: number | undefined;
  },
) {
  const timeoutMs = Math.min(options?.timeoutMs ?? ctx.defaultTimeoutMs, ctx.defaultTimeoutMs);
  const result = yield* ctx.runner
    .run({
      command: nativeBinaryPath,
      args: [subcommand],
      timeoutMs,
      stdin: options?.stdin,
      maxOutputBytes: options?.maxOutputBytes,
    })
    .pipe(
      Effect.mapError(
        (err) =>
          new LunaxOsToolError({
            code: err.timedOut ? "timeout" : "execution_failed",
            tool,
            detail: err.detail,
            cause: err,
          }),
      ),
    );
  if (result.timedOut) {
    return yield* new LunaxOsToolError({
      code: "timeout",
      tool,
      detail: `Command timed out after ${timeoutMs}ms.`,
    });
  }
  if (result.exitCode !== 0) {
    const stderr = result.stderr.trim();
    return yield* new LunaxOsToolError({
      code: "execution_failed",
      tool,
      detail:
        stderr.length > 0
          ? stderr.slice(0, 400)
          : `${subcommand} exited with code ${result.exitCode ?? "unknown"}.`,
    });
  }
  return result.stdout;
});

const runPowerShell = Effect.fn("lunaxOs.tools.runPowerShell")(function* (
  ctx: LunaxOsToolExecutionContext,
  tool: LunaxOsToolName,
  script: string,
  options?: {
    readonly stdin?: string | undefined;
    readonly timeoutMs?: number | undefined;
    readonly maxOutputBytes?: number | undefined;
  },
) {
  const timeoutMs = Math.min(options?.timeoutMs ?? ctx.defaultTimeoutMs, ctx.defaultTimeoutMs);
  const result = yield* ctx.runner
    .run({
      command: "powershell.exe",
      args: ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script],
      timeoutMs,
      stdin: options?.stdin,
      maxOutputBytes: options?.maxOutputBytes,
    })
    .pipe(
      Effect.mapError(
        (err) =>
          new LunaxOsToolError({
            code: err.timedOut ? "timeout" : "execution_failed",
            tool,
            detail: err.detail,
            cause: err,
          }),
      ),
    );
  if (result.timedOut) {
    return yield* new LunaxOsToolError({
      code: "timeout",
      tool,
      detail: `Command timed out after ${timeoutMs}ms.`,
    });
  }
  if (result.exitCode !== 0) {
    const stderr = result.stderr.trim();
    return yield* new LunaxOsToolError({
      code: "execution_failed",
      tool,
      detail:
        stderr.length > 0
          ? stderr.slice(0, 400)
          : `PowerShell exited with code ${result.exitCode ?? "unknown"}.`,
    });
  }
  return result.stdout;
});

function readOptionalString(args: Record<string, unknown>, key: string): string | undefined {
  const val = args[key];
  return typeof val === "string" ? val : undefined;
}

function readOptionalInt(args: Record<string, unknown>, key: string): number | undefined {
  const val = args[key];
  if (typeof val !== "number" || !Number.isFinite(val)) return undefined;
  return Math.trunc(val);
}

const executeListWindows = Effect.fn("lunaxOs.tools.listWindows")(function* (
  ctx: LunaxOsToolExecutionContext,
  args: Record<string, unknown>,
) {
  yield* requireWindows(ctx, "lunax_list_windows");
  const filterRaw = readOptionalString(args, "filter")?.trim();
  const maxResultsRaw = readOptionalInt(args, "maxResults") ?? 50;
  const maxResults = Math.max(1, Math.min(200, maxResultsRaw));

  const nativeBin = getNativeBinaryPath(ctx);
  let windows: ReadonlyArray<LunaxOsWindowInfo> = [];

  if (nativeBin) {
    const stdout = yield* runNativeBinary(ctx, nativeBin, "lunax_list_windows", "list-windows");
    const trimmed = stdout.trim();
    if (trimmed.length > 0) {
      const decoded = decodeNativeWindowListJson(trimmed);
      if (Exit.isFailure(decoded)) {
        return yield* new LunaxOsToolError({
          code: "execution_failed",
          tool: "lunax_list_windows",
          detail: "Failed to parse window list output.",
        });
      }
      windows = decoded.value.map((w) => ({
        pid: w.pid,
        processName: w.processName,
        title: w.title,
        handle: w.hwnd,
      }));
    }
  } else {
    const stdout = yield* runPowerShell(ctx, "lunax_list_windows", PS_LIST_WINDOWS_SCRIPT);
    const trimmed = stdout.trim();
    if (trimmed.length > 0) {
      const decoded = decodeWindowListJson(trimmed);
      if (Exit.isFailure(decoded)) {
        return yield* new LunaxOsToolError({
          code: "execution_failed",
          tool: "lunax_list_windows",
          detail: "Failed to parse window list output.",
        });
      }
      windows = Array.isArray(decoded.value) ? decoded.value : [decoded.value];
    }
  }

  const filterLower = filterRaw?.toLowerCase();
  const filtered = filterLower
    ? windows.filter(
        (w) =>
          w.title.toLowerCase().includes(filterLower) ||
          w.processName.toLowerCase().includes(filterLower),
      )
    : windows;

  const sliced = filtered.slice(0, maxResults);
  return {
    count: sliced.length,
    totalVisible: windows.length,
    windows: sliced,
  };
});

const executeActiveWindow = Effect.fn("lunaxOs.tools.activeWindow")(function* (
  ctx: LunaxOsToolExecutionContext,
) {
  yield* requireWindows(ctx, "lunax_active_window");
  const nativeBin = getNativeBinaryPath(ctx);
  if (nativeBin) {
    const stdout = yield* runNativeBinary(ctx, nativeBin, "lunax_active_window", "active-window");
    const trimmed = stdout.trim();
    if (trimmed.length === 0 || trimmed === "null") {
      return { active: false, window: null as LunaxOsActiveWindowInfo | null };
    }
    const decoded = decodeNativeActiveWindowJson(trimmed);
    if (Exit.isFailure(decoded)) {
      return yield* new LunaxOsToolError({
        code: "execution_failed",
        tool: "lunax_active_window",
        detail: "Failed to parse active window output.",
      });
    }
    const active = decoded.value.activeWindow;
    const window: LunaxOsActiveWindowInfo | null = active
      ? {
          pid: active.pid,
          processName: active.processName,
          title: active.title,
          handle: active.hwnd,
          bounds: active.bounds,
        }
      : null;
    return {
      active: window !== null,
      window,
    };
  }

  const stdout = yield* runPowerShell(ctx, "lunax_active_window", PS_ACTIVE_WINDOW_SCRIPT);
  const trimmed = stdout.trim();
  if (trimmed.length === 0 || trimmed === "null") {
    return { active: false, window: null as LunaxOsActiveWindowInfo | null };
  }
  const decoded = decodeActiveWindowJson(trimmed);
  if (Exit.isFailure(decoded)) {
    return yield* new LunaxOsToolError({
      code: "execution_failed",
      tool: "lunax_active_window",
      detail: "Failed to parse active window output.",
    });
  }
  return {
    active: decoded.value !== null,
    window: decoded.value,
  };
});

const executeFocusWindow = Effect.fn("lunaxOs.tools.focusWindow")(function* (
  ctx: LunaxOsToolExecutionContext,
  args: Record<string, unknown>,
) {
  yield* requireWindows(ctx, "lunax_focus_window");
  const pid = readOptionalInt(args, "pid");
  const title = readOptionalString(args, "title")?.trim();

  if (pid !== undefined && pid <= 0) {
    return yield* new LunaxOsToolError({
      code: "validation_error",
      tool: "lunax_focus_window",
      detail: "pid must be a positive integer.",
    });
  }
  if (pid === undefined && (!title || title.length === 0)) {
    return yield* new LunaxOsToolError({
      code: "validation_error",
      tool: "lunax_focus_window",
      detail: "Provide at least one of 'pid' or non-empty 'title'.",
    });
  }

  const nativeBin = getNativeBinaryPath(ctx);
  if (nativeBin) {
    const stdin = yield* encodeNativeFocusWindowPayload({
      pid: pid ?? null,
      titleContains: title && title.length > 0 ? title : null,
    }).pipe(
      Effect.mapError(
        (cause) =>
          new LunaxOsToolError({
            code: "validation_error",
            tool: "lunax_focus_window",
            detail: "Failed to encode window focus payload.",
            cause,
          }),
      ),
    );
    const stdout = yield* runNativeBinary(ctx, nativeBin, "lunax_focus_window", "focus-window", {
      stdin,
    });
    const decoded = decodeNativeFocusWindowJson(stdout.trim());
    if (Exit.isFailure(decoded)) {
      return yield* new LunaxOsToolError({
        code: "execution_failed",
        tool: "lunax_focus_window",
        detail: "Failed to parse focus window output.",
      });
    }
    const win = decoded.value.window ?? null;
    return {
      focused: decoded.value.focused,
      window: win
        ? {
            pid: win.pid,
            processName: win.processName,
            title: win.title,
            handle: win.hwnd,
          }
        : null,
      message:
        decoded.value.reason ??
        (decoded.value.focused
          ? "Window brought to foreground."
          : decoded.value.matched
            ? "SetForegroundWindow returned false."
            : "No matching visible window found."),
    };
  }

  const stdin = yield* encodeFocusWindowPayload({
    pid: pid ?? null,
    title: title && title.length > 0 ? title : null,
  }).pipe(
    Effect.mapError(
      (cause) =>
        new LunaxOsToolError({
          code: "validation_error",
          tool: "lunax_focus_window",
          detail: "Failed to encode window focus payload.",
          cause,
        }),
    ),
  );

  const stdout = yield* runPowerShell(ctx, "lunax_focus_window", PS_FOCUS_WINDOW_SCRIPT, {
    stdin,
  });
  const decoded = decodeFocusWindowJson(stdout.trim());
  if (Exit.isFailure(decoded)) {
    return yield* new LunaxOsToolError({
      code: "execution_failed",
      tool: "lunax_focus_window",
      detail: "Failed to parse focus window output.",
    });
  }
  return decoded.value;
});

const executeCaptureScreen = Effect.fn("lunaxOs.tools.captureScreen")(function* (
  ctx: LunaxOsToolExecutionContext,
  args: Record<string, unknown>,
) {
  yield* requireWindows(ctx, "lunax_capture_screen");
  const modeRaw = readOptionalString(args, "mode") ?? "primary_screen";
  if (modeRaw !== "primary_screen" && modeRaw !== "active_window") {
    return yield* new LunaxOsToolError({
      code: "validation_error",
      tool: "lunax_capture_screen",
      detail: "mode must be 'primary_screen' or 'active_window'.",
    });
  }
  const outputRaw = readOptionalString(args, "output") ?? "base64";
  if (outputRaw !== "base64" && outputRaw !== "file") {
    return yield* new LunaxOsToolError({
      code: "validation_error",
      tool: "lunax_capture_screen",
      detail: "output must be 'base64' or 'file'.",
    });
  }
  const maxWidth = Math.max(64, Math.min(2560, readOptionalInt(args, "maxWidth") ?? 1280));
  const maxHeight = Math.max(64, Math.min(2560, readOptionalInt(args, "maxHeight") ?? 720));

  let outputPath: string | null = null;
  if (outputRaw === "file") {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const nowMs = yield* Clock.currentTimeMillis;
    const seq = ctx.nextSequence();
    yield* fs.makeDirectory(ctx.artifactDir, { recursive: true }).pipe(
      Effect.mapError(
        (cause) =>
          new LunaxOsToolError({
            code: "execution_failed",
            tool: "lunax_capture_screen",
            detail: `Failed to prepare capture directory ${ctx.artifactDir}.`,
            cause,
          }),
      ),
    );
    outputPath = path.join(ctx.artifactDir, `screen-${nowMs.toString(36)}-${seq.toString(36)}.png`);
  }

  const nativeBin = getNativeBinaryPath(ctx);
  if (nativeBin) {
    const stdin = yield* encodeNativeCaptureScreenPayload({
      monitorIndex: 0,
      mode: modeRaw,
      maxWidth,
      maxHeight,
      outputPath,
    }).pipe(
      Effect.mapError(
        (cause) =>
          new LunaxOsToolError({
            code: "validation_error",
            tool: "lunax_capture_screen",
            detail: "Failed to encode capture payload.",
            cause,
          }),
      ),
    );
    const stdout = yield* runNativeBinary(
      ctx,
      nativeBin,
      "lunax_capture_screen",
      "capture-screen",
      {
        stdin,
        maxOutputBytes: 4 * 1024 * 1024,
      },
    );
    const decoded = decodeNativeCaptureScreenJson(stdout.trim());
    if (Exit.isFailure(decoded)) {
      return yield* new LunaxOsToolError({
        code: "execution_failed",
        tool: "lunax_capture_screen",
        detail: "Failed to parse screen capture output.",
      });
    }
    const capture = decoded.value;
    const byteLength =
      capture.byteLength ?? (capture.base64 ? Buffer.from(capture.base64, "base64").byteLength : 0);
    if (outputRaw === "base64" && byteLength > MAX_SCREEN_BASE64_BYTES) {
      return yield* new LunaxOsToolError({
        code: "validation_error",
        tool: "lunax_capture_screen",
        detail: `Captured PNG (${byteLength} bytes) exceeds inline base64 cap (${MAX_SCREEN_BASE64_BYTES} bytes). Reduce maxWidth/maxHeight or use output='file'.`,
      });
    }
    return {
      format: "png" as const,
      mimeType: "image/png" as const,
      mode: modeRaw,
      width: capture.width,
      height: capture.height,
      byteLength,
      ...(outputRaw === "file"
        ? { filePath: capture.savedPath ?? outputPath }
        : { base64: capture.base64 ?? "" }),
    };
  }

  const stdin = yield* encodeCaptureScreenPayload({
    mode: modeRaw,
    maxWidth,
    maxHeight,
    outputPath,
  }).pipe(
    Effect.mapError(
      (cause) =>
        new LunaxOsToolError({
          code: "validation_error",
          tool: "lunax_capture_screen",
          detail: "Failed to encode capture payload.",
          cause,
        }),
    ),
  );

  const stdout = yield* runPowerShell(ctx, "lunax_capture_screen", PS_CAPTURE_SCREEN_SCRIPT, {
    stdin,
    maxOutputBytes: 4 * 1024 * 1024,
  });
  const decoded = decodeCaptureScreenJson(stdout.trim());
  if (Exit.isFailure(decoded)) {
    return yield* new LunaxOsToolError({
      code: "execution_failed",
      tool: "lunax_capture_screen",
      detail: "Failed to parse screen capture output.",
    });
  }
  const capture = decoded.value;
  if (outputRaw === "base64" && capture.byteLength > MAX_SCREEN_BASE64_BYTES) {
    return yield* new LunaxOsToolError({
      code: "validation_error",
      tool: "lunax_capture_screen",
      detail: `Captured PNG (${capture.byteLength} bytes) exceeds inline base64 cap (${MAX_SCREEN_BASE64_BYTES} bytes). Reduce maxWidth/maxHeight or use output='file'.`,
    });
  }
  return {
    format: "png" as const,
    mimeType: "image/png" as const,
    mode: modeRaw,
    width: capture.width,
    height: capture.height,
    byteLength: capture.byteLength,
    ...(outputRaw === "file"
      ? { filePath: capture.filePath ?? outputPath }
      : { base64: capture.base64 ?? "" }),
  };
});

const executeClipboardGet = Effect.fn("lunaxOs.tools.clipboardGet")(function* (
  ctx: LunaxOsToolExecutionContext,
  args: Record<string, unknown>,
) {
  yield* requireWindows(ctx, "lunax_clipboard_get");
  const requested = readOptionalInt(args, "maxChars");
  const maxChars = Math.max(
    1,
    Math.min(ctx.maxClipboardChars, requested ?? Math.min(16_384, ctx.maxClipboardChars)),
  );
  const nativeBin = getNativeBinaryPath(ctx);
  let rawText: string;
  if (nativeBin) {
    const stdout = yield* runNativeBinary(ctx, nativeBin, "lunax_clipboard_get", "clipboard-get", {
      timeoutMs: Math.min(4_000, ctx.defaultTimeoutMs),
      maxOutputBytes: Math.max(256 * 1024, ctx.maxClipboardChars * 4),
    });
    const decoded = decodeNativeClipboardGetJson(stdout.trim());
    if (Exit.isFailure(decoded)) {
      return yield* new LunaxOsToolError({
        code: "execution_failed",
        tool: "lunax_clipboard_get",
        detail: "Failed to parse clipboard output.",
      });
    }
    rawText = decoded.value.text;
  } else {
    rawText = yield* runPowerShell(ctx, "lunax_clipboard_get", PS_CLIPBOARD_GET_SCRIPT, {
      timeoutMs: Math.min(4_000, ctx.defaultTimeoutMs),
      maxOutputBytes: Math.max(256 * 1024, ctx.maxClipboardChars * 4),
    });
  }
  const truncated = rawText.length > maxChars;
  return {
    text: truncated ? rawText.slice(0, maxChars) : rawText,
    truncated,
    originalLength: rawText.length,
    maxChars,
  };
});

const executeClipboardSet = Effect.fn("lunaxOs.tools.clipboardSet")(function* (
  ctx: LunaxOsToolExecutionContext,
  args: Record<string, unknown>,
) {
  yield* requireWindows(ctx, "lunax_clipboard_set");
  const text = args.text;
  if (typeof text !== "string") {
    return yield* new LunaxOsToolError({
      code: "validation_error",
      tool: "lunax_clipboard_set",
      detail: "'text' must be a string.",
    });
  }
  if (text.length > ctx.maxClipboardChars) {
    return yield* new LunaxOsToolError({
      code: "validation_error",
      tool: "lunax_clipboard_set",
      detail: `Clipboard payload (${text.length} chars) exceeds policy limit (${ctx.maxClipboardChars} chars).`,
    });
  }
  const nativeBin = getNativeBinaryPath(ctx);
  if (nativeBin) {
    yield* runNativeBinary(ctx, nativeBin, "lunax_clipboard_set", "clipboard-set", {
      stdin: text,
      timeoutMs: Math.min(4_000, ctx.defaultTimeoutMs),
    });
  } else {
    yield* runPowerShell(ctx, "lunax_clipboard_set", PS_CLIPBOARD_SET_SCRIPT, {
      stdin: text,
      timeoutMs: Math.min(4_000, ctx.defaultTimeoutMs),
    });
  }
  return {
    written: true,
    charCount: text.length,
  };
});

const executeMediaAudio = Effect.fn("lunaxOs.tools.mediaAudio")(function* (
  ctx: LunaxOsToolExecutionContext,
  args: Record<string, unknown>,
) {
  yield* requireWindows(ctx, "lunax_media_audio");
  const action = readOptionalString(args, "action");
  const vk = action !== undefined ? MEDIA_ACTION_VK_MAP[action] : undefined;
  if (action === undefined || vk === undefined) {
    return yield* new LunaxOsToolError({
      code: "validation_error",
      tool: "lunax_media_audio",
      detail:
        "action must be one of: mute, volume_up, volume_down, play_pause, next_track, prev_track.",
    });
  }
  const stepsRaw = readOptionalInt(args, "steps") ?? 1;
  const steps =
    action === "volume_up" || action === "volume_down" ? Math.max(1, Math.min(20, stepsRaw)) : 1;
  const nativeBin = getNativeBinaryPath(ctx);
  if (nativeBin) {
    const stdin = yield* encodeNativeMediaKeyPayload({ vkCode: vk, steps }).pipe(
      Effect.mapError(
        (cause) =>
          new LunaxOsToolError({
            code: "validation_error",
            tool: "lunax_media_audio",
            detail: "Failed to encode media key payload.",
            cause,
          }),
      ),
    );
    yield* runNativeBinary(ctx, nativeBin, "lunax_media_audio", "media-key", {
      stdin,
      timeoutMs: Math.min(4_000, ctx.defaultTimeoutMs),
    });
  } else {
    const stdin = yield* encodeMediaKeyPayload({ vk, steps }).pipe(
      Effect.mapError(
        (cause) =>
          new LunaxOsToolError({
            code: "validation_error",
            tool: "lunax_media_audio",
            detail: "Failed to encode media key payload.",
            cause,
          }),
      ),
    );
    yield* runPowerShell(ctx, "lunax_media_audio", PS_MEDIA_KEY_SCRIPT, {
      stdin,
      timeoutMs: Math.min(4_000, ctx.defaultTimeoutMs),
    });
  }
  return {
    ok: true,
    action,
    steps,
    virtualKey: vk,
  };
});

const executeSystemStatus = Effect.fn("lunaxOs.tools.systemStatus")(function* (
  ctx: LunaxOsToolExecutionContext,
  args: Record<string, unknown>,
) {
  const includeBattery = args.includeBattery !== false;
  const metrics = yield* ctx.metricsProvider.read();
  let battery: LunaxOsBatteryInfo | null = null;

  if (includeBattery && ctx.platform === "win32") {
    const nativeBin = getNativeBinaryPath(ctx);
    if (nativeBin) {
      const probe = yield* runNativeBinary(ctx, nativeBin, "lunax_system_status", "battery", {
        timeoutMs: Math.min(3_000, ctx.defaultTimeoutMs),
      }).pipe(Effect.option);
      if (probe._tag === "Some") {
        const decoded = decodeNativeBatteryJson(probe.value.trim());
        if (Exit.isSuccess(decoded)) {
          const b = decoded.value;
          battery = {
            present: b.hasBattery,
            percent: b.chargePercent,
            charging: b.hasBattery ? b.status === "charging" : null,
            status: b.status,
          };
        }
      }
    } else {
      const probe = yield* runPowerShell(ctx, "lunax_system_status", PS_BATTERY_SCRIPT, {
        timeoutMs: Math.min(3_000, ctx.defaultTimeoutMs),
      }).pipe(Effect.option);
      if (probe._tag === "Some") {
        const decoded = decodeBatteryJson(probe.value.trim());
        if (Exit.isSuccess(decoded) && decoded.value !== null) {
          battery = decoded.value;
        }
      }
    }
    battery ??= {
      present: false,
      percent: null,
      charging: null,
      status: "unavailable",
    };
  }

  return {
    platform: metrics.platform,
    arch: metrics.arch,
    hostname: metrics.hostname,
    uptimeSeconds: metrics.uptimeSeconds,
    cpu: {
      cores: metrics.cpuCount,
      model: metrics.cpuModel,
      usagePercent: metrics.cpuUsagePercent,
    },
    memory: {
      totalBytes: metrics.memoryTotalBytes,
      freeBytes: metrics.memoryFreeBytes,
      usedBytes: metrics.memoryUsedBytes,
      usedPercent: metrics.memoryUsedPercent,
    },
    battery,
  };
});

const executeAndroidStatus = Effect.fn("lunaxOs.tools.androidStatus")(function* (
  ctx: LunaxOsToolExecutionContext,
  args: Record<string, unknown>,
) {
  const requestedSerial = readOptionalString(args, "serial")?.trim();
  if (requestedSerial !== undefined && requestedSerial.length > 0) {
    if (!SAFE_ADB_SERIAL_PATTERN.test(requestedSerial)) {
      return yield* new LunaxOsToolError({
        code: "validation_error",
        tool: "lunax_android_status",
        detail: "Invalid ADB device serial format.",
      });
    }
  }

  const devicesRun = yield* ctx.runner
    .run({
      command: "adb",
      args: ["devices", "-l"],
      timeoutMs: Math.min(4_000, ctx.defaultTimeoutMs),
      maxOutputBytes: 256 * 1024,
    })
    .pipe(Effect.result);

  if (devicesRun._tag === "Failure") {
    return {
      adbAvailable: false,
      connected: false,
      status: "adb_unavailable",
      devices: [],
      selectedDevice: null,
      battery: null,
      screen: null,
      message: "ADB binary is unavailable or could not be executed.",
    } satisfies LunaxOsAndroidStatusResult;
  }

  const devicesRes = devicesRun.success;
  if (devicesRes.timedOut) {
    return {
      adbAvailable: true,
      connected: false,
      status: "offline",
      devices: [],
      selectedDevice: null,
      battery: null,
      screen: null,
      message: "ADB device query timed out.",
    } satisfies LunaxOsAndroidStatusResult;
  }

  if (devicesRes.exitCode !== 0) {
    return {
      adbAvailable: false,
      connected: false,
      status: "adb_unavailable",
      devices: [],
      selectedDevice: null,
      battery: null,
      screen: null,
      message:
        devicesRes.stderr.trim() || `ADB exited with status ${devicesRes.exitCode ?? "unknown"}.`,
    } satisfies LunaxOsAndroidStatusResult;
  }

  const devices = parseAdbDevicesOutput(devicesRes.stdout);
  if (devices.length === 0) {
    return {
      adbAvailable: true,
      connected: false,
      status: "offline",
      devices: [],
      selectedDevice: null,
      battery: null,
      screen: null,
      message: "No Android companion device connected via ADB.",
    } satisfies LunaxOsAndroidStatusResult;
  }

  const selected =
    requestedSerial && requestedSerial.length > 0
      ? (devices.find((d) => d.serial === requestedSerial) ?? null)
      : (devices.find((d) => d.state === "device") ?? devices[0] ?? null);

  if (!selected) {
    return {
      adbAvailable: true,
      connected: false,
      status: "offline",
      devices,
      selectedDevice: null,
      battery: null,
      screen: null,
      message: `Android device '${requestedSerial}' is not connected.`,
    } satisfies LunaxOsAndroidStatusResult;
  }

  if (selected.state !== "device") {
    const status = selected.state === "unauthorized" ? "unauthorized" : "offline";
    return {
      adbAvailable: true,
      connected: false,
      status,
      devices,
      selectedDevice: selected,
      battery: null,
      screen: null,
      message:
        status === "unauthorized"
          ? `Android device '${selected.serial}' requires USB debugging authorization.`
          : `Android device '${selected.serial}' is ${selected.state}.`,
    } satisfies LunaxOsAndroidStatusResult;
  }

  const [batteryRun, powerRun] = yield* Effect.all(
    [
      ctx.runner
        .run({
          command: "adb",
          args: ["-s", selected.serial, "shell", "dumpsys", "battery"],
          timeoutMs: Math.min(3_500, ctx.defaultTimeoutMs),
          maxOutputBytes: 128 * 1024,
        })
        .pipe(Effect.option),
      ctx.runner
        .run({
          command: "adb",
          args: ["-s", selected.serial, "shell", "dumpsys", "power"],
          timeoutMs: Math.min(3_500, ctx.defaultTimeoutMs),
          maxOutputBytes: 256 * 1024,
        })
        .pipe(Effect.option),
    ],
    { concurrency: "unbounded" },
  );

  const battery =
    batteryRun._tag === "Some" && !batteryRun.value.timedOut && batteryRun.value.exitCode === 0
      ? parseAdbBatteryOutput(batteryRun.value.stdout)
      : null;

  const screen =
    powerRun._tag === "Some" && !powerRun.value.timedOut && powerRun.value.exitCode === 0
      ? parseAdbPowerOutput(powerRun.value.stdout)
      : null;

  return {
    adbAvailable: true,
    connected: true,
    status: "connected",
    devices,
    selectedDevice: selected,
    battery,
    screen,
    message: `Connected to Android companion '${selected.model ?? selected.serial}'.`,
  } satisfies LunaxOsAndroidStatusResult;
});

const executeAppLaunch = Effect.fn("lunaxOs.tools.appLaunch")(function* (
  ctx: LunaxOsToolExecutionContext,
  args: Record<string, unknown>,
) {
  yield* requireWindows(ctx, "lunax_app_launch");
  const app = readOptionalString(args, "app")?.trim();
  if (!app || app.length === 0 || app.length > 260 || UNSAFE_APP_CHAR_PATTERN.test(app)) {
    return yield* new LunaxOsToolError({
      code: "validation_error",
      tool: "lunax_app_launch",
      detail: "Invalid or unsafe application name/path.",
    });
  }
  const rawArgs = args.args;
  const parsedArgs: Array<string> = [];
  if (rawArgs !== undefined) {
    if (!Array.isArray(rawArgs) || rawArgs.some((item) => typeof item !== "string")) {
      return yield* new LunaxOsToolError({
        code: "validation_error",
        tool: "lunax_app_launch",
        detail: "'args' must be an array of strings.",
      });
    }
    parsedArgs.push(...(rawArgs as ReadonlyArray<string>));
  }
  const nativeBin = getNativeBinaryPath(ctx);
  if (nativeBin) {
    const stdin = yield* encodeNativeAppLaunchPayload({
      target: app,
      args: parsedArgs,
      workingDirectory: null,
    }).pipe(
      Effect.mapError(
        (cause) =>
          new LunaxOsToolError({
            code: "validation_error",
            tool: "lunax_app_launch",
            detail: "Failed to encode app launch payload.",
            cause,
          }),
      ),
    );
    const stdout = yield* runNativeBinary(ctx, nativeBin, "lunax_app_launch", "app-launch", {
      stdin,
      timeoutMs: Math.min(5_000, ctx.defaultTimeoutMs),
    });
    const decoded = decodeNativeAppLaunchJson(stdout.trim());
    if (Exit.isFailure(decoded)) {
      return yield* new LunaxOsToolError({
        code: "execution_failed",
        tool: "lunax_app_launch",
        detail: "Failed to parse app launch output.",
      });
    }
    return {
      launched: decoded.value.launched,
      app,
      pid: decoded.value.pid,
    };
  }

  const stdin = yield* encodeAppLaunchPayload({ app, args: parsedArgs }).pipe(
    Effect.mapError(
      (cause) =>
        new LunaxOsToolError({
          code: "validation_error",
          tool: "lunax_app_launch",
          detail: "Failed to encode app launch payload.",
          cause,
        }),
    ),
  );
  const stdout = yield* runPowerShell(ctx, "lunax_app_launch", PS_APP_LAUNCH_SCRIPT, {
    stdin,
    timeoutMs: Math.min(5_000, ctx.defaultTimeoutMs),
  });
  const decoded = decodeAppLaunchJson(stdout.trim());
  if (Exit.isFailure(decoded)) {
    return yield* new LunaxOsToolError({
      code: "execution_failed",
      tool: "lunax_app_launch",
      detail: "Failed to parse app launch output.",
    });
  }
  return {
    launched: decoded.value.launched,
    app,
    pid: decoded.value.pid,
  };
});

const executePowerControl = Effect.fn("lunaxOs.tools.powerControl")(function* (
  ctx: LunaxOsToolExecutionContext,
  args: Record<string, unknown>,
) {
  const action = readOptionalString(args, "action");
  if (!action || !VALID_POWER_ACTIONS.has(action)) {
    return yield* new LunaxOsToolError({
      code: "validation_error",
      tool: "lunax_power_control",
      detail: "action must be one of: lock_screen, sleep, display_off.",
    });
  }
  const typedAction = action as "lock_screen" | "sleep" | "display_off";
  if (ctx.platform === "linux" && typedAction !== "display_off") {
    const [command, subcommand] =
      typedAction === "lock_screen" ? ["loginctl", "lock-session"] : ["systemctl", "suspend"];
    yield* runNativeBinary(ctx, command, "lunax_power_control", subcommand, {
      timeoutMs: Math.min(4_000, ctx.defaultTimeoutMs),
    });
    return { ok: true, action: typedAction };
  }
  yield* requireWindows(ctx, "lunax_power_control");
  const nativeBin = getNativeBinaryPath(ctx);
  if (nativeBin) {
    const nativeAction: "lock" | "sleep" | "display_off" =
      typedAction === "lock_screen" ? "lock" : typedAction;
    const stdin = yield* encodeNativePowerActionPayload({ action: nativeAction }).pipe(
      Effect.mapError(
        (cause) =>
          new LunaxOsToolError({
            code: "validation_error",
            tool: "lunax_power_control",
            detail: "Failed to encode power action payload.",
            cause,
          }),
      ),
    );
    yield* runNativeBinary(ctx, nativeBin, "lunax_power_control", "power-control", {
      stdin,
      timeoutMs: Math.min(4_000, ctx.defaultTimeoutMs),
    });
  } else {
    const stdin = yield* encodePowerActionPayload({ action: typedAction }).pipe(
      Effect.mapError(
        (cause) =>
          new LunaxOsToolError({
            code: "validation_error",
            tool: "lunax_power_control",
            detail: "Failed to encode power action payload.",
            cause,
          }),
      ),
    );
    yield* runPowerShell(ctx, "lunax_power_control", PS_POWER_CONTROL_SCRIPT, {
      stdin,
      timeoutMs: Math.min(4_000, ctx.defaultTimeoutMs),
    });
  }
  return {
    ok: true,
    action: typedAction,
  };
});

export const executeLunaxOsTool = Effect.fn("lunaxOs.tools.execute")(function* (
  ctx: LunaxOsToolExecutionContext,
  tool: LunaxOsToolName,
  rawArgs: Record<string, unknown> = {},
): Effect.fn.Return<unknown, LunaxOsToolError, FileSystem.FileSystem | Path.Path> {
  switch (tool) {
    case "lunax_list_windows":
      return yield* executeListWindows(ctx, rawArgs);
    case "lunax_active_window":
      return yield* executeActiveWindow(ctx);
    case "lunax_focus_window":
      return yield* executeFocusWindow(ctx, rawArgs);
    case "lunax_capture_screen":
      return yield* executeCaptureScreen(ctx, rawArgs);
    case "lunax_clipboard_get":
      return yield* executeClipboardGet(ctx, rawArgs);
    case "lunax_clipboard_set":
      return yield* executeClipboardSet(ctx, rawArgs);
    case "lunax_media_audio":
      return yield* executeMediaAudio(ctx, rawArgs);
    case "lunax_system_status":
      return yield* executeSystemStatus(ctx, rawArgs);
    case "lunax_android_status":
      return yield* executeAndroidStatus(ctx, rawArgs);
    case "lunax_app_launch":
      return yield* executeAppLaunch(ctx, rawArgs);
    case "lunax_power_control":
      return yield* executePowerControl(ctx, rawArgs);
  }
});
