/** The Follow button of a creator's page: asks Erome, and keeps the creator's star in step. */

import { useState } from "preact/hooks";
import type { Follow } from "../erome/follow";
import { csrfTokenOf } from "../erome/request";
import { followCreator } from "../platform/messages";
import { isCreatorStarred } from "./actions";
import { asFailure, FAILURE_REASONS, undoing } from "./library/use-save";
import type { Shell } from "./shell";

/**
 * Following stars the creator and unfollowing takes the star off. A star alone sends nothing: it
 * is the user's own, and creators may see who follows them.
 */
export function useFollow(
  shell: Shell,
  name: string,
  follow: Follow,
  onChange: (follow: Follow) => void,
) {
  const [isBusy, setBusy] = useState(false);
  if (follow === null) return null;
  if (follow === "logged_out") {
    const askToLogIn = () => shell.notify(FAILURE_REASONS.logged_out);
    return { isFollowing: false, isBusy: false, toggle: askToLogIn };
  }
  const { userId, isFollowing } = follow;

  /** Resolves to why it failed, or `null`. */
  const send = async (isWanted: boolean, isStarred: boolean): Promise<string | null> => {
    const answer = await followCreator({
      creator: { name, userId },
      isFollowing: isWanted,
      isStarred,
      csrfToken: csrfTokenOf(document),
    });
    if (answer.isFollowing !== null) onChange({ userId, isFollowing: answer.isFollowing });
    return answer.isFollowing === isWanted ? null : FAILURE_REASONS[asFailure(answer.kind)];
  };
  const toggle = async () => {
    const wasStarred = isCreatorStarred(shell.state, name);
    const done = isFollowing
      ? `Unfollowed on Erome${wasStarred ? ", star removed" : ""}`
      : `Following on Erome${wasStarred ? "" : ", and starred"}`;
    setBusy(true);
    try {
      const failure = await send(!isFollowing, !isFollowing);
      if (failure) shell.notify(`Nothing changed. ${failure}`);
      else
        shell.notify(
          done,
          undoing(() => send(isFollowing, wasStarred)),
        );
    } catch (error) {
      shell.notify(`Nothing changed: ${String(error)}`);
    }
    setBusy(false);
  };
  return { isFollowing, isBusy, toggle: () => void (isBusy || toggle()) };
}
