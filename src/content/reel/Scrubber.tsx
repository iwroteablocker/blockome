/** The position strip under a clip: drag anywhere on it, or use the arrow keys. */

import { useEffect, useRef } from "preact/hooks";
import { SCRUB_STEP_S } from "../../config/tunables";
import { formatTime, seekTo } from "./playback";

const REDRAW_ON = ["timeupdate", "seeked", "loadedmetadata"] as const;

/** Drawn straight from the clip's own events, so playing never re-renders the reel. */
export function Scrubber(props: {
  video: HTMLVideoElement | null;
  onScrubbing: (isScrubbing: boolean) => void;
}) {
  const { video } = props;
  const bar = useRef<HTMLDivElement>(null);
  const clock = useRef<HTMLElement>(null);
  const isHeld = useRef(false);

  const draw = () => {
    const element = bar.current;
    if (!element || !clock.current) return;
    const length = video && Number.isFinite(video.duration) ? video.duration : 0;
    const now = video?.currentTime ?? 0;
    element.style.setProperty("--progress", String(length ? Math.min(1, now / length) : 0));
    element.setAttribute("aria-valuemax", String(Math.floor(length)));
    element.setAttribute("aria-valuenow", String(Math.floor(now)));
    element.setAttribute("aria-valuetext", `${formatTime(now)} of ${formatTime(length)}`);
    clock.current.textContent = `${formatTime(now)} / ${formatTime(length)}`;
  };

  useEffect(() => {
    draw();
    if (!video) return undefined;
    for (const type of REDRAW_ON) video.addEventListener(type, draw);
    return () => {
      for (const type of REDRAW_ON) video.removeEventListener(type, draw);
    };
  }, [video]);

  const moveTo = (seconds: number) => {
    if (!video) return;
    seekTo(video, seconds);
    draw();
  };
  const follow = (event: PointerEvent) => {
    const { offsetWidth } = event.currentTarget as HTMLElement;
    if (offsetWidth > 0) moveTo((event.offsetX / offsetWidth) * (video?.duration ?? 0));
  };
  const letGo = () => {
    if (!isHeld.current) return;
    isHeld.current = false;
    props.onScrubbing(false);
  };

  return (
    <div
      ref={bar}
      class="bo-scrubber"
      role="slider"
      tabIndex={0}
      aria-label="Position in clip"
      aria-valuemin={0}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        isHeld.current = true;
        event.currentTarget.setPointerCapture(event.pointerId);
        props.onScrubbing(true);
        follow(event);
      }}
      onPointerMove={(event) => isHeld.current && follow(event)}
      onPointerUp={letGo}
      onPointerCancel={letGo}
      onKeyDown={({ key }) => {
        if (key === "ArrowLeft") moveTo((video?.currentTime ?? 0) - SCRUB_STEP_S);
        if (key === "ArrowRight") moveTo((video?.currentTime ?? 0) + SCRUB_STEP_S);
      }}
    >
      <b ref={clock} />
      <i />
    </div>
  );
}
