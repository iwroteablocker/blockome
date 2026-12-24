/** Background event page: migrates on wake and serves every message of the extension's contexts. */

import { EROME_TIMEOUT_MS } from "../config/tunables";
import { settingsOf } from "../domain/ops";
import { KEYS } from "../domain/schema";
import { createCollectionsClient } from "../erome/collections";
import { createFollowClient } from "../erome/follow";
import { eromeOriginFor } from "../erome/links";
import { createReactionsClient } from "../erome/reactions";
import type { RequestDeps } from "../erome/request";
import { isBackgroundRequest } from "../platform/messages";
import type { AdminTab, BackgroundRequest, Response, ResponseValue } from "../platform/messages";
import { createSaver } from "./erome-save";
import { queryLibrary, queueLibrary } from "./library-queue";
import { createStore, extensionStorage } from "./store";
import { createImporter } from "./tabs-import";

type Value = ResponseValue[BackgroundRequest["type"]];

const store = createStore(extensionStorage, Date.now);
const importer = createImporter({
  store,
  tabs: browser.tabs,
  readSettings: async () => settingsOf(await extensionStorage.get([KEYS.settings])),
});

const saver = createSaver(store, () => crypto.randomUUID());

function requestDeps(sender: browser.runtime.MessageSender): RequestDeps {
  return {
    fetch: (url, init) => fetch(url, init),
    baseOrigin: eromeOriginFor(sender.tab?.url),
    timeoutMs: EROME_TIMEOUT_MS,
  };
}

const clientFor = (sender: browser.runtime.MessageSender) =>
  createCollectionsClient(requestDeps(sender));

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
      return saver.read(clientFor(sender), request);
    case "bo:saveToggle":
      return saver.toggle(clientFor(sender), request);
    case "bo:saveCreate":
      return saver.create(clientFor(sender), request);
    case "bo:saveSend":
      return saver.sendNext(clientFor(sender), request);
    case "bo:react":
      return saver.react(createReactionsClient(requestDeps(sender)), request);
    case "bo:follow":
      return saver.follow(createFollowClient(requestDeps(sender)), request);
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
