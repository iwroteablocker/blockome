/** What the reel scrolls through: the album before, an album's clips, the album after or the end. */

import type { AlbumMedia, AlbumPage } from "../../erome/album-page";
import type { AlbumCard } from "../../erome/list-page";
import type { PageFailure } from "../../erome/page-source";
import type { AlbumLoad } from "../use-album";

export type Slide =
  | { kind: "previous"; card: AlbumCard }
  | { kind: "media"; item: AlbumMedia }
  | { kind: "next"; card: AlbumCard }
  | { kind: "end" }
  | { kind: "loading" }
  | { kind: "failed"; reason: PageFailure };

/** The albums on either side, `null` where the reel begins or has nothing left. */
export type Neighbours = { previous: AlbumCard | null; following: AlbumCard | null };

const isClip = (item: AlbumMedia) => item.kind === "clip";

/**
 * "Only albums with videos" also means only the videos of an album that has some. A photo album
 * opened on purpose still shows its photos.
 */
function shownMedia(media: readonly AlbumMedia[], videosOnly: boolean): readonly AlbumMedia[] {
  return videosOnly && media.some(isClip) ? media.filter(isClip) : media;
}

/**
 * The album before comes first in every state, so that the slide on screen keeps its place once
 * the page has loaded. Trying again helps every failure but one, so only a removed album offers
 * the next.
 */
export function slidesFor(
  load: AlbumLoad,
  { previous, following }: Neighbours,
  videosOnly: boolean,
): Slide[] {
  const before: Slide[] = previous ? [{ kind: "previous", card: previous }] : [];
  if (load.status === "loading") return [...before, { kind: "loading" }];
  const after: Slide = following ? { kind: "next", card: following } : { kind: "end" };
  if (load.status === "failed") {
    const failed: Slide = { kind: "failed", reason: load.reason };
    return [...before, failed, ...(load.reason === "gone" && following ? [after] : [])];
  }
  return [
    ...before,
    ...shownMedia(load.album.media, videosOnly).map((item) => ({ kind: "media", item }) as const),
    after,
  ];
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
