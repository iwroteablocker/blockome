/** Answers library queries and queues what they pick into Next Up. */

import { isGone } from "../domain/collection-sync";
import { markIn } from "../domain/marks";
import { selectAlbums } from "../domain/library-query";
import type { LibraryFilter } from "../domain/library-query";
import { eromeOf, libraryOf } from "../domain/ops";
import { ALL_SHARD_KEYS, KEYS } from "../domain/schema";
import type { LibraryQueueRequest, LibraryQueueResult } from "../platform/messages";
import type { Store } from "./store";

async function select(store: Store, filter: LibraryFilter, random: (() => number) | null) {
  const marks = filter.mark ? ALL_SHARD_KEYS : [];
  const state = await store.read([KEYS.library, KEYS.erome, ...marks]);
  const library = libraryOf(state);
  const markOf = (albumId: string) => markIn(state, albumId);
  return {
    library,
    albumIds: selectAlbums({ library, erome: eromeOf(state), markOf }, filter, random),
  };
}

/** Ids of the albums matching the filter, in library order. */
export async function queryLibrary(store: Store, filter: LibraryFilter): Promise<string[]> {
  return (await select(store, filter, null)).albumIds;
}

/**
 * Queues the albums matching the filter in one undoable step. Ones already queued stay put, and
 * ones Erome has removed are left out.
 */
export async function queueLibrary(
  store: Store,
  { filter, isShuffled, placement }: Omit<LibraryQueueRequest, "type">,
  random: () => number,
): Promise<LibraryQueueResult> {
  const { library, albumIds } = await select(store, filter, isShuffled ? random : null);
  const playable = albumIds.filter((id) => !isGone(library, id));
  const albums = playable.map((id) => {
    const meta = library.albumMeta[id];
    return meta ? { id, meta } : { id };
  });
  const inverse = await store.dispatch({ type: "queueAdd", albums, profiles: [], placement });
  return { added: inverse?.type === "queueRemove" ? inverse.albums.length : 0, inverse };
}
