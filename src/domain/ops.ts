/** Every state change as a typed op, applied purely to stored values with an exact inverse. */

import { SNAPSHOT_LIMIT } from "../config/tunables";
import type { Reactions } from "../erome/reactions";
import { applyMirrorOp } from "./account-mirror";
import type { MirrorOp } from "./account-mirror";
import { keepOnDevice, mirrorDialog } from "./collection-sync";
import { applyEromeCacheOp } from "./erome-cache";
import type { EromeCacheOp } from "./erome-cache";
import { applyLibraryOp } from "./library";
import type { LibraryChange, LibraryOp } from "./library";
import { clearMarks, recordMarks, setMarks, shardKeysFor } from "./marks";
import type { MarkChange, MarkEntry, MarkRecord } from "./marks";
import { applyQueueOp } from "./queue";
import type { QueueChange, QueueOp } from "./queue";
import { applyHistoryOp, leftRows } from "./queue-history";
import type { HistoryChange, HistoryOp, QueueLeave } from "./queue-history";
import {
  ALL_SHARD_KEYS,
  DEFAULT_SETTINGS,
  EMPTY_EROME,
  EMPTY_LIBRARY,
  EMPTY_QUEUE,
  EMPTY_QUEUE_HISTORY,
  EMPTY_TAGS,
  KEYS,
} from "./schema";
import type {
  DevState,
  EromeCache,
  HistoryShard,
  Library,
  Queue,
  QueueHistory,
  Settings,
  StoredValues,
  TagCache,
} from "./schema";
import type { Rule } from "./rules";
import { areStarsLinked, EMPTY_SYNC, isOtherAccount } from "./sync";
import type { SyncState } from "./sync";
import { applyTagCacheOp } from "./tag-cache";
import type { TagCacheOp } from "./tag-cache";

export type Op =
  | { type: "addRules"; rules: Rule[] }
  | { type: "removeRules"; ids: string[] }
  | { type: "setRules"; rules: Rule[] }
  | { type: "setSettings"; patch: Partial<Settings> }
  | { type: "recordMarks"; marks: MarkRecord[] }
  | { type: "setMarks"; entries: MarkEntry[] }
  | { type: "clearMarks" }
  | { type: "setLibrary"; library: Library }
  | { type: "snapshot"; reason: string }
  | { type: "setDev"; dev: DevState }
  /** What a page served to `account` shows. It means nothing for another account's library. */
  | { type: "mirrorVisit"; account: string; shown: VisitShown }
  | { type: "setSync"; patch: Partial<SyncState> }
  | { type: "batch"; ops: Op[] }
  | LibraryOp
  | MirrorOp
  | EromeCacheOp
  | TagCacheOp
  | QueueOp
  | QueueLeave
  | HistoryOp;

export type VisitShown = {
  album?: { albumId: string; reactions: Reactions };
  creator?: { name: string; isFollowing: boolean };
};

/** Raw storage values by key, as `storage.local.get` returns them. */
export type StorageState = Record<string, unknown>;
export type OpResult = { writes: StorageState; inverse: Op | null };

const NO_CHANGE: OpResult = { writes: {}, inverse: null };

function read<K extends keyof StoredValues>(
  state: StorageState,
  key: K,
): StoredValues[K] | undefined {
  return state[key] as StoredValues[K] | undefined;
}

export function rulesOf(state: StorageState): Rule[] {
  return read(state, KEYS.rules)?.rules ?? [];
}

export function settingsOf(state: StorageState): Settings {
  return { ...DEFAULT_SETTINGS, ...read(state, KEYS.settings) };
}

export function libraryOf(state: StorageState): Library {
  const stored: Partial<Library> | undefined = read(state, KEYS.library);
  const library = { ...EMPTY_LIBRARY, ...stored };
  return stored && !stored.liked ? keepOnDevice(library) : library;
}

export function eromeOf(state: StorageState): EromeCache {
  return read(state, KEYS.erome) ?? EMPTY_EROME;
}

export function syncOf(state: StorageState): SyncState {
  return { ...EMPTY_SYNC, ...read(state, KEYS.sync) };
}

export function devOf(state: StorageState): DevState {
  return read(state, KEYS.dev) ?? { censored: true };
}

export function queueOf(state: StorageState): Queue {
  return { ...EMPTY_QUEUE, ...read(state, KEYS.queue) };
}

export function queueHistoryOf(state: StorageState): QueueHistory {
  return read(state, KEYS.queueHistory) ?? EMPTY_QUEUE_HISTORY;
}

export function tagCacheOf(state: StorageState): TagCache {
  return read(state, KEYS.tags) ?? EMPTY_TAGS;
}

/** Storage keys an op reads or writes. */
export function keysFor(op: Op): string[] {
  switch (op.type) {
    case "addRules":
    case "removeRules":
    case "setRules":
      return [KEYS.rules];
    case "setSettings":
      return [KEYS.settings];
    case "recordMarks":
      return shardKeysFor(op.marks.map((mark) => mark.albumId));
    case "setMarks":
      return shardKeysFor(op.entries.map(([albumId]) => albumId));
    case "clearMarks":
      return [...ALL_SHARD_KEYS];
    case "setLibrary":
    case "createCollection":
    case "renameCollection":
    case "deleteCollection":
    case "restoreCollection":
    case "scopeCollection":
    case "libraryAdd":
    case "libraryRemove":
    case "libraryRestore":
    case "libraryMeta":
    case "libraryRemember":
    case "albumGone":
    case "collectionWant":
    case "starWant":
    case "mirrorReactions":
    case "mirrorFollow":
    case "mirrorIndex":
    case "mirrorPage":
    case "detachCollection":
      return [KEYS.library];
    case "mirrorVisit":
      return [KEYS.library, KEYS.sync];
    case "setSync":
      return [KEYS.sync];
    case "cacheSaveDialog":
      return [KEYS.erome, KEYS.library];
    case "forgetSavedAlbum":
      return [KEYS.erome];
    case "cacheAlbumTags":
      return [KEYS.tags];
    case "snapshot":
      return [KEYS.rules, KEYS.settings, KEYS.snapshots];
    case "setDev":
      return [KEYS.dev];
    case "batch":
      return [...new Set(op.ops.flatMap(keysFor))];
    case "queueAdd":
    case "queueRemove":
    case "queueRestore":
    case "queueOrder":
    case "queueClear":
    case "queueMeta":
      return [KEYS.queue];
    case "queueLeave":
      return [KEYS.queue, KEYS.queueHistory];
    case "historyAdd":
    case "historyRemove":
    case "historyOutcome":
      return [KEYS.queueHistory];
  }
}

function shardsOf(state: StorageState, keys: readonly string[]): Record<string, HistoryShard> {
  const shards: Record<string, HistoryShard> = {};
  for (const key of keys) {
    const shard = state[key] as HistoryShard | undefined;
    if (shard) shards[key] = shard;
  }
  return shards;
}

function queueResult(change: QueueChange): OpResult {
  if (!change) return NO_CHANGE;
  return { writes: { [KEYS.queue]: change.queue }, inverse: change.inverse };
}

function historyResult(change: HistoryChange): OpResult {
  if (!change) return NO_CHANGE;
  const [first, ...rest] = change.inverse;
  return {
    writes: { [KEYS.queueHistory]: change.history },
    inverse: first && rest.length > 0 ? { type: "batch", ops: change.inverse } : (first ?? null),
  };
}

/** Taking rows off Next Up and remembering them is one change, with one Undo. */
function leaveQueue(state: StorageState, op: QueueLeave, now: number): OpResult {
  const { albums, profiles, outcome } = op;
  const left = applyQueueOp(queueOf(state), { type: "queueRemove", albums, profiles }, now);
  if (!left) return NO_CHANGE;
  const entries = leftRows(left.inverse, outcome, now);
  const recorded = applyHistoryOp(queueHistoryOf(state), { type: "historyAdd", entries });
  return {
    writes: { ...queueResult(left).writes, ...historyResult(recorded).writes },
    inverse: { type: "batch", ops: [left.inverse, ...(recorded?.inverse ?? [])] },
  };
}

function libraryResult(change: LibraryChange): OpResult {
  if (!change) return NO_CHANGE;
  return { writes: { [KEYS.library]: change.library }, inverse: change.inverse };
}

function mirrorResult(library: Library | null): OpResult {
  return library ? { writes: { [KEYS.library]: library }, inverse: null } : NO_CHANGE;
}

function mirrorVisit(
  state: StorageState,
  { account, shown }: Extract<Op, { type: "mirrorVisit" }>,
  now: number,
): OpResult {
  const sync = syncOf(state);
  if (isOtherAccount(sync, account)) return NO_CHANGE;
  const { album, creator } = shown;
  const ops: MirrorOp[] = [];
  if (album) ops.push({ type: "mirrorReactions", ...album });
  if (creator && areStarsLinked(sync)) ops.push({ type: "mirrorFollow", ...creator });
  return batch(state, ops, now);
}

function setSync(current: SyncState, patch: Partial<SyncState>): OpResult {
  const keys = Object.keys(patch) as (keyof SyncState)[];
  const previous = Object.fromEntries(keys.map((key) => [key, current[key]]));
  return {
    writes: { [KEYS.sync]: { ...current, ...patch } },
    inverse: { type: "setSync", patch: previous },
  };
}

function markResult(change: MarkChange): OpResult {
  if (change.previous.length === 0) return NO_CHANGE;
  return { writes: change.shards, inverse: { type: "setMarks", entries: change.previous } };
}

function addRules(current: Rule[], added: Rule[]): OpResult {
  const known = new Set(current.map((rule) => rule.id));
  const fresh: Rule[] = [];
  for (const rule of added) {
    if (known.has(rule.id)) continue;
    known.add(rule.id);
    fresh.push(rule);
  }
  if (fresh.length === 0) return NO_CHANGE;
  return {
    writes: { [KEYS.rules]: { rules: [...current, ...fresh] } },
    inverse: { type: "removeRules", ids: fresh.map((rule) => rule.id) },
  };
}

function removeRules(current: Rule[], ids: string[]): OpResult {
  const doomed = new Set(ids);
  const removed = current.filter((rule) => doomed.has(rule.id));
  if (removed.length === 0) return NO_CHANGE;
  return {
    writes: { [KEYS.rules]: { rules: current.filter((rule) => !doomed.has(rule.id)) } },
    inverse: { type: "addRules", rules: removed },
  };
}

function setSettings(current: Settings, patch: Partial<Settings>): OpResult {
  const next = { ...current, ...patch };
  if (JSON.stringify(next) === JSON.stringify(current)) return NO_CHANGE;
  const keys = Object.keys(patch) as (keyof Settings)[];
  const previous = Object.fromEntries(keys.map((key) => [key, current[key]])) as Partial<Settings>;
  return { writes: { [KEYS.settings]: next }, inverse: { type: "setSettings", patch: previous } };
}

function snapshot(state: StorageState, reason: string, now: number): OpResult {
  const list = read(state, KEYS.snapshots) ?? [];
  const entry = { at: now, reason, rules: rulesOf(state), settings: settingsOf(state) };
  return { writes: { [KEYS.snapshots]: [...list, entry].slice(-SNAPSHOT_LIMIT) }, inverse: null };
}

function batch(state: StorageState, ops: Op[], now: number): OpResult {
  let working = state;
  const writes: StorageState = {};
  const inverses: Op[] = [];
  for (const child of ops) {
    const result = applyOp(working, child, now);
    Object.assign(writes, result.writes);
    working = { ...working, ...result.writes };
    if (result.inverse) inverses.push(result.inverse);
  }
  const inverse: Op | null = inverses.length ? { type: "batch", ops: inverses.reverse() } : null;
  return { writes, inverse };
}

/** Applies one op to the stored values it reads; `writes` holds only changed keys. */
export function applyOp(state: StorageState, op: Op, now: number): OpResult {
  switch (op.type) {
    case "addRules":
      return addRules(rulesOf(state), op.rules);
    case "removeRules":
      return removeRules(rulesOf(state), op.ids);
    case "setRules": {
      const previous = rulesOf(state);
      if (JSON.stringify(previous) === JSON.stringify(op.rules)) return NO_CHANGE;
      return {
        writes: { [KEYS.rules]: { rules: op.rules } },
        inverse: { type: "setRules", rules: previous },
      };
    }
    case "setSettings":
      return setSettings(settingsOf(state), op.patch);
    case "recordMarks":
      return markResult(recordMarks(shardsOf(state, keysFor(op)), op.marks));
    case "setMarks":
      return markResult(setMarks(shardsOf(state, keysFor(op)), op.entries));
    case "clearMarks":
      return markResult(clearMarks(shardsOf(state, ALL_SHARD_KEYS)));
    case "setLibrary": {
      const previous = libraryOf(state);
      if (JSON.stringify(previous) === JSON.stringify(op.library)) return NO_CHANGE;
      return {
        writes: { [KEYS.library]: op.library },
        inverse: { type: "setLibrary", library: previous },
      };
    }
    case "createCollection":
    case "renameCollection":
    case "deleteCollection":
    case "restoreCollection":
    case "scopeCollection":
    case "libraryAdd":
    case "libraryRemove":
    case "libraryRestore":
    case "libraryMeta":
    case "libraryRemember":
    case "albumGone":
    case "collectionWant":
    case "starWant":
      return libraryResult(applyLibraryOp(libraryOf(state), op, now));
    case "mirrorReactions":
    case "mirrorFollow":
    case "mirrorIndex":
    case "mirrorPage":
    case "detachCollection":
      return mirrorResult(applyMirrorOp(libraryOf(state), op, now));
    case "mirrorVisit":
      return mirrorVisit(state, op, now);
    case "setSync":
      return setSync(syncOf(state), op.patch);
    case "cacheSaveDialog": {
      const cache = applyEromeCacheOp(eromeOf(state), op, now);
      const library = mirrorDialog(libraryOf(state), op.albumId, op.dialog, now);
      const mirrored = library ? { [KEYS.library]: library } : {};
      return { writes: { ...(cache ? { [KEYS.erome]: cache } : {}), ...mirrored }, inverse: null };
    }
    case "forgetSavedAlbum": {
      const cache = applyEromeCacheOp(eromeOf(state), op, now);
      return cache ? { writes: { [KEYS.erome]: cache }, inverse: null } : NO_CHANGE;
    }
    case "cacheAlbumTags": {
      const cache = applyTagCacheOp(tagCacheOf(state), op);
      return cache ? { writes: { [KEYS.tags]: cache }, inverse: null } : NO_CHANGE;
    }
    case "snapshot":
      return snapshot(state, op.reason, now);
    case "setDev": {
      const previous = devOf(state);
      if (previous.censored === op.dev.censored) return NO_CHANGE;
      return { writes: { [KEYS.dev]: op.dev }, inverse: { type: "setDev", dev: previous } };
    }
    case "batch":
      return batch(state, op.ops, now);
    case "queueAdd":
    case "queueRemove":
    case "queueRestore":
    case "queueOrder":
    case "queueClear":
    case "queueMeta":
      return queueResult(applyQueueOp(queueOf(state), op, now));
    case "queueLeave":
      return leaveQueue(state, op, now);
    case "historyAdd":
    case "historyRemove":
    case "historyOutcome":
      return historyResult(applyHistoryOp(queueHistoryOf(state), op));
  }
}
