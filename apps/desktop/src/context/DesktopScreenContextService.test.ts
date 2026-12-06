import { it as effectIt } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as TestClock from "effect/testing/TestClock";
import { describe, expect } from "vite-plus/test";

import type { ActiveWindow } from "../snapShot/ActiveWindow.ts";
import * as DesktopScreenContextService from "./DesktopScreenContextService.ts";

function makeActiveWindow(overrides: Partial<ActiveWindow> = {}): ActiveWindow {
  return {
    platform: "windows",
    id: 4242,
    title: "main.ts - Visual Studio Code",
    bounds: { x: 0, y: 0, width: 1440, height: 900 },
    owner: {
      name: "Code.exe",
      processId: 12345,
      path: "C:\\Users\\Osman\\AppData\\Local\\Programs\\Microsoft VS Code\\Code.exe",
    },
    ...overrides,
  };
}

const PRIVACY_CASES: ReadonlyArray<readonly [string, string, string, string]> = [
  [
    "1Password",
    "1Password.exe",
    "C:\\Program Files\\1Password\\1Password.exe",
    "Vault - 1Password",
  ],
  ["Bitwarden", "Bitwarden.exe", "C:\\Program Files\\Bitwarden\\Bitwarden.exe", "Bitwarden"],
  ["KeePass", "KeePass.exe", "C:\\Program Files\\KeePass\\KeePass.exe", "Passwords.kdbx - KeePass"],
  [
    "CredentialUIBroker",
    "CredentialUIBroker.exe",
    "C:\\Windows\\System32\\CredentialUIBroker.exe",
    "Windows Security",
  ],
];

describe("DesktopScreenContextService", () => {
  effectIt.effect("captures foreground window metadata cleanly on Windows", () =>
    Effect.gen(function* () {
      const layer = Layer.effect(
        DesktopScreenContextService.DesktopScreenContextService,
        DesktopScreenContextService.make({
          platform: "win32",
          lookupActiveWindow: async () => makeActiveWindow(),
        }),
      );

      const summary = yield* Effect.gen(function* () {
        const service = yield* DesktopScreenContextService.DesktopScreenContextService;
        return yield* service.captureForegroundSummary;
      }).pipe(Effect.provide(layer));

      expect(summary).toEqual({
        title: "main.ts - Visual Studio Code",
        appName: "Code.exe",
        pid: 12345,
        processPath: "C:\\Users\\Osman\\AppData\\Local\\Programs\\Microsoft VS Code\\Code.exe",
        blockedByPrivacy: false,
      });
    }),
  );

  effectIt.effect.each(PRIVACY_CASES)(
    "redacts password manager windows (%s) with blockedByPrivacy=true",
    ([_label, name, path, title]) =>
      Effect.gen(function* () {
        const layer = Layer.effect(
          DesktopScreenContextService.DesktopScreenContextService,
          DesktopScreenContextService.make({
            platform: "win32",
            lookupActiveWindow: async () =>
              makeActiveWindow({
                title,
                owner: { name, processId: 999, path },
              }),
          }),
        );

        const summary = yield* Effect.gen(function* () {
          const service = yield* DesktopScreenContextService.DesktopScreenContextService;
          return yield* service.captureForegroundSummary;
        }).pipe(Effect.provide(layer));

        expect(summary).toEqual({
          title: null,
          appName: null,
          pid: null,
          processPath: null,
          blockedByPrivacy: true,
        });
      }),
  );

  effectIt.effect("returns null within soft timeout when OS lookup hangs or throws", () =>
    Effect.gen(function* () {
      const slowLayer = Layer.effect(
        DesktopScreenContextService.DesktopScreenContextService,
        DesktopScreenContextService.make({
          platform: "win32",
          timeoutMs: 120,
          lookupActiveWindow: () => new Promise<ActiveWindow | undefined>(() => undefined),
        }),
      );

      const fiber = yield* Effect.gen(function* () {
        const service = yield* DesktopScreenContextService.DesktopScreenContextService;
        return yield* service.captureForegroundSummary;
      }).pipe(Effect.provide(slowLayer), Effect.forkChild);

      yield* TestClock.adjust("120 millis");
      const timedOut = yield* Fiber.join(fiber);
      expect(timedOut).toBeNull();

      const errorLayer = Layer.effect(
        DesktopScreenContextService.DesktopScreenContextService,
        DesktopScreenContextService.make({
          platform: "win32",
          lookupActiveWindow: async () => {
            throw new Error("Win32 foreground probe failed");
          },
        }),
      );

      const failed = yield* Effect.gen(function* () {
        const service = yield* DesktopScreenContextService.DesktopScreenContextService;
        return yield* service.captureForegroundSummary;
      }).pipe(Effect.provide(errorLayer));

      expect(failed).toBeNull();
    }),
  );
});
