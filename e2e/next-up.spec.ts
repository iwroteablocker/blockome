/** Next Up in a real Firefox: albums, profiles, history, Skip opened, and both ways to import. */

import { readFileSync } from "node:fs";
import type { Locator } from "playwright-core";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { album } from "../mock/server.mjs";
import { censoredLabel } from "../src/dev/censor";
import type { AlbumMeta, Queue, QueueHistory, Settings } from "../src/domain/schema";
import { shardKey } from "../src/domain/schema";
import { builtExtension } from "./firefox";
import {
  cards,
  launchShell,
  nav,
  overflow,
  resourceOrigins,
  sheet,
  sheetOverflow,
  undo,
} from "./shell";
import type { ShellSession } from "./shell";

const dev = builtExtension("dev");
const SHARE_ALL_TABS = readFileSync(
  new URL("../src/domain/testdata/share-all-tabs.txt", import.meta.url),
  "utf8",
);
const QUEUED_AT = 1_700_000_000_000;

let session: ShellSession;

const metaOf = (index: number): AlbumMeta => {
  const { id, title, user, videos, images } = album(index);
  const cover = `${session.mock.origin}/thumb/${id}.svg`;
  return { title, creator: user, videos, images, cover };
};
const name = (index: number) => censoredLabel("album", album(index).id);
const queue = async () => (await session.stored<Queue>("bo:queue")) as Queue;
const queued = async () => (await queue()).albums.map((row) => row.id);
const history = async () =>
  ((await session.stored<QueueHistory>("bo:queueHistory"))?.entries ?? []).map(
    ({ row, outcome }) => ["id" in row ? row.id : row.name, outcome],
  );
const ids = (...indexes: number[]) => indexes.map((index) => album(index).id);

/** Fills Next Up with mock albums and profiles, as if queued long ago. */
const seedQueue = (albums: number[], profiles: string[] = []) =>
  session.seed({
    "bo:queue": {
      albums: albums.map((index) => ({
        id: album(index).id,
        at: QUEUED_AT,
        meta: metaOf(index),
      })),
      profiles: profiles.map((profile) => ({ name: profile, at: QUEUED_AT })),
    },
    "bo:queueHistory": { entries: [] },
    "bo:settings": {},
    "bo:rules": { rules: [] },
  });
const openSheet = async () => {
  await session.open("/explore");
  await nav(session.page, "Next Up").click();
  await sheet(session.page).waitFor();
};
const tab = (label: string) =>
  sheet(session.page)
    .getByRole("group", { name: "Next Up list" })
    .getByRole("button", { name: new RegExp(`^${label}`) });
const inSheet = (label: string | RegExp): Locator =>
  sheet(session.page).getByRole("button", { name: label });

beforeAll(async () => {
  session = await launchShell();
});

beforeEach(() => seedQueue([1, 2, 3], ["creator-05", "creator-06"]));

afterAll(async () => {
  await session?.close();
  expect(session.errors).toEqual([]);
});

describe("albums", () => {
  it("shows 80 by 60 pictures with their count, and the total on the nav", async () => {
    await openSheet();
    expect(await nav(session.page, "Next Up").getAttribute("aria-label")).toBe(
      "Next Up, 5 waiting",
    );
    const thumb = sheet(session.page).locator(".bo-thumb.is-wide").first();
    expect(await thumb.boundingBox()).toMatchObject({ width: 80, height: 60 });
    expect(await thumb.locator("small").textContent()).toBe("2 clips");
    // Rows below the first also carry the move-to-top button, and still show their details whole.
    const clipped = await sheet(session.page)
      .locator(".bo-queue .bo-row-text > small")
      .evaluateAll((lines) =>
        lines.filter((line) => line.scrollWidth > line.clientWidth).map((line) => line.textContent),
      );
    expect(clipped).toEqual([]);
    expect(await sheet(session.page).locator(".bo-queue li").count()).toBe(3);
    expect(await sheetOverflow(session.page)).toBe(0);
    expect(await overflow(session.page)).toBe(0);
    expect(await resourceOrigins(session.page)).toEqual([session.mock.origin]);
    await session.screenshot("next-up-albums-390.png");
  });

  it("reorders by drag, by key and to the top, and undoes", async () => {
    await openSheet();
    // The rows hold still only once the sheet has slid up.
    await sheet(session.page).evaluate((panel) =>
      Promise.all(panel.getAnimations().map((animation) => animation.finished)),
    );
    const grip = await inSheet(`Reorder ${name(1)}`).boundingBox();
    if (!grip) throw new Error("no grip");
    const [x, y] = [grip.x + grip.width / 2, grip.y + grip.height / 2];
    await session.page.mouse.move(x, y);
    await session.page.mouse.down();
    await session.page.mouse.move(x, y + 90, { steps: 6 });
    await session.page.mouse.up();
    await expect.poll(queued).toEqual(ids(2, 1, 3));
    await undo(session.page);
    await expect.poll(queued).toEqual(ids(1, 2, 3));
    await inSheet(`Move ${name(3)} to the top`).click();
    await expect.poll(queued).toEqual(ids(3, 1, 2));
    await inSheet(`Reorder ${name(3)}`).press("ArrowDown");
    await expect.poll(queued).toEqual(ids(1, 3, 2));
  });

  it("removes a row into the history, and Undo brings it back to its place", async () => {
    await openSheet();
    await inSheet(`Remove ${name(2)}`).click();
    await expect.poll(queued).toEqual(ids(1, 3));
    expect(await history()).toEqual([[album(2).id, "removed"]]);
    await undo(session.page);
    await expect.poll(queued).toEqual(ids(1, 2, 3));
    expect(await history()).toEqual([]);
  });

  it("marks what a rule blocks and what was opened, and passes both over", async () => {
    const opened = album(1).id;
    await session.seed({
      [shardKey(opened)]: { [opened]: [2, QUEUED_AT + 1] },
      "bo:rules": {
        rules: [
          {
            id: `block:user:${album(2).user}`,
            kind: "block",
            on: "user",
            user: album(2).user,
            createdAt: 0,
          },
        ],
      },
    });
    await openSheet();
    const skipped = sheet(session.page).locator(".is-skipped .bo-row-text > small");
    expect(await skipped.allTextContents()).toEqual([
      "Opened already",
      `Blocked: @${censoredLabel("creator", album(2).user)}`,
    ]);
    await session.screenshot("next-up-skipped-390.png");
    await inSheet("Skip opened").click();
    await expect
      .poll(async () => (await session.stored<Settings>("bo:settings"))?.nextUp.skipOpened)
      .toBe(false);
    await expect.poll(() => skipped.count()).toBe(1);
    await session.page.reload();
    await nav(session.page, "Next Up").click();
    expect(await inSheet("Skip opened").getAttribute("aria-pressed")).toBe("false");
    await inSheet("Skip opened").click();
    await expect.poll(() => skipped.count()).toBe(2);
    await inSheet("Play Next Up").click();
    await expect.poll(() => new URL(session.page.url()).pathname).toBe(`/a/${album(3).id}`);
    await session.seed({ [shardKey(opened)]: {} });
  });

  it("fills in an imported link once a list shows the album", async () => {
    await session.seed({
      "bo:queue": { albums: [{ id: album(5).id, at: QUEUED_AT }], profiles: [] },
    });
    await openSheet();
    await expect
      .poll(async () => (await queue()).albums[0]?.meta)
      .toMatchObject({ title: album(5).title, creator: album(5).user });
  });
});

describe("profiles", () => {
  it("opens a queued profile, takes it off the list, and offers Undo on its page", async () => {
    await openSheet();
    await tab("Profiles").click();
    await session.screenshot("next-up-profiles-390.png");
    await inSheet(`Open ${censoredLabel("creator", "creator-05")}`).click();
    await session.page.waitForURL("**/creator-05?t=posts");
    const profiles = async () => (await queue()).profiles.map((row) => row.name);
    await expect.poll(profiles).toEqual(["creator-06"]);
    expect(await history()).toEqual([["creator-05", "played"]]);
    await session.page.getByText("1 more in Next Up").waitFor();
    await undo(session.page);
    await expect.poll(profiles).toEqual(["creator-05", "creator-06"]);
    expect(await history()).toEqual([]);
    await session.page.reload();
    await cards(session.page).first().waitFor();
    expect(await profiles()).toEqual(["creator-05", "creator-06"]);
  });

  it("steps from one queued profile to the next", async () => {
    await openSheet();
    await tab("Profiles").click();
    await inSheet("Open the next profile").click();
    await session.page.waitForURL("**/creator-05?t=posts");
    await session.page.getByRole("button", { name: /1 more in Next Up/ }).click();
    await session.page.waitForURL("**/creator-06?t=posts");
    await expect.poll(async () => (await queue()).profiles).toEqual([]);
    expect(await session.page.locator(".bo-step-strip").count()).toBe(0);
  });
});

describe("history", () => {
  const entry = (index: number, outcome: string, at: number) => ({
    list: "albums",
    outcome,
    at,
    row: { id: album(index).id, at: QUEUED_AT, meta: metaOf(index) },
  });

  it("filters by how a row left, and Re-queue beats Skip opened", async () => {
    const now = Date.now();
    const opened = album(6).id;
    await session.seed({
      "bo:queue": { albums: [], profiles: [] },
      "bo:queueHistory": {
        entries: [
          entry(5, "played", now - 60_000),
          entry(6, "skipped", now - 120_000),
          entry(7, "removed", now - 7_200_000),
        ],
      },
      [shardKey(opened)]: { [opened]: [2, now - 120_000] },
    });
    await openSheet();
    await tab("History").click();
    const rows = sheet(session.page).locator(".bo-history-row");
    expect(await rows.locator(".bo-outcome").allTextContents()).toEqual([
      "Played 1 min ago",
      "Skipped 2 min ago",
      "Removed 2 h ago",
    ]);
    await session.screenshot("next-up-history-390.png");
    for (const [filter, count] of [
      ["Played", 1],
      ["Skipped", 1],
      ["Removed", 1],
      ["All", 3],
    ] as const) {
      await sheet(session.page).getByRole("button", { name: filter, exact: true }).click();
      await expect.poll(() => rows.count()).toBe(count);
    }
    await inSheet(`Re-queue ${name(6)}`).click();
    await expect.poll(queued).toEqual([opened]);
    await tab("Albums").click();
    expect(await sheet(session.page).locator(".is-skipped").count()).toBe(0);
    await inSheet("Play Next Up").click();
    await expect.poll(() => new URL(session.page.url()).pathname).toBe(`/a/${opened}`);
  });

  it("clears, with Undo", async () => {
    await session.seed({ "bo:queueHistory": { entries: [entry(5, "played", Date.now())] } });
    await openSheet();
    await tab("History").click();
    await inSheet("Clear the history").click();
    await expect.poll(history).toEqual([]);
    await undo(session.page);
    await expect.poll(history).toEqual([[album(5).id, "played"]]);
  });
});

describe("import", () => {
  const counts = async () =>
    (await sheet(session.page).locator(".bo-counts dt").allTextContents()).map(Number);

  it("counts a 150-link paste before adding it, and one Undo takes it all back", async () => {
    await seedQueue([]);
    await openSheet();
    await inSheet("Import open tabs").click();
    expect(await inSheet("Nothing to add").isDisabled()).toBe(true);
    await sheet(session.page).getByRole("textbox", { name: "Paste links" }).fill(SHARE_ALL_TABS);
    await expect.poll(counts).toEqual([90, 25, 15, 20]);
    expect(await sheetOverflow(session.page)).toBe(0);
    await session.screenshot("import-390.png");
    await inSheet("Add 115 to Next Up").click();
    await expect.poll(async () => (await queued()).length).toBe(90);
    await session.page.getByText("90 albums and 25 profiles added to Next Up").waitFor();
    expect(await nav(session.page, "Next Up").getAttribute("aria-label")).toBe(
      "Next Up, 115 waiting",
    );
    await undo(session.page);
    await expect.poll(queued).toEqual([]);
  });

  it("switches the background-tab catch on right here, and it then takes such a tab", async () => {
    await seedQueue([1]);
    await openSheet();
    await inSheet("Import").click();
    const catching = sheet(session.page).getByRole("switch", {
      name: "Catch tabs opened in the background",
    });
    const openInBackground = (path: string) =>
      session.rdp.evalInBackground(
        dev.id,
        `browser.tabs.create({ url: ${JSON.stringify(session.mock.origin + path)}, active: false }).then((tab) => tab.id)`,
      );
    expect(await catching.getAttribute("aria-checked")).toBe("false");
    await catching.click();
    await expect.poll(() => catching.getAttribute("aria-checked")).toBe("true");
    await session.screenshot("import-catch-390.png");
    expect(await sheetOverflow(session.page)).toBe(0);
    await openInBackground("/a/mk000008");
    await expect.poll(queued).toEqual(ids(1, 8));
    await openInBackground("/creator-07");
    await expect
      .poll(async () => (await queue()).profiles.map((row) => row.name))
      .toEqual(["creator-07"]);
    await catching.click();
    await expect
      .poll(async () => (await session.stored<Settings>("bo:settings"))?.nextUp.catchBackgroundTabs)
      .toBe(false);
    const openTabs = () =>
      session.rdp.evalInBackground<number>(
        dev.id,
        `browser.tabs.query({ url: "http://127.0.0.1/*" }).then((tabs) => tabs.length)`,
      );
    await expect.poll(openTabs).toBe(1);
  });

  it("scans the other open Erome tabs without the tabs permission, and closes them", async () => {
    await seedQueue([1]);
    await openSheet();
    const urls = ["/a/mk000001", "/a/mk000008", "/creator-07"].map(
      (path) => `${session.mock.origin}${path}`,
    );
    const openTabs = () =>
      session.rdp.evalInBackground<number>(
        dev.id,
        "browser.tabs.query({}).then((tabs) => tabs.filter((tab) => tab.status === 'complete').length)",
      );
    const before = await openTabs();
    await session.rdp.evalInBackground(
      dev.id,
      `Promise.all(${JSON.stringify(urls)}.map((url) => browser.tabs.create({ url, active: false })))`,
    );
    await expect.poll(openTabs).toBe(before + urls.length);
    await inSheet("Import").click();
    await inSheet(/^Scan open Erome tabs/).click();
    await expect.poll(counts).toEqual([1, 1, 1, 0]);
    expect(await inSheet("Close 3 matching open tabs").getAttribute("aria-pressed")).toBe("true");
    await session.screenshot("import-scan-390.png");
    await inSheet("Add 2 to Next Up").click();
    await session.page.getByText("1 album and 1 profile added to Next Up, 3 tabs closed").waitFor();
    await expect.poll(openTabs).toBe(before);
    expect(await queued()).toEqual(ids(1, 8));
    const { permissions } = await session.rdp.evalInBackground<{ permissions: string[] }>(
      dev.id,
      "Promise.resolve(browser.runtime.getManifest())",
    );
    expect(permissions).not.toContain("tabs");
  });
});
