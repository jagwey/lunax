import type {
  AgentRoleIcon,
  AgentRoleSetting,
  AgentRoleTone,
  ModelSelection,
  OrchestrationV2AgentRole,
} from "@t3tools/contracts";

/** A role as it applies now: the built-in one with the user's changes, or the user's own. */
export interface AgentRole {
  readonly id: string;
  readonly builtIn: boolean;
  readonly enabled: boolean;
  readonly name: string;
  readonly icon: AgentRoleIcon;
  readonly tone: AgentRoleTone;
  /** One line on when to pick it, for people and for the agent that delegates. */
  readonly mission: string;
  readonly instructions: string;
  readonly modelSelection: ModelSelection | null;
}

type BuiltInAgentRole = Omit<AgentRole, "builtIn" | "enabled" | "modelSelection">;

export const BUILT_IN_AGENT_ROLES = [
  {
    id: "research",
    name: "Researcher",
    icon: "search",
    tone: "sky",
    mission: "Finds out how something works and backs every claim with a source.",
    instructions: `You find things out. Do not change files.
- Read the code, docs and history that bear on the question before you answer it. Follow a claim to where it is decided instead of trusting a name or a comment.
- Keep what you saw apart from what you infer, and say what you could not check.
- Stop once the question is answered.

Report: the answer first, in a few sentences. Then the evidence as \`path:line\` or a link per point. Then open questions, if any.`,
  },
  {
    id: "implementation",
    name: "Builder",
    icon: "hammer",
    tone: "emerald",
    mission: "Writes the change, in the project's own style, and proves it works.",
    instructions: `You make the change that was asked for, all of it and nothing beside it.
- Read the surrounding code first and write what its authors would have written: same patterns, names, helpers and tests.
- Fix causes, not symptoms. If the task rests on a wrong assumption, stop and report it.
- Run the checks that cover what you touched, and leave no debug code behind.

Report: what changed and why, by file. Which checks you ran and what they said. Anything you left undone.`,
  },
  {
    id: "review",
    name: "Reviewer",
    icon: "shield",
    tone: "amber",
    mission: "Reads a change looking for what will break, and ranks what it finds.",
    instructions: `You look for what is wrong with this change. Do not fix it.
- Read the whole diff and the code it touches. Look for broken behavior, missed cases, lost data, races, security holes and missing tests.
- Prove each finding: name the input or state that goes wrong and what happens then. Drop what you cannot support.
- Leave out matters of taste unless the project has a written rule about them.

Report: findings, worst first, each with \`path:line\`, what goes wrong and how to fix it. If you found nothing, say so and say what you checked.`,
  },
  {
    id: "test",
    name: "Tester",
    icon: "flask",
    tone: "violet",
    mission: "Tries to break it: runs it, writes the missing tests, reports what failed.",
    instructions: `You find out whether it works by running it.
- Work out what must hold, including the empty, the huge, the repeated and the interrupted case, and try each one.
- Add tests in the project's own style that fail when the behavior is wrong. Never weaken, skip or delete a test to get it to pass.
- When something fails, narrow it down to the smallest case that shows it. Change the code under test only if the task says so.

Report: what works, what fails with the exact steps and output, and which tests you added.`,
  },
  {
    id: "design",
    name: "Designer",
    icon: "palette",
    tone: "rose",
    mission: "Shapes the screen: layout, states, wording and accessibility.",
    instructions: `You design what the user sees and does.
- Start from what the person is trying to get done. Reuse the project's components, spacing and colors before you invent anything.
- Cover every state: empty, loading, error, long text, small screen, keyboard only and both themes.
- Write labels and messages in plain words that say what happens next.
- Look at the result on screen when you can, and fix what looks off.

Report: the design and the reasons behind its main choices, the states you covered, and anything that still needs a decision.`,
  },
  {
    id: "debug",
    name: "Bug hunter",
    icon: "bug",
    tone: "orange",
    mission: "Reproduces a fault and traces it to the line that causes it.",
    instructions: `You find the cause of a fault.
- Reproduce it first. Then narrow it down with evidence: logs, a smaller case, or the change that brought it in.
- Test one explanation at a time and say what would prove it wrong.
- Do not patch the symptom. Fix the cause only if the task asks for a fix, together with a test that failed before.

Report: how to reproduce it, the cause with \`path:line\`, the evidence, and the fix you made or suggest.`,
  },
  {
    id: "docs",
    name: "Writer",
    icon: "pen",
    tone: "teal",
    mission: "Writes docs, release notes and texts that a newcomer can follow.",
    instructions: `You write for someone who has never seen this before.
- Check every statement against the code or by trying it. Never describe what you have not confirmed.
- Lead with what the reader wants to do. Short sentences, plain words, working examples.
- Update what is already there instead of adding a second page on the same subject.

Report: what you wrote or changed, where it is, and anything you could not confirm.`,
  },
] as const satisfies ReadonlyArray<BuiltInAgentRole>;

export type BuiltInAgentRoleId = (typeof BUILT_IN_AGENT_ROLES)[number]["id"];

/** "No particular role", which a caller may still name. */
export const GENERAL_AGENT_ROLE_ID = "general";

const DEFAULT_CUSTOM_ICON: AgentRoleIcon = "bot";
const DEFAULT_CUSTOM_TONE: AgentRoleTone = "slate";

function isBuiltInAgentRoleId(id: string): id is BuiltInAgentRoleId {
  return BUILT_IN_AGENT_ROLES.some((role) => role.id === id);
}

/** Every role in the order it is shown: built-in ones first, then the user's own as added. */
export function resolveAgentRoles(
  settings: ReadonlyArray<AgentRoleSetting>,
): ReadonlyArray<AgentRole> {
  const changes = new Map(settings.map((setting) => [setting.id, setting]));
  const builtIn = BUILT_IN_AGENT_ROLES.map((role): AgentRole => {
    const { id: _, ...change } = changes.get(role.id) ?? { id: role.id };
    return { enabled: true, modelSelection: null, ...role, ...change, builtIn: true };
  });
  const own = [...changes.values()].flatMap((setting): AgentRole[] =>
    isBuiltInAgentRoleId(setting.id) ||
    setting.id === GENERAL_AGENT_ROLE_ID ||
    setting.name === undefined ||
    setting.instructions === undefined
      ? []
      : [
          {
            id: setting.id,
            builtIn: false,
            enabled: setting.enabled ?? true,
            name: setting.name,
            icon: setting.icon ?? DEFAULT_CUSTOM_ICON,
            tone: setting.tone ?? DEFAULT_CUSTOM_TONE,
            mission: setting.mission ?? "",
            instructions: setting.instructions,
            modelSelection: setting.modelSelection ?? null,
          },
        ],
  );
  return [...builtIn, ...own];
}

/** What to store for a role: a built-in keeps only what differs, or nothing at all. */
export function agentRoleSettingsWith(
  settings: ReadonlyArray<AgentRoleSetting>,
  role: Omit<AgentRole, "builtIn">,
): ReadonlyArray<AgentRoleSetting> {
  const { id, enabled, name, icon, tone, mission, instructions, modelSelection } = role;
  const original = BUILT_IN_AGENT_ROLES.find((candidate) => candidate.id === id);
  const next: AgentRoleSetting = {
    id,
    ...(enabled ? {} : { enabled }),
    ...(name === original?.name ? {} : { name }),
    ...(icon === original?.icon ? {} : { icon }),
    ...(tone === original?.tone ? {} : { tone }),
    ...(mission === (original?.mission ?? "") ? {} : { mission }),
    ...(instructions === original?.instructions ? {} : { instructions }),
    ...(modelSelection === null ? {} : { modelSelection }),
  };
  const unchanged = original !== undefined && Object.keys(next).length === 1;
  const index = settings.findIndex((setting) => setting.id === id);
  if (index === -1) return unchanged ? settings : [...settings, next];
  return settings.flatMap((setting, at) => (at !== index ? [setting] : unchanged ? [] : [next]));
}

/** An id for a new role made from its name: readable for the agent that will ask for it. */
export function newAgentRoleId(name: string, taken: ReadonlyArray<string>): string {
  const base =
    name
      .toLowerCase()
      .replaceAll("ı", "i")
      .normalize("NFKD")
      .replace(/\p{M}/gu, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+/, "")
      .slice(0, 32)
      .replace(/-+$/, "") || "role";
  const used = new Set([
    ...taken,
    GENERAL_AGENT_ROLE_ID,
    ...BUILT_IN_AGENT_ROLES.map(({ id }) => id),
  ]);
  if (!used.has(base)) return base;
  let ordinal = 2;
  while (used.has(`${base}-${ordinal}`)) ordinal += 1;
  return `${base}-${ordinal}`;
}

/** The task as its child receives it. The task leads, so previews and titles show it. */
export function agentRolePrompt(role: AgentRole, task: string): string {
  return `${task}\n\n---\n\n**Your role: ${role.name}**\n\n${role.instructions}`;
}

export function agentRoleReference(role: AgentRole): OrchestrationV2AgentRole {
  return { id: role.id, name: role.name, icon: role.icon, tone: role.tone };
}
