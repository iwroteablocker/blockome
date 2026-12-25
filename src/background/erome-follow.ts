/** Follows creators on the user's Erome account and keeps their stars here in step. */

import { libraryOf, syncOf } from "../domain/ops";
import { normalizeText } from "../domain/rules";
import { KEYS } from "../domain/schema";
import { areStarsLinked } from "../domain/sync";
import type { FollowClient, FollowResult } from "../erome/follow";
import type { FollowRequest, StarOutcome, StarRequest } from "../platform/messages";
import type { InTurn } from "./in-turn";
import type { Store } from "./store";

type Request<T> = Omit<T, "type">;

export type Follower = {
  /** The Follow button: the star moves only once Erome confirms. */
  follow(client: FollowClient, request: Request<FollowRequest>): Promise<FollowResult>;
  /** The star: it moves at once, and Erome hears of it if the account is synced. */
  star(client: FollowClient, request: Request<StarRequest>): Promise<StarOutcome>;
  /** For a task that already has its turn: tells Erome about one star that waits. */
  sendNow(client: FollowClient, name: string, csrfToken: string): Promise<FollowResult>;
};

export function createFollower(store: Store, inTurn: InTurn): Follower {
  const isStarredNow = async (name: string) =>
    libraryOf(await store.read([KEYS.library])).starredCreators.includes(normalizeText(name));

  async function follow(client: FollowClient, request: Request<FollowRequest>) {
    const { creator, isFollowing, isStarred, csrfToken } = request;
    const result = await client.setFollowing(creator, isFollowing, csrfToken);
    if (result.isFollowing === isFollowing) {
      const { name } = creator;
      await store.dispatch({ type: "mirrorFollow", name, isFollowing, isStarred });
    }
    return result;
  }

  /**
   * Brings Erome to the star as it is now, whatever it was when the request was made. A creator
   * who is gone or cannot be followed keeps the star, with nothing left to send.
   */
  async function sendNow(client: FollowClient, name: string, csrfToken: string) {
    const profile = await client.fetchFollow(name);
    const isStarred = await isStarredNow(name);
    const isUnfollowable =
      profile.kind === "missing" ||
      profile.kind === "gone" ||
      (profile.kind === "ok" && profile.value === null);
    if (isUnfollowable) {
      await store.dispatch({ type: "mirrorFollow", name, isFollowing: false, isStarred });
      return { kind: "ok", isFollowing: false } as const;
    }
    if (profile.kind !== "ok" || !profile.value) {
      return { kind: profile.kind, isFollowing: null };
    }
    const { userId } = profile.value;
    const result: FollowResult =
      profile.value.isFollowing === isStarred
        ? { kind: "ok", isFollowing: isStarred }
        : await client.setFollowing({ name, userId }, isStarred, csrfToken);
    const { isFollowing } = result;
    if (isFollowing !== null) await store.dispatch({ type: "mirrorFollow", name, isFollowing });
    return result;
  }

  async function star(client: FollowClient, request: Request<StarRequest>): Promise<StarOutcome> {
    const { name, isStarred, csrfToken } = request;
    const isPending = areStarsLinked(syncOf(await store.read([KEYS.sync])));
    const inverse = await store.dispatch({ type: "starWant", name, isStarred, isPending });
    if (!isPending) return { kind: "ok", isFollowing: null, inverse };
    const result = await inTurn(() => sendNow(client, name, csrfToken));
    return { ...result, inverse };
  }

  return {
    follow: (client, request) => inTurn(() => follow(client, request)),
    star,
    sendNow,
  };
}
