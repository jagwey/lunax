import {
  type ModelSelection,
  OrchestratorMcpFailure,
  type OrchestratorMcpDelegateTaskInput,
  type OrchestratorMcpInteractionMode,
  type OrchestratorMcpRuntimeMode,
  type OrchestratorMcpTarget,
  type ProviderInteractionMode,
  type RuntimeMode,
  type ServerSettings,
} from "@t3tools/contracts";
import {
  GENERAL_AGENT_ROLE_ID,
  resolveAgentRoles,
  type AgentRole,
} from "@t3tools/shared/agentRoles";
import * as Effect from "effect/Effect";

/** How much a runtime mode allows, narrowest first. */
export function runtimeModeRank(mode: RuntimeMode): number {
  switch (mode) {
    case "approval-required":
      return 0;
    case "auto-accept-edits":
      return 1;
    case "auto":
      return 2;
    case "full-access":
      return 3;
  }
}

/** How much an interaction mode allows: plan, then default. */
export function interactionModeRank(mode: ProviderInteractionMode): number {
  return mode === "plan" ? 0 : 1;
}

/**
 * The mode a child runs at: the one asked for, never broader than its parent's.
 * An inherited mode the target provider does not offer steps down to the
 * broadest one it does; an explicitly requested one is refused instead.
 */
export function resolveRuntimeMode(
  parentMode: RuntimeMode,
  requested: OrchestratorMcpRuntimeMode | undefined,
  target?: {
    readonly modelSelection: ModelSelection;
    readonly supportedRuntimeModes: ReadonlyArray<RuntimeMode> | undefined;
  },
): Effect.Effect<RuntimeMode, OrchestratorMcpFailure> {
  const inherited = requested === undefined || requested === "inherit";
  const resolved = inherited ? parentMode : requested;
  if (runtimeModeRank(resolved) > runtimeModeRank(parentMode)) {
    return Effect.fail(
      new OrchestratorMcpFailure({
        code: "runtime_mode_escalation_denied",
        message: `Child runtime mode ${resolved} is broader than parent mode ${parentMode}.`,
      }),
    );
  }
  const supported = target?.supportedRuntimeModes;
  if (supported === undefined || supported.length === 0 || supported.includes(resolved)) {
    return Effect.succeed(resolved);
  }
  if (!inherited) {
    return Effect.fail(
      new OrchestratorMcpFailure({
        code: "invalid_request",
        message: `Provider ${target?.modelSelection.instanceId} does not offer runtime mode ${resolved}, so it would run as approval-required. Use one of: ${supported.join(", ")}.`,
      }),
    );
  }
  return Effect.succeed(
    supported
      .filter((mode) => runtimeModeRank(mode) <= runtimeModeRank(resolved))
      .toSorted((left, right) => runtimeModeRank(right) - runtimeModeRank(left))[0] ??
      "approval-required",
  );
}

/** The same, for interaction modes. */
export function resolveInteractionMode(
  parentMode: ProviderInteractionMode,
  requested: OrchestratorMcpInteractionMode | undefined,
): Effect.Effect<ProviderInteractionMode, OrchestratorMcpFailure> {
  const resolved = requested === undefined || requested === "inherit" ? parentMode : requested;
  return interactionModeRank(resolved) > interactionModeRank(parentMode)
    ? Effect.fail(
        new OrchestratorMcpFailure({
          code: "interaction_mode_escalation_denied",
          message: `Child interaction mode ${resolved} is broader than parent mode ${parentMode}.`,
        }),
      )
    : Effect.succeed(resolved);
}

/** The role the caller asked for, from the ones the user has on; undefined for none. */
export function resolveTaskRole(
  settings: Pick<ServerSettings, "agentRoles">,
  requested: OrchestratorMcpDelegateTaskInput["role"],
): Effect.Effect<AgentRole | undefined, OrchestratorMcpFailure> {
  const id = requested?.toLowerCase();
  if (id === undefined || id === GENERAL_AGENT_ROLE_ID) return Effect.undefined;
  const offered = resolveAgentRoles(settings.agentRoles).filter((role) => role.enabled);
  const role =
    offered.find((candidate) => candidate.id === id) ??
    offered.find((candidate) => candidate.name.toLowerCase() === id);
  return role === undefined
    ? Effect.fail(
        new OrchestratorMcpFailure({
          code: "invalid_request",
          message: `The user has no role "${requested}" switched on. Use one of: ${[...offered.map((candidate) => candidate.id), GENERAL_AGENT_ROLE_ID].join(", ")}.`,
        }),
      )
    : Effect.succeed(role);
}

/** Adds the role's own model, unless the caller named a provider or model. */
export function targetForRole(
  target: OrchestratorMcpTarget | undefined,
  role: AgentRole | undefined,
): OrchestratorMcpTarget | undefined {
  const selection = role?.modelSelection;
  if (
    selection == null ||
    target?.providerInstanceId !== undefined ||
    target?.driverKind !== undefined ||
    target?.model !== undefined
  ) {
    return target;
  }
  const options = target?.options ?? selection.options;
  return {
    ...target,
    providerInstanceId: selection.instanceId,
    model: selection.model,
    ...(options === undefined ? {} : { options }),
  };
}
