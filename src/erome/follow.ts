/** Following a creator: what their page says, and the requests its button sends. */

import { accountOf } from "./account";
import { createRequester } from "./request";
import type { EromeResult, FailureKind, RequestDeps } from "./request";

/** Where a profile and an album's page have the button. A profile's grid has the second too. */
const HEADS = "#user, div.user-profile:not(#albums)";
/** Which of the two classes the button carries is the state; its look only follows. */
const FOLLOW = ".user-follow[data-id]";
const UNFOLLOW = ".user-unfollow[data-id]";
const FOLLOWING_ICON = ".svg-fas-fa-check";
const NOT_FOLLOWING_ICON = ".svg-fas-fa-plus";

/**
 * Whether the visitor follows a creator; `userId` is Erome's number for them. `null` where the
 * page has no such button, as on the visitor's own profile.
 */
export type Follow = FollowButton | "logged_out" | null;

export type FollowButton = { userId: string; isFollowing: boolean };

/** How a change ended. `isFollowing` is what Erome holds now, `null` when unknown. */
export type FollowResult = { kind: "ok" | FailureKind; isFollowing: boolean | null };

export type Creator = { name: string; userId: string };

export type FollowClient = {
  /** `null` for a creator who cannot be followed, such as the visitor. */
  fetchFollow(name: string): Promise<EromeResult<FollowButton | null>>;
  setFollowing(creator: Creator, isFollowing: boolean, csrfToken: string): Promise<FollowResult>;
};

const parse = (html: string) => new DOMParser().parseFromString(html, "text/html");

export function parseFollow(page: Document): Follow {
  if (accountOf(page).kind === "out") return "logged_out";
  const head = page.querySelector(HEADS);
  const on = head?.querySelector(UNFOLLOW) ?? null;
  const userId = (on ?? head?.querySelector(FOLLOW))?.getAttribute("data-id");
  return userId ? { userId, isFollowing: on !== null } : null;
}

/** The answer is the button's new content, whose icon shows the state it is in now. */
function followShownIn(content: unknown): boolean | null {
  const button = parse(String(content));
  if (button.querySelector(FOLLOWING_ICON)) return true;
  return button.querySelector(NOT_FOLLOWING_ICON) ? false : null;
}

export function createFollowClient(deps: RequestDeps): FollowClient {
  const { getPage, postJson } = createRequester(deps);

  async function fetchFollow(name: string): Promise<EromeResult<FollowButton | null>> {
    const profile = await getPage(`/${encodeURIComponent(name)}`);
    if (profile.kind !== "ok") return profile;
    const page = parse(profile.value.html);
    const follow = parseFollow(page);
    if (follow === "logged_out") return { kind: "logged_out" };
    if (profile.value.isMissing) return { kind: "missing" };
    if (accountOf(page).kind === "unknown") return { kind: "unreadable" };
    return { kind: "ok", value: follow };
  }

  return {
    fetchFollow,
    /** Each direction has its own endpoint, so sending one twice does no harm. */
    async setFollowing({ name, userId }, isFollowing, csrfToken) {
      const path = `/user/${isFollowing ? "follow" : "unfollow"}/${encodeURIComponent(userId)}`;
      const sent = await postJson(path, csrfToken);
      if (sent.kind === "ok" && followShownIn(sent.value.content) === isFollowing) {
        return { kind: "ok", isFollowing };
      }
      const kind = sent.kind === "ok" ? "refused" : sent.kind;
      if (kind !== "refused" && kind !== "network") return { kind, isFollowing: null };
      const now = await fetchFollow(name);
      return { kind, isFollowing: now.kind === "ok" ? (now.value?.isFollowing ?? null) : null };
    },
  };
}
