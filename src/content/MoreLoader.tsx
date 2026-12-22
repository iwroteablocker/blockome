/** The end of a grid: fetches the next page as it comes near, and says so when that stops. */

import { useEffect, useRef, useState } from "preact/hooks";
import { EMPTY_PAGE_LIMIT, PRELOAD_DISTANCE_PX } from "../config/tunables";
import { Button } from "../ui/primitives";
import type { AlbumList } from "./use-album-list";

/** `visibleCount` is what the rules let through: pages that add nothing to it do not load forever. */
export function MoreLoader(props: {
  list: Extract<AlbumList, { status: "ready" }>;
  visibleCount: number;
  onLoad: () => void;
}) {
  const { visibleCount, onLoad } = props;
  const { nextUrl, more } = props.list;
  const sentinel = useRef<HTMLDivElement>(null);
  const countBefore = useRef(-1);
  const [emptyPages, setEmptyPages] = useState(0);
  const isAutomatic = more === "idle" && nextUrl !== null && emptyPages < EMPTY_PAGE_LIMIT;

  useEffect(() => {
    if (countBefore.current < 0) return;
    setEmptyPages((count) => (visibleCount > countBefore.current ? 0 : count + 1));
  }, [nextUrl]);

  const load = () => {
    countBefore.current = visibleCount;
    onLoad();
  };

  useEffect(() => {
    const element = sentinel.current;
    if (!element || !isAutomatic) return undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) load();
      },
      { root: element.closest(".bo-page"), rootMargin: `0px 0px ${PRELOAD_DISTANCE_PX}px 0px` },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [isAutomatic, nextUrl]);

  if (nextUrl === null) return null;
  return (
    <div class="bo-more" ref={sentinel} role="status">
      {(more === "loading" || isAutomatic) && <p>Loading more</p>}
      {more === "idle" && !isAutomatic && (
        <>
          <p>The last {EMPTY_PAGE_LIMIT} pages held nothing your rules let through.</p>
          <Button
            onPress={() => {
              setEmptyPages(0);
              load();
            }}
          >
            Load more
          </Button>
        </>
      )}
      {more === "interstitial" && (
        <>
          <p>Erome asked for a short pause.</p>
          <Button onPress={() => location.assign(nextUrl)}>Open the next page on Erome</Button>
        </>
      )}
      {(more === "network" || more === "unreadable" || more === "gone") && (
        <>
          <p>The next page did not load.</p>
          <Button onPress={load}>Try again</Button>
        </>
      )}
    </div>
  );
}
