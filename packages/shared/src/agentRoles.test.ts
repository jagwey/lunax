import { ProviderInstanceId, type AgentRoleSetting } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  AGENT_ROLE_WORKING_METHOD,
  agentRolePrompt,
  agentRoleSettingsWith,
  newAgentRoleId,
  resolveAgentRoles,
  type AgentRole,
} from "./agentRoles.ts";

const roleOf = (settings: ReadonlyArray<AgentRoleSetting>, id: string): AgentRole => {
  const role = resolveAgentRoles(settings).find((candidate) => candidate.id === id);
  if (role === undefined) throw new Error(`no role ${id}`);
  return role;
};
const lawyer: AgentRoleSetting = {
  id: "licence",
  name: "Licence checker",
  instructions: "Check every new dependency's licence.",
};

describe("resolveAgentRoles", () => {
  it("offers the built-in roles with nothing saved", () => {
    expect(resolveAgentRoles([]).map((role) => [role.id, role.enabled])).toEqual([
      ["research", true],
      ["implementation", true],
      ["review", true],
      ["test", true],
      ["design", true],
      ["debug", true],
      ["docs", true],
    ]);
  });

  it("keeps the untouched parts of a changed built-in role and lists the user's own after them", () => {
    const roles = resolveAgentRoles([lawyer, { id: "review", instructions: "Be brief." }]);
    expect(roles.find((role) => role.id === "review")).toMatchObject({
      name: "Reviewer",
      instructions: "Be brief.",
      builtIn: true,
    });
    expect(roles.at(-1)).toMatchObject({ id: "licence", builtIn: false, icon: "bot" });
  });

  it("leaves out a role that could not be used", () => {
    const roles = resolveAgentRoles([
      { id: "nameless", instructions: "x" },
      { id: "empty", name: "Empty" },
      { id: "general", name: "General", instructions: "x" },
    ]);
    expect(roles.every((role) => role.builtIn)).toBe(true);
  });
});

describe("agentRoleSettingsWith", () => {
  it("stores only what differs from a built-in role, and nothing once it is back to normal", () => {
    const review = roleOf([], "review");
    const model = { instanceId: ProviderInstanceId.make("codex"), model: "gpt-5" };
    const changed = agentRoleSettingsWith([lawyer], {
      ...review,
      enabled: false,
      modelSelection: model,
    });
    expect(changed).toEqual([lawyer, { id: "review", enabled: false, modelSelection: model }]);
    expect(agentRoleSettingsWith(changed, review)).toEqual([lawyer]);
  });

  it("round-trips a role of the user's own in place", () => {
    const own = roleOf([lawyer], "licence");
    const saved = agentRoleSettingsWith([lawyer, { id: "docs", enabled: false }], {
      ...own,
      mission: "Before every release",
    });
    expect(saved.map((setting) => setting.id)).toEqual(["licence", "docs"]);
    expect(roleOf(saved, "licence")).toEqual({ ...own, mission: "Before every release" });
  });
});

describe("newAgentRoleId", () => {
  it("makes a plain word of any name and avoids the ones in use", () => {
    expect(newAgentRoleId("Güvenlik Işık Şefi", [])).toBe("guvenlik-isik-sefi");
    expect(newAgentRoleId("Review", [])).toBe("review-2");
    expect(newAgentRoleId("調査", ["role"])).toBe("role-2");
  });
});

it("puts the task first, then the role, then how every role works", () => {
  expect(agentRolePrompt(roleOf([lawyer], "licence"), "Check the lockfile.")).toBe(
    `Check the lockfile.\n\n---\n\n**Your role: Licence checker**\n\nCheck every new dependency's licence.\n\n${AGENT_ROLE_WORKING_METHOD}`,
  );
});
