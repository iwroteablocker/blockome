/** The local mirror of Erome's collections: what the user wants, and what Erome has confirmed. */

import type { SaveDialog } from "../erome/collections";
import { sameMeta } from "./queue";
import { normalizeText } from "./rules";
import type { AlbumMeta, Library, LocalCollection } from "./schema";
import type { LibraryChange } from "./library";

/**
 * Puts an album in a collection or takes it out. `isPending` marks the change as one Erome has
 * yet to confirm; `at` is the album's place in the list, for the inverse.
 */
export type CollectionWant = {
  type: "collectionWant";
  id: string;
  albumId: string;
  isWanted: boolean;
  isPending: boolean;
  at?: number;
};

/** `waiting` covers a collection Erome does not have, and one with unconfirmed changes. */
export type CollectionState = "synced" | "waiting" | "preserved";

/** One change Erome has yet to hear about. */
export type Unsynced = { collection: LocalCollection; albumId: string; isWanted: boolean };

const without = (items: readonly string[], item: string) => items.filter((one) => one !== item);

function withPending(collection: LocalCollection, pending: string[]): LocalCollection {
  const next: LocalCollection = { ...collection, pending };
  if (pending.length === 0) delete next.pending;
  return next;
}

export function isGone(library: Library, albumId: string): boolean {
  return library.albumMeta[albumId]?.goneAt !== undefined;
}

/** True for an album the user saved or tagged, the only ones whose details are kept. */
export function isKept(library: Library, albumId: string): boolean {
  return isSaved(library, albumId) || albumId in library.albumTags;
}

export function isSaved(library: Library, albumId: string): boolean {
  return library.collections.some((entry) => entry.albums.includes(albumId));
}

/** By its own id or by the id of the Erome collection it mirrors. */
export function findCollection(library: Library, id: string): LocalCollection | undefined {
  return library.collections.find((entry) => entry.eromeId === id || entry.id === id);
}

export function wantAlbum(library: Library, op: CollectionWant): LibraryChange {
  const { id, albumId, isWanted } = op;
  const collection = library.collections.find((entry) => entry.id === id);
  if (!collection) return null;
  const index = collection.albums.indexOf(albumId);
  const wasWanted = index >= 0;
  if (wasWanted === isWanted) return null;
  const albums = without(collection.albums, albumId);
  if (isWanted) albums.splice(op.at ?? albums.length, 0, albumId);
  const pending = collection.pending ?? [];
  const settled = without(pending, albumId);
  const isPending = op.isPending && collection.eromeId !== undefined;
  const next = withPending({ ...collection, albums }, isPending ? [...settled, albumId] : settled);
  return {
    library: {
      ...library,
      collections: library.collections.map((entry) => (entry === collection ? next : entry)),
    },
    inverse: {
      type: "collectionWant",
      id,
      albumId,
      isWanted: wasWanted,
      isPending: pending.includes(albumId),
      ...(wasWanted ? { at: index } : {}),
    },
  };
}

/** Erome's word on one album: it settles a pending change it agrees with, and otherwise waits. */
function settle(collection: LocalCollection, albumId: string, isHeld: boolean): LocalCollection {
  const pending = collection.pending ?? [];
  const isWanted = collection.albums.includes(albumId);
  if (isWanted === isHeld) return withPending(collection, without(pending, albumId));
  if (pending.includes(albumId)) return collection;
  const albums = isHeld ? [...collection.albums, albumId] : without(collection.albums, albumId);
  return { ...collection, albums };
}

/** Erome no longer offers it, or another account is logged in: it lives on here alone. */
function unlink({ id, name, albums, createdAt }: LocalCollection): LocalCollection {
  return { id, name, albums, createdAt };
}

/**
 * Brings the mirror up to date with a Save dialog, which names every Erome collection but says
 * only for one album where it is saved. A collection made here meets its Erome twin by name.
 * Returns `null` when nothing changed.
 */
export function mirrorDialog(
  library: Library,
  albumId: string,
  dialog: SaveDialog,
  now: number,
): Library | null {
  const offered = new Set(dialog.collections.map(({ id }) => id));
  const collections = library.collections.map((entry) =>
    entry.eromeId === undefined || offered.has(entry.eromeId) ? entry : unlink(entry),
  );
  for (const { id: eromeId, name } of dialog.collections) {
    const id = `erome-${eromeId}`;
    const isTwin = (entry: LocalCollection) =>
      entry.eromeId === undefined &&
      (entry.id === id || normalizeText(entry.name) === normalizeText(name));
    let at = collections.findIndex((entry) => entry.eromeId === eromeId);
    if (at < 0) at = collections.findIndex(isTwin);
    const known = collections[at] ?? { id, name, albums: [], createdAt: now };
    const linked =
      known.eromeId === undefined
        ? withPending({ ...known, name, eromeId }, [...known.albums])
        : { ...known, name };
    const settled = settle(linked, albumId, dialog.savedIn.includes(eromeId));
    if (at < 0) collections.push(settled);
    else collections[at] = settled;
  }
  if (JSON.stringify(collections) === JSON.stringify(library.collections)) return null;
  return { ...library, collections };
}

function metaChange(library: Library, albumId: string, next: AlbumMeta): LibraryChange {
  const current = library.albumMeta[albumId] ?? null;
  if (sameMeta(current, next)) return null;
  return {
    library: { ...library, albumMeta: { ...library.albumMeta, [albumId]: next } },
    inverse: { type: "libraryMeta", entries: [[albumId, current]] },
  };
}

/** Fills in what a page showed of a kept album. A page that shows it proves it still exists. */
export function rememberAlbum(library: Library, albumId: string, seen: AlbumMeta): LibraryChange {
  if (!isKept(library, albumId)) return null;
  const known = library.albumMeta[albumId] ?? seen;
  const hasCounts = seen.videos + seen.images > 0;
  const next: AlbumMeta = {
    ...known,
    ...seen,
    title: seen.title || known.title,
    creator: seen.creator || known.creator,
    videos: hasCounts ? seen.videos : known.videos,
    images: hasCounts ? seen.images : known.images,
  };
  delete next.goneAt;
  return metaChange(library, albumId, next);
}

/** Marks a kept album Erome has removed. Everything else known about it stays. */
export function markGone(library: Library, albumId: string, now: number): LibraryChange {
  if (!isKept(library, albumId) || isGone(library, albumId)) return null;
  const known = library.albumMeta[albumId] ?? { title: "", creator: "", videos: 0, images: 0 };
  return metaChange(library, albumId, { ...known, goneAt: now });
}

/** Changes of one collection Erome has yet to hear about. A removed album has nothing to sync. */
export function unsyncedAlbums(library: Library, collection: LocalCollection): string[] {
  const waiting = collection.eromeId === undefined ? collection.albums : (collection.pending ?? []);
  return waiting.filter((albumId) => !isGone(library, albumId));
}

export function allUnsynced(library: Library): Unsynced[] {
  return library.collections.flatMap((collection) =>
    unsyncedAlbums(library, collection).map((albumId) => ({
      collection,
      albumId,
      isWanted: collection.albums.includes(albumId),
    })),
  );
}

export function collectionState(library: Library, collection: LocalCollection): CollectionState {
  const { albums, eromeId } = collection;
  if (albums.length > 0 && albums.every((albumId) => isGone(library, albumId))) return "preserved";
  return eromeId === undefined || unsyncedAlbums(library, collection).length > 0
    ? "waiting"
    : "synced";
}
