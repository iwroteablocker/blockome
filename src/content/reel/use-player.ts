/** Playing, seeking and speed of the clip on screen, and the word that flashes up for them. */

import { useState } from "preact/hooks";
import { REEL_HOLD_RATE } from "../../config/tunables";
import { seekTo } from "./playback";
import { useIsPageVisible } from "./use-page-visible";

export type Feedback = { side: "left" | "center" | "right"; text: string; key: number };

/** `isPlaying` is what the user wants; `isRunning` also waits out a drag and a hidden tab. */
export function usePlayer() {
  const [video, setVideo] = useState<HTMLVideoElement | null>(null);
  const [isPlaying, setPlaying] = useState(true);
  const [isScrubbing, setScrubbing] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const isPageVisible = useIsPageVisible();

  const flash = (side: Feedback["side"], text: string) =>
    setFeedback({ side, text, key: performance.now() });

  return {
    video,
    setVideo,
    isPlaying,
    isRunning: isPlaying && !isScrubbing && isPageVisible,
    isScrubbing,
    setScrubbing,
    feedback,
    stop: () => setPlaying(false),
    toggle: () => {
      if (video) setPlaying(!isPlaying);
    },
    seekBy: (seconds: number) => {
      if (!video) return;
      seekTo(video, video.currentTime + seconds);
      if (seconds < 0) flash("left", `${-seconds} s back`);
      else flash("right", `${seconds} s ahead`);
    },
    speedUp: (isHeld: boolean) => {
      if (!video) return;
      video.playbackRate = isHeld ? REEL_HOLD_RATE : 1;
      if (isHeld) flash("center", `${REEL_HOLD_RATE}x`);
      else setFeedback(null);
    },
  };
}

export type Player = ReturnType<typeof usePlayer>;
