/** Starred creators and the follows on Erome that go with them. Names are kept normalised. */

import { allUnsynced } from "./collection-sync";
import type { LibraryChange } from "./library";
import { normalizeText } from "./rules";
import type { Library } from "./schema";

/**
 * Stars a creator or takes the star off. `isPending` marks it as something Erome has yet to be
 * told; `at` is the star's place in the list, for the inverse.
 */
export type StarWant = {
  type: "starWant";
  name: string;
  isStarred: boolean;
  isPending: boolean;
  at?: number;
};

/** What Erome shows of one creator. `isStarred` is set where the user decided on the star too. */
export type FollowShown = { name: string; isFollowing: boolean; isStarred?: boolean };

const without = (items: readonly string[], item: string) => items.filter((one) => one !== item);
const withMember = (items: readonly string[], item: string, isMember: boolean) =>
  items.includes(item) === isMember
    ? [...items]
    : isMember
      ? [...items, item]
      : without(items, item);

type Stars = { starred: string[]; followed: string[]; pending: string[] };

function starsOf({ starredCreators, followed = [], followPending = [] }: Library): Stars {
  return { starred: starredCreators, followed, pending: followPending };
}

function withStars(library: Library, { starred, followed, pending }: Stars): Library {
  const next: Library = {
    ...library,
    starredCreators: starred,
    followed,
    followPending: pending,
  };
  if (followed.length === 0) delete next.followed;
  if (pending.length === 0) delete next.followPending;
  return next;
}

export function wantStar(library: Library, op: StarWant): LibraryChange {
  const name = normalizeText(op.name);
  const { starred, followed, pending } = starsOf(library);
  const at = starred.indexOf(name);
  const wasStarred = at >= 0;
  const wasPending = pending.includes(name);
  if (!name || (wasStarred === op.isStarred && wasPending === op.isPending)) return null;
  const next = [...starred];
  if (op.isStarred && !wasStarred) next.splice(op.at ?? next.length, 0, name);
  if (!op.isStarred && wasStarred) next.splice(at, 1);
  return {
    library: withStars(library, {
      starred: next,
      followed,
      pending: withMember(pending, name, op.isPending),
    }),
    inverse: {
      type: "starWant",
      name,
      isStarred: wasStarred,
      isPending: wasPending,
      ...(wasStarred ? { at } : {}),
    },
  };
}

/**
 * Follows what Erome shows of a creator. A star or unstar it has yet to be told wins until it
 * agrees. A star Erome never knew of stays as it is: only the end of a follow takes one off.
 */
export function mirrorFollow(library: Library, shown: FollowShown): Library | null {
  const name = normalizeText(shown.name);
  if (!name) return null;
  const stars = starsOf(library);
  const { isFollowing } = shown;
  const isStarred = stars.starred.includes(name);
  const isWaiting =
    shown.isStarred === undefined && stars.pending.includes(name) && isStarred !== isFollowing;
  const followed = isFollowing || (isStarred && !stars.followed.includes(name));
  const next: Stars = {
    starred: withMember(stars.starred, name, shown.isStarred ?? (isWaiting ? isStarred : followed)),
    followed: withMember(stars.followed, name, isFollowing),
    pending: isWaiting ? stars.pending : without(stars.pending, name),
  };
  return JSON.stringify(next) === JSON.stringify(stars) ? null : withStars(library, next);
}

/** Stars Erome knows nothing of, and is not about to be told of either. */
export function privateStars(library: Library): string[] {
  const { starred, followed, pending } = starsOf(library);
  const known = new Set([...followed, ...pending]);
  return starred.filter((name) => !known.has(name));
}

/** Every change here that Erome has yet to be told of. */
export function waitingCount(library: Library): number {
  return allUnsynced(library).length + (library.followPending?.length ?? 0);
}
