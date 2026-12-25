/** The whole way a sync goes in the background page, against the mock and with a clock of its own. */

import { Window } from "happy-dom";
import { startMockServer } from "../../../mock/server.mjs";
import type { MockServer } from "../../../mock/server.mjs";
import { findCollection } from "../../domain/collection-sync";
import { libraryOf, syncOf } from "../../domain/ops";
import type { Op } from "../../domain/ops";
import { EMPTY_LIBRARY, KEYS } from "../../domain/schema";
import type { Library } from "../../domain/schema";
import { isOtherAccount } from "../../domain/sync";
import type { SyncMode } from "../../domain/sync";
import { createAccountClient } from "../../erome/account-pages";
import { createCollectionsClient } from "../../erome/collections";
import { createFollowClient } from "../../erome/follow";
import type { RequestDeps } from "../../erome/request";
import type { SyncStep } from "../../platform/messages";
import { createFollower } from "../erome-follow";
import { createSaver } from "../erome-save";
import { createSender } from "../erome-send";
import { createSyncer } from "../erome-sync";
import { createStore } from "../store";
import { createWork } from "../sync-jobs";
import { memoryArea } from "./memory-area";

export const START = 1_700_000_000_000;
export const TOKEN = "mock-csrf-token";
/** The most steps a test's account can take. */
const STEP_LIMIT = 200;

export const collection = (id: string, albums: string[], rest: object = {}) => ({
  id: `erome-${id}`,
  eromeId: id,
  name: { c101: "Collection one", c102: "Collection two", c103: "Collection three" }[id] ?? id,
  albums,
  createdAt: 1,
  ...rest,
});

/** Ids of the mock's albums, `mk000001` and so on. */
export const ids = (...indexes: number[]) =>
  indexes.map((index) => `mk${String(index).padStart(6, "0")}`);
export const range = (from: number, count: number) =>
  ids(...Array.from({ length: count }, (_, at) => from + at));

export type Harness = Awaited<ReturnType<typeof launchSync>>;

export async function launchSync() {
  const mock: MockServer = await startMockServer();
  const clock = { now: START };
  /** What time each request was sent at. */
  const sentAt: number[] = [];
  const data: Record<string, unknown> = { [KEYS.schema]: 9 };
  const store = createStore(memoryArea(data), () => clock.now);

  /** Everything a background page keeps in memory, as after it was put away and woken. */
  function wake() {
    let made = 0;
    const saver = createSaver(store, () => `made-${++made}`);
    const follower = createFollower(store, saver.inTurn);
    const sendNext = createSender(store, saver, follower);
    const syncer = createSyncer({
      store,
      inTurn: saver.inTurn,
      work: createWork(store, saver, sendNext),
      now: () => clock.now,
      sleep: async (ms) => void (clock.now += ms),
    });
    return { saver, follower, syncer };
  }
  let page = wake();

  function clientsFor(account?: string) {
    const deps: RequestDeps = {
      fetch: (url, init) => {
        sentAt.push(clock.now);
        return fetch(url, init);
      },
      baseOrigin: mock.origin,
      timeoutMs: 1000,
      isOtherAccount: async () => account !== undefined && isOtherAccount(syncOf(data), account),
    };
    return {
      account: createAccountClient(deps),
      collections: createCollectionsClient(deps),
      follow: createFollowClient(deps),
    };
  }

  const step = (mode: SyncMode, isStart: boolean, account?: string): Promise<SyncStep> =>
    page.syncer.step(clientsFor(account), { mode, isStart, csrfToken: TOKEN });

  return {
    mock,
    clock,
    data,
    store,
    sentAt,
    step,
    clientsFor,
    get page() {
      return page;
    },
    restart: () => void (page = wake()),
    library: () => libraryOf(data),
    sync: () => syncOf(data),
    mirror: (id: string) => findCollection(libraryOf(data), id),
    seed: (library: Partial<Library>) =>
      store.dispatch({ type: "setLibrary", library: { ...EMPTY_LIBRARY, ...library } }),
    dispatch: (op: Op) => store.dispatch(op),
    /** The mock's requests since `from`, without pictures. */
    asked: (from = 0) => mock.requests.slice(from),
    async run(mode: SyncMode = "full"): Promise<SyncStep> {
      let answer = await step(mode, true);
      for (let count = 0; answer.kind === "more"; count++) {
        if (count > STEP_LIMIT) throw new Error("the sync does not end");
        answer = await step(mode, false);
      }
      return answer;
    },
    async holds(id: string, albums: string[]) {
      const target = mock.account.collections.find((entry) => entry.id === id);
      target?.albums.clear();
      for (const album of albums) target?.albums.add(album);
    },
  };
}

/** The parser the background page has, for Node. */
export const TestParser = new Window().DOMParser;
