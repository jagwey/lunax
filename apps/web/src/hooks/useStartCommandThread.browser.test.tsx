import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import { expect, it, vi } from "vite-plus/test";

import { render } from "../../test/render";

const state = vi.hoisted(() => ({
  projects: [] as EnvironmentProject[],
  handleNewThread: vi.fn(),
}));

vi.mock(import("./useHandleNewThread"), async (original) => ({
  ...(await original()),
  useNewThreadHandler: () => state.handleNewThread,
}));
vi.mock(import("./useScratchProject"), async (original) => ({
  ...(await original()),
  useScratchProject: (() => ({
    scratchEnvironmentId: () => null,
    openScratchProject: vi.fn(),
  })) as never,
}));
vi.mock(import("../state/entities"), async (original) => ({
  ...(await original()),
  readProjects: () => state.projects,
}));
vi.mock(import("../state/environments"), async (original) => ({
  ...(await original()),
  usePrimaryEnvironmentId: () => null,
}));

import { DraftId, useComposerDraftStore } from "../composerDraftStore";
import { useStartCommandThread } from "./useStartCommandThread";

const environmentId = EnvironmentId.make("local");
const draftId = DraftId.make("draft");

function project(id: string, updatedAt: string, extra: object = {}): EnvironmentProject {
  return {
    id: ProjectId.make(id),
    environmentId,
    title: id,
    workspaceRoot: `/workspace/${id}`,
    archivedAt: null,
    createdAt: updatedAt,
    updatedAt,
    ...extra,
  } as unknown as EnvironmentProject;
}

async function setup(projects: EnvironmentProject[], draftPrompt = "") {
  state.projects = projects;
  state.handleNewThread
    .mockReset()
    .mockResolvedValue({ draftId, threadId: ThreadId.make("thread") });
  useComposerDraftStore.getState().setPrompt(draftId, draftPrompt);
  const onResult = vi.fn();
  function Probe() {
    const start = useStartCommandThread();
    return <button onClick={() => void start("run the tests").then(onResult)}>start</button>;
  }
  const screen = await render(<Probe />);
  return {
    run: async () => {
      await screen.getByRole("button").click();
      await vi.waitFor(() => expect(onResult).toHaveBeenCalled());
      return onResult.mock.lastCall?.[0] as boolean;
    },
    [Symbol.asyncDispose]: () => screen[Symbol.asyncDispose](),
  };
}

it("prefers a real project over scratch and archived ones", async () => {
  await using command = await setup([
    project("scratch", "2026-03-03T00:00:00.000Z", { isScratch: true }),
    project("archived", "2026-03-02T00:00:00.000Z", { archivedAt: "2026-03-02T00:00:00.000Z" }),
    project("app", "2026-03-01T00:00:00.000Z"),
  ]);

  expect(await command.run()).toBe(true);
  expect(state.handleNewThread).toHaveBeenCalledWith(
    scopeProjectRef(environmentId, ProjectId.make("app")),
    { prompt: "run the tests" },
  );
});

it("adds the command below text the user already wrote in the reused draft", async () => {
  await using command = await setup(
    [project("app", "2026-03-01T00:00:00.000Z")],
    "half a thought\n",
  );

  await command.run();
  expect(useComposerDraftStore.getState().getComposerDraft(draftId)?.prompt).toBe(
    "half a thought\n\nrun the tests",
  );
});

it("reports a command that has nowhere to go", async () => {
  await using command = await setup([]);
  expect(await command.run()).toBe(false);
  expect(state.handleNewThread).not.toHaveBeenCalled();
});
