import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";

import {
  handleLunaxOsMcpHttpRequest,
  layerLunaxOsMcpRoutes,
  makeLunaxOsMcpRoutes,
} from "./LunaxOsHttpRoutes.ts";
import * as LunaxOsMcpServer from "./LunaxOsMcpServer.ts";
import type { LunaxOsAuditQueryResult, LunaxOsPolicy } from "./LunaxOsPolicy.ts";
import type {
  LunaxOsCommandRequest,
  LunaxOsCommandRunner,
  LunaxOsSystemMetricsProvider,
} from "./LunaxOsTools.ts";

const makeTestDeps = (options?: { readonly timeoutAll?: boolean }) => {
  const executedCommands: Array<LunaxOsCommandRequest> = [];
  const runner: LunaxOsCommandRunner = {
    run: (req) => {
      executedCommands.push(req);
      if (options?.timeoutAll) {
        return Effect.succeed({ stdout: "", stderr: "", exitCode: null, timedOut: true });
      }
      if (req.command === "adb") {
        return Effect.succeed({
          stdout: "List of devices attached\n\n",
          stderr: "",
          exitCode: 0,
          timedOut: false,
        });
      }
      const script = req.args.join(" ");
      if (script.includes("Win32_Battery")) {
        return Effect.succeed({
          stdout: JSON.stringify({
            present: false,
            percent: null,
            charging: null,
            status: "not_present",
          }),
          stderr: "",
          exitCode: 0,
          timedOut: false,
        });
      }
      return Effect.succeed({ stdout: "", stderr: "", exitCode: 0, timedOut: false });
    },
  };

  const metricsProvider: LunaxOsSystemMetricsProvider = {
    read: () =>
      Effect.succeed({
        platform: "win32",
        arch: "x64",
        hostname: "LUNAX-TEST-PC",
        uptimeSeconds: 3600,
        cpuCount: 8,
        cpuModel: "Test CPU",
        cpuUsagePercent: 12.3,
        memoryTotalBytes: 16 * 1024 * 1024 * 1024,
        memoryFreeBytes: 8 * 1024 * 1024 * 1024,
        memoryUsedBytes: 8 * 1024 * 1024 * 1024,
        memoryUsedPercent: 50,
      }),
  };

  return { executedCommands, runner, metricsProvider };
};

it.layer(NodeServices.layer)("LunaxOsHttpRoutes & LunaxOsMcpServer", (it) => {
  it.effect(
    "serves /tools, /policy, /invoke, and /audit with deny-by-default enforcement and secret redaction",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const tempDir = yield* fs.makeTempDirectoryScoped({ prefix: "lunax-os-http-" });
        const { executedCommands, runner, metricsProvider } = makeTestDeps();

        const serverLayer = LunaxOsMcpServer.layerWithOptions({
          baseDir: tempDir,
          platform: "win32",
          runner,
          metricsProvider,
        });
        const appLayer = layerLunaxOsMcpRoutes.pipe(
          Layer.provide(serverLayer),
          Layer.provide(NodeServices.layer),
        );
        const { handler, dispose } = HttpRouter.toWebHandler(appLayer, { disableLogger: true });

        try {
          // 1) GET /api/lunax/os-mcp/tools
          const toolsRes = yield* Effect.promise(() =>
            handler(new Request("http://localhost/api/lunax/os-mcp/tools")),
          );
          expect(toolsRes.status).toBe(200);
          const toolsBody = (yield* Effect.promise(() =>
            toolsRes.json(),
          )) as LunaxOsMcpServer.LunaxOsListToolsResult;
          expect(toolsBody.tools.length).toBeGreaterThanOrEqual(11);
          expect(toolsBody.enabledScopes).toEqual(["read_context", "android_bridge"]);
          expect(toolsBody.tools.find((t) => t.name === "lunax_power_control")?.policyMode).toBe(
            "deny",
          );
          expect(toolsBody.tools.find((t) => t.name === "lunax_app_launch")?.policyMode).toBe(
            "deny",
          );
          expect(toolsBody.tools.find((t) => t.name === "lunax_system_status")?.enabled).toBe(true);

          // 2) Default-allowed invocations: system status & Android graceful offline.
          const sysRes = yield* Effect.promise(() =>
            handler(
              new Request("http://localhost/api/lunax/os-mcp/invoke", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ tool: "lunax_system_status", args: {} }),
              }),
            ),
          );
          expect(sysRes.status).toBe(200);
          const sysBody = (yield* Effect.promise(() =>
            sysRes.json(),
          )) as LunaxOsMcpServer.LunaxOsMcpToolCallResult;
          expect(sysBody.ok).toBe(true);
          expect(sysBody.decision).toBe("allow");
          expect(sysBody.isError).toBe(false);
          expect(sysBody.auditId).toBeTruthy();

          const androidRes = yield* Effect.promise(() =>
            handler(
              new Request("http://localhost/api/lunax/os-mcp/invoke", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ tool: "lunax_android_status", args: {} }),
              }),
            ),
          );
          expect(androidRes.status).toBe(200);
          const androidBody = (yield* Effect.promise(() =>
            androidRes.json(),
          )) as LunaxOsMcpServer.LunaxOsMcpToolCallResult;
          expect(androidBody.ok).toBe(true);
          expect((androidBody.structuredContent as { status: string }).status).toBe("offline");

          // 3) Deny-by-default enforcement on power_control and app_launch (even with approved=true!).
          const commandsBeforeDeny = executedCommands.length;
          const powerDenyRes = yield* Effect.promise(() =>
            handler(
              new Request("http://localhost/api/lunax/os-mcp/invoke", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({
                  tool: "lunax_power_control",
                  args: { action: "sleep" },
                  approved: true,
                }),
              }),
            ),
          );
          expect(powerDenyRes.status).toBe(403);
          const powerDenyBody = (yield* Effect.promise(() =>
            powerDenyRes.json(),
          )) as LunaxOsMcpServer.LunaxOsMcpToolCallResult;
          expect(powerDenyBody.ok).toBe(false);
          expect(powerDenyBody.decision).toBe("deny");
          expect(powerDenyBody.reason).toBe("scope_denied");

          const appDenyRes = yield* Effect.promise(() =>
            handler(
              new Request("http://localhost/api/lunax/os-mcp/invoke", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({
                  tool: "lunax_app_launch",
                  args: { app: "calc.exe" },
                  approved: true,
                }),
              }),
            ),
          );
          expect(appDenyRes.status).toBe(403);
          const appDenyBody = (yield* Effect.promise(() =>
            appDenyRes.json(),
          )) as LunaxOsMcpServer.LunaxOsMcpToolCallResult;
          expect(appDenyBody.decision).toBe("deny");
          expect(appDenyBody.reason).toBe("scope_denied");
          // Neither denied tool invoked the command runner.
          expect(executedCommands.length).toBe(commandsBeforeDeny);

          // 4) Approval-gated clipboard_write: denied without approval, allowed with approved=true, ALWAYS redacted in audit.
          const secretClip = "top-secret-password-42";
          const clipDeniedRes = yield* Effect.promise(() =>
            handler(
              new Request("http://localhost/api/lunax/os-mcp/invoke", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({
                  tool: "lunax_clipboard_set",
                  args: { text: secretClip },
                }),
              }),
            ),
          );
          expect(clipDeniedRes.status).toBe(403);
          const clipDeniedBody = (yield* Effect.promise(() =>
            clipDeniedRes.json(),
          )) as LunaxOsMcpServer.LunaxOsMcpToolCallResult;
          expect(clipDeniedBody.reason).toBe("approval_required");

          const clipApprovedRes = yield* Effect.promise(() =>
            handler(
              new Request("http://localhost/api/lunax/os-mcp/invoke", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({
                  tool: "lunax_clipboard_set",
                  args: { text: secretClip },
                  approved: true,
                }),
              }),
            ),
          );
          expect(clipApprovedRes.status).toBe(200);

          // 5) PUT /api/lunax/os-mcp/policy & GET /api/lunax/os-mcp/policy
          const putPolicyRes = yield* Effect.promise(() =>
            handler(
              new Request("http://localhost/api/lunax/os-mcp/policy", {
                method: "PUT",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({
                  scopes: { window_control: "allow", media_control: "allow" },
                }),
              }),
            ),
          );
          expect(putPolicyRes.status).toBe(200);
          const putPolicyBody = (yield* Effect.promise(() => putPolicyRes.json())) as {
            policy: LunaxOsPolicy;
            enabledScopes: Array<string>;
          };
          expect(putPolicyBody.policy.scopes.window_control).toBe("allow");
          expect(putPolicyBody.enabledScopes).toContain("window_control");
          expect(putPolicyBody.enabledScopes).toContain("media_control");

          const getPolicyRes = yield* Effect.promise(() =>
            handler(new Request("http://localhost/api/lunax/os-mcp/policy")),
          );
          expect(getPolicyRes.status).toBe(200);
          const getPolicyBody = (yield* Effect.promise(() => getPolicyRes.json())) as {
            policy: LunaxOsPolicy;
            availableScopes: Array<string>;
          };
          expect(getPolicyBody.policy.scopes.window_control).toBe("allow");
          expect(getPolicyBody.availableScopes).toContain("power_control");

          // Invalid policy payload -> HTTP 400.
          const badPolicyRes = yield* Effect.promise(() =>
            handler(
              new Request("http://localhost/api/lunax/os-mcp/policy", {
                method: "PUT",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ scopes: { non_existent: "allow" } }),
              }),
            ),
          );
          expect(badPolicyRes.status).toBe(400);

          // Unknown tool -> HTTP 404.
          const unknownToolRes = yield* Effect.promise(() =>
            handler(
              new Request("http://localhost/api/lunax/os-mcp/invoke", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ tool: "lunax_does_not_exist" }),
              }),
            ),
          );
          expect(unknownToolRes.status).toBe(404);

          // 6) GET /api/lunax/os-mcp/audit?limit=4
          const auditRes = yield* Effect.promise(() =>
            handler(new Request("http://localhost/api/lunax/os-mcp/audit?limit=4")),
          );
          expect(auditRes.status).toBe(200);
          const auditBody = (yield* Effect.promise(() =>
            auditRes.json(),
          )) as LunaxOsAuditQueryResult;
          expect(auditBody.total).toBe(7);
          expect(auditBody.entries).toHaveLength(4);
          expect(auditBody.entries[0]?.tool).toBe("lunax_does_not_exist");
          expect(auditBody.entries[1]?.tool).toBe("lunax_clipboard_set");
          expect(auditBody.entries[1]?.args.text).toBe(
            `[REDACTED:clipboard len=${secretClip.length}]`,
          );
          expect(JSON.stringify(auditBody)).not.toContain(secretClip);
        } finally {
          yield* Effect.promise(() => dispose());
        }
      }),
  );

  it.effect(
    "handleLunaxOsMcpHttpRequest returns Option.none for unrelated paths and enforces HTTP methods",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const tempDir = yield* fs.makeTempDirectoryScoped({ prefix: "lunax-os-dispatch-" });
        const { runner, metricsProvider } = makeTestDeps();

        yield* Effect.gen(function* () {
          const unrelated = yield* handleLunaxOsMcpHttpRequest(
            HttpServerRequest.fromWeb(new Request("http://localhost/api/health")),
            "/api/health",
          );
          expect(Option.isNone(unrelated)).toBe(true);

          const toolsOpt = yield* handleLunaxOsMcpHttpRequest(
            HttpServerRequest.fromWeb(new Request("http://localhost/api/lunax/os-mcp/tools")),
            "/api/lunax/os-mcp/tools",
          );
          expect(Option.isSome(toolsOpt)).toBe(true);
          if (Option.isSome(toolsOpt)) {
            const webRes = HttpServerResponse.toWeb(toolsOpt.value);
            expect(webRes.status).toBe(200);
          }

          const wrongMethodOpt = yield* handleLunaxOsMcpHttpRequest(
            HttpServerRequest.fromWeb(
              new Request("http://localhost/api/lunax/os-mcp/tools", { method: "DELETE" }),
            ),
            "/api/lunax/os-mcp/tools",
          );
          expect(Option.isSome(wrongMethodOpt)).toBe(true);
          if (Option.isSome(wrongMethodOpt)) {
            expect(HttpServerResponse.toWeb(wrongMethodOpt.value).status).toBe(405);
          }

          const notFoundOpt = yield* handleLunaxOsMcpHttpRequest(
            HttpServerRequest.fromWeb(new Request("http://localhost/api/lunax/os-mcp/unknown")),
            "/api/lunax/os-mcp/unknown",
          );
          expect(Option.isSome(notFoundOpt)).toBe(true);
          if (Option.isSome(notFoundOpt)) {
            expect(HttpServerResponse.toWeb(notFoundOpt.value).status).toBe(404);
          }
        }).pipe(
          Effect.provide(
            LunaxOsMcpServer.layerWithOptions({
              baseDir: tempDir,
              platform: "win32",
              runner,
              metricsProvider,
            }),
          ),
        );
      }),
  );

  it.effect("authorizes read vs operate scopes and returns 504 on tool timeout", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const tempDir = yield* fs.makeTempDirectoryScoped({ prefix: "lunax-os-auth-" });
      const { runner, metricsProvider } = makeTestDeps({ timeoutAll: true });
      const scopes: Array<string> = [];

      const appLayer = makeLunaxOsMcpRoutes({
        authorize: (scope) =>
          Effect.sync(() => {
            scopes.push(scope);
          }),
      }).pipe(
        Layer.provide(
          LunaxOsMcpServer.layerWithOptions({
            baseDir: tempDir,
            platform: "win32",
            runner,
            metricsProvider,
          }),
        ),
        Layer.provide(NodeServices.layer),
      );
      const { handler, dispose } = HttpRouter.toWebHandler(appLayer, { disableLogger: true });

      try {
        yield* Effect.promise(() =>
          handler(new Request("http://localhost/api/lunax/os-mcp/tools")),
        );
        yield* Effect.promise(() =>
          handler(new Request("http://localhost/api/lunax/os-mcp/policy")),
        );
        yield* Effect.promise(() =>
          handler(new Request("http://localhost/api/lunax/os-mcp/audit")),
        );
        yield* Effect.promise(() =>
          handler(
            new Request("http://localhost/api/lunax/os-mcp/policy", {
              method: "PUT",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ scopes: { read_context: "allow" } }),
            }),
          ),
        );
        const timeoutRes = yield* Effect.promise(() =>
          handler(
            new Request("http://localhost/api/lunax/os-mcp/invoke", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ tool: "lunax_list_windows", args: {} }),
            }),
          ),
        );
        expect(timeoutRes.status).toBe(504);
        expect(scopes).toEqual(["read", "read", "read", "operate", "operate"]);
      } finally {
        yield* Effect.promise(() => dispose());
      }
    }),
  );
});
