import { it as effectIt } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Ref from "effect/Ref";
import { describe, expect, vi } from "vite-plus/test";

import * as ElectronApp from "../electron/ElectronApp.ts";
import * as ElectronTheme from "../electron/ElectronTheme.ts";
import * as ElectronWindow from "../electron/ElectronWindow.ts";
import * as DesktopAssets from "./DesktopAssets.ts";
import * as DesktopEnvironment from "./DesktopEnvironment.ts";
import * as DesktopLifecycle from "./DesktopLifecycle.ts";
import * as DesktopShutdown from "./DesktopShutdown.ts";
import * as DesktopState from "./DesktopState.ts";
import * as DesktopTray from "./DesktopTray.ts";
import * as DesktopWindow from "../window/DesktopWindow.ts";

describe("DesktopTray", () => {
  effectIt.effect(
    "resolves icon safely, installs context menu actions, and destroys tray on scope exit",
    () =>
      Effect.gen(function* () {
        let capturedIconPath: string | null = null;
        let capturedToolTip = "";
        let capturedMenu: ReadonlyArray<DesktopTray.DesktopTrayMenuItem> = [];
        let clickListener: (() => void) | null = null;
        const destroyMock = vi.fn();
        const revealMainMock = vi.fn();
        const quitMock = vi.fn();
        const spotlightMock = vi.fn();

        const adapter: DesktopTray.DesktopTrayAdapter = {
          create: (iconPath) => {
            capturedIconPath = iconPath;
            return {
              setToolTip: (toolTip) => {
                capturedToolTip = toolTip;
              },
              setContextMenu: (template) => {
                capturedMenu = template;
              },
              onClick: (listener) => {
                clickListener = listener;
              },
              destroy: destroyMock,
            };
          },
        };

        const envLayer = Layer.succeed(DesktopEnvironment.DesktopEnvironment, {
          platform: "win32",
          displayName: "Lunax",
          isDevelopment: false,
        } as DesktopEnvironment.DesktopEnvironment["Service"]);
        const assetsLayer = Layer.succeed(DesktopAssets.DesktopAssets, {
          iconPaths: Effect.succeed({
            ico: Option.some("C:\\Lunax\\icon.ico"),
            icns: Option.none(),
            png: Option.some("C:\\Lunax\\icon.png"),
          }),
          resolveResourcePath: () => Effect.succeedNone,
        });
        const windowLayer = Layer.succeed(DesktopWindow.DesktopWindow, {
          revealOrCreateMain: Effect.sync(() => {
            revealMainMock();
            return {} as never;
          }),
          dispatchVoiceWakeEvent: () => Effect.void,
        } as unknown as DesktopWindow.DesktopWindow["Service"]);
        const electronAppLayer = Layer.succeed(ElectronApp.ElectronApp, {
          quit: Effect.sync(() => {
            quitMock();
          }),
        } as unknown as ElectronApp.ElectronApp["Service"]);

        const trayLayer = Layer.effect(
          DesktopTray.DesktopTray,
          DesktopTray.make({ adapter, trackGlobalActiveCount: false }),
        ).pipe(
          Layer.provideMerge(envLayer),
          Layer.provideMerge(assetsLayer),
          Layer.provideMerge(windowLayer),
          Layer.provideMerge(electronAppLayer),
          Layer.provideMerge(DesktopState.layer),
        );

        yield* Effect.scoped(
          Effect.gen(function* () {
            const tray = yield* DesktopTray.DesktopTray;
            const state = yield* DesktopState.DesktopState;
            expect(yield* tray.isActive).toBe(false);

            const started = yield* tray.initialize({
              onSpotlight: () =>
                Effect.sync(() => {
                  spotlightMock();
                }),
            });
            expect(started).toBe(true);
            expect(yield* tray.isActive).toBe(true);
            expect(capturedIconPath).toBe("C:\\Lunax\\icon.ico");
            expect(capturedToolTip).toBe("Lunax");
            expect(capturedMenu.map((item) => item.label ?? item.type)).toEqual([
              "Lunax Spotlight (Ctrl+Shift+Space)",
              "Lunax Ana Penceresi",
              "separator",
              "Çıkış",
            ]);

            capturedMenu[0]?.click?.();
            capturedMenu[1]?.click?.();
            clickListener?.();
            yield* Effect.promise(() => Promise.resolve());
            expect(spotlightMock).toHaveBeenCalledTimes(1);
            expect(revealMainMock).toHaveBeenCalledTimes(2);

            capturedMenu[3]?.click?.();
            yield* Effect.promise(() => Promise.resolve());
            expect(yield* Ref.get(state.quitting)).toBe(true);
            expect(quitMock).toHaveBeenCalledTimes(1);
          }),
        ).pipe(Effect.provide(trayLayer));

        expect(destroyMock).toHaveBeenCalledTimes(1);
      }),
  );

  effectIt.effect("falls back gracefully as no-op when Tray initialization throws", () =>
    Effect.gen(function* () {
      const failingAdapter: DesktopTray.DesktopTrayAdapter = {
        create: () => {
          throw new Error("Headless session has no system tray");
        },
      };

      const trayLayer = Layer.effect(
        DesktopTray.DesktopTray,
        DesktopTray.make({ adapter: failingAdapter, trackGlobalActiveCount: false }),
      ).pipe(
        Layer.provideMerge(
          Layer.succeed(DesktopEnvironment.DesktopEnvironment, {
            platform: "linux",
            displayName: "Lunax",
          } as DesktopEnvironment.DesktopEnvironment["Service"]),
        ),
        Layer.provideMerge(
          Layer.succeed(DesktopAssets.DesktopAssets, {
            iconPaths: Effect.succeed({
              ico: Option.none(),
              icns: Option.none(),
              png: Option.none(),
            }),
            resolveResourcePath: () => Effect.succeedNone,
          }),
        ),
        Layer.provideMerge(Layer.mock(DesktopWindow.DesktopWindow, {})),
        Layer.provideMerge(Layer.mock(ElectronApp.ElectronApp, {})),
        Layer.provideMerge(DesktopState.layer),
      );

      yield* Effect.scoped(
        Effect.gen(function* () {
          const tray = yield* DesktopTray.DesktopTray;
          const started = yield* tray.initialize();
          expect(started).toBe(false);
          expect(yield* tray.isActive).toBe(false);
        }),
      ).pipe(Effect.provide(trayLayer));
    }),
  );

  effectIt.effect("keeps app alive on window-all-closed on Windows while tray is active", () =>
    Effect.gen(function* () {
      const appListeners = new Map<string, (...args: readonly unknown[]) => void>();
      let quitCount = 0;

      const appLayer = Layer.succeed(ElectronApp.ElectronApp, {
        quit: Effect.sync(() => {
          quitCount += 1;
        }),
        exit: () => Effect.void,
        onBeforeQuitForUpdate: () => Effect.void,
        on: (eventName: string, listener: (...args: readonly unknown[]) => void) =>
          Effect.sync(() => {
            appListeners.set(eventName, listener);
          }),
      } as unknown as ElectronApp.ElectronApp["Service"]);

      const activeTrayLayer = Layer.succeed(DesktopTray.DesktopTray, {
        initialize: () => Effect.succeed(true),
        isActive: Effect.succeed(true),
      });

      const layer = DesktopLifecycle.layer.pipe(
        Layer.provideMerge(appLayer),
        Layer.provideMerge(
          Layer.succeed(ElectronTheme.ElectronTheme, {
            shouldUseDarkColors: Effect.succeed(true),
            setSource: () => Effect.void,
            onUpdated: () => Effect.void,
          }),
        ),
        Layer.provideMerge(
          Layer.succeed(ElectronWindow.ElectronWindow, {
            destroyAll: Effect.void,
          } as unknown as ElectronWindow.ElectronWindow["Service"]),
        ),
        Layer.provideMerge(
          Layer.succeed(DesktopWindow.DesktopWindow, {
            activate: Effect.void,
            flushMainWindowBounds: Effect.void,
            syncAppearance: Effect.void,
          } as unknown as DesktopWindow.DesktopWindow["Service"]),
        ),
        Layer.provideMerge(
          Layer.succeed(DesktopEnvironment.DesktopEnvironment, {
            platform: "win32",
            isDevelopment: false,
            appImagePath: Option.none(),
          } as DesktopEnvironment.DesktopEnvironment["Service"]),
        ),
        Layer.provideMerge(DesktopShutdown.layer),
        Layer.provideMerge(DesktopState.layer),
        Layer.provideMerge(activeTrayLayer),
      );

      yield* Effect.scoped(
        Effect.gen(function* () {
          const lifecycle = yield* DesktopLifecycle.DesktopLifecycle;
          yield* lifecycle.register;
          appListeners.get("window-all-closed")?.();
          yield* Effect.promise(() => Promise.resolve());
          expect(quitCount).toBe(0);
        }),
      ).pipe(Effect.provide(layer));
    }),
  );
});
