import { Window } from "happy-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startMockServer } from "../../mock/server.mjs";
import type { MockServer } from "../../mock/server.mjs";
import { accountOf } from "./account";
import { createFollowClient, parseFollow } from "./follow";
import { createReactionsClient, parseReactions } from "./reactions";
import type { RequestDeps } from "./request";

const TOKEN = "mock-csrf-token";
const ALBUM = "mk000001";
const CREATOR = { name: "creator-03", userId: "1000003" };

let mock: MockServer;
let deps: RequestDeps;

beforeEach(async () => {
  vi.stubGlobal("DOMParser", new Window().DOMParser);
  mock = await startMockServer();
  deps = { fetch: (url, init) => fetch(url, init), baseOrigin: mock.origin, timeoutMs: 5000 };
});
afterEach(async () => {
  vi.unstubAllGlobals();
  await mock.close();
});

const parse = (html: string) => new DOMParser().parseFromString(html, "text/html");
const page = async (path: string) => parse(await (await fetch(`${mock.origin}${path}`)).text());
const reacting = () => createReactionsClient(deps);
const following = () => createFollowClient(deps);
/** Drops the answer of the next request that changes something, which lands all the same. */
const loseAnswer = () => {
  let isArmed = true;
  deps.fetch = async (url, init) => {
    const response = await fetch(url, init);
    if (!isArmed || init.method !== "POST") return response;
    isArmed = false;
    throw new TypeError("connection reset");
  };
};
/** Answers every change with this and never passes it on. */
const answering = (body: string) => {
  deps.fetch = (url, init) =>
    init.method === "POST" ? Promise.resolve(new Response(body)) : fetch(url, init);
};

describe("accountOf", () => {
  it("names the visitor, a guest, and a page that says neither", async () => {
    expect(accountOf(await page("/explore"))).toEqual({ kind: "in", name: "creator-00" });
    expect(accountOf(await page("/explore?as=guest"))).toEqual({ kind: "out" });
    expect(accountOf(parse("<h1>Album</h1>"))).toEqual({ kind: "unknown" });
  });
});

describe("Like", () => {
  it("has its own endpoint for each way, and the album's page shows it", async () => {
    expect(await reacting().react(ALBUM, "like", true, TOKEN)).toEqual({ kind: "ok", isOn: true });
    expect(parseReactions(await page(`/a/${ALBUM}`))).toMatchObject({ like: true, repost: false });
    expect(await reacting().react(ALBUM, "like", false, TOKEN)).toEqual({
      kind: "ok",
      isOn: false,
    });
    expect(parseReactions(await page(`/a/${ALBUM}`))).toMatchObject({ like: false, repost: false });
    expect(mock.requests.filter((line) => !line.startsWith("GET"))).toEqual([
      `POST /album/like/${ALBUM}`,
      `POST /album/unlike/${ALBUM}`,
    ]);
  });

  it("finds out from the page whether one without an answer landed", async () => {
    loseAnswer();
    const lost = await reacting().react(ALBUM, "like", true, TOKEN);
    expect(lost).toEqual({ kind: "network", isOn: true });
    answering("<h1>Something else</h1>");
    const refused = await reacting().react(ALBUM, "like", false, TOKEN);
    expect(refused).toEqual({ kind: "refused", isOn: true });
  });
});

describe("Repost", () => {
  const repost = (isOn: boolean, token = TOKEN) => reacting().react(ALBUM, "repost", isOn, token);
  const posts = () => mock.requests.filter((line) => line.startsWith("POST"));

  it("flips only what is not yet as wanted, reading the dialog first", async () => {
    expect(await repost(false)).toEqual({ kind: "ok", isOn: false });
    expect(posts()).toEqual([]);
    expect(await repost(true)).toEqual({ kind: "ok", isOn: true });
    expect(await repost(true)).toEqual({ kind: "ok", isOn: true });
    expect(posts()).toEqual(["POST /album/repost"]);
    expect(parseReactions(await page(`/a/${ALBUM}`))).toMatchObject({ like: false, repost: true });
    expect(await repost(false)).toEqual({ kind: "ok", isOn: false });
    expect(posts()).toHaveLength(2);
  });

  it("asks the dialog, not the endpoint, about a lost answer", async () => {
    loseAnswer();
    expect(await repost(true)).toEqual({ kind: "network", isOn: true });
    expect(posts()).toHaveLength(1);
  });

  it("does not take a refusal for a repost", async () => {
    answering('{"status":"error","msg":"No."}');
    expect(await repost(true)).toEqual({ kind: "refused", isOn: false });
  });

  it.each([
    ["another album's button", `<button class="btn btn-pink repost" data-id="mk000009">x</button>`],
    ["a button in no known colour", `<button class="btn repost" data-id="${ALBUM}">x</button>`],
    ["no button", "<p>x</p>"],
  ])("sends nothing after a dialog with %s", async (_name, dialog) => {
    deps.fetch = async (_url, { method }) => {
      expect(method).toBe("GET");
      return new Response(dialog);
    };
    expect(await repost(true)).toEqual({ kind: "unreadable", isOn: null });
  });

  it("changes nothing on a stale token", async () => {
    expect(await repost(true, "stale")).toEqual({ kind: "csrf_419", isOn: null });
  });
});

describe("Follow", () => {
  const set = (isFollowing: boolean) => following().setFollowing(CREATOR, isFollowing, TOKEN);
  const shown = async (query = "") => parseFollow(await page(`/${CREATOR.name}${query}`));

  it("reads the creator's number and state from their page, both ways", async () => {
    expect(await shown()).toEqual({ userId: CREATOR.userId, isFollowing: false });
    expect(await set(true)).toEqual({ kind: "ok", isFollowing: true });
    expect(await shown()).toEqual({ userId: CREATOR.userId, isFollowing: true });
    expect(await set(false)).toEqual({ kind: "ok", isFollowing: false });
    expect(await shown()).toEqual({ userId: CREATOR.userId, isFollowing: false });
  });

  it("has nothing to offer on the visitor's own page, and asks a guest to log in", async () => {
    expect(parseFollow(await page("/creator-00"))).toBeNull();
    expect(await shown("?as=guest")).toBe("logged_out");
  });

  it("asks the creator's page about a lost answer and one that shows no change", async () => {
    loseAnswer();
    expect(await set(true)).toEqual({ kind: "network", isFollowing: true });
    answering('{"status":"success","content":"<svg class=\\"svg-fas-fa-check\\"></svg>"}');
    expect(await set(false)).toEqual({ kind: "refused", isFollowing: true });
  });
});
