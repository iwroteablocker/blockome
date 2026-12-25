/** Library ops: local collections, album tags, starred creators, pinned tags, album metadata. */

import { isDeviceOnly, markGone, rememberAlbum, wantAlbum } from "./collection-sync";
import type { CollectionWant } from "./collection-sync";
import { wantStar } from "./follow-sync";
import type { StarWant } from "./follow-sync";
import { sameMeta } from "./queue";
import type { MetaEntry, PlacedRow } from "./queue";
import { normalizeText } from "./rules";
import type { AlbumMeta, Library, LocalCollection } from "./schema";

/** Where saves go while no collection is known yet; created by the first such save. */
export const DEVICE_COLLECTION = { id: "device", name: "Saved" } as const;

/** One list of strings in the library: album ids, tags or creator names. */
export type LibraryList =
  | { kind: "collection"; id: string }
  | { kind: "albumTags"; albumId: string }
  | { kind: "starredCreators" }
  | { kind: "pinnedTags" };

/**
 * Tags and creators are normalised the way rules are; album ids keep their case. Adding an
 * item twice, or to a collection that does not exist, is a no-op. Changes to a collection that
 * mirrors one of Erome's go through `collectionWant`, which tracks what Erome has confirmed.
 */
export type LibraryOp =
  | { type: "createCollection"; id: string; name: string }
  | { type: "renameCollection"; id: string; name: string }
  /** `ifEmpty` undoes a creation without taking along albums saved to it since. */
  | { type: "deleteCollection"; id: string; ifEmpty?: true }
  | { type: "restoreCollection"; placed: PlacedRow<LocalCollection> }
  /** Keeps a collection Erome does not have on the phone, or lets it go there. */
  | { type: "scopeCollection"; id: string; isDeviceOnly: boolean }
  | { type: "libraryAdd"; list: LibraryList; items: string[] }
  | { type: "libraryRemove"; list: LibraryList; items: string[] }
  | { type: "libraryRestore"; list: LibraryList; items: PlacedRow<string>[] }
  | { type: "libraryMeta"; entries: MetaEntry[] }
  /** Adds what a page showed to the details of an album the library keeps. */
  | { type: "libraryRemember"; albumId: string; meta: AlbumMeta }
  | { type: "albumGone"; albumId: string }
  | CollectionWant
  | StarWant;

/** The new library and the op that undoes the change; `null` when nothing changed. */
export type LibraryChange = { library: Library; inverse: LibraryOp } | null;

function normalizeItems(list: LibraryList, items: readonly string[]): string[] {
  const normalized = list.kind === "collection" ? items : items.map(normalizeText);
  return [...new Set(normalized)].filter(Boolean);
}

/** The list's items, or `null` when its collection does not exist. */
function itemsOf(library: Library, list: LibraryList): string[] | null {
  switch (list.kind) {
    case "collection":
      return library.collections.find((entry) => entry.id === list.id)?.albums ?? null;
    case "albumTags":
      return library.albumTags[list.albumId] ?? [];
    case "starredCreators":
    case "pinnedTags":
      return library[list.kind];
  }
}

function withCollection(library: Library, id: string, patch: Partial<LocalCollection>): Library {
  const collections = library.collections.map((entry) =>
    entry.id === id ? { ...entry, ...patch } : entry,
  );
  return { ...library, collections };
}

function withItems(library: Library, list: LibraryList, items: string[]): Library {
  switch (list.kind) {
    case "collection":
      return withCollection(library, list.id, { albums: items });
    case "albumTags": {
      const albumTags = { ...library.albumTags, [list.albumId]: items };
      if (items.length === 0) delete albumTags[list.albumId];
      return { ...library, albumTags };
    }
    case "starredCreators":
    case "pinnedTags":
      return { ...library, [list.kind]: items };
  }
}

function addItems(library: Library, list: LibraryList, items: readonly string[]): LibraryChange {
  const current = itemsOf(library, list);
  if (!current) return null;
  const known = new Set(current);
  const fresh = normalizeItems(list, items).filter((item) => !known.has(item));
  if (fresh.length === 0) return null;
  return {
    library: withItems(library, list, [...current, ...fresh]),
    inverse: { type: "libraryRemove", list, items: fresh },
  };
}

function removeItems(library: Library, list: LibraryList, items: readonly string[]): LibraryChange {
  const doomed = new Set(normalizeItems(list, items));
  const kept: string[] = [];
  const removed: PlacedRow<string>[] = [];
  (itemsOf(library, list) ?? []).forEach((item, index) => {
    if (doomed.has(item)) removed.push([index, item]);
    else kept.push(item);
  });
  if (removed.length === 0) return null;
  return {
    library: withItems(library, list, kept),
    inverse: { type: "libraryRestore", list, items: removed },
  };
}

/** Inserting in ascending index order puts every item back where it was. */
function restoreItems(
  library: Library,
  list: LibraryList,
  placed: readonly PlacedRow<string>[],
): LibraryChange {
  const current = itemsOf(library, list);
  if (!current) return null;
  const next = [...current];
  const missing = placed.filter(([, item]) => !current.includes(item));
  if (missing.length === 0) return null;
  for (const [index, item] of missing) next.splice(index, 0, item);
  return {
    library: withItems(library, list, next),
    inverse: { type: "libraryRemove", list, items: missing.map(([, item]) => item) },
  };
}

function restoreCollection(
  library: Library,
  [index, collection]: PlacedRow<LocalCollection>,
): LibraryChange {
  if (library.collections.some((entry) => entry.id === collection.id)) return null;
  const collections = [...library.collections];
  collections.splice(index, 0, collection);
  return {
    library: { ...library, collections },
    inverse: { type: "deleteCollection", id: collection.id },
  };
}

function createCollection(library: Library, id: string, name: string, now: number): LibraryChange {
  const trimmed = name.trim();
  if (!trimmed) return null;
  const created: LocalCollection = { id, name: trimmed, albums: [], createdAt: now };
  const change = restoreCollection(library, [library.collections.length, created]);
  return change && { ...change, inverse: { type: "deleteCollection", id, ifEmpty: true } };
}

function renameCollection(library: Library, id: string, name: string): LibraryChange {
  const current = library.collections.find((entry) => entry.id === id);
  const trimmed = name.trim();
  if (!current || !trimmed || current.name === trimmed) return null;
  return {
    library: withCollection(library, id, { name: trimmed }),
    inverse: { type: "renameCollection", id, name: current.name },
  };
}

function deleteCollection(library: Library, id: string, ifEmpty: boolean): LibraryChange {
  const index = library.collections.findIndex((entry) => entry.id === id);
  const doomed = library.collections[index];
  if (!doomed || (ifEmpty && doomed.albums.length > 0)) return null;
  return {
    library: { ...library, collections: library.collections.filter((entry) => entry !== doomed) },
    inverse: { type: "restoreCollection", placed: [index, doomed] },
  };
}

function scopeCollection(library: Library, id: string, shouldStay: boolean): LibraryChange {
  const current = library.collections.find((entry) => entry.id === id);
  if (!current || current.eromeId !== undefined || isDeviceOnly(current) === shouldStay) {
    return null;
  }
  const next: LocalCollection = { ...current, scope: "device" };
  if (!shouldStay) delete next.scope;
  return {
    library: {
      ...library,
      collections: library.collections.map((entry) => (entry === current ? next : entry)),
    },
    inverse: { type: "scopeCollection", id, isDeviceOnly: !shouldStay },
  };
}

function setMeta(library: Library, entries: readonly MetaEntry[]): LibraryChange {
  const albumMeta = { ...library.albumMeta };
  const previous: MetaEntry[] = [];
  for (const [albumId, meta] of entries) {
    const current = albumMeta[albumId] ?? null;
    if (sameMeta(current, meta)) continue;
    previous.unshift([albumId, current]);
    if (meta) albumMeta[albumId] = meta;
    else delete albumMeta[albumId];
  }
  if (previous.length === 0) return null;
  return {
    library: { ...library, albumMeta },
    inverse: { type: "libraryMeta", entries: previous },
  };
}

/** Applies one library op purely; `now` stamps a created collection and a removed album. */
export function applyLibraryOp(library: Library, op: LibraryOp, now: number): LibraryChange {
  switch (op.type) {
    case "createCollection":
      return createCollection(library, op.id, op.name, now);
    case "renameCollection":
      return renameCollection(library, op.id, op.name);
    case "deleteCollection":
      return deleteCollection(library, op.id, op.ifEmpty ?? false);
    case "restoreCollection":
      return restoreCollection(library, op.placed);
    case "scopeCollection":
      return scopeCollection(library, op.id, op.isDeviceOnly);
    case "libraryAdd":
      return addItems(library, op.list, op.items);
    case "libraryRemove":
      return removeItems(library, op.list, op.items);
    case "libraryRestore":
      return restoreItems(library, op.list, op.items);
    case "libraryMeta":
      return setMeta(library, op.entries);
    case "libraryRemember":
      return rememberAlbum(library, op.albumId, op.meta);
    case "albumGone":
      return markGone(library, op.albumId, now);
    case "collectionWant":
      return wantAlbum(library, op);
    case "starWant":
      return wantStar(library, op);
  }
}

/** The one undoable op that saves an album to the collection for saves without one. */
export function saveOnDeviceOp(
  albumId: string,
  meta?: AlbumMeta,
): { type: "batch"; ops: LibraryOp[] } {
  const ops: LibraryOp[] = [
    { type: "createCollection", ...DEVICE_COLLECTION },
    {
      type: "libraryAdd",
      list: { kind: "collection", id: DEVICE_COLLECTION.id },
      items: [albumId],
    },
  ];
  if (meta) ops.push({ type: "libraryMeta", entries: [[albumId, meta]] });
  return { type: "batch", ops };
}
