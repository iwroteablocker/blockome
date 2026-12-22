/** Opens a queued profile and takes it off Next Up on arrival, where its Undo can be shown. */

import { profileKey } from "../../domain/queue";
import type { Action } from "../actions";
import type { Shell } from "../shell";

const OPENED_KEY = "block-ome-opened-profile";

/**
 * Leaving for the profile ends this page, so the one it opens does the rest. Where Firefox
 * refuses `sessionStorage` the profile simply stays queued.
 */
export function openQueuedProfile(shell: Shell, name: string): void {
  try {
    sessionStorage.setItem(OPENED_KEY, name);
  } catch {
    // The row stays, and can be removed by hand.
  }
  shell.goTo({ kind: "profile", name, tab: "posts" });
}

/** What to do on a profile's page that was just opened from Next Up, once. */
export function takeOpenedProfile(name: string): Action | null {
  try {
    const opened = sessionStorage.getItem(OPENED_KEY);
    sessionStorage.removeItem(OPENED_KEY);
    if (opened === null || profileKey(opened) !== profileKey(name)) return null;
  } catch {
    return null;
  }
  return {
    op: { type: "queueLeave", albums: [], profiles: [name], outcome: "played" },
    text: "Opened, so it is off Next Up",
  };
}
