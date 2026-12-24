import {
  MAX_AGENT_ROLES,
  type ModelSelection,
  OrchestratorMcpFailure,
  type ProviderInstanceId,
  type ServerProvider,
} from "@t3tools/contracts";
import {
  type AgentRole,
  agentRoleSettingsWith,
  newAgentRoleId,
  resolveAgentRoles,
} from "@t3tools/shared/agentRoles";
import * as Effect from "effect/Effect";
import * as ThreadCommandExecutor from "../../../orchestration-v2/ThreadCommandExecutor.ts";
import * as ProviderRegistry from "../../../provider/ProviderRegistry.ts";
import * as Settings from "../../../serverSettings.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import {
  advertisedModel,
  providerConstraints,
  requireAdvertisedModel,
} from "../../OrchestratorMcpService.ts";
import { unavailable } from "../../threadAccess.ts";
import { AgentRoleToolkit } from "./tools.ts";

const INHERIT_MODEL = "inherit";
/** Below this a new role is a label: too short to hold a method, a standard and a report format. */
const MIN_NEW_INSTRUCTIONS_LENGTH = 600;

const NEW_ROLE_GUIDE = `A new role needs \`instructions\` of at least ${MIN_NEW_INSTRUCTIONS_LENGTH} characters that make it a real job. Research how specialists do this job today, in the official docs and standards, this project and the web, then write:
- what it is responsible for, and what it leaves to others
- its method, step by step, with the tools and checks it uses
- the standards, specs and sources it follows, by name or link
- how it weighs correctness, efficiency and long-term upkeep
- the mistakes this job is known for, and how it avoids them
- what its report contains
Keep the user's own wording word for word where they gave it.`;

const refuse = (message: string) =>
  Effect.fail(new OrchestratorMcpFailure({ code: "invalid_request", message }));

const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

const findRole = (roles: ReadonlyArray<AgentRole>, wanted: string) =>
  roles.find((role) => role.id === wanted) ?? roles.find((role) => sameName(role.name, wanted));

/** Which provider a bare model name means: the role's, then the caller's, then the only one left. */
function providerForModel(
  usable: ReadonlyArray<ServerProvider>,
  model: string,
  preferred: ReadonlyArray<ProviderInstanceId | undefined>,
) {
  const offering = usable.filter((provider) => advertisedModel(provider, model) !== undefined);
  return (
    preferred
      .map((id) => offering.find((provider) => provider.instanceId === id))
      .find((provider) => provider !== undefined) ??
    (offering.length === 1 ? offering[0] : undefined)
  );
}

const selectModel = Effect.fn("AgentRoleTool.selectModel")(function* (input: {
  readonly current: ModelSelection | null;
  readonly callerInstanceId: ProviderInstanceId | undefined;
  readonly providerInstanceId: ProviderInstanceId | undefined;
  readonly model: string | undefined;
}) {
  if (input.model === INHERIT_MODEL) return null;
  if (input.model === undefined && input.providerInstanceId === undefined) return input.current;
  if (input.model === undefined) return yield* refuse("`providerInstanceId` needs a `model`.");

  const registry = yield* ProviderRegistry.ProviderRegistry;
  const providers = yield* registry.getProviders;
  const usable = providers.filter((provider) => providerConstraints(provider, true).length === 0);
  const usableIds = usable.map((provider) => provider.instanceId).join(", ") || "none";
  const provider =
    input.providerInstanceId === undefined
      ? providerForModel(usable, input.model, [input.current?.instanceId, input.callerInstanceId])
      : providers.find((candidate) => candidate.instanceId === input.providerInstanceId);
  if (provider === undefined) {
    return yield* refuse(
      input.providerInstanceId === undefined
        ? `Name the \`providerInstanceId\` for model ${input.model}. Ready to run: ${usableIds}.`
        : `There is no provider ${input.providerInstanceId}. Ready to run: ${usableIds}.`,
    );
  }
  const constraints = providerConstraints(provider, true);
  if (constraints.length > 0) {
    return yield* new OrchestratorMcpFailure({
      code: "provider_unavailable",
      message: `Provider ${provider.instanceId} cannot run a role: ${constraints.join(" ")}`,
    });
  }
  yield* requireAdvertisedModel(provider, input.model);
  const model = advertisedModel(provider, input.model)?.slug ?? input.model;
  // The options belong to the model they were chosen for.
  return input.current?.instanceId === provider.instanceId && input.current.model === model
    ? input.current
    : { instanceId: provider.instanceId, model };
});

export const layer = McpToolAccess.toLayer(AgentRoleToolkit, {
  t3_agent_role_save: McpToolAccess.writesEnvironment((params, check) =>
    Effect.gen(function* () {
      const scope = yield* McpInvocationContext.McpInvocationContext;
      const executor = yield* ThreadCommandExecutor.ThreadCommandExecutor;
      const settings = yield* Settings.ServerSettingsService;
      const save = Effect.gen(function* () {
        // The turn may have ended, or the thread's modes changed, while this waited for the lock.
        yield* check;
        const { agentRoles } = yield* settings.getSettings.pipe(Effect.mapError(unavailable));
        const roles = resolveAgentRoles(agentRoles);
        const { role: wanted, providerInstanceId, model, ...changes } = params;
        const existing = wanted === undefined ? undefined : findRole(roles, wanted);
        if (wanted !== undefined && existing === undefined) {
          return yield* refuse(
            `There is no role "${wanted}". Roles: ${roles.map(({ id }) => id).join(", ")}. Leave out \`role\` to create one.`,
          );
        }
        const namesake =
          changes.name === undefined
            ? undefined
            : roles.find((role) => role.id !== existing?.id && sameName(role.name, changes.name!));
        if (namesake !== undefined) {
          return yield* refuse(
            `A role named "${namesake.name}" exists. Pass \`role: "${namesake.id}"\` to change it, or pick another name.`,
          );
        }
        let base = existing;
        if (base === undefined) {
          if (changes.name === undefined || changes.mission === undefined) {
            return yield* refuse(`A new role needs \`name\` and \`mission\`. ${NEW_ROLE_GUIDE}`);
          }
          if ((changes.instructions?.length ?? 0) < MIN_NEW_INSTRUCTIONS_LENGTH) {
            return yield* refuse(NEW_ROLE_GUIDE);
          }
          if (agentRoles.length >= MAX_AGENT_ROLES) {
            return yield* refuse(
              `There can be ${MAX_AGENT_ROLES} roles at most. Ask the user to remove one in Settings.`,
            );
          }
          base = {
            id: newAgentRoleId(
              changes.name,
              agentRoles.map(({ id }) => id),
            ),
            builtIn: false,
            enabled: true,
            name: changes.name,
            icon: "bot",
            tone: "slate",
            mission: "",
            instructions: "",
            modelSelection: null,
          };
        }
        const role: AgentRole = {
          ...base,
          ...changes,
          modelSelection: yield* selectModel({
            current: base.modelSelection,
            callerInstanceId: scope.thread?.providerInstanceId,
            providerInstanceId,
            model,
          }),
        };
        const next = agentRoleSettingsWith(agentRoles, role);
        if (Object.keys(params).some((key) => key !== "role")) {
          yield* settings.updateSettings({ agentRoles: next }).pipe(Effect.mapError(unavailable));
        }
        return {
          id: role.id,
          name: role.name,
          mission: role.mission,
          instructions: role.instructions,
          enabled: role.enabled,
          ...(role.modelSelection === null
            ? {}
            : {
                providerInstanceId: role.modelSelection.instanceId,
                model: role.modelSelection.model,
              }),
        };
      });
      return yield* scope.thread === undefined
        ? save
        : executor.withLock(scope.thread.threadId, save);
    }),
  ),
});
