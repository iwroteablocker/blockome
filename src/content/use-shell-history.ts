/** The shell's place in the browser's history: the open album, Library screen and sheets. */

import { useEffect, useRef, useState } from "preact/hooks";
import { isEromePage } from "../erome/links";
import { eromeUrl, parseEromeRoute } from "../erome/routes";
import type { Place } from "./shell";
import { shownList } from "./tab-choice";

/**
 * What one history entry of this document stands for. `depth` counts from the page as loaded;
 * `root` is the depth of the list under an open Library screen.
 */
type Entry = { depth: number; root: number; isSheet: boolean; place: Place | null };
type StoredEntry = { boDepth?: number; boRoot?: number; boSheet?: boolean; boLibrary?: boolean };

/**
 * The page can read `history.state`, so it only says that the Library is open. Which screen of
 * it is remembered here, and after a reload its front page stands in.
 */
const places = new Map<number, Place>();

function currentEntry(): Entry {
  const state = history.state as StoredEntry | null;
  const depth = state?.boDepth ?? 0;
  const place = state?.boLibrary ? (places.get(depth) ?? ({ kind: "library" } as const)) : null;
  return { depth, root: state?.boRoot ?? 0, isSheet: state?.boSheet ?? false, place };
}

function albumInUrl(): string | null {
  const route = parseEromeRoute(location.href);
  return route?.kind === "album" ? route.id : null;
}

function albumUrl(id: string): string {
  return eromeUrl({ kind: "album", id }, location.href);
}

/** What the browser knows about the pages under this one. */
type Below = { length: number; referrer: string; list: string | null; explore: string };

/**
 * Where leaving the reel leads: `back` that many entries where the history holds what lies under
 * the album, otherwise on to an address. On an album's own page only the browser's referrer says
 * that something lies below; without one, the list this tab showed last stands in for it.
 */
export function wayOut(
  entry: { depth: number; isSheet: boolean },
  { length, referrer, list, explore }: Below,
): { back: number } | { to: string } {
  const steps = entry.isSheet ? 2 : 1;
  if (entry.depth >= steps || (length > steps && isEromePage(referrer))) return { back: steps };
  return { to: list !== null && isEromePage(list) ? list : explore };
}

/**
 * The address names the album on screen, so a reload or a shared link leads back to it. An open
 * sheet adds an entry of its own. Closing a sheet by hand leaves that entry for the next one,
 * because going back asynchronously could race a sheet that opens right after; a Back that
 * finds it spare goes one further, to where the user meant.
 */
export function useShellHistory(sheet: { isOpen: boolean; close: () => void }) {
  const [albumId, setAlbumId] = useState(albumInUrl);
  const entry = useRef(currentEntry());
  const [place, setPlace] = useState(entry.current.place);
  const isLeaving = useRef(false);

  const push = (change: Partial<Omit<Entry, "depth">>, url?: string) => {
    const depth = entry.current.depth + 1;
    entry.current = { ...entry.current, isSheet: false, ...change, depth };
    const { root, isSheet, place: open } = entry.current;
    if (open) places.set(depth, open);
    const stored: StoredEntry = {
      boDepth: depth,
      boRoot: root,
      boSheet: isSheet,
      boLibrary: open !== null,
    };
    history.pushState(stored, "", url);
  };

  useEffect(() => {
    if (sheet.isOpen && !entry.current.isSheet) push({ isSheet: true });
  }, [sheet.isOpen]);

  useEffect(() => {
    const onPopState = () => {
      const from = entry.current;
      entry.current = currentEntry();
      isLeaving.current = false;
      if (from.isSheet && entry.current.depth === from.depth - 1) {
        if (!sheet.isOpen) return history.back();
        sheet.close();
        // The reel may have moved on while the sheet's entry was on top of this one.
        if (albumId !== null) history.replaceState(history.state, "", albumUrl(albumId));
        return;
      }
      if (sheet.isOpen) sheet.close();
      setAlbumId(albumInUrl());
      setPlace(entry.current.place);
    };
    // A page kept in the back-forward cache comes back as it was left: leaving.
    const onPageShow = () => {
      isLeaving.current = false;
    };
    addEventListener("popstate", onPopState);
    addEventListener("pageshow", onPageShow);
    return () => {
      removeEventListener("popstate", onPopState);
      removeEventListener("pageshow", onPageShow);
    };
  }, [sheet.isOpen, sheet.close, albumId]);

  /** One album replaces the other, so Back always leads out of the reel in one step. */
  const showAlbum = (id: string) => {
    if (albumId === null) push({}, albumUrl(id));
    else history.replaceState(history.state, "", albumUrl(id));
    setAlbumId(id);
  };

  /** Steps over the album and any sheet entry above it. */
  const leaveAlbum = () => {
    if (isLeaving.current) return;
    isLeaving.current = true;
    const way = wayOut(entry.current, {
      length: history.length,
      referrer: document.referrer,
      list: shownList.get(),
      explore: eromeUrl({ kind: "explore", sort: "hot" }, location.href),
    });
    if ("back" in way) history.go(-way.back);
    else location.assign(way.to);
  };

  const showPlace = (next: Place) => {
    const root = entry.current.place ? entry.current.root : entry.current.depth;
    push({ place: next, root });
    setPlace(next);
  };

  /** From any Library screen straight back to the list. */
  const leavePlace = () => history.go(entry.current.root - entry.current.depth);

  return { albumId, place, showAlbum, leaveAlbum, showPlace, leavePlace };
}
