import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Ref from "effect/Ref";
import * as Scope from "effect/Scope";
import * as Electron from "electron";

import * as DesktopAssets from "./DesktopAssets.ts";
import * as DesktopEnvironment from "./DesktopEnvironment.ts";
import { makeComponentLogger } from "./DesktopObservability.ts";
import * as DesktopState from "./DesktopState.ts";
import * as ElectronApp from "../electron/ElectronApp.ts";
import * as DesktopWindow from "../window/DesktopWindow.ts";

export interface DesktopTrayMenuItem {
  readonly id?: "spotlight" | "open-main" | "quit";
  readonly label?: string;
  readonly type?: "normal" | "separator";
  readonly click?: () => void;
}

export interface DesktopTrayInstance {
  readonly setToolTip: (toolTip: string) => void;
  readonly setContextMenu: (template: ReadonlyArray<DesktopTrayMenuItem>) => void;
  readonly onClick: (listener: () => void) => void;
  readonly destroy: () => void;
}

export interface DesktopTrayAdapter {
  readonly create: (iconPath: string | null) => DesktopTrayInstance;
}

export interface DesktopTrayInitializeOptions {
  readonly onSpotlight?: () => Effect.Effect<void>;
}

export class DesktopTray extends Context.Service<
  DesktopTray,
  {
    readonly initialize: (
      options?: DesktopTrayInitializeOptions,
    ) => Effect.Effect<boolean, never, Scope.Scope>;
    readonly isActive: Effect.Effect<boolean>;
  }
>()("@t3tools/desktop/app/DesktopTray") {}

const { logInfo, logWarning } = makeComponentLogger("desktop-tray");

let liveTrayCount = 0;

/** Synchronous check used by BrowserWindow `close` handlers before quitting. */
export function isTrayActiveSync(): boolean {
  return liveTrayCount > 0;
}

/**
 * Checks whether system tray residency is active.
 * Prefers an explicitly provided `DesktopTray` service in context, falling back to
 * the process-wide live tray counter so existing callers and tests need no extra layers.
 */
export const isTrayActive: Effect.Effect<boolean> = Effect.serviceOption(DesktopTray).pipe(
  Effect.flatMap(
    Option.match({
      onNone: () => Effect.sync(() => isTrayActiveSync()),
      onSome: (tray) => tray.isActive,
    }),
  ),
);

function resolveTrayIconPath(
  iconPaths: DesktopAssets.DesktopIconPaths,
  platform: NodeJS.Platform,
): string | null {
  const ordered =
    platform === "win32" ? [iconPaths.ico, iconPaths.png] : [iconPaths.png, iconPaths.ico];
  for (const candidate of ordered) {
    if (Option.isSome(candidate) && candidate.value.trim().length > 0) {
      return candidate.value;
    }
  }
  return null;
}

const defaultTrayAdapter: DesktopTrayAdapter = {
  create: (iconPath) => {
    const image =
      iconPath !== null
        ? Electron.nativeImage.createFromPath(iconPath)
        : Electron.nativeImage.createEmpty();
    const tray = new Electron.Tray(image);
    return {
      setToolTip: (toolTip) => {
        tray.setToolTip(toolTip);
      },
      setContextMenu: (template) => {
        const menuTemplate: Electron.MenuItemConstructorOptions[] = template.map((item) =>
          item.type === "separator"
            ? { type: "separator" }
            : {
                ...(item.label !== undefined ? { label: item.label } : {}),
                ...(item.click !== undefined ? { click: item.click } : {}),
              },
        );
        tray.setContextMenu(Electron.Menu.buildFromTemplate(menuTemplate));
      },
      onClick: (listener) => {
        tray.on("click", listener);
        tray.on("double-click", listener);
      },
      destroy: () => {
        if (!tray.isDestroyed()) {
          tray.destroy();
        }
      },
    };
  },
};

export interface MakeDesktopTrayOptions {
  readonly adapter?: DesktopTrayAdapter;
  readonly trackGlobalActiveCount?: boolean;
}

function safeDestroyTray(instance: DesktopTrayInstance): void {
  try {
    instance.destroy();
  } catch {
    // Tray may already be destroyed during shutdown.
  }
}

export const make = Effect.fn("desktop.tray.make")(function* (
  options: MakeDesktopTrayOptions = {},
) {
  const environment = yield* DesktopEnvironment.DesktopEnvironment;
  const assetsOption = yield* Effect.serviceOption(DesktopAssets.DesktopAssets);
  const desktopWindow = yield* DesktopWindow.DesktopWindow;
  const desktopState = yield* DesktopState.DesktopState;
  const electronApp = yield* ElectronApp.ElectronApp;
  const adapter = options.adapter ?? defaultTrayAdapter;
  const trackGlobal = options.trackGlobalActiveCount ?? true;
  const activeRef = yield* Ref.make(false);

  const initialize = Effect.fn("desktop.tray.initialize")(function* (
    initOptions: DesktopTrayInitializeOptions = {},
  ): Effect.fn.Return<boolean, never, Scope.Scope> {
    if (yield* Ref.get(activeRef)) {
      return true;
    }

    const iconPaths: DesktopAssets.DesktopIconPaths = Option.isSome(assetsOption)
      ? yield* assetsOption.value.iconPaths
      : { ico: Option.none(), icns: Option.none(), png: Option.none() };
    const iconPath = resolveTrayIconPath(iconPaths, environment.platform);
    const services = yield* Effect.context<never>();
    const runFork = Effect.runForkWith(services);

    const created = yield* Effect.try({
      try: () => adapter.create(iconPath),
      catch: (cause) => (cause instanceof Error ? cause.message : String(cause)),
    }).pipe(Effect.result);

    if (created._tag === "Failure") {
      yield* logWarning("could not initialize system tray; continuing without tray residency", {
        platform: environment.platform,
        iconPath,
        error: created.failure,
      });
      return false;
    }

    const instance = created.success;

    const handleSpotlight = () => {
      const effect =
        initOptions.onSpotlight?.() ??
        desktopWindow
          .dispatchVoiceWakeEvent({
            source: "global-hotkey",
            accelerator: "CommandOrControl+Shift+Space",
            triggeredAt: DateTime.formatIso(DateTime.nowUnsafe()),
          })
          .pipe(Effect.ignoreCause);
      runFork(
        effect.pipe(
          Effect.catchCause((cause) =>
            logWarning("failed to trigger Lunax Spotlight from system tray", { cause }),
          ),
        ),
      );
    };

    const handleOpenMain = () => {
      runFork(
        desktopWindow.revealOrCreateMain.pipe(
          Effect.asVoid,
          Effect.catchCause((cause) =>
            logWarning("failed to reveal Lunax main window from system tray", { cause }),
          ),
        ),
      );
    };

    const handleQuit = () => {
      runFork(
        Effect.gen(function* () {
          yield* Ref.set(desktopState.quitting, true);
          yield* electronApp.quit;
        }).pipe(
          Effect.catchCause((cause) =>
            logWarning("failed to quit Lunax from system tray", { cause }),
          ),
        ),
      );
    };

    const configured = yield* Effect.try({
      try: () => {
        instance.setToolTip(environment.displayName || "Lunax");
        instance.setContextMenu([
          {
            id: "spotlight",
            label: "Lunax Spotlight (Ctrl+Shift+Space)",
            click: handleSpotlight,
          },
          {
            id: "open-main",
            label: "Lunax Ana Penceresi",
            click: handleOpenMain,
          },
          { type: "separator" },
          {
            id: "quit",
            label: "Çıkış",
            click: handleQuit,
          },
        ]);
        instance.onClick(handleOpenMain);
      },
      catch: (cause) => (cause instanceof Error ? cause.message : String(cause)),
    }).pipe(Effect.result);

    if (configured._tag === "Failure") {
      safeDestroyTray(instance);
      yield* logWarning("could not configure system tray menu; continuing without tray residency", {
        error: configured.failure,
      });
      return false;
    }

    yield* Ref.set(activeRef, true);
    if (trackGlobal) {
      liveTrayCount += 1;
    }

    yield* Effect.addFinalizer(() =>
      Effect.gen(function* () {
        const wasActive = yield* Ref.getAndSet(activeRef, false);
        if (wasActive && trackGlobal) {
          liveTrayCount = Math.max(0, liveTrayCount - 1);
        }
        yield* Effect.sync(() => safeDestroyTray(instance));
      }),
    );

    yield* logInfo("system tray initialized", {
      platform: environment.platform,
      hasIcon: iconPath !== null,
    });
    return true;
  });

  return DesktopTray.of({
    initialize,
    isActive: Ref.get(activeRef),
  });
});

/** @public */
export const layer = Layer.effect(DesktopTray, make());
