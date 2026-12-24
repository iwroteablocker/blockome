/** The shell over one Erome list page: the list, its sheets, and the reel opened from it. */

import type { RefObject } from "preact";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { AlbumFacts } from "../domain/classify";
import { queueOf } from "../domain/ops";
import { hydrateMeta } from "../domain/queue";
import type { Follow } from "../erome/follow";
import type { ListRoute } from "../erome/routes";
import { sendOp } from "../platform/messages";
import { AlbumSheet } from "./AlbumSheet";
import { albumMeta, buildAlbumViews } from "./album-view";
import type { AlbumView } from "./album-view";
import { useKeptList } from "./library/kept-list";
import { KeptListScreen } from "./library/KeptListScreen";
import { LibraryScreen } from "./library/LibraryScreen";
import { SaveSheet } from "./library/SaveSheet";
import { ListView } from "./ListView";
import { RulesSheet } from "./rules/RulesSheet";
import type { Shell } from "./shell";
import type { HostMode } from "./shell-host";
import type { Bypass } from "./TopBar";
import { ShellFrame } from "./ShellFrame";
import { ShellReel } from "./ShellReel";
import { useAlbumList } from "./use-album-list";
import type { AlbumList } from "./use-album-list";

type Views = { shell: Shell; views: readonly AlbumView[]; albums: readonly AlbumFacts[] };

/** `bypass` is left out where the views are not the page's own, as in the Library. */
function ListSheets({ shell, views, albums, bypass }: Views & { bypass: Bypass | undefined }) {
  const { sheet } = shell;
  if (sheet?.type === "album" || sheet?.type === "save") {
    const view = views.find(({ card }) => card.id === sheet.albumId);
    if (!view) return null;
    if (sheet.type === "save") return <SaveSheet shell={shell} view={view} />;
    return <AlbumSheet shell={shell} view={view} albums={albums} />;
  }
  if (sheet?.type !== "rules") return null;
  const page = bypass && { views, bypass };
  return <RulesSheet shell={shell} albums={albums} page={page} />;
}

/** Albums imported from links get their title and picture once a list happens to show them. */
function useQueueDetails(shell: Shell, views: readonly AlbumView[]): void {
  const unknown = queueOf(shell.state)
    .albums.filter((row) => !row.meta)
    .map((row) => row.id)
    .join();
  useEffect(() => {
    const ids = new Set(unknown.split(","));
    const shown = views.filter(({ card }) => ids.has(card.id));
    const known = new Map(shown.map(({ card }) => [card.id, albumMeta(card)]));
    const op = hydrateMeta(queueOf(shell.state), known);
    // Rows without details still play, so a lost update only leaves them plain.
    if (op) sendOp(op).catch(() => undefined);
  }, [unknown, views.length]);
}

function ListContent(props: {
  shell: Shell;
  route: ListRoute;
  list: AlbumList;
  loadMore: () => void;
  learnFollow: (follow: Follow) => void;
  shownAt: number;
  scrollTop: RefObject<number>;
  bypass: Bypass;
}) {
  const { shell, list, shownAt, bypass } = props;
  const { state, albumId } = shell;
  const cards = list.status === "ready" ? list.cards : null;
  const ruled = useMemo(
    () => (cards ? buildAlbumViews(cards, state, shownAt) : []),
    [state, cards, shownAt],
  );
  const views = useMemo(
    () => (bypass.isOn ? ruled.map((view) => ({ ...view, isBypassed: true })) : ruled),
    [ruled, bypass.isOn],
  );
  const albums = useMemo(() => views.map((view) => view.facts), [views]);
  useQueueDetails(shell, views);
  const kept = useKeptList(shell);
  const shared = { shell, views: kept?.views ?? views, albums: kept?.albums ?? albums };
  return (
    <>
      <ListView
        shell={shell}
        route={props.route}
        list={list}
        views={views}
        loadMore={props.loadMore}
        learnFollow={props.learnFollow}
        scrollTop={props.scrollTop}
        bypass={bypass}
      />
      {shell.place && (
        <div class="bo-layer" hidden={kept !== null}>
          <LibraryScreen shell={shell} />
        </div>
      )}
      {kept && (
        <div class="bo-layer">
          <KeptListScreen shell={shell} kept={kept} />
        </div>
      )}
      {albumId === null ? (
        <ListSheets {...shared} bypass={kept ? undefined : bypass} />
      ) : (
        <ShellReel {...shared} albumId={albumId} />
      )}
    </>
  );
}

export function ListScreen(props: { route: ListRoute; setHostMode: (mode: HostMode) => void }) {
  const { route, setHostMode } = props;
  const { list, loadMore, readPage, learnFollow } = useAlbumList(route);
  const [shownAt] = useState(Date.now);
  const scrollTop = useRef(0);
  // Of this page alone: every other list is its own document, and starts with the rules on.
  const [isBypassed, setBypassed] = useState(false);
  return (
    <ShellFrame
      documentAlbum={null}
      failure={list.status === "failed" ? list.reason : null}
      onRetry={() => void readPage()}
      setHostMode={setHostMode}
    >
      {(shell) => (
        <ListContent
          shell={shell}
          route={route}
          list={list}
          loadMore={() => void loadMore()}
          learnFollow={learnFollow}
          shownAt={shownAt}
          scrollTop={scrollTop}
          bypass={{ isOn: isBypassed, set: setBypassed }}
        />
      )}
    </ShellFrame>
  );
}
