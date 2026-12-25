/** The star of a creator, which on a synced account goes together with following them there. */

import { syncOf } from "../domain/ops";
import { areStarsLinked } from "../domain/sync";
import { csrfTokenOf } from "../erome/request";
import { sendOp, starCreator } from "../platform/messages";
import { isCreatorStarred } from "./actions";
import { FAILURE_REASONS } from "./library/use-save";
import type { Shell, Undo } from "./shell";

/** `onFollow` hears whether Erome has the creator followed now, where it said so. */
export async function toggleStar(
  shell: Shell,
  name: string,
  onFollow: (isFollowing: boolean) => void = () => undefined,
): Promise<void> {
  const isStarred = !isCreatorStarred(shell.state, name);
  const isLinked = areStarsLinked(syncOf(shell.state));
  const send = async (isWanted: boolean) => {
    const csrfToken = csrfTokenOf(document);
    const outcome = await starCreator({ name, isStarred: isWanted, csrfToken });
    if (outcome.isFollowing !== null) onFollow(outcome.isFollowing);
    return outcome;
  };
  try {
    const { kind, inverse } = await send(isStarred);
    const done = isStarred ? "Creator starred" : "Star removed";
    if (!isLinked) {
      const undo: Undo | null = inverse && (() => sendOp(inverse));
      return shell.notify(isStarred ? `${done} in your Library` : done, undo);
    }
    const reach = kind === "ok" ? " here and on Erome" : ` on this phone. ${FAILURE_REASONS[kind]}`;
    shell.notify(`${done}${reach}`, () => send(!isStarred));
  } catch (error) {
    shell.notify(`Not saved: ${String(error)}`);
  }
}
