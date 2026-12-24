import {
  AgentRoleIcon,
  AgentRoleId,
  AgentRoleSetting,
  OrchestratorMcpFailure,
  ProviderInstanceId,
} from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { Tool, Toolkit } from "effect/ai";
import * as ThreadCommandExecutor from "../../../orchestration-v2/ThreadCommandExecutor.ts";
import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";
import * as ProviderRegistry from "../../../provider/ProviderRegistry.ts";
import * as Settings from "../../../serverSettings.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";

const AgentRoleSaveTool = Tool.make("t3_agent_role_save", {
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies: [
    McpInvocationContext.McpInvocationContext,
    ThreadManagementService.ThreadManagementService,
    Settings.ServerSettingsService,
    ProviderRegistry.ProviderRegistry,
    ThreadCommandExecutor.ThreadCommandExecutor,
  ],
  description:
    "When the user asks: create a `delegate_task` role (a bot), or read or change `role`. Research the job first: official docs, project, web.",
  parameters: Schema.Struct({
    role: Schema.optionalKey(Schema.String),
    name: AgentRoleSetting.fields.name,
    mission: AgentRoleSetting.fields.mission,
    instructions: AgentRoleSetting.fields.instructions,
    icon: Schema.optionalKey(AgentRoleIcon),
    enabled: Schema.optionalKey(Schema.Boolean),
    providerInstanceId: Schema.optionalKey(ProviderInstanceId),
    model: Schema.optionalKey(
      Schema.String.annotate({ description: "`inherit` follows the caller." }),
    ),
  }),
  success: Schema.Struct({
    id: AgentRoleId,
    name: Schema.String,
    mission: Schema.String,
    instructions: Schema.String,
    enabled: Schema.Boolean,
    providerInstanceId: Schema.optionalKey(ProviderInstanceId),
    model: Schema.optionalKey(Schema.String),
  }),
}).annotate(Tool.Destructive, true);

export const AgentRoleToolkit = Toolkit.make(AgentRoleSaveTool);
