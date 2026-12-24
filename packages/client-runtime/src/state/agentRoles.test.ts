import { BUILT_IN_AGENT_ROLES } from "@t3tools/shared/agentRoles";
import { describe, expect, it } from "vite-plus/test";

import { agentRoleMission, agentRoleName, teamTaskPrompt } from "./agentRoles.ts";

const translated = ((text: string) => `tr:${text}`) as never;

describe("agent role texts", () => {
  it("has the same English text as every built-in role, so an unchanged one is translated", () => {
    for (const role of BUILT_IN_AGENT_ROLES) {
      expect(agentRoleName(role)).toBe(role.name);
      expect(agentRoleMission(role)).toBe(role.mission);
      expect(agentRoleName(role, translated)).not.toBe(role.name);
      expect(agentRoleMission(role, translated)).not.toBe(role.mission);
    }
  });

  it("keeps a name the user gave, on a built-in role or their own", () => {
    expect(agentRoleName({ id: "review", name: "Gatekeeper" }, translated)).toBe("Gatekeeper");
    expect(agentRoleName({ id: "mine", name: "Reviewer" }, translated)).toBe("Reviewer");
  });

  it("leaves the task for the user to write after the team prompt", () => {
    expect(teamTaskPrompt()).toMatch(/\n\nTask: $/);
  });
});
