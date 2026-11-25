import { it as effectIt } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { describe, expect, vi } from "vite-plus/test";

import * as DesktopWindow from "../window/DesktopWindow.ts";
import * as DesktopVoiceWakeHotkey from "./DesktopVoiceWakeHotkey.ts";

describe("DesktopVoiceWakeHotkey", () => {
  effectIt.effect(
    "registers CommandOrControl+Shift+Space, reveals/dispatches lunax:voice-wake, and unregisters on scope exit",
    () =>
      Effect.gen(function* () {
        let registeredCallback: (() => void) | null = null;
        const registerMock = vi.fn((_accel: string, cb: () => void) => {
          registeredCallback = cb;
          return true;
        });
        const unregisterMock = vi.fn();
        const dispatched: DesktopWindow.DesktopVoiceWakeEvent[] = [];

        const windowLayer = Layer.succeed(DesktopWindow.DesktopWindow, {
          dispatchVoiceWakeEvent: (event: DesktopWindow.DesktopVoiceWakeEvent) =>
            Effect.sync(() => {
              dispatched.push(event);
            }),
        } as unknown as DesktopWindow.DesktopWindow["Service"]);

        const hotkeyLayer = Layer.effect(
          DesktopVoiceWakeHotkey.DesktopVoiceWakeHotkey,
          DesktopVoiceWakeHotkey.make({
            shortcutAdapter: { register: registerMock, unregister: unregisterMock },
            nowIso: () => "2026-11-25T10:15:00.000Z",
          }),
        ).pipe(Layer.provide(windowLayer));

        yield* Effect.scoped(
          Effect.gen(function* () {
            const service = yield* DesktopVoiceWakeHotkey.DesktopVoiceWakeHotkey;
            const result = yield* service.register;

            expect(result).toEqual({
              accelerator: DesktopVoiceWakeHotkey.LUNAX_VOICE_WAKE_ACCELERATOR,
              registered: true,
              error: null,
            });
            expect(registerMock).toHaveBeenCalledWith(
              "CommandOrControl+Shift+Space",
              expect.any(Function),
            );

            // Simulate user pressing Ctrl+Shift+Space globally.
            registeredCallback?.();
            yield* Effect.promise(() => Promise.resolve());

            expect(dispatched).toEqual([
              {
                source: "global-hotkey",
                accelerator: "CommandOrControl+Shift+Space",
                triggeredAt: "2026-11-25T10:15:00.000Z",
              },
            ]);
          }),
        ).pipe(Effect.provide(hotkeyLayer));

        // Scope exit unregisters cleanly.
        expect(unregisterMock).toHaveBeenCalledWith("CommandOrControl+Shift+Space");
      }),
  );

  effectIt.effect(
    "handles shortcut conflict gracefully without crashing or unregistering another app's shortcut",
    () =>
      Effect.gen(function* () {
        const registerMock = vi.fn(() => false);
        const unregisterMock = vi.fn();

        const windowLayer = Layer.succeed(DesktopWindow.DesktopWindow, {
          dispatchVoiceWakeEvent: () => Effect.void,
        } as unknown as DesktopWindow.DesktopWindow["Service"]);

        const hotkeyLayer = Layer.effect(
          DesktopVoiceWakeHotkey.DesktopVoiceWakeHotkey,
          DesktopVoiceWakeHotkey.make({
            shortcutAdapter: { register: registerMock, unregister: unregisterMock },
          }),
        ).pipe(Layer.provide(windowLayer));

        yield* Effect.scoped(
          Effect.gen(function* () {
            const service = yield* DesktopVoiceWakeHotkey.DesktopVoiceWakeHotkey;
            const result = yield* service.register;
            expect(result.registered).toBe(false);
            expect(result.error).toContain("CommandOrControl+Shift+Space");
          }),
        ).pipe(Effect.provide(hotkeyLayer));

        expect(unregisterMock).not.toHaveBeenCalled();
      }),
  );

  effectIt.effect("handles globalShortcut.register throwing without crashing startup", () =>
    Effect.gen(function* () {
      const registerMock = vi.fn(() => {
        throw new Error("Wayland portal denied global shortcut");
      });
      const unregisterMock = vi.fn();

      const windowLayer = Layer.succeed(DesktopWindow.DesktopWindow, {
        dispatchVoiceWakeEvent: () => Effect.void,
      } as unknown as DesktopWindow.DesktopWindow["Service"]);

      const hotkeyLayer = Layer.effect(
        DesktopVoiceWakeHotkey.DesktopVoiceWakeHotkey,
        DesktopVoiceWakeHotkey.make({
          shortcutAdapter: { register: registerMock, unregister: unregisterMock },
        }),
      ).pipe(Layer.provide(windowLayer));

      yield* Effect.scoped(
        Effect.gen(function* () {
          const service = yield* DesktopVoiceWakeHotkey.DesktopVoiceWakeHotkey;
          const result = yield* service.register;
          expect(result.registered).toBe(false);
          expect(result.error).toBe("Wayland portal denied global shortcut");
        }),
      ).pipe(Effect.provide(hotkeyLayer));

      expect(unregisterMock).not.toHaveBeenCalled();
    }),
  );
});
