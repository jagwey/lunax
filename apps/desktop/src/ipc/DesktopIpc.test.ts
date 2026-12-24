import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import { assert, it } from "@effect/vitest";
import { vi } from "vite-plus/test";

vi.mock("electron", () => ({}));

import * as DesktopState from "../app/DesktopState.ts";
import * as ElectronWindow from "../electron/ElectronWindow.ts";
import * as DesktopIpc from "./DesktopIpc.ts";

it.effect("answers the main window, and the ambient HUD only on channels opened to it", () =>
  Effect.gen(function* () {
    const mainFrame = {};
    const hudFrame = {};
    const invoke = new Map<string, DesktopIpc.DesktopIpcHandleListener>();
    const sync = new Map<string, DesktopIpc.DesktopIpcSyncListener>();
    const state = yield* DesktopState.DesktopState;
    const ipc = yield* DesktopIpc.DesktopIpc.pipe(
      Effect.provide(
        DesktopIpc.layer({
          removeHandler: (channel) => void invoke.delete(channel),
          handle: (channel, listener) => void invoke.set(channel, listener),
          removeAllListeners: (channel) => void sync.delete(channel),
          on: (channel, listener) => void sync.set(channel, listener),
        }).pipe(
          Layer.provide(
            Layer.mock(ElectronWindow.ElectronWindow, {
              main: Effect.succeedSome({
                webContents: { id: 1, mainFrame },
              } as unknown as Electron.BrowserWindow),
            }),
          ),
        ),
      ),
    );
    for (const [prefix, allowAmbientHud] of [
      ["main", false],
      ["shared", true],
    ] as const) {
      yield* ipc.handle(
        DesktopIpc.makeIpcMethod({
          channel: prefix,
          allowAmbientHud,
          payload: Schema.Void,
          result: Schema.String,
          handler: () => Effect.succeed("secret"),
        }),
      );
      yield* ipc.handleSync(
        DesktopIpc.makeSyncIpcMethod({
          channel: `${prefix}-sync`,
          allowAmbientHud,
          result: Schema.String,
          handler: () => Effect.succeed("secret"),
        }),
      );
    }

    const senders = {
      app: { sender: { id: 1 }, senderFrame: mainFrame },
      appSubframe: { sender: { id: 1 }, senderFrame: {} },
      previewGuest: { sender: { id: 2 }, senderFrame: {} },
      hud: { sender: { id: 3 }, senderFrame: hudFrame },
      hudSubframe: { sender: { id: 3 }, senderFrame: {} },
    };
    const ask = Effect.fnUntraced(function* (sender: DesktopIpc.DesktopIpcInvokeEvent) {
      const answers: unknown[] = [];
      for (const prefix of ["main", "shared"]) {
        const event = { ...sender, returnValue: "unset" as unknown };
        sync.get(`${prefix}-sync`)!(event);
        answers.push(
          yield* Effect.promise(() =>
            Promise.resolve(invoke.get(prefix)!(sender, undefined)).catch(() => "rejected"),
          ),
          event.returnValue,
        );
      }
      return answers;
    });
    const refused = ["rejected", undefined];
    const answered = ["secret", "secret"];

    assert.deepEqual(yield* ask(senders.hud), [...refused, ...refused]);

    yield* Ref.set(
      state.ambientHud,
      Option.some({
        isDestroyed: () => false,
        webContents: { id: 3, mainFrame: hudFrame },
      } as unknown as Electron.BrowserWindow),
    );
    assert.deepEqual(
      yield* Effect.all(
        Object.fromEntries(Object.entries(senders).map(([name, sender]) => [name, ask(sender)])),
      ),
      {
        app: [...answered, ...answered],
        appSubframe: [...refused, ...refused],
        previewGuest: [...refused, ...refused],
        hud: [...refused, ...answered],
        hudSubframe: [...refused, ...refused],
      },
    );
  }).pipe(Effect.provide(DesktopState.layer)),
);
