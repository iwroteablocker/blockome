/** Marks albums as seen once the user has scrolled past them. */

import type { RefObject } from "preact";
import { useEffect, useRef } from "preact/hooks";
import { SEEN_DELAY_MS } from "../config/tunables";
import type { MarkRecord } from "../domain/marks";
import { MARK } from "../domain/schema";
import { sendOp } from "../platform/messages";
import type { AlbumView } from "./album-view";

/**
 * Returns the scroll handler. Grid children stand in the order of `views`, so what has left over
 * the top edge is a prefix of them. A lost mark only leaves a card undimmed, so failures are
 * dropped.
 */
export function useSeenMarks(
  grid: RefObject<HTMLDivElement | null>,
  views: readonly AlbumView[],
  isOn: boolean,
): () => void {
  const timer = useRef(0);
  const sent = useRef(new Set<string>());
  const latest = useRef(views);
  latest.current = views;

  const record = () => {
    const marks: MarkRecord[] = [];
    const at = Date.now();
    for (const [index, element] of [...(grid.current?.children ?? [])].entries()) {
      if (element.getBoundingClientRect().bottom > 0) break;
      const albumId = latest.current[index]?.card.id;
      if (!albumId || sent.current.has(albumId)) continue;
      sent.current.add(albumId);
      marks.push({ albumId, state: MARK.seen, at });
    }
    if (marks.length > 0) sendOp({ type: "recordMarks", marks }).catch(() => undefined);
  };

  useEffect(() => () => clearTimeout(timer.current), []);
  return () => {
    clearTimeout(timer.current);
    if (isOn) timer.current = window.setTimeout(record, SEEN_DELAY_MS);
  };
}
