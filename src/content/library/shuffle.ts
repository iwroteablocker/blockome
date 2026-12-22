/** Shuffles part of the Library into Next Up. */

import type { LibraryFilter } from "../../domain/library-query";
import { queueLibrary, sendOp } from "../../platform/messages";
import { counted } from "../album-view";
import type { Shell } from "../shell";

/** Queues the albums a filter picks, those not queued yet, and says how many went in. */
export async function shuffleIntoQueue(shell: Shell, filter: LibraryFilter): Promise<void> {
  try {
    const { added, inverse } = await queueLibrary({ filter, isShuffled: true, placement: "end" });
    if (!inverse) return shell.notify("Everything here is in Next Up already");
    shell.notify(`${counted(added, "album")} added to Next Up`, () => sendOp(inverse));
  } catch (error) {
    shell.notify(`Not queued: ${String(error)}`);
  }
}
