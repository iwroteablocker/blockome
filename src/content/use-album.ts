/** The album in the reel: read from the page the browser loaded, or fetched over a list. */

import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import { EROME_TIMEOUT_MS } from "../config/tunables";
import { isAgeNoticeShown } from "../erome/age-notice";
import { fetchAlbumPage, parseAlbumPage } from "../erome/album-page";
import type { AlbumPage } from "../erome/album-page";
import type { PageFailure } from "../erome/page-source";
import { eromeUrl } from "../erome/routes";
import { sendOp } from "../platform/messages";
import { recordAlbumVisit } from "./album-visit";
import { documentParsed } from "./document-parsed";
import type { ShellFailure } from "./ShellFrame";

/** `page` is the fetched document, kept for the capture button of dev builds only. */
export type AlbumLoad =
  | { status: "loading" }
  | { status: "failed"; reason: PageFailure }
  | { status: "ready"; album: AlbumPage; page: Document | null };

/** The album whose page this document is. Reading it asks Erome for nothing. */
export function useDocumentAlbum(albumId: string) {
  const [load, setLoad] = useState<AlbumLoad>({ status: "loading" });
  const [failure, setFailure] = useState<ShellFailure | null>(null);

  const read = useCallback(async () => {
    await documentParsed();
    if (isAgeNoticeShown(document)) return setFailure("age_notice");
    const result = parseAlbumPage(document, albumId, location.href);
    if (!result.ok) return setFailure(result.reason);
    setFailure(null);
    setLoad({ status: "ready", album: result.album, page: null });
  }, [albumId]);

  useEffect(() => void read(), [read]);
  return { load, failure, read };
}

/** Erome has removed the album; if the Library keeps it, it is now all there is. */
function reportGone(albumId: string): void {
  sendOp({ type: "albumGone", albumId }).catch((error: unknown) => {
    console.warn("block-ome: a removed album was not marked", error);
  });
}

/**
 * Fetches an album's page once, as opening it would, and records the visit. Going back to an
 * album read before asks Erome for nothing and has it at once.
 */
export function useFetchedAlbum(albumId: string | null) {
  const known = useRef(new Map<string, AlbumLoad>());
  const [load, setLoad] = useState<{ albumId: string; load: AlbumLoad } | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (albumId === null || known.current.has(albumId)) return undefined;
    let isWanted = true;
    const url = eromeUrl({ kind: "album", id: albumId }, location.href);
    const settle = (next: AlbumLoad) => setLoad({ albumId, load: next });
    settle({ status: "loading" });
    void fetchAlbumPage(albumId, url, {
      fetch: (target, init) => content.fetch(target, init),
      timeoutMs: EROME_TIMEOUT_MS,
    }).then((result) => {
      if (!isWanted) return;
      if (!result.ok) {
        if (result.reason === "gone") reportGone(albumId);
        return settle({ status: "failed", reason: result.reason });
      }
      const page = __DEV__ ? result.page : null;
      const ready: AlbumLoad = { status: "ready", album: result.album, page };
      known.current.set(albumId, ready);
      settle(ready);
      recordAlbumVisit(result.album).catch((error: unknown) => {
        console.warn("block-ome: this visit was not recorded", error);
      });
    });
    return () => {
      isWanted = false;
    };
  }, [albumId, attempt]);

  const read = albumId === null ? undefined : known.current.get(albumId);
  const isCurrent = load !== null && load.albumId === albumId;
  return {
    load: read ?? (isCurrent ? load.load : ({ status: "loading" } as const)),
    retry: () => setAttempt((count) => count + 1),
  };
}
