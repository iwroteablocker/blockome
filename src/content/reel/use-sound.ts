/** The reel's sound: on, unless the user muted this tab or Firefox does not allow it yet. */

import { useEffect, useState } from "preact/hooks";
import { muteChoice } from "../tab-choice";

/**
 * Firefox plays aloud only on a page the user has touched, so an album opened by its address
 * starts silenced. The next album tries again once there has been a touch.
 */
export function useSound(albumId: string | null) {
  const [isMuteChosen, setMuteChosen] = useState(muteChoice.isMade);
  const [isSilenced, setSilenced] = useState(false);
  const isMuted = isMuteChosen || isSilenced;

  useEffect(() => {
    if (navigator.userActivation.hasBeenActive) setSilenced(false);
  }, [albumId]);

  return {
    isMuted,
    isSilenced,
    onSilenced: () => setSilenced(true),
    onMute: () => {
      setSilenced(false);
      setMuteChosen(!isMuted);
      muteChoice.make(!isMuted);
    },
  };
}

export type Sound = ReturnType<typeof useSound>;
