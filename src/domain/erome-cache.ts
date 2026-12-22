/** Read cache of Erome's collections, changed only by what a Save dialog confirmed. */

import type { SaveDialog } from "../erome/collections";
import type { EromeCache } from "./schema";

/**
 * Neither op has an inverse: undoing one would make the cache contradict Erome. Undoing a save
 * is another request to Erome. An album without an entry is one whose state is unknown.
 */
export type EromeCacheOp =
  | { type: "cacheSaveDialog"; albumId: string; dialog: SaveDialog }
  | { type: "forgetSavedAlbum"; albumId: string };

/** The new cache, or `null` when nothing changed. */
export function applyEromeCacheOp(
  cache: EromeCache,
  op: EromeCacheOp,
  now: number,
): EromeCache | null {
  switch (op.type) {
    case "cacheSaveDialog":
      return {
        collections: op.dialog.collections,
        saved: { ...cache.saved, [op.albumId]: op.dialog.savedIn },
        readAt: now,
      };
    case "forgetSavedAlbum": {
      if (!(op.albumId in cache.saved)) return null;
      const saved = { ...cache.saved };
      delete saved[op.albumId];
      return { ...cache, saved };
    }
  }
}
