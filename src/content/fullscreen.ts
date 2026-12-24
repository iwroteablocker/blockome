/** Fullscreen, the one way an extension can put the browser's own bars away. */

import { useEffect, useState } from "preact/hooks";

/** Must run inside the tap itself. Without fullscreen the shell still fills the browser's page. */
export function enterFullscreen(): void {
  if (document.fullscreenElement) return;
  document.documentElement.requestFullscreen({ navigationUI: "hide" }).catch(() => undefined);
}

export function useIsFullscreen(): boolean {
  const [isFullscreen, setFullscreen] = useState(() => Boolean(document.fullscreenElement));
  useEffect(() => {
    const onChange = () => setFullscreen(Boolean(document.fullscreenElement));
    onChange();
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);
  return isFullscreen;
}

/**
 * The reel's part: Android's Back ends fullscreen before it touches history, so that alone has to
 * mean "leave". Closing the reel ends its fullscreen, not one the list already had.
 */
export function useFullscreenExit(onExit: () => void): void {
  // Read on the first render, before a request made by the opening tap can have taken effect.
  const [wasFullscreen] = useState(() => Boolean(document.fullscreenElement));

  useEffect(() => {
    const onChange = () => {
      if (!document.fullscreenElement) onExit();
    };
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, [onExit]);

  useEffect(
    () => () => {
      if (wasFullscreen || !document.fullscreenElement) return;
      document.exitFullscreen().catch(() => undefined);
    },
    [],
  );
}
