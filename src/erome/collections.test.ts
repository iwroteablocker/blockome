import { Window } from "happy-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startMockServer } from "../../mock/server.mjs";
import type { MockServer } from "../../mock/server.mjs";
import { createCollectionsClient } from "./collections";
import type { RequestDeps } from "./request";
import { eromeOriginFor } from "./links";

const TOKEN = "mock-csrf-token";
const ALBUM = "mk000001";
const NUMBER = "7000001";
const REF = { id: ALBUM, number: NUMBER };
const WAIT_PAGE =
  "<!doctype html><html><head><title>Please wait a few moments</title></head></html>";

const ALL = [
  { id: "c101", name: "Collection one" },
  { id: "c102", name: "Collection two" },
  { id: "c103", name: "Collection three" },
];

let mock: MockServer;

beforeEach(async () => {
  vi.stubGlobal("DOMParser", new Window().DOMParser);
  mock = await startMockServer();
});

afterEach(async () => {
  vi.unstubAllGlobals();
  await mock.close();
});

const clientOf = (deps: Partial<RequestDeps> = {}) =>
  createCollectionsClient({
    fetch: (url, init) => fetch(url, init),
    baseOrigin: mock.origin,
    timeoutMs: 5000,
    ...deps,
  });

/** A client whose every request gets this answer, and the requests it sent. */
function answering(body: string, init: ResponseInit & { redirected?: boolean } = {}) {
  const sent: { url: string; init: RequestInit }[] = [];
  const client = clientOf({
    fetch: async (url, request) => {
      sent.push({ url, init: request });
      const response = new Response(body, init);
      if (init.redirected) Object.defineProperty(response, "redirected", { value: true });
      return response;
    },
  });
  return { client, sent };
}

const NEW = `<button class="btn btn-pink new-collection" data-album="${ALBUM}">New</button>`;
const row = (id: string, album: string, name: string, checked = "") =>
  `<div class="checkbox"><label><input type="checkbox" class="checkbox-collection" data-collection="${id}" data-album="${album}"${checked}> ${name}\n </label></div>`;

describe("fetchSaveModal", () => {
  it("reads every collection and where the album is saved", async () => {
    const client = clientOf();
    await client.toggleAlbumInCollection("c102", REF, TOKEN);
    expect(await client.fetchSaveModal(ALBUM)).toEqual({
      kind: "ok",
      value: { collections: ALL, savedIn: ["c102"], albumNumber: NUMBER },
    });
  });

  it("reads names from the labels around the checkboxes, and falls back to the id", async () => {
    const html = `${NEW}${row("c1", NUMBER, "Meadow &amp; orbit", " checked")}${row("c2", NUMBER, "")}`;
    expect(await answering(html).client.fetchSaveModal(ALBUM)).toEqual({
      kind: "ok",
      value: {
        collections: [
          { id: "c1", name: "Meadow & orbit" },
          { id: "c2", name: "c2" },
        ],
        savedIn: ["c1"],
        albumNumber: NUMBER,
      },
    });
  });

  it("accepts a dialog without collections when it offers to create one for this album", async () => {
    expect(await answering(NEW).client.fetchSaveModal(ALBUM)).toEqual({
      kind: "ok",
      value: { collections: [], savedIn: [] },
    });
  });

  it("asks as the page's own script would, with cookies and past the cache", async () => {
    const { client, sent } = answering("");
    await client.fetchSaveModal("a/../b");
    expect(sent).toHaveLength(1);
    expect(sent[0]?.url).toBe(`${mock.origin}/collections/modal/save/a%2F..%2Fb`);
    expect(sent[0]?.init).toMatchObject({
      method: "GET",
      credentials: "include",
      cache: "no-store",
      headers: { "X-Requested-With": "XMLHttpRequest" },
    });
  });

  it.each([
    ["an empty body", ""],
    ["unrelated markup", "<h1>Something else</h1>"],
    ["truncated markup", '<div class="modal-content"><input class="checkbox-coll'],
    [
      "a row without its collection id",
      `${NEW}<input class="checkbox-collection" data-album="${NUMBER}">`,
    ],
    ["rows about two albums", NEW + row("c1", NUMBER, "x") + row("c2", "7000009", "y")],
    ["another album's dialog", NEW.replace(ALBUM, "mk000009") + row("c1", "7000009", "x")],
  ])("calls %s unusable instead of guessing", async (_name, html) => {
    expect(await answering(html).client.fetchSaveModal(ALBUM)).toEqual({ kind: "network" });
  });

  it.each([
    ["the wait page", WAIT_PAGE, { status: 200 }, "interstitial"],
    ["the wait page with an error status", WAIT_PAGE, { status: 403 }, "interstitial"],
    ["a 401", '{"error":"Unauthenticated."}', { status: 401 }, "logged_out"],
    ["a redirect away from the dialog", "<h1>Home</h1>", { redirected: true }, "logged_out"],
    ["the account prompt", '<a data-target="#needAccount">Save</a>', {}, "logged_out"],
    ["a server error", "<h1>500</h1>", { status: 500 }, "network"],
  ])("reports %s", async (_name, html, init, kind) => {
    const { client, sent } = answering(html, init);
    expect(await client.fetchSaveModal(ALBUM)).toEqual({ kind });
    expect(sent).toHaveLength(1);
  });

  it("recognises a logged-out visitor on the mock", async () => {
    mock.setGuest(true);
    expect(await clientOf().fetchSaveModal(ALBUM)).toEqual({ kind: "logged_out" });
  });

  it("reports a failed connection and a timeout as network", async () => {
    const offline = clientOf({ fetch: () => Promise.reject(new TypeError("offline")) });
    expect(await offline.fetchSaveModal(ALBUM)).toEqual({ kind: "network" });
    const hanging = clientOf({
      timeoutMs: 1,
      fetch: (_url, { signal }) =>
        new Promise((_resolve, reject) => {
          signal?.addEventListener("abort", () => reject(signal.reason));
        }),
    });
    expect(await hanging.fetchSaveModal(ALBUM)).toEqual({ kind: "network" });
  });
});

describe("toggleAlbumInCollection", () => {
  const TOGGLE = "POST /c/c101/add-album";
  const READ = `GET /collections/modal/save/${ALBUM}`;

  it("posts once and answers with the re-read dialog", async () => {
    const client = clientOf();
    const on = await client.toggleAlbumInCollection("c101", REF, TOKEN);
    expect(on).toEqual({
      kind: "ok",
      dialog: { collections: ALL, savedIn: ["c101"], albumNumber: NUMBER },
    });
    const off = await client.toggleAlbumInCollection("c101", REF, TOKEN);
    expect(off.dialog?.savedIn).toEqual([]);
    expect(mock.requests).toEqual([TOGGLE, READ, TOGGLE, READ]);
  });

  it("reports a stale token with the unchanged dialog and does not retry", async () => {
    const result = await clientOf().toggleAlbumInCollection("c101", REF, "stale");
    expect(result).toMatchObject({ kind: "csrf_419", dialog: { savedIn: [] } });
    expect(mock.requests).toEqual([TOGGLE, READ]);
  });

  it("finds out that a toggle whose answer was lost did land", async () => {
    const client = clientOf({
      fetch: async (url, init) => {
        const response = await fetch(url, init);
        if (init.method === "POST") throw new TypeError("connection reset");
        return response;
      },
    });
    const result = await client.toggleAlbumInCollection("c101", REF, TOKEN);
    expect(result).toMatchObject({ kind: "network", dialog: { savedIn: ["c101"] } });
    expect(mock.requests).toEqual([TOGGLE, READ]);
  });

  it("admits the state is unknown when the re-read fails too", async () => {
    mock.failNext("/collections/modal/save", "interstitial");
    expect(await clientOf().toggleAlbumInCollection("c101", REF, TOKEN)).toEqual({
      kind: "interstitial",
      dialog: null,
    });
  });

  it("stops at the wait page without another request", async () => {
    mock.failNext("/c/", "interstitial");
    expect(await clientOf().toggleAlbumInCollection("c101", REF, TOKEN)).toEqual({
      kind: "interstitial",
      dialog: null,
    });
    expect(mock.requests).toEqual([TOGGLE]);
  });
});

describe("unsave", () => {
  it("takes the number from the dialog and removes the album from every collection", async () => {
    const client = clientOf();
    await client.toggleAlbumInCollection("c101", REF, TOKEN);
    await client.toggleAlbumInCollection("c103", REF, TOKEN);
    const id = await client.fetchUnsaveModal(ALBUM);
    if (id.kind !== "ok") throw new Error(id.kind);
    expect(await client.unsaveAlbum(id.value, "stale")).toEqual({ kind: "csrf_419" });
    expect(await client.unsaveAlbum(id.value, TOKEN)).toEqual({ kind: "ok" });
    expect(await client.fetchSaveModal(ALBUM)).toMatchObject({ value: { savedIn: [] } });
  });

  it("calls a dialog without the button unusable", async () => {
    const { client } = answering("<div></div>");
    expect(await client.fetchUnsaveModal(ALBUM)).toEqual({ kind: "network" });
  });
});

describe("createCollection", () => {
  it("sends the form's own fields once and answers with the new collection", async () => {
    const result = await clientOf().createCollection(ALBUM, "Lantern & co", TOKEN);
    expect(result).toEqual({
      kind: "ok",
      dialog: {
        collections: [...ALL, { id: "c104", name: "Lantern & co" }],
        savedIn: ["c104"],
        albumNumber: NUMBER,
      },
    });
    expect(mock.requests.filter((request) => request.startsWith("POST"))).toHaveLength(1);
  });

  it.each([
    ["is another one", '<form><input type="hidden" name="album_id" value="7000001"></form>'],
    ["names no album", '<form id="newCollectionFromAlbum"><input name="name"></form>'],
    ["is missing", "<div></div>"],
  ])("sends nothing when the form %s", async (_name, html) => {
    const { client, sent } = answering(html);
    expect(await client.createCollection(ALBUM, "Orbit", TOKEN)).toEqual({
      kind: "network",
      dialog: null,
    });
    expect(sent.map(({ init }) => init.method)).toEqual(["GET"]);
  });
});

describe("eromeOriginFor", () => {
  it.each([
    ["https://www.erome.com/a/mk000001", "https://www.erome.com"],
    ["http://127.0.0.1:8787/a/mk000001", "http://127.0.0.1:8787"],
    ["https://elsewhere.invalid/a/mk000001", "https://www.erome.com"],
    [undefined, "https://www.erome.com"],
  ])("%s -> %s", (page, origin) => {
    expect(eromeOriginFor(page)).toBe(origin);
  });
});
