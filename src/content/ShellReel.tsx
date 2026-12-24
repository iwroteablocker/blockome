/** The reel over whatever it was opened from: on down that list, then into Next Up, and back up. */

import { useMemo, useRef } from "preact/hooks";
import type { AlbumFacts } from "../domain/classify";
import { canPlay } from "./album-view";
import type { AlbumView } from "./album-view";
import { nextQueued } from "./next-up/next-up";
import { Reel } from "./reel/Reel";
import { cardOf } from "./reel/slides";
import { arriveAt, NO_TRAIL } from "./reel/trail";
import type { Stop } from "./reel/trail";
import type { Shell } from "./shell";
import { useFetchedAlbum } from "./use-album";
import type { AlbumLoad } from "./use-album";

/** An album the browser loaded itself, which nobody has to ask Erome for again. */
export type OwnAlbum = { albumId: string; load: AlbumLoad; retry: () => void };

/** `views` are the list below, empty on an album's own page; `albums` what a block would reach. */
export function ShellReel(props: {
  shell: Shell;
  albumId: string;
  views: readonly AlbumView[];
  albums: readonly AlbumFacts[] | null;
  own?: OwnAlbum;
}) {
  const { shell, albumId, views, own } = props;
  const { state, isFromQueue } = shell;
  const isOwn = own?.albumId === albumId;
  const fetched = useFetchedAlbum(isOwn ? null : albumId);
  const { load, retry } = isOwn ? own : fetched;

  const position = views.findIndex(({ card }) => card.id === albumId);
  const listed = views[position]?.card ?? null;

  const trail = useRef(NO_TRAIL);
  trail.current = arriveAt(trail.current, albumId, isFromQueue);
  const { stops, at } = trail.current;
  const stop = stops[at] as Stop;
  if (listed) stop.card = listed;
  else if (load.status === "ready") stop.card = cardOf(load.album, null);

  const retrace = stops[at + 1];
  const below =
    retrace || isFromQueue || position < 0 ? undefined : views.slice(position + 1).find(canPlay);
  const queued = useMemo(
    () => (retrace || below ? null : nextQueued(state, albumId)),
    [retrace === undefined, below === undefined, state, albumId],
  );

  /** Along the trail nothing is taken off Next Up again and nothing is asked of Erome. */
  const goAlong = (place: number) => {
    const target = stops[place];
    if (!target) return;
    trail.current = { stops, at: place };
    if (target.isQueued) shell.playQueued(target.card.id);
    else shell.openAlbum(target.card.id);
  };
  const goOn = () => {
    if (retrace) goAlong(at + 1);
    else if (below) shell.openAlbum(below.card.id);
    else if (queued) shell.playQueued(queued.id);
  };

  return (
    <Reel
      shell={shell}
      load={load}
      card={listed}
      previous={stops[at - 1]?.card ?? null}
      following={retrace?.card ?? below?.card ?? queued}
      onPrevious={() => goAlong(at - 1)}
      onNext={goOn}
      startClip={stop.clip}
      onClip={(clip) => (stop.clip = clip)}
      hasLeftQueue={stop.hasLeftQueue}
      onLeftQueue={() => (stop.hasLeftQueue = true)}
      albums={props.albums}
      onRetry={retry}
    />
  );
}
