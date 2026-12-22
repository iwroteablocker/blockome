/** Remembers the tags Erome's album pages showed, so tag rules can match those albums in grids. */

import { TAG_CACHE_LIMIT } from "../config/tunables";
import { normalizeTag } from "./rules";
import type { Library, TagCache } from "./schema";

/** No inverse: it records what a page showed, not something the user did. */
export type TagCacheOp = { type: "cacheAlbumTags"; albumId: string; tags: string[] };

/** The new cache with this album as its newest entry, or `null` when its tags are unchanged. */
export function applyTagCacheOp(cache: TagCache, op: TagCacheOp): TagCache | null {
  const tags = [...new Set(op.tags.map(normalizeTag))].filter(Boolean);
  const known = cache.albums.find(([albumId]) => albumId === op.albumId)?.[1];
  if (known && known.length === tags.length && known.every((tag, at) => tag === tags[at])) {
    return null;
  }
  const others = cache.albums.filter(([albumId]) => albumId !== op.albumId);
  return {
    albums: [...others, [op.albumId, tags] as const].slice(-TAG_CACHE_LIMIT) as TagCache["albums"],
  };
}

/** Every album whose tags are known: Erome's from the cache, joined by the user's own. */
export function knownTags(cache: TagCache, library: Library): Map<string, string[]> {
  const known = new Map(cache.albums);
  for (const [albumId, tags] of Object.entries(library.albumTags)) {
    known.set(albumId, [...new Set([...(known.get(albumId) ?? []), ...tags])]);
  }
  return known;
}
