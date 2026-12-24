import * as NodeServices from "@effect/platform-node/NodeServices";
import * as HostProcess from "@t3tools/shared/HostProcess";
import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";

import * as ProcessRunner from "../../processRunner.ts";
import {
  LunaxOsCommandError,
  executeLunaxOsTool,
  makeProcessRunnerAdapter,
  parseAdbBatteryOutput,
  parseAdbDevicesOutput,
  parseAdbPowerOutput,
  resolveLunaxOsBinaryPath,
  type LunaxOsAndroidStatusResult,
  type LunaxOsCommandRequest,
  type LunaxOsCommandResult,
  type LunaxOsCommandRunner,
  type LunaxOsSystemMetricsProvider,
  type LunaxOsToolExecutionContext,
} from "./LunaxOsTools.ts";

const makeMetricsProvider = (): LunaxOsSystemMetricsProvider => ({
  read: () =>
    Effect.succeed({
      platform: "win32",
      arch: "x64",
      hostname: "LUNAX-WORKSTATION",
      uptimeSeconds: 7200,
      cpuCount: 16,
      cpuModel: "AMD Ryzen 9 7950X",
      cpuUsagePercent: 18.5,
      memoryTotalBytes: 32 * 1024 * 1024 * 1024,
      memoryFreeBytes: 12 * 1024 * 1024 * 1024,
      memoryUsedBytes: 20 * 1024 * 1024 * 1024,
      memoryUsedPercent: 62.5,
    }),
});

const makeContext = (
  runner: LunaxOsCommandRunner,
  overrides: Partial<LunaxOsToolExecutionContext> = {},
): LunaxOsToolExecutionContext => {
  let seq = 0;
  return {
    runner,
    platform: "win32",
    metricsProvider: makeMetricsProvider(),
    artifactDir: "C:\\temp\\lunax-test-artifacts",
    maxClipboardChars: 1024,
    defaultTimeoutMs: 5_000,
    nextSequence: () => {
      seq += 1;
      return seq;
    },
    ...overrides,
  };
};

const okResult = (stdout: string): LunaxOsCommandResult => ({
  stdout,
  stderr: "",
  exitCode: 0,
  timedOut: false,
});

it.layer(NodeServices.layer)("LunaxOsTools", (it) => {
  it.effect("lists, filters, and inspects active Windows desktop windows", () =>
    Effect.gen(function* () {
      const seenRequests: Array<LunaxOsCommandRequest> = [];
      const runner: LunaxOsCommandRunner = {
        run: (req) => {
          seenRequests.push(req);
          const script = req.args.join(" ");
          if (script.includes("LunaxWinEnum")) {
            return Effect.succeed(
              okResult(
                JSON.stringify([
                  {
                    pid: 1001,
                    processName: "Code",
                    title: "lunax-dev - Visual Studio Code",
                    handle: 111,
                  },
                  {
                    pid: 2002,
                    processName: "chrome",
                    title: "Lunax Docs - Google Chrome",
                    handle: 222,
                  },
                  { pid: 3003, processName: "Spotify", title: "Spotify Premium", handle: 333 },
                ]),
              ),
            );
          }
          if (script.includes("LunaxActiveWin")) {
            return Effect.succeed(
              okResult(
                JSON.stringify({
                  pid: 1001,
                  processName: "Code",
                  title: "lunax-dev - Visual Studio Code",
                  handle: 111,
                  bounds: { x: 0, y: 0, width: 1920, height: 1040 },
                }),
              ),
            );
          }
          return Effect.succeed(okResult(""));
        },
      };

      const ctx = makeContext(runner);
      const listRes = (yield* executeLunaxOsTool(ctx, "lunax_list_windows", {
        filter: "lunax",
        maxResults: 10,
      })) as { count: number; totalVisible: number; windows: Array<{ pid: number }> };
      expect(listRes.totalVisible).toBe(3);
      expect(listRes.count).toBe(2);
      expect(listRes.windows.map((w) => w.pid)).toEqual([1001, 2002]);

      const activeRes = (yield* executeLunaxOsTool(ctx, "lunax_active_window", {})) as {
        active: boolean;
        window: { processName: string; bounds: { width: number; height: number } } | null;
      };
      expect(activeRes.active).toBe(true);
      expect(activeRes.window?.processName).toBe("Code");
      expect(activeRes.window?.bounds).toEqual({ x: 0, y: 0, width: 1920, height: 1040 });
      expect(seenRequests.every((r) => r.command === "powershell.exe")).toBe(true);
    }),
  );

  it.effect("focuses a window via stdin JSON payload and validates arguments safely", () =>
    Effect.gen(function* () {
      let capturedStdin = "";
      const runner: LunaxOsCommandRunner = {
        run: (req) => {
          capturedStdin = req.stdin ?? "";
          return Effect.succeed(
            okResult(
              JSON.stringify({
                focused: true,
                window: {
                  pid: 1001,
                  processName: "Code",
                  title: "Visual Studio Code",
                  handle: 111,
                },
                message: "Window brought to foreground.",
              }),
            ),
          );
        },
      };
      const ctx = makeContext(runner);

      const missingArgs = yield* executeLunaxOsTool(ctx, "lunax_focus_window", {}).pipe(
        Effect.result,
      );
      expect(missingArgs._tag).toBe("Failure");
      if (missingArgs._tag === "Failure") {
        expect(missingArgs.failure.code).toBe("validation_error");
      }

      const maliciousTitle = 'Code"; Start-Process calc.exe #';
      const focused = (yield* executeLunaxOsTool(ctx, "lunax_focus_window", {
        title: maliciousTitle,
      })) as { focused: boolean; window: { pid: number } | null };
      expect(focused.focused).toBe(true);
      expect(focused.window?.pid).toBe(1001);
      // Malicious title is JSON-encoded on stdin, never interpolated into PS command line.
      expect(JSON.parse(capturedStdin)).toEqual({ pid: null, title: maliciousTitle });
    }),
  );

  it.effect("captures screen thumbnails in both base64 and file artifact modes", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const artifactDir = yield* fs.makeTempDirectoryScoped({ prefix: "lunax-os-capture-" });

      const seenPayloads: Array<Record<string, unknown>> = [];
      const runner: LunaxOsCommandRunner = {
        run: (req) => {
          const payload = JSON.parse(req.stdin ?? "{}") as Record<string, unknown>;
          seenPayloads.push(payload);
          if (typeof payload.outputPath === "string") {
            return Effect.succeed(
              okResult(
                JSON.stringify({
                  width: 640,
                  height: 360,
                  byteLength: 1024,
                  filePath: payload.outputPath,
                  base64: null,
                }),
              ),
            );
          }
          return Effect.succeed(
            okResult(
              JSON.stringify({
                width: 800,
                height: 450,
                byteLength: 128,
                base64: "iVBORw0KGgoAAAANSUhEUg==",
                filePath: null,
              }),
            ),
          );
        },
      };

      const ctx = makeContext(runner, { artifactDir });
      const b64 = (yield* executeLunaxOsTool(ctx, "lunax_capture_screen", {
        mode: "active_window",
        output: "base64",
        maxWidth: 800,
        maxHeight: 450,
      })) as { format: string; base64: string; width: number };
      expect(b64.format).toBe("png");
      expect(b64.base64).toBe("iVBORw0KGgoAAAANSUhEUg==");
      expect(b64.width).toBe(800);

      const fileRes = (yield* executeLunaxOsTool(ctx, "lunax_capture_screen", {
        mode: "primary_screen",
        output: "file",
        maxWidth: 640,
        maxHeight: 360,
      })) as { filePath: string; byteLength: number };
      expect(fileRes.byteLength).toBe(1024);
      expect(fileRes.filePath.startsWith(path.join(artifactDir, "screen-"))).toBe(true);
      expect(fileRes.filePath.endsWith(".png")).toBe(true);
      expect(seenPayloads).toHaveLength(2);
    }),
  );

  it.effect("reads and writes clipboard safely with truncation and size-cap enforcement", () =>
    Effect.gen(function* () {
      let writtenValue = "";
      const runner: LunaxOsCommandRunner = {
        run: (req) => {
          const script = req.args.join(" ");
          if (script.includes("Get-Clipboard")) {
            return Effect.succeed(okResult("0123456789ABCDEF"));
          }
          if (script.includes("Set-Clipboard")) {
            writtenValue = req.stdin ?? "";
            return Effect.succeed(okResult(""));
          }
          return Effect.succeed(okResult(""));
        },
      };
      const ctx = makeContext(runner, { maxClipboardChars: 12 });

      const getRes = (yield* executeLunaxOsTool(ctx, "lunax_clipboard_get", {
        maxChars: 10,
      })) as { text: string; truncated: boolean; originalLength: number };
      expect(getRes).toEqual({
        text: "0123456789",
        truncated: true,
        originalLength: 16,
        maxChars: 10,
      });

      const tooLarge = yield* executeLunaxOsTool(ctx, "lunax_clipboard_set", {
        text: "x".repeat(13),
      }).pipe(Effect.result);
      expect(tooLarge._tag).toBe("Failure");
      if (tooLarge._tag === "Failure") {
        expect(tooLarge.failure.code).toBe("validation_error");
      }

      const setRes = (yield* executeLunaxOsTool(ctx, "lunax_clipboard_set", {
        text: "hello-lunax",
      })) as { written: boolean; charCount: number };
      expect(setRes).toEqual({ written: true, charCount: 11 });
      expect(writtenValue).toBe("hello-lunax");
    }),
  );

  it.effect("dispatches safe Win32 media virtual keys and clamps volume steps", () =>
    Effect.gen(function* () {
      const payloads: Array<{ vk: number; steps: number }> = [];
      const runner: LunaxOsCommandRunner = {
        run: (req) => {
          payloads.push(JSON.parse(req.stdin ?? "{}") as { vk: number; steps: number });
          return Effect.succeed(okResult(""));
        },
      };
      const ctx = makeContext(runner);

      const up = (yield* executeLunaxOsTool(ctx, "lunax_media_audio", {
        action: "volume_up",
        steps: 99,
      })) as { ok: boolean; steps: number; virtualKey: number };
      expect(up).toEqual({ ok: true, action: "volume_up", steps: 20, virtualKey: 0xaf });

      const mute = (yield* executeLunaxOsTool(ctx, "lunax_media_audio", {
        action: "mute",
        steps: 5,
      })) as { ok: boolean; steps: number; virtualKey: number };
      expect(mute).toEqual({ ok: true, action: "mute", steps: 1, virtualKey: 0xad });

      const invalid = yield* executeLunaxOsTool(ctx, "lunax_media_audio", {
        action: "explode",
      }).pipe(Effect.result);
      expect(invalid._tag).toBe("Failure");
      expect(payloads).toEqual([
        { vk: 0xaf, steps: 20 },
        { vk: 0xad, steps: 1 },
      ]);
    }),
  );

  it.effect("returns host CPU, RAM, uptime, and battery status with desktop fallback", () =>
    Effect.gen(function* () {
      const batteryRunner: LunaxOsCommandRunner = {
        run: () =>
          Effect.succeed(
            okResult(
              JSON.stringify({ present: true, percent: 84, charging: true, status: "charging" }),
            ),
          ),
      };
      const statusWithBattery = (yield* executeLunaxOsTool(
        makeContext(batteryRunner),
        "lunax_system_status",
        {},
      )) as {
        hostname: string;
        cpu: { cores: number; usagePercent: number };
        memory: { usedPercent: number };
        battery: { present: boolean; percent: number | null; charging: boolean | null };
      };
      expect(statusWithBattery.hostname).toBe("LUNAX-WORKSTATION");
      expect(statusWithBattery.cpu.cores).toBe(16);
      expect(statusWithBattery.memory.usedPercent).toBe(62.5);
      expect(statusWithBattery.battery).toEqual({
        present: true,
        percent: 84,
        charging: true,
        status: "charging",
      });

      // Battery probe failure degrades gracefully instead of failing system status.
      const failingBatteryRunner: LunaxOsCommandRunner = {
        run: () =>
          Effect.fail(
            new LunaxOsCommandError({
              command: "powershell.exe",
              detail: "CIM timeout",
              timedOut: true,
            }),
          ),
      };
      const statusNoBattery = (yield* executeLunaxOsTool(
        makeContext(failingBatteryRunner),
        "lunax_system_status",
        {},
      )) as { battery: { present: boolean; status: string } };
      expect(statusNoBattery.battery).toEqual({
        present: false,
        percent: null,
        charging: null,
        status: "unavailable",
      });
    }),
  );

  it.effect("reports graceful Android offline states and parses connected ADB telemetry", () =>
    Effect.gen(function* () {
      // 1) ADB binary missing -> graceful offline report, NOT an error.
      const missingAdb = (yield* executeLunaxOsTool(
        makeContext({
          run: () =>
            Effect.fail(
              new LunaxOsCommandError({
                command: "adb",
                detail: "ENOENT",
                timedOut: false,
              }),
            ),
        }),
        "lunax_android_status",
        {},
      )) as LunaxOsAndroidStatusResult;
      expect(missingAdb.adbAvailable).toBe(false);
      expect(missingAdb.connected).toBe(false);
      expect(missingAdb.status).toBe("adb_unavailable");

      // 2) ADB available, 0 phones connected -> graceful offline report.
      const noDevices = (yield* executeLunaxOsTool(
        makeContext({
          run: () => Effect.succeed(okResult("List of devices attached\n\n")),
        }),
        "lunax_android_status",
        {},
      )) as LunaxOsAndroidStatusResult;
      expect(noDevices.adbAvailable).toBe(true);
      expect(noDevices.connected).toBe(false);
      expect(noDevices.status).toBe("offline");
      expect(noDevices.devices).toEqual([]);

      // 3) Unauthorized device -> graceful status.
      const unauth = (yield* executeLunaxOsTool(
        makeContext({
          run: () =>
            Effect.succeed(
              okResult(
                "List of devices attached\nR5CR123456A            unauthorized usb:1-2 transport_id:4\n",
              ),
            ),
        }),
        "lunax_android_status",
        {},
      )) as LunaxOsAndroidStatusResult;
      expect(unauth.connected).toBe(false);
      expect(unauth.status).toBe("unauthorized");
      expect(unauth.selectedDevice?.serial).toBe("R5CR123456A");

      // 4) Connected Android companion -> full battery & screen state.
      const connectedRunner: LunaxOsCommandRunner = {
        run: (req) => {
          const joined = req.args.join(" ");
          if (joined === "devices -l") {
            return Effect.succeed(
              okResult(
                [
                  "List of devices attached",
                  "R5CR123456A            device product:dm3qxxx model:SM_S918B device:dm3q transport_id:2",
                ].join("\n"),
              ),
            );
          }
          if (joined.includes("dumpsys battery")) {
            return Effect.succeed(
              okResult(
                [
                  "Current Battery Service state:",
                  "  AC powered: false",
                  "  USB powered: true",
                  "  Wireless powered: false",
                  "  status: 2",
                  "  level: 78",
                  "  scale: 100",
                  "  temperature: 315",
                ].join("\n"),
              ),
            );
          }
          if (joined.includes("dumpsys power")) {
            return Effect.succeed(
              okResult(
                [
                  "POWER MANAGER (dumpsys power)",
                  "  mWakefulness=Awake",
                  "  Display Power: state=ON",
                ].join("\n"),
              ),
            );
          }
          return Effect.succeed(okResult(""));
        },
      };

      const connected = (yield* executeLunaxOsTool(
        makeContext(connectedRunner),
        "lunax_android_status",
        {},
      )) as LunaxOsAndroidStatusResult;
      expect(connected.adbAvailable).toBe(true);
      expect(connected.connected).toBe(true);
      expect(connected.status).toBe("connected");
      expect(connected.selectedDevice?.model).toBe("SM_S918B");
      expect(connected.battery).toEqual({
        level: 78,
        scale: 100,
        percent: 78,
        charging: true,
        powerSource: "usb",
        temperatureC: 31.5,
      });
      expect(connected.screen).toEqual({
        wakefulness: "awake",
        screenOn: true,
      });

      // 5) Reject unsafe serial argument injection.
      const badSerial = yield* executeLunaxOsTool(
        makeContext(connectedRunner),
        "lunax_android_status",
        { serial: "abc; whoami" },
      ).pipe(Effect.result);
      expect(badSerial._tag).toBe("Failure");
      if (badSerial._tag === "Failure") {
        expect(badSerial.failure.code).toBe("validation_error");
      }

      // Unit parser coverage for asleep/discharging states.
      expect(parseAdbDevicesOutput("List of devices attached\n* daemon started\n")).toEqual([]);
      expect(
        parseAdbBatteryOutput(
          "AC powered: false\nUSB powered: false\nWireless powered: false\nstatus: 3\nlevel: 42\nscale: 100\n",
        ),
      ).toMatchObject({ percent: 42, charging: false, powerSource: "battery" });
      expect(parseAdbPowerOutput("mWakefulness=Asleep\nDisplay Power: state=OFF\n")).toEqual({
        wakefulness: "asleep",
        screenOn: false,
      });
    }),
  );

  it.effect(
    "handles timeouts, platform guards, and strict validation on app_launch & power_control",
    () =>
      Effect.gen(function* () {
        const timeoutRunner: LunaxOsCommandRunner = {
          run: () =>
            Effect.succeed({
              stdout: "",
              stderr: "",
              exitCode: null,
              timedOut: true,
            }),
        };
        const timedOut = yield* executeLunaxOsTool(
          makeContext(timeoutRunner),
          "lunax_list_windows",
          {},
        ).pipe(Effect.result);
        expect(timedOut._tag).toBe("Failure");
        if (timedOut._tag === "Failure") {
          expect(timedOut.failure.code).toBe("timeout");
        }

        const linuxCtx = makeContext(timeoutRunner, { platform: "linux" });
        const unsupported = yield* executeLunaxOsTool(linuxCtx, "lunax_active_window", {}).pipe(
          Effect.result,
        );
        expect(unsupported._tag).toBe("Failure");
        if (unsupported._tag === "Failure") {
          expect(unsupported.failure.code).toBe("unsupported_platform");
        }

        const okRunner: LunaxOsCommandRunner = {
          run: () => Effect.succeed(okResult(JSON.stringify({ launched: true, pid: 9999 }))),
        };
        const winCtx = makeContext(okRunner);
        const unsafeApp = yield* executeLunaxOsTool(winCtx, "lunax_app_launch", {
          app: "notepad.exe; calc.exe",
        }).pipe(Effect.result);
        expect(unsafeApp._tag).toBe("Failure");

        const launched = yield* executeLunaxOsTool(winCtx, "lunax_app_launch", {
          app: "notepad.exe",
          args: ["notes.txt"],
        });
        expect(launched).toEqual({ launched: true, app: "notepad.exe", pid: 9999 });

        const badPower = yield* executeLunaxOsTool(winCtx, "lunax_power_control", {
          action: "format_disk",
        }).pipe(Effect.result);
        expect(badPower._tag).toBe("Failure");

        const locked = yield* executeLunaxOsTool(winCtx, "lunax_power_control", {
          action: "lock_screen",
        });
        expect(locked).toEqual({ ok: true, action: "lock_screen" });
      }),
  );

  it.effect("locks and suspends through logind and systemd on Linux", () =>
    Effect.gen(function* () {
      const seen: Array<string> = [];
      const ctx = makeContext(
        {
          run: (req) => {
            seen.push([req.command, ...req.args].join(" "));
            return Effect.succeed(okResult(""));
          },
        },
        { platform: "linux" },
      );
      for (const action of ["lock_screen", "sleep"]) {
        expect(yield* executeLunaxOsTool(ctx, "lunax_power_control", { action })).toEqual({
          ok: true,
          action,
        });
      }
      const displayOff = yield* executeLunaxOsTool(ctx, "lunax_power_control", {
        action: "display_off",
      }).pipe(Effect.result);
      expect(displayOff).toMatchObject({
        _tag: "Failure",
        failure: { code: "unsupported_platform" },
      });
      expect(seen).toEqual(["loginctl lock-session", "systemctl suspend"]);
    }),
  );

  it.effect("dispatches native lunax-os subcommands when nativeBinaryPath is configured", () =>
    Effect.gen(function* () {
      const seen: Array<LunaxOsCommandRequest> = [];
      const fakeBin = "C:\\lunax\\lunax-os.exe";
      const runner: LunaxOsCommandRunner = {
        run: (req) => {
          seen.push(req);
          const sub = req.args[0];
          if (sub === "list-windows") {
            return Effect.succeed(
              okResult(
                JSON.stringify([
                  {
                    hwnd: 4242,
                    pid: 777,
                    processName: "Code",
                    title: "Lunax Native - VS Code",
                    className: "Chrome_WidgetWin_1",
                    isActive: true,
                    isMinimized: false,
                    bounds: { x: 0, y: 0, width: 1920, height: 1080 },
                  },
                ]),
              ),
            );
          }
          if (sub === "active-window") {
            return Effect.succeed(
              okResult(
                JSON.stringify({
                  activeWindow: {
                    hwnd: 4242,
                    pid: 777,
                    processName: "Code",
                    title: "Lunax Native - VS Code",
                    className: "Chrome_WidgetWin_1",
                    isActive: true,
                    isMinimized: false,
                    bounds: { x: 10, y: 20, width: 1200, height: 800 },
                  },
                }),
              ),
            );
          }
          if (sub === "focus-window") {
            return Effect.succeed(
              okResult(
                JSON.stringify({
                  focused: true,
                  matched: true,
                  window: {
                    hwnd: 4242,
                    pid: 777,
                    processName: "Code",
                    title: "Lunax Native - VS Code",
                    className: "Chrome_WidgetWin_1",
                    isActive: true,
                    isMinimized: false,
                    bounds: { x: 10, y: 20, width: 1200, height: 800 },
                  },
                  reason: "Window brought to foreground.",
                }),
              ),
            );
          }
          if (sub === "clipboard-get") {
            return Effect.succeed(
              okResult(JSON.stringify({ text: "hello native", length: 12, truncated: false })),
            );
          }
          if (sub === "clipboard-set" || sub === "media-key") {
            return Effect.succeed(okResult("ok"));
          }
          if (sub === "battery") {
            return Effect.succeed(
              okResult(
                JSON.stringify({
                  hasBattery: true,
                  acPowerConnected: true,
                  status: "charging",
                  chargePercent: 91,
                  batterySaverEnabled: false,
                  estimatedRemainingSeconds: null,
                  fullLifetimeSeconds: null,
                }),
              ),
            );
          }
          if (sub === "app-launch") {
            return Effect.succeed(
              okResult(JSON.stringify({ launched: true, target: "notepad.exe", pid: 4321 })),
            );
          }
          if (sub === "power-control") {
            return Effect.succeed(okResult(JSON.stringify({ executed: true, action: "lock" })));
          }
          return Effect.succeed(okResult(""));
        },
      };

      const ctx = makeContext(runner, { nativeBinaryPath: fakeBin });

      const listed = (yield* executeLunaxOsTool(ctx, "lunax_list_windows", {})) as {
        windows: Array<{ handle: number; pid: number }>;
      };
      expect(listed.windows[0]).toMatchObject({ handle: 4242, pid: 777 });

      const active = (yield* executeLunaxOsTool(ctx, "lunax_active_window", {})) as {
        active: boolean;
        window: { handle: number; bounds: { width: number } } | null;
      };
      expect(active.active).toBe(true);
      expect(active.window?.handle).toBe(4242);
      expect(active.window?.bounds.width).toBe(1200);

      const focused = (yield* executeLunaxOsTool(ctx, "lunax_focus_window", {
        title: "VS Code",
      })) as { focused: boolean; window: { handle: number } | null };
      expect(focused.focused).toBe(true);
      expect(focused.window?.handle).toBe(4242);

      const clip = (yield* executeLunaxOsTool(ctx, "lunax_clipboard_get", {})) as {
        text: string;
        truncated: boolean;
      };
      expect(clip.text).toBe("hello native");
      expect(clip.truncated).toBe(false);

      yield* executeLunaxOsTool(ctx, "lunax_clipboard_set", { text: "native-write" });
      yield* executeLunaxOsTool(ctx, "lunax_media_audio", { action: "mute" });

      const sys = (yield* executeLunaxOsTool(ctx, "lunax_system_status", {})) as {
        battery: { present: boolean; percent: number | null; charging: boolean | null };
      };
      expect(sys.battery).toMatchObject({ present: true, percent: 91, charging: true });

      const launched = yield* executeLunaxOsTool(ctx, "lunax_app_launch", {
        app: "notepad.exe",
        args: ["demo.txt"],
      });
      expect(launched).toEqual({ launched: true, app: "notepad.exe", pid: 4321 });

      const locked = yield* executeLunaxOsTool(ctx, "lunax_power_control", {
        action: "lock_screen",
      });
      expect(locked).toEqual({ ok: true, action: "lock_screen" });

      expect(seen.every((r) => r.command === fakeBin)).toBe(true);
      expect(seen.map((r) => r.args[0])).toEqual([
        "list-windows",
        "active-window",
        "focus-window",
        "clipboard-get",
        "clipboard-set",
        "media-key",
        "battery",
        "app-launch",
        "power-control",
      ]);
      expect(JSON.parse(seen[5]?.stdin ?? "{}")).toEqual({ vkCode: 0xad, steps: 1 });
      expect(JSON.parse(seen[8]?.stdin ?? "{}")).toEqual({ action: "lock" });
    }),
  );

  it.effect(
    "executes list-windows, active-window, and battery against compiled lunax-os.exe on Windows",
    () =>
      Effect.gen(function* () {
        const platform = yield* HostProcess.Platform;
        if (platform !== "win32") return;

        const cwd = yield* HostProcess.WorkingDirectory;
        const binPath = yield* resolveLunaxOsBinaryPath(cwd);
        expect(binPath).toBeTruthy();

        const processRunner = yield* ProcessRunner.ProcessRunner;
        const ctx = makeContext(makeProcessRunnerAdapter(processRunner), {
          nativeBinaryPath: binPath,
          defaultTimeoutMs: 10_000,
        });

        const listRes = (yield* executeLunaxOsTool(ctx, "lunax_list_windows", {
          maxResults: 25,
        })) as {
          count: number;
          totalVisible: number;
          windows: ReadonlyArray<{ pid: number; handle: number; title: string }>;
        };
        expect(listRes.totalVisible).toBeGreaterThanOrEqual(listRes.count);
        expect(Array.isArray(listRes.windows)).toBe(true);

        const activeRes = (yield* executeLunaxOsTool(ctx, "lunax_active_window", {})) as {
          active: boolean;
          window: { handle: number; bounds: { width: number; height: number } } | null;
        };
        expect(typeof activeRes.active).toBe("boolean");
        if (activeRes.window) {
          expect(activeRes.window.handle).not.toBe(0);
        }

        const sysRes = (yield* executeLunaxOsTool(ctx, "lunax_system_status", {
          includeBattery: true,
        })) as {
          battery: {
            present: boolean;
            percent: number | null;
            charging: boolean | null;
            status: string;
          } | null;
        };
        expect(sysRes.battery).not.toBeNull();
        expect(["not_present", "charging", "full", "discharging"]).toContain(
          sysRes.battery?.status,
        );
      }).pipe(Effect.provide(ProcessRunner.layer.pipe(Layer.provide(NodeServices.layer)))),
  );
});
