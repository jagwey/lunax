// @effect-diagnostics nodeBuiltinImport:off -- Synchronous node:sqlite database handle & local file bootstrap.
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import * as NodeSqlite from "node:sqlite";

import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";

import { ServerConfig } from "../config.ts";
import { resolveLunaxHomeDir } from "./LunaxBrain.ts";

export const MEMORY_KINDS = ["preference", "goal", "decision", "fact", "task"] as const;
export type LunaxMemoryKind = (typeof MEMORY_KINDS)[number];

export const LunaxMemoryKindSchema = Schema.Literals(MEMORY_KINDS);

const MEMORY_SOURCES = ["manual", "brain_seed", "agent", "routine"] as const;
export type LunaxMemorySource = (typeof MEMORY_SOURCES)[number];

export const LunaxMemorySourceSchema = Schema.Literals(MEMORY_SOURCES);

export interface LunaxMemoryRecord {
  readonly id: string;
  readonly kind: LunaxMemoryKind;
  readonly title: string;
  readonly content: string;
  readonly tags: ReadonlyArray<string>;
  readonly importance: number;
  readonly source: LunaxMemorySource;
  readonly dedupeKey: string;
  readonly topicKey: string | null;
  readonly accessCount: number;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly lastAccessedAt: string | null;
}

export interface LunaxMemoryUpsertInput {
  readonly id?: string | undefined;
  readonly kind?: LunaxMemoryKind | undefined;
  readonly title?: string | undefined;
  readonly content: string;
  readonly tags?: ReadonlyArray<string> | undefined;
  readonly importance?: number | undefined;
  readonly source?: LunaxMemorySource | undefined;
  readonly dedupeKey?: string | undefined;
  readonly topicKey?: string | undefined;
  readonly supersedesId?: string | undefined;
}

export interface LunaxMemoryQuery {
  readonly query?: string | undefined;
  readonly kind?: LunaxMemoryKind | undefined;
  readonly tag?: string | undefined;
  readonly limit?: number | undefined;
}

export interface LunaxMemoryRecallOptions {
  readonly limit?: number | undefined;
  readonly maxChars?: number | undefined;
}

export interface LunaxMemoryStats {
  readonly total: number;
  readonly byKind: Readonly<Record<LunaxMemoryKind, number>>;
  readonly dbPath: string;
  readonly brainSeeded: boolean;
}

export class LunaxMemoryStoreError extends Schema.TaggedError<LunaxMemoryStoreError>()(
  "LunaxMemoryStoreError",
  {
    operation: Schema.String,
    detail: Schema.String,
  },
) {
  override get message(): string {
    return `${this.operation}: ${this.detail}`;
  }
}

export interface LunaxMemoryStoreShape {
  readonly list: (
    query?: LunaxMemoryQuery,
  ) => Effect.Effect<ReadonlyArray<LunaxMemoryRecord>, LunaxMemoryStoreError>;
  readonly upsert: (
    input: LunaxMemoryUpsertInput,
  ) => Effect.Effect<
    { readonly record: LunaxMemoryRecord; readonly created: boolean },
    LunaxMemoryStoreError
  >;
  readonly remove: (id: string) => Effect.Effect<boolean, LunaxMemoryStoreError>;
  readonly recallForPrompt: (
    prompt: string,
    options?: LunaxMemoryRecallOptions,
  ) => Effect.Effect<ReadonlyArray<LunaxMemoryRecord>, LunaxMemoryStoreError>;
  readonly stats: Effect.Effect<LunaxMemoryStats, LunaxMemoryStoreError>;
}

export class LunaxMemoryStore extends Context.Service<LunaxMemoryStore, LunaxMemoryStoreShape>()(
  "t3/orchestration-v2/LunaxMemoryStore",
) {}

export interface LunaxMemoryStoreConfig {
  readonly dbPath: string;
  readonly brainPath?: string | null | undefined;
}

interface MemoryRow {
  readonly id: string;
  readonly kind: string;
  readonly title: string;
  readonly content: string;
  readonly tags_json: string;
  readonly importance: number;
  readonly source: string;
  readonly dedupe_key: string;
  readonly topic_key: string | null;
  readonly access_count: number;
  readonly created_at: string;
  readonly updated_at: string;
  readonly last_accessed_at: string | null;
  readonly bm25_score?: number;
}

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;
const MAX_CONTENT_CHARS = 4_000;
const MAX_TITLE_CHARS = 180;
const MAX_TAGS = 16;

const clampImportance = (value: number | undefined): number => {
  if (typeof value !== "number" || !Number.isFinite(value)) return 0.6;
  return Math.round(Math.min(1, Math.max(0.1, value)) * 100) / 100;
};

const normalizeTags = (tags: ReadonlyArray<string> | undefined): ReadonlyArray<string> => {
  if (!tags) return [];
  const seen = new Set<string>();
  const normalized: string[] = [];
  for (const raw of tags) {
    const clean = raw.trim().toLowerCase().replace(/\s+/g, "-").slice(0, 48);
    if (clean.length > 0 && !seen.has(clean)) {
      seen.add(clean);
      normalized.push(clean);
      if (normalized.length >= MAX_TAGS) break;
    }
  }
  return normalized;
};

const deriveTitle = (content: string, explicitTitle: string | undefined): string => {
  const trimmed = explicitTitle?.trim();
  if (trimmed && trimmed.length > 0) return trimmed.slice(0, MAX_TITLE_CHARS);
  const firstLine = content
    .split(/\r?\n/)[0]
    ?.replace(/^#+\s*/, "")
    .replace(/^[-*]\s+/, "")
    .trim();
  if (firstLine && firstLine.length > 0) {
    return firstLine.length <= 96 ? firstLine : `${firstLine.slice(0, 93).trimEnd()}...`;
  }
  return "Lunax memory";
};

const computeDedupeKey = (
  kind: LunaxMemoryKind,
  title: string,
  content: string,
  explicitKey: string | undefined,
): string => {
  const custom = explicitKey?.trim();
  if (custom && custom.length > 0) return custom.slice(0, 128);
  const canonical = `${kind}|${title.toLowerCase().replace(/\s+/g, " ").trim()}|${content
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim()}`;
  return NodeCrypto.createHash("sha256").update(canonical).digest("hex").slice(0, 32);
};

const normalizeTopicKey = (topicKey: string | undefined): string | null => {
  const clean = topicKey
    ?.trim()
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/[^a-z0-9._:-]/g, "")
    .slice(0, 96);
  return clean && clean.length > 0 ? clean : null;
};

const rowToRecord = (row: MemoryRow): LunaxMemoryRecord => {
  let tags: ReadonlyArray<string> = [];
  try {
    const parsed = JSON.parse(row.tags_json) as unknown;
    if (Array.isArray(parsed)) {
      tags = parsed.filter((item): item is string => typeof item === "string");
    }
  } catch {
    tags = [];
  }
  const kind = MEMORY_KINDS.includes(row.kind as LunaxMemoryKind)
    ? (row.kind as LunaxMemoryKind)
    : "fact";
  const source = MEMORY_SOURCES.includes(row.source as LunaxMemorySource)
    ? (row.source as LunaxMemorySource)
    : "manual";
  return {
    id: row.id,
    kind,
    title: row.title,
    content: row.content,
    tags,
    importance: row.importance,
    source,
    dedupeKey: row.dedupe_key,
    topicKey: row.topic_key ?? null,
    accessCount: row.access_count,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastAccessedAt: row.last_accessed_at ?? null,
  };
};

const recencyFactor = (isoTimestamp: string, nowMs: number): number => {
  const parsed = Date.parse(isoTimestamp);
  if (!Number.isFinite(parsed)) return 0.5;
  const ageDays = Math.max(0, (nowMs - parsed) / 86_400_000);
  // Half-life ~30 days.
  return 1 / (1 + ageDays / 30);
};

const STOP_WORDS: ReadonlySet<string> = new Set([
  "bir",
  "ve",
  "bu",
  "icin",
  "ile",
  "de",
  "da",
  "the",
  "and",
  "for",
  "with",
  "that",
  "this",
  "is",
  "are",
]);

const TURKISH_CHAR_MAP: Readonly<Record<string, string>> = {
  ç: "c",
  ğ: "g",
  ı: "i",
  İ: "i",
  ö: "o",
  ş: "s",
  ü: "u",
};

const foldLexicalText = (text: string): string =>
  text
    .replace(/[çğıİöşü]/g, (ch) => TURKISH_CHAR_MAP[ch] ?? ch)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

const LIGHT_SUFFIXES: ReadonlyArray<string> = [
  "larinda",
  "lerinde",
  "larindan",
  "lerinden",
  "larina",
  "lerine",
  "larini",
  "lerini",
  "imizda",
  "imizde",
  "indan",
  "inden",
  "undan",
  "unden",
  "inda",
  "inde",
  "unda",
  "unde",
  "nda",
  "nde",
  "dan",
  "den",
  "tan",
  "ten",
  "lar",
  "ler",
  "nin",
  "nun",
  "ina",
  "ine",
  "ini",
  "unu",
  "da",
  "de",
  "ta",
  "te",
  "in",
  "un",
  "im",
  "si",
  "su",
  "tion",
  "ment",
  "ness",
  "able",
  "ible",
  "ing",
  "ies",
  "ied",
  "ed",
  "es",
  "ly",
  "s",
  "i",
  "u",
  "a",
  "e",
];

const stemToken = (token: string): string => {
  if (token.length <= 4) return token;
  for (const suffix of LIGHT_SUFFIXES) {
    if (token.endsWith(suffix) && token.length - suffix.length >= 4) {
      return token.slice(0, token.length - suffix.length);
    }
  }
  return token;
};

const buildFeatureVector = (text: string): Map<string, number> => {
  const folded = foldLexicalText(text);
  const rawTokens = folded.match(/[a-z0-9_-]{2,}/g) ?? [];
  const vec = new Map<string, number>();
  const add = (feature: string, weight: number) => {
    vec.set(feature, (vec.get(feature) ?? 0) + weight);
  };

  for (const raw of rawTokens) {
    const clean = raw.replace(/^[_-]+|[_-]+$/g, "");
    if (clean.length < 2 || STOP_WORDS.has(clean)) continue;
    add(`tok:${clean}`, 1.5);
    const stem = stemToken(clean);
    if (stem.length >= 3) {
      add(`stem:${stem}`, 2.0);
    }
    const padded = `^${clean}$`;
    for (let i = 0; i <= padded.length - 3; i += 1) {
      add(`tri:${padded.slice(i, i + 3)}`, 1.0);
    }
  }
  return vec;
};

/**
 * Pure-TS deterministic normalized char-trigram + stem cosine similarity in [0, 1].
 * Resilient to Turkish agglutinative inflections (e.g. "veritabanı" <-> "veritabanında").
 */
export function lexicalSemanticScore(query: string, document: string): number {
  const qVec = buildFeatureVector(query);
  if (qVec.size === 0) return 0;
  const dVec = buildFeatureVector(document);
  if (dVec.size === 0) return 0;

  let dot = 0;
  let qNormSq = 0;
  for (const [feature, qWeight] of qVec) {
    qNormSq += qWeight * qWeight;
    const dWeight = dVec.get(feature);
    if (dWeight !== undefined) {
      dot += qWeight * dWeight;
    }
  }
  if (dot <= 0) return 0;

  let dNormSq = 0;
  for (const dWeight of dVec.values()) {
    dNormSq += dWeight * dWeight;
  }
  const denom = Math.sqrt(qNormSq) * Math.sqrt(dNormSq);
  return denom > 0 ? Math.min(1, dot / denom) : 0;
}

export const buildFtsMatchQuery = (rawQuery: string): string | null => {
  const rawTokens = rawQuery.toLowerCase().match(/[\p{L}\p{N}_-]{2,}/gu);
  if (!rawTokens || rawTokens.length === 0) return null;
  const filtered: string[] = [];
  const seen = new Set<string>();
  for (const token of rawTokens) {
    const folded = foldLexicalText(token);
    if (STOP_WORDS.has(folded)) continue;
    if (seen.has(token)) continue;
    seen.add(token);
    filtered.push(token);
    if (filtered.length >= 8) break;
  }
  if (filtered.length === 0) return null;
  return filtered.map((token) => `"${token.replace(/"/g, "")}"*`).join(" OR ");
};

const parseBrainSeedEntries = (
  markdown: string,
): ReadonlyArray<{
  readonly kind: LunaxMemoryKind;
  readonly title: string;
  readonly content: string;
}> => {
  const entries: Array<{ kind: LunaxMemoryKind; title: string; content: string }> = [];
  const lines = markdown
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("#"));
  for (const line of lines) {
    const clean = line.replace(/^[-*]\s+/, "").trim();
    if (clean.length < 8) continue;
    const lower = clean.toLowerCase();
    const kind: LunaxMemoryKind =
      lower.includes("goal") || lower.includes("hedef") || lower.includes("plan")
        ? "goal"
        : lower.includes("prefer") ||
            lower.includes("tercih") ||
            lower.includes("koru") ||
            lower.includes("tekrarlama")
          ? "preference"
          : "fact";
    entries.push({
      kind,
      title: deriveTitle(clean, undefined),
      content: clean,
    });
  }
  return entries;
};

const initSchema = (db: NodeSqlite.DatabaseSync): void => {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS memory_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS memories (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL CHECK(kind IN ('preference','goal','decision','fact','task')),
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      tags_json TEXT NOT NULL DEFAULT '[]',
      tags_text TEXT NOT NULL DEFAULT '',
      importance REAL NOT NULL DEFAULT 0.6,
      source TEXT NOT NULL DEFAULT 'manual',
      dedupe_key TEXT NOT NULL UNIQUE,
      topic_key TEXT,
      access_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      last_accessed_at TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_memories_kind_updated
      ON memories (kind, updated_at DESC);

    CREATE VIRTUAL TABLE IF NOT EXISTS memories_fts USING fts5(
      title,
      content,
      tags_text,
      content='memories',
      content_rowid='rowid',
      tokenize='unicode61 remove_diacritics 2'
    );

    CREATE TRIGGER IF NOT EXISTS memories_ai AFTER INSERT ON memories BEGIN
      INSERT INTO memories_fts(rowid, title, content, tags_text)
      VALUES (new.rowid, new.title, new.content, new.tags_text);
    END;

    CREATE TRIGGER IF NOT EXISTS memories_ad AFTER DELETE ON memories BEGIN
      INSERT INTO memories_fts(memories_fts, rowid, title, content, tags_text)
      VALUES ('delete', old.rowid, old.title, old.content, old.tags_text);
    END;

    CREATE TRIGGER IF NOT EXISTS memories_au AFTER UPDATE ON memories BEGIN
      INSERT INTO memories_fts(memories_fts, rowid, title, content, tags_text)
      VALUES ('delete', old.rowid, old.title, old.content, old.tags_text);
      INSERT INTO memories_fts(rowid, title, content, tags_text)
      VALUES (new.rowid, new.title, new.content, new.tags_text);
    END;
  `);

  const columns = db.prepare("PRAGMA table_info(memories)").all() as unknown as Array<{
    name?: string;
  }>;
  if (!columns.some((col) => col.name === "topic_key")) {
    db.exec("ALTER TABLE memories ADD COLUMN topic_key TEXT");
  }
  db.exec(
    "CREATE INDEX IF NOT EXISTS idx_memories_topic_key ON memories (topic_key) WHERE topic_key IS NOT NULL",
  );
};

export function formatMemoriesForPrompt(
  memories: ReadonlyArray<LunaxMemoryRecord>,
  maxChars = 2_400,
): string {
  if (memories.length === 0 || maxChars <= 0) return "";
  const lines: string[] = [];
  let used = 0;
  for (const memory of memories) {
    const tagSuffix = memory.tags.length > 0 ? ` [${memory.tags.join(", ")}]` : "";
    const line = `- (${memory.kind}) ${memory.title}${tagSuffix}: ${memory.content}`;
    const candidate = lines.length === 0 ? line : `\n${line}`;
    if (used + candidate.length > maxChars) {
      if (lines.length === 0 && maxChars > 24) {
        lines.push(`${line.slice(0, maxChars - 3).trimEnd()}...`);
      }
      break;
    }
    lines.push(line);
    used += candidate.length;
  }
  return lines.join("\n");
}

const isLunaxMemoryStoreError = Schema.is(LunaxMemoryStoreError);

const makeLunaxMemoryStore = Effect.fn("makeLunaxMemoryStore")(function* (
  config: LunaxMemoryStoreConfig,
) {
  const db = yield* Effect.acquireRelease(
    Effect.try({
      try: () => {
        if (config.dbPath !== ":memory:") {
          NodeFS.mkdirSync(NodePath.dirname(config.dbPath), { recursive: true });
        }
        const handle = new NodeSqlite.DatabaseSync(config.dbPath);
        initSchema(handle);
        return handle;
      },
      catch: (cause) =>
        new LunaxMemoryStoreError({
          operation: "open",
          detail: cause instanceof Error ? cause.message : String(cause),
        }),
    }),
    (handle) =>
      Effect.sync(() => {
        try {
          handle.close();
        } catch {
          // Ignore close errors during shutdown.
        }
      }),
  );

  const runSync = <A>(operation: string, fn: () => A) =>
    Effect.try({
      try: fn,
      catch: (cause) =>
        isLunaxMemoryStoreError(cause)
          ? cause
          : new LunaxMemoryStoreError({
              operation,
              detail: cause instanceof Error ? cause.message : String(cause),
            }),
    });

  const upsertSync = (
    input: LunaxMemoryUpsertInput,
    nowIso: string,
  ): { readonly record: LunaxMemoryRecord; readonly created: boolean } => {
    const content = input.content.trim().slice(0, MAX_CONTENT_CHARS);
    if (content.length === 0) {
      throw new LunaxMemoryStoreError({
        operation: "validate",
        detail: "Memory content cannot be empty.",
      });
    }
    const kind: LunaxMemoryKind = input.kind ?? "fact";
    if (!MEMORY_KINDS.includes(kind)) {
      throw new LunaxMemoryStoreError({
        operation: "validate",
        detail: `Unsupported memory kind: ${String(kind)}`,
      });
    }
    const source: LunaxMemorySource = input.source ?? "manual";
    const title = deriveTitle(content, input.title);
    const tags = normalizeTags(input.tags);
    const tagsJson = JSON.stringify(tags);
    const tagsText = tags.join(" ");
    const importance = clampImportance(input.importance);
    const dedupeKey = computeDedupeKey(kind, title, content, input.dedupeKey);
    const topicKey = normalizeTopicKey(input.topicKey);
    const supersedesId = input.supersedesId?.trim() || undefined;

    if (supersedesId) {
      db.prepare("DELETE FROM memories WHERE id = ?").run(supersedesId);
    }

    let existing: MemoryRow | undefined;
    if (input.id) {
      existing = db
        .prepare("SELECT * FROM memories WHERE id = ? OR dedupe_key = ? LIMIT 1")
        .get(input.id, dedupeKey) as unknown as MemoryRow | undefined;
    } else if (topicKey) {
      existing = db
        .prepare("SELECT * FROM memories WHERE topic_key = ? OR dedupe_key = ? LIMIT 1")
        .get(topicKey, dedupeKey) as unknown as MemoryRow | undefined;
    } else {
      existing = db
        .prepare("SELECT * FROM memories WHERE dedupe_key = ? LIMIT 1")
        .get(dedupeKey) as unknown as MemoryRow | undefined;
    }

    if (existing) {
      const mergedTags = normalizeTags([...rowToRecord(existing).tags, ...tags]);
      const nextImportance =
        input.importance !== undefined ? importance : Math.max(existing.importance, importance);
      const nextTopicKey = topicKey ?? existing.topic_key ?? null;
      // Clear any secondary row that would collide on the updated dedupe_key.
      if (existing.dedupe_key !== dedupeKey) {
        db.prepare("DELETE FROM memories WHERE dedupe_key = ? AND id != ?").run(
          dedupeKey,
          existing.id,
        );
      }
      db.prepare(
        `UPDATE memories
         SET kind = ?, title = ?, content = ?, tags_json = ?, tags_text = ?, importance = ?, source = ?, dedupe_key = ?, topic_key = ?, updated_at = ?
         WHERE id = ?`,
      ).run(
        kind,
        title,
        content,
        JSON.stringify(mergedTags),
        mergedTags.join(" "),
        nextImportance,
        source,
        dedupeKey,
        nextTopicKey,
        nowIso,
        existing.id,
      );
      const updated = db
        .prepare("SELECT * FROM memories WHERE id = ?")
        .get(existing.id) as unknown as MemoryRow;
      return { record: rowToRecord(updated), created: false };
    }

    const id = input.id?.trim() || `mem_${NodeCrypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
    db.prepare(
      `INSERT INTO memories
        (id, kind, title, content, tags_json, tags_text, importance, source, dedupe_key, topic_key, access_count, created_at, updated_at, last_accessed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, NULL)`,
    ).run(
      id,
      kind,
      title,
      content,
      tagsJson,
      tagsText,
      importance,
      source,
      dedupeKey,
      topicKey,
      nowIso,
      nowIso,
    );
    const inserted = db
      .prepare("SELECT * FROM memories WHERE id = ?")
      .get(id) as unknown as MemoryRow;
    return { record: rowToRecord(inserted), created: true };
  };

  // One-time seed migration from ~/.lunax/brain/BRAIN.md if present.
  const seedNowIso = DateTime.formatIso(yield* DateTime.now);
  yield* runSync("seed_brain", () => {
    const seeded = db
      .prepare("SELECT value FROM memory_meta WHERE key = 'brain_seeded_at'")
      .get() as unknown as { value: string } | undefined;
    if (seeded || !config.brainPath) return;
    if (!NodeFS.existsSync(config.brainPath)) return;
    const stat = NodeFS.statSync(config.brainPath);
    if (!stat.isFile() || stat.size === 0 || stat.size > 32_768) return;
    const markdown = NodeFS.readFileSync(config.brainPath, "utf8");
    const entries = parseBrainSeedEntries(markdown);
    for (const entry of entries) {
      upsertSync(
        {
          kind: entry.kind,
          title: entry.title,
          content: entry.content,
          tags: ["brain", "core"],
          importance: 0.85,
          source: "brain_seed",
        },
        seedNowIso,
      );
    }
    db.prepare("INSERT OR REPLACE INTO memory_meta (key, value) VALUES ('brain_seeded_at', ?)").run(
      seedNowIso,
    );
  }).pipe(Effect.ignore);

  const listSync = (
    query: LunaxMemoryQuery = {},
    nowMs: number,
  ): ReadonlyArray<LunaxMemoryRecord> => {
    const limit = Math.min(MAX_LIMIT, Math.max(1, Math.floor(query.limit ?? DEFAULT_LIMIT)));
    const normalizedTag = query.tag?.trim().toLowerCase() || undefined;
    const trimmedQuery = query.query?.trim() || "";

    let rows: MemoryRow[] = [];
    if (trimmedQuery.length > 0) {
      const ftsQuery = buildFtsMatchQuery(trimmedQuery);
      if (ftsQuery) {
        const clauses = ["memories_fts MATCH ?"];
        const params: Array<string | number> = [ftsQuery];
        if (query.kind) {
          clauses.push("m.kind = ?");
          params.push(query.kind);
        }
        params.push(Math.max(limit * 3, 60));
        rows = db
          .prepare(
            `SELECT m.*, bm25(memories_fts, 2.0, 1.0, 1.5) AS bm25_score
             FROM memories_fts
             JOIN memories m ON m.rowid = memories_fts.rowid
             WHERE ${clauses.join(" AND ")}
             ORDER BY bm25_score ASC
             LIMIT ?`,
          )
          .all(...params) as unknown as MemoryRow[];
      }
      if (rows.length === 0) {
        const like = `%${trimmedQuery.toLowerCase()}%`;
        const clauses = [
          "(LOWER(title) LIKE ? OR LOWER(content) LIKE ? OR LOWER(tags_text) LIKE ?)",
        ];
        const params: Array<string | number> = [like, like, like];
        if (query.kind) {
          clauses.push("kind = ?");
          params.push(query.kind);
        }
        params.push(Math.max(limit * 3, 60));
        rows = db
          .prepare(
            `SELECT * FROM memories
             WHERE ${clauses.join(" AND ")}
             ORDER BY importance DESC, updated_at DESC
             LIMIT ?`,
          )
          .all(...params) as unknown as MemoryRow[];
      }
    } else {
      const clauses: string[] = [];
      const params: Array<string | number> = [];
      if (query.kind) {
        clauses.push("kind = ?");
        params.push(query.kind);
      }
      const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
      params.push(Math.max(limit * 3, 100));
      rows = db
        .prepare(
          `SELECT * FROM memories ${whereSql} ORDER BY importance DESC, updated_at DESC LIMIT ?`,
        )
        .all(...params) as unknown as MemoryRow[];
    }

    const scored = rows
      .map((row) => {
        const record = rowToRecord(row);
        if (normalizedTag && !record.tags.includes(normalizedTag)) return null;
        const recency = recencyFactor(record.updatedAt, nowMs);
        // bm25() in SQLite FTS5 is negative (more negative = better match).
        const ftsRelevance =
          typeof row.bm25_score === "number" && Number.isFinite(row.bm25_score)
            ? 1 / (1 + Math.exp(row.bm25_score * 0.25))
            : trimmedQuery.length > 0
              ? 0.5
              : 0;
        const score =
          trimmedQuery.length > 0
            ? ftsRelevance * 0.55 + record.importance * 0.35 + recency * 0.1
            : record.importance * 0.7 + recency * 0.3;
        return { record, score };
      })
      .filter((item): item is { record: LunaxMemoryRecord; score: number } => item !== null)
      .toSorted(
        (a, b) => b.score - a.score || b.record.updatedAt.localeCompare(a.record.updatedAt),
      );

    return scored.slice(0, limit).map((item) => item.record);
  };

  const list: LunaxMemoryStoreShape["list"] = Effect.fn("lunaxMemory.list")(function* (query) {
    const nowMs = yield* Clock.currentTimeMillis;
    return yield* runSync("list", () => listSync(query, nowMs));
  });

  const upsert: LunaxMemoryStoreShape["upsert"] = Effect.fn("lunaxMemory.upsert")(
    function* (input) {
      const nowIso = DateTime.formatIso(yield* DateTime.now);
      return yield* runSync("upsert", () => upsertSync(input, nowIso));
    },
  );

  const remove: LunaxMemoryStoreShape["remove"] = (id) =>
    runSync("remove", () => {
      const result = db.prepare("DELETE FROM memories WHERE id = ?").run(id);
      return Number(result.changes) > 0;
    });

  const recallHybridSync = (
    prompt: string,
    limit: number,
    nowMs: number,
  ): ReadonlyArray<LunaxMemoryRecord> => {
    const trimmedPrompt = prompt.trim();
    if (trimmedPrompt.length === 0) return [];

    const bm25RankById = new Map<string, number>();
    const candidateById = new Map<string, LunaxMemoryRecord>();
    const ftsQuery = buildFtsMatchQuery(trimmedPrompt);
    if (ftsQuery) {
      const ftsRows = db
        .prepare(
          `SELECT m.*, bm25(memories_fts, 2.0, 1.0, 1.5) AS bm25_score
           FROM memories_fts
           JOIN memories m ON m.rowid = memories_fts.rowid
           WHERE memories_fts MATCH ?
           ORDER BY bm25_score ASC
           LIMIT ?`,
        )
        .all(ftsQuery, Math.max(limit * 6, 60)) as unknown as MemoryRow[];
      for (const [index, row] of ftsRows.entries()) {
        const rec = rowToRecord(row);
        bm25RankById.set(rec.id, index);
        candidateById.set(rec.id, rec);
      }
    }

    const poolRows = db
      .prepare("SELECT * FROM memories ORDER BY importance DESC, updated_at DESC LIMIT 250")
      .all() as unknown as MemoryRow[];
    for (const row of poolRows) {
      const rec = rowToRecord(row);
      if (!candidateById.has(rec.id)) {
        candidateById.set(rec.id, rec);
      }
    }

    const semanticThreshold = 0.14;
    const candidates: Array<{
      readonly record: LunaxMemoryRecord;
      readonly bm25Rank: number | undefined;
      readonly semScore: number;
      readonly recency: number;
    }> = [];

    for (const record of candidateById.values()) {
      const bm25Rank = bm25RankById.get(record.id);
      const docText = `${record.title} ${record.content} ${record.tags.join(" ")}`;
      const semScore = lexicalSemanticScore(trimmedPrompt, docText);
      if (bm25Rank === undefined && semScore < semanticThreshold) continue;
      candidates.push({
        record,
        bm25Rank,
        semScore,
        recency: recencyFactor(record.updatedAt, nowMs),
      });
    }

    if (candidates.length === 0) return [];

    const semRankById = new Map<string, number>();
    candidates
      .filter((c) => c.semScore > 0)
      .toSorted((a, b) => b.semScore - a.semScore)
      .forEach((c, idx) => semRankById.set(c.record.id, idx));

    const impRankById = new Map<string, number>();
    candidates
      .toSorted((a, b) => b.record.importance - a.record.importance)
      .forEach((c, idx) => impRankById.set(c.record.id, idx));

    const recencyRankById = new Map<string, number>();
    candidates
      .toSorted((a, b) => b.recency - a.recency)
      .forEach((c, idx) => recencyRankById.set(c.record.id, idx));

    const RRF_K = 12;
    return candidates
      .map((c) => {
        const bm25Term = c.bm25Rank !== undefined ? 0.38 / (RRF_K + c.bm25Rank + 1) : 0;
        const semRank = semRankById.get(c.record.id);
        const semTerm =
          semRank !== undefined
            ? (0.42 * Math.min(1, c.semScore * 2.2)) / (RRF_K + semRank + 1)
            : 0;
        const impRank = impRankById.get(c.record.id) ?? candidates.length;
        const recRank = recencyRankById.get(c.record.id) ?? candidates.length;
        const impTerm = 0.12 / (RRF_K + impRank + 1);
        const recTerm = 0.08 / (RRF_K + recRank + 1);
        return {
          record: c.record,
          semScore: c.semScore,
          rrfScore: bm25Term + semTerm + impTerm + recTerm,
        };
      })
      .toSorted(
        (a, b) =>
          b.rrfScore - a.rrfScore ||
          b.semScore - a.semScore ||
          b.record.importance - a.record.importance ||
          b.record.updatedAt.localeCompare(a.record.updatedAt),
      )
      .slice(0, limit)
      .map((item) => item.record);
  };

  const recallForPrompt: LunaxMemoryStoreShape["recallForPrompt"] = Effect.fn("lunaxMemory.recall")(
    function* (prompt, options) {
      const nowMs = yield* Clock.currentTimeMillis;
      const nowIso = DateTime.formatIso(DateTime.makeUnsafe(nowMs));
      return yield* runSync("recall", () => {
        const limit = Math.min(20, Math.max(1, options?.limit ?? 6));
        const maxChars = options?.maxChars ?? 2_000;
        const matched = recallHybridSync(prompt, limit, nowMs);
        const chosen: LunaxMemoryRecord[] = [];
        const seen = new Set<string>();
        const pushWithinBudget = (records: ReadonlyArray<LunaxMemoryRecord>) => {
          for (const rec of records) {
            if (chosen.length >= limit) break;
            if (seen.has(rec.id)) continue;
            const tentative = [...chosen, rec];
            if (
              formatMemoriesForPrompt(tentative, maxChars).length > maxChars &&
              chosen.length > 0
            ) {
              continue;
            }
            seen.add(rec.id);
            chosen.push(rec);
          }
        };

        pushWithinBudget(matched);
        if (chosen.length < limit) {
          const corePrefs = listSync({ kind: "preference", limit }, nowMs);
          pushWithinBudget(corePrefs);
        }
        if (chosen.length < limit) {
          const coreGoals = listSync({ kind: "goal", limit }, nowMs);
          pushWithinBudget(coreGoals);
        }

        if (chosen.length > 0) {
          const touchStmt = db.prepare(
            "UPDATE memories SET access_count = access_count + 1, last_accessed_at = ? WHERE id = ?",
          );
          for (const rec of chosen) {
            touchStmt.run(nowIso, rec.id);
          }
        }
        return chosen;
      });
    },
  );

  const stats: LunaxMemoryStoreShape["stats"] = runSync("stats", () => {
    const byKind: Record<LunaxMemoryKind, number> = {
      preference: 0,
      goal: 0,
      decision: 0,
      fact: 0,
      task: 0,
    };
    const rows = db
      .prepare("SELECT kind, COUNT(*) AS cnt FROM memories GROUP BY kind")
      .all() as unknown as Array<{ kind: string; cnt: number }>;
    let total = 0;
    for (const row of rows) {
      if (MEMORY_KINDS.includes(row.kind as LunaxMemoryKind)) {
        byKind[row.kind as LunaxMemoryKind] = Number(row.cnt);
        total += Number(row.cnt);
      }
    }
    const seeded = db
      .prepare("SELECT value FROM memory_meta WHERE key = 'brain_seeded_at'")
      .get() as unknown as { value: string } | undefined;
    return {
      total,
      byKind,
      dbPath: config.dbPath,
      brainSeeded: Boolean(seeded),
    };
  });

  return {
    list,
    upsert,
    remove,
    recallForPrompt,
    stats,
  } satisfies LunaxMemoryStoreShape;
});

export const layerFromConfig = (config: LunaxMemoryStoreConfig) =>
  Layer.effect(LunaxMemoryStore, makeLunaxMemoryStore(config));

export const layer = Layer.effect(
  LunaxMemoryStore,
  Effect.gen(function* () {
    const config = yield* ServerConfig;
    const homeDir = resolveLunaxHomeDir(config.baseDir);
    return yield* makeLunaxMemoryStore({
      dbPath: NodePath.join(homeDir, "memory.sqlite"),
      brainPath: NodePath.join(homeDir, "brain", "BRAIN.md"),
    });
  }),
);
