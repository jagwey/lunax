import * as NodeOS from "node:os";
import * as Clock from "effect/Clock";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import { writeFileStringAtomically } from "@t3tools/shared/atomicWrite";
import { fromJsonStringPretty, fromLenientJson } from "@t3tools/shared/schemaJson";

export const LUNAX_OS_PERMISSION_SCOPES = [
  "read_context",
  "clipboard_read",
  "clipboard_write",
  "window_control",
  "media_control",
  "app_launch",
  "power_control",
  "android_bridge",
] as const;

const LunaxOsPermissionScope = Schema.Literals(LUNAX_OS_PERMISSION_SCOPES);
export type LunaxOsPermissionScope = typeof LunaxOsPermissionScope.Type;

const LUNAX_OS_SCOPE_MODES = ["allow", "approval", "deny"] as const;
const LunaxOsScopeMode = Schema.Literals(LUNAX_OS_SCOPE_MODES);
export type LunaxOsScopeMode = typeof LunaxOsScopeMode.Type;

const LunaxOsScopesSchema = Schema.Struct({
  read_context: LunaxOsScopeMode,
  clipboard_read: LunaxOsScopeMode,
  clipboard_write: LunaxOsScopeMode,
  window_control: LunaxOsScopeMode,
  media_control: LunaxOsScopeMode,
  app_launch: LunaxOsScopeMode,
  power_control: LunaxOsScopeMode,
  android_bridge: LunaxOsScopeMode,
});

const LunaxOsPolicySchema = Schema.Struct({
  version: Schema.Literal(1),
  scopes: LunaxOsScopesSchema,
  maxClipboardChars: Schema.Number,
  defaultTimeoutMs: Schema.Number,
  updatedAt: Schema.NullOr(Schema.String),
});
export type LunaxOsPolicy = typeof LunaxOsPolicySchema.Type;

const LunaxOsScopePatchValue = Schema.Union([LunaxOsScopeMode, Schema.Boolean]);

export const LunaxOsPolicyPatchSchema = Schema.Struct({
  scopes: Schema.optional(Schema.Record(Schema.String, LunaxOsScopePatchValue)),
  maxClipboardChars: Schema.optional(Schema.Number),
  defaultTimeoutMs: Schema.optional(Schema.Number),
});
export type LunaxOsPolicyPatch = typeof LunaxOsPolicyPatchSchema.Type;

const LunaxOsAuditDecision = Schema.Literals(["allow", "deny"]);
export type LunaxOsAuditDecision = typeof LunaxOsAuditDecision.Type;

const LunaxOsAuditOutcome = Schema.Literals(["ok", "denied", "error", "timeout"]);
export type LunaxOsAuditOutcome = typeof LunaxOsAuditOutcome.Type;

const LunaxOsAuditEntrySchema = Schema.Struct({
  id: Schema.String,
  timestamp: Schema.String,
  tool: Schema.String,
  scope: Schema.NullOr(LunaxOsPermissionScope),
  args: Schema.Record(Schema.String, Schema.Unknown),
  decision: LunaxOsAuditDecision,
  reason: Schema.String,
  durationMs: Schema.Number,
  outcome: LunaxOsAuditOutcome,
  error: Schema.optional(Schema.String),
  caller: Schema.optional(Schema.String),
});
export type LunaxOsAuditEntry = typeof LunaxOsAuditEntrySchema.Type;

export interface LunaxOsPermissionDecision {
  readonly scope: LunaxOsPermissionScope;
  readonly mode: LunaxOsScopeMode;
  readonly decision: LunaxOsAuditDecision;
  readonly reason:
    | "scope_allowed"
    | "approved_once"
    | "approval_required"
    | "approval_token_invalid"
    | "scope_denied";
}

export class LunaxOsPolicyError extends Schema.TaggedError<LunaxOsPolicyError>()(
  "LunaxOsPolicyError",
  {
    operation: Schema.Literals([
      "read_policy",
      "write_policy",
      "validate_policy",
      "write_audit",
      "read_audit",
    ]),
    detail: Schema.String,
    cause: Schema.optional(Schema.Defect()),
  },
) {
  override get message(): string {
    return `Lunax OS MCP ${this.operation} failed: ${this.detail}`;
  }
}

export const LUNAX_OS_POLICY_FILENAME = "os-mcp-policy.json";
export const LUNAX_OS_AUDIT_FILENAME = "os-mcp-audit.jsonl";
const DEFAULT_MAX_CLIPBOARD_CHARS = 65_536;
const MIN_CLIPBOARD_CHARS = 256;
const MAX_CLIPBOARD_CHARS_LIMIT = 262_144;
const DEFAULT_TOOL_TIMEOUT_MS = 8_000;
const MIN_TOOL_TIMEOUT_MS = 500;
const MAX_TOOL_TIMEOUT_MS = 30_000;
const DEFAULT_AUDIT_LIMIT = 50;
const MAX_AUDIT_LIMIT = 500;

/**
 * Default-safe permission policy:
 * - `read_context` and `android_bridge` are enabled by default.
 * - Mutating/clipboard scopes require explicit approval or opt-in.
 * - `app_launch` and `power_control` are denied by default until explicitly enabled.
 */
export const DEFAULT_LUNAX_OS_POLICY: LunaxOsPolicy = {
  version: 1,
  scopes: {
    read_context: "allow",
    clipboard_read: "approval",
    clipboard_write: "approval",
    window_control: "approval",
    media_control: "approval",
    app_launch: "deny",
    power_control: "deny",
    android_bridge: "allow",
  },
  maxClipboardChars: DEFAULT_MAX_CLIPBOARD_CHARS,
  defaultTimeoutMs: DEFAULT_TOOL_TIMEOUT_MS,
  updatedAt: null,
};

const VALID_SCOPE_SET: ReadonlySet<string> = new Set(LUNAX_OS_PERMISSION_SCOPES);
const VALID_MODE_SET: ReadonlySet<string> = new Set(LUNAX_OS_SCOPE_MODES);

const PersistedPolicyLenientSchema = Schema.Struct({
  version: Schema.optional(Schema.Number),
  scopes: Schema.optional(Schema.Record(Schema.String, Schema.Unknown)),
  maxClipboardChars: Schema.optional(Schema.Number),
  defaultTimeoutMs: Schema.optional(Schema.Number),
  updatedAt: Schema.optional(Schema.NullOr(Schema.String)),
});

const decodePersistedPolicyExit = Schema.decodeUnknownExit(
  fromLenientJson(PersistedPolicyLenientSchema),
);
const encodePolicyPretty = Schema.encodeUnknownEffect(fromJsonStringPretty(LunaxOsPolicySchema));
const encodeAuditEntryJson = Schema.encodeUnknownEffect(
  Schema.fromJsonString(LunaxOsAuditEntrySchema),
);
const decodeAuditEntryExit = Schema.decodeUnknownExit(
  Schema.fromJsonString(LunaxOsAuditEntrySchema),
);

const SENSITIVE_KEY_PATTERN =
  /(?:pass(?:word|wd)?|secret|token|api[-_]?key|auth(?:orization)?|cookie|cred(?:ential)?|private[-_]?key|bearer|jwt|otp|pin|ssn|session[-_]?id)/i;

const CLIPBOARD_TOOLS = new Set(["lunax_clipboard_set", "lunax_clipboard_get"]);
const CLIPBOARD_VALUE_KEYS = new Set(["text", "content", "clipboard", "clipboardText", "value"]);

const SECRET_VALUE_PATTERNS: ReadonlyArray<readonly [RegExp, string]> = [
  [
    /-----BEGIN [A-Z0-9 ]+ PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]+ PRIVATE KEY-----/g,
    "[REDACTED:PRIVATE_KEY]",
  ],
  [/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, "Bearer [REDACTED]"],
  [
    /\b(?:sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AIza[0-9A-Za-z_-]{20,}|AKIA[0-9A-Z]{16}|xox[baprs]-[0-9A-Za-z-]{10,}|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,})\b/g,
    "[REDACTED]",
  ],
];

const MAX_AUDIT_STRING_CHARS = 256;
const MAX_AUDIT_ARRAY_ITEMS = 20;
const MAX_AUDIT_DEPTH = 4;

function isLunaxOsPermissionScope(value: string): value is LunaxOsPermissionScope {
  return VALID_SCOPE_SET.has(value);
}

function isLunaxOsScopeMode(value: unknown): value is LunaxOsScopeMode {
  return typeof value === "string" && VALID_MODE_SET.has(value);
}

function clampFiniteInt(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  const rounded = Math.trunc(value);
  return Math.max(min, Math.min(max, rounded));
}

export function getEnabledScopes(policy: LunaxOsPolicy): ReadonlyArray<LunaxOsPermissionScope> {
  return LUNAX_OS_PERMISSION_SCOPES.filter((scope) => policy.scopes[scope] === "allow");
}

export function normalizeLunaxOsPolicy(raw: unknown): LunaxOsPolicy {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return DEFAULT_LUNAX_OS_POLICY;
  }
  const record = raw as Record<string, unknown>;
  const rawScopes =
    typeof record.scopes === "object" && record.scopes !== null && !Array.isArray(record.scopes)
      ? (record.scopes as Record<string, unknown>)
      : {};

  const resolveScope = (scope: LunaxOsPermissionScope): LunaxOsScopeMode => {
    const candidate = rawScopes[scope];
    if (isLunaxOsScopeMode(candidate)) return candidate;
    if (typeof candidate === "boolean") return candidate ? "allow" : "deny";
    return DEFAULT_LUNAX_OS_POLICY.scopes[scope];
  };

  return {
    version: 1,
    scopes: {
      read_context: resolveScope("read_context"),
      clipboard_read: resolveScope("clipboard_read"),
      clipboard_write: resolveScope("clipboard_write"),
      window_control: resolveScope("window_control"),
      media_control: resolveScope("media_control"),
      app_launch: resolveScope("app_launch"),
      power_control: resolveScope("power_control"),
      android_bridge: resolveScope("android_bridge"),
    },
    maxClipboardChars: clampFiniteInt(
      record.maxClipboardChars,
      DEFAULT_MAX_CLIPBOARD_CHARS,
      MIN_CLIPBOARD_CHARS,
      MAX_CLIPBOARD_CHARS_LIMIT,
    ),
    defaultTimeoutMs: clampFiniteInt(
      record.defaultTimeoutMs,
      DEFAULT_TOOL_TIMEOUT_MS,
      MIN_TOOL_TIMEOUT_MS,
      MAX_TOOL_TIMEOUT_MS,
    ),
    updatedAt: typeof record.updatedAt === "string" ? record.updatedAt : null,
  };
}

export function evaluateLunaxOsPermission(
  policy: LunaxOsPolicy,
  scope: LunaxOsPermissionScope,
  options?: { readonly approved?: boolean | undefined },
): LunaxOsPermissionDecision {
  const mode = policy.scopes[scope];
  if (mode === "allow") {
    return { scope, mode, decision: "allow", reason: "scope_allowed" };
  }
  if (mode === "approval") {
    if (options?.approved === true) {
      return { scope, mode, decision: "allow", reason: "approved_once" };
    }
    return { scope, mode, decision: "deny", reason: "approval_required" };
  }
  return { scope, mode, decision: "deny", reason: "scope_denied" };
}

function applyLunaxOsPolicyPatch(
  current: LunaxOsPolicy,
  patch: LunaxOsPolicyPatch,
  updatedAtIso: string,
): Effect.Effect<LunaxOsPolicy, LunaxOsPolicyError> {
  return Effect.suspend(() => {
    const nextScopes: Record<LunaxOsPermissionScope, LunaxOsScopeMode> = { ...current.scopes };

    if (patch.scopes !== undefined) {
      for (const [scopeName, rawMode] of Object.entries(patch.scopes)) {
        if (!isLunaxOsPermissionScope(scopeName)) {
          return Effect.fail(
            new LunaxOsPolicyError({
              operation: "validate_policy",
              detail: `Unknown permission scope: '${scopeName}'.`,
            }),
          );
        }
        if (typeof rawMode === "boolean") {
          nextScopes[scopeName] = rawMode ? "allow" : "deny";
        } else if (isLunaxOsScopeMode(rawMode)) {
          nextScopes[scopeName] = rawMode;
        } else {
          return Effect.fail(
            new LunaxOsPolicyError({
              operation: "validate_policy",
              detail: `Invalid mode for scope '${scopeName}'. Expected 'allow', 'approval', 'deny', or boolean.`,
            }),
          );
        }
      }
    }

    let nextMaxClipboardChars = current.maxClipboardChars;
    if (patch.maxClipboardChars !== undefined) {
      if (
        !Number.isFinite(patch.maxClipboardChars) ||
        patch.maxClipboardChars < MIN_CLIPBOARD_CHARS ||
        patch.maxClipboardChars > MAX_CLIPBOARD_CHARS_LIMIT
      ) {
        return Effect.fail(
          new LunaxOsPolicyError({
            operation: "validate_policy",
            detail: `maxClipboardChars must be between ${MIN_CLIPBOARD_CHARS} and ${MAX_CLIPBOARD_CHARS_LIMIT}.`,
          }),
        );
      }
      nextMaxClipboardChars = Math.trunc(patch.maxClipboardChars);
    }

    let nextDefaultTimeoutMs = current.defaultTimeoutMs;
    if (patch.defaultTimeoutMs !== undefined) {
      if (
        !Number.isFinite(patch.defaultTimeoutMs) ||
        patch.defaultTimeoutMs < MIN_TOOL_TIMEOUT_MS ||
        patch.defaultTimeoutMs > MAX_TOOL_TIMEOUT_MS
      ) {
        return Effect.fail(
          new LunaxOsPolicyError({
            operation: "validate_policy",
            detail: `defaultTimeoutMs must be between ${MIN_TOOL_TIMEOUT_MS} and ${MAX_TOOL_TIMEOUT_MS}.`,
          }),
        );
      }
      nextDefaultTimeoutMs = Math.trunc(patch.defaultTimeoutMs);
    }

    return Effect.succeed({
      version: 1,
      scopes: nextScopes,
      maxClipboardChars: nextMaxClipboardChars,
      defaultTimeoutMs: nextDefaultTimeoutMs,
      updatedAt: updatedAtIso,
    } satisfies LunaxOsPolicy);
  });
}

export function redactSecretString(value: string, maxChars = MAX_AUDIT_STRING_CHARS): string {
  let sanitized = value;
  for (const [pattern, replacement] of SECRET_VALUE_PATTERNS) {
    sanitized = sanitized.replace(pattern, replacement);
  }
  if (sanitized.length > maxChars) {
    return `${sanitized.slice(0, maxChars)}... [truncated len=${value.length}]`;
  }
  return sanitized;
}

function redactValue(
  value: unknown,
  tool: string,
  keyName: string | null,
  depth: number,
  seen: WeakSet<object>,
): unknown {
  if (keyName !== null) {
    if (SENSITIVE_KEY_PATTERN.test(keyName)) {
      return "[REDACTED]";
    }
    if (
      (CLIPBOARD_TOOLS.has(tool) && CLIPBOARD_VALUE_KEYS.has(keyName)) ||
      keyName.toLowerCase().includes("clipboard")
    ) {
      const length = typeof value === "string" ? value.length : 0;
      return `[REDACTED:clipboard len=${length}]`;
    }
  }

  if (value === null || value === undefined) return value;
  if (typeof value === "boolean" || typeof value === "number") return value;
  if (typeof value === "string") {
    return redactSecretString(value);
  }
  if (typeof value !== "object") {
    return String(value);
  }
  if (seen.has(value)) {
    return "[CIRCULAR]";
  }
  if (depth >= MAX_AUDIT_DEPTH) {
    return "[MAX_DEPTH]";
  }

  seen.add(value);
  if (Array.isArray(value)) {
    const items = value
      .slice(0, MAX_AUDIT_ARRAY_ITEMS)
      .map((entry) => redactValue(entry, tool, null, depth + 1, seen));
    if (value.length > MAX_AUDIT_ARRAY_ITEMS) {
      items.push(`[+${value.length - MAX_AUDIT_ARRAY_ITEMS} more]`);
    }
    return items;
  }

  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    out[k] = redactValue(v, tool, k, depth + 1, seen);
  }
  return out;
}

export function redactAuditArgs(
  tool: string,
  args: Record<string, unknown> | undefined,
): Record<string, unknown> {
  if (!args || typeof args !== "object" || Array.isArray(args)) {
    return {};
  }
  const seen = new WeakSet<object>();
  const redacted = redactValue(args, tool, null, 0, seen);
  return typeof redacted === "object" && redacted !== null && !Array.isArray(redacted)
    ? (redacted as Record<string, unknown>)
    : {};
}

export interface LunaxOsStoragePaths {
  readonly baseDir: string;
  readonly policyPath: string;
  readonly auditPath: string;
}

function resolveDefaultLunaxHomeDir(path: Path.Path, serverBaseDir?: string): string {
  if (serverBaseDir) {
    if (path.basename(serverBaseDir) === ".lunax") {
      return serverBaseDir;
    }
    const parent = path.dirname(serverBaseDir);
    if (path.basename(parent) === ".lunax") {
      return parent;
    }
    return serverBaseDir;
  }
  return path.join(NodeOS.homedir(), ".lunax");
}

export interface LunaxOsPolicyStoreOptions {
  readonly policyPath?: string | undefined;
  readonly auditPath?: string | undefined;
  readonly baseDir?: string | undefined;
}

export interface LunaxOsAuditAppendInput {
  readonly tool: string;
  readonly scope: LunaxOsPermissionScope | null;
  readonly args: Record<string, unknown> | undefined;
  readonly decision: LunaxOsAuditDecision;
  readonly reason: string;
  readonly durationMs: number;
  readonly outcome: LunaxOsAuditOutcome;
  readonly error?: string | undefined;
  readonly caller?: string | undefined;
}

export interface LunaxOsAuditQueryResult {
  readonly entries: ReadonlyArray<LunaxOsAuditEntry>;
  readonly total: number;
  readonly limit: number;
  readonly auditPath: string;
}

export interface LunaxOsPolicyStoreShape {
  readonly paths: LunaxOsStoragePaths;
  readonly getPolicy: Effect.Effect<LunaxOsPolicy, LunaxOsPolicyError>;
  readonly updatePolicy: (
    patch: LunaxOsPolicyPatch,
  ) => Effect.Effect<LunaxOsPolicy, LunaxOsPolicyError>;
  readonly evaluate: (
    scope: LunaxOsPermissionScope,
    options?: { readonly approved?: boolean | undefined },
  ) => Effect.Effect<LunaxOsPermissionDecision, LunaxOsPolicyError>;
  readonly appendAudit: (
    input: LunaxOsAuditAppendInput,
  ) => Effect.Effect<LunaxOsAuditEntry, LunaxOsPolicyError>;
  readonly readAudit: (
    limit?: number,
  ) => Effect.Effect<LunaxOsAuditQueryResult, LunaxOsPolicyError>;
}

export const makeLunaxOsPolicyStore = Effect.fn("lunaxOs.policy.makeStore")(function* (
  options: LunaxOsPolicyStoreOptions = {},
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const fsContext = yield* Effect.context<FileSystem.FileSystem | Path.Path>();
  const policySemaphore = Semaphore.makeUnsafe(1);
  const auditSemaphore = Semaphore.makeUnsafe(1);
  let auditSequence = 0;

  const baseDir = resolveDefaultLunaxHomeDir(path, options.baseDir);
  const paths: LunaxOsStoragePaths = {
    baseDir,
    policyPath: options.policyPath ?? path.join(baseDir, LUNAX_OS_POLICY_FILENAME),
    auditPath: options.auditPath ?? path.join(baseDir, LUNAX_OS_AUDIT_FILENAME),
  };

  const readPolicyUnlocked = Effect.fn("lunaxOs.policy.readUnlocked")(function* () {
    const exists = yield* fs.exists(paths.policyPath).pipe(
      Effect.mapError(
        (cause) =>
          new LunaxOsPolicyError({
            operation: "read_policy",
            detail: `Failed to check policy file ${paths.policyPath}.`,
            cause,
          }),
      ),
    );
    if (!exists) {
      return DEFAULT_LUNAX_OS_POLICY;
    }
    const text = yield* fs.readFileString(paths.policyPath).pipe(
      Effect.mapError(
        (cause) =>
          new LunaxOsPolicyError({
            operation: "read_policy",
            detail: `Failed to read policy file ${paths.policyPath}.`,
            cause,
          }),
      ),
    );
    const decoded = decodePersistedPolicyExit(text);
    if (Exit.isFailure(decoded)) {
      return DEFAULT_LUNAX_OS_POLICY;
    }
    return normalizeLunaxOsPolicy(decoded.value);
  });

  const writePolicyUnlocked = Effect.fn("lunaxOs.policy.writeUnlocked")(function* (
    policy: LunaxOsPolicy,
  ) {
    const serialized = yield* encodePolicyPretty(policy).pipe(
      Effect.mapError(
        (cause) =>
          new LunaxOsPolicyError({
            operation: "write_policy",
            detail: "Failed to serialize policy JSON.",
            cause,
          }),
      ),
    );
    yield* writeFileStringAtomically({
      filePath: paths.policyPath,
      contents: `${serialized}\n`,
    }).pipe(
      Effect.provide(fsContext),
      Effect.mapError(
        (cause) =>
          new LunaxOsPolicyError({
            operation: "write_policy",
            detail: `Failed to persist policy file ${paths.policyPath}.`,
            cause,
          }),
      ),
    );
    return policy;
  });

  const getPolicy: Effect.Effect<LunaxOsPolicy, LunaxOsPolicyError> =
    policySemaphore.withPermits(1)(readPolicyUnlocked());

  const updatePolicy = Effect.fn("lunaxOs.policy.update")(function* (patch: LunaxOsPolicyPatch) {
    return yield* policySemaphore.withPermits(1)(
      Effect.gen(function* () {
        const current = yield* readPolicyUnlocked();
        const nowMs = yield* Clock.currentTimeMillis;
        const updatedAtIso = DateTime.formatIso(DateTime.makeUnsafe(nowMs));
        const next = yield* applyLunaxOsPolicyPatch(current, patch, updatedAtIso);
        return yield* writePolicyUnlocked(next);
      }),
    );
  });

  const evaluate = Effect.fn("lunaxOs.policy.evaluate")(function* (
    scope: LunaxOsPermissionScope,
    evalOptions?: { readonly approved?: boolean | undefined },
  ) {
    const policy = yield* getPolicy;
    return evaluateLunaxOsPermission(policy, scope, evalOptions);
  });

  const appendAudit = Effect.fn("lunaxOs.policy.appendAudit")(function* (
    input: LunaxOsAuditAppendInput,
  ) {
    return yield* auditSemaphore.withPermits(1)(
      Effect.gen(function* () {
        const nowMs = yield* Clock.currentTimeMillis;
        auditSequence += 1;
        const entry: LunaxOsAuditEntry = {
          id: `audit-${nowMs.toString(36)}-${auditSequence.toString(36)}`,
          timestamp: DateTime.formatIso(DateTime.makeUnsafe(nowMs)),
          tool: input.tool,
          scope: input.scope,
          args: redactAuditArgs(input.tool, input.args),
          decision: input.decision,
          reason: input.reason,
          durationMs: Math.max(0, Math.round(input.durationMs)),
          outcome: input.outcome,
          ...(input.error !== undefined ? { error: redactSecretString(input.error, 512) } : {}),
          ...(input.caller !== undefined ? { caller: input.caller } : {}),
        };
        const line = yield* encodeAuditEntryJson(entry).pipe(
          Effect.mapError(
            (cause) =>
              new LunaxOsPolicyError({
                operation: "write_audit",
                detail: "Failed to serialize audit log entry.",
                cause,
              }),
          ),
        );
        yield* fs.makeDirectory(path.dirname(paths.auditPath), { recursive: true }).pipe(
          Effect.mapError(
            (cause) =>
              new LunaxOsPolicyError({
                operation: "write_audit",
                detail: `Failed to ensure audit directory for ${paths.auditPath}.`,
                cause,
              }),
          ),
        );
        yield* fs.writeFileString(paths.auditPath, `${line}\n`, { flag: "a" }).pipe(
          Effect.mapError(
            (cause) =>
              new LunaxOsPolicyError({
                operation: "write_audit",
                detail: `Failed to append audit entry to ${paths.auditPath}.`,
                cause,
              }),
          ),
        );
        return entry;
      }),
    );
  });

  const readAudit = Effect.fn("lunaxOs.policy.readAudit")(function* (limit?: number) {
    const boundedLimit = clampFiniteInt(limit, DEFAULT_AUDIT_LIMIT, 1, MAX_AUDIT_LIMIT);
    return yield* auditSemaphore.withPermits(1)(
      Effect.gen(function* () {
        const exists = yield* fs.exists(paths.auditPath).pipe(
          Effect.mapError(
            (cause) =>
              new LunaxOsPolicyError({
                operation: "read_audit",
                detail: `Failed to check audit log ${paths.auditPath}.`,
                cause,
              }),
          ),
        );
        if (!exists) {
          return {
            entries: [],
            total: 0,
            limit: boundedLimit,
            auditPath: paths.auditPath,
          } satisfies LunaxOsAuditQueryResult;
        }
        const raw = yield* fs.readFileString(paths.auditPath).pipe(
          Effect.mapError(
            (cause) =>
              new LunaxOsPolicyError({
                operation: "read_audit",
                detail: `Failed to read audit log ${paths.auditPath}.`,
                cause,
              }),
          ),
        );
        const parsed: Array<LunaxOsAuditEntry> = [];
        for (const rawLine of raw.split(/\r?\n/)) {
          const line = rawLine.trim();
          if (line.length === 0) continue;
          const decoded = decodeAuditEntryExit(line);
          if (Exit.isSuccess(decoded)) {
            parsed.push(decoded.value);
          }
        }
        const total = parsed.length;
        const recent = parsed.slice(-boundedLimit).reverse();
        return {
          entries: recent,
          total,
          limit: boundedLimit,
          auditPath: paths.auditPath,
        } satisfies LunaxOsAuditQueryResult;
      }),
    );
  });

  return {
    paths,
    getPolicy,
    updatePolicy,
    evaluate,
    appendAudit,
    readAudit,
  } satisfies LunaxOsPolicyStoreShape;
});
