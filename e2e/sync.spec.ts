/** Sync with Erome in a real Firefox: a full run across pages, the wait page, and what it brings. */

import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { album } from "../mock/server.mjs";
import { censoredLabel } from "../src/dev/censor";
import { findCollection } from "../src/domain/collection-sync";
import type { Library, Queue } from "../src/domain/schema";
import { EMPTY_SYNC } from "../src/domain/sync";
import type { SyncState } from "../src/domain/sync";
import { VIEWPORT } from "./firefox";
import { button, fullscreenSettled, reel } from "./reel";
import { launchShell, nav, sheet, sheetOverflow, snackbar, undo } from "./shell";
import type { ShellSession } from "./shell";

const DESKTOP = { width: 1440, height: 900 };
/** Longer than a sheet takes to slide in. */
const SHEET_MOTION_MS = 500;
const DAY_MS = 24 * 60 * 60_000;
/** A whole sync is some ten requests, three seconds apart. */
const SYNC_TIMEOUT = { timeout: 60_000 };

let session: ShellSession;

const ids = (...indexes: number[]) => indexes.map((index) => album(index).id);
const library = async () => (await session.stored<Library>("bo:lib")) as Library;
const sync = async () => (await session.stored<SyncState>("bo:sync")) as SyncState;
const mirror = async (id: string) => findCollection(await library(), id);
const asked = (from: number) =>
  session.mock.requests.slice(from).filter((line) => !line.includes("/thumb/"));
const top = () => session.page.locator(".bo-layer:not([hidden]) > .bo-page").last();
const press = (name: string | RegExp) => sheet(session.page).getByRole("button", { name }).click();
const status = () => sheet(session.page).getByRole("status").textContent();
const said = (text: string) => session.page.getByText(text).waitFor(SYNC_TIMEOUT);

const openLibrary = async () => {
  await session.open("/explore");
  await nav(session.page, "Library").click();
  await session.page.getByRole("heading", { name: "Library" }).waitFor();
};
const openSync = async () => {
  await openLibrary();
  await button(session.page, /^Backed up on this phone/).click();
  await sheet(session.page).waitFor();
};
/** The same view on a phone and on a desktop screen. */
const screenshots = async (name: string) => {
  await session.page.waitForTimeout(SHEET_MOTION_MS);
  await session.screenshot(`${name}-390.png`);
  await session.page.setViewportSize(DESKTOP);
  await session.screenshot(`${name}-1440.png`);
  await session.page.setViewportSize(VIEWPORT);
};
/** An account that was synced a while ago and knows all of this. */
const synced = (rest: Partial<SyncState> = {}): SyncState => ({
  ...EMPTY_SYNC,
  account: "creator-00",
  fullAt: Date.now(),
  refreshAt: Date.now(),
  ...rest,
});

beforeAll(async () => {
  session = await launchShell();
});

beforeEach(async () => {
  const { mock } = session;
  const { collections, saves, likes, reposts, follows } = mock.account;
  mock.setGuest(false);
  mock.setAccount("creator-00");
  const held = [ids(1, 2, 3), ids(5), []];
  collections.forEach(({ albums }, at) => {
    albums.clear();
    for (const id of held[at] ?? []) albums.add(id);
  });
  saves.clear();
  saves.add(ids(8)[0] ?? "");
  likes.clear();
  for (const id of ids(21, 22, 23, 24)) likes.add(id);
  reposts.clear();
  for (const id of ids(31, 32)) reposts.add(id);
  follows.clear();
  follows.add(1_000_004);
  // Leaves the page first, so that no sync of the last test is still being driven.
  await session.page.goto("about:blank");
  await session.seed({
    "bo:lib": {},
    "bo:sync": EMPTY_SYNC,
    "bo:erome": { collections: [], saved: {}, readAt: 0 },
    "bo:queue": { albums: [], profiles: [] },
    "bo:settings": {},
  });
});

afterAll(async () => {
  await session?.close();
  expect(session.errors).toEqual([]);
});

describe("a full sync", () => {
  it("goes on by itself on the next page, and fills the Library with the account", async () => {
    const phone = { id: "own", name: "Evenings", albums: ids(6), createdAt: 1, scope: "device" };
    await session.seed({ "bo:lib": { collections: [phone], liked: [], reposted: [] } });
    await openSync();
    await screenshots("sync-start");
    expect(await sheetOverflow(session.page)).toBe(0);
    await press("Sync with Erome");
    await expect.poll(status).toBe("Collection 2 of 3");
    await screenshots("sync-running");
    const start = session.mock.requests.length;

    await openLibrary();
    await session.page.getByText("Syncing with Erome: Collection 3 of 3").waitFor();
    await said("Synced with Erome: 11 added");
    expect(asked(start)).not.toContain("GET /user/collections");
    expect(asked(start).filter((line) => line.startsWith("POST"))).toEqual([]);
    expect(await library()).toMatchObject({
      liked: ids(21, 22, 23, 24),
      reposted: ids(31, 32),
      saved: expect.arrayContaining(ids(1, 2, 3, 5, 8)),
      starredCreators: ["creator-04"],
    });
    expect((await mirror("own"))?.scope).toBe("device");
    expect((await mirror("c101"))?.albums).toEqual(ids(1, 2, 3));
    await session.page.getByText("Synced with Erome just now").waitFor();
    await snackbar(session.page).waitFor({ state: "detached" });
    await screenshots("library-synced");
    await session.page
      .getByRole("region", { name: "Saved, liked and reposted" })
      .scrollIntoViewIfNeeded();
    await screenshots("library-reactions");
    await button(session.page, /^Backed up on this phone/).click();
    await sheet(session.page).getByText("Synced just now: 11 added.").waitFor();
    await screenshots("sync-done");
  });

  it("stops and goes on when the user says so", async () => {
    await openSync();
    await press("Sync with Erome");
    await expect.poll(status).toBe("Collection 1 of 3");
    await press("Stop");
    await sheet(session.page)
      .getByText(/^Stopped at: Collection \d of 3\.$/)
      .waitFor();
    await openSync();
    const start = session.mock.requests.length;
    await session.page.waitForTimeout(4000);
    expect(asked(start)).toEqual([]);
    await press("Continue");
    await said("Synced with Erome:");
  });

  it("stops at the wait page, keeps its place, and asks nothing before the pause is over", async () => {
    session.mock.failNext("/c/c102", "interstitial");
    await openSync();
    await press("Sync with Erome");
    await said("Sync stopped. Erome asked for a short pause.");
    await sheet(session.page)
      .getByText("Erome asked for a short pause. You can go on after")
      .waitFor();
    await screenshots("sync-paused");
    const start = session.mock.requests.length;
    await press("Continue");
    await said("Sync stopped. Erome asked for a short pause.");
    await openSync();
    await sheet(session.page).getByRole("button", { name: "Continue" }).waitFor();
    expect(asked(start)).toEqual(["GET /explore"]);

    await session.seed({ "bo:sync": { ...(await sync()), pausedUntil: 0 } });
    await press("Continue");
    await said("Synced with Erome:");
    expect(asked(start)[1]).toBe("GET /c/c102");
    expect((await mirror("c102"))?.albums).toEqual(ids(5));
  });

  it("asks a guest to log in, and refuses another account, with nothing changed", async () => {
    session.mock.setGuest(true);
    await openSync();
    let start = session.mock.requests.length;
    await press("Sync with Erome");
    await said("Log in on Erome first.");
    expect(asked(start)).toEqual([]);

    session.mock.setGuest(false);
    session.mock.setAccount("creator-07");
    await session.seed({ "bo:lib": { liked: ids(9), reposted: [] }, "bo:sync": synced() });
    await openSync();
    start = session.mock.requests.length;
    await press("Sync with Erome");
    await said("This library belongs to another Erome account.");
    expect(asked(start)).toEqual([]);
    expect((await library()).liked).toEqual(ids(9));
  });

  it("takes out what Erome says is gone from a collection, with Undo", async () => {
    const one = { id: "erome-c101", eromeId: "c101", name: "Collection one", createdAt: 1 };
    await session.seed({
      "bo:lib": { collections: [{ ...one, albums: ids(1, 2, 3, 4) }], liked: [], reposted: [] },
      "bo:sync": synced(),
    });
    await openSync();
    await press("Sync with Erome");
    await said("Synced with Erome: 8 added, 1 taken out");
    expect((await mirror("c101"))?.albums).toEqual(ids(1, 2, 3));
    await undo(session.page);
    await expect.poll(async () => (await mirror("c101"))?.pending).toEqual(ids(4));
    await sheet(session.page).getByRole("button", { name: "Send 1 change" }).waitFor();
  });
});

describe("the daily refresh", () => {
  const due = () => synced({ refreshAt: Date.now() - DAY_MS });

  it("looks for what is new as the Library opens, and says nothing", async () => {
    await session.seed({ "bo:sync": due() });
    await openLibrary();
    await expect
      .poll(async () => (await library()).liked, SYNC_TIMEOUT)
      .toEqual(ids(21, 22, 23, 24));
    await expect.poll(async () => (await sync()).run, SYNC_TIMEOUT).toBeNull();
    expect(await snackbar(session.page).count()).toBe(0);
    const start = session.mock.requests.length;
    await openLibrary();
    await session.page.waitForTimeout(1000);
    expect(asked(start)).toEqual(["GET /explore"]);
  });

  it("does nothing for a guest, or once it is switched off", async () => {
    await session.seed({ "bo:sync": due() });
    session.mock.setGuest(true);
    let start = session.mock.requests.length;
    await openLibrary();
    await session.page.waitForTimeout(1000);
    expect(asked(start)).toEqual(["GET /explore"]);
    expect(await snackbar(session.page).count()).toBe(0);

    await button(session.page, /^Backed up on this phone/).click();
    const daily = sheet(session.page).getByRole("switch", { name: "Look for changes every day" });
    await daily.click();
    await expect.poll(() => daily.getAttribute("aria-checked")).toBe("false");
    session.mock.setGuest(false);
    start = session.mock.requests.length;
    await openLibrary();
    await session.page.waitForTimeout(1000);
    expect(asked(start)).toEqual(["GET /explore"]);
  });
});

describe("the Liked and Reposted shelves", () => {
  const metaOf = (index: number) => {
    const { id, title, user, videos, images } = album(index);
    const cover = `${session.mock.origin}/thumb/${id}.svg`;
    return [id, { title, creator: user, videos, images, cover }];
  };
  beforeEach(async () => {
    await session.seed({
      "bo:lib": {
        liked: ids(21, 22, 23),
        reposted: ids(31),
        albumMeta: Object.fromEntries([21, 22, 23, 31].map(metaOf)),
      },
      "bo:sync": synced(),
    });
    await openLibrary();
  });
  const openShelf = (name: string) =>
    session.page.locator(".bo-collection > button", { hasText: name }).click();

  it("open as grids, the latest first, which play in order", async () => {
    await openShelf("Liked");
    await session.page.getByRole("heading", { name: "Liked", exact: true }).waitFor();
    const titles = top()
      .locator(".bo-card")
      .getByRole("button", { name: /^Play Album/ });
    const names = await titles.evaluateAll((all) =>
      all.map((one) => one.getAttribute("aria-label")),
    );
    const expected = ids(23, 22, 21).map((id) => censoredLabel("album", id));
    expect(names.map((name) => expected.findIndex((title) => name?.includes(title)))).toEqual([
      0, 1, 2,
    ]);
    await screenshots("shelf-liked");
    await top().getByRole("button", { name: "Play all" }).click();
    await reel(session.page).locator(".bo-rail").waitFor();
    await fullscreenSettled(session.page);
    expect(new URL(session.page.url()).pathname).toBe(`/a/${ids(23)[0]}`);
    await reel(session.page).locator(".bo-clip-line").click();
    await expect.poll(() => new URL(session.page.url()).pathname).toBe(`/a/${ids(22)[0]}`);
    await session.page.goBack();
    await reel(session.page).waitFor({ state: "detached" });
    await button(session.page, "Back to the Library").click();
    await openShelf("Reposted");
    await session.page.getByRole("heading", { name: "Reposted", exact: true }).waitFor();
    expect(await top().locator(".bo-card").count()).toBe(1);
    await screenshots("shelf-reposted");
  });

  it("shuffle into Next Up", async () => {
    await button(session.page, "Shuffle Liked into Next Up").click();
    await expect
      .poll(async () =>
        (await session.stored<Queue>("bo:queue"))?.albums.map(({ id }) => id).sort(),
      )
      .toEqual(ids(21, 22, 23));
  });
});

describe("stars on a synced account", () => {
  const FOLLOWED = 1_000_004;

  it("stay private from before the sync until sent, and follow suit from then on", async () => {
    session.mock.account.follows.clear();
    const starredCreators = ["creator-04", "creator-05"];
    await session.seed({
      "bo:lib": { starredCreators, liked: [], reposted: [] },
      "bo:sync": synced(),
    });
    await openLibrary();
    const creators = session.page.getByRole("region", { name: "Creators" });
    await creators.getByText("2 stars only on this phone").waitFor();
    await creators.scrollIntoViewIfNeeded();
    await screenshots("library-private-stars");
    await creators.getByRole("button", { name: "Follow 2 on Erome" }).click();
    await session.page.getByText("Everything is on Erome").waitFor();
    expect(session.mock.account.follows).toEqual(new Set([FOLLOWED, FOLLOWED + 1]));

    await creators
      .getByRole("button", { name: /^Unstar/ })
      .first()
      .click();
    await session.page.getByText("Star removed here and on Erome").waitFor();
    expect(session.mock.account.follows).toEqual(new Set([FOLLOWED + 1]));
    await undo(session.page);
    await expect.poll(() => session.mock.account.follows.has(FOLLOWED)).toBe(true);

    await session.open("/creator-06");
    await button(session.page, /^Star creator/).click();
    await button(session.page, /^Following/).waitFor();
    expect(session.mock.account.follows.has(FOLLOWED + 2)).toBe(true);
  });

  it("follow what the user did on Erome's own page once they see it again", async () => {
    await session.seed({ "bo:lib": { liked: [], reposted: [] }, "bo:sync": synced() });
    await session.open("/creator-04");
    await button(session.page, /^Starred/).waitFor();
    session.mock.account.follows.clear();
    await session.page.reload();
    await button(session.page, /^Star creator/).waitFor();
    expect((await library()).starredCreators).toEqual([]);
  });
});
