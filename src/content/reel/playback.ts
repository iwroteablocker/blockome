/** Small facts about a playing clip: where a seek lands, how time reads, which way it lies. */

import { SEEK_END_GAP_S } from "../../config/tunables";
import type { MediaShape } from "../../erome/album-page";

const SECONDS_PER_MINUTE = 60;

/** Before a clip's length is known there is nowhere to seek to. */
export function seekTo(video: HTMLVideoElement, seconds: number): void {
  if (!Number.isFinite(video.duration) || !Number.isFinite(seconds)) return;
  const end = Math.max(0, video.duration - SEEK_END_GAP_S);
  video.currentTime = Math.min(Math.max(0, seconds), end);
}

/** 75 becomes "1:15". */
export function formatTime(seconds: number): string {
  const whole = Math.floor(seconds);
  const rest = String(whole % SECONDS_PER_MINUTE).padStart(2, "0");
  return `${Math.floor(whole / SECONDS_PER_MINUTE)}:${rest}`;
}

export function shapeOf(width: number, height: number): MediaShape {
  return width > height ? "landscape" : "portrait";
}
