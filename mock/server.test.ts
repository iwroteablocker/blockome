/** The mock must reproduce the Erome signatures in docs/spec/erome.md, or parser tests lie. */

import { Window } from "happy-dom";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startMockServer } from "./server.mjs";
import type { MockServer } from "./server.mjs";

let mock: MockServer;
const parser = new new Window().DOMParser();

beforeAll(async () => {
  mock = await startMockServer();
});

afterAll(() => mock.close());

async function page(path: string, init?: RequestInit) {
  const response = await fetch(`${mock.origin}${path}`, init);
  const text = await response.text();
  return {
    status: response.status,
    headers: response.headers,
    document: parser.parseFromString(text, "text/html"),
  };
}

describe("list pages", () => {
  it.each(["/explore", "/explore/new", "/search?q=meadow", "/search?q=meadow&o=new"])(
    "%s has 36 complete cards and a rel=next link",
    async (path) => {
      const { document } = await page(path);
      const cards = document.querySelectorAll(
        "div#albums.page-content.row > div.album[id^='album-']",
      );
      expect(cards).toHaveLength(36);
      for (const card of cards) {
        expect(card.querySelector("a.album-link")).not.toBeNull();
        expect(card.querySelector("a.album-title")?.textContent).toMatch(/^Album \d{3} /);
        expect(card.querySelector("span.album-user")?.textContent).toMatch(/^creator-\d{2}$/);
        expect(card.querySelector("span.album-images")).not.toBeNull();
      }
      expect(document.querySelector("link[rel=next]")?.getAttribute("href")).toContain("page=2");
    },
  );

  it("mixes video and photo-only albums", async () => {
    const { document } = await page("/explore");
    const withVideos = document.querySelectorAll("div.album span.album-videos").length;
    expect(withVideos).toBeGreaterThan(0);
    expect(withVideos).toBeLessThan(36);
  });

  it("stops announcing a next page on the last page", async () => {
    const { document } = await page("/explore?page=3");
    expect(document.querySelector("link[rel=next]")).toBeNull();
  });

  it("names the uploader on a profile only for reposts", async () => {
    const all = (await page("/creator-04")).document;
    expect(all.querySelectorAll("#albums > .album")).toHaveLength(36);
    expect(all.querySelectorAll("#albums div.album-user")).toHaveLength(6);
    const reposts = (await page("/creator-04?t=reposts")).document;
    expect(reposts.querySelectorAll("#albums div.album-user")).toHaveLength(36);
    expect(all.querySelector("#user h1.username")?.textContent).toBe("creator-04");
  });

  it("leaves the grid out of an empty list but keeps the tabs", async () => {
    const { document } = await page("/search?q=nothing");
    expect(document.querySelector("#albums")).toBeNull();
    expect(document.querySelector("#tabs")).not.toBeNull();
  });

  it("profile posts carry no username and the grid is marked as a profile", async () => {
    const { document } = await page("/creator-04?t=posts");
    expect(document.querySelector("div#albums.page-content.row.user-profile")).not.toBeNull();
    expect(document.querySelectorAll("div.album")).toHaveLength(36);
    expect(document.querySelector(".album-user")).toBeNull();
  });
});

describe("album page", () => {
  it("has title, creator, tags, media groups and a save button", async () => {
    const { document } = await page("/a/mk000001");
    expect(document.querySelector("h1.album-title-page")?.textContent).toMatch(/^Album 001 /);
    expect(document.querySelector("div.user-profile a")?.getAttribute("href")).toMatch(
      /^\/creator-\d{2}$/,
    );
    expect(document.querySelectorAll("a.album-tag").length).toBeGreaterThan(0);
    expect(document.querySelectorAll("div.media-group video source").length).toBeGreaterThan(0);
    expect(document.querySelector(".save-collection#save-collection-mk000001")).not.toBeNull();
    expect(document.querySelector("meta[name=csrf-token]")?.getAttribute("content")).toBeTruthy();
  });

  it("wraps its players and people as Erome does", async () => {
    const { document } = await page("/a/mk000002");
    const players = [...document.querySelectorAll("div.media-group > div.video > video.player")];
    expect(players.map((player) => player.hasAttribute("poster"))).toEqual([true, false, false]);
    expect(players.map((player) => player.hasAttribute("data-poster"))).toEqual([
      false,
      true,
      true,
    ]);
    expect(players[0]?.classList.contains("vjs-portrait")).toBe(true);
    expect(players[1]?.classList.contains("vjs-16-9")).toBe(true);
    expect(document.querySelectorAll("div.media-group img.img-front").length).toBeGreaterThan(0);
    expect(document.querySelectorAll("div.comments > div.list-comment > *")).toHaveLength(3);
    expect(document.querySelectorAll("div.reposts a")).toHaveLength(4);
    const guest = (await page("/a/mk000002?as=guest")).document;
    expect(guest.querySelector("div.reposts")).toBeNull();
  });

  it("points Save at the account prompt when logged out", async () => {
    const { document } = await page("/a/mk000001?as=guest");
    expect(document.querySelector("#album-mk000001")?.getAttribute("data-target")).toBe(
      "#needAccount",
    );
    expect(document.querySelector(".save-collection, .album-like, .user-follow")).toBeNull();
    expect(document.querySelector("#nav-sign-in")).not.toBeNull();
  });

  it("answers 410 for a removed album", async () => {
    expect((await page("/a/gone0001")).status).toBe(410);
  });

  it("serves the interstitial on request", async () => {
    const { document } = await page("/explore?fail=interstitial");
    expect(document.title).toBe("Please wait a few moments");
  });
});

describe("video CDN rule", () => {
  it("refuses a clip without a Referer from the site", async () => {
    expect((await fetch(`${mock.origin}/media/clip-1.mp4`)).status).toBe(403);
    const foreign = await fetch(`${mock.origin}/media/clip-1.mp4`, {
      headers: { referer: "http://elsewhere.invalid/" },
    });
    expect(foreign.status).toBe(403);
  });

  it("serves byte ranges with the site's Referer", async () => {
    const response = await fetch(`${mock.origin}/media/clip-2.mp4`, {
      headers: { referer: `${mock.origin}/a/mk000001`, range: "bytes=0-99" },
    });
    expect(response.status).toBe(206);
    expect(response.headers.get("content-range")).toMatch(/^bytes 0-99\/\d+$/);
    expect((await response.arrayBuffer()).byteLength).toBe(100);
  });
});

describe("collection endpoints", () => {
  const numberOf = (albumId: string) => String(7_000_000 + Number(albumId.slice(2)));
  const checked = async (albumId: string) => {
    const { document } = await page(`/collections/modal/save/${albumId}`);
    const row = document.querySelector("input.checkbox-collection[data-collection='c101']");
    expect(row?.getAttribute("data-album")).toBe(numberOf(albumId));
    return row?.hasAttribute("checked");
  };
  const toggle = (albumId: string, token: string) =>
    fetch(`${mock.origin}/c/c101/add-album`, {
      method: "POST",
      headers: { "x-csrf-token": token, "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ album_id: numberOf(albumId) }),
    });

  it("toggles membership with a valid CSRF token", async () => {
    expect(await checked("mk000007")).toBe(false);
    expect((await toggle("mk000007", "mock-csrf-token")).status).toBe(200);
    expect(await checked("mk000007")).toBe(true);
    expect((await toggle("mk000007", "mock-csrf-token")).status).toBe(200);
    expect(await checked("mk000007")).toBe(false);
  });

  it("refuses a stale token with 419 and changes nothing", async () => {
    expect((await toggle("mk000008", "stale")).status).toBe(419);
    expect(await checked("mk000008")).toBe(false);
  });

  it("refuses a logged-out visitor with 401 for ajax and a redirect home otherwise", async () => {
    const url = `${mock.origin}/collections/modal/save/mk000001?as=guest`;
    const ajax = await fetch(url, { headers: { "x-requested-with": "XMLHttpRequest" } });
    expect(ajax.status).toBe(401);
    const plain = await fetch(url, { redirect: "manual" });
    expect([plain.status, plain.headers.get("location")]).toEqual([302, "/"]);
  });

  it("unsaves an album from every collection", async () => {
    await toggle("mk000009", "mock-csrf-token");
    const response = await fetch(`${mock.origin}/collections/unsave/7000009`, {
      method: "POST",
      headers: { "x-csrf-token": "mock-csrf-token" },
    });
    expect(await response.json()).toMatchObject({ status: "success", album: "mk000009" });
    expect(await checked("mk000009")).toBe(false);
  });
});
