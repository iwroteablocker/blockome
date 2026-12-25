/** Tells Erome what changed here while it could not be told: saves first, then stars. */

import { allUnsynced } from "../domain/collection-sync";
import { waitingCount } from "../domain/follow-sync";
import { libraryOf } from "../domain/ops";
import { KEYS } from "../domain/schema";
import type { CollectionsClient } from "../erome/collections";
import type { FollowClient } from "../erome/follow";
import type { SendResult } from "../platform/messages";
import type { Follower } from "./erome-follow";
import type { Saver } from "./erome-save";
import type { Store } from "./store";

export type SendClients = { collections: CollectionsClient; follow: FollowClient };
/** Sends one waiting change. For a task that already has its turn. */
export type SendNext = (clients: SendClients, csrfToken: string) => Promise<SendResult>;

export function createSender(store: Store, saver: Saver, follower: Follower): SendNext {
  const readLibrary = async () => libraryOf(await store.read([KEYS.library]));

  return async ({ collections, follow }, csrfToken) => {
    const answer = async (kind: SendResult["kind"]): Promise<SendResult> => ({
      kind,
      left: waitingCount(await readLibrary()),
    });
    const library = await readLibrary();
    const [star] = library.followPending ?? [];
    if (allUnsynced(library).length > 0) {
      const { kind } = await saver.now.sendNext(collections, { csrfToken });
      // Changes for a collection this account lacks wait on, and must not hold up the stars.
      if (kind !== "missing" || star === undefined) return answer(kind);
    }
    if (star === undefined) return answer("ok");
    return answer((await follower.sendNow(follow, star, csrfToken)).kind);
  };
}
