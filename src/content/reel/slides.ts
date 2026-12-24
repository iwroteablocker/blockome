/** What the reel scrolls through: the album before, an album's clips, the album after or the end. */

import type { AlbumMedia, AlbumPage } from "../../erome/album-page";
import type { AlbumCard } from "../../erome/list-page";
import type { PageFailure } from "../../erome/page-source";
import type { AlbumLoad } from "../use-album";

/** A media slide's `id` is its item's place among all the album's clips and photos, shown or not. */
export type Slide =
  | { kind: "previous"; card: AlbumCard }
  | { kind: "media"; item: AlbumMedia; id: number }
  | { kind: "next"; card: AlbumCard }
  | { kind: "end" }
  | { kind: "loading" }
  | { kind: "failed"; reason: PageFailure };

/** The albums on either side, `null` where the reel begins or has nothing left. */
export type Neighbours = { previous: AlbumCard | null; following: AlbumCard | null };

const isClip = (item: AlbumMedia) => item.kind === "clip";

export const hasClipsAndPhotos = (media: readonly AlbumMedia[]) =>
  media.some(isClip) && !media.every(isClip);

/** Without photos an album that has clips shows those alone; a photo album keeps its photos. */
function mediaSlides(media: readonly AlbumMedia[], withPhotos: boolean): Slide[] {
  const isEverything = withPhotos || !media.some(isClip);
  return media.flatMap((item, id) =>
    isEverything || isClip(item) ? [{ kind: "media", item, id }] : [],
  );
}

/**
 * Where the album's item `id` lies among these slides, or else the shown one nearest to it, the
 * later of two. -1 while there is no media.
 */
export function slideOf(slides: readonly Slide[], id: number): number {
  let found = -1;
  let gap = Infinity;
  slides.forEach((slide, at) => {
    if (slide.kind !== "media" || Math.abs(slide.id - id) > gap) return;
    found = at;
    gap = Math.abs(slide.id - id);
  });
  return found;
}

/**
 * The album before comes first in every state, so that the slide on screen keeps its place once
 * the page has loaded. Trying again helps every failure but one, so only a removed album offers
 * the next.
 */
export function slidesFor(
  load: AlbumLoad,
  { previous, following }: Neighbours,
  withPhotos: boolean,
): Slide[] {
  const before: Slide[] = previous ? [{ kind: "previous", card: previous }] : [];
  if (load.status === "loading") return [...before, { kind: "loading" }];
  const after: Slide = following ? { kind: "next", card: following } : { kind: "end" };
  if (load.status === "failed") {
    const failed: Slide = { kind: "failed", reason: load.reason };
    return [...before, failed, ...(load.reason === "gone" && following ? [after] : [])];
  }
  return [...before, ...mediaSlides(load.album.media, withPhotos), after];
}

/** An album page as the card a list shows for it. A list's own cover is the better picture. */
export function cardOf(album: AlbumPage, card: AlbumCard | null): AlbumCard {
  const clips = album.media.filter(isClip);
  return {
    id: album.id,
    title: album.title,
    creator: album.creator?.name ?? card?.creator ?? "",
    avatar: album.creator?.avatar ?? null,
    cover: card?.cover ?? clips[0]?.poster ?? null,
    videos: clips.length,
    images: album.media.length - clips.length,
  };
}
