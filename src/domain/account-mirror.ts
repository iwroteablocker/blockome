/** Ops that repeat what the user's Erome account shows. None has an inverse. */

import type { Reactions } from "../erome/reactions";
import { linkRows, mergedMeta, mirrorReactions, settle } from "./collection-sync";
import { mirrorFollow } from "./follow-sync";
import type { FollowShown } from "./follow-sync";
import { sameMeta } from "./queue";
import type { AlbumMeta, Library, LocalCollection } from "./schema";
import type { CollectionRow, AccountList } from "./sync";

export type ListedAlbum = { id: string; meta: AlbumMeta };

/** Taking a like back, say, is a request to Erome, so undoing one of these would only lie. */
export type MirrorOp =
  | { type: "mirrorReactions"; albumId: string; reactions: Reactions }
  | ({ type: "mirrorFollow" } & FollowShown)
  /** `isFirst`: collections without a twin on Erome stay on the phone from here on. */
  | { type: "mirrorIndex"; rows: CollectionRow[]; isFirst: boolean }
  /**
   * One page of a list, newest first, which only ever adds. `after` is the last album of the
   * page before it.
   */
  | {
      type: "mirrorPage";
      target: { eromeId: string } | AccountList;
      albums: ListedAlbum[];
      after: string | null;
    }
  /** Erome no longer has the collection. It stays on the phone, and nothing sends it back. */
  | { type: "detachCollection"; eromeId: string };

/** Our lists run from old to new and Erome's from new to old, so each goes before its neighbour. */
function addPage(items: readonly string[], page: readonly string[], after: string | null) {
  const next = [...items];
  const known = new Set(items);
  const start = after === null ? -1 : next.indexOf(after);
  let at = start < 0 ? next.length : start;
  for (const id of page) {
    if (known.has(id)) {
      at = next.indexOf(id);
      continue;
    }
    known.add(id);
    next.splice(at, 0, id);
  }
  return next;
}

/** An album taken out here stays out: Erome has yet to hear of that. */
function addToCollection(
  collection: LocalCollection,
  page: readonly string[],
  after: string | null,
): LocalCollection {
  const { albums, pending = [] } = collection;
  const waiting = new Set(pending);
  const held = new Set(albums);
  const wanted = page.filter((id) => held.has(id) || !waiting.has(id));
  const filled = { ...collection, albums: addPage(albums, wanted, after) };
  return wanted
    .filter((id) => waiting.has(id))
    .reduce((settled, id) => settle(settled, id, true), filled);
}

/** Adds what the page shows of these albums; being listed proves that Erome still has them. */
function withDetails(library: Library, albums: readonly ListedAlbum[]): Library["albumMeta"] {
  const albumMeta = { ...library.albumMeta };
  let isChanged = false;
  for (const { id, meta } of albums) {
    const next = mergedMeta(albumMeta[id], meta);
    if (sameMeta(albumMeta[id] ?? null, next)) continue;
    albumMeta[id] = next;
    isChanged = true;
  }
  return isChanged ? albumMeta : library.albumMeta;
}

function mirrorPage(library: Library, op: Extract<MirrorOp, { type: "mirrorPage" }>) {
  const { target, albums, after } = op;
  const page = albums.map(({ id }) => id);
  if (typeof target === "string") {
    const items = addPage(library[target] ?? [], page, after);
    return { ...library, [target]: items, albumMeta: withDetails(library, albums) };
  }
  const collection = library.collections.find(({ eromeId }) => eromeId === target.eromeId);
  if (!collection) return null;
  const filled = addToCollection(collection, page, after);
  const held = new Set(filled.albums);
  return {
    ...library,
    collections: library.collections.map((entry) => (entry === collection ? filled : entry)),
    albumMeta: withDetails(
      library,
      albums.filter(({ id }) => held.has(id)),
    ),
  };
}

function mirrorIndex(
  library: Library,
  { rows, isFirst }: Extract<MirrorOp, { type: "mirrorIndex" }>,
  now: number,
): Library {
  const linked = linkRows(library.collections, rows, now);
  const collections = isFirst
    ? linked.map((entry) =>
        entry.eromeId === undefined ? { ...entry, scope: "device" as const } : entry,
      )
    : linked;
  return { ...library, collections };
}

function detachCollection(library: Library, eromeId: string): Library {
  const collections = library.collections.map((entry) => {
    if (entry.eromeId !== eromeId) return entry;
    const loose: LocalCollection = { ...entry, scope: "device" };
    delete loose.eromeId;
    delete loose.pending;
    return loose;
  });
  return { ...library, collections };
}

/** The new library, or `null` when there is nothing to write. */
export function applyMirrorOp(library: Library, op: MirrorOp, now: number): Library | null {
  switch (op.type) {
    case "mirrorReactions":
      return mirrorReactions(library, op.albumId, op.reactions);
    case "mirrorFollow":
      return mirrorFollow(library, op);
    case "mirrorIndex":
      return mirrorIndex(library, op, now);
    case "mirrorPage":
      return mirrorPage(library, op);
    case "detachCollection":
      return detachCollection(library, op.eromeId);
  }
}
