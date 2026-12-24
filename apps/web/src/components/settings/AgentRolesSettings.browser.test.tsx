import {
  EnvironmentId,
  ProjectId,
  ProviderDriverKind,
  ProviderInstanceId,
  type AgentRoleSetting,
  type ServerProvider,
} from "@t3tools/contracts";
import { DEFAULT_UNIFIED_SETTINGS } from "@t3tools/contracts/settings";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "../../index.css";
import { render } from "../../../test/render";

const environmentId = EnvironmentId.make("roles-env");
const state = vi.hoisted(() => ({
  roles: [] as ReadonlyArray<AgentRoleSetting>,
  canEdit: true,
  save: vi.fn<(patch: { agentRoles: ReadonlyArray<AgentRoleSetting> }) => void>(),
  openThread: vi.fn(async (_ref: unknown, _options: { prompt: string }) => null),
}));
const provider = {
  instanceId: ProviderInstanceId.make("codex"),
  driver: ProviderDriverKind.make("codex"),
  enabled: true,
  installed: true,
  version: "1.0.0",
  status: "ready",
  auth: { status: "authenticated" },
  checkedAt: "2026-12-01T00:00:00.000Z",
  models: [{ slug: "gpt-test", name: "GPT Test", isCustom: false, capabilities: null }],
  slashCommands: [],
  skills: [],
} satisfies ServerProvider;

vi.mock(import("../../hooks/useSettings"), async (original) => ({
  ...(await original()),
  useEnvironmentSettings: ((_id: unknown, select?: (settings: unknown) => unknown) => {
    const settings = { ...DEFAULT_UNIFIED_SETTINGS, agentRoles: state.roles };
    return select ? select(settings) : settings;
  }) as never,
  useUpdateEnvironmentSettings: (() => state.save) as never,
}));
vi.mock(import("../../hooks/useHandleNewThread"), async (original) => ({
  ...(await original()),
  useNewThreadHandler: (() => state.openThread) as never,
}));
vi.mock(import("../../state/environments"), async (original) => ({
  ...(await original()),
  useEnvironmentProviders: () => new Map([[environmentId, [provider]]]),
}));
vi.mock(import("../../state/session"), async (original) => ({
  ...(await original()),
  useEnvironmentScope: () => state.canEdit,
}));
vi.mock(import("../../state/entities"), async (original) => ({
  ...(await original()),
  useProjects: () => [{ id: ProjectId.make("project"), environmentId }] as never,
}));
vi.mock(import("./SettingsScopeContext"), async (original) => ({
  ...(await original()),
  useSettingsScope: (() => ({
    scope: { kind: "environment", environmentIds: [environmentId] },
    environment: {
      environmentId,
      label: "Desk",
      connection: { phase: "connected" },
      serverConfig: {},
    },
    targets: [],
    target: null,
  })) as never,
}));

import { AgentRolesSettings } from "./AgentRolesSettings";

async function setup(roles: ReadonlyArray<AgentRoleSetting> = []) {
  state.roles = roles;
  state.canEdit = true;
  state.openThread.mockClear();
  const screen = await render(<AgentRolesSettings />, { router: "/settings/roles" });
  state.save.mockReset().mockImplementation((patch) => {
    state.roles = patch.agentRoles;
    void screen.rerender(<AgentRolesSettings />);
  });
  return screen;
}
const button = (name: string) => page.getByRole("button", { name, exact: true });

it("shows the built-in roles, and turning one off saves only that", async () => {
  await using _screen = await setup();
  for (const name of ["Researcher", "Builder", "Reviewer", "Tester", "Designer", "Bug hunter"]) {
    await expect.element(button(`Edit ${name}`)).toBeVisible();
  }

  await userEvent.click(page.getByRole("switch", { name: "Use Tester" }));

  expect(state.roles).toEqual([{ id: "test", enabled: false }]);
  await expect.element(page.getByRole("switch", { name: "Use Tester" })).not.toBeChecked();
});

it("adds a role with its own model, then deletes it", async () => {
  await using _screen = await setup();
  await userEvent.click(button("New role"));
  await userEvent.click(button("Add role"));
  await expect.element(page.getByRole("alert")).toHaveTextContent("Give the role a name.");
  expect(state.save).not.toHaveBeenCalled();

  await userEvent.fill(page.getByLabelText("Name", { exact: true }), "Licence checker");
  await userEvent.fill(page.getByLabelText("When to use it"), "Checks licences.");
  await userEvent.fill(page.getByLabelText("Instructions"), "List every dependency licence.");
  await userEvent.click(page.getByRole("radio", { name: "database" }));
  await userEvent.click(page.getByRole("radio", { name: "rose" }));
  await userEvent.click(page.getByRole("switch", { name: "Its own model" }));
  await userEvent.click(button("Add role"));

  expect(state.roles).toEqual([
    {
      id: "licence-checker",
      name: "Licence checker",
      icon: "database",
      tone: "rose",
      mission: "Checks licences.",
      instructions: "List every dependency licence.",
      modelSelection: { instanceId: "codex", model: "gpt-test" },
    },
  ]);
  await expect.element(page.getByText("GPT Test")).toBeVisible();

  await userEvent.click(button("Edit Licence checker"));
  await userEvent.click(button("Delete role"));
  expect(state.roles).toEqual([]);
});

it("saves nothing for an untouched built-in, and resets a changed one", async () => {
  await using _screen = await setup();
  await userEvent.click(button("Edit Reviewer"));
  await userEvent.click(button("Save changes"));
  expect(state.roles).toEqual([]);

  await userEvent.click(button("Edit Reviewer"));
  await userEvent.fill(page.getByLabelText("Name", { exact: true }), "Gatekeeper");
  await userEvent.click(button("Save changes"));
  expect(state.roles).toEqual([{ id: "review", name: "Gatekeeper" }]);

  await userEvent.click(button("Edit Gatekeeper"));
  await userEvent.click(button("Reset to original"));
  expect(state.roles).toEqual([]);
  await expect.element(button("Edit Reviewer")).toBeVisible();
});

it("starts a team task in a new thread", async () => {
  await using _screen = await setup();
  await userEvent.click(button("Start a team task"));
  expect(state.openThread.mock.calls[0]?.[0]).toEqual({ environmentId, projectId: "project" });
  expect(state.openThread.mock.calls[0]?.[1].prompt).toContain("Work on this as a team");
});

it("asks Lunax for a role in a new thread", async () => {
  await using _screen = await setup();
  await userEvent.click(button("Ask Lunax for a role"));
  expect(state.openThread.mock.calls[0]?.[0]).toEqual({ environmentId, projectId: "project" });
  expect(state.openThread.mock.calls[0]?.[1].prompt).toMatch(/^Make me a new agent role\..* $/u);
});

it("is read-only without permission to change settings", async () => {
  await using screen = await setup();
  state.canEdit = false;
  await screen.rerender(<AgentRolesSettings />);
  await expect.element(button("Edit Researcher")).toBeDisabled();
  await expect.element(button("New role")).not.toBeInTheDocument();
  await expect.element(button("Ask Lunax for a role")).not.toBeInTheDocument();
  await expect.element(page.getByRole("switch", { name: "Use Tester" })).toBeDisabled();
});
