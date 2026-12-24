/** The one tap that puts the browser's bars away, there only while they can be. */

import { IconButton } from "../ui/primitives";
import { enterFullscreen, useIsFullscreen } from "./fullscreen";

/** Android's Back leads out of fullscreen again, so this never needs to. */
export function FullscreenButton({ onMedia = false }: { onMedia?: boolean }) {
  const isFullscreen = useIsFullscreen();
  if (isFullscreen || !document.fullscreenEnabled) return null;
  return (
    <IconButton
      icon="fullscreen"
      size={20}
      label="Fullscreen"
      onMedia={onMedia}
      onPress={enterFullscreen}
    />
  );
}
