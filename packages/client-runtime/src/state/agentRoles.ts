import type { OrchestrationV2AgentRole } from "@t3tools/contracts";
import { BUILT_IN_AGENT_ROLES, type BuiltInAgentRoleId } from "@t3tools/shared/agentRoles";
import { mFallback, msg } from "gt-i18n";
import type { MFunctionType } from "gt-i18n/types";

const BUILT_IN_ROLE_TEXT: Record<BuiltInAgentRoleId, { name: string; mission: string }> = {
  research: {
    name: msg("Researcher", { $context: "sub-agent role" }),
    mission: msg("Finds out how something works and backs every claim with a source."),
  },
  implementation: {
    name: msg("Builder", { $context: "sub-agent role that writes code" }),
    mission: msg("Writes the change, in the project's own style, and proves it works."),
  },
  review: {
    name: msg("Reviewer", { $context: "sub-agent role" }),
    mission: msg("Reads a change looking for what will break, and ranks what it finds."),
  },
  test: {
    name: msg("Tester", { $context: "sub-agent role" }),
    mission: msg("Tries to break it: runs it, writes the missing tests, reports what failed."),
  },
  design: {
    name: msg("Designer", { $context: "sub-agent role" }),
    mission: msg("Shapes the screen: layout, states, wording and accessibility."),
  },
  debug: {
    name: msg("Bug hunter", { $context: "sub-agent role" }),
    mission: msg("Reproduces a fault and traces it to the line that causes it."),
  },
  docs: {
    name: msg("Writer", { $context: "sub-agent role that writes documentation" }),
    mission: msg("Writes docs, release notes and texts that a newcomer can follow."),
  },
};

function builtInText(id: string) {
  const original = BUILT_IN_AGENT_ROLES.find((role) => role.id === id);
  return original === undefined ? undefined : { original, text: BUILT_IN_ROLE_TEXT[original.id] };
}

/** A role's name in the reader's language, unless the user gave it a name of their own. */
export function agentRoleName(
  role: Pick<OrchestrationV2AgentRole, "id" | "name">,
  resolve: MFunctionType = mFallback,
): string {
  const builtIn = builtInText(role.id);
  return builtIn?.original.name === role.name ? resolve(builtIn.text.name) : role.name;
}

export function agentRoleMission(
  role: { readonly id: string; readonly mission: string },
  resolve: MFunctionType = mFallback,
): string {
  const builtIn = builtInText(role.id);
  return builtIn?.original.mission === role.mission ? resolve(builtIn.text.mission) : role.mission;
}

/** What `/team` puts in the composer; the task goes after it. */
export function teamTaskPrompt(resolve: MFunctionType = mFallback): string {
  return `${resolve(
    msg(
      "Work on this as a team: split it into parts and give each part to a sub-agent with the role that fits. Run independent parts side by side, have the result reviewed and tested, then bring me one combined answer.",
    ),
  )}\n\n${resolve(msg("Task:", { $context: "label before the task the user types" }))} `;
}

/** What "Ask Lunax for a role" puts in the composer; the job goes after it. */
export function newRolePrompt(resolve: MFunctionType = mFallback): string {
  return `${resolve(
    msg(
      "Make me a new agent role. First research how professionals really do this job, then write its instructions, pick the bot and model that suit it best, and save it. The job:",
    ),
  )} `;
}
