/** The edge-to-edge grid of cards, and what stands in for it while loading or empty. */

import type { Ref } from "preact";
import { settingsOf } from "../domain/ops";
import { MediaCard } from "../ui/media-card";
import { toggleQueuedAlbum } from "./actions";
import { cardDetail, cardStatus } from "./album-view";
import type { AlbumView } from "./album-view";
import type { Shell } from "./shell";

const PLACEHOLDER_COUNT = 8;

export function AlbumGrid(props: {
  shell: Shell;
  /** The creator whose page this is, `null` anywhere else. */
  owner: string | null;
  views: readonly AlbumView[];
  gridRef?: Ref<HTMLDivElement>;
}) {
  const { shell, owner } = props;
  const { labels, run } = shell;
  const { marks } = settingsOf(shell.state);

  /** On a profile the creator's own cards lead nowhere new, so their caption opens the album. */
  const openCreator = ({ card, isGone }: AlbumView) => {
    if (isGone) return shell.openSheet({ type: "kept", albumId: card.id });
    if (card.creator === owner || !card.creator) shell.openAlbum(card.id);
    else shell.goTo({ kind: "profile", name: card.creator, tab: "all" });
  };

  return (
    <div class="bo-grid" ref={props.gridRef ?? null}>
      {props.views.map((view) => {
        const { card, isGone } = view;
        const openSheet = () =>
          shell.openSheet({ type: isGone ? "kept" : "album", albumId: card.id });
        return (
          <MediaCard
            key={card.id}
            cover={labels.image(card.id, card.cover)}
            title={labels.title(card.id, card.title)}
            creator={labels.creator(card.creator)}
            detail={cardDetail(card)}
            status={cardStatus(view, labels)}
            isQueued={view.isQueued}
            isOpened={marks.opened && view.isOpened}
            isSeen={marks.seen && view.isSeen}
            isLiked={view.isLiked}
            isReposted={view.isReposted}
            isSaved={view.isSaved}
            onPlay={() => shell.openAlbum(card.id)}
            onDetails={openSheet}
            onFilter={openSheet}
            onQueue={() => run(toggleQueuedAlbum(view))}
            onCreator={() => openCreator(view)}
          />
        );
      })}
    </div>
  );
}

export function LoadingGrid() {
  return (
    <div class="bo-grid is-loading" role="status" aria-label="Loading albums">
      {Array.from({ length: PLACEHOLDER_COUNT }, (_, slot) => (
        <i key={slot} class="bo-card-placeholder" />
      ))}
    </div>
  );
}
