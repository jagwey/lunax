import * as Schema from "effect/Schema";

import { ForwardCompatibleArray, TrimmedNonEmptyString, TrimmedString } from "./baseSchemas.ts";
import { ModelSelection } from "./modelSelection.ts";

/** Names a role in `delegate_task`, so it stays a short lowercase word. */
export const AgentRoleId = Schema.String.check(Schema.isPattern(/^[a-z0-9][a-z0-9-]{0,39}$/));
export type AgentRoleId = typeof AgentRoleId.Type;

export const AGENT_ROLE_NAME_MAX_LENGTH = 40;
export const AGENT_ROLE_MISSION_MAX_LENGTH = 200;
export const AGENT_ROLE_INSTRUCTIONS_MAX_LENGTH = 6_000;
export const MAX_AGENT_ROLES = 40;

export const AgentRoleIcon = Schema.Literals([
  "search",
  "hammer",
  "shield",
  "flask",
  "palette",
  "book",
  "bug",
  "rocket",
  "database",
  "pen",
  "gauge",
  "bot",
]);
export type AgentRoleIcon = typeof AgentRoleIcon.Type;

export const AgentRoleTone = Schema.Literals([
  "sky",
  "emerald",
  "amber",
  "violet",
  "rose",
  "teal",
  "orange",
  "slate",
]);
export type AgentRoleTone = typeof AgentRoleTone.Type;

/**
 * What the user changed about a role. For a built-in id it holds only the changed parts; any
 * other id is a role of the user's own, which needs a name and instructions to be offered.
 */
export const AgentRoleSetting = Schema.Struct({
  id: AgentRoleId,
  enabled: Schema.optionalKey(Schema.Boolean),
  name: Schema.optionalKey(
    TrimmedNonEmptyString.check(Schema.isMaxLength(AGENT_ROLE_NAME_MAX_LENGTH)),
  ),
  icon: Schema.optionalKey(AgentRoleIcon),
  tone: Schema.optionalKey(AgentRoleTone),
  mission: Schema.optionalKey(
    TrimmedString.check(Schema.isMaxLength(AGENT_ROLE_MISSION_MAX_LENGTH)),
  ),
  instructions: Schema.optionalKey(
    TrimmedNonEmptyString.check(Schema.isMaxLength(AGENT_ROLE_INSTRUCTIONS_MAX_LENGTH)),
  ),
  /** The model its tasks run on when the caller names none. Null follows the caller. */
  modelSelection: Schema.optionalKey(Schema.NullOr(ModelSelection)),
});
export type AgentRoleSetting = typeof AgentRoleSetting.Type;

export const AgentRoleSettings = ForwardCompatibleArray(AgentRoleSetting);
export type AgentRoleSettings = typeof AgentRoleSettings.Type;

/**
 * The role a delegated task was given, kept with it so its label outlives a rename or removal.
 * Icon and tone stay plain strings: a client that does not know one falls back.
 */
export const OrchestrationV2AgentRole = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  icon: Schema.optional(Schema.String),
  tone: Schema.optional(Schema.String),
});
export type OrchestrationV2AgentRole = typeof OrchestrationV2AgentRole.Type;
