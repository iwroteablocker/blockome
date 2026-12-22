/** The reel's fullscreen: entered from the tap that opens it, and leaving it leaves the reel. */

import { useEffect } from "preact/hooks";

/** Must run inside the tap itself. Without fullscreen the reel still fills the browser's page. */
export function enterFullscreen(): void {
  document.documentElement.requestFullscreen({ navigationUI: "hide" }).catch(() => undefined);
}

/** Android's Back ends fullscreen before it touches history, so that alone has to mean "leave". */
export function useFullscreenExit(onExit: () => void): void {
  useEffect(() => {
    const onChange = () => {
      if (!document.fullscreenElement) onExit();
    };
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, [onExit]);

  useEffect(
    () => () => {
      if (document.fullscreenElement) document.exitFullscreen().catch(() => undefined);
    },
    [],
  );
}
