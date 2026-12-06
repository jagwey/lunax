import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import {
  LunaxMemoryKindSchema,
  LunaxMemoryStore,
  type LunaxMemoryKind,
  type LunaxMemoryRecord,
  type LunaxMemoryStoreError,
} from "./LunaxMemoryStore.ts";

export const EpisodicTurnInputSchema = Schema.Struct({
  userText: Schema.String,
  assistantText: Schema.String,
  threadId: Schema.optional(Schema.String),
});
export type EpisodicTurnInput = Schema.Schema.Type<typeof EpisodicTurnInputSchema>;

export const ExtractedMemoryCandidateSchema = Schema.Struct({
  kind: LunaxMemoryKindSchema,
  title: Schema.String,
  content: Schema.String,
  tags: Schema.Array(Schema.String),
  importance: Schema.Number,
  topicKey: Schema.optional(Schema.String),
});
export type ExtractedMemoryCandidate = Schema.Schema.Type<typeof ExtractedMemoryCandidateSchema>;

const decodeCandidate = Schema.decodeUnknownOption(ExtractedMemoryCandidateSchema);
const decodeTurnInput = Schema.decodeUnknownOption(EpisodicTurnInputSchema);

const MAX_EXTRACTED_PER_TURN = 5;
const MIN_CONTENT_LEN = 12;
const MAX_CONTENT_LEN = 400;

interface RulePattern {
  readonly regex: RegExp;
  readonly kind: LunaxMemoryKind;
  readonly importance: number;
  readonly tag: string;
  readonly stripPrefix?: RegExp;
}

const EXPLICIT_DIRECTIVE_RULES: ReadonlyArray<RulePattern> = [
  {
    regex: /\b(?:unutma|hatırla|hatirla)\b/i,
    kind: "preference",
    importance: 0.92,
    tag: "directive",
    stripPrefix:
      /^(?:lütfen\s+|lutfen\s+)?(?:bunu\s+|şunu\s+|sunu\s+)?(?:unutma|hatırla|hatirla)\s*[:,;\-–—]?\s*/i,
  },
  {
    regex: /\b(?:bundan\s+sonra|tercihim)\b/i,
    kind: "preference",
    importance: 0.92,
    tag: "preference",
  },
  {
    regex: /\bremember\s+that\b/i,
    kind: "preference",
    importance: 0.92,
    tag: "directive",
    stripPrefix: /^(?:please\s+)?remember\s+that\s*[:,;\-–—]?\s*/i,
  },
  {
    regex: /\b(?:always\s+use|never\s+use)\b/i,
    kind: "preference",
    importance: 0.94,
    tag: "preference",
  },
];

const DECISION_AND_GOAL_RULES: ReadonlyArray<RulePattern> = [
  {
    regex:
      /\b(?:karar\s+verdik|kararlaştırdık|kararlastirdik|we\s+decided\s+to|decided\s+to\s+use|architecture\s+decision|technical\s+decision)\b/i,
    kind: "decision",
    importance: 0.84,
    tag: "decision",
  },
  {
    regex:
      /\b(?:ana\s+hedefimiz|hedefimiz\s+(?:şu|su|:)|primary\s+goal\s+is|our\s+goal\s+is|milestone\s+goal)\b/i,
    kind: "goal",
    importance: 0.85,
    tag: "goal",
  },
];

const stripCodeBlocks = (text: string): string => text.replace(/```[\s\S]*?```/g, "\n");

const splitCandidateSentences = (text: string): ReadonlyArray<string> => {
  const withoutCode = stripCodeBlocks(text);
  const rawLines = withoutCode.split(/\r?\n/);
  const sentences: string[] = [];
  for (const rawLine of rawLines) {
    const line = rawLine
      .replace(/^#+\s*/, "")
      .replace(/^[-*•]\s+/, "")
      .trim();
    if (line.length === 0 || line.startsWith("/")) continue;
    const parts = line.split(/(?<=[.!])\s+/);
    for (const part of parts) {
      const cleaned = part.trim();
      if (cleaned.length >= MIN_CONTENT_LEN) {
        sentences.push(cleaned);
      }
    }
  }
  return sentences;
};

const inferDirectiveKind = (sentence: string, defaultKind: LunaxMemoryKind): LunaxMemoryKind => {
  const lower = sentence.toLowerCase();
  if (/\b(?:hedef|goal|roadmap|milestone)\b/.test(lower)) return "goal";
  if (/\b(?:karar|decided|decision|mimari|architecture)\b/.test(lower)) return "decision";
  return defaultKind;
};

const makeTitle = (content: string): string => {
  const single = content.replace(/\s+/g, " ").trim();
  return single.length <= 72 ? single : `${single.slice(0, 69).trimEnd()}...`;
};

const deriveTopicKey = (kind: LunaxMemoryKind, content: string): string | undefined => {
  const match = content.match(
    /(?:tercihim|always\s+use|never\s+use|decided\s+to\s+use)\s+([a-zA-Z0-9._-]{3,32})/i,
  );
  if (!match?.[1]) return undefined;
  return `${kind}:${match[1].toLowerCase()}`;
};

/**
 * Pure, schema-validated episodic memory extractor for a completed conversation turn.
 * Detects explicit user directives and clear technical decisions/goals without external LLM calls.
 */
export function extractMemoriesFromTurn(
  rawInput: EpisodicTurnInput,
): ReadonlyArray<ExtractedMemoryCandidate> {
  const parsedInput = decodeTurnInput(rawInput);
  if (Option.isNone(parsedInput)) return [];

  const { userText, assistantText, threadId } = parsedInput.value;
  const results: ExtractedMemoryCandidate[] = [];
  const seenContent = new Set<string>();

  const pushCandidate = (
    sentence: string,
    rule: RulePattern,
    extraTags: ReadonlyArray<string>,
    isExplicitDirective: boolean,
  ) => {
    if (results.length >= MAX_EXTRACTED_PER_TURN) return;
    if (!isExplicitDirective && sentence.endsWith("?")) return;

    const stripped = rule.stripPrefix ? sentence.replace(rule.stripPrefix, "").trim() : sentence;
    const content = (stripped.length >= MIN_CONTENT_LEN ? stripped : sentence)
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, MAX_CONTENT_LEN);
    if (content.length < MIN_CONTENT_LEN) return;

    const dedupeNorm = content.toLowerCase();
    if (seenContent.has(dedupeNorm)) return;

    const kind = isExplicitDirective ? inferDirectiveKind(content, rule.kind) : rule.kind;
    const tags = [
      "auto-learned",
      rule.tag,
      ...extraTags,
      ...(threadId && threadId.trim().length > 0 ? [`thread:${threadId.trim().slice(0, 32)}`] : []),
    ];
    const topicKey = deriveTopicKey(kind, content);
    const candidate = decodeCandidate({
      kind,
      title: makeTitle(content),
      content,
      tags,
      importance: rule.importance,
      ...(topicKey ? { topicKey } : {}),
    });
    if (Option.isSome(candidate)) {
      seenContent.add(dedupeNorm);
      results.push(candidate.value);
    }
  };

  for (const sentence of splitCandidateSentences(userText)) {
    let matchedExplicit = false;
    for (const rule of EXPLICIT_DIRECTIVE_RULES) {
      if (rule.regex.test(sentence)) {
        pushCandidate(sentence, rule, ["user"], true);
        matchedExplicit = true;
        break;
      }
    }
    if (matchedExplicit) continue;
    for (const rule of DECISION_AND_GOAL_RULES) {
      if (rule.regex.test(sentence)) {
        pushCandidate(sentence, rule, ["user"], false);
        break;
      }
    }
  }

  for (const sentence of splitCandidateSentences(assistantText)) {
    for (const rule of DECISION_AND_GOAL_RULES) {
      if (rule.regex.test(sentence)) {
        pushCandidate(sentence, rule, ["assistant"], false);
        break;
      }
    }
  }

  return results;
}

export interface LunaxEpisodicExtractorShape {
  readonly extract: (input: EpisodicTurnInput) => ReadonlyArray<ExtractedMemoryCandidate>;
  readonly recordCompletedTurn: (
    input: EpisodicTurnInput,
  ) => Effect.Effect<ReadonlyArray<LunaxMemoryRecord>, LunaxMemoryStoreError>;
}

export class LunaxEpisodicExtractor extends Context.Service<
  LunaxEpisodicExtractor,
  LunaxEpisodicExtractorShape
>()("t3/orchestration-v2/LunaxEpisodicExtractor") {}

const makeLunaxEpisodicExtractor = Effect.fn("makeLunaxEpisodicExtractor")(function* () {
  const memoryStore = yield* LunaxMemoryStore;

  const recordCompletedTurn: LunaxEpisodicExtractorShape["recordCompletedTurn"] = Effect.fn(
    "lunaxEpisodicExtractor.recordCompletedTurn",
  )(function* (input) {
    const candidates = extractMemoriesFromTurn(input);
    const saved: LunaxMemoryRecord[] = [];
    for (const candidate of candidates) {
      const result = yield* memoryStore.upsert({
        kind: candidate.kind,
        title: candidate.title,
        content: candidate.content,
        tags: candidate.tags,
        importance: candidate.importance,
        source: "agent",
        topicKey: candidate.topicKey,
      });
      saved.push(result.record);
    }
    return saved;
  });

  return {
    extract: extractMemoriesFromTurn,
    recordCompletedTurn,
  } satisfies LunaxEpisodicExtractorShape;
});

export const layer = Layer.effect(LunaxEpisodicExtractor, makeLunaxEpisodicExtractor());
