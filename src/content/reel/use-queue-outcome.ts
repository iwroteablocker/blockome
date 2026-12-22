/** Takes an album the reel plays from Next Up off the queue, and settles played or skipped. */

import { useEffect, useState } from "preact/hooks";
import { SKIP_THRESHOLD_S } from "../../config/tunables";
import type { Op } from "../../domain/ops";
import type { QueueOutcome } from "../../domain/schema";
import type { AlbumMedia } from "../../erome/album-page";
import { sendOp } from "../../platform/messages";
import { albumMeta } from "../album-view";
import type { Shell } from "../shell";
import type { AlbumLoad } from "../use-album";
import { cardOf } from "./slides";

const MS_PER_S = 1000;

function record(op: Op): void {
  sendOp(op).catch((error: unknown) => {
    console.warn("block-ome: Next Up was not updated", error);
  });
}

/** An album leaves the queue once its page is there: one that did not load stays for later. */
function leaveOp(albumId: string, load: AlbumLoad): Op | null {
  const leave = (outcome: QueueOutcome): Op => ({
    type: "queueLeave",
    albums: [albumId],
    profiles: [],
    outcome,
  });
  if (load.status === "failed" && load.reason === "gone") return leave("removed");
  if (load.status !== "ready") return null;
  const meta = albumMeta(cardOf(load.album, null));
  return {
    type: "batch",
    ops: [{ type: "queueMeta", entries: [[albumId, meta]] }, leave("skipped")],
  };
}

/**
 * The album counts as skipped until the threshold, its end or its second clip is reached. The
 * phone can end the page at any moment, so the history holds the right answer all along.
 */
export function useQueueOutcome(options: {
  shell: Shell;
  load: AlbumLoad;
  /** Which of the album's clips and photos is on screen, from 0. */
  clip: number;
  item: AlbumMedia | null;
  video: HTMLVideoElement | null;
}): void {
  const { shell, load, clip, item, video } = options;
  const { albumId, isFromQueue } = shell;
  const [isPlayed, setPlayed] = useState(false);
  const isPhoto = item?.kind === "photo";

  useEffect(() => {
    const op = isFromQueue && albumId !== null && leaveOp(albumId, load);
    if (op) record(op);
  }, [isFromQueue, load]);

  useEffect(() => {
    if (clip > 0 && item) setPlayed(true);
  }, [clip, item]);

  useEffect(() => {
    if (!video) return undefined;
    const check = () => {
      if (video.currentTime >= SKIP_THRESHOLD_S) setPlayed(true);
    };
    const finish = () => setPlayed(true);
    video.addEventListener("timeupdate", check);
    video.addEventListener("ended", finish);
    return () => {
      video.removeEventListener("timeupdate", check);
      video.removeEventListener("ended", finish);
    };
  }, [video]);

  useEffect(() => {
    if (!isPhoto) return undefined;
    const timer = setTimeout(() => setPlayed(true), SKIP_THRESHOLD_S * MS_PER_S);
    return () => clearTimeout(timer);
  }, [isPhoto]);

  useEffect(() => {
    if (!isPlayed || !isFromQueue || albumId === null) return;
    record({ type: "historyOutcome", albumId, outcome: "played" });
  }, [isPlayed, isFromQueue]);
}
