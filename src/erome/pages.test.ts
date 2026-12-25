/** Contract tests: the page parsers against the mock, which reproduces Erome's recorded markup. */

import { Window } from "happy-dom";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { album, startMockServer } from "../../mock/server.mjs";
import type { MockServer } from "../../mock/server.mjs";
import { fetchAlbumPage, parseAlbumPage, parseAlbumTags } from "./album-page";
import type { AlbumPage } from "./album-page";
import { fetchListPage, parseListPage } from "./list-page";
import type { ListPage, ListResult } from "./list-page";
import { eromeUrl, parseEromeRoute } from "./routes";
import type { ListRoute } from "./routes";

const SITE = "https://www.erome.com";
let mock: MockServer;

beforeAll(async () => {
  vi.stubGlobal("DOMParser", new Window().DOMParser);
  mock = await startMockServer();
});

afterAll(async () => {
  vi.unstubAllGlobals();
  await mock.close();
});

const deps = { fetch: (url: string, init: RequestInit) => fetch(url, init), timeoutMs: 5000 };

function listRoute(path: string): ListRoute {
  const route = parseEromeRoute(`${mock.origin}${path}`);
  if (!route || route.kind === "album") throw new Error(`${path} is not a list`);
  return route;
}

const load = (path: string): Promise<ListResult> =>
  fetchListPage(`${mock.origin}${path}`, listRoute(path), deps);

async function read(path: string): Promise<ListPage> {
  const result = await load(path);
  if (!result.ok) throw new Error(result.reason);
  return result.page;
}

const parse = (html: string, path = "/explore") =>
  parseListPage(
    new DOMParser().parseFromString(html, "text/html"),
    listRoute(path),
    `${mock.origin}${path}`,
  );

describe("routes", () => {
  it.each([
    ["/", { kind: "explore", sort: "hot" }],
    ["/explore", { kind: "explore", sort: "hot" }],
    ["/explore/new?page=2", { kind: "explore", sort: "new" }],
    ["/search?q=a+b", { kind: "search", query: "a b", sort: "best" }],
    ["/search?q=orbit&o=new", { kind: "search", query: "orbit", sort: "new" }],
    ["/creator-03", { kind: "profile", name: "creator-03", tab: "all" }],
    ["/creator-03?t=reposts", { kind: "profile", name: "creator-03", tab: "reposts" }],
    ["/a/mk000001", { kind: "album", id: "mk000001" }],
    ["/login", null],
    ["/explore/trending", null],
    ["/user/upload", null],
    ["/user", null],
    ["/c/AbCdEf1234", null],
    ["/chat/messages", null],
    ["/collections", { kind: "profile", name: "collections", tab: "all" }],
  ])("reads %s", (path, route) => {
    expect(parseEromeRoute(`${SITE}${path}`)).toEqual(route);
  });

  it("ignores other sites", () => {
    expect(parseEromeRoute("https://elsewhere.invalid/explore")).toBeNull();
  });

  it.each([
    "/explore",
    "/explore/new",
    "/search?q=a+b",
    "/search?q=a%26b&o=new",
    "/creator-03?t=posts",
    "/a/mk1",
  ])("builds %s back from its route", (path) => {
    const route = parseEromeRoute(`${SITE}${path}`);
    expect(route && eromeUrl(route, `${SITE}/explore`)).toBe(`${SITE}${path}`);
  });
});

describe("list pages", () => {
  it("reads every card of Explore and the next page", async () => {
    const page = await read("/explore");
    expect(page.cards).toHaveLength(36);
    const { id, title, user, videos, images } = album(1);
    expect(page.cards[0]).toEqual({
      id,
      title,
      creator: user,
      avatar: `${mock.origin}/thumb/${user}.svg`,
      cover: `${mock.origin}/thumb/${id}.svg`,
      videos,
      images,
    });
    expect(page.cards[3]).toMatchObject({ id: album(4).id, videos: 0 });
    expect(page.nextUrl).toBe(`${mock.origin}/explore?page=2`);
    expect((await read("/explore?page=3")).nextUrl).toBeNull();
  });

  it("credits a profile's cards to its owner, except reposts", async () => {
    const page = await read("/creator-04");
    expect(page.profileAvatar).toBe(`${mock.origin}/thumb/creator-04.svg`);
    const creators = new Set(page.cards.map((card) => card.creator));
    expect(creators.has("creator-04")).toBe(true);
    const repost = page.cards.find((card) => Number(card.id.slice(2)) % 6 === 0);
    expect(repost?.creator).toBe(album(Number(repost?.id.slice(2))).user);
    const reposts = await read("/creator-04?t=reposts");
    expect(reposts.cards.map((card) => card.creator)).toEqual(
      reposts.cards.map((card) => album(Number(card.id.slice(2))).user),
    );
  });

  it("takes a list without a grid but with tabs for an empty one", async () => {
    expect(await read("/search?q=nothing")).toEqual({
      cards: [],
      nextUrl: null,
      profileAvatar: null,
      follow: null,
    });
  });

  it.each([
    ["a page without grid or tabs", "<div id='page'><h1>404</h1></div>"],
    [
      "a grid whose cards link nowhere",
      "<div id='albums'><div class='album' id='album-7'>x</div></div>",
    ],
  ])("does not guess at %s", (_name, html) => {
    expect(parse(html)).toEqual({ ok: false, reason: "unreadable" });
  });

  it("takes the id from the link, keeps a card with nothing else, and drops links that leave the site", () => {
    const html = `<html><head><link rel="next" href="https://elsewhere.invalid/2"></head><body>
      <div id="albums"><div class="album" id="album-7001"><a class="album-link" href="/a/Ab1"></a><img class="album-thumbnail" src="javascript:0"></div></div></body></html>`;
    expect(parse(html)).toEqual({
      ok: true,
      page: {
        cards: [
          { id: "Ab1", title: "", creator: "", avatar: null, cover: null, videos: 0, images: 0 },
        ],
        nextUrl: null,
        profileAvatar: null,
        follow: null,
      },
    });
  });

  it("tells the wait page from a lost or refused request", async () => {
    expect(await load("/explore?fail=interstitial")).toEqual({ ok: false, reason: "interstitial" });
    expect(await load("/no-such-page")).toEqual({ ok: false, reason: "network" });
    const offline = () => Promise.reject(new TypeError("offline"));
    expect(
      await fetchListPage(`${mock.origin}/explore`, listRoute("/explore"), {
        fetch: offline,
        timeoutMs: 50,
      }),
    ).toEqual({ ok: false, reason: "network" });
  });
});

describe("album pages", () => {
  const load = (id: string, query = "") =>
    fetchAlbumPage(id, `${mock.origin}/a/${id}${query}`, deps);
  async function readAlbum(id: string, query = ""): Promise<AlbumPage> {
    const result = await load(id, query);
    if (!result.ok) throw new Error(result.reason);
    return result.album;
  }
  const parseAlbum = (body: string) => {
    const page = new DOMParser().parseFromString(`<html><body>${body}</body></html>`, "text/html");
    const result = parseAlbumPage(page, "Ab1", `${SITE}/a/Ab1`);
    if (!result.ok) throw new Error(result.reason);
    return result.album;
  };
  const names = (people: AlbumPage["reposters"]) => people.map((person) => person.name);

  it("reads title, tags, and every clip and photo in page order", async () => {
    const entry = album(2);
    const page = await readAlbum(entry.id);
    expect(page).toMatchObject({
      id: entry.id,
      title: entry.title,
      creator: { name: entry.user, avatar: `${mock.origin}/thumb/${entry.user}.svg` },
      tags: entry.tags.map((tag) => `#${tag}`),
    });
    expect(page.media.map((item) => item.kind)).toEqual([
      ...Array(entry.videos).fill("clip"),
      ...Array(entry.images).fill("photo"),
    ]);
    // The first player announces its picture in `poster`, the others in `data-poster`.
    expect(page.media.slice(0, 2)).toEqual([
      {
        kind: "clip",
        url: `${mock.origin}/media/clip-5.mp4`,
        poster: `${mock.origin}/thumb/${entry.id}-clip-0.svg`,
        shape: "portrait",
      },
      {
        kind: "clip",
        url: `${mock.origin}/media/clip-4.mp4`,
        poster: `${mock.origin}/thumb/${entry.id}-clip-1.svg`,
        shape: "landscape",
      },
    ]);
  });

  it("reads every comment in page order, its words and who wrote it", async () => {
    const entry = album(2);
    const [first, second] = entry.commenters;
    const { comments } = await readAlbum(entry.id);
    expect(comments.map(({ id, author }) => [id, author?.name])).toEqual([
      ["comment_1", first],
      ["comment_2", second],
      ["comment_3", first],
    ]);
    expect(comments[0]?.author?.avatar).toBe(`${mock.origin}/thumb/${first}.svg`);
    expect(comments[0]?.text).toBe(
      "Words for somebody.\nThe second line is about the light on the harbor, and it runs long enough to wrap on a phone.",
    );
    expect(comments[1]?.text).toBe("Short and kind.");
    expect((await readAlbum("mk000005")).comments).toEqual([]);
  });

  it("breaks a comment's lines only where the page does, and keeps one nobody signed", () => {
    const { comments } = parseAlbum(`<h1 class="album-title-page">T</h1>
      <div class="list-comment"><div id="comment_7"><div class="comment-content">
        <span class="comment-text">
          one
          <a href="/creator-09">two</a><br><br><br>
          <b>three<br>four</b>
        </span></div></div></div>`);
    expect(comments).toEqual([{ id: "comment_7", author: null, text: "one two\n\nthree\nfour" }]);
  });

  it("names reposters while logged in, and does without them otherwise", async () => {
    const entry = album(2);
    expect(names((await readAlbum(entry.id)).reposters)).toEqual(entry.reposters);
    expect((await readAlbum(entry.id, "?as=guest")).reposters).toEqual([]);
  });

  it("does not take the rows of the Save dialog, which shares its class, for reposters", () => {
    const dialog = `<div class="modal"><div class="reposts"><a href="/creator-09">x</a></div></div>`;
    expect(parseAlbum(`<h1 class="album-title-page">T</h1>${dialog}`).reposters).toEqual([]);
  });

  it("drops media and people whose addresses are not web pages, and keeps the album", () => {
    const album = parseAlbum(`<h1 class="album-title-page"> A  title </h1>
      <div class="user-profile"><a href="javascript:0">x</a><a href="/upload">y</a></div>
      <div class="media-group"><video><source src="javascript:0"></video></div>
      <div class="media-group"><video></video></div>
      <div class="media-group"><img class="img-front" src="data:image/png,x"></div>
      <div class="media-group"><img class="img-front" src="/p.jpg" width="640" height="480"></div>`);
    expect(album).toEqual({
      id: "Ab1",
      title: "A title",
      creator: null,
      tags: [],
      media: [{ kind: "photo", url: `${SITE}/p.jpg`, poster: null, shape: "landscape" }],
      reposters: [],
      comments: [],
    });
  });

  it("reads what the visitor did to the album, and nothing for a guest", async () => {
    expect((await readAlbum("mk000003")).visitor).toEqual({
      account: "creator-00",
      reactions: { like: false, repost: false, save: false },
      isFollowing: false,
    });
    expect(await readAlbum("mk000003", "?as=guest")).not.toHaveProperty("visitor");
  });

  it("tells a saved album by the bookmark's icon, as the button keeps its class", () => {
    const saveOf = (icon: string) => {
      const button = `<button class="save-collection"><svg class="svg-fa ${icon}"></svg></button>`;
      const page = `<a id="nav-right" href="/creator-00"></a><h1 class="album-title-page">T</h1>`;
      return parseAlbum(page + button).visitor?.reactions.save;
    };
    expect(saveOf("svg-far-fa-bookmark")).toBe(false);
    expect(saveOf("svg-fas-fa-bookmark pink")).toBe(true);
    expect(saveOf("svg-fas-fa-star")).toBeUndefined();
  });

  it("tells a removed album, the wait page and an unknown page apart", async () => {
    expect(await load("gone0001")).toEqual({ ok: false, reason: "gone" });
    expect(await load("mk000001", "?fail=interstitial")).toEqual({
      ok: false,
      reason: "interstitial",
    });
    const other = new DOMParser().parseFromString("<h1>404</h1>", "text/html");
    expect(parseAlbumTags(other)).toBeNull();
    expect(parseAlbumPage(other, "Ab1", SITE)).toEqual({ ok: false, reason: "unreadable" });
  });
});
