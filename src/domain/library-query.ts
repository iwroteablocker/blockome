/** Picks album ids from the library: its collections, likes, reposts and tagged albums. */

import { shuffled } from "./queue";
import { normalizeText } from "./rules";
import { MARK } from "./schema";
import type { EromeCache, Library, Mark } from "./schema";
import type { AccountList } from "./sync";

/** Every given condition must hold; an empty filter picks the whole library. */
export type LibraryFilter = {
  collection?: { on: "device" | "erome"; id: string };
  list?: AccountList;
  tag?: string;
  creator?: string;
  /** Only albums by creators the user starred. */
  starredOnly?: boolean;
  /** `unopened` includes albums merely seen. */
  mark?: "unopened" | "opened";
  /** Drops albums known to hold no video; one whose counts were never shown stays. */
  videosOnly?: boolean;
};

const NO_META = { creator: "" };

export type LibraryView = {
  library: Library;
  erome: EromeCache;
  markOf: (albumId: string) => Mark | undefined;
};

function candidates({ library, erome }: LibraryView, filter: LibraryFilter): string[] {
  const { list, collection: on } = filter;
  if (list) return library[list] ?? [];
  if (on?.on === "device") {
    return library.collections.find((entry) => entry.id === on.id)?.albums ?? [];
  }
  const saved = Object.entries(erome.saved);
  if (on) return saved.filter(([, ids]) => ids.includes(on.id)).map(([albumId]) => albumId);
  return [
    ...new Set([
      ...library.collections.flatMap((entry) => entry.albums),
      ...saved.filter(([, ids]) => ids.length > 0).map(([albumId]) => albumId),
      ...Object.keys(library.albumTags),
    ]),
  ];
}

/**
 * Album ids matching the filter, ready for a `queueAdd` op: in library order, or shuffled when
 * `random` (a source of numbers in [0, 1)) is given.
 */
export function selectAlbums(
  view: LibraryView,
  filter: LibraryFilter,
  random: (() => number) | null,
): string[] {
  const { albumTags, albumMeta, starredCreators } = view.library;
  const starred = new Set(starredCreators.map(normalizeText).filter(Boolean));
  const tag = filter.tag === undefined ? null : normalizeText(filter.tag);
  const creator = filter.creator === undefined ? null : normalizeText(filter.creator);
  const selected = candidates(view, filter).filter((albumId) => {
    const meta = albumMeta[albumId];
    const by = normalizeText(meta?.creator);
    if (tag !== null && !albumTags[albumId]?.includes(tag)) return false;
    if (creator !== null && (!by || by !== creator)) return false;
    if (filter.starredOnly && !starred.has(by)) return false;
    if (filter.videosOnly && meta?.videos === 0) return false;
    if (!filter.mark) return true;
    return (view.markOf(albumId)?.[0] === MARK.opened) === (filter.mark === "opened");
  });
  return random ? shuffled(selected, random) : selected;
}

export type TaggedAlbums = { tag: string; albums: string[] };

/** The user's own tags with the albums that carry them, in alphabetical order. */
export function tagShelf({ albumTags }: Library): TaggedAlbums[] {
  const shelf = new Map<string, string[]>();
  for (const [albumId, tags] of Object.entries(albumTags)) {
    for (const tag of tags) shelf.set(tag, [...(shelf.get(tag) ?? []), albumId]);
  }
  return [...shelf]
    .map(([tag, albums]) => ({ tag, albums }))
    .sort((left, right) => left.tag.localeCompare(right.tag));
}

/** Starred creators with how many saved albums are theirs. A blank name is no creator. */
export function starredShelf(library: Library): { name: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const { creator } of keptAlbums(library).map((id) => library.albumMeta[id] ?? NO_META)) {
    const name = normalizeText(creator);
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  const names = new Set(library.starredCreators.map(normalizeText).filter(Boolean));
  return [...names].map((name) => ({ name, count: counts.get(name) ?? 0 }));
}

/** Every album in a collection, once. */
export function keptAlbums({ collections }: Library): string[] {
  return [...new Set(collections.flatMap((entry) => entry.albums))];
}
