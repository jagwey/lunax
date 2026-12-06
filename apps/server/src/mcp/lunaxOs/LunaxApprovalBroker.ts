// @effect-diagnostics nodeBuiltinImport:off -- HMAC-SHA256 approval tickets need node:crypto (createHmac/timingSafeEqual/randomBytes).
import * as NodeCrypto from "node:crypto";

import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Deferred from "effect/Deferred";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as PubSub from "effect/PubSub";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";

import { redactAuditArgs, type LunaxOsPermissionScope } from "./LunaxOsPolicy.ts";

const DEFAULT_APPROVAL_TIMEOUT_MS = 60_000;
const DEFAULT_APPROVAL_TICKET_TTL_MS = 120_000;
const MAX_APPROVAL_TIMEOUT_MS = 10 * 60_000;
const MAX_APPROVAL_RECORDS = 200;
const MAX_ARGS_SUMMARY_CHARS = 600;

export type LunaxApprovalStatus = "pending" | "approved" | "rejected" | "expired";
export type LunaxApprovalDecision = "approved" | "rejected";

export interface LunaxApprovalRecord {
  readonly id: string;
  readonly tool: string;
  readonly scope: LunaxOsPermissionScope | string;
  readonly argsSummary: string;
  readonly threadId: string | null;
  readonly source: string;
  readonly status: LunaxApprovalStatus;
  readonly createdAt: string;
  readonly decidedAt: string | null;
  readonly expiresAt: string;
  readonly note: string | null;
}

export interface LunaxApprovalRequestInput {
  readonly tool: string;
  readonly scope: LunaxOsPermissionScope | string;
  readonly argsSummary: string;
  readonly threadId?: string | null | undefined;
  readonly source?: string | undefined;
  readonly timeoutMs?: number | undefined;
}

export interface LunaxApprovalResolution {
  readonly id: string;
  readonly decision: "approved" | "rejected" | "expired";
  /** HMAC ticket, present only when `decision === "approved"`. */
  readonly token: string | null;
  readonly note: string | null;
}

export interface LunaxApprovalDecisionResult {
  readonly approval: LunaxApprovalRecord;
  readonly token: string | null;
}

export interface LunaxApprovalTicketCheck {
  readonly token: string;
  readonly tool: string;
  readonly argsSummary: string;
  readonly threadId?: string | null | undefined;
}

export type LunaxApprovalEvent =
  | { readonly type: "requested"; readonly approval: LunaxApprovalRecord }
  | { readonly type: "decided"; readonly approval: LunaxApprovalRecord }
  | { readonly type: "expired"; readonly approval: LunaxApprovalRecord };

export class LunaxApprovalBrokerError extends Schema.TaggedError<LunaxApprovalBrokerError>()(
  "LunaxApprovalBrokerError",
  {
    code: Schema.Literals(["not_found", "already_decided", "expired", "invalid_input"]),
    message: Schema.String,
  },
) {}

export interface LunaxApprovalBrokerShape {
  /** Creates a pending record, emits an event, and waits for a decision (or timeout → expired). */
  readonly requestApproval: (
    input: LunaxApprovalRequestInput,
  ) => Effect.Effect<LunaxApprovalResolution, LunaxApprovalBrokerError>;
  /** Creates a pending record without waiting (HTTP/UI driven flows). */
  readonly createPendingApproval: (
    input: LunaxApprovalRequestInput,
  ) => Effect.Effect<LunaxApprovalRecord, LunaxApprovalBrokerError>;
  readonly listApprovals: (filter?: {
    readonly status?: LunaxApprovalStatus | undefined;
  }) => Effect.Effect<ReadonlyArray<LunaxApprovalRecord>>;
  readonly decide: (
    id: string,
    decision: LunaxApprovalDecision,
    note?: string | null,
  ) => Effect.Effect<LunaxApprovalDecisionResult, LunaxApprovalBrokerError>;
  readonly subscribeEvents: Stream.Stream<LunaxApprovalEvent>;
  /**
   * Verifies an approval ticket against the exact tool/args/thread it was issued for.
   * Tickets are single-use: a successful verification consumes it.
   */
  readonly verifyTicket: (check: LunaxApprovalTicketCheck) => Effect.Effect<boolean>;
}

// Must match Effect's deterministicKeys rule (`<pkg>/<path>`) for server package `t3`.
export class LunaxApprovalBroker extends Context.Service<
  LunaxApprovalBroker,
  LunaxApprovalBrokerShape
>()("t3/mcp/lunaxOs/LunaxApprovalBroker") {}

export interface LunaxApprovalBrokerOptions {
  /** HMAC secret; a random 32-byte secret is generated when omitted. */
  readonly secret?: string | Uint8Array | undefined;
  readonly defaultTimeoutMs?: number | undefined;
  readonly ticketTtlMs?: number | undefined;
}

const encodeJson = Schema.encodeUnknownExit(Schema.fromJsonString(Schema.Unknown));

function canonicalize(value: unknown, depth = 0): unknown {
  if (depth > 12) return "[depth]";
  if (Array.isArray(value)) return value.map((entry) => canonicalize(entry, depth + 1));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value).toSorted()) {
      out[key] = canonicalize((value as Record<string, unknown>)[key], depth + 1);
    }
    return out;
  }
  return value;
}

function stableJson(value: unknown): string {
  const encoded = encodeJson(canonicalize(value));
  return Exit.isSuccess(encoded) ? encoded.value : String(value);
}

/**
 * Human-readable, redacted argument summary plus a digest of the *raw* args. The digest binds a
 * ticket to the exact payload, so approving `clipboard_set("a")` can't authorize `clipboard_set("b")`.
 */
export function summarizeApprovalArgs(
  tool: string,
  args: Record<string, unknown> | undefined,
): string {
  const raw = args && typeof args === "object" && !Array.isArray(args) ? args : {};
  const redacted = stableJson(redactAuditArgs(tool, raw));
  const digest = NodeCrypto.createHash("sha256").update(stableJson(raw)).digest("hex").slice(0, 16);
  const head =
    redacted.length > MAX_ARGS_SUMMARY_CHARS
      ? `${redacted.slice(0, MAX_ARGS_SUMMARY_CHARS)}…`
      : redacted;
  return `${head} #${digest}`;
}

const isoFromMillis = (ms: number): string => DateTime.formatIso(DateTime.makeUnsafe(ms));

const clampTimeout = (value: number | undefined, fallback: number): number =>
  typeof value === "number" && Number.isFinite(value) && value > 0
    ? Math.min(Math.trunc(value), MAX_APPROVAL_TIMEOUT_MS)
    : fallback;

interface InternalRecord {
  readonly record: LunaxApprovalRecord;
  readonly expiresAtMs: number;
  readonly consumed: boolean;
}

export const makeLunaxApprovalBroker = Effect.fn("lunaxOs.approvalBroker.make")(function* (
  options: LunaxApprovalBrokerOptions = {},
) {
  const secret: Uint8Array =
    options.secret === undefined
      ? NodeCrypto.randomBytes(32)
      : typeof options.secret === "string"
        ? Buffer.from(options.secret, "utf8")
        : options.secret;
  const defaultTimeoutMs = clampTimeout(options.defaultTimeoutMs, DEFAULT_APPROVAL_TIMEOUT_MS);
  const ticketTtlMs = clampTimeout(options.ticketTtlMs, DEFAULT_APPROVAL_TICKET_TTL_MS);

  const recordsRef = yield* Ref.make<ReadonlyMap<string, InternalRecord>>(new Map());
  const waiters = new Map<string, Deferred.Deferred<LunaxApprovalResolution>>();
  const events = yield* PubSub.unbounded<LunaxApprovalEvent>();

  const sign = (
    id: string,
    tool: string,
    argsSummary: string,
    threadId: string | null,
    exp: number,
  ) =>
    NodeCrypto.createHmac("sha256", secret)
      .update([id, tool, argsSummary, threadId ?? "", String(exp)].join("\u001f"))
      .digest("hex");

  const makeToken = (record: LunaxApprovalRecord, expiresAtMs: number): string =>
    `${record.id}.${expiresAtMs}.${sign(record.id, record.tool, record.argsSummary, record.threadId, expiresAtMs)}`;

  const publish = (event: LunaxApprovalEvent) => PubSub.publish(events, event).pipe(Effect.asVoid);

  const resolveWaiter = (resolution: LunaxApprovalResolution) =>
    Effect.suspend(() => {
      const waiter = waiters.get(resolution.id);
      if (!waiter) return Effect.void;
      waiters.delete(resolution.id);
      return Deferred.succeed(waiter, resolution).pipe(Effect.asVoid);
    });

  /** Marks still-pending records whose deadline passed as expired; emits events for them. */
  const sweepExpired = Effect.gen(function* () {
    const now = yield* Clock.currentTimeMillis;
    const expired: Array<LunaxApprovalRecord> = [];
    yield* Ref.update(recordsRef, (current) => {
      let changed = false;
      const next = new Map(current);
      for (const [id, entry] of current) {
        if (entry.record.status === "pending" && now >= entry.expiresAtMs) {
          const record: LunaxApprovalRecord = {
            ...entry.record,
            status: "expired",
            decidedAt: isoFromMillis(now),
          };
          next.set(id, { ...entry, record });
          expired.push(record);
          changed = true;
        }
      }
      return changed ? next : current;
    });
    for (const record of expired) {
      yield* publish({ type: "expired", approval: record });
      yield* resolveWaiter({ id: record.id, decision: "expired", token: null, note: record.note });
    }
  });

  const createPendingWithWaiter = Effect.fn("lunaxOs.approvalBroker.createPending")(function* (
    input: LunaxApprovalRequestInput,
  ) {
    const tool = input.tool.trim();
    if (tool.length === 0) {
      return yield* new LunaxApprovalBrokerError({
        code: "invalid_input",
        message: "Approval request requires a non-empty tool name.",
      });
    }
    yield* sweepExpired;
    const now = yield* Clock.currentTimeMillis;
    const timeoutMs = clampTimeout(input.timeoutMs, defaultTimeoutMs);
    const expiresAtMs = now + timeoutMs;
    const threadId = input.threadId?.trim() || null;
    const record: LunaxApprovalRecord = {
      id: `apr_${NodeCrypto.randomUUID()}`,
      tool,
      scope: input.scope,
      argsSummary: input.argsSummary,
      threadId,
      source: input.source?.trim() || "agent",
      status: "pending",
      createdAt: isoFromMillis(now),
      decidedAt: null,
      expiresAt: isoFromMillis(expiresAtMs),
      note: null,
    };
    const waiter = yield* Deferred.make<LunaxApprovalResolution>();
    waiters.set(record.id, waiter);
    yield* Ref.update(recordsRef, (current) => {
      const next = new Map(current);
      next.set(record.id, { record, expiresAtMs, consumed: false });
      if (next.size > MAX_APPROVAL_RECORDS) {
        // Evict the oldest non-pending records first; never silently drop a pending one.
        for (const [id, entry] of next) {
          if (next.size <= MAX_APPROVAL_RECORDS) break;
          if (entry.record.status !== "pending") next.delete(id);
        }
      }
      return next;
    });
    yield* publish({ type: "requested", approval: record });
    return { record, waiter };
  });

  const createPendingApproval = (input: LunaxApprovalRequestInput) =>
    createPendingWithWaiter(input).pipe(Effect.map(({ record }) => record));

  const decide = Effect.fn("lunaxOs.approvalBroker.decide")(function* (
    id: string,
    decision: LunaxApprovalDecision,
    note?: string | null,
  ) {
    yield* sweepExpired;
    const key = id.trim();
    const current = (yield* Ref.get(recordsRef)).get(key);
    if (!current) {
      return yield* new LunaxApprovalBrokerError({
        code: "not_found",
        message: `Unknown approval request '${key}'.`,
      });
    }
    if (current.record.status === "expired") {
      return yield* new LunaxApprovalBrokerError({
        code: "expired",
        message: `Approval request '${key}' has expired.`,
      });
    }
    if (current.record.status !== "pending") {
      return yield* new LunaxApprovalBrokerError({
        code: "already_decided",
        message: `Approval request '${key}' was already ${current.record.status}.`,
      });
    }
    const now = yield* Clock.currentTimeMillis;
    const trimmedNote =
      typeof note === "string" && note.trim().length > 0 ? note.trim().slice(0, 500) : null;
    const expiresAtMs = decision === "approved" ? now + ticketTtlMs : current.expiresAtMs;
    const record: LunaxApprovalRecord = {
      ...current.record,
      status: decision,
      decidedAt: isoFromMillis(now),
      expiresAt: isoFromMillis(expiresAtMs),
      note: trimmedNote,
    };
    yield* Ref.update(recordsRef, (map) => {
      const next = new Map(map);
      next.set(key, { record, expiresAtMs, consumed: false });
      return next;
    });
    const token = decision === "approved" ? makeToken(record, expiresAtMs) : null;
    yield* publish({ type: "decided", approval: record });
    yield* resolveWaiter({ id: key, decision, token, note: trimmedNote });
    return { approval: record, token } satisfies LunaxApprovalDecisionResult;
  });

  const requestApproval = Effect.fn("lunaxOs.approvalBroker.request")(function* (
    input: LunaxApprovalRequestInput,
  ) {
    // Hold the waiter directly: a decision can land (and remove it from `waiters`) before we await.
    const { record, waiter } = yield* createPendingWithWaiter(input);
    const timeoutMs = clampTimeout(input.timeoutMs, defaultTimeoutMs);
    const outcome = yield* Deferred.await(waiter).pipe(
      Effect.timeoutOption(Duration.millis(timeoutMs)),
    );
    if (Option.isSome(outcome)) return outcome.value;
    // Timed out: sweep marks it expired (deadline == createdAt + timeoutMs) and notifies listeners.
    yield* sweepExpired;
    waiters.delete(record.id);
    return {
      id: record.id,
      decision: "expired",
      token: null,
      note: null,
    } satisfies LunaxApprovalResolution;
  });

  const listApprovals = Effect.fn("lunaxOs.approvalBroker.list")(function* (filter?: {
    readonly status?: LunaxApprovalStatus | undefined;
  }) {
    yield* sweepExpired;
    const records = Array.from((yield* Ref.get(recordsRef)).values(), (entry) => entry.record);
    const filtered = filter?.status ? records.filter((r) => r.status === filter.status) : records;
    return filtered.toReversed();
  });

  const verifyTicket = Effect.fn("lunaxOs.approvalBroker.verifyTicket")(function* (
    check: LunaxApprovalTicketCheck,
  ) {
    const parts = check.token.trim().split(".");
    if (parts.length !== 3) return false;
    const [id, expRaw, signature] = parts as [string, string, string];
    const exp = Number(expRaw);
    if (!Number.isSafeInteger(exp) || !/^[0-9a-f]{64}$/.test(signature)) return false;
    const now = yield* Clock.currentTimeMillis;
    if (now >= exp) return false;
    const threadId = check.threadId?.trim() || null;
    const expected = sign(id, check.tool, check.argsSummary, threadId, exp);
    const a = Buffer.from(expected, "hex");
    const b = Buffer.from(signature, "hex");
    if (a.length !== b.length || !NodeCrypto.timingSafeEqual(a, b)) return false;
    // Single use: atomically consume the approved, unconsumed record.
    return yield* Ref.modify(recordsRef, (current) => {
      const entry = current.get(id);
      if (
        !entry ||
        entry.consumed ||
        entry.record.status !== "approved" ||
        entry.expiresAtMs !== exp ||
        entry.record.tool !== check.tool
      ) {
        return [false, current] as const;
      }
      const next = new Map(current);
      next.set(id, { ...entry, consumed: true });
      return [true, next] as const;
    });
  });

  return LunaxApprovalBroker.of({
    requestApproval,
    createPendingApproval,
    listApprovals,
    decide,
    subscribeEvents: Stream.fromPubSub(events),
    verifyTicket,
  });
});

const layerWithOptions = (options: LunaxApprovalBrokerOptions = {}) =>
  Layer.effect(LunaxApprovalBroker, makeLunaxApprovalBroker(options));

export const layer = layerWithOptions();

/** Deterministic secret + short timeouts for tests. */
export const layerTest = (options: LunaxApprovalBrokerOptions = {}) =>
  layerWithOptions({ secret: "lunax-approval-test-secret", ...options });
