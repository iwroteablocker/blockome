/** The albums of an open shelf of the Library as the views a grid and the reel work with. */

import { useMemo } from "preact/hooks";
import type { AlbumFacts } from "../../domain/classify";
import { findCollection } from "../../domain/collection-sync";
import type { LibraryFilter } from "../../domain/library-query";
import { tagShelf } from "../../domain/library-query";
import { libraryOf } from "../../domain/ops";
import type { Library, LocalCollection } from "../../domain/schema";
import type { AccountList } from "../../domain/sync";
import type { IconName } from "../../ui/icon";
import { buildKeptViews } from "../album-view";
import type { AlbumView } from "../album-view";
import type { Labels } from "../labels";
import type { Place, Shell } from "../shell";

export const ACCOUNT_SHELVES: Record<AccountList, { title: string; icon: IconName }> = {
  saved: { title: "Saved", icon: "bookmark" },
  liked: { title: "Liked", icon: "heart" },
  reposted: { title: "Reposted", icon: "repost" },
};

type Shelf = {
  title: string;
  /** Picks the same albums for Next Up. */
  filter: LibraryFilter;
  /** Only where the shelf is a collection. */
  collection?: LocalCollection;
};

export type KeptList = Shelf & { views: readonly AlbumView[]; albums: readonly AlbumFacts[] };

function shelfAt(
  library: Library,
  place: Place | null,
  labels: Labels,
): (Shelf & { ids: readonly string[] }) | null {
  switch (place?.kind) {
    case "collection": {
      const collection = findCollection(library, place.id);
      if (!collection) return null;
      const { id, name, albums } = collection;
      const filter: LibraryFilter = { collection: { on: "device", id } };
      return { title: labels.collection(name), filter, collection, ids: albums };
    }
    case "tag": {
      const { tag } = place;
      const ids = tagShelf(library).find((entry) => entry.tag === tag)?.albums ?? [];
      return { title: labels.word(tag), filter: { tag }, ids };
    }
    case "list": {
      const { list } = place;
      const ids = (library[list] ?? []).toReversed();
      return { title: ACCOUNT_SHELVES[list].title, filter: { list }, ids };
    }
  }
  return null;
}

/** `null` while no shelf is open, or the open one was deleted. */
export function useKeptList({ state, place, labels }: Shell): KeptList | null {
  return useMemo(() => {
    const library = libraryOf(state);
    const found = shelfAt(library, place, labels);
    if (!found) return null;
    const { ids, ...shelf } = found;
    const views = buildKeptViews(
      ids.map((id) => ({ id, meta: library.albumMeta[id] })),
      state,
    );
    return { ...shelf, views, albums: views.map((view) => view.facts) };
  }, [state, place]);
}
