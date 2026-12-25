/** Backup files: the v1 export, restoring v1 or v0.8.0 files, and the untouched 0.8.0 export. */

import { SCHEMA_VERSION } from "../config/tunables";
import { migrateV8 } from "../background/migrate-v8";
import { keepOnDevice } from "../domain/collection-sync";
import type { MarkRecord } from "../domain/marks";
import { libraryOf, rulesOf, settingsOf, syncOf } from "../domain/ops";
import type { Op, StorageState } from "../domain/ops";
import { createRule, normalizeText } from "../domain/rules";
import type { Rule, RuleInput } from "../domain/rules";
import { ALL_SHARD_KEYS, DEFAULT_SETTINGS, KEYS, LEGACY_KEYS, MARK } from "../domain/schema";
import type { AlbumMeta, HistoryShard, Library, Mark, Settings } from "../domain/schema";

export const BACKUP_FORMAT = "block-ome-backup";

export type Backup = {
  format: typeof BACKUP_FORMAT;
  schema: typeof SCHEMA_VERSION;
  exportedAt: string;
  settings: Settings;
  rules: Rule[];
  library: Library;
  erome: unknown;
  marks: Record<string, Mark>;
  /** The Erome user whose collections, likes and reposts the library mirrors. */
  account?: string;
};

export type Restore = {
  rules: Rule[];
  settings: Settings;
  library: Library;
  marks: MarkRecord[];
  account?: string;
};

type Loose = Record<string, unknown>;

function asLoose(value: unknown): Loose {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Loose) : {};
}

function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((entry) => typeof entry === "string") : [];
}

/** Tags and creators as the library's own ops store them: normalised, once each, never blank. */
function normalizedList(value: unknown): string[] {
  return [...new Set(stringList(value).map(normalizeText))].filter(Boolean);
}

/** Every mark across shards, keyed by album id. */
export function allMarks(state: StorageState): Record<string, Mark> {
  const marks: Record<string, Mark> = {};
  for (const key of ALL_SHARD_KEYS) Object.assign(marks, state[key] as HistoryShard | undefined);
  return marks;
}

export function buildBackup(state: StorageState, now: number): Backup {
  const { account } = syncOf(state);
  return {
    format: BACKUP_FORMAT,
    schema: SCHEMA_VERSION,
    exportedAt: new Date(now).toISOString(),
    settings: settingsOf(state),
    rules: rulesOf(state),
    library: libraryOf(state),
    erome: state[KEYS.erome] ?? null,
    marks: allMarks(state),
    ...(account === null ? {} : { account }),
  };
}

/** The file v0.8.0's own export wrote, rebuilt from its untouched storage keys. */
export function buildLegacyBackup(state: StorageState): Loose {
  return { ...asLoose(state[LEGACY_KEYS.config]), history: asLoose(state[LEGACY_KEYS.history]) };
}

export function hasLegacyData(state: StorageState): boolean {
  return state[LEGACY_KEYS.config] !== undefined || state[LEGACY_KEYS.history] !== undefined;
}

function sanitizeSettings(value: unknown): Settings {
  const source = asLoose(value);
  const marks = asLoose(source.marks);
  const highlight = asLoose(source.highlight);
  const nextUp = asLoose(source.nextUp);
  const reelFit = asLoose(source.reelFit);
  const bool = (input: unknown, fallback: boolean) =>
    typeof input === "boolean" ? input : fallback;
  return {
    enabled: bool(source.enabled, DEFAULT_SETTINGS.enabled),
    videosOnly: bool(source.videosOnly, DEFAULT_SETTINGS.videosOnly),
    hiddenMode: source.hiddenMode === "dim" ? "dim" : "hide",
    marks: {
      seen: bool(marks.seen, DEFAULT_SETTINGS.marks.seen),
      opened: bool(marks.opened, DEFAULT_SETTINGS.marks.opened),
    },
    highlight: {
      color:
        typeof highlight.color === "string" && /^#[0-9a-f]{6}$/.test(highlight.color)
          ? highlight.color
          : DEFAULT_SETTINGS.highlight.color,
      strength: [1, 2, 3, 4].includes(Number(highlight.strength))
        ? Number(highlight.strength)
        : DEFAULT_SETTINGS.highlight.strength,
    },
    nextUp: {
      random: bool(nextUp.random, DEFAULT_SETTINGS.nextUp.random),
      catchBackgroundTabs: bool(
        nextUp.catchBackgroundTabs,
        DEFAULT_SETTINGS.nextUp.catchBackgroundTabs,
      ),
      ...(nextUp.skipOpened === false ? { skipOpened: false } : {}),
    },
    ...(source.glass === "flat" ? { glass: "flat" } : {}),
    ...(source.reelFit === undefined
      ? {}
      : {
          reelFit: {
            portrait: reelFit.portrait === "fill" ? "fill" : "fit",
            landscape: reelFit.landscape === "fill" ? "fill" : "fit",
          },
        }),
    ...(source.reelAutoplay === false ? { reelAutoplay: false } : {}),
    ...(source.dailySync === false ? { dailySync: false } : {}),
  };
}

function toRuleInput(source: Loose): RuleInput | null {
  const { kind, on, scope, albumId } = source;
  if (kind !== "block" && kind !== "highlight") return null;
  const user = String(source.user ?? "");
  const word = String(source.word ?? "");
  if (on === "user") return { kind, on, user };
  if (on === "word" && (scope === "title" || scope === "titleAndUser")) {
    return { kind, on, word, scope };
  }
  if (kind !== "block") return null;
  if (on === "userWord") return { kind, on, user, word };
  if (on === "tag") return { kind, on, tag: String(source.tag ?? "") };
  if (on === "album" && typeof albumId === "string") {
    return { kind, on, albumId, title: String(source.title ?? "") };
  }
  return null;
}

function sanitizeRules(value: unknown, now: number): Rule[] {
  const rules = new Map<string, Rule>();
  for (const entry of Array.isArray(value) ? value : []) {
    const source = asLoose(entry);
    const input = toRuleInput(source);
    const createdAt = typeof source.createdAt === "number" ? source.createdAt : now;
    const rule = input && createRule(input, createdAt);
    if (rule && !rules.has(rule.id)) rules.set(rule.id, rule);
  }
  return [...rules.values()];
}

function sanitizeAlbumMeta(value: unknown): Record<string, AlbumMeta> {
  const albumMeta: Record<string, AlbumMeta> = {};
  for (const [albumId, entry] of Object.entries(asLoose(value))) {
    const { title, creator, videos, images, cover, tags, goneAt } = asLoose(entry);
    if (typeof title !== "string" || typeof creator !== "string") continue;
    if (typeof videos !== "number" || typeof images !== "number") continue;
    albumMeta[albumId] = {
      title,
      creator,
      videos,
      images,
      ...(typeof cover === "string" && /^https?:/.test(cover) ? { cover } : {}),
      ...(Array.isArray(tags) ? { tags: stringList(tags) } : {}),
      ...(typeof goneAt === "number" ? { goneAt } : {}),
    };
  }
  return albumMeta;
}

function sanitizeLibrary(value: unknown): Library {
  const source = asLoose(value);
  const collections = (Array.isArray(source.collections) ? source.collections : [])
    .map(asLoose)
    .filter((entry) => typeof entry.id === "string" && typeof entry.name === "string")
    .map((entry) => ({
      id: String(entry.id),
      name: String(entry.name),
      albums: stringList(entry.albums),
      createdAt: typeof entry.createdAt === "number" ? entry.createdAt : 0,
      ...(typeof entry.eromeId === "string" ? { eromeId: entry.eromeId } : {}),
      ...(Array.isArray(entry.pending) ? { pending: stringList(entry.pending) } : {}),
      ...(entry.scope === "device" ? { scope: "device" as const } : {}),
    }));
  const albumTags = Object.fromEntries(
    Object.entries(asLoose(source.albumTags))
      .map(([albumId, tags]) => [albumId, normalizedList(tags)] as const)
      .filter(([, tags]) => tags.length > 0),
  );
  const saved = [...new Set(stringList(source.saved))];
  const followed = normalizedList(source.followed);
  const followPending = normalizedList(source.followPending);
  const library: Library = {
    collections,
    albumTags,
    starredCreators: normalizedList(source.starredCreators),
    pinnedTags: normalizedList(source.pinnedTags),
    albumMeta: sanitizeAlbumMeta(source.albumMeta),
    liked: [...new Set(stringList(source.liked))],
    reposted: [...new Set(stringList(source.reposted))],
    ...(saved.length > 0 ? { saved } : {}),
    ...(followed.length > 0 ? { followed } : {}),
    ...(followPending.length > 0 ? { followPending } : {}),
  };
  return source.liked === undefined ? keepOnDevice(library) : library;
}

function sanitizeMarks(value: unknown): MarkRecord[] {
  const records: MarkRecord[] = [];
  for (const [albumId, mark] of Object.entries(asLoose(value))) {
    if (!Array.isArray(mark) || typeof mark[1] !== "number") continue;
    if (mark[0] === MARK.seen || mark[0] === MARK.opened) {
      records.push({ albumId, state: mark[0], at: mark[1] });
    }
  }
  return records;
}

/** Reads a user-supplied backup file: a v1 backup or a v0.8.0 export. */
export function parseBackup(text: string, now: number): Restore | { error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { error: "This file is not valid JSON." };
  }
  const source = asLoose(parsed);
  if (source.format === BACKUP_FORMAT) {
    return {
      rules: sanitizeRules(source.rules, now),
      settings: sanitizeSettings(source.settings),
      library: sanitizeLibrary(source.library),
      marks: sanitizeMarks(source.marks),
      ...(typeof source.account === "string" ? { account: source.account } : {}),
    };
  }
  if (typeof source.version === "number" || "blockedKeywords" in source || "keywords" in source) {
    return migrateV8(source, source.history, now);
  }
  return { error: "This file is not a block-ome backup." };
}

/** Everything about a sync but the pause Erome asked for, which holds for any library. */
const UNSYNCED = { run: null, isStopped: false, fullAt: 0, refreshAt: 0, last: null };

export function restoreSummary({ rules, marks }: Restore): string {
  return `Restored ${rules.length} rules and ${marks.length} marks`;
}

/**
 * One undoable op: snapshot, replace rules, settings and library, merge marks. The library still
 * belongs to the account it was made on, and has to be synced again before it counts as such.
 */
export function restoreOp(restore: Restore, reason: string): Op {
  return {
    type: "batch",
    ops: [
      { type: "snapshot", reason },
      { type: "setRules", rules: restore.rules },
      { type: "setSettings", patch: restore.settings },
      { type: "setLibrary", library: restore.library },
      { type: "setSync", patch: { ...UNSYNCED, account: restore.account ?? null } },
      { type: "recordMarks", marks: restore.marks },
    ],
  };
}
