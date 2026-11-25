import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as HostProcess from "@t3tools/shared/HostProcess";

import {
  buildEnsureWindowsFirewallRuleCommand,
  buildInspectWindowsFirewallScript,
  isElevationRequiredError,
  LunaxFirewallHelper,
  lunaxFirewallRuleName,
  parseNetshFirewallRuleOutput,
  parsePowerShellFirewallRulesJson,
  summarizeFirewallRules,
  type FirewallCommandResult,
} from "./LunaxFirewallHelper.ts";

describe("LunaxFirewallHelper", () => {
  it("builds Private-only PowerShell commands by default and validates ports", () => {
    const cmd = buildEnsureWindowsFirewallRuleCommand(3888);
    assert.include(cmd, "Lunax Server (TCP 3888 Private)");
    assert.include(cmd, "-LocalPort 3888");
    assert.include(cmd, "-Profile Private");
    assert.notInclude(cmd, "Public");

    const optInPublic = buildEnsureWindowsFirewallRuleCommand(3888, { allowPublicProfile: true });
    assert.include(optInPublic, "-Profile Private,Public");

    const inspectScript = buildInspectWindowsFirewallScript(3888);
    assert.include(inspectScript, "Get-NetFirewallRule");
    assert.include(inspectScript, "3888");

    assert.throws(() => buildEnsureWindowsFirewallRuleCommand(0));
    assert.throws(() => buildEnsureWindowsFirewallRuleCommand(70_000));
  });

  it("parses PowerShell JSON (single object, array, empty, numeric enums) and netsh output", () => {
    const singleRule = parsePowerShellFirewallRulesJson(
      JSON.stringify({
        DisplayName: "Lunax Server (TCP 3888 Private)",
        Enabled: "True",
        Direction: "Inbound",
        Action: "Allow",
        Profile: "Private",
        LocalPort: "3888",
        Protocol: "TCP",
      }),
      3888,
    );
    assert.isNotNull(singleRule);
    assert.equal(singleRule.length, 1);
    assert.equal(singleRule[0]!.enabled, true);
    assert.equal(singleRule[0]!.allowsPrivate, true);
    assert.equal(singleRule[0]!.allowsPublic, false);

    const summary = summarizeFirewallRules({ port: 3888, rules: singleRule });
    assert.equal(summary.status, "allowed_private");
    assert.equal(summary.enabled, true);
    assert.equal(summary.allowsPublic, false);
    assert.isNull(summary.elevatedCommand);

    const disabledRule = parsePowerShellFirewallRulesJson(
      JSON.stringify([
        {
          DisplayName: "Lunax Server (TCP 3888 Private)",
          Enabled: 2,
          Direction: 1,
          Action: 2,
          Profile: 2,
          LocalPort: "3888",
          Protocol: "TCP",
        },
      ]),
      3888,
    );
    assert.isNotNull(disabledRule);
    const disabledSummary = summarizeFirewallRules({ port: 3888, rules: disabledRule });
    assert.equal(disabledSummary.status, "disabled");
    assert.equal(disabledSummary.rulePresent, true);
    assert.equal(disabledSummary.enabled, false);
    assert.isNotNull(disabledSummary.elevatedCommand);

    assert.deepEqual(parsePowerShellFirewallRulesJson("", 3888), []);
    assert.deepEqual(parsePowerShellFirewallRulesJson("null", 3888), []);
    assert.isNull(parsePowerShellFirewallRulesJson("{bad-json", 3888));

    const netshParsed = parseNetshFirewallRuleOutput(
      [
        "Rule Name:                            Lunax Server (TCP 3888 Private)",
        "----------------------------------------------------------------------",
        "Enabled:                              Yes",
        "Direction:                            In",
        "Profiles:                             Private",
        "Protocol:                             TCP",
        "LocalPort:                            3888",
        "Action:                               Allow",
      ].join("\n"),
      3888,
    );
    assert.equal(netshParsed.length, 1);
    assert.equal(netshParsed[0]!.enabled, true);
    assert.equal(netshParsed[0]!.allowsPrivate, true);
    assert.equal(netshParsed[0]!.allowsPublic, false);

    assert.deepEqual(
      parseNetshFirewallRuleOutput("No rules match the specified criteria.", 3888),
      [],
    );
  });

  it("detects Windows elevation errors accurately", () => {
    assert.isTrue(isElevationRequiredError("New-NetFirewallRule : Access is denied."));
    assert.isTrue(
      isElevationRequiredError("The requested operation requires elevation (0x80070005)."),
    );
    assert.isFalse(isElevationRequiredError("The rule already exists."));
  });

  it.effect("returns unsupported cleanly on non-Windows without running any command", () =>
    Effect.gen(function* () {
      let called = 0;
      const layer = LunaxFirewallHelper.layerTest({
        defaultPort: 3888,
        commandRunner: () => {
          called += 1;
          return Effect.succeed({ stdout: "", stderr: "", code: 0, timedOut: false });
        },
      }).pipe(Layer.provide(Layer.succeed(HostProcess.Platform, "linux")));

      const helper = yield* LunaxFirewallHelper.pipe(Effect.provide(layer));
      const status = yield* helper.getStatus();
      assert.equal(status.supported, false);
      assert.equal(status.status, "unsupported");
      assert.equal(called, 0);

      const ensured = yield* helper.ensurePrivateRule();
      assert.equal(ensured.ok, false);
      assert.equal(ensured.errorCode, "unsupported_platform");
      assert.equal(called, 0);
    }),
  );

  it.effect(
    "returns elevated command and clear error when non-admin ensure fails with Access Denied",
    () =>
      Effect.gen(function* () {
        const commands: Array<string> = [];
        const layer = LunaxFirewallHelper.layerTest({
          defaultPort: 3888,
          commandRunner: ({ command, args }): Effect.Effect<FirewallCommandResult> => {
            commands.push(`${command} ${args.join(" ")}`);
            const script = args[args.length - 1] ?? "";
            if (script.includes("ConvertTo-Json")) {
              return Effect.succeed({ stdout: "[]", stderr: "", code: 0, timedOut: false });
            }
            return Effect.succeed({
              stdout: "",
              stderr: "New-NetFirewallRule : Access is denied. (PermissionDenied)",
              code: 1,
              timedOut: false,
            });
          },
        }).pipe(Layer.provide(Layer.succeed(HostProcess.Platform, "win32")));

        const helper = yield* LunaxFirewallHelper.pipe(Effect.provide(layer));
        const before = yield* helper.getStatus();
        assert.equal(before.status, "missing");
        assert.equal(before.ruleName, lunaxFirewallRuleName(3888));

        const ensured = yield* helper.ensurePrivateRule();
        assert.equal(ensured.ok, false);
        assert.equal(ensured.applied, false);
        assert.equal(ensured.requiresElevation, true);
        assert.equal(ensured.errorCode, "elevation_required");
        assert.include(ensured.elevatedCommand ?? "", "-Profile Private");
        assert.notInclude(ensured.elevatedCommand ?? "", "Public");
        assert.include(ensured.message, "Administrator privileges");
      }),
  );

  it.effect(
    "creates and verifies Private inbound rule when running elevated, and is idempotent",
    () =>
      Effect.gen(function* () {
        let ruleCreated = false;
        const layer = LunaxFirewallHelper.layerTest({
          defaultPort: 3888,
          commandRunner: ({ args }): Effect.Effect<FirewallCommandResult> => {
            const script = args[args.length - 1] ?? "";
            if (script.includes("ConvertTo-Json")) {
              return Effect.succeed({
                stdout: ruleCreated
                  ? JSON.stringify([
                      {
                        DisplayName: "Lunax Server (TCP 3888 Private)",
                        Enabled: "True",
                        Direction: "Inbound",
                        Action: "Allow",
                        Profile: "Private",
                        LocalPort: "3888",
                        Protocol: "TCP",
                      },
                    ])
                  : "[]",
                stderr: "",
                code: 0,
                timedOut: false,
              });
            }
            ruleCreated = true;
            return Effect.succeed({ stdout: "", stderr: "", code: 0, timedOut: false });
          },
        }).pipe(Layer.provide(Layer.succeed(HostProcess.Platform, "win32")));

        const helper = yield* LunaxFirewallHelper.pipe(Effect.provide(layer));
        const first = yield* helper.ensurePrivateRule();
        assert.equal(first.ok, true);
        assert.equal(first.applied, true);
        assert.equal(first.alreadyConfigured, false);
        assert.equal(first.snapshot.status, "allowed_private");
        assert.equal(first.snapshot.allowsPublic, false);

        // Second call sees existing enabled Private rule and short-circuits cleanly.
        const second = yield* helper.ensurePrivateRule();
        assert.equal(second.ok, true);
        assert.equal(second.applied, false);
        assert.equal(second.alreadyConfigured, true);
      }),
  );
});
