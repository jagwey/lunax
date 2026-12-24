import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Ref from "effect/Ref";
import * as SubscriptionRef from "effect/SubscriptionRef";
import type * as Electron from "electron";
import { vi } from "vite-plus/test";

vi.mock("electron", async (importOriginal) => ({
  ...(await importOriginal<typeof import("electron")>()),
  BrowserWindow: vi.fn(),
  ipcMain: { on: vi.fn(), removeListener: vi.fn() },
  screen: {},
}));

import * as DesktopConfig from "../app/DesktopConfig.ts";
import * as DesktopEnvironment from "../app/DesktopEnvironment.ts";
import * as DesktopState from "../app/DesktopState.ts";
import * as ElectronWindow from "../electron/ElectronWindow.ts";
import * as DesktopAppSettings from "../settings/DesktopAppSettings.ts";
import * as DesktopAmbientHudWindow from "./DesktopAmbientHudWindow.ts";
import * as DesktopWindow from "./DesktopWindow.ts";

const wake: DesktopWindow.DesktopVoiceWakeEvent = {
  source: "global-hotkey",
  accelerator: "Control+Shift+Space",
  triggeredAt: "2026-01-01T00:00:00.000Z",
};

function makeHud() {
  const loadURL = vi.fn(() => Promise.resolve());
  const listeners = new Map<string, (...args: unknown[]) => void>();
  const setWindowOpenHandler = vi.fn();
  const window = {
    loadURL,
    on: vi.fn(),
    isDestroyed: () => false,
    isVisible: () => false,
    setAlwaysOnTop: vi.fn(),
    show: vi.fn(),
    focus: vi.fn(),
    destroy: vi.fn(),
    webContents: {
      on: (name: string, listener: (...args: unknown[]) => void) => listeners.set(name, listener),
      send: vi.fn(),
      isLoadingMainFrame: () => false,
      setWindowOpenHandler,
    },
  } as unknown as Electron.BrowserWindow;
  const layer = Layer.mergeAll(
    DesktopState.layer,
    Layer.mock(DesktopWindow.DesktopWindow)({}),
    Layer.mock(ElectronWindow.ElectronWindow)({ create: () => Effect.succeed(window) }),
    DesktopEnvironment.layer({
      dirname: "/repo/apps/desktop/dist-electron",
      homeDirectory: "/home/alice",
      platform: "linux",
      processArch: "x64",
      appVersion: "1.2.3",
      appPath: "/repo",
      isPackaged: true,
      resourcesPath: "/repo/resources",
      runningUnderArm64Translation: false,
    }).pipe(Layer.provide(Layer.mergeAll(NodeServices.layer, DesktopConfig.layerTest({})))),
  );
  return { loadURL, layer, window, listeners, setWindowOpenHandler };
}

describe("DesktopAmbientHudWindow", () => {
  it.effect("loads the HUD page only once the local backend answers", () => {
    const { loadURL, layer } = makeHud();
    return Effect.gen(function* () {
      const state = yield* DesktopState.DesktopState;
      const hud = yield* DesktopAmbientHudWindow.make;

      yield* hud.prewarm;
      yield* Effect.yieldNow;
      assert.isFalse(yield* hud.showWithContext(wake));
      assert.equal(loadURL.mock.calls.length, 0);

      yield* SubscriptionRef.set(state.primaryBackendStartup, { _tag: "Ready" });
      yield* Effect.yieldNow;
      assert.isTrue(yield* hud.showWithContext(wake));
      assert.equal(loadURL.mock.calls.length, 1);
    }).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, DesktopAppSettings.layerTest())));
  });

  it.effect("does not wait for a backend when the local environment is off", () => {
    const { loadURL, layer } = makeHud();
    return Effect.gen(function* () {
      const hud = yield* DesktopAmbientHudWindow.make;
      assert.isTrue(yield* hud.showWithContext(wake));
      assert.equal(loadURL.mock.calls.length, 1);
    }).pipe(
      Effect.scoped,
      Effect.provide(
        Layer.merge(
          layer,
          DesktopAppSettings.layerTest({
            ...DesktopAppSettings.DEFAULT_DESKTOP_SETTINGS,
            localEnvironmentEnabled: false,
          }),
        ),
      ),
    );
  });

  it.effect("hands DesktopIpc a window that cannot leave the app", () => {
    const { loadURL, layer, window, listeners, setWindowOpenHandler } = makeHud();
    return Effect.gen(function* () {
      const state = yield* DesktopState.DesktopState;
      yield* SubscriptionRef.set(state.primaryBackendStartup, { _tag: "Ready" });
      const hud = yield* DesktopAmbientHudWindow.make;
      loadURL.mockImplementation(() => {
        assert.isTrue(Option.contains(Ref.getUnsafe(state.ambientHud), window));
        return Promise.resolve();
      });
      assert.isTrue(yield* hud.showWithContext(wake));
      assert.equal(loadURL.mock.calls.length, 1);

      assert.deepEqual(setWindowOpenHandler.mock.calls[0]?.[0]?.({ url: "https://example.com" }), {
        action: "deny",
      });
      const blocked = (url: string) => {
        const preventDefault = vi.fn();
        listeners.get("will-navigate")!({ preventDefault }, url);
        return preventDefault.mock.calls.length === 1;
      };
      assert.isTrue(blocked("https://example.com/"));
      assert.isFalse(blocked("lunax://app/settings"));
    }).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, DesktopAppSettings.layerTest())));
  });
});
