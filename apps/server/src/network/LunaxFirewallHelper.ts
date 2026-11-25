import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import * as ServerConfig from "../config.ts";
import * as ProcessRunner from "../processRunner.ts";

const FIREWALL_COMMAND_TIMEOUT = "8 seconds";
const MAX_PORT = 65_535;

export type LunaxFirewallRuleStatus =
  | "allowed_private"
  | "missing"
  | "disabled"
  | "unsupported"
  | "error";

export type LunaxFirewallProfile = "Private" | "Private,Public";

export interface LunaxFirewallStatusSnapshot {
  readonly supported: boolean;
  readonly platform: NodeJS.Platform;
  readonly port: number;
  readonly profile: LunaxFirewallProfile;
  readonly ruleName: string;
  readonly status: LunaxFirewallRuleStatus;
  readonly rulePresent: boolean;
  readonly enabled: boolean;
  readonly allowsPublic: boolean;
  readonly matchedRules: readonly string[];
  readonly elevatedCommand: string | null;
  readonly message: string;
  readonly errorCode: string | null;
}

export interface LunaxFirewallEnsureOptions {
  readonly port?: number | undefined;
  /**
   * Public profile is NEVER opened by default. Set `true` only when the user explicitly opts in.
   */
  readonly allowPublicProfile?: boolean | undefined;
}

export interface LunaxFirewallEnsureResult {
  readonly ok: boolean;
  readonly applied: boolean;
  readonly alreadyConfigured: boolean;
  readonly requiresElevation: boolean;
  readonly ruleName: string;
  readonly port: number;
  readonly profile: LunaxFirewallProfile;
  readonly elevatedCommand: string | null;
  readonly errorCode: string | null;
  readonly message: string;
  readonly snapshot: LunaxFirewallStatusSnapshot;
}

export interface FirewallCommandResult {
  readonly stdout: string;
  readonly stderr: string;
  readonly code: number | null;
  readonly timedOut: boolean;
}

class FirewallCommandExecutionError extends Schema.TaggedError<FirewallCommandExecutionError>()(
  "FirewallCommandExecutionError",
  { detail: Schema.String },
) {
  override get message(): string {
    return this.detail;
  }
}

export type FirewallCommandRunner = (input: {
  readonly command: string;
  readonly args: readonly string[];
}) => Effect.Effect<FirewallCommandResult, FirewallCommandExecutionError>;

export interface LunaxFirewallHelperOptions {
  readonly defaultPort?: number | undefined;
  readonly commandRunner?: FirewallCommandRunner | undefined;
}

export interface LunaxFirewallHelperShape {
  readonly getStatus: (port?: number) => Effect.Effect<LunaxFirewallStatusSnapshot>;
  readonly ensurePrivateRule: (
    options?: LunaxFirewallEnsureOptions,
  ) => Effect.Effect<LunaxFirewallEnsureResult>;
}

export class LunaxFirewallHelper extends Context.Service<
  LunaxFirewallHelper,
  LunaxFirewallHelperShape
>()("t3/network/LunaxFirewallHelper") {
  static readonly layerTest = (options?: LunaxFirewallHelperOptions) => layerWithOptions(options);
}

export interface ParsedFirewallRuleRecord {
  readonly displayName: string;
  readonly enabled: boolean;
  readonly direction: "Inbound" | "Outbound" | "Unknown";
  readonly action: "Allow" | "Block" | "Unknown";
  readonly allowsPrivate: boolean;
  readonly allowsPublic: boolean;
  readonly localPort: string;
  readonly protocol: string;
}

function validatePort(port: number): number | null {
  return Number.isInteger(port) && port >= 1 && port <= MAX_PORT ? port : null;
}

export function lunaxFirewallRuleName(port: number = ServerConfig.DEFAULT_PORT): string {
  return `Lunax Server (TCP ${port} Private)`;
}

/**
 * Builds the exact idempotent PowerShell command to create or enable the inbound TCP firewall rule
 * for Lunax. Defaults strictly to the `Private` profile.
 */
export function buildEnsureWindowsFirewallRuleCommand(
  port: number = ServerConfig.DEFAULT_PORT,
  options?: { readonly allowPublicProfile?: boolean | undefined },
): string {
  const validPort = validatePort(port);
  if (validPort === null) {
    throw new RangeError(`Invalid TCP port: ${String(port)}`);
  }
  const ruleName = lunaxFirewallRuleName(validPort);
  const profile: LunaxFirewallProfile =
    options?.allowPublicProfile === true ? "Private,Public" : "Private";
  return [
    `$rule = Get-NetFirewallRule -DisplayName '${ruleName}' -ErrorAction SilentlyContinue;`,
    `if ($rule) { Set-NetFirewallRule -DisplayName '${ruleName}' -Enabled True -Direction Inbound -Action Allow -Profile ${profile} }`,
    `else { New-NetFirewallRule -DisplayName '${ruleName}' -Direction Inbound -Action Allow -Protocol TCP -LocalPort ${validPort} -Profile ${profile} -Description 'Allow Lunax mobile and LAN clients on private networks.' }`,
  ].join(" ");
}

/**
 * Builds the read-only PowerShell inspection script that enumerates inbound TCP rules covering
 * `port` or matching the Lunax display name. Safe to execute without administrator privileges.
 */
export function buildInspectWindowsFirewallScript(
  port: number = ServerConfig.DEFAULT_PORT,
): string {
  const validPort = validatePort(port);
  if (validPort === null) {
    throw new RangeError(`Invalid TCP port: ${String(port)}`);
  }
  const ruleName = lunaxFirewallRuleName(validPort);
  return [
    "$ErrorActionPreference = 'Stop';",
    `$targetPort = '${validPort}';`,
    `$ruleName = '${ruleName}';`,
    "$byName = @(Get-NetFirewallRule -DisplayName $ruleName -ErrorAction SilentlyContinue);",
    "$byPort = @(Get-NetFirewallPortFilter -Protocol TCP -ErrorAction SilentlyContinue | Where-Object { $_.LocalPort -contains $targetPort -or $_.LocalPort -eq $targetPort } | Get-NetFirewallRule -ErrorAction SilentlyContinue | Where-Object { $_.Direction -eq 'Inbound' -and $_.Action -eq 'Allow' });",
    "$all = @($byName + $byPort | Sort-Object -Property Name -Unique);",
    "$items = foreach ($r in $all) {",
    "  $pf = Get-NetFirewallPortFilter -AssociatedNetFirewallRule $r -ErrorAction SilentlyContinue | Select-Object -First 1;",
    "  [PSCustomObject]@{",
    "    DisplayName = [string]$r.DisplayName;",
    "    Enabled = [string]$r.Enabled;",
    "    Direction = [string]$r.Direction;",
    "    Action = [string]$r.Action;",
    "    Profile = [string]$r.Profile;",
    "    LocalPort = if ($pf) { [string]$pf.LocalPort } else { '' };",
    "    Protocol = if ($pf) { [string]$pf.Protocol } else { '' };",
    "  }",
    "};",
    "@($items) | ConvertTo-Json -Compress",
  ].join(" ");
}

const ELEVATION_ERROR_PATTERN =
  /access is denied|permissiondenied|requested operation requires elevation|requires elevation|requires administrator|unauthorizedaccess|0x80070005|access denied/iu;

export function isElevationRequiredError(output: string): boolean {
  return ELEVATION_ERROR_PATTERN.test(output);
}

function parseEnabledFlag(value: unknown): boolean {
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value === 1;
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    return normalized === "true" || normalized === "yes" || normalized === "1";
  }
  return false;
}

function parseDirection(value: unknown): "Inbound" | "Outbound" | "Unknown" {
  if (value === 1) return "Inbound";
  if (value === 2) return "Outbound";
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (normalized === "inbound" || normalized === "in" || normalized === "1") return "Inbound";
    if (normalized === "outbound" || normalized === "out" || normalized === "2") return "Outbound";
  }
  return "Unknown";
}

function parseAction(value: unknown): "Allow" | "Block" | "Unknown" {
  if (value === 2) return "Allow";
  if (value === 4) return "Block";
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (normalized === "allow" || normalized === "2") return "Allow";
    if (normalized === "block" || normalized === "4") return "Block";
  }
  return "Unknown";
}

function parseProfiles(value: unknown): {
  readonly allowsPrivate: boolean;
  readonly allowsPublic: boolean;
} {
  if (typeof value === "number") {
    if (value === 0) return { allowsPrivate: true, allowsPublic: true };
    return {
      allowsPrivate: (value & 2) !== 0,
      allowsPublic: (value & 4) !== 0,
    };
  }
  if (typeof value === "string") {
    const tokens = value
      .toLowerCase()
      .split(/[\s,|]+/u)
      .filter((token) => token.length > 0);
    if (tokens.includes("any") || tokens.includes("all") || tokens.includes("0")) {
      return { allowsPrivate: true, allowsPublic: true };
    }
    return {
      allowsPrivate: tokens.includes("private"),
      allowsPublic: tokens.includes("public"),
    };
  }
  return { allowsPrivate: false, allowsPublic: false };
}

function portMatches(localPort: string, targetPort: number): boolean {
  const portText = String(targetPort);
  const tokens = localPort
    .split(/[,\s]+/u)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
  if (tokens.length === 0) return true;
  return tokens.some((token) => {
    if (token === portText || token.toLowerCase() === "any") return true;
    const range = /^(\d+)-(\d+)$/u.exec(token);
    if (range === null) return false;
    const start = Number.parseInt(range[1]!, 10);
    const end = Number.parseInt(range[2]!, 10);
    return targetPort >= start && targetPort <= end;
  });
}

/**
 * Parses the JSON output of `buildInspectWindowsFirewallScript(port)` into normalized rules.
 * Returns `null` when `rawJson` is malformed.
 */
export function parsePowerShellFirewallRulesJson(
  rawJson: string,
  port: number,
): ReadonlyArray<ParsedFirewallRuleRecord> | null {
  const trimmed = rawJson.trim();
  if (trimmed.length === 0 || trimmed === "null") {
    return [];
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return null;
  }
  const list = Array.isArray(parsed) ? parsed : [parsed];
  const rules: Array<ParsedFirewallRuleRecord> = [];
  for (const item of list) {
    if (typeof item !== "object" || item === null) continue;
    const record = item as Record<string, unknown>;
    const displayName =
      typeof record.DisplayName === "string" && record.DisplayName.trim().length > 0
        ? record.DisplayName.trim()
        : lunaxFirewallRuleName(port);
    const localPort = typeof record.LocalPort === "string" ? record.LocalPort.trim() : "";
    const protocol = typeof record.Protocol === "string" ? record.Protocol.trim() : "TCP";
    if (protocol.length > 0 && protocol.toUpperCase() !== "TCP" && protocol !== "6") {
      continue;
    }
    if (!portMatches(localPort, port)) {
      continue;
    }
    const profiles = parseProfiles(record.Profile);
    rules.push({
      displayName,
      enabled: parseEnabledFlag(record.Enabled),
      direction: parseDirection(record.Direction),
      action: parseAction(record.Action),
      allowsPrivate: profiles.allowsPrivate,
      allowsPublic: profiles.allowsPublic,
      localPort: localPort || String(port),
      protocol: protocol || "TCP",
    });
  }
  return rules;
}

/**
 * Fallback parser for `netsh advfirewall firewall show rule name="<ruleName>"` output.
 */
export function parseNetshFirewallRuleOutput(
  stdout: string,
  port: number,
): ReadonlyArray<ParsedFirewallRuleRecord> {
  const trimmed = stdout.trim();
  if (trimmed.length === 0 || /no rules match/iu.test(trimmed)) {
    return [];
  }
  const blocks = trimmed.split(/(?=^Rule Name\s*:)/gmu).filter((block) => block.trim().length > 0);
  const rules: Array<ParsedFirewallRuleRecord> = [];
  for (const block of blocks) {
    const readField = (field: string): string => {
      const match = new RegExp(`^${field}\\s*:\\s*(.+)$`, "imu").exec(block);
      return match?.[1]?.trim() ?? "";
    };
    const displayName = readField("Rule Name");
    if (displayName.length === 0) continue;
    const localPort = readField("LocalPort");
    const protocol = readField("Protocol") || "TCP";
    if (protocol.toUpperCase() !== "TCP") continue;
    if (localPort.length > 0 && !portMatches(localPort, port)) continue;
    const profiles = parseProfiles(readField("Profiles"));
    rules.push({
      displayName,
      enabled: parseEnabledFlag(readField("Enabled")),
      direction: parseDirection(readField("Direction")),
      action: parseAction(readField("Action")),
      allowsPrivate: profiles.allowsPrivate,
      allowsPublic: profiles.allowsPublic,
      localPort: localPort || String(port),
      protocol,
    });
  }
  return rules;
}

/** Summarizes parsed firewall rules into a structured status snapshot. */
export function summarizeFirewallRules(input: {
  readonly port: number;
  readonly rules: ReadonlyArray<ParsedFirewallRuleRecord>;
}): LunaxFirewallStatusSnapshot {
  const ruleName = lunaxFirewallRuleName(input.port);
  const elevatedCommand = buildEnsureWindowsFirewallRuleCommand(input.port);
  const inboundAllows = input.rules.filter(
    (rule) => rule.direction === "Inbound" && rule.action === "Allow",
  );
  const activePrivate = inboundAllows.filter((rule) => rule.enabled && rule.allowsPrivate);
  const disabledPrivate = inboundAllows.filter((rule) => !rule.enabled && rule.allowsPrivate);
  const allowsPublic = activePrivate.some((rule) => rule.allowsPublic);
  const matchedRules = inboundAllows.map((rule) => rule.displayName);

  if (activePrivate.length > 0) {
    return {
      supported: true,
      platform: "win32",
      port: input.port,
      profile: allowsPublic ? "Private,Public" : "Private",
      ruleName,
      status: "allowed_private",
      rulePresent: true,
      enabled: true,
      allowsPublic,
      matchedRules,
      elevatedCommand: null,
      message: allowsPublic
        ? `Windows Firewall allows inbound TCP ${input.port} (Private and Public profiles).`
        : `Windows Firewall allows inbound TCP ${input.port} on Private networks.`,
      errorCode: null,
    };
  }

  if (disabledPrivate.length > 0) {
    return {
      supported: true,
      platform: "win32",
      port: input.port,
      profile: "Private",
      ruleName,
      status: "disabled",
      rulePresent: true,
      enabled: false,
      allowsPublic: false,
      matchedRules,
      elevatedCommand,
      message: `Inbound TCP ${input.port} rule exists but is currently disabled. Enable it for Private networks to allow LAN phones.`,
      errorCode: null,
    };
  }

  return {
    supported: true,
    platform: "win32",
    port: input.port,
    profile: "Private",
    ruleName,
    status: "missing",
    rulePresent: false,
    enabled: false,
    allowsPublic: false,
    matchedRules,
    elevatedCommand,
    message: `No enabled Windows Firewall Private inbound rule found for TCP ${input.port}.`,
    errorCode: null,
  };
}

function unsupportedSnapshot(platform: NodeJS.Platform, port: number): LunaxFirewallStatusSnapshot {
  return {
    supported: false,
    platform,
    port,
    profile: "Private",
    ruleName: lunaxFirewallRuleName(port),
    status: "unsupported",
    rulePresent: false,
    enabled: false,
    allowsPublic: false,
    matchedRules: [],
    elevatedCommand: null,
    message: `Windows Firewall helper is only used on Windows (current platform: ${platform}).`,
    errorCode: null,
  };
}

function makeDefaultCommandRunner(
  processRunner: ProcessRunner.ProcessRunner["Service"],
): FirewallCommandRunner {
  return ({ command, args }) =>
    processRunner
      .run({
        command,
        args,
        timeout: FIREWALL_COMMAND_TIMEOUT,
        timeoutBehavior: "timedOutResult",
      })
      .pipe(
        Effect.map((result) => ({
          stdout: result.stdout,
          stderr: result.stderr,
          code: result.code === null ? null : Number(result.code),
          timedOut: result.timedOut,
        })),
        Effect.mapError((error) => new FirewallCommandExecutionError({ detail: error.message })),
      );
}

const makeLunaxFirewallHelper = Effect.fn("lunaxFirewall.make")(function* (
  options: LunaxFirewallHelperOptions = {},
) {
  const serverConfigOpt = yield* Effect.serviceOption(ServerConfig.ServerConfig);
  const processRunnerOpt = yield* Effect.serviceOption(ProcessRunner.ProcessRunner);
  const platform = yield* HostProcess.Platform;

  const defaultPort =
    options.defaultPort ??
    (Option.isSome(serverConfigOpt) && serverConfigOpt.value.port > 0
      ? serverConfigOpt.value.port
      : ServerConfig.DEFAULT_PORT);

  const runCommand: FirewallCommandRunner =
    options.commandRunner ??
    (Option.isSome(processRunnerOpt)
      ? makeDefaultCommandRunner(processRunnerOpt.value)
      : () =>
          Effect.fail(
            new FirewallCommandExecutionError({ detail: "ProcessRunner service is unavailable." }),
          ));

  const getStatus = Effect.fn("lunaxFirewall.getStatus")(function* (requestedPort?: number) {
    const port = validatePort(requestedPort ?? defaultPort) ?? ServerConfig.DEFAULT_PORT;
    if (platform !== "win32") {
      return unsupportedSnapshot(platform, port);
    }

    const ruleName = lunaxFirewallRuleName(port);
    const elevatedCommand = buildEnsureWindowsFirewallRuleCommand(port);
    const psResult = yield* runCommand({
      command: "powershell.exe",
      args: [
        "-NoProfile",
        "-NonInteractive",
        "-ExecutionPolicy",
        "Bypass",
        "-Command",
        buildInspectWindowsFirewallScript(port),
      ],
    }).pipe(Effect.result);

    if (psResult._tag === "Success" && !psResult.success.timedOut && psResult.success.code === 0) {
      const parsed = parsePowerShellFirewallRulesJson(psResult.success.stdout, port);
      if (parsed !== null) {
        return summarizeFirewallRules({ port, rules: parsed });
      }
    }

    // Fall back to read-only netsh inspection if PowerShell NetSecurity cmdlets fail or are restricted.
    const netshResult = yield* runCommand({
      command: "netsh.exe",
      args: ["advfirewall", "firewall", "show", "rule", `name=${ruleName}`],
    }).pipe(Effect.result);

    if (netshResult._tag === "Success" && !netshResult.success.timedOut) {
      if (netshResult.success.code === 0 || /no rules match/iu.test(netshResult.success.stdout)) {
        const parsed = parseNetshFirewallRuleOutput(netshResult.success.stdout, port);
        return summarizeFirewallRules({ port, rules: parsed });
      }
    }

    const combinedError =
      psResult._tag === "Failure"
        ? psResult.failure.message
        : psResult.success.timedOut
          ? "Windows Firewall inspection timed out."
          : psResult.success.stderr.trim() || "Could not inspect Windows Firewall rules.";

    return {
      supported: true,
      platform,
      port,
      profile: "Private",
      ruleName,
      status: "error",
      rulePresent: false,
      enabled: false,
      allowsPublic: false,
      matchedRules: [],
      elevatedCommand,
      message: combinedError,
      errorCode:
        psResult._tag === "Success" && psResult.success.timedOut ? "timeout" : "inspection_failed",
    } satisfies LunaxFirewallStatusSnapshot;
  });

  const ensurePrivateRule = Effect.fn("lunaxFirewall.ensurePrivateRule")(function* (
    ensureOptions: LunaxFirewallEnsureOptions = {},
  ) {
    const rawPort = ensureOptions.port ?? defaultPort;
    const port = validatePort(rawPort);
    const profile: LunaxFirewallProfile =
      ensureOptions.allowPublicProfile === true ? "Private,Public" : "Private";

    if (port === null) {
      const fallbackSnapshot = yield* getStatus(defaultPort);
      return {
        ok: false,
        applied: false,
        alreadyConfigured: false,
        requiresElevation: false,
        ruleName: lunaxFirewallRuleName(defaultPort),
        port: rawPort,
        profile,
        elevatedCommand: null,
        errorCode: "invalid_port",
        message: `Invalid TCP port ${String(rawPort)}. Expected an integer between 1 and 65535.`,
        snapshot: fallbackSnapshot,
      } satisfies LunaxFirewallEnsureResult;
    }

    const ruleName = lunaxFirewallRuleName(port);
    if (platform !== "win32") {
      const snapshot = unsupportedSnapshot(platform, port);
      return {
        ok: false,
        applied: false,
        alreadyConfigured: false,
        requiresElevation: false,
        ruleName,
        port,
        profile,
        elevatedCommand: null,
        errorCode: "unsupported_platform",
        message: snapshot.message,
        snapshot,
      } satisfies LunaxFirewallEnsureResult;
    }

    const elevatedCommand = buildEnsureWindowsFirewallRuleCommand(port, {
      allowPublicProfile: ensureOptions.allowPublicProfile === true,
    });
    const before = yield* getStatus(port);
    if (
      before.status === "allowed_private" &&
      (ensureOptions.allowPublicProfile !== true || before.allowsPublic)
    ) {
      return {
        ok: true,
        applied: false,
        alreadyConfigured: true,
        requiresElevation: false,
        ruleName,
        port,
        profile: before.profile,
        elevatedCommand: null,
        errorCode: null,
        message: before.message,
        snapshot: before,
      } satisfies LunaxFirewallEnsureResult;
    }

    const applyResult = yield* runCommand({
      command: "powershell.exe",
      args: [
        "-NoProfile",
        "-NonInteractive",
        "-ExecutionPolicy",
        "Bypass",
        "-Command",
        elevatedCommand,
      ],
    }).pipe(Effect.result);

    if (applyResult._tag === "Failure") {
      return {
        ok: false,
        applied: false,
        alreadyConfigured: false,
        requiresElevation: isElevationRequiredError(applyResult.failure.message),
        ruleName,
        port,
        profile,
        elevatedCommand,
        errorCode: "command_spawn_failed",
        message: `Could not execute Windows Firewall command: ${applyResult.failure.message}`,
        snapshot: before,
      } satisfies LunaxFirewallEnsureResult;
    }

    const output = applyResult.success;
    const combinedOutput = `${output.stderr}\n${output.stdout}`.trim();

    if (output.timedOut) {
      return {
        ok: false,
        applied: false,
        alreadyConfigured: false,
        requiresElevation: false,
        ruleName,
        port,
        profile,
        elevatedCommand,
        errorCode: "timeout",
        message:
          "Timed out while configuring Windows Firewall rule. Run the elevated command manually.",
        snapshot: before,
      } satisfies LunaxFirewallEnsureResult;
    }

    if (output.code !== 0) {
      const needsAdmin = isElevationRequiredError(combinedOutput);
      return {
        ok: false,
        applied: false,
        alreadyConfigured: false,
        requiresElevation: needsAdmin,
        ruleName,
        port,
        profile,
        elevatedCommand,
        errorCode: needsAdmin ? "elevation_required" : "firewall_apply_failed",
        message: needsAdmin
          ? `Administrator privileges are required to create the Windows Firewall inbound rule for TCP ${port} (${profile} profile). Run the provided command in an elevated PowerShell prompt.`
          : combinedOutput ||
            `Windows Firewall rule creation failed with exit code ${String(output.code)}.`,
        snapshot: before,
      } satisfies LunaxFirewallEnsureResult;
    }

    const after = yield* getStatus(port);
    if (after.status !== "allowed_private") {
      return {
        ok: false,
        applied: false,
        alreadyConfigured: false,
        requiresElevation: false,
        ruleName,
        port,
        profile,
        elevatedCommand,
        errorCode: "verification_failed",
        message: `Firewall command exited cleanly, but verification did not find an enabled Private inbound rule for TCP ${port}.`,
        snapshot: after,
      } satisfies LunaxFirewallEnsureResult;
    }

    return {
      ok: true,
      applied: true,
      alreadyConfigured: false,
      requiresElevation: false,
      ruleName,
      port,
      profile: after.profile,
      elevatedCommand: null,
      errorCode: null,
      message: `Windows Firewall inbound rule ensured for TCP ${port} (${after.profile} profile).`,
      snapshot: after,
    } satisfies LunaxFirewallEnsureResult;
  });

  return LunaxFirewallHelper.of({
    getStatus,
    ensurePrivateRule,
  });
});

export const layerWithOptions = (options?: LunaxFirewallHelperOptions) =>
  Layer.effect(LunaxFirewallHelper, makeLunaxFirewallHelper(options));

export const layer = layerWithOptions();
