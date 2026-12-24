/** The reel playing Next Up in a real Firefox: what it plays, and what that leaves behind. */

import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { album } from "../mock/server.mjs";
import type { Queue, QueueHistory } from "../src/domain/schema";
import { VIEWPORT } from "./firefox";
import { button, counter, fullscreenSettled, playing, readReel, reel } from "./reel";
import { cards, launchShell, nav, overflow, sheet, sheetOverflow } from "./shell";
import type { ShellSession } from "./shell";

const QUEUED_AT = 1_700_000_000_000;
/** The reel's own slide between two clips. */
const SETTLE_MS = 700;

let session: ShellSession;

const path = () => new URL(session.page.url()).pathname;
const press = (key: string) => session.page.keyboard.press(key);
const settle = () => session.page.waitForTimeout(SETTLE_MS);
const ids = (...indexes: number[]) => indexes.map((index) => album(index).id);
const queued = async () =>
  ((await session.stored<Queue>("bo:queue")) as Queue).albums.map((row) => row.id);
const history = async () =>
  Object.fromEntries(
    ((await session.stored<QueueHistory>("bo:queueHistory"))?.entries ?? []).map(
      ({ row, outcome }) => ["id" in row ? row.id : row.name, outcome],
    ),
  );
const seedQueue = async (indexes: number[], extra: Record<string, unknown> = {}) => {
  const shards = await session.rdp.evalInBackground<string[]>(
    "block-ome-dev@block-ome.invalid",
    'browser.storage.local.get(null).then((all) => Object.keys(all).filter((key) => key.startsWith("bo:hist:")))',
  );
  await session.seed({
    ...Object.fromEntries(shards.map((key) => [key, {}])),
    "bo:queue": {
      albums: indexes.map((index) => ({ id: album(index).id, at: QUEUED_AT })),
      profiles: [],
    },
    "bo:queueHistory": { entries: [] },
    "bo:rules": { rules: [] },
    ...extra,
  });
};
const playQueue = async () => {
  await session.open("/search?q=nothing");
  await nav(session.page, "Next Up").click();
  await sheet(session.page).getByRole("button", { name: "Play Next Up" }).click();
  await reel(session.page).locator(".bo-rail").waitFor();
  await fullscreenSettled(session.page);
};
const goOn = () => reel(session.page).locator(".bo-clip-line").click();

beforeAll(async () => {
  session = await launchShell();
});

beforeEach(() => seedQueue([2, 3, 5]));

afterAll(async () => {
  await session?.close();
  expect(session.errors).toEqual([]);
});

describe("an album that is good, but not for now", () => {
  const strip = () => sheet(session.page).getByRole("region", { name: "This album" });
  const openNextUp = async () => {
    await button(session.page, /^Next Up/).click();
    await strip().waitFor();
  };
  const closeSheet = async () => {
    await button(session.page, "Close").last().click();
    await sheet(session.page).waitFor({ state: "detached" });
  };
  const arrive = async (index: number) => {
    await expect.poll(path).toBe(`/a/${album(index).id}`);
    await reel(session.page).locator(".bo-rail").waitFor();
    await settle();
  };

  it("goes back on Next Up in one tap, stays there while the reel moves, and plays again", async () => {
    await playQueue();
    await expect.poll(queued).toEqual(ids(3, 5));
    await openNextUp();
    await button(session.page, "Add this album to Next Up").click();
    await expect.poll(queued).toEqual(ids(3, 5, 2));
    await strip().getByText("Waiting in Next Up").waitFor();
    await closeSheet();
    await goOn();
    await arrive(3);
    await expect.poll(queued).toEqual(ids(5, 2));
    // Back up to the album and down again, both along the trail.
    await press("ArrowUp");
    await arrive(2);
    expect(await queued()).toEqual(ids(5, 2));
    await goOn();
    await arrive(3);
    expect(await queued()).toEqual(ids(5, 2));
    await goOn();
    await arrive(5);
    await goOn();
    await arrive(2);
    await expect.poll(queued).toEqual([]);
  });

  it("is stamped anew where it was opened after it was queued", async () => {
    await session.open(`/a/${album(2).id}`);
    await reel(session.page).locator(".bo-rail").waitFor();
    await openNextUp();
    for (const width of [360, 390]) {
      await session.page.setViewportSize({ width, height: VIEWPORT.height });
      await settle();
      expect(await sheetOverflow(session.page)).toBe(0);
      expect(await overflow(session.page)).toBe(0);
      await session.screenshot(`ux-next-up-keep-${width}.png`);
    }
    await button(session.page, "Keep this album for later").click();
    await strip().getByText("Waiting in Next Up").waitFor();
    await session.screenshot("ux-next-up-current-390.png");
    const rows = ((await session.stored<Queue>("bo:queue")) as Queue).albums;
    expect(rows.map((row) => row.id)).toEqual(ids(3, 5, 2));
    expect(rows.at(-1)?.at).toBeGreaterThan(QUEUED_AT);
  });
});

describe("playing Next Up", () => {
  it("goes fullscreen, hides the nav, and takes each album off as it starts", async () => {
    await playQueue();
    expect(path()).toBe(`/a/${album(2).id}`);
    await expect.poll(() => playing(session.page)).toHaveLength(1);
    expect(await session.page.getByRole("navigation", { name: "Main" }).count()).toBe(0);
    await expect
      .poll(() => session.page.evaluate(() => document.fullscreenElement?.localName))
      .toBe("html");
    await expect.poll(queued).toEqual(ids(3, 5));
    await goOn();
    await expect.poll(path).toBe(`/a/${album(3).id}`);
    await expect.poll(queued).toEqual(ids(5));
    await button(session.page, "Leave the reel").click();
    await reel(session.page).waitFor({ state: "detached" });
    expect(path()).toBe("/search");
    expect(await nav(session.page, "Next Up").getAttribute("aria-label")).toBe(
      "Next Up, 1 waiting",
    );
  });

  it("calls an album left in its first seconds skipped, one watched for 8 s played", async () => {
    await playQueue();
    await expect.poll(history).toEqual({ [album(2).id]: "skipped" });
    await goOn();
    await expect.poll(path).toBe(`/a/${album(3).id}`);
    await expect.poll(() => playing(session.page)).toHaveLength(1);
    await expect.poll(history).toEqual({ [album(2).id]: "skipped", [album(3).id]: "skipped" });
    await press("ArrowRight");
    await expect.poll(async () => (await readReel(session.page)).clips[0]?.at).toBeGreaterThan(8);
    await expect.poll(history).toEqual({ [album(2).id]: "skipped", [album(3).id]: "played" });
  });

  it("calls an album played once its second clip is reached", async () => {
    await playQueue();
    await expect.poll(() => playing(session.page)).toHaveLength(1);
    await press("ArrowDown");
    await expect.poll(() => counter(session.page)).toBe("2/3");
    await expect.poll(history).toEqual({ [album(2).id]: "played" });
  });

  it("passes over blocked albums, keeps them queued, and says so at the end", async () => {
    const blocked = album(3);
    await seedQueue([2, 3], {
      "bo:rules": {
        rules: [
          {
            id: `block:album:${blocked.id}`,
            kind: "block",
            on: "album",
            albumId: blocked.id,
            title: "",
            createdAt: 0,
          },
        ],
      },
    });
    await playQueue();
    await expect.poll(queued).toEqual([blocked.id]);
    for (let slide = 0; slide < 3; slide += 1) {
      await press("ArrowDown");
      await settle();
    }
    await session.page.getByText("That was all of it").waitFor();
    await button(session.page, "Next Up passed over 1").click();
    await sheet(session.page).getByText("Blocked: This album").waitFor();
    expect(await queued()).toEqual([blocked.id]);

    // Now it may play: the end card offers it, and does not start it by itself.
    await session.seed({ "bo:rules": { rules: [] } });
    await sheet(session.page)
      .getByRole("button", { name: /^Close Next Up/ })
      .last()
      .click();
    await sheet(session.page).waitFor({ state: "detached" });
    await settle();
    expect(path()).toBe(`/a/${album(2).id}`);
    await button(session.page, "Play the next album").click();
    await expect.poll(path).toBe(`/a/${blocked.id}`);
    await expect.poll(queued).toEqual([]);
  });

  it("steps past an album Erome has removed, and an album that did not load stays", async () => {
    session.mock.removeAlbum(album(6).id);
    await seedQueue([6, 7]);
    await session.open("/search?q=nothing");
    await nav(session.page, "Next Up").click();
    await sheet(session.page).getByRole("button", { name: "Play Next Up" }).click();
    await session.page.getByText("This album is gone").waitFor();
    await fullscreenSettled(session.page);
    await expect.poll(history).toEqual({ [album(6).id]: "removed" });
    session.mock.failNext("/a/", "419");
    await button(session.page, "Next album").click();
    await session.page.getByText("This album did not load").waitFor();
    expect(await queued()).toEqual(ids(7));
    await button(session.page, "Try again").click();
    await reel(session.page).locator(".bo-rail").waitFor();
    await expect.poll(queued).toEqual([]);
  });
});

describe("scrolling back up", () => {
  it("returns to each album played before, at its clip, and then goes on where it was", async () => {
    await playQueue();
    await expect.poll(() => playing(session.page)).toHaveLength(1);
    await press("ArrowDown");
    await expect.poll(() => counter(session.page)).toBe("2/3");
    await settle();
    await goOn();
    await expect.poll(path).toBe(`/a/${album(3).id}`);
    await expect.poll(queued).toEqual(ids(5));
    await expect.poll(() => counter(session.page)).toBe("1/1");
    await goOn();
    await expect.poll(path).toBe(`/a/${album(5).id}`);
    await expect.poll(queued).toEqual([]);
    const requests = session.mock.requests.length;

    await press("ArrowUp");
    await expect.poll(path).toBe(`/a/${album(3).id}`);
    await expect.poll(() => playing(session.page)).toHaveLength(1);
    await settle();
    await press("ArrowUp");
    await expect.poll(path).toBe(`/a/${album(2).id}`);
    await expect.poll(() => counter(session.page)).toBe("2/3");
    await expect.poll(() => playing(session.page)).toHaveLength(1);
    await settle();
    await press("ArrowUp");
    await expect.poll(() => counter(session.page)).toBe("1/3");
    await settle();
    await press("ArrowUp");
    await settle();
    expect([path(), await counter(session.page)]).toEqual([`/a/${album(2).id}`, "1/3"]);

    await goOn();
    await expect.poll(path).toBe(`/a/${album(3).id}`);
    await goOn();
    await expect.poll(path).toBe(`/a/${album(5).id}`);
    const pages = session.mock.requests.slice(requests).filter((line) => line.includes("/a/"));
    expect(pages).toEqual([]);
    expect(await queued()).toEqual([]);
    expect(await history()).toMatchObject({ [album(2).id]: "played" });
  });

  it("follows a finger down the screen, back to the album before", async () => {
    await playQueue();
    await goOn();
    await expect.poll(path).toBe(`/a/${album(3).id}`);
    await expect.poll(() => playing(session.page)).toHaveLength(1);
    await session.touch("down", { x: 195, y: 250 });
    for (let y = 290; y <= 690; y += 40) await session.touch("move", { x: 195, y });
    await session.touch("up", { x: 195, y: 690 });
    await expect.poll(path).toBe(`/a/${album(2).id}`);
    await expect.poll(() => counter(session.page)).toBe("1/3");
    await expect.poll(() => playing(session.page)).toHaveLength(1);
    await button(session.page, "Leave the reel").click();
    await reel(session.page).waitFor({ state: "detached" });
    expect(path()).toBe("/search");
  });
});

describe("a reel opened from a list", () => {
  it("follows the list and leaves Next Up alone", async () => {
    await session.open("/explore");
    await cards(session.page).first().locator(".bo-card-media").click();
    await reel(session.page).locator(".bo-rail").waitFor();
    await fullscreenSettled(session.page);
    await goOn();
    await expect.poll(path).toBe(`/a/${album(2).id}`);
    await expect.poll(() => playing(session.page)).toHaveLength(1);
    expect(await queued()).toEqual(ids(2, 3, 5));
    expect(await history()).toEqual({});
  });

  it("goes on into Next Up from an album's own page, in the same document", async () => {
    await session.open(`/a/${album(9).id}`);
    await reel(session.page).locator(".bo-rail").waitFor();
    await session.page.evaluate(() => (document.documentElement.dataset.sameDocument = "yes"));
    await goOn();
    await expect.poll(path).toBe(`/a/${album(2).id}`);
    await expect.poll(queued).toEqual(ids(3, 5));
    expect(await session.page.evaluate(() => document.documentElement.dataset.sameDocument)).toBe(
      "yes",
    );
    const start = session.mock.requests.length;
    await expect.poll(() => playing(session.page)).toHaveLength(1);
    await press("ArrowUp");
    await expect.poll(path).toBe(`/a/${album(9).id}`);
    await expect.poll(() => playing(session.page)).toHaveLength(1);
    await goOn();
    await expect.poll(path).toBe(`/a/${album(2).id}`);
    expect(session.mock.requests.slice(start).filter((line) => line.includes("/a/"))).toEqual([]);
    // Playwright's own reload adds a history entry; the browser's does not.
    await Promise.all([
      session.page.waitForEvent("load"),
      session.page.evaluate(() => location.reload()),
    ]);
    await reel(session.page).locator(".bo-rail").waitFor();
    expect(path()).toBe(`/a/${album(2).id}`);
  });
});
