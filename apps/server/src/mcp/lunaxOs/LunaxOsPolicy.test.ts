import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";

import {
  DEFAULT_LUNAX_OS_POLICY,
  LUNAX_OS_AUDIT_FILENAME,
  LUNAX_OS_PERMISSION_SCOPES,
  LUNAX_OS_POLICY_FILENAME,
  evaluateLunaxOsPermission,
  getEnabledScopes,
  makeLunaxOsPolicyStore,
  normalizeLunaxOsPolicy,
  redactAuditArgs,
  redactSecretString,
} from "./LunaxOsPolicy.ts";

it.layer(NodeServices.layer)("LunaxOsPolicy", (it) => {
  it.effect("enforces default-safe permissions across all 8 scopes", () =>
    Effect.sync(() => {
      expect(LUNAX_OS_PERMISSION_SCOPES).toEqual([
        "read_context",
        "clipboard_read",
        "clipboard_write",
        "window_control",
        "media_control",
        "app_launch",
        "power_control",
        "android_bridge",
      ]);

      expect(getEnabledScopes(DEFAULT_LUNAX_OS_POLICY)).toEqual(["read_context", "android_bridge"]);

      expect(evaluateLunaxOsPermission(DEFAULT_LUNAX_OS_POLICY, "read_context")).toEqual({
        scope: "read_context",
        mode: "allow",
        decision: "allow",
        reason: "scope_allowed",
      });
      expect(evaluateLunaxOsPermission(DEFAULT_LUNAX_OS_POLICY, "android_bridge")).toEqual({
        scope: "android_bridge",
        mode: "allow",
        decision: "allow",
        reason: "scope_allowed",
      });

      // Mutating / clipboard scopes require explicit approval by default.
      for (const scope of [
        "clipboard_read",
        "clipboard_write",
        "window_control",
        "media_control",
      ] as const) {
        expect(evaluateLunaxOsPermission(DEFAULT_LUNAX_OS_POLICY, scope)).toEqual({
          scope,
          mode: "approval",
          decision: "deny",
          reason: "approval_required",
        });
        expect(
          evaluateLunaxOsPermission(DEFAULT_LUNAX_OS_POLICY, scope, { approved: true }),
        ).toEqual({
          scope,
          mode: "approval",
          decision: "allow",
          reason: "approved_once",
        });
      }

      // High-risk scopes are denied by default even when approved=true is passed.
      for (const scope of ["app_launch", "power_control"] as const) {
        expect(evaluateLunaxOsPermission(DEFAULT_LUNAX_OS_POLICY, scope)).toEqual({
          scope,
          mode: "deny",
          decision: "deny",
          reason: "scope_denied",
        });
        expect(
          evaluateLunaxOsPermission(DEFAULT_LUNAX_OS_POLICY, scope, { approved: true }),
        ).toEqual({
          scope,
          mode: "deny",
          decision: "deny",
          reason: "scope_denied",
        });
      }
    }),
  );

  it.effect("persists policy updates to os-mcp-policy.json and safely merges partial files", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const tempDir = yield* fs.makeTempDirectoryScoped({ prefix: "lunax-os-policy-" });

      const store1 = yield* makeLunaxOsPolicyStore({ baseDir: tempDir });
      expect(store1.paths.policyPath).toBe(path.join(tempDir, LUNAX_OS_POLICY_FILENAME));
      expect(store1.paths.auditPath).toBe(path.join(tempDir, LUNAX_OS_AUDIT_FILENAME));

      const initial = yield* store1.getPolicy;
      expect(initial).toEqual(DEFAULT_LUNAX_OS_POLICY);

      const updated = yield* store1.updatePolicy({
        scopes: {
          window_control: "allow",
          media_control: true,
          android_bridge: false,
        },
        maxClipboardChars: 16_384,
        defaultTimeoutMs: 5_000,
      });

      expect(updated.scopes.window_control).toBe("allow");
      expect(updated.scopes.media_control).toBe("allow");
      expect(updated.scopes.android_bridge).toBe("deny");
      expect(updated.scopes.power_control).toBe("deny");
      expect(updated.scopes.app_launch).toBe("deny");
      expect(updated.maxClipboardChars).toBe(16_384);
      expect(updated.defaultTimeoutMs).toBe(5_000);
      expect(updated.updatedAt).not.toBeNull();

      // A second store reading the same baseDir restores the persisted policy.
      const store2 = yield* makeLunaxOsPolicyStore({ baseDir: tempDir });
      const reloaded = yield* store2.getPolicy;
      expect(reloaded).toEqual(updated);

      // Invalid scope names and out-of-range limits fail validation without overwriting disk.
      const invalidScope = yield* store2
        .updatePolicy({ scopes: { unknown_scope: "allow" } })
        .pipe(Effect.result);
      expect(invalidScope._tag).toBe("Failure");
      if (invalidScope._tag === "Failure") {
        expect(invalidScope.failure.operation).toBe("validate_policy");
      }

      const invalidTimeout = yield* store2
        .updatePolicy({ defaultTimeoutMs: 50 })
        .pipe(Effect.result);
      expect(invalidTimeout._tag).toBe("Failure");

      // Partial policy JSON on disk never unlocks missing high-risk scopes.
      yield* fs.writeFileString(
        store2.paths.policyPath,
        JSON.stringify({ scopes: { read_context: "allow" } }),
      );
      const merged = yield* store2.getPolicy;
      expect(merged.scopes.power_control).toBe("deny");
      expect(merged.scopes.app_launch).toBe("deny");
      expect(merged.scopes.window_control).toBe("approval");

      // Corrupted JSON falls back cleanly to default policy.
      yield* fs.writeFileString(store2.paths.policyPath, "{not valid json");
      expect(yield* store2.getPolicy).toEqual(DEFAULT_LUNAX_OS_POLICY);
      expect(normalizeLunaxOsPolicy(null)).toEqual(DEFAULT_LUNAX_OS_POLICY);
    }),
  );

  it.effect(
    "appends immutable JSONL audit entries with thorough secret and clipboard redaction",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const tempDir = yield* fs.makeTempDirectoryScoped({ prefix: "lunax-os-audit-" });
        const store = yield* makeLunaxOsPolicyStore({ baseDir: tempDir });

        const rawSecret = "sk-proj-supersecretkey1234567890abcdef";
        const rawJwt =
          "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signature123456";
        const rawClipboard = "my-private-bank-password-9999";

        const entry1 = yield* store.appendAudit({
          tool: "lunax_clipboard_set",
          scope: "clipboard_write",
          args: {
            text: rawClipboard,
            apiKey: "plain-api-key",
            nested: { password: "hunter2", note: `token is ${rawSecret}` },
          },
          decision: "allow",
          reason: "approved_once",
          durationMs: 12.4,
          outcome: "ok",
          caller: "http",
        });

        const entry2 = yield* store.appendAudit({
          tool: "lunax_power_control",
          scope: "power_control",
          args: { action: "sleep", authHeader: `Bearer ${rawJwt}` },
          decision: "deny",
          reason: "scope_denied",
          durationMs: 1,
          outcome: "denied",
          error: `Denied request with Bearer ${rawSecret}`,
          caller: "mcp",
        });

        expect(entry1.args.text).toBe(`[REDACTED:clipboard len=${rawClipboard.length}]`);
        expect(entry1.args.apiKey).toBe("[REDACTED]");
        expect(entry1.args.nested).toEqual({
          password: "[REDACTED]",
          note: "token is [REDACTED]",
        });
        expect(entry1.durationMs).toBe(12);

        // Verify raw JSONL on disk NEVER contains secrets or clipboard text.
        const rawDisk = yield* fs.readFileString(store.paths.auditPath);
        expect(rawDisk).not.toContain(rawClipboard);
        expect(rawDisk).not.toContain(rawSecret);
        expect(rawDisk).not.toContain(rawJwt);
        expect(rawDisk).not.toContain("hunter2");
        expect(rawDisk).not.toContain("plain-api-key");

        // Inject a malformed line to verify resilient JSONL reading.
        yield* fs.writeFileString(store.paths.auditPath, "corrupted-line\n", { flag: "a" });

        const readAll = yield* store.readAudit(10);
        expect(readAll.total).toBe(2);
        expect(readAll.entries).toHaveLength(2);
        // Newest first.
        expect(readAll.entries[0]?.id).toBe(entry2.id);
        expect(readAll.entries[1]?.id).toBe(entry1.id);
        expect(readAll.entries[0]?.error).toBe("Denied request with Bearer [REDACTED]");

        const readOne = yield* store.readAudit(1);
        expect(readOne.total).toBe(2);
        expect(readOne.entries).toHaveLength(1);
        expect(readOne.entries[0]?.id).toBe(entry2.id);
      }),
  );

  it.effect("handles circular objects, long strings, and PEM keys in redactor safely", () =>
    Effect.sync(() => {
      const circular: Record<string, unknown> = { ok: true };
      circular.self = circular;
      const redacted = redactAuditArgs("lunax_list_windows", {
        filter: "a".repeat(400),
        circular,
        pem: "-----BEGIN RSA PRIVATE KEY-----\nabc123\n-----END RSA PRIVATE KEY-----",
      });
      expect(String(redacted.filter)).toContain("... [truncated len=400]");
      expect((redacted.circular as Record<string, unknown>).self).toBe("[CIRCULAR]");
      expect(redacted.pem).toBe("[REDACTED:PRIVATE_KEY]");
      expect(redactSecretString("ghp_1234567890abcdefghijklmno")).toBe("[REDACTED]");
    }),
  );
});
