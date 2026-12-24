import type { Atom } from "effect/reactivity";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import { act, render, stubGlobal } from "../../../test/render";

const state = vi.hoisted(() => ({
  startCommandThread: vi.fn(async (_prompt: string) => true),
  navigate: vi.fn(async (): Promise<void> => undefined),
}));

vi.mock(import("@tanstack/react-router"), async (original) => ({
  ...(await original()),
  useNavigate: (() => state.navigate) as never,
}));
vi.mock(import("../../state/shell"), async (original) => {
  const { Atom } = await import("effect/reactivity");
  return {
    ...(await original()),
    allReachableShellsLiveAtom: Atom.make(false).pipe(Atom.keepAlive),
  };
});
vi.mock(import("../../hooks/useStartCommandThread"), () => ({
  useStartCommandThread: () => state.startCommandThread,
}));

import { AppAtomRegistryProvider, appAtomRegistry } from "../../rpc/atomRegistry";
import { allReachableShellsLiveAtom } from "../../state/shell";
import { ToastProvider } from "../ui/toast";
import { AmbientHudCommandReceiver } from "./AmbientHudCommandReceiver";
import { queueAmbientHudCommand, takeAmbientHudCommands } from "./ambientHudCommand";
import { LunaxAmbientHud } from "./LunaxAmbientHud";
import { createOfflineVoiceLoopStatus } from "./LunaxVoiceHud";

const projectsSettled = allReachableShellsLiveAtom as Atom.Writable<boolean>;

function resetCommands(options: { settled: boolean; opens?: boolean }) {
  takeAmbientHudCommands();
  state.startCommandThread.mockReset().mockResolvedValue(options.opens ?? true);
  appAtomRegistry.set(projectsSettled, options.settled);
}

const receiver = (
  <AppAtomRegistryProvider>
    <ToastProvider>
      <AmbientHudCommandReceiver />
    </ToastProvider>
  </AppAtomRegistryProvider>
);

it("opens HUD commands once projects are known, in order and only once", async () => {
  resetCommands({ settled: false });
  queueAmbientHudCommand("first");
  await using _screen = await render(receiver);
  expect(state.startCommandThread).not.toHaveBeenCalled();

  await act(async () => appAtomRegistry.set(projectsSettled, true));
  await act(async () => queueAmbientHudCommand("second"));

  expect(state.startCommandThread.mock.calls).toEqual([["first"], ["second"]]);
  expect(takeAmbientHudCommands()).toEqual([]);
});

it("drops a command left over from long ago", () => {
  resetCommands({ settled: false });
  queueAmbientHudCommand("stale", 0);
  queueAmbientHudCommand("fresh", 9 * 60_000);
  expect(takeAmbientHudCommands(10 * 60_000)).toEqual(["fresh"]);
});

it("keeps the command on screen when there is nowhere to run it", async () => {
  resetCommands({ settled: true, opens: false });
  queueAmbientHudCommand("lost words");
  await using screen = await render(receiver);
  await expect.element(screen.getByText("lost words")).toBeVisible();
});

it("hands a HUD command to the main window instead of opening it in the HUD", async () => {
  resetCommands({ settled: false });
  const openMainWindow = vi.fn();
  using _bridge = stubGlobal("lunaxVoiceBridge", { openMainWindow });
  await using screen = await render(
    <AppAtomRegistryProvider>
      <LunaxAmbientHud
        initialApprovals={[]}
        initialVoiceStatus={createOfflineVoiceLoopStatus()}
        initialForegroundWindow={null}
      />
    </AppAtomRegistryProvider>,
  );

  await screen.getByRole("textbox").first().fill("deploy the site");
  await userEvent.keyboard("{Enter}");

  await vi.waitFor(() => expect(openMainWindow).toHaveBeenCalledOnce());
  expect(takeAmbientHudCommands()).toEqual(["deploy the site"]);
  expect(state.startCommandThread).not.toHaveBeenCalled();
});
