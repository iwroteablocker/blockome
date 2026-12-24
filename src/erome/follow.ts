/** Following a creator: what their page says, and the requests its button sends. */

import { accountOf } from "./account";
import { createRequester } from "./request";
import type { FailureKind, RequestDeps } from "./request";

/** Which of the two classes the button carries is the state; its look only follows. */
const FOLLOW = "#user .user-follow[data-id]";
const UNFOLLOW = "#user .user-unfollow[data-id]";
const FOLLOWING_ICON = ".svg-fas-fa-check";
const NOT_FOLLOWING_ICON = ".svg-fas-fa-plus";

/**
 * Whether the visitor follows a creator; `userId` is Erome's number for them. `null` where the
 * page has no such button, as on the visitor's own profile.
 */
export type Follow = { userId: string; isFollowing: boolean } | "logged_out" | null;

/** How a change ended. `isFollowing` is what Erome holds now, `null` when unknown. */
export type FollowResult = { kind: "ok" | FailureKind; isFollowing: boolean | null };

export type Creator = { name: string; userId: string };

export type FollowClient = {
  setFollowing(creator: Creator, isFollowing: boolean, csrfToken: string): Promise<FollowResult>;
};

const parse = (html: string) => new DOMParser().parseFromString(html, "text/html");

export function parseFollow(page: Document): Follow {
  if (accountOf(page).kind === "out") return "logged_out";
  const on = page.querySelector(UNFOLLOW);
  const userId = (on ?? page.querySelector(FOLLOW))?.getAttribute("data-id");
  return userId ? { userId, isFollowing: on !== null } : null;
}

/** The answer is the button's new content, whose icon shows the state it is in now. */
function followShownIn(content: unknown): boolean | null {
  const button = parse(String(content));
  if (button.querySelector(FOLLOWING_ICON)) return true;
  return button.querySelector(NOT_FOLLOWING_ICON) ? false : null;
}

export function createFollowClient(deps: RequestDeps): FollowClient {
  const { get, postJson } = createRequester(deps);

  async function read(name: string): Promise<boolean | null> {
    const profile = await get(`/${encodeURIComponent(name)}`);
    const follow = profile.kind === "ok" ? parseFollow(parse(profile.value)) : null;
    return follow === null || follow === "logged_out" ? null : follow.isFollowing;
  }

  return {
    /** Each direction has its own endpoint, so sending one twice does no harm. */
    async setFollowing({ name, userId }, isFollowing, csrfToken) {
      const path = `/user/${isFollowing ? "follow" : "unfollow"}/${encodeURIComponent(userId)}`;
      const sent = await postJson(path, csrfToken);
      if (sent.kind === "ok" && followShownIn(sent.value.content) === isFollowing) {
        return { kind: "ok", isFollowing };
      }
      const kind = sent.kind === "ok" ? "refused" : sent.kind;
      const isInDoubt = kind === "refused" || kind === "network";
      return { kind, isFollowing: isInDoubt ? await read(name) : null };
    },
  };
}
