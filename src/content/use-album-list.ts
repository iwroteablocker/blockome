/** The cards of the page the browser loaded, plus the pages fetched after it. */

import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import { EROME_TIMEOUT_MS } from "../config/tunables";
import { isAgeNoticeShown } from "../erome/age-notice";
import type { Follow } from "../erome/follow";
import { fetchListPage, parseListPage } from "../erome/list-page";
import type { AlbumCard, ListPage } from "../erome/list-page";
import type { PageFailure } from "../erome/page-source";
import type { ListRoute } from "../erome/routes";
import { documentParsed } from "./document-parsed";
import type { ShellFailure } from "./ShellFrame";

/** `more` says where the fetch of the next page stands; a failure waits for the user. */
export type AlbumList =
  | { status: "loading" }
  | { status: "failed"; reason: ShellFailure }
  | {
      status: "ready";
      cards: AlbumCard[];
      nextUrl: string | null;
      profileAvatar: string | null;
      follow: Follow;
      more: "idle" | "loading" | PageFailure;
    };

type ReadyList = Extract<AlbumList, { status: "ready" }>;

/** Erome's lists shift while they are paged through, so a card can come back on the next page. */
function append(list: ReadyList, page: ListPage): ReadyList {
  const known = new Set(list.cards.map((card) => card.id));
  const fresh = page.cards.filter((card) => !known.has(card.id));
  return { ...list, cards: [...list.cards, ...fresh], nextUrl: page.nextUrl, more: "idle" };
}

/** Changes a list that is on screen, and leaves any other state alone. */
const whenReady =
  (change: (list: ReadyList) => ReadyList) =>
  (current: AlbumList): AlbumList =>
    current.status === "ready" ? change(current) : current;

export function useAlbumList(route: ListRoute) {
  const [list, setList] = useState<AlbumList>({ status: "loading" });
  const isFetching = useRef(false);

  const readPage = useCallback(async () => {
    await documentParsed();
    if (isAgeNoticeShown(document)) return setList({ status: "failed", reason: "age_notice" });
    const result = parseListPage(document, route, location.href);
    setList(
      result.ok
        ? { status: "ready", ...result.page, more: "idle" }
        : { status: "failed", reason: result.reason },
    );
  }, [route]);

  useEffect(() => void readPage(), [readPage]);

  /** One request at a time, sent as the page would send it. */
  const loadMore = async () => {
    if (list.status !== "ready" || !list.nextUrl || isFetching.current) return;
    isFetching.current = true;
    setList(whenReady((current) => ({ ...current, more: "loading" })));
    const result = await fetchListPage(list.nextUrl, route, {
      fetch: (url, init) => content.fetch(url, init),
      timeoutMs: EROME_TIMEOUT_MS,
    });
    isFetching.current = false;
    setList(
      whenReady((current) =>
        result.ok ? append(current, result.page) : { ...current, more: result.reason },
      ),
    );
  };

  /** Kept with the list, since the page still shows the button as it was loaded. */
  const learnFollow = (follow: Follow) => setList(whenReady((current) => ({ ...current, follow })));

  return { list, loadMore, readPage, learnFollow };
}
