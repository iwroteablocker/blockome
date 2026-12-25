import { Window } from "happy-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createAccountClient } from "./account-pages";
import type { RequestDeps } from "./request";

const SITE = "https://www.erome.com";
const NAV = `<a id="nav-right" href="/creator-00"></a>`;
const TABS = `<div id="tabs"><a class="menu-tab" href="/user/saved">S</a><a class="menu-tab selected" href="/user/collections">C</a></div>`;

beforeEach(() => vi.stubGlobal("DOMParser", new Window().DOMParser));

function clientFor(html: string, init: ResponseInit = {}) {
  const fetch = vi.fn<RequestDeps["fetch"]>(async () => new Response(html, init));
  const client = createAccountClient({ fetch, baseOrigin: SITE, timeoutMs: 100 });
  return { client, fetch };
}
const page = (content: string, nav = NAV) => `${nav}<div id="page">${content}</div>`;
const card = (id: string, by = `<span class="album-user">creator-01</span>`) =>
  `<div class="album"><a class="album-link" href="/a/${id}"></a><a class="album-title">T</a>${by}</div>`;
const grid = (count: number) =>
  `<div id="albums">${Array.from({ length: count }, (_, at) => card(`Ab${at}`)).join("")}</div>`;

describe("the index of collections", () => {
  const rowsOf = async (rows: string, tabs = TABS) => {
    const result = await clientFor(page(tabs + rows)).client.fetchIndex(null);
    return result.kind === "ok" ? result.value.rows : result.kind;
  };

  it.each([
    [
      "a cover and a name",
      `<a href="/c/Aa1"><img><span>12</span></a><a href="/c/Aa1"> Late  nights </a>`,
      "Late nights",
    ],
    [
      "a card like an album's",
      `<div class="album"><a class="album-link" href="${SITE}/c/Aa1/"><b>3</b> views</a><a class="album-title" href="/c/Aa1">Late nights</a></div>`,
      "Late nights",
    ],
    [
      "a title inside the one link",
      `<a href="/c/Aa1">12 albums<div class="album-title">Late nights</div></a>`,
      "Late nights",
    ],
  ])("reads %s", async (_name, row, name) => {
    expect(await rowsOf(`${row}<a href="/c/Aa1/edit">Edit</a>`)).toEqual([{ id: "Aa1", name }]);
  });

  it.each([
    ["without its own tab, which any other page lacks", `<a href="/c/Aa1">One</a>`, ""],
    ["without a collection", "<p>Nothing</p>", TABS],
    [
      "with a collection it cannot name",
      `<a href="/c/Aa1">One</a><a href="/c/Bb2"><i>2</i></a>`,
      TABS,
    ],
    ["with two names for one collection", `<a href="/c/Aa1">One</a><a href="/c/Aa1">Two</a>`, TABS],
  ])("is not trusted %s", async (_name, rows, tabs) => {
    expect(await rowsOf(rows, tabs)).toBe("unreadable");
  });
});

describe("the visitor's lists", () => {
  const nextOf = async (html: string, list: "liked" | "reposted", from: string | null = null) => {
    const result = await clientFor(html).client.fetchList(list, "creator-00", from);
    return result.kind === "ok" ? result.value.next : result.kind;
  };

  it("counts on to the next page after a full one, which does not announce it", async () => {
    expect(await nextOf(page(grid(36)), "liked")).toBe("/user/liked?page=2");
    expect(await nextOf(page(grid(36)), "liked", "/user/liked?page=2")).toBe("/user/liked?page=3");
    expect(await nextOf(page(grid(35)), "liked")).toBeNull();
    expect(await nextOf(page("<p>Nothing</p>"), "liked")).toBeNull();
  });

  it("takes a profile's word for its next page", async () => {
    const link = `<link rel="next" href="/creator-00?t=reposts&amp;page=2">`;
    expect(await nextOf(link + page(grid(36)), "reposted")).toBe("/creator-00?t=reposts&page=2");
    expect(await nextOf(page(grid(36)), "reposted")).toBeNull();
  });

  it("says when a card could not be read, and refuses a page of nothing else", async () => {
    const odd = `<div class="album">?</div>`;
    const some = clientFor(page(`<div id="albums">${card("Ab1")}${odd}</div>`)).client;
    expect(await some.fetchList("liked", "", null)).toMatchObject({
      kind: "ok",
      account: "creator-00",
      value: { isPartial: true, albums: [{ id: "Ab1" }] },
    });
    const none = clientFor(page(`<div id="albums">${odd}</div>`)).client;
    expect(await none.fetchList("liked", "", null)).toMatchObject({ kind: "unreadable" });
  });

  it("names the creators of the feed's own posts, not those of a repost", async () => {
    const repost = `<div class="album-user">creator-02</div><span class="album-user">creator-03</span>`;
    const { client } = clientFor(
      page(`<div id="albums">${card("Ab1")}${card("Ab2", repost)}</div>`),
    );
    expect(await client.fetchFollowed(null)).toMatchObject({ value: { names: ["creator-01"] } });
  });
});

describe("an answer that is not the page", () => {
  const GUEST = `<a id="nav-sign-in"></a>`;
  it.each<[string, string, ResponseInit, string]>([
    ["a guest's page", page(grid(1), GUEST), {}, "logged_out"],
    ["a page that names nobody", page(grid(1), ""), {}, "unreadable"],
    ["a missing one", page("404"), { status: 404 }, "missing"],
    ["a missing one, to a guest", page("404", GUEST), { status: 404 }, "logged_out"],
    ["too many requests", page("429"), { status: 429 }, "interstitial"],
    ["the wait page", "<title>Please wait a few moments</title>", {}, "interstitial"],
    ["a server error", page("500"), { status: 500 }, "unreadable"],
  ])("%s", async (_name, html, init, kind) => {
    const { client, fetch } = clientFor(html, init);
    expect(await client.fetchCollection("Aa1", null)).toMatchObject({ kind });
    expect(fetch).toHaveBeenCalledOnce();
    // Asked for as a link would, since a script's request may be answered differently.
    expect(fetch.mock.calls[0]?.[1].headers).toBeUndefined();
  });
});
