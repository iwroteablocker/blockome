/** Next Up as the shell sees it: each row with why it would be passed over, and what is next. */

import { hashText } from "../../domain/hash";
import { markIn } from "../../domain/marks";
import { queueOf, settingsOf } from "../../domain/ops";
import type { StorageState } from "../../domain/ops";
import { isOpenedSinceQueued, pickNext } from "../../domain/queue";
import { isSkippingOpened } from "../../domain/schema";
import type { QueuedAlbum } from "../../domain/schema";
import type { AlbumCard } from "../../erome/list-page";
import { buildKeptViews, canPlay, cardStatus } from "../album-view";
import type { AlbumView } from "../album-view";
import type { Labels } from "../labels";

/** `passedOver` says why the row stays queued without playing, `null` for one that plays. */
export type QueuedRow = { row: QueuedAlbum; view: AlbumView; passedOver: string | null };

const HASH_RANGE = 2 ** 32;

function viewsOf(state: StorageState): Map<string, AlbumView> {
  const views = buildKeptViews(queueOf(state).albums, state);
  return new Map(views.map((view) => [view.card.id, view]));
}

export function queuedRows(state: StorageState, labels: Labels): QueuedRow[] {
  const views = viewsOf(state);
  const skipsOpened = isSkippingOpened(settingsOf(state));
  const reasonFor = (row: QueuedAlbum, view: AlbumView): string | null => {
    if (view.isGone) return "Removed by Erome";
    const status = cardStatus(view, labels);
    if (status.state === "blocked") return `Blocked: ${status.reason}`;
    const isOpened = isOpenedSinceQueued(row, markIn(state, row.id));
    return skipsOpened && isOpened ? "Opened already" : null;
  };
  return queueOf(state).albums.map((row) => {
    const view = views.get(row.id) as AlbumView;
    return { row, view, passedOver: reasonFor(row, view) };
  });
}

/**
 * The album Next Up plays after `playing`, or first of all without one. In random order the
 * pick follows from what is playing, so that "Next:" does not change with every redraw.
 */
export function nextQueued(state: StorageState, playing: string | null): AlbumCard | null {
  const queue = queueOf(state);
  const views = viewsOf(state);
  const settings = settingsOf(state);
  const roll = () => hashText(`${playing}/${queue.albums.length}`) / HASH_RANGE;
  const { album } = pickNext(
    queue,
    (albumId) => markIn(state, albumId),
    settings.nextUp.random ? roll : null,
    {
      isSkippingOpened: isSkippingOpened(settings),
      isPassedOver: ({ id }) => id === playing || !canPlay(views.get(id) as AlbumView),
    },
  );
  return album ? (views.get(album.id)?.card ?? null) : null;
}
