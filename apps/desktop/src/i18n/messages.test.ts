import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import * as ElectronApp from "../electron/ElectronApp.ts";
import { applyLanguage, m } from "./messages.ts";

const layerElectronApp = (preferredSystemLanguages: ReadonlyArray<string>) =>
  Layer.succeed(ElectronApp.ElectronApp, {
    metadata: Effect.die("unexpected metadata read"),
    name: Effect.succeed("Lunax"),
    systemLocale: Effect.succeed(preferredSystemLanguages[0] ?? "en-US"),
    preferredSystemLanguages: Effect.succeed(preferredSystemLanguages),
    whenReady: Effect.void,
    requestSingleInstanceLock: Effect.succeed(true),
    quit: Effect.void,
    exit: () => Effect.void,
    relaunch: () => Effect.void,
    setPath: () => Effect.void,
    setName: () => Effect.void,
    setAboutPanelOptions: () => Effect.void,
    setAppUserModelId: () => Effect.void,
    getAppMetrics: Effect.succeed([]),
    setAsDefaultProtocolClient: () => Effect.succeed(true),
    setDesktopName: () => Effect.void,
    setDockIcon: () => Effect.void,
    appendCommandLineSwitch: () => Effect.void,
    onBeforeQuitForUpdate: () => Effect.void,
    removeCommandLineSwitch: () => Effect.void,
    on: () => Effect.void,
  } satisfies ElectronApp.ElectronApp["Service"]);

describe("desktop i18n messages", () => {
  it.effect("loads Turkish catalog for explicit and system Turkish locales", () =>
    Effect.gen(function* () {
      yield* applyLanguage("tr");
      assert.equal(m("Settings..."), "Ayarlar...");
      assert.equal(m("About {appName}", { appName: "Lunax" }), "Lunax Hakkında");

      yield* applyLanguage("en");
      assert.equal(m("Settings..."), "Settings...");

      yield* applyLanguage("system");
      assert.equal(m("Settings..."), "Ayarlar...");

      yield* applyLanguage("en");
    }).pipe(Effect.provide(layerElectronApp(["tr-TR", "en-US"]))),
  );
});
