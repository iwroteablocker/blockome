/** Pure conversion of v0.8.0 `feedFilterConfig` and `feedFilterHistory` into schema 9 values. */

import {
  DEFAULT_HIGHLIGHT_COLOR,
  HIGHLIGHT_STRENGTH_MAX,
  HIGHLIGHT_STRENGTH_MIN,
} from "../config/tunables";
import { recordMarks } from "../domain/marks";
import type { MarkRecord } from "../domain/marks";
import { createRule, normalizeText, parseUserWord } from "../domain/rules";
import type { Rule, RuleInput, WordScope } from "../domain/rules";
import { DEFAULT_SETTINGS, EMPTY_LIBRARY, KEYS, MARK } from "../domain/schema";
import type { Library, Settings, Snapshot } from "../domain/schema";

type LegacyRecord = Record<string, unknown>;

export type MigratedV8 = {
  settings: Settings;
  rules: Rule[];
  library: Library;
  marks: MarkRecord[];
};

function asRecord(value: unknown): LegacyRecord {
  return value && typeof value === "object" ? (value as LegacyRecord) : {};
}

/** v0.8.0 accepted arrays or newline-separated strings for every list. */
function listOf(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (typeof value === "string") return value.split(/\r?\n/);
  return [];
}

function words(value: unknown): string[] {
  return [...new Set(listOf(value).map(normalizeText).filter(Boolean))];
}

function flag(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function highlightColor(value: unknown): string {
  const color = String(value ?? "").trim();
  return /^#[0-9a-f]{6}$/i.test(color) ? color.toLowerCase() : DEFAULT_HIGHLIGHT_COLOR;
}

function highlightStrength(value: unknown): number {
  const numeric = Number.parseInt(String(value), 10);
  if (!Number.isFinite(numeric)) return DEFAULT_SETTINGS.highlight.strength;
  return Math.min(HIGHLIGHT_STRENGTH_MAX, Math.max(HIGHLIGHT_STRENGTH_MIN, numeric));
}

/**
 * v0.8.0 global toggles become rule scope: with "match usernames" on, a keyword also matched
 * the username, so its words become `titleAndUser` rules. Every listed rule is kept even
 * when a toggle had disabled it; dropping the user's rules would be the worse surprise.
 */
function convertRules(config: LegacyRecord, now: number): Rule[] {
  const scope: WordScope = flag(config.matchUser, true) ? "titleAndUser" : "title";
  const legacyKeywords =
    !Array.isArray(config.blockedKeywords) && config.keywords ? config.keywords : [];
  const inputs: RuleInput[] = [
    ...words(config.blockedUsers).map((user) => ({ kind: "block", on: "user", user }) as const),
    ...words(config.blockedKeywords || legacyKeywords).map(
      (word) => ({ kind: "block", on: "word", word, scope }) as const,
    ),
    ...listOf(config.blockedUserKeywords)
      .map(parseUserWord)
      .filter((pair) => pair !== null)
      .map((pair) => ({ kind: "block", on: "userWord", ...pair }) as const),
    ...words(config.highlightUsers).map(
      (user) => ({ kind: "highlight", on: "user", user }) as const,
    ),
    ...words(config.highlightKeywords).map(
      (word) => ({ kind: "highlight", on: "word", word, scope }) as const,
    ),
  ];
  const byId = new Map<string, Rule>();
  for (const input of inputs) {
    const rule = createRule(input, now);
    if (rule && !byId.has(rule.id)) byId.set(rule.id, rule);
  }
  return [...byId.values()];
}

function convertSettings(config: LegacyRecord): Settings {
  return {
    enabled: flag(config.enabled, DEFAULT_SETTINGS.enabled),
    videosOnly: flag(config.videosOnly, DEFAULT_SETTINGS.videosOnly),
    hiddenMode: flag(config.previewHidden, false) ? "dim" : "hide",
    marks: {
      seen: flag(config.markSeen, DEFAULT_SETTINGS.marks.seen),
      opened: flag(config.markOpened, DEFAULT_SETTINGS.marks.opened),
    },
    highlight: {
      color: highlightColor(config.highlightColor),
      strength: highlightStrength(config.highlightIntensity),
    },
    nextUp: { ...DEFAULT_SETTINGS.nextUp },
  };
}

/** Saved-search categories (name and term both required) become pinned tags, favourites first. */
function convertCategories(value: unknown): string[] {
  const categories = listOf(value)
    .map(asRecord)
    .filter((entry) => normalizeText(entry.name) && normalizeText(entry.term))
    .map((entry) => ({ term: normalizeText(entry.term), favorite: Boolean(entry.favorite) }));
  const ordered = [
    ...categories.filter((entry) => entry.favorite),
    ...categories.filter((entry) => !entry.favorite),
  ];
  return [...new Set(ordered.map((entry) => entry.term))];
}

function convertHistory(value: unknown): MarkRecord[] {
  const records: MarkRecord[] = [];
  for (const [rawId, rawEntry] of Object.entries(asRecord(value))) {
    const albumId = rawId.trim();
    const entry = asRecord(rawEntry);
    const state = Math.min(MARK.opened, Number.parseInt(String(entry.st), 10));
    if (!albumId || !(state >= MARK.seen)) continue;
    const at = typeof entry.ts === "number" && Number.isFinite(entry.ts) ? entry.ts : 0;
    records.push({ albumId, state: state === MARK.opened ? MARK.opened : MARK.seen, at });
  }
  return records;
}

/** Converts legacy values; the caller writes them and never touches the legacy keys. */
export function migrateV8(legacyConfig: unknown, legacyHistory: unknown, now: number): MigratedV8 {
  const config = asRecord(legacyConfig);
  return {
    settings: convertSettings(config),
    rules: convertRules(config, now),
    library: { ...EMPTY_LIBRARY, pinnedTags: convertCategories(config.categories) },
    marks: convertHistory(legacyHistory),
  };
}

/** Storage values for a migrated install, `bo:schema` excluded so the caller writes it last. */
export function migratedStorage(migrated: MigratedV8, now: number): Record<string, unknown> {
  const snapshot: Snapshot = {
    at: now,
    reason: "from v0.8.0",
    rules: migrated.rules,
    settings: migrated.settings,
  };
  return {
    [KEYS.settings]: migrated.settings,
    [KEYS.rules]: { rules: migrated.rules },
    [KEYS.library]: migrated.library,
    [KEYS.snapshots]: [snapshot],
    ...recordMarks({}, migrated.marks).shards,
  };
}
