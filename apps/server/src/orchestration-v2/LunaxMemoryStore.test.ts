// @effect-diagnostics nodeBuiltinImport:off -- Test creates isolated temp directories for SQLite verification.
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { HttpRouter } from "effect/http";

import { makeLunaxMemoryRoutes } from "./LunaxMemoryHttpRoutes.ts";
import {
  LunaxMemoryStore,
  buildFtsMatchQuery,
  formatMemoriesForPrompt,
  layerFromConfig,
  lexicalSemanticScore,
} from "./LunaxMemoryStore.ts";

const makeTempDir = () => NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "lunax-memory-test-"));

const cleanupDir = (dir: string) => {
  try {
    NodeFS.rmSync(dir, { recursive: true, force: true });
  } catch {
    // Ignore Windows transient cleanup errors.
  }
};

describe("LunaxMemoryStore", () => {
  it.effect(
    "seeds once from BRAIN.md, supports FTS5 search, importance ranking, deduplication, and deletion",
    () =>
      Effect.gen(function* () {
        const dir = makeTempDir();
        const dbPath = NodePath.join(dir, "memory.sqlite");
        const brainDir = NodePath.join(dir, "brain");
        const brainPath = NodePath.join(brainDir, "BRAIN.md");
        NodeFS.mkdirSync(brainDir, { recursive: true });
        NodeFS.writeFileSync(
          brainPath,
          [
            "# Lunax ortak beyin",
            "",
            "- Always preserve git worktrees and test results before finishing.",
            "- Primary goal is shipping Lunax 4.3 autonomous workflows cleanly.",
          ].join("\n"),
          "utf8",
        );

        yield* Effect.scoped(
          Effect.gen(function* () {
            const store = yield* LunaxMemoryStore;

            const initialStats = yield* store.stats;
            assert.isTrue(initialStats.brainSeeded);
            assert.equal(initialStats.total, 2);

            // Upsert new typed records
            const pref = yield* store.upsert({
              kind: "preference",
              title: "Model selection rule",
              content: "Never use Sonnet; always use Opus, Neon, Argon, or Sol.",
              tags: ["models", "Policy"],
              importance: 0.95,
            });
            assert.isTrue(pref.created);
            assert.deepEqual(pref.record.tags, ["models", "policy"]);

            // Deduplicate same content + kind & merge new tag
            const deduped = yield* store.upsert({
              kind: "preference",
              title: "Model selection rule",
              content: "Never use Sonnet; always use Opus, Neon, Argon, or Sol.",
              tags: ["orchestration"],
              importance: 0.98,
            });
            assert.isFalse(deduped.created);
            assert.equal(deduped.record.id, pref.record.id);
            assert.deepEqual(deduped.record.tags, ["models", "policy", "orchestration"]);
            assert.equal(deduped.record.importance, 0.98);

            yield* store.upsert({
              kind: "decision",
              title: "Release repository split",
              content:
                "Public binaries publish to jagwey/lunax-releases while source stays private.",
              tags: ["release", "github"],
              importance: 0.85,
            });

            // FTS5 search matches release decision
            const searchHits = yield* store.list({ query: "lunax-releases binaries" });
            assert.isAtLeast(searchHits.length, 1);
            assert.equal(searchHits[0]?.title, "Release repository split");

            // Tag + kind filtering
            const decisions = yield* store.list({ kind: "decision", tag: "github" });
            assert.equal(decisions.length, 1);
            assert.equal(decisions[0]?.kind, "decision");

            // Automatic recall bounds character budget and increments accessCount
            const recalled = yield* store.recallForPrompt("Which model should I pick for coding?", {
              limit: 3,
              maxChars: 420,
            });
            assert.isAtLeast(recalled.length, 1);
            assert.isAtMost(formatMemoriesForPrompt(recalled, 420).length, 420);

            const afterRecall = yield* store.list({ query: "Sonnet" });
            assert.equal(afterRecall[0]?.accessCount, 1);
            assert.isNotNull(afterRecall[0]?.lastAccessedAt);

            // Delete record
            assert.isTrue(yield* store.remove(pref.record.id));
            assert.isFalse(yield* store.remove("mem_does_not_exist"));
            const afterDelete = yield* store.list({ query: "Sonnet" });
            assert.equal(afterDelete.length, 0);
          }).pipe(Effect.provide(layerFromConfig({ dbPath, brainPath }))),
        );

        // Re-opening does NOT duplicate BRAIN.md seed rows
        yield* Effect.scoped(
          Effect.gen(function* () {
            const store = yield* LunaxMemoryStore;
            const reopenedStats = yield* store.stats;
            assert.isTrue(reopenedStats.brainSeeded);
            assert.equal(reopenedStats.total, 3);
          }).pipe(Effect.provide(layerFromConfig({ dbPath, brainPath }))),
        );

        cleanupDir(dir);
      }),
  );

  it.effect("serves GET, POST, and DELETE on /api/lunax/memory", () =>
    Effect.gen(function* () {
      const dir = makeTempDir();
      const dbPath = NodePath.join(dir, "http-memory.sqlite");
      const routesLayer = makeLunaxMemoryRoutes().pipe(
        Layer.provide(layerFromConfig({ dbPath, brainPath: null })),
      );
      const { handler, dispose } = HttpRouter.toWebHandler(routesLayer);

      yield* Effect.ensuring(
        Effect.gen(function* () {
          const postRes = yield* Effect.promise(() =>
            handler(
              new Request("http://localhost/api/lunax/memory", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({
                  kind: "task",
                  title: "Ship 4.3.0",
                  content: "Wire episodic memory and proactive routines for Lunax 4.3.0.",
                  tags: ["stage2", "release"],
                  importance: 0.9,
                }),
              }),
            ),
          );
          assert.equal(postRes.status, 201);
          const postJson = (yield* Effect.promise(() => postRes.json())) as {
            readonly memory: { readonly id: string; readonly title: string };
            readonly created: boolean;
          };
          assert.isTrue(postJson.created);
          assert.equal(postJson.memory.title, "Ship 4.3.0");

          const getRes = yield* Effect.promise(() =>
            handler(new Request("http://localhost/api/lunax/memory?q=proactive&kind=task")),
          );
          assert.equal(getRes.status, 200);
          const getJson = (yield* Effect.promise(() => getRes.json())) as {
            readonly memories: ReadonlyArray<{ readonly id: string }>;
            readonly total: number;
          };
          assert.equal(getJson.total, 1);
          assert.equal(getJson.memories[0]?.id, postJson.memory.id);

          const delRes = yield* Effect.promise(() =>
            handler(
              new Request(`http://localhost/api/lunax/memory/${postJson.memory.id}`, {
                method: "DELETE",
              }),
            ),
          );
          assert.equal(delRes.status, 200);

          const missingRes = yield* Effect.promise(() =>
            handler(
              new Request(`http://localhost/api/lunax/memory/${postJson.memory.id}`, {
                method: "DELETE",
              }),
            ),
          );
          assert.equal(missingRes.status, 404);
        }),
        Effect.promise(() => dispose()).pipe(Effect.ensuring(Effect.sync(() => cleanupDir(dir)))),
      );
    }),
  );

  it.effect(
    "filters Turkish/English stop-words, matches Turkish inflections via hybrid RRF, and supersedes stale topic memories",
    () =>
      Effect.gen(function* () {
        // Stop-word filtering
        const fts = buildFtsMatchQuery("bir ve bu için the and for veritabanı migration");
        assert.isNotNull(fts);
        assert.isFalse(fts!.includes('"bir"'));
        assert.isFalse(fts!.includes('"the"'));
        assert.isTrue(fts!.includes('"veritabanı"*'));
        assert.isTrue(fts!.includes('"migration"*'));
        assert.isNull(buildFtsMatchQuery("bir ve bu the and is are"));

        // Deterministic lexical semantic score matches Turkish inflections
        const inflectionScore = lexicalSemanticScore(
          "veritabanında hangi şema kullanılıyor?",
          "PostgreSQL veritabanı şeması WAL modu ile çalışır.",
        );
        const unrelatedScore = lexicalSemanticScore(
          "veritabanında hangi şema kullanılıyor?",
          "ESP32 RFID kart okuyucu baud hızı 115200.",
        );
        assert.isAbove(inflectionScore, 0.3);
        assert.isAbove(inflectionScore, unrelatedScore * 2);

        const dir = makeTempDir();
        const dbPath = NodePath.join(dir, "hybrid-memory.sqlite");

        yield* Effect.scoped(
          Effect.gen(function* () {
            const store = yield* LunaxMemoryStore;

            const dbMem = yield* store.upsert({
              kind: "decision",
              title: "Veritabanı tercihi",
              content: "Uygulama veritabanı olarak SQLite FTS5 kullanılacak.",
              tags: ["db", "storage"],
              topicKey: "database-engine",
              importance: 0.85,
            });
            assert.isTrue(dbMem.created);
            assert.equal(dbMem.record.topicKey, "database-engine");

            yield* store.upsert({
              kind: "fact",
              title: "Hardware serial rate",
              content: "Arduino serial link uses 115200 baud over USB.",
              tags: ["hardware"],
              importance: 0.9,
            });

            // Recall with Turkish inflected query ("veritabanında") hits "veritabanı" first via RRF
            const recalled = yield* store.recallForPrompt(
              "Bu projede veritabanında ne kullanıyoruz?",
              { limit: 2, maxChars: 1_200 },
            );
            assert.isAtLeast(recalled.length, 1);
            assert.equal(recalled[0]?.id, dbMem.record.id);

            // topicKey replaces stale decision in place without creating a contradictory duplicate
            const updatedDb = yield* store.upsert({
              kind: "decision",
              title: "Veritabanı tercihi (güncel)",
              content: "Uygulama veritabanı artık PostgreSQL 17 kullanıyor.",
              tags: ["postgres"],
              topicKey: "database-engine",
              importance: 0.92,
            });
            assert.isFalse(updatedDb.created);
            assert.equal(updatedDb.record.id, dbMem.record.id);
            assert.include(updatedDb.record.content, "PostgreSQL 17");
            assert.notInclude(updatedDb.record.content, "SQLite");

            // supersedesId removes an old contradicted memory cleanly
            const oldPref = yield* store.upsert({
              kind: "preference",
              title: "Editor theme",
              content: "Use light theme by default.",
              importance: 0.7,
            });
            const newPref = yield* store.upsert({
              kind: "preference",
              title: "Editor theme",
              content: "Always use dark OLED theme.",
              supersedesId: oldPref.record.id,
              importance: 0.9,
            });
            assert.isTrue(newPref.created);
            assert.notEqual(newPref.record.id, oldPref.record.id);

            const allPrefs = yield* store.list({ kind: "preference" });
            assert.equal(allPrefs.length, 1);
            assert.equal(allPrefs[0]?.id, newPref.record.id);
          }).pipe(Effect.provide(layerFromConfig({ dbPath, brainPath: null }))),
        );

        cleanupDir(dir);
      }),
  );
});
