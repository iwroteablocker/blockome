/** What the add-on learns when the user opens an album: that it was opened, and what it shows. */

import { MARK } from "../domain/schema";
import type { AlbumPage } from "../erome/album-page";
import { sendOp } from "../platform/messages";
import { albumMeta } from "./album-view";
import { cardOf } from "./reel/slides";

function whenVisible(): Promise<void> {
  if (document.visibilityState === "visible") return Promise.resolve();
  return new Promise((resolve) => {
    const check = () => {
      if (document.visibilityState !== "visible") return;
      document.removeEventListener("visibilitychange", check);
      resolve();
    };
    document.addEventListener("visibilitychange", check);
  });
}

/**
 * Records the tags, what the user liked or reposted, and the details of an album the Library
 * keeps, at once, but the opened mark only when the user looks at the page.
 */
export async function recordAlbumVisit(album: AlbumPage): Promise<void> {
  const { id: albumId, tags, reactions } = album;
  const meta = albumMeta(cardOf(album, null), tags);
  await sendOp({
    type: "batch",
    ops: [
      { type: "cacheAlbumTags", albumId, tags },
      ...(reactions ? [{ type: "mirrorReactions", albumId, reactions } as const] : []),
      { type: "libraryRemember", albumId, meta },
    ],
  });
  await whenVisible();
  await sendOp({
    type: "recordMarks",
    marks: [{ albumId, state: MARK.opened, at: Date.now() }],
  });
}
