/** The Library, the bottom nav, the backup sheet and the popup in a real Firefox. */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { album } from "../mock/server.mjs";
import { censoredLabel } from "../src/dev/censor";
import type { Library, Queue, Settings } from "../src/domain/schema";
import { builtExtension, extensionUrl, openExtensionPage, VIEWPORT } from "./firefox";
import { button, fullscreenSettled, reel } from "./reel";
import { cards, launchShell, nav, overflow, resourceOrigins, sheet, undo } from "./shell";
import type { ShellSession } from "./shell";

const dev = builtExtension("dev");

let session: ShellSession;

const metaOf = (index: number) => {
  const { id, title, user, videos, images, tags } = album(index);
  return {
    [id]: {
      title,
      creator: user,
      videos,
      images,
      tags,
      cover: `${session.mock.origin}/thumb/${id}.svg`,
    },
  };
};
const ids = (...indexes: number[]) => indexes.map((index) => album(index).id);
const libraryOf = (): Library => ({
  collections: [
    {
      id: "erome-c101",
      eromeId: "c101",
      name: "Collection one",
      albums: ids(1, 2, 3),
      createdAt: 1,
    },
    { id: "own", name: "Evenings", albums: ids(5), createdAt: 2 },
    { id: "lost", name: "Lost", albums: ids(9), createdAt: 3 },
  ],
  albumTags: { [album(1).id]: ["rainy day"], [album(5).id]: ["rainy day"] },
  starredCreators: ["creator-03", "creator-04"],
  pinnedTags: ["lantern"],
  albumMeta: {
    ...[1, 2, 3, 5].map(metaOf).reduce((all, one) => ({ ...all, ...one }), {}),
    [album(9).id]: { title: "x", creator: "creator-10", videos: 1, images: 0, goneAt: 5 },
  },
  liked: [],
  reposted: [],
});
const stored = async () => (await session.stored<Library>("bo:lib")) as Library;
const queue = async () => (await session.stored<Queue>("bo:queue")) as Queue;
const section = (name: string) => session.page.getByRole("region", { name });
const top = () => session.page.locator(".bo-layer:not([hidden]) > .bo-page").last();
const layerOverflow = () => top().evaluate((page) => page.scrollWidth - page.clientWidth);
const path = () => new URL(session.page.url()).pathname;
const openLibrary = async () => {
  await session.open("/explore");
  await nav(session.page, "Library").click();
  await session.page.getByRole("heading", { name: "Library" }).waitFor();
};
const openCollection = async (name: string) => {
  await session.page
    .locator(".bo-collection button", { hasText: censoredLabel("collection", name) })
    .click();
  await button(session.page, "Back to the Library").waitFor();
};

beforeAll(async () => {
  session = await launchShell();
});

beforeEach(() =>
  session.seed({
    "bo:lib": libraryOf(),
    "bo:queue": { albums: [], profiles: [] },
    "bo:settings": {},
    "bo:rules": { rules: [] },
  }),
);

afterAll(async () => {
  await session?.close();
  expect(session.errors).toEqual([]);
});

describe("the bottom nav", () => {
  it("sits on every list, clear of its end, and marks where the user is", async () => {
    await session.open("/explore");
    const bar = session.page.getByRole("navigation", { name: "Main" });
    const box = await bar.boundingBox();
    expect(box).toMatchObject({ x: 12, width: VIEWPORT.width - 24 });
    expect(await nav(session.page, "Browse").getAttribute("aria-current")).toBe("page");
    await session.screenshot("nav-390.png");
    await session.open("/search?q=nothing");
    await nav(session.page, "Browse").click();
    await session.page.waitForURL("**/explore");
  });

  it("plays Next Up in one tap, and opens the queue while nothing there can play", async () => {
    await session.open("/explore");
    await button(session.page, "Nothing to play in Next Up").click();
    await sheet(session.page).getByText("No albums queued").waitFor();
    await session.page.goBack();
    await sheet(session.page).waitFor({ state: "detached" });
    await session.seed({
      "bo:queue": { albums: ids(2, 3).map((id) => ({ id, at: 1 })), profiles: [] },
    });
    const play = button(session.page, /^Play Next Up: /);
    await play.waitFor();
    expect(await play.boundingBox()).toMatchObject({ width: 62, height: 62 });
    expect(await overflow(session.page)).toBe(0);
    await session.screenshot("nav-play-390.png");
    await play.click();
    await reel(session.page).locator(".bo-rail").waitFor();
    expect(path()).toBe(`/a/${album(2).id}`);
    await expect.poll(async () => (await queue()).albums.map((row) => row.id)).toEqual(ids(3));
  });

  it("leads to Settings from Browse, the Library and Rules in one tap each", async () => {
    const settingsTabs = () =>
      session.rdp.evalInBackground<number>(
        dev.id,
        `browser.tabs.query({}).then((tabs) => {
          const open = tabs.filter((tab) => tab.url?.endsWith("/admin/index.html#settings"));
          return browser.tabs.remove(open.map((tab) => tab.id)).then(() => open.length);
        })`,
      );
    await session.open("/explore");
    await button(session.page, "Settings").click();
    await expect.poll(settingsTabs).toBe(1);
    await openLibrary();
    await top().getByRole("button", { name: "Settings" }).click();
    await expect.poll(settingsTabs).toBe(1);
    await session.open("/explore");
    await session.page.locator(".bo-filter-pill").click();
    await sheet(session.page).getByRole("button", { name: "Options" }).click();
    await sheet(session.page).getByRole("button", { name: "All settings" }).click();
    await expect.poll(settingsTabs).toBe(1);
  });

  it("is gone in Raw, and flat when the look is flat", async () => {
    const blur = () =>
      session.page.locator(".bo-nav-items").evaluate((bar) => getComputedStyle(bar).backdropFilter);
    await session.open("/explore");
    await cards(session.page).first().waitFor();
    expect(await blur()).toContain("blur(");
    await session.seed({ "bo:settings": { glass: "flat" } });
    await expect.poll(blur).toBe("none");
    await button(session.page, "Show Erome's own page").click();
    await button(session.page, "Back to block-ome").waitFor();
    expect(await session.page.getByRole("navigation", { name: "Main" }).count()).toBe(0);
    await button(session.page, "Back to block-ome").click();
  });

  it("stays clear of a sheet docked beside it on a phone turned sideways", async () => {
    await session.open("/explore");
    await cards(session.page).first().waitFor();
    await session.page.setViewportSize({ width: 844, height: 390 });
    const width = (await session.page.getByRole("navigation", { name: "Main" }).boundingBox())
      ?.width;
    expect(width).toBe(420);
    await nav(session.page, "Next Up").click();
    await expect
      .poll(async () => {
        const { x = 0, y = 0, width = 0 } = (await sheet(session.page).boundingBox()) ?? {};
        return [x, y, width];
      })
      .toEqual([444, 0, 400]);
    expect(await overflow(session.page)).toBe(0);
    await session.screenshot("next-up-sideways-844.png");
    await session.page.setViewportSize(VIEWPORT);
  });

  it("returns to the same place in the list, by Browse and by Back", async () => {
    await session.open("/explore");
    const list = session.page.locator(".bo-page").first();
    await cards(session.page).first().waitFor();
    await list.evaluate((element) => element.scrollTo({ top: 700 }));
    const at = () => list.evaluate((element) => element.scrollTop);
    await expect.poll(at).toBe(700);
    await nav(session.page, "Library").click();
    await openCollection("Evenings");
    await nav(session.page, "Browse").click();
    await session.page.locator(".bo-layer").first().waitFor({ state: "detached" });
    expect(await at()).toBe(700);
    await nav(session.page, "Library").click();
    await session.page.getByRole("heading", { name: "Library" }).waitFor();
    await session.page.goBack();
    await session.page.locator(".bo-layer").first().waitFor({ state: "detached" });
    expect([path(), await at()]).toEqual(["/explore", 700]);
  });
});

describe("the Library", () => {
  it("shows one list of collections with their state, tags and starred creators", async () => {
    await openLibrary();
    const tiles = section("Collections").locator(".bo-collection");
    expect(await tiles.locator("b").allTextContents()).toEqual(
      [
        ["Collection one", 3],
        ["Evenings", 1],
        ["Lost", 1],
      ].map(([name, count]) => `${censoredLabel("collection", String(name))} ${count}`),
    );
    expect(await tiles.locator(".bo-sync").allTextContents()).toEqual([
      "Synced + backed up locally",
      "Saved locally · offline",
      "Preserved · deleted on Erome",
    ]);
    expect(await section("Creators").locator(".bo-person").count()).toBe(2);
    await session.page.getByText("5 albums, 1 no longer on Erome").waitFor();
    expect(await layerOverflow()).toBe(0);
    expect(await resourceOrigins(session.page)).toEqual([session.mock.origin]);
    await session.screenshot("library-390.png");

    const only = (name: string) => top().getByRole("button", { name, exact: true });
    await only("Tags").click();
    expect(await section("Collections").count()).toBe(0);
    await section("Tags").getByText("2 albums").waitFor();
    await only("Creators").click();
    expect(await section("Tags").count()).toBe(0);
    await only("Creators").click();
    expect(await section("Collections").count()).toBe(1);
  });

  it("plays a collection in order, and Back leads to it and then to the Library", async () => {
    await openLibrary();
    await openCollection("Collection one");
    expect(await top().locator(".bo-card").count()).toBe(3);
    expect(await layerOverflow()).toBe(0);
    await session.screenshot("collection-390.png");
    await button(session.page, "Play all").click();
    await reel(session.page).locator(".bo-rail").waitFor();
    await fullscreenSettled(session.page);
    expect(path()).toBe(`/a/${album(1).id}`);
    await reel(session.page).locator(".bo-clip-line").click();
    await expect.poll(path).toBe(`/a/${album(2).id}`);
    await session.page.goBack();
    await reel(session.page).waitFor({ state: "detached" });
    expect(path()).toBe("/explore");
    expect(await top().locator(".bo-card").count()).toBe(3);
    await session.page.goBack();
    await button(session.page, "Back to the Library").waitFor({ state: "detached" });
    await section("Collections").waitFor();
  });

  it("explains a collection Erome has emptied instead of offering to play it", async () => {
    await openLibrary();
    const lost = censoredLabel("collection", "Lost");
    const tile = section("Collections").locator(".bo-collection", { hasText: lost });
    expect(await tile.locator(".bo-mosaic svg").count()).toBe(1);
    expect(await tile.getByRole("button", { name: /^Shuffle/ }).count()).toBe(0);
    await openCollection("Lost");
    await top().getByText("Erome has removed every album here").waitFor();
    expect(await top().getByRole("button", { name: "Play all" }).count()).toBe(0);
    await session.screenshot("collection-gone-390.png");
    await top().locator(".bo-card-media").click();
    await sheet(session.page).getByRole("button", { name: "Find similar" }).waitFor();
  });

  it("says when everything it would shuffle is queued already", async () => {
    await session.seed({
      "bo:queue": { albums: ids(5).map((id) => ({ id, at: 1 })), profiles: [] },
    });
    await openLibrary();
    await button(
      session.page,
      `Shuffle ${censoredLabel("collection", "Evenings")} into Next Up`,
    ).click();
    await session.page.getByText("Everything here is in Next Up already").waitFor();
  });

  it("comes back to the Library after a creator's page", async () => {
    await openLibrary();
    await section("Creators").locator(".bo-person-open").first().click();
    await session.page.waitForURL("**/creator-03");
    await cards(session.page).first().waitFor();
    await session.page.goBack();
    await section("Creators").waitFor();
    expect(path()).toBe("/explore");
  });

  it("shuffles a tag into Next Up and queues every starred creator, each with Undo", async () => {
    await openLibrary();
    await button(
      session.page,
      `Shuffle ${censoredLabel("word", "rainy day")} into Next Up`,
    ).click();
    const albums = async () => (await queue()).albums.map((row) => row.id).sort();
    await expect.poll(albums).toEqual(ids(1, 5));
    await undo(session.page);
    await expect.poll(albums).toEqual([]);
    await button(session.page, "Queue all").click();
    await expect
      .poll(async () => (await queue()).profiles.map((row) => row.name))
      .toEqual(["creator-03", "creator-04"]);
    await section("Creators")
      .getByRole("button", { name: /^Unstar/ })
      .first()
      .click();
    await expect.poll(async () => (await stored()).starredCreators).toEqual(["creator-04"]);
    await undo(session.page);
    await expect.poll(async () => (await stored()).starredCreators.length).toBe(2);
  });

  it("deletes only a collection Erome does not have", async () => {
    await openLibrary();
    await openCollection("Collection one");
    expect(
      await top()
        .getByRole("button", { name: /^Delete/ })
        .count(),
    ).toBe(0);
    await button(session.page, "Back to the Library").click();
    await openCollection("Evenings");
    await top()
      .getByRole("button", { name: /^Delete/ })
      .click();
    await expect.poll(async () => (await stored()).collections.length).toBe(2);
    await section("Collections").waitFor();
    await undo(session.page);
    await expect.poll(async () => (await stored()).collections.length).toBe(3);
  });
});

describe("a collection that stays on the phone", () => {
  it("says so, and goes to Erome only when the user sends it", async () => {
    const [mirror, own] = libraryOf().collections;
    const kept = { ...own, scope: "device" };
    await session.seed({ "bo:lib": { ...libraryOf(), collections: [mirror, kept] } });
    await openLibrary();
    await openCollection("Evenings");
    await top().getByText("Only on this phone").waitFor();
    await session.screenshot("collection-phone-390.png");
    const start = session.mock.requests.length;
    await top().getByRole("button", { name: "Send to Erome" }).click();
    await session.page.getByText("Everything is on Erome").waitFor();
    await top().getByText("Synced + backed up locally").waitFor();
    expect(await top().getByRole("button", { name: "Send to Erome" }).count()).toBe(0);
    const posts = session.mock.requests.slice(start).filter((line) => line.startsWith("POST"));
    expect(posts).toEqual(["POST /collections/create-from-album"]);
  });
});

describe("the backup sheet", () => {
  const openBackup = async () => {
    await openLibrary();
    await button(session.page, /^Backed up on this phone/).click();
    await sheet(session.page).waitFor();
  };

  it("exports a file that brings the library back, with Undo", async () => {
    const before = await stored();
    await openBackup();
    expect(await sheet(session.page).locator(".bo-counts dt").allTextContents()).toEqual([
      "3",
      "5",
      "1",
      "1",
    ]);
    await session.screenshot("backup-390.png");
    const [file] = await Promise.all([
      session.page.waitForEvent("download"),
      sheet(session.page)
        .getByRole("button", { name: /^Export a backup file/ })
        .click(),
    ]);
    const buffer = readFileSync(await file.path());
    const empty = { ...before, collections: [], albumMeta: {}, albumTags: {} };
    await session.seed({ "bo:lib": empty });
    await sheet(session.page)
      .getByLabel("Restore from a file")
      .setInputFiles({ name: "backup.json", mimeType: "application/json", buffer });
    await expect.poll(stored).toEqual(before);
    await undo(session.page);
    await expect.poll(stored).toEqual(empty);
  });

  it("leads to the add-on's own backup page", async () => {
    await openBackup();
    await sheet(session.page)
      .getByRole("button", { name: /^Snapshots and settings/ })
      .click();
    const urls = () =>
      session.rdp.evalInBackground<string[]>(
        dev.id,
        "browser.tabs.query({}).then((tabs) => tabs.map((tab) => tab.url ?? ''))",
      );
    await expect.poll(urls).toContain(extensionUrl(dev.id, "admin/index.html#backup"));
    await session.rdp.evalInBackground(
      dev.id,
      `browser.tabs.query({}).then((tabs) =>
        browser.tabs.remove(tabs.filter((tab) => tab.url?.includes("/admin/")).map((tab) => tab.id)))
        .then(() => true)`,
    );
  });
});

describe("the popup", () => {
  it("shows the counts, switches Hide and Dim, and fits its panel", async () => {
    await session.seed({
      "bo:rules": {
        rules: [{ id: "block:user:x", kind: "block", on: "user", user: "x", createdAt: 0 }],
      },
      "bo:queue": {
        albums: ids(1, 2).map((id) => ({ id, at: 1 })),
        profiles: [{ name: "creator-05", at: 1 }],
      },
    });
    const popup = await openExtensionPage(session, extensionUrl(dev.id, "popup/index.html"));
    await expect.poll(() => popup.locator("dt").allTextContents()).toEqual(["1", "3"]);
    await session.screenshot("popup-390.png");
    await popup.getByRole("button", { name: "Dim" }).click();
    await expect
      .poll(async () => (await session.stored<Settings>("bo:settings"))?.hiddenMode)
      .toBe("dim");
    await popup.getByText("Blocked albums are dimmed").waitFor();
    for (const name of ["Open Erome", "Rules", "Backup"]) {
      expect(await popup.getByRole("button", { name }).count()).toBe(1);
    }
    const width = await popup.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    expect(width).toBe(0);
  });

  it("is wired into both builds, which ask for nothing more", () => {
    const manifest = (target: "dev" | "release") =>
      JSON.parse(readFileSync(join(builtExtension(target).path, "manifest.json"), "utf8"));
    for (const target of ["dev", "release"] as const) {
      expect(manifest(target).browser_action.default_popup).toBe("popup/index.html");
    }
    for (const target of ["dev", "release"] as const) {
      const { icons, browser_action } = manifest(target);
      expect(browser_action.default_icon).toEqual({ 16: icons[16], 32: icons[32] });
      for (const size of [16, 32, 48, 96, 128]) {
        const file = readFileSync(join(builtExtension(target).path, icons[size]));
        // A PNG names its width and height at bytes 16 and 20.
        expect([file.readUInt32BE(16), file.readUInt32BE(20)]).toEqual([size, size]);
      }
    }
    expect(manifest("release").permissions).toEqual(["storage", "https://www.erome.com/*"]);
    expect(manifest("release")).not.toHaveProperty("optional_permissions");
    expect(manifest("release")).not.toHaveProperty("web_accessible_resources");
  });
});
