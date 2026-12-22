/** Next Up: ops on pending album and profile rows with exact inverses, and the next pick. */

import { MARK } from "./schema";
import type { AlbumMeta, Mark, Queue, QueuedAlbum, QueuedProfile } from "./schema";

export type QueueList = keyof Queue;
/** `next` puts the new rows on top, in the order given. */
export type Placement = "end" | "next";
export type AlbumInput = { id: string; meta?: AlbumMeta };
/** A row and the index it held. Lists of them run in ascending index order. */
export type PlacedRow<T> = [index: number, row: T];
/** `null` drops the album's metadata. */
export type MetaEntry = [albumId: string, meta: AlbumMeta | null];

/**
 * Album keys are ids (case-sensitive); profile keys are lower-cased names, and every op that
 * takes profile keys lower-cases them itself. Adding a row already queued is a no-op.
 */
export type QueueOp =
  | { type: "queueAdd"; albums: AlbumInput[]; profiles: string[]; placement: Placement }
  | { type: "queueRemove"; albums: string[]; profiles: string[] }
  | {
      type: "queueRestore";
      albums: PlacedRow<QueuedAlbum>[];
      profiles: PlacedRow<QueuedProfile>[];
    }
  | { type: "queueOrder"; list: QueueList; keys: string[] }
  | { type: "queueClear"; list: QueueList }
  | { type: "queueMeta"; entries: MetaEntry[] };

/** The new queue and the op that undoes the change; `null` when nothing changed. */
export type QueueChange = { queue: Queue; inverse: QueueOp } | null;

type Row = QueuedAlbum | QueuedProfile;

/** Profiles dedupe by lower-cased name, the way rules match creators. */
export function profileKey(name: string): string {
  return name.toLowerCase();
}

export function rowKey(row: Row): string {
  return "id" in row ? row.id : profileKey(row.name);
}

/** Keys of one list in queue order. */
export function queueKeys(queue: Queue, list: QueueList): string[] {
  return queue[list].map(rowKey);
}

function addRows<T extends Row>(rows: readonly T[], added: readonly T[], placement: Placement) {
  const known = new Set(rows.map(rowKey));
  const fresh: T[] = [];
  for (const row of added) {
    const key = rowKey(row);
    if (known.has(key)) continue;
    known.add(key);
    fresh.push(row);
  }
  return { rows: placement === "next" ? [...fresh, ...rows] : [...rows, ...fresh], fresh };
}

function removeRows<T extends Row>(rows: readonly T[], keys: ReadonlySet<string>) {
  const kept: T[] = [];
  const removed: PlacedRow<T>[] = [];
  rows.forEach((row, index) => {
    if (keys.has(rowKey(row))) removed.push([index, row]);
    else kept.push(row);
  });
  return { rows: kept, removed };
}

/** Inserting in ascending index order puts every row back where it was. */
function restoreRows<T extends Row>(rows: readonly T[], placed: readonly PlacedRow<T>[]) {
  const known = new Set(rows.map(rowKey));
  const next = [...rows];
  const restored: T[] = [];
  for (const [index, row] of placed) {
    const key = rowKey(row);
    if (known.has(key)) continue;
    known.add(key);
    next.splice(Math.min(index, next.length), 0, row);
    restored.push(row);
  }
  return { rows: next, restored };
}

/** Rows named by `keys` come first, in that order; the rest keep their order after them. */
function orderRows<T extends Row>(rows: readonly T[], keys: readonly string[]): T[] {
  const byKey = new Map(rows.map((row) => [rowKey(row), row]));
  const ordered: T[] = [];
  for (const key of keys) {
    const row = byKey.get(key);
    if (!row) continue;
    ordered.push(row);
    byKey.delete(key);
  }
  return [...ordered, ...byKey.values()];
}

export function sameMeta(left: AlbumMeta | null, right: AlbumMeta | null): boolean {
  if (!left || !right) return left === right;
  return (
    left.title === right.title &&
    left.creator === right.creator &&
    left.videos === right.videos &&
    left.images === right.images &&
    left.cover === right.cover &&
    left.goneAt === right.goneAt &&
    left.tags?.join("\n") === right.tags?.join("\n")
  );
}

function add(queue: Queue, op: Extract<QueueOp, { type: "queueAdd" }>, now: number) {
  const albumRows = op.albums.map(({ id, meta }) =>
    meta ? { id, at: now, meta } : { id, at: now },
  );
  const albums = addRows(queue.albums, albumRows, op.placement);
  const profileRows = op.profiles.map((name) => ({ name, at: now }));
  const profiles = addRows(queue.profiles, profileRows, op.placement);
  if (albums.fresh.length + profiles.fresh.length === 0) return null;
  const inverse: QueueOp = {
    type: "queueRemove",
    albums: albums.fresh.map((row) => row.id),
    profiles: profiles.fresh.map((row) => row.name),
  };
  return { queue: { albums: albums.rows, profiles: profiles.rows }, inverse };
}

function remove(queue: Queue, albumKeys: Set<string>, profileKeys: Set<string>): QueueChange {
  const albums = removeRows(queue.albums, albumKeys);
  const profiles = removeRows(queue.profiles, profileKeys);
  if (albums.removed.length + profiles.removed.length === 0) return null;
  const inverse: QueueOp = {
    type: "queueRestore",
    albums: albums.removed,
    profiles: profiles.removed,
  };
  return { queue: { albums: albums.rows, profiles: profiles.rows }, inverse };
}

function restore(queue: Queue, op: Extract<QueueOp, { type: "queueRestore" }>): QueueChange {
  const albums = restoreRows(queue.albums, op.albums);
  const profiles = restoreRows(queue.profiles, op.profiles);
  if (albums.restored.length + profiles.restored.length === 0) return null;
  const inverse: QueueOp = {
    type: "queueRemove",
    albums: albums.restored.map((row) => row.id),
    profiles: profiles.restored.map((row) => row.name),
  };
  return { queue: { albums: albums.rows, profiles: profiles.rows }, inverse };
}

function order(queue: Queue, list: QueueList, keys: readonly string[]): QueueChange {
  const previous = queueKeys(queue, list);
  const next: Queue =
    list === "albums"
      ? { ...queue, albums: orderRows(queue.albums, keys) }
      : { ...queue, profiles: orderRows(queue.profiles, keys.map(profileKey)) };
  if (queueKeys(next, list).every((key, index) => key === previous[index])) return null;
  return { queue: next, inverse: { type: "queueOrder", list, keys: previous } };
}

function setMeta(queue: Queue, entries: readonly MetaEntry[]): QueueChange {
  const wanted = new Map(entries);
  const previous: MetaEntry[] = [];
  const albums = queue.albums.map((row): QueuedAlbum => {
    const meta = wanted.get(row.id);
    const current = row.meta ?? null;
    if (meta === undefined || sameMeta(current, meta)) return row;
    previous.push([row.id, current]);
    return meta ? { ...row, meta } : { id: row.id, at: row.at };
  });
  if (previous.length === 0) return null;
  return { queue: { ...queue, albums }, inverse: { type: "queueMeta", entries: previous } };
}

/** Applies one queue op purely; `now` stamps added rows. */
export function applyQueueOp(queue: Queue, op: QueueOp, now: number): QueueChange {
  switch (op.type) {
    case "queueAdd":
      return add(queue, op, now);
    case "queueRemove":
      return remove(queue, new Set(op.albums), new Set(op.profiles.map(profileKey)));
    case "queueClear": {
      const every = (list: QueueList) => new Set(op.list === list ? queueKeys(queue, list) : []);
      return remove(queue, every("albums"), every("profiles"));
    }
    case "queueRestore":
      return restore(queue, op);
    case "queueOrder":
      return order(queue, op.list, op.keys);
    case "queueMeta":
      return setMeta(queue, op.entries);
  }
}

/** The queueOrder op that moves one row to the top. */
export function moveToTop(queue: Queue, list: QueueList, key: string): QueueOp {
  return { type: "queueOrder", list, keys: [key, ...queueKeys(queue, list)] };
}

/** The keys in uniformly random order; `random` returns a number in [0, 1). */
export function shuffled(source: readonly string[], random: () => number): string[] {
  const keys = [...source];
  for (let index = keys.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(random() * (index + 1));
    [keys[index], keys[swap]] = [keys[swap] as string, keys[index] as string];
  }
  return keys;
}

/** The queueOrder op for a uniform shuffle of one list. */
export function shuffle(queue: Queue, list: QueueList, random: () => number): QueueOp {
  return { type: "queueOrder", list, keys: shuffled(queueKeys(queue, list), random) };
}

/**
 * The queueMeta op that fills queued albums from metadata the caller already holds, such as
 * the cards of the grid in view; `null` when nothing would change. It never asks for more.
 */
export function hydrateMeta(queue: Queue, known: ReadonlyMap<string, AlbumMeta>): QueueOp | null {
  const entries: MetaEntry[] = [];
  for (const row of queue.albums) {
    const meta = known.get(row.id);
    if (meta && !sameMeta(row.meta ?? null, meta)) entries.push([row.id, meta]);
  }
  return entries.length > 0 ? { type: "queueMeta", entries } : null;
}

export type NextPick = { album: QueuedAlbum | null; opened: string[] };

/** `isPassedOver` keeps a row queued without playing it, such as one a rule blocks. */
export type PickOptions = {
  isSkippingOpened?: boolean;
  isPassedOver?: (row: QueuedAlbum) => boolean;
};

/** Queueing an album again stamps it anew, so an explicit Re-queue always plays. */
export function isOpenedSinceQueued(row: QueuedAlbum, mark: Mark | undefined): boolean {
  return mark !== undefined && mark[0] === MARK.opened && mark[1] > row.at;
}

/**
 * The album the reel plays next. An album opened after it was queued is passed over and
 * listed in `opened`; one opened only before it was queued stays. With `random` the pick is
 * uniform over the albums left, otherwise it is the first.
 */
export function pickNext(
  queue: Queue,
  markOf: (albumId: string) => Mark | undefined,
  random: (() => number) | null,
  { isSkippingOpened = true, isPassedOver = () => false }: PickOptions = {},
): NextPick {
  const opened: string[] = [];
  const waiting: QueuedAlbum[] = [];
  for (const row of queue.albums) {
    if (isSkippingOpened && isOpenedSinceQueued(row, markOf(row.id))) opened.push(row.id);
    else if (!isPassedOver(row)) waiting.push(row);
  }
  const index = random ? Math.floor(random() * waiting.length) : 0;
  return { album: waiting[index] ?? null, opened };
}
