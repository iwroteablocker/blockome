/** One Erome list as the shell shows it: bars, profile header, grid, and the way to more. */

import type { RefObject } from "preact";
import { useLayoutEffect, useRef, useState } from "preact/hooks";
import { settingsOf } from "../domain/ops";
import type { Follow } from "../erome/follow";
import type { ListRoute } from "../erome/routes";
import { Button, EmptyState } from "../ui/primitives";
import { AlbumGrid, LoadingGrid } from "./AlbumGrid";
import { isBlocked, isRuledOut } from "./album-view";
import type { AlbumView } from "./album-view";
import { MoreLoader } from "./MoreLoader";
import { ProfileBar, ProfileHeader } from "./ProfileHeader";
import type { Shell } from "./shell";
import { BrowseHeader, useCondensed } from "./TopBar";
import type { Bypass } from "./TopBar";
import type { AlbumList } from "./use-album-list";
import { useHeldPlace } from "./use-held-place";
import { useSeenMarks } from "./use-seen-marks";

function EmptyList({ shell, hasAlbums }: { shell: Shell; hasAlbums: boolean }) {
  if (!hasAlbums) return <EmptyState title="No albums here" detail="Erome has nothing to list." />;
  return (
    <EmptyState title="Nothing left here" detail="Your rules or filters hide all of it.">
      <Button icon="shield" onPress={() => shell.openSheet({ type: "rules" })}>
        Open Rules
      </Button>
    </EmptyState>
  );
}

export function ListView(props: {
  shell: Shell;
  route: ListRoute;
  list: AlbumList;
  views: readonly AlbumView[];
  loadMore: () => void;
  learnFollow: (follow: Follow) => void;
  /** Survives a visit to Raw, which unmounts this view. */
  scrollTop: RefObject<number>;
  bypass: Bypass;
}) {
  const { shell, route, list, views, scrollTop, bypass } = props;
  const settings = settingsOf(shell.state);
  const page = useRef<HTMLDivElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const [onlyUnopened, setOnlyUnopened] = useState(false);
  const { isCondensed, onScroll } = useCondensed();

  const hiddenCount = views.filter(isRuledOut).length;
  const visible = views.filter(
    (view) =>
      !(settings.hiddenMode === "hide" && isBlocked(view)) && !(onlyUnopened && view.isOpened),
  );
  const markSeen = useSeenMarks(grid, visible, settings.marks.seen);

  useLayoutEffect(() => {
    page.current?.scrollTo({ top: scrollTop.current ?? 0 });
  }, []);

  const isCovered = shell.albumId !== null || shell.place !== null;
  useHeldPlace(page, grid, isCovered);

  const trackScroll = (event: Event) => {
    if (isCovered) return;
    const top = (event.currentTarget as HTMLElement).scrollTop;
    scrollTop.current = top;
    onScroll(top);
    markSeen();
  };

  return (
    <div class="bo-page" ref={page} onScroll={trackScroll}>
      {route.kind === "profile" ? (
        <>
          <ProfileBar
            shell={shell}
            name={route.name}
            hiddenCount={hiddenCount}
            isBypassed={bypass.isOn}
          />
          <ProfileHeader
            shell={shell}
            hiddenCount={hiddenCount}
            bypass={bypass}
            route={route}
            avatar={list.status === "ready" ? list.profileAvatar : null}
            follow={list.status === "ready" ? list.follow : null}
            onFollow={props.learnFollow}
            views={views}
          />
        </>
      ) : (
        <BrowseHeader
          shell={shell}
          route={route}
          hiddenCount={hiddenCount}
          isCondensed={isCondensed}
          onlyUnopened={onlyUnopened}
          onOnlyUnopened={setOnlyUnopened}
          bypass={bypass}
        />
      )}
      {list.status === "loading" && <LoadingGrid />}
      {list.status === "ready" && (
        <main>
          <AlbumGrid
            shell={shell}
            owner={route.kind === "profile" ? route.name : null}
            views={visible}
            gridRef={grid}
          />
          {visible.length === 0 && <EmptyList shell={shell} hasAlbums={views.length > 0} />}
          <MoreLoader list={list} visibleCount={visible.length} onLoad={props.loadMore} />
        </main>
      )}
    </div>
  );
}
