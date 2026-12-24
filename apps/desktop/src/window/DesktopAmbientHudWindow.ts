import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Ref from "effect/Ref";
import * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";
import * as Electron from "electron";

import * as DesktopEnvironment from "../app/DesktopEnvironment.ts";
import { makeComponentLogger } from "../app/DesktopObservability.ts";
import * as DesktopState from "../app/DesktopState.ts";
import { getDesktopUrl } from "../electron/ElectronProtocol.ts";
import * as ElectronWindow from "../electron/ElectronWindow.ts";
import { loadWindowsForegroundApi } from "../electron/WindowsForeground.ts";
import { LUNAX_VOICE_WAKE_CHANNEL } from "../ipc/channels.ts";
import * as DesktopAppSettings from "../settings/DesktopAppSettings.ts";
import * as DesktopWindow from "./DesktopWindow.ts";

const AMBIENT_HUD_WIDTH = 680;
const AMBIENT_HUD_HEIGHT = 260;
const LUNAX_AMBIENT_HUD_DISMISS_CHANNEL = "lunax:ambient-hud-dismiss" as const;
const LUNAX_AMBIENT_HUD_OPEN_MAIN_CHANNEL = "lunax:ambient-hud-open-main" as const;

export interface AmbientHudRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

function computeAmbientHudBounds(
  workArea: AmbientHudRect,
  width = AMBIENT_HUD_WIDTH,
  height = AMBIENT_HUD_HEIGHT,
): AmbientHudRect {
  const clampedWidth = Math.min(width, Math.max(320, workArea.width - 24));
  const clampedHeight = Math.min(height, Math.max(180, workArea.height - 24));
  const x = Math.round(workArea.x + (workArea.width - clampedWidth) / 2);
  const topOffset = Math.min(84, Math.max(24, Math.round(workArea.height * 0.08)));
  const y = Math.round(workArea.y + topOffset);
  return { x, y, width: clampedWidth, height: clampedHeight };
}

function buildAmbientHudUrl(isDevelopment: boolean): string {
  const base = getDesktopUrl(isDevelopment);
  try {
    const parsed = new URL(base);
    parsed.searchParams.set("lunaxHud", "1");
    return parsed.toString();
  } catch {
    const separator = base.includes("?") ? "&" : "?";
    return `${base}${separator}lunaxHud=1`;
  }
}

export class DesktopAmbientHudWindow extends Context.Service<
  DesktopAmbientHudWindow,
  {
    readonly prewarm: Effect.Effect<void, never, Scope.Scope>;
    readonly toggleWithContext: (
      payload: DesktopWindow.DesktopVoiceWakeEvent,
    ) => Effect.Effect<boolean>;
    readonly showWithContext: (
      payload: DesktopWindow.DesktopVoiceWakeEvent,
    ) => Effect.Effect<boolean>;
    readonly hide: (options?: { readonly restoreFocus?: boolean }) => Effect.Effect<void>;
    readonly isVisible: Effect.Effect<boolean>;
  }
>()("@t3tools/desktop/window/DesktopAmbientHudWindow") {}

const { logInfo, logWarning } = makeComponentLogger("desktop-ambient-hud");

function hasElectronBrowserWindow(): boolean {
  try {
    return typeof Electron.BrowserWindow === "function";
  } catch {
    return false;
  }
}

function hasElectronIpcMain(): boolean {
  try {
    return typeof Electron.ipcMain?.on === "function";
  } catch {
    return false;
  }
}

function resolveActiveDisplayWorkArea(): AmbientHudRect | null {
  try {
    const cursor = Electron.screen.getCursorScreenPoint();
    const display = Electron.screen.getDisplayNearestPoint(cursor);
    return display?.workArea ?? Electron.screen.getPrimaryDisplay().workArea;
  } catch {
    try {
      return Electron.screen.getPrimaryDisplay().workArea;
    } catch {
      return null;
    }
  }
}

async function readWindowsForegroundHandle(): Promise<bigint | null> {
  try {
    const api = await loadWindowsForegroundApi();
    const handle = api.getForegroundWindow();
    return handle === 0n ? null : handle;
  } catch {
    return null;
  }
}

async function restoreWindowsForegroundHandle(handle: bigint | null): Promise<void> {
  if (handle === null || handle === 0n) return;
  try {
    const api = await loadWindowsForegroundApi();
    api.setForegroundWindow(handle);
  } catch {
    // Best-effort focus restoration only.
  }
}

export const make = Effect.gen(function* () {
  const environment = yield* DesktopEnvironment.DesktopEnvironment;
  const desktopState = yield* DesktopState.DesktopState;
  const desktopSettings = yield* DesktopAppSettings.DesktopAppSettings;
  const desktopWindow = yield* DesktopWindow.DesktopWindow;
  const electronWindow = yield* ElectronWindow.ElectronWindow;
  // Shared with DesktopIpc, which answers this window on the channels opened to it.
  const hudWindowRef = desktopState.ambientHud;
  const services = yield* Effect.context<never>();
  const runFork = Effect.runForkWith(services);
  const runSync = Effect.runSyncWith(services);

  let previousForegroundHwnd: bigint | null = null;
  let ipcRegistered = false;

  const getLiveHud = Effect.gen(function* () {
    const current = yield* Ref.get(hudWindowRef);
    if (Option.isNone(current)) return Option.none<Electron.BrowserWindow>();
    if (current.value.isDestroyed()) {
      yield* Ref.set(hudWindowRef, Option.none());
      return Option.none<Electron.BrowserWindow>();
    }
    return current;
  });

  const hide = Effect.fn("desktop.ambientHud.hide")(function* (
    options: { readonly restoreFocus?: boolean } = {},
  ) {
    const restoreFocus = options.restoreFocus ?? true;
    const hud = yield* getLiveHud;
    if (Option.isSome(hud) && hud.value.isVisible()) {
      yield* Effect.sync(() => {
        if (!hud.value.isDestroyed()) {
          hud.value.hide();
        }
      });
    }
    const handleToRestore = previousForegroundHwnd;
    previousForegroundHwnd = null;
    if (restoreFocus && environment.platform === "win32" && handleToRestore !== null) {
      yield* Effect.promise(() => restoreWindowsForegroundHandle(handleToRestore));
    }
  });

  const ensureHudWindow = Effect.fn("desktop.ambientHud.ensureHudWindow")(function* () {
    if (yield* Ref.get(desktopState.quitting)) {
      return Option.none<Electron.BrowserWindow>();
    }
    const existing = yield* getLiveHud;
    if (Option.isSome(existing)) {
      return existing;
    }
    // The page keeps its error screen if its first session request finds no backend.
    if (
      (yield* desktopSettings.get).localEnvironmentEnabled &&
      (yield* SubscriptionRef.get(desktopState.primaryBackendStartup))._tag !== "Ready"
    ) {
      return Option.none<Electron.BrowserWindow>();
    }

    const created = yield* electronWindow
      .create(
        {
          width: AMBIENT_HUD_WIDTH,
          height: AMBIENT_HUD_HEIGHT,
          frame: false,
          transparent: true,
          backgroundColor: "#00000000",
          ...(environment.platform === "win32" ? { backgroundMaterial: "acrylic" as const } : {}),
          alwaysOnTop: true,
          skipTaskbar: true,
          resizable: false,
          maximizable: false,
          minimizable: false,
          fullscreenable: false,
          show: false,
          title: `${environment.displayName} Spotlight`,
          webPreferences: {
            preload: environment.preloadPath,
            backgroundThrottling: false,
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
          },
        },
        { auxiliary: true },
      )
      .pipe(
        Effect.asSome,
        Effect.catch((error) =>
          logWarning("failed to create ambient spotlight HUD window", {
            message: error.message,
          }).pipe(Effect.as(Option.none<Electron.BrowserWindow>())),
        ),
      );

    if (Option.isNone(created)) {
      return Option.none<Electron.BrowserWindow>();
    }

    const hud = created.value;
    yield* Ref.set(hudWindowRef, Option.some(hud));

    hud.on("close", (event) => {
      if (!runSync(Ref.get(desktopState.quitting))) {
        event.preventDefault();
        runFork(hide());
      }
    });

    hud.on("closed", () => {
      runFork(Ref.set(hudWindowRef, Option.none()));
    });

    hud.webContents.on("before-input-event", (event, input) => {
      if (input.type === "keyDown" && input.key === "Escape") {
        event.preventDefault();
        runFork(hide());
      }
    });

    const hudUrl = buildAmbientHudUrl(environment.isDevelopment);
    // DesktopIpc trusts this window, so it may only ever show the app's own pages.
    hud.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    hud.webContents.on("will-navigate", (event, navigationUrl) => {
      if (
        !DesktopWindow.isSameOriginRendererNavigation({ applicationUrl: hudUrl, navigationUrl })
      ) {
        event.preventDefault();
      }
    });
    void hud.loadURL(hudUrl).catch(() => undefined);
    yield* logInfo("ambient spotlight HUD pre-warmed", { hudUrl });
    return Option.some(hud);
  });

  const registerHudIpc = Effect.gen(function* () {
    if (ipcRegistered || !hasElectronIpcMain()) {
      return;
    }
    ipcRegistered = true;

    const handleDismiss = (event: Electron.IpcMainEvent) => {
      runFork(
        Effect.gen(function* () {
          const hud = yield* getLiveHud;
          if (Option.isNone(hud) || hud.value.webContents.id !== event.sender.id) return;
          yield* hide({ restoreFocus: true });
        }),
      );
    };

    const handleOpenMain = (event: Electron.IpcMainEvent) => {
      runFork(
        Effect.gen(function* () {
          const hud = yield* getLiveHud;
          if (Option.isNone(hud) || hud.value.webContents.id !== event.sender.id) return;
          yield* hide({ restoreFocus: false });
          yield* desktopWindow.revealOrCreateMain.pipe(Effect.asVoid, Effect.ignoreCause);
        }),
      );
    };

    Electron.ipcMain.on(LUNAX_AMBIENT_HUD_DISMISS_CHANNEL, handleDismiss);
    Electron.ipcMain.on(LUNAX_AMBIENT_HUD_OPEN_MAIN_CHANNEL, handleOpenMain);

    yield* Effect.addFinalizer(() =>
      Effect.sync(() => {
        ipcRegistered = false;
        try {
          Electron.ipcMain.removeListener(LUNAX_AMBIENT_HUD_DISMISS_CHANNEL, handleDismiss);
          Electron.ipcMain.removeListener(LUNAX_AMBIENT_HUD_OPEN_MAIN_CHANNEL, handleOpenMain);
        } catch {
          // Ignore teardown errors when Electron is exiting.
        }
      }),
    );
  });

  const showWithContext = Effect.fn("desktop.ambientHud.showWithContext")(function* (
    payload: DesktopWindow.DesktopVoiceWakeEvent,
  ) {
    if (yield* Ref.get(desktopState.quitting)) return false;

    if (environment.platform === "win32") {
      previousForegroundHwnd = yield* Effect.promise(() => readWindowsForegroundHandle());
    }

    const hudOption = yield* ensureHudWindow();
    if (Option.isNone(hudOption)) {
      return false;
    }
    const hud = hudOption.value;

    const workArea = resolveActiveDisplayWorkArea();
    if (workArea !== null) {
      const bounds = computeAmbientHudBounds(workArea);
      hud.setBounds(bounds, false);
    }

    const sendWake = () => {
      if (!hud.isDestroyed()) {
        hud.webContents.send(LUNAX_VOICE_WAKE_CHANNEL, payload);
      }
    };

    if (hud.webContents.isLoadingMainFrame()) {
      hud.webContents.once("did-finish-load", sendWake);
    } else {
      sendWake();
    }

    hud.setAlwaysOnTop(true, "floating");
    hud.show();
    hud.focus();
    return true;
  });

  const toggleWithContext = Effect.fn("desktop.ambientHud.toggleWithContext")(function* (
    payload: DesktopWindow.DesktopVoiceWakeEvent,
  ) {
    const hud = yield* getLiveHud;
    if (Option.isSome(hud) && hud.value.isVisible()) {
      yield* hide({ restoreFocus: true });
      return false;
    }
    return yield* showWithContext(payload);
  });

  const prewarm: Effect.Effect<void, never, Scope.Scope> = Effect.gen(function* () {
    if (!hasElectronBrowserWindow()) {
      return;
    }
    yield* registerHudIpc;
    yield* Effect.addFinalizer(() =>
      Effect.gen(function* () {
        const hud = yield* Ref.getAndSet(hudWindowRef, Option.none());
        if (Option.isSome(hud) && !hud.value.isDestroyed()) {
          yield* Effect.sync(() => {
            hud.value.destroy();
          });
        }
      }),
    );
    const createHud = ensureHudWindow().pipe(
      Effect.catchCause((cause) => logWarning("skipping ambient spotlight HUD prewarm", { cause })),
    );
    if (!(yield* desktopSettings.get).localEnvironmentEnabled) {
      yield* createHud;
      return;
    }
    yield* SubscriptionRef.changes(desktopState.primaryBackendStartup).pipe(
      Stream.filter((startup) => startup._tag === "Ready"),
      Stream.take(1),
      Stream.runForEach(() => createHud),
      Effect.forkScoped,
    );
  }).pipe(Effect.withSpan("desktop.ambientHud.prewarm"));

  return DesktopAmbientHudWindow.of({
    prewarm,
    toggleWithContext,
    showWithContext,
    hide,
    isVisible: getLiveHud.pipe(Effect.map((hud) => Option.isSome(hud) && hud.value.isVisible())),
  });
});

/** @public */
export const layer = Layer.effect(DesktopAmbientHudWindow, make);
