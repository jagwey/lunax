import { expect, it } from "@effect/vitest";
import {
  type AgentRoleSetting,
  EnvironmentId,
  ProviderInstanceId,
  type ServerProvider,
  ThreadId,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";

import * as ThreadCommandExecutor from "../../../orchestration-v2/ThreadCommandExecutor.ts";
import * as ThreadManagement from "../../../orchestration-v2/ThreadManagementService.ts";
import * as ProviderRegistry from "../../../provider/ProviderRegistry.ts";
import * as ServerSettings from "../../../serverSettings.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { liveThreadShell } from "../../McpToolAccess.testkit.ts";
import * as AgentRoleHandlers from "./handlers.ts";
import { AgentRoleToolkit } from "./tools.ts";

const threadId = ThreadId.make("thread:role");
const codex = ProviderInstanceId.make("codex");
const claude = ProviderInstanceId.make("claudeAgent");
const METHOD = "Read the official licence texts and compare them. ".repeat(14).trim();
const LICENCE = {
  name: "Licence checker",
  mission: "Checks the licence of every new dependency.",
  instructions: METHOD,
};

const provider = (
  instanceId: ProviderInstanceId,
  models: ReadonlyArray<{ slug: string; aliases?: ReadonlyArray<string> }>,
  overrides: Partial<ServerProvider> = {},
) =>
  ({
    instanceId,
    driver: instanceId,
    enabled: true,
    installed: true,
    status: "ready",
    auth: { status: "authenticated" },
    models: models.map((model) => ({ name: model.slug, isCustom: false, ...model })),
    ...overrides,
  }) as unknown as ServerProvider;

const PROVIDERS = [
  provider(codex, [{ slug: "gpt-5", aliases: ["five"] }, { slug: "shared" }]),
  provider(claude, [{ slug: "opus" }, { slug: "shared" }]),
  provider(ProviderInstanceId.make("grok"), [{ slug: "grok-4" }], {
    auth: { status: "unauthenticated" },
  }),
];

type SaveParams = (typeof AgentRoleToolkit.tools.t3_agent_role_save.parametersSchema)["Type"];

const harness = Effect.gen(function* () {
  const settings = yield* ServerSettings.ServerSettingsService;
  const toolkit = yield* AgentRoleToolkit;
  return {
    save: (params: SaveParams) =>
      toolkit.handle("t3_agent_role_save", params).pipe(
        Stream.unwrap,
        Stream.runCollect,
        Effect.map((parts) => parts.at(-1)?.result),
      ),
    saved: settings.getSettings.pipe(Effect.map((current) => current.agentRoles)),
  };
});

const withRoles = <A, E, R>(
  agentRoles: ReadonlyArray<AgentRoleSetting>,
  test: (tools: Effect.Success<typeof harness>) => Effect.Effect<A, E, R>,
) =>
  harness.pipe(
    Effect.flatMap(test),
    Effect.provide(
      McpToolAccess.HandlersLayer.layer(AgentRoleHandlers.layer).pipe(
        Layer.provideMerge(
          Layer.mergeAll(
            ThreadCommandExecutor.layer,
            ServerSettings.layerTest({ agentRoles }),
            Layer.mock(ProviderRegistry.ProviderRegistry)({
              getProviders: Effect.succeed(PROVIDERS),
            }),
            Layer.mock(ThreadManagement.ThreadManagementService)({
              getThreadShell: () => Effect.succeed(liveThreadShell(threadId)),
            }),
            Layer.succeed(McpInvocationContext.McpInvocationContext, {
              environmentId: EnvironmentId.make("environment:role"),
              requestNamespace: "provider:role",
              thread: { threadId, providerSessionId: "provider:role", providerInstanceId: codex },
              client: undefined,
              capabilities: new Set(["orchestration" as const]),
              issuedAt: 0,
            }),
          ),
        ),
      ),
    ),
  );

it.effect("creates a role on the bot the user named and saves it", () =>
  withRoles([], ({ save, saved }) =>
    Effect.gen(function* () {
      expect(yield* save({ ...LICENCE, icon: "book", model: "five" })).toEqual({
        ...LICENCE,
        id: "licence-checker",
        enabled: true,
        providerInstanceId: codex,
        model: "gpt-5",
      });
      expect(yield* saved).toEqual([
        {
          ...LICENCE,
          id: "licence-checker",
          icon: "book",
          tone: "slate",
          modelSelection: { instanceId: codex, model: "gpt-5" },
        },
      ]);
    }),
  ),
);

it.effect("refuses a role that is only a label and says what a real one needs", () =>
  withRoles([], ({ save, saved }) =>
    Effect.gen(function* () {
      expect(yield* save({ ...LICENCE, instructions: "Check licences." })).toMatchObject({
        code: "invalid_request",
        message: expect.stringContaining("Research how specialists do this job"),
      });
      expect(yield* save({ name: "Licence checker" })).toMatchObject({ code: "invalid_request" });
      expect(yield* saved).toEqual([]);
    }),
  ),
);

it.effect("changes only the named parts of a role, by id or by name", () => {
  const own: AgentRoleSetting = {
    id: "licence",
    ...LICENCE,
    modelSelection: {
      instanceId: codex,
      model: "gpt-5",
      options: [{ id: "effort", value: "high" }],
    },
  };
  return withRoles([own], ({ save, saved }) =>
    Effect.gen(function* () {
      // With only `role` it reads, so the agent can build on what is there.
      expect(yield* save({ role: "licence" })).toMatchObject({ instructions: METHOD });
      expect(yield* saved).toEqual([own]);

      yield* save({ role: "licence checker", mission: "Before a release.", model: "gpt-5" });
      expect(yield* saved).toMatchObject([
        { ...own, mission: "Before a release.", modelSelection: own.modelSelection },
      ]);
      expect(yield* save({ role: "licence", model: "inherit" })).not.toHaveProperty("model");

      yield* save({ role: "Reviewer", providerInstanceId: claude, model: "opus" });
      expect((yield* saved).at(-1)).toEqual({
        id: "review",
        modelSelection: { instanceId: claude, model: "opus" },
      });
    }),
  );
});

it.effect("keeps the caller's bot for a model that several offer", () =>
  withRoles([], ({ save }) =>
    Effect.gen(function* () {
      expect(yield* save({ role: "docs", model: "shared" })).toMatchObject({
        providerInstanceId: codex,
      });
    }),
  ),
);

it.effect("saves nothing for a bot that cannot run, an unknown role or a taken name", () =>
  withRoles([], ({ save, saved }) =>
    Effect.gen(function* () {
      const grok = ProviderInstanceId.make("grok");
      expect(
        yield* save({ role: "docs", providerInstanceId: grok, model: "grok-4" }),
      ).toMatchObject({ code: "provider_unavailable" });
      expect(yield* save({ role: "docs", providerInstanceId: codex, model: "opus" })).toMatchObject(
        { code: "model_unavailable" },
      );
      expect(yield* save({ role: "docs", model: "grok-4" })).toMatchObject({
        message: expect.stringContaining("Ready to run: codex, claudeAgent"),
      });
      expect(yield* save({ role: "docs", providerInstanceId: codex })).toMatchObject({
        code: "invalid_request",
      });
      expect(yield* save({ role: "lawyer", enabled: false })).toMatchObject({
        message: expect.stringContaining('There is no role "lawyer"'),
      });
      expect(yield* save({ ...LICENCE, name: "reviewer" })).toMatchObject({
        message: expect.stringContaining('role: "review"'),
      });
      expect(yield* saved).toEqual([]);
    }),
  ),
);
