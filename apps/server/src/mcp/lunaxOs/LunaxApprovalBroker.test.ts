import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";

import {
  LunaxApprovalBroker,
  layerTest,
  makeLunaxApprovalBroker,
  summarizeApprovalArgs,
  type LunaxApprovalEvent,
} from "./LunaxApprovalBroker.ts";

const baseInput = {
  tool: "lunax_clipboard_set",
  scope: "clipboard_write",
  argsSummary: summarizeApprovalArgs("lunax_clipboard_set", { text: "secret-value" }),
  threadId: "thread-1",
  source: "test",
} as const;

describe("summarizeApprovalArgs", () => {
  it("redacts clipboard text but still binds the exact payload via digest", () => {
    const a = summarizeApprovalArgs("lunax_clipboard_set", { text: "secret-value" });
    const b = summarizeApprovalArgs("lunax_clipboard_set", { text: "secret-valuX" });
    assert.notInclude(a, "secret-value");
    assert.notStrictEqual(a, b);
    // Key order does not matter.
    assert.strictEqual(
      summarizeApprovalArgs("x", { a: 1, b: 2 }),
      summarizeApprovalArgs("x", { b: 2, a: 1 }),
    );
  });
});

describe("LunaxApprovalBroker", () => {
  it.effect("requestApproval resolves with a verifiable single-use ticket on approve", () =>
    Effect.gen(function* () {
      const broker = yield* LunaxApprovalBroker;
      const fiber = yield* broker.requestApproval(baseInput).pipe(Effect.forkChild);
      yield* Effect.yieldNow;
      const pending = yield* broker.listApprovals({ status: "pending" });
      assert.strictEqual(pending.length, 1);
      const record = pending[0]!;
      assert.strictEqual(record.tool, "lunax_clipboard_set");
      assert.strictEqual(record.threadId, "thread-1");

      const decided = yield* broker.decide(record.id, "approved", " fine ");
      assert.strictEqual(decided.approval.status, "approved");
      assert.strictEqual(decided.approval.note, "fine");
      const resolution = yield* Fiber.join(fiber);
      assert.strictEqual(resolution.decision, "approved");
      assert.strictEqual(resolution.id, record.id);
      assert.strictEqual(resolution.token, decided.token);
      const token = resolution.token!;

      // Wrong tool / args / thread are rejected without consuming the ticket.
      assert.isFalse(
        yield* broker.verifyTicket({ ...baseInput, tool: "lunax_clipboard_get", token }),
      );
      assert.isFalse(
        yield* broker.verifyTicket({
          ...baseInput,
          argsSummary: summarizeApprovalArgs("lunax_clipboard_set", { text: "other" }),
          token,
        }),
      );
      assert.isFalse(yield* broker.verifyTicket({ ...baseInput, threadId: "thread-2", token }));
      const tampered = `${token.slice(0, -1)}${token.endsWith("0") ? "1" : "0"}`;
      assert.isFalse(yield* broker.verifyTicket({ ...baseInput, token: tampered }));
      assert.isFalse(yield* broker.verifyTicket({ ...baseInput, token: "garbage" }));

      assert.isTrue(yield* broker.verifyTicket({ ...baseInput, token }));
      // Single use.
      assert.isFalse(yield* broker.verifyTicket({ ...baseInput, token }));
    }).pipe(Effect.provide(layerTest())),
  );

  it.effect("rejection resolves without a token and cannot be re-decided", () =>
    Effect.gen(function* () {
      const broker = yield* LunaxApprovalBroker;
      const fiber = yield* broker.requestApproval(baseInput).pipe(Effect.forkChild);
      yield* Effect.yieldNow;
      const [record] = yield* broker.listApprovals();
      yield* broker.decide(record!.id, "rejected", "no");
      const resolution = yield* Fiber.join(fiber);
      assert.strictEqual(resolution.decision, "rejected");
      assert.isNull(resolution.token);
      assert.strictEqual(resolution.note, "no");

      const again = yield* broker.decide(record!.id, "approved").pipe(Effect.flip);
      assert.strictEqual(again.code, "already_decided");
      const missing = yield* broker.decide("apr_nope", "approved").pipe(Effect.flip);
      assert.strictEqual(missing.code, "not_found");
    }).pipe(Effect.provide(layerTest())),
  );

  it.effect("times out to expired cleanly and emits SSE-style events", () =>
    Effect.gen(function* () {
      const broker = yield* LunaxApprovalBroker;
      const eventsFiber = yield* broker.subscribeEvents.pipe(
        Stream.take(2),
        Stream.runCollect,
        Effect.forkChild,
      );
      yield* Effect.yieldNow;
      const fiber = yield* broker
        .requestApproval({ ...baseInput, timeoutMs: 5_000 })
        .pipe(Effect.forkChild);
      yield* Effect.yieldNow;
      yield* TestClock.adjust("5 seconds");
      const resolution = yield* Fiber.join(fiber);
      assert.strictEqual(resolution.decision, "expired");
      assert.isNull(resolution.token);

      const [record] = yield* broker.listApprovals();
      assert.strictEqual(record!.status, "expired");
      const late = yield* broker.decide(record!.id, "approved").pipe(Effect.flip);
      assert.strictEqual(late.code, "expired");

      const events = Array.from(yield* Fiber.join(eventsFiber)) as Array<LunaxApprovalEvent>;
      assert.deepStrictEqual(
        events.map((event) => event.type),
        ["requested", "expired"],
      );
    }).pipe(Effect.provide(layerTest())),
  );

  it.effect(
    "a decision made the instant the request is published still reaches the requester",
    () =>
      Effect.gen(function* () {
        const broker = yield* LunaxApprovalBroker;
        const requested = yield* broker.subscribeEvents.pipe(Stream.runHead, Effect.forkChild);
        yield* Effect.yieldNow;
        const fiber = yield* broker.requestApproval(baseInput).pipe(Effect.forkChild);
        const event = Option.getOrThrow(yield* Fiber.join(requested));
        yield* broker.decide(event.approval.id, "approved");
        const resolution = yield* Fiber.join(fiber);
        assert.strictEqual(resolution.decision, "approved");
        assert.isNotNull(resolution.token);
      }).pipe(Effect.provide(layerTest())),
  );

  it.effect("approved tickets expire after the ticket TTL", () =>
    Effect.gen(function* () {
      const broker = yield* makeLunaxApprovalBroker({ secret: "s", ticketTtlMs: 1_000 });
      const record = yield* broker.createPendingApproval(baseInput);
      const { token } = yield* broker.decide(record.id, "approved");
      yield* TestClock.adjust("2 seconds");
      assert.isFalse(yield* broker.verifyTicket({ ...baseInput, token: token! }));
    }),
  );

  it.effect("tickets from a broker with a different secret are rejected", () =>
    Effect.gen(function* () {
      const issuer = yield* makeLunaxApprovalBroker({ secret: "issuer" });
      const verifier = yield* makeLunaxApprovalBroker({ secret: "verifier" });
      const record = yield* issuer.createPendingApproval(baseInput);
      const { token } = yield* issuer.decide(record.id, "approved");
      assert.isFalse(yield* verifier.verifyTicket({ ...baseInput, token: token! }));
    }),
  );

  it.effect("rejects empty tool names", () =>
    Effect.gen(function* () {
      const broker = yield* makeLunaxApprovalBroker();
      const error = yield* broker
        .createPendingApproval({ ...baseInput, tool: "  " })
        .pipe(Effect.flip);
      assert.strictEqual(error.code, "invalid_input");
    }),
  );
});
