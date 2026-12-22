/** The albums one reel has shown, in order, so that scrolling up leads back to each of them. */

import type { AlbumCard } from "../../erome/list-page";
import { cardFromMeta } from "../album-view";

/**
 * `clip` is the clip the album was left at. It and `card` are filled in while the album is on
 * screen. `isQueued`: it was played from Next Up, which it has left since.
 */
export type Stop = { card: AlbumCard; isQueued: boolean; clip: number };
export type Trail = { stops: readonly Stop[]; at: number };

export const NO_TRAIL: Trail = { stops: [], at: -1 };

/**
 * The trail with this album on screen. One that is not where the trail stands goes to its end,
 * even when picked halfway back, so that no album shown earlier is ever dropped.
 */
export function arriveAt(trail: Trail, albumId: string, isQueued: boolean): Trail {
  if (trail.stops[trail.at]?.card.id === albumId) return trail;
  const others = trail.stops.filter(({ card }) => card.id !== albumId);
  const stop = { card: cardFromMeta(albumId, undefined), isQueued, clip: 0 };
  return { stops: [...others, stop], at: others.length };
}
