/**
 * Like and Repost on an album.
 *
 * ASSUMED until a logged-in album page is captured: everything Erome-specific sits in `CONTROLS`
 * and `ON`, and nowhere else. Nothing is sent unless the page itself carries the control, so a
 * wrong guess ends in "cannot read", never in a request Erome does not know.
 */

import { createRequester, NEED_ACCOUNT } from "./request";
import type { EromeResult, FailureKind, RequestDeps } from "./request";

export type Reaction = "like" | "repost";
export type Reactions = Record<Reaction, boolean>;

const CONTROLS: Record<Reaction, { button: string; path: (albumId: string) => string }> = {
  like: { button: ".album-like", path: (id) => `/a/${encodeURIComponent(id)}/like` },
  repost: { button: ".album-repost", path: (id) => `/a/${encodeURIComponent(id)}/repost` },
};
const ON = ".active";

/**
 * How a change ended. `reactions` is what Erome's page shows now, `null` when unknown.
 * `unreadable` means the page has no control block-ome knows.
 */
export type ReactResult = {
  kind: "ok" | "unreadable" | FailureKind;
  reactions: Reactions | null;
};

export type ReactionsClient = {
  /** Brings one reaction to the wanted state. Erome's endpoint only flips it. */
  react(
    albumId: string,
    reaction: Reaction,
    isOn: boolean,
    csrfToken: string,
  ): Promise<ReactResult>;
};

/** What the page says the visitor did, or `null` when logged out or unknown. */
export function parseReactions(page: Document): Reactions | null {
  const like = page.querySelector(CONTROLS.like.button);
  const repost = page.querySelector(CONTROLS.repost.button);
  if (!like || !repost || like.matches(NEED_ACCOUNT)) return null;
  return { like: like.matches(ON), repost: repost.matches(ON) };
}

export function createReactionsClient(deps: RequestDeps): ReactionsClient {
  const { get, post } = createRequester(deps);

  async function read(albumId: string): Promise<EromeResult<Reactions> | { kind: "unreadable" }> {
    const answer = await get(`/a/${encodeURIComponent(albumId)}`);
    if (answer.kind !== "ok") return answer;
    const page = new DOMParser().parseFromString(answer.value, "text/html");
    const reactions = parseReactions(page);
    if (reactions) return { kind: "ok", value: reactions };
    const button = page.querySelector(CONTROLS.like.button);
    return { kind: button?.matches(NEED_ACCOUNT) ? "logged_out" : "unreadable" };
  }

  return {
    /** Reads first, so a repeat after a lost answer never undoes what did land. */
    async react(albumId, reaction, isOn, csrfToken) {
      const before = await read(albumId);
      if (before.kind !== "ok") return { kind: before.kind, reactions: null };
      if (before.value[reaction] === isOn) return { kind: "ok", reactions: before.value };
      const sent = await post(CONTROLS[reaction].path(albumId), csrfToken);
      if (sent.kind === "interstitial" || sent.kind === "logged_out") {
        return { kind: sent.kind, reactions: null };
      }
      const after = await read(albumId);
      if (after.kind !== "ok") return { kind: after.kind, reactions: null };
      return { kind: sent.kind, reactions: after.value };
    },
  };
}
