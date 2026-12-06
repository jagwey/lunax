// @effect-diagnostics nodeBuiltinImport:off -- Test creates isolated temp directories for SQLite verification.
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import {
  LunaxEpisodicExtractor,
  extractMemoriesFromTurn,
  layer as extractorLayer,
} from "./LunaxEpisodicExtractor.ts";
import { LunaxMemoryStore, layerFromConfig } from "./LunaxMemoryStore.ts";

const cleanupDir = (dir: string) => {
  try {
    NodeFS.rmSync(dir, { recursive: true, force: true });
  } catch {
    // Ignore Windows cleanup locks.
  }
};

describe("LunaxEpisodicExtractor", () => {
  it("extracts explicit Turkish/English directives and technical decisions while ignoring chatter", () => {
    const extracted = extractMemoriesFromTurn({
      userText: [
        "Merhaba, nasılsın?",
        "Unutma: test komutlarını her zaman PowerShell üzerinden çalıştır.",
        "Bundan sonra paket yöneticisi olarak pnpm kullan.",
        "Remember that deployments target Windows x64 MSVC first.",
        "Always use Effect.fn for service methods.",
        "Never use Sonnet models in this workspace.",
      ].join("\n"),
      assistantText: [
        "Tamamdır! Ayrıca ekip olarak SQLite FTS5 + RRF mimarisine karar verdik.",
        "Our goal is shipping Lunax 4.4 autonomous workflows with zero regressions.",
        "```ts\n// always use inside code block must be ignored\n```",
      ].join("\n"),
      threadId: "thr_abc123",
    });

    assert.isAtLeast(extracted.length, 4);
    assert.isAtMost(extracted.length, 5);
    assert.isTrue(extracted.some((m) => m.content.includes("PowerShell")));
    assert.isTrue(extracted.some((m) => m.content.includes("pnpm")));
    assert.isTrue(extracted.some((m) => m.content.includes("Windows x64 MSVC")));
    assert.isTrue(extracted.every((m) => m.tags.includes("auto-learned")));
    assert.isTrue(extracted.every((m) => m.tags.includes("thread:thr_abc123")));

    const empty = extractMemoriesFromTurn({
      userText: "Bu dosyanın 12. satırında ne var?",
      assistantText: "12. satırda sadece bir import ifadesi var.",
    });
    assert.equal(empty.length, 0);

    const decisionOnly = extractMemoriesFromTurn({
      userText: "Durumu özetle.",
      assistantText:
        "We decided to use SQLite WAL mode for memory persistence.\nAna hedefimiz düşük gecikmeli yerel ajan deneyimi sunmak.",
    });
    assert.equal(decisionOnly.length, 2);
    assert.equal(decisionOnly[0]?.kind, "decision");
    assert.equal(decisionOnly[1]?.kind, "goal");
  });

  it.effect("persists extracted memories to LunaxMemoryStore with source=agent", () =>
    Effect.gen(function* () {
      const dir = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "lunax-episodic-test-"));
      const dbPath = NodePath.join(dir, "episodic.sqlite");
      const memoryLayer = layerFromConfig({ dbPath, brainPath: null });
      const testLayer = Layer.merge(memoryLayer, extractorLayer.pipe(Layer.provide(memoryLayer)));

      yield* Effect.scoped(
        Effect.gen(function* () {
          const extractor = yield* LunaxEpisodicExtractor;
          const store = yield* LunaxMemoryStore;

          const saved = yield* extractor.recordCompletedTurn({
            userText: "Hatırla: Tercihim her zaman TypeScript strict mode ve Effect v4 kullanmak.",
            assistantText:
              "Kaydettim. We decided to use pure-TS RRF hybrid recall for Turkish queries.",
            threadId: "thr_mem_1",
          });
          assert.equal(saved.length, 2);
          assert.isTrue(saved.every((rec) => rec.source === "agent"));

          const recalled = yield* store.recallForPrompt("TypeScript tercihin nedir?");
          assert.isAtLeast(recalled.length, 1);
          assert.isTrue(recalled.some((rec) => rec.content.includes("TypeScript strict mode")));
        }).pipe(Effect.provide(testLayer)),
      ).pipe(Effect.ensuring(Effect.sync(() => cleanupDir(dir))));
    }),
  );
});
