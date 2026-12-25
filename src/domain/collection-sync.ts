/** The local mirror of the user's Erome account: collections with changes under way, likes, reposts. */

import type { SaveDialog } from "../erome/collections";
import type { Reactions } from "../erome/reactions";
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

/**
 * `waiting` covers a collection Erome has yet to get, and one with unconfirmed changes; `device`
 * one that stays on this phone.
 */
export type CollectionState = "synced" | "waiting" | "device" | "preserved";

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

/** True for an album the user saved, tagged, liked or reposted: those whose details are kept. */
export function isKept(library: Library, albumId: string): boolean {
  return (
    isSaved(library, albumId) ||
    albumId in library.albumTags ||
    library.liked.includes(albumId) ||
    library.reposted.includes(albumId) ||
    (library.saved?.includes(albumId) ?? false)
  );
}

function isSaved(library: Library, albumId: string): boolean {
  return library.collections.some((entry) => entry.albums.includes(albumId));
}

/** By its own id or by the id of the Erome collection it mirrors. */
export function findCollection(library: Library, id: string): LocalCollection | undefined {
  return library.collections.find((entry) => entry.eromeId === id || entry.id === id);
}

export function isDeviceOnly(collection: LocalCollection | undefined): boolean {
  return collection?.scope === "device";
}

/**
 * For a library from before collections could stay on the phone: those Erome does not have were
 * made without the user being asked, so none goes there until the user sends it.
 */
export function keepOnDevice(library: Library): Library {
  const collections = library.collections.map((entry) =>
    entry.eromeId === undefined ? { ...entry, scope: "device" as const } : entry,
  );
  return { ...library, collections };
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
export function settle(
  collection: LocalCollection,
  albumId: string,
  isHeld: boolean,
): LocalCollection {
  const pending = collection.pending ?? [];
  const isWanted = collection.albums.includes(albumId);
  if (isWanted === isHeld) return withPending(collection, without(pending, albumId));
  if (pending.includes(albumId)) return collection;
  const albums = isHeld ? [...collection.albums, albumId] : without(collection.albums, albumId);
  return { ...collection, albums };
}

/** The id a collection gets here when Erome's came first. */
const mirrorId = (eromeId: string) => `erome-${eromeId}`;

/**
 * Ties a collection to its Erome twin. One found by name brings albums Erome has yet to hear
 * about; one that carries the twin's own id got its albums from there.
 */
function link(collection: LocalCollection, eromeId: string, name: string): LocalCollection {
  if (collection.eromeId !== undefined) return { ...collection, name };
  const isMirror = collection.id === mirrorId(eromeId);
  const linked: LocalCollection = { ...collection, name, eromeId };
  delete linked.scope;
  return withPending(linked, isMirror ? [] : [...collection.albums]);
}

/**
 * Gives each of Erome's collections its mirror, new or known. A collection made here meets its
 * Erome twin by name, unless it is to stay on the phone. One the rows leave out stays as it is: it
 * may be gone from Erome, but another account or a page that changed looks the same.
 */
export function linkRows(
  known: readonly LocalCollection[],
  rows: readonly { id: string; name: string }[],
  now: number,
): LocalCollection[] {
  const collections = [...known];
  for (const { id: eromeId, name } of rows) {
    const id = mirrorId(eromeId);
    const isTwin = (entry: LocalCollection) =>
      entry.eromeId === undefined &&
      (entry.id === id ||
        (!isDeviceOnly(entry) && normalizeText(entry.name) === normalizeText(name)));
    let at = collections.findIndex((entry) => entry.eromeId === eromeId);
    if (at < 0) at = collections.findIndex(isTwin);
    if (at < 0) at = collections.length;
    const twin = collections[at] ?? { id, name, albums: [], createdAt: now };
    collections[at] = link(twin, eromeId, name);
  }
  return collections;
}

/**
 * Brings the mirror up to date with a Save dialog, which names every collection but says only for
 * one album where it is saved. Returns `null` when nothing changed.
 */
export function mirrorDialog(
  library: Library,
  albumId: string,
  dialog: SaveDialog,
  now: number,
): Library | null {
  const offered = new Set(dialog.collections.map(({ id }) => id));
  const collections = linkRows(library.collections, dialog.collections, now).map((entry) =>
    entry.eromeId !== undefined && offered.has(entry.eromeId)
      ? settle(entry, albumId, dialog.savedIn.includes(entry.eromeId))
      : entry,
  );
  if (JSON.stringify(collections) === JSON.stringify(library.collections)) return null;
  return { ...library, collections };
}

function withMember(items: string[], item: string, isMember: boolean | undefined): string[] {
  if (isMember === undefined || items.includes(item) === isMember) return items;
  return isMember ? [...items, item] : without(items, item);
}

/** Follows what Erome shows of one album; a reaction it says nothing about stays as it was. */
export function mirrorReactions(
  library: Library,
  albumId: string,
  { like, repost, save }: Reactions,
): Library | null {
  const liked = withMember(library.liked, albumId, like);
  const reposted = withMember(library.reposted, albumId, repost);
  const { saved: before = [] } = library;
  const saved = withMember(before, albumId, save);
  const isSame = liked === library.liked && reposted === library.reposted && saved === before;
  return isSame ? null : { ...library, liked, reposted, ...(saved === before ? {} : { saved }) };
}

const NO_META: AlbumMeta = { title: "", creator: "", videos: 0, images: 0 };

function metaChange(library: Library, albumId: string, next: AlbumMeta): LibraryChange {
  const current = library.albumMeta[albumId] ?? null;
  if (sameMeta(current, next)) return null;
  return {
    library: { ...library, albumMeta: { ...library.albumMeta, [albumId]: next } },
    inverse: { type: "libraryMeta", entries: [[albumId, current]] },
  };
}

/** What is known of an album with what a page showed of it, which proves that it still exists. */
export function mergedMeta(before: AlbumMeta | undefined, seen: AlbumMeta): AlbumMeta {
  const known = before ?? seen;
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
  return next;
}

/** Fills in what a page showed of a kept album. */
export function rememberAlbum(library: Library, albumId: string, seen: AlbumMeta): LibraryChange {
  if (!isKept(library, albumId)) return null;
  return metaChange(library, albumId, mergedMeta(library.albumMeta[albumId], seen));
}

/** Marks a kept album Erome has removed. Everything else known about it stays. */
export function markGone(library: Library, albumId: string, now: number): LibraryChange {
  if (!isKept(library, albumId) || isGone(library, albumId)) return null;
  const known = library.albumMeta[albumId] ?? NO_META;
  return metaChange(library, albumId, { ...known, goneAt: now });
}

/** Changes of one collection Erome has yet to hear about. A removed album has nothing to sync. */
export function unsyncedAlbums(library: Library, collection: LocalCollection): string[] {
  if (isDeviceOnly(collection)) return [];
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
  if (isDeviceOnly(collection)) return "device";
  return eromeId === undefined || unsyncedAlbums(library, collection).length > 0
    ? "waiting"
    : "synced";
}
