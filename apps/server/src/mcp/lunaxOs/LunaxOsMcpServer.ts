import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as HostProcess from "@t3tools/shared/HostProcess";

import * as ServerConfig from "../../config.ts";
import * as ProcessRunner from "../../processRunner.ts";
import {
  LunaxApprovalBroker,
  summarizeApprovalArgs,
  type LunaxApprovalBrokerShape,
} from "./LunaxApprovalBroker.ts";
import {
  evaluateLunaxOsPermission,
  getEnabledScopes,
  makeLunaxOsPolicyStore,
  type LunaxOsAuditOutcome,
  type LunaxOsAuditQueryResult,
  type LunaxOsPermissionScope,
  type LunaxOsPolicy,
  type LunaxOsPolicyError,
  type LunaxOsPolicyPatch,
  type LunaxOsScopeMode,
  type LunaxOsStoragePaths,
} from "./LunaxOsPolicy.ts";
import {
  LUNAX_OS_TOOL_DESCRIPTORS,
  LUNAX_OS_TOOL_MAP,
  LunaxOsCommandError,
  defaultSystemMetricsProvider,
  executeLunaxOsTool,
  makeProcessRunnerAdapter,
  resolveLunaxOsBinaryPath,
  type LunaxOsCommandRunner,
  type LunaxOsSystemMetricsProvider,
  type LunaxOsToolDescriptor,
} from "./LunaxOsTools.ts";

export interface LunaxOsMcpToolInfo extends LunaxOsToolDescriptor {
  readonly policyMode: LunaxOsScopeMode;
  readonly enabled: boolean;
  readonly requiresApproval: boolean;
}

export interface LunaxOsListToolsResult {
  readonly tools: ReadonlyArray<LunaxOsMcpToolInfo>;
  readonly policy: LunaxOsPolicy;
  readonly enabledScopes: ReadonlyArray<LunaxOsPermissionScope>;
}

export interface LunaxOsToolCallOptions {
  /**
   * Legacy client-asserted approval. Ignored unless the server was built with
   * `allowUnverifiedApprovedFlag: true` (tests/mocks only).
   */
  readonly approved?: boolean | undefined;
  /** Broker-issued HMAC ticket bound to (tool, args, threadId). Single use. */
  readonly approvalToken?: string | undefined;
  /** Thread the ticket was issued for; must match the ticket binding. */
  readonly threadId?: string | null | undefined;
  readonly caller?: string | undefined;
}

export interface LunaxOsMcpTextContent {
  readonly type: "text";
  readonly text: string;
}

export interface LunaxOsMcpToolCallResult {
  readonly ok: boolean;
  readonly tool: string;
  readonly scope: LunaxOsPermissionScope | null;
  readonly decision: "allow" | "deny";
  readonly reason: string;
  readonly outcome: LunaxOsAuditOutcome;
  readonly durationMs: number;
  readonly isError: boolean;
  readonly content: ReadonlyArray<LunaxOsMcpTextContent>;
  readonly structuredContent?: unknown;
  readonly error?: {
    readonly code: string;
    readonly message: string;
  };
  readonly auditId: string | null;
}

export interface LunaxOsMcpServerOptions {
  readonly baseDir?: string | undefined;
  readonly policyPath?: string | undefined;
  readonly auditPath?: string | undefined;
  readonly artifactDir?: string | undefined;
  readonly platform?: NodeJS.Platform | undefined;
  readonly runner?: LunaxOsCommandRunner | undefined;
  readonly metricsProvider?: LunaxOsSystemMetricsProvider | undefined;
  readonly nativeBinaryPath?: string | null | undefined;
  /**
   * Trust a raw `approved: true` call option. Defaults to `false`: approval-gated scopes then
   * require a ticket verified by `LunaxApprovalBroker`. Enable only for tests/mocks.
   */
  readonly allowUnverifiedApprovedFlag?: boolean | undefined;
  /** Explicit broker; otherwise an optional `LunaxApprovalBroker` from context is used. */
  readonly approvalBroker?: LunaxApprovalBrokerShape | undefined;
}

export interface LunaxOsMcpServerShape {
  readonly paths: LunaxOsStoragePaths;
  readonly listTools: Effect.Effect<LunaxOsListToolsResult, LunaxOsPolicyError>;
  readonly callTool: (
    name: string,
    args?: Record<string, unknown>,
    options?: LunaxOsToolCallOptions,
  ) => Effect.Effect<LunaxOsMcpToolCallResult>;
  readonly getPolicy: Effect.Effect<LunaxOsPolicy, LunaxOsPolicyError>;
  readonly updatePolicy: (
    patch: LunaxOsPolicyPatch,
  ) => Effect.Effect<LunaxOsPolicy, LunaxOsPolicyError>;
  readonly getAudit: (limit?: number) => Effect.Effect<LunaxOsAuditQueryResult, LunaxOsPolicyError>;
}

// Must match Effect's deterministicKeys rule (`<pkg>/<path>`) for server package `t3`.
export class LunaxOsMcpServer extends Context.Service<LunaxOsMcpServer, LunaxOsMcpServerShape>()(
  "t3/mcp/lunaxOs/LunaxOsMcpServer",
) {}

const encodeUnknownJson = Schema.encodeUnknownExit(Schema.fromJsonString(Schema.Unknown));

function serializeMcpText(payload: unknown): string {
  const encoded = encodeUnknownJson(payload);
  return Exit.isSuccess(encoded) ? encoded.value : String(payload);
}

const makeLunaxOsMcpServer = Effect.fn("lunaxOs.mcp.make")(function* (
  options: LunaxOsMcpServerOptions = {},
) {
  const path = yield* Path.Path;
  const fsContext = yield* Effect.context<FileSystem.FileSystem | Path.Path>();
  const serverConfigOption = yield* Effect.serviceOption(ServerConfig.ServerConfig);
  const processRunnerOption = yield* Effect.serviceOption(ProcessRunner.ProcessRunner);
  const hostPlatform = yield* HostProcess.Platform;
  const brokerOption = yield* Effect.serviceOption(LunaxApprovalBroker);
  const approvalBroker: LunaxApprovalBrokerShape | undefined =
    options.approvalBroker ?? (Option.isSome(brokerOption) ? brokerOption.value : undefined);
  const allowUnverifiedApprovedFlag = options.allowUnverifiedApprovedFlag === true;

  const baseDir =
    options.baseDir ??
    (Option.isSome(serverConfigOption) ? serverConfigOption.value.baseDir : undefined);
  const store = yield* makeLunaxOsPolicyStore({
    baseDir,
    policyPath: options.policyPath,
    auditPath: options.auditPath,
  });

  const artifactDir =
    options.artifactDir ??
    (Option.isSome(serverConfigOption)
      ? path.join(serverConfigOption.value.stateDir, "os-mcp-artifacts")
      : path.join(store.paths.baseDir, "os-mcp-artifacts"));

  const runner: LunaxOsCommandRunner =
    options.runner ??
    (Option.isSome(processRunnerOption)
      ? makeProcessRunnerAdapter(processRunnerOption.value)
      : {
          run: (request) =>
            Effect.fail(
              new LunaxOsCommandError({
                command: request.command,
                detail: "No OS command runner configured.",
                timedOut: false,
              }),
            ),
        });

  const platform: NodeJS.Platform = options.platform ?? hostPlatform;
  const metricsProvider = options.metricsProvider ?? defaultSystemMetricsProvider;
  const cwd = Option.isSome(serverConfigOption)
    ? serverConfigOption.value.cwd
    : yield* HostProcess.WorkingDirectory;
  const resourceMonitorPath = Option.isSome(serverConfigOption)
    ? serverConfigOption.value.resourceMonitorPath
    : undefined;
  const nativeBinaryPath: string | null =
    options.nativeBinaryPath === null
      ? null
      : typeof options.nativeBinaryPath === "string" && options.nativeBinaryPath.trim().length > 0
        ? options.nativeBinaryPath.trim()
        : platform === "win32"
          ? ((yield* resolveLunaxOsBinaryPath(cwd, undefined, resourceMonitorPath)) ?? null)
          : null;
  let artifactSequence = 0;

  const listTools: Effect.Effect<LunaxOsListToolsResult, LunaxOsPolicyError> = store.getPolicy.pipe(
    Effect.map((policy) => ({
      tools: LUNAX_OS_TOOL_DESCRIPTORS.map((descriptor): LunaxOsMcpToolInfo => {
        const policyMode = policy.scopes[descriptor.scope];
        return {
          ...descriptor,
          policyMode,
          enabled: policyMode === "allow",
          requiresApproval: policyMode === "approval",
        };
      }),
      policy,
      enabledScopes: getEnabledScopes(policy),
    })),
  );

  const recordAuditBestEffort = Effect.fn("lunaxOs.mcp.recordAudit")(function* (input: {
    readonly tool: string;
    readonly scope: LunaxOsPermissionScope | null;
    readonly args: Record<string, unknown> | undefined;
    readonly decision: "allow" | "deny";
    readonly reason: string;
    readonly durationMs: number;
    readonly outcome: LunaxOsAuditOutcome;
    readonly error?: string | undefined;
    readonly caller?: string | undefined;
  }) {
    const entry = yield* store.appendAudit(input).pipe(Effect.option);
    return Option.isSome(entry) ? entry.value.id : null;
  });

  const callTool = Effect.fn("lunaxOs.mcp.callTool")(function* (
    name: string,
    args?: Record<string, unknown>,
    callOptions?: LunaxOsToolCallOptions,
  ) {
    const startedAt = yield* Clock.currentTimeMillis;
    const normalizedArgs: Record<string, unknown> =
      args && typeof args === "object" && !Array.isArray(args) ? args : {};
    const descriptor = LUNAX_OS_TOOL_MAP.get(name);

    if (!descriptor) {
      const durationMs = (yield* Clock.currentTimeMillis) - startedAt;
      const message = `Unknown Lunax OS MCP tool: '${name}'.`;
      const auditId = yield* recordAuditBestEffort({
        tool: name,
        scope: null,
        args: normalizedArgs,
        decision: "deny",
        reason: "unknown_tool",
        durationMs,
        outcome: "denied",
        error: message,
        caller: callOptions?.caller,
      });
      return {
        ok: false,
        tool: name,
        scope: null,
        decision: "deny",
        reason: "unknown_tool",
        outcome: "denied",
        durationMs,
        isError: true,
        content: [{ type: "text", text: message }],
        error: { code: "unknown_tool", message },
        auditId,
      } satisfies LunaxOsMcpToolCallResult;
    }

    const policyResult = yield* store.getPolicy.pipe(Effect.result);
    if (policyResult._tag === "Failure") {
      const durationMs = (yield* Clock.currentTimeMillis) - startedAt;
      const message = policyResult.failure.message;
      const auditId = yield* recordAuditBestEffort({
        tool: descriptor.name,
        scope: descriptor.scope,
        args: normalizedArgs,
        decision: "deny",
        reason: "policy_error",
        durationMs,
        outcome: "error",
        error: message,
        caller: callOptions?.caller,
      });
      return {
        ok: false,
        tool: descriptor.name,
        scope: descriptor.scope,
        decision: "deny",
        reason: "policy_error",
        outcome: "error",
        durationMs,
        isError: true,
        content: [{ type: "text", text: message }],
        error: { code: "policy_error", message },
        auditId,
      } satisfies LunaxOsMcpToolCallResult;
    }

    const policy = policyResult.success;
    let approved = false;
    let tokenRejected = false;
    if (policy.scopes[descriptor.scope] === "approval") {
      const token = callOptions?.approvalToken?.trim();
      if (token && approvalBroker) {
        approved = yield* approvalBroker.verifyTicket({
          token,
          tool: descriptor.name,
          argsSummary: summarizeApprovalArgs(descriptor.name, normalizedArgs),
          threadId: callOptions?.threadId,
        });
        tokenRejected = !approved;
      } else if (token) {
        tokenRejected = true;
      } else if (allowUnverifiedApprovedFlag && callOptions?.approved === true) {
        approved = true;
      }
    }
    const baseEvaluation = evaluateLunaxOsPermission(policy, descriptor.scope, { approved });
    const evaluation: typeof baseEvaluation =
      tokenRejected && baseEvaluation.decision === "deny"
        ? { ...baseEvaluation, reason: "approval_token_invalid" }
        : baseEvaluation;

    if (evaluation.decision === "deny") {
      const durationMs = (yield* Clock.currentTimeMillis) - startedAt;
      const message =
        evaluation.reason === "approval_required"
          ? `Permission scope '${descriptor.scope}' requires a verified approval ticket before invoking '${descriptor.name}'.`
          : evaluation.reason === "approval_token_invalid"
            ? `Approval ticket for '${descriptor.name}' is invalid, expired, already used, or bound to different arguments.`
            : `Permission scope '${descriptor.scope}' is denied by policy for '${descriptor.name}'.`;
      const auditId = yield* recordAuditBestEffort({
        tool: descriptor.name,
        scope: descriptor.scope,
        args: normalizedArgs,
        decision: "deny",
        reason: evaluation.reason,
        durationMs,
        outcome: "denied",
        error: message,
        caller: callOptions?.caller,
      });
      return {
        ok: false,
        tool: descriptor.name,
        scope: descriptor.scope,
        decision: "deny",
        reason: evaluation.reason,
        outcome: "denied",
        durationMs,
        isError: true,
        content: [{ type: "text", text: message }],
        error: { code: evaluation.reason, message },
        auditId,
      } satisfies LunaxOsMcpToolCallResult;
    }

    const execResult = yield* executeLunaxOsTool(
      {
        runner,
        platform,
        metricsProvider,
        artifactDir,
        maxClipboardChars: policy.maxClipboardChars,
        defaultTimeoutMs: policy.defaultTimeoutMs,
        nativeBinaryPath,
        nextSequence: () => {
          artifactSequence += 1;
          return artifactSequence;
        },
      },
      descriptor.name,
      normalizedArgs,
    ).pipe(Effect.provide(fsContext), Effect.result);

    const durationMs = (yield* Clock.currentTimeMillis) - startedAt;

    if (execResult._tag === "Failure") {
      const err = execResult.failure;
      const outcome: LunaxOsAuditOutcome = err.code === "timeout" ? "timeout" : "error";
      const auditId = yield* recordAuditBestEffort({
        tool: descriptor.name,
        scope: descriptor.scope,
        args: normalizedArgs,
        decision: "allow",
        reason: evaluation.reason,
        durationMs,
        outcome,
        error: err.detail,
        caller: callOptions?.caller,
      });
      return {
        ok: false,
        tool: descriptor.name,
        scope: descriptor.scope,
        decision: "allow",
        reason: evaluation.reason,
        outcome,
        durationMs,
        isError: true,
        content: [{ type: "text", text: err.detail }],
        error: { code: err.code, message: err.detail },
        auditId,
      } satisfies LunaxOsMcpToolCallResult;
    }

    const data = execResult.success;
    const auditId = yield* recordAuditBestEffort({
      tool: descriptor.name,
      scope: descriptor.scope,
      args: normalizedArgs,
      decision: "allow",
      reason: evaluation.reason,
      durationMs,
      outcome: "ok",
      caller: callOptions?.caller,
    });

    return {
      ok: true,
      tool: descriptor.name,
      scope: descriptor.scope,
      decision: "allow",
      reason: evaluation.reason,
      outcome: "ok",
      durationMs,
      isError: false,
      content: [{ type: "text", text: serializeMcpText(data) }],
      structuredContent: data,
      auditId,
    } satisfies LunaxOsMcpToolCallResult;
  });

  return LunaxOsMcpServer.of({
    paths: store.paths,
    listTools,
    callTool,
    getPolicy: store.getPolicy,
    updatePolicy: store.updatePolicy,
    getAudit: store.readAudit,
  });
});

export const layerWithOptions = (options: LunaxOsMcpServerOptions = {}) =>
  Layer.effect(LunaxOsMcpServer, makeLunaxOsMcpServer(options));

export const layer = layerWithOptions().pipe(Layer.provide(ProcessRunner.layer));
