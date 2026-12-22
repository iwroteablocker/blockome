/** The albums of an open collection or tag as the views a grid and the reel work with. */

import { useMemo } from "preact/hooks";
import type { AlbumFacts } from "../../domain/classify";
import { findCollection } from "../../domain/collection-sync";
import { tagShelf } from "../../domain/library-query";
import { libraryOf } from "../../domain/ops";
import type { Library, LocalCollection } from "../../domain/schema";
import { buildKeptViews } from "../album-view";
import type { AlbumView } from "../album-view";
import type { Place, Shell } from "../shell";

export type KeptList = {
  title: string;
  /** Missing for a tag, which lives on this device only. */
  collection?: LocalCollection;
  views: readonly AlbumView[];
  albums: readonly AlbumFacts[];
};

type Shelf = { name: string; albums: readonly string[]; collection?: LocalCollection };

function shelfAt(library: Library, place: Place | null): Shelf | null {
  if (place?.kind === "collection") {
    const collection = findCollection(library, place.id);
    return collection ? { name: collection.name, albums: collection.albums, collection } : null;
  }
  if (place?.kind !== "tag") return null;
  const albums = tagShelf(library).find(({ tag }) => tag === place.tag)?.albums ?? [];
  return { name: place.tag, albums };
}

/** `null` while neither a collection nor a tag is open, or the open one was deleted. */
export function useKeptList({ state, place, labels }: Shell): KeptList | null {
  return useMemo(() => {
    const library = libraryOf(state);
    const shelf = shelfAt(library, place);
    if (!shelf) return null;
    const kept = shelf.albums.map((id) => ({ id, meta: library.albumMeta[id] }));
    const views = buildKeptViews(kept, state);
    const { name, collection } = shelf;
    return {
      title: collection ? labels.collection(name) : labels.word(name),
      ...(collection ? { collection } : {}),
      views,
      albums: views.map((view) => view.facts),
    };
  }, [state, place]);
}
