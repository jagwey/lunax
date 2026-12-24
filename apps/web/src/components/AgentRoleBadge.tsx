import type { AgentRoleIcon, AgentRoleTone, OrchestrationV2AgentRole } from "@t3tools/contracts";
import { agentRoleName } from "@t3tools/client-runtime/state/agent-roles";
import { useMessages } from "gt-react";
import {
  BookOpenIcon,
  BotIcon,
  BugIcon,
  DatabaseIcon,
  FlaskConicalIcon,
  GaugeIcon,
  HammerIcon,
  PaletteIcon,
  PenLineIcon,
  RocketIcon,
  SearchIcon,
  ShieldCheckIcon,
  type LucideIcon,
} from "lucide-react";

import { cn } from "../lib/utils";

export const AGENT_ROLE_ICONS: Record<AgentRoleIcon, LucideIcon> = {
  search: SearchIcon,
  hammer: HammerIcon,
  shield: ShieldCheckIcon,
  flask: FlaskConicalIcon,
  palette: PaletteIcon,
  book: BookOpenIcon,
  bug: BugIcon,
  rocket: RocketIcon,
  database: DatabaseIcon,
  pen: PenLineIcon,
  gauge: GaugeIcon,
  bot: BotIcon,
};

export const AGENT_ROLE_TONES: Record<AgentRoleTone, string> = {
  sky: "bg-sky-500/15 text-sky-700 dark:text-sky-300",
  emerald: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  amber: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  violet: "bg-violet-500/15 text-violet-700 dark:text-violet-300",
  rose: "bg-rose-500/15 text-rose-700 dark:text-rose-300",
  teal: "bg-teal-500/15 text-teal-700 dark:text-teal-300",
  orange: "bg-orange-500/15 text-orange-700 dark:text-orange-300",
  slate: "bg-slate-500/15 text-slate-700 dark:text-slate-300",
};

const look = (role: Pick<OrchestrationV2AgentRole, "icon" | "tone">) => ({
  // A newer server can name a look this client does not have.
  Icon: AGENT_ROLE_ICONS[role.icon as AgentRoleIcon] ?? BotIcon,
  tone: AGENT_ROLE_TONES[role.tone as AgentRoleTone] ?? AGENT_ROLE_TONES.slate,
});

export function AgentRoleTile({
  role,
  size = "md",
}: {
  readonly role: Pick<OrchestrationV2AgentRole, "icon" | "tone">;
  readonly size?: "sm" | "md";
}) {
  const { Icon, tone } = look(role);
  return (
    <span
      aria-hidden
      className={cn(
        "grid shrink-0 place-items-center",
        size === "md" ? "size-9 rounded-lg" : "size-6 rounded-md",
        tone,
      )}
    >
      <Icon className={size === "md" ? "size-4.5" : "size-3.5"} />
    </span>
  );
}

/** The role a sub-agent works in, next to its title. */
export function AgentRoleBadge({ role }: { readonly role: OrchestrationV2AgentRole }) {
  const m = useMessages();
  const { Icon, tone } = look(role);
  return (
    <span
      data-agent-role={role.id}
      className={cn(
        "inline-flex max-w-32 shrink-0 items-center gap-1 rounded-sm px-1.5 text-2xs leading-4 font-medium",
        tone,
      )}
    >
      <Icon aria-hidden className="size-3 shrink-0" />
      <span className="truncate">{agentRoleName(role, m)}</span>
    </span>
  );
}
