/** Background event page: migrates on wake and serves every message of the extension's contexts. */

import { EROME_TIMEOUT_MS } from "../config/tunables";
import { settingsOf, syncOf } from "../domain/ops";
import { KEYS } from "../domain/schema";
import { isOtherAccount } from "../domain/sync";
import { createAccountClient } from "../erome/account-pages";
import { createCollectionsClient } from "../erome/collections";
import { createFollowClient } from "../erome/follow";
import { eromeOriginFor } from "../erome/links";
import { createReactionsClient } from "../erome/reactions";
import type { RequestDeps } from "../erome/request";
import { isBackgroundRequest } from "../platform/messages";
import type { AdminTab, BackgroundRequest, Response, ResponseValue } from "../platform/messages";
import { createFollower } from "./erome-follow";
import { createSaver } from "./erome-save";
import { createSender } from "./erome-send";
import { createSyncer } from "./erome-sync";
import { queryLibrary, queueLibrary } from "./library-queue";
import { createStore, extensionStorage } from "./store";
import { createWork } from "./sync-jobs";
import { createImporter } from "./tabs-import";

type Value = ResponseValue[BackgroundRequest["type"]];

const store = createStore(extensionStorage, Date.now);
const importer = createImporter({
  store,
  tabs: browser.tabs,
  readSettings: async () => settingsOf(await extensionStorage.get([KEYS.settings])),
});

const saver = createSaver(store, () => crypto.randomUUID());
const follower = createFollower(store, saver.inTurn);
const sendNext = createSender(store, saver, follower);
const syncer = createSyncer({
  store,
  inTurn: saver.inTurn,
  work: createWork(store, saver, sendNext),
  now: Date.now,
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
});

/** `account` is who the page asking was served to, as far as it says. */
function clientsFor(sender: browser.runtime.MessageSender, account: string | undefined) {
  const deps: RequestDeps = {
    fetch: (url, init) => fetch(url, init),
    baseOrigin: eromeOriginFor(sender.tab?.url),
    timeoutMs: EROME_TIMEOUT_MS,
    isOtherAccount: async () =>
      account !== undefined && isOtherAccount(syncOf(await store.read([KEYS.sync])), account),
  };
  return {
    account: createAccountClient(deps),
    collections: createCollectionsClient(deps),
    follow: createFollowClient(deps),
    reactions: createReactionsClient(deps),
  };
}

/** For content scripts, which cannot open the add-on's own pages, and for the popup alike. */
async function openAdmin(tab: AdminTab): Promise<true> {
  await browser.tabs.create({ url: browser.runtime.getURL(`admin/index.html#${tab}`) });
  return true;
}

// Every op retries a failed migration before it writes, so a failure here only needs reporting.
store.migrate().catch((error: unknown) => {
  console.error("block-ome: startup migration failed; the next op retries it", error);
});

function handle(request: BackgroundRequest, sender: browser.runtime.MessageSender): Promise<Value> {
  switch (request.type) {
    case "bo:op":
      return store.dispatch(request.op);
    case "bo:paste":
      return importer.paste(request);
    case "bo:scan":
      return importer.scan(request);
    case "bo:tabLoaded":
      return importer.catchTab(request.url, sender.tab);
    case "bo:libraryQuery":
      return queryLibrary(store, request.filter);
    case "bo:libraryQueue":
      return queueLibrary(store, request, Math.random);
    case "bo:saveRead":
      return saver.read(clientsFor(sender, request.account).collections, request);
    case "bo:saveToggle":
      return saver.toggle(clientsFor(sender, request.account).collections, request);
    case "bo:saveCreate":
      return saver.create(clientsFor(sender, request.account).collections, request);
    case "bo:saveSend": {
      const clients = clientsFor(sender, request.account);
      return saver.inTurn(() => sendNext(clients, request.csrfToken));
    }
    case "bo:react":
      return saver.react(clientsFor(sender, request.account).reactions, request);
    case "bo:follow":
      return follower.follow(clientsFor(sender, request.account).follow, request);
    case "bo:star":
      return follower.star(clientsFor(sender, request.account).follow, request);
    case "bo:sync":
      return syncer.step(clientsFor(sender, request.account), request);
    case "bo:openAdmin":
      return openAdmin(request.tab);
  }
}

browser.runtime.onMessage.addListener(
  (message: unknown, sender): Promise<Response<Value>> | undefined => {
    if (!isBackgroundRequest(message)) return undefined;
    return handle(message, sender).then(
      (value): Response<Value> => ({ ok: true, value }),
      (error: unknown): Response<Value> => ({ ok: false, error: String(error) }),
    );
  },
);
