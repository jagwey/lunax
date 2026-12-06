import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Scope from "effect/Scope";
import * as Electron from "electron";

import * as DesktopScreenContextService from "../context/DesktopScreenContextService.ts";
import * as DesktopAmbientHudWindow from "../window/DesktopAmbientHudWindow.ts";
import * as DesktopWindow from "../window/DesktopWindow.ts";
import { makeComponentLogger } from "./DesktopObservability.ts";

export const LUNAX_VOICE_WAKE_ACCELERATOR = "CommandOrControl+Shift+Space" as const;

export interface VoiceWakeGlobalShortcutAdapter {
  readonly register: (accelerator: string, callback: () => void) => boolean;
  readonly unregister: (accelerator: string) => void;
}

export interface VoiceWakeHotkeyRegistration {
  readonly accelerator: string;
  readonly registered: boolean;
  readonly error: string | null;
}

export class DesktopVoiceWakeHotkey extends Context.Service<
  DesktopVoiceWakeHotkey,
  {
    readonly register: Effect.Effect<VoiceWakeHotkeyRegistration, never, Scope.Scope>;
    readonly status: Effect.Effect<VoiceWakeHotkeyRegistration>;
  }
>()("@t3tools/desktop/app/DesktopVoiceWakeHotkey") {}

const { logInfo, logWarning } = makeComponentLogger("desktop-voice-wake-hotkey");

const defaultGlobalShortcutAdapter: VoiceWakeGlobalShortcutAdapter = {
  register: (accelerator, callback) => Electron.globalShortcut.register(accelerator, callback),
  unregister: (accelerator) => {
    Electron.globalShortcut.unregister(accelerator);
  },
};

function tryRegisterGlobalShortcut(
  adapter: VoiceWakeGlobalShortcutAdapter,
  accelerator: string,
  callback: () => void,
): { readonly registered: boolean; readonly error: string | null } {
  try {
    const registered = adapter.register(accelerator, callback);
    return {
      registered,
      error: registered
        ? null
        : `Global shortcut ${accelerator} is already claimed by another application.`,
    };
  } catch (cause) {
    return {
      registered: false,
      error: cause instanceof Error ? cause.message : String(cause),
    };
  }
}

export interface MakeDesktopVoiceWakeHotkeyOptions {
  readonly accelerator?: string;
  readonly shortcutAdapter?: VoiceWakeGlobalShortcutAdapter;
  readonly nowIso?: () => string;
}

export const make = Effect.fn("desktop.voiceWakeHotkey.make")(function* (
  options: MakeDesktopVoiceWakeHotkeyOptions = {},
) {
  const desktopWindow = yield* DesktopWindow.DesktopWindow;
  const accelerator = options.accelerator ?? LUNAX_VOICE_WAKE_ACCELERATOR;
  const adapter = options.shortcutAdapter ?? defaultGlobalShortcutAdapter;
  const nowIso = options.nowIso ?? (() => DateTime.formatIso(DateTime.nowUnsafe()));

  let currentStatus: VoiceWakeHotkeyRegistration = {
    accelerator,
    registered: false,
    error: null,
  };

  const register: Effect.Effect<VoiceWakeHotkeyRegistration, never, Scope.Scope> = Effect.gen(
    function* () {
      const services = yield* Effect.context<never>();
      const runFork = Effect.runForkWith(services);
      const screenContextOption = yield* Effect.serviceOption(
        DesktopScreenContextService.DesktopScreenContextService,
      );
      const ambientHudOption = yield* Effect.serviceOption(
        DesktopAmbientHudWindow.DesktopAmbientHudWindow,
      );

      const triggerWake = () => {
        runFork(
          Effect.gen(function* () {
            const foregroundWindow = Option.isSome(screenContextOption)
              ? yield* screenContextOption.value.captureForegroundSummary
              : undefined;
            const event: DesktopWindow.DesktopVoiceWakeEvent = {
              source: "global-hotkey",
              accelerator,
              triggeredAt: nowIso(),
              ...(foregroundWindow !== undefined ? { foregroundWindow } : {}),
            };

            if (Option.isSome(ambientHudOption)) {
              const wasVisible = yield* ambientHudOption.value.isVisible;
              const shown = yield* ambientHudOption.value.toggleWithContext(event);
              if (wasVisible || shown) {
                return;
              }
            }

            yield* desktopWindow.dispatchVoiceWakeEvent(event);
          }).pipe(
            Effect.catch((error) =>
              logWarning("failed to deliver voice wake event to renderer", {
                accelerator,
                error: String(error),
              }),
            ),
          ),
        );
      };

      const attempt = tryRegisterGlobalShortcut(adapter, accelerator, triggerWake);
      currentStatus = {
        accelerator,
        registered: attempt.registered,
        error: attempt.error,
      };

      if (attempt.registered) {
        yield* logInfo("registered global voice wake hotkey", { accelerator });
        yield* Effect.addFinalizer(() =>
          Effect.sync(() => {
            try {
              adapter.unregister(accelerator);
            } catch {
              // App may already be tearing down globalShortcut registry.
            }
            currentStatus = {
              accelerator,
              registered: false,
              error: null,
            };
          }),
        );
      } else {
        yield* logWarning("could not register global voice wake hotkey; continuing without it", {
          accelerator,
          reason: attempt.error,
        });
      }

      return currentStatus;
    },
  ).pipe(Effect.withSpan("desktop.voiceWakeHotkey.register"));

  return DesktopVoiceWakeHotkey.of({
    register,
    status: Effect.sync(() => currentStatus),
  });
});

export const layer = Layer.effect(DesktopVoiceWakeHotkey, make());
