/** Fingers on the reel's black, and the ways into fullscreen, in a real Firefox. */

import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { album } from "../mock/server.mjs";
import type { Queue } from "../src/domain/schema";
import { VIEWPORT } from "./firefox";
import { button, counter, fullscreenSettled, pictureBox, readReel, reel } from "./reel";
import { cards, launchShell, nav, overflow, sheet } from "./shell";
import type { ShellSession } from "./shell";

const SIDEWAYS = { width: 844, height: 390 };
/** Three clips: a portrait one, then a landscape one, both 12 s long. */
const THREE_CLIPS = "/a/mk000002";
const SETTLE_MS = 700;
/** Between the two taps of a double tap. */
const BETWEEN_TAPS_MS = 90;
/** Longer than a tap waits for a second one, and than a run of seeks lasts. */
const RUN_OVER_MS = 900;

type Point = { x: number; y: number };

let session: ShellSession;

const settle = () => session.page.waitForTimeout(SETTLE_MS);
const path = () => new URL(session.page.url()).pathname;
const tap = async (point: Point) => {
  await session.touch("down", point);
  await session.touch("up", point);
};
const doubleTap = async (point: Point) => {
  await tap(point);
  await session.page.waitForTimeout(BETWEEN_TAPS_MS);
  await tap(point);
};
/** The landscape clip on screen; it is the first video only after the portrait one is unloaded. */
const clip = async () => {
  const found = (await readReel(session.page)).clips.find(({ file }) => file === "clip-4.mp4");
  if (!found) throw new Error("no landscape clip");
  return found;
};
const at = async () => (await clip()).at;
const isPaused = async () => (await clip()).isPaused;
const boxOf = async (selector: string) => {
  const box = await reel(session.page).locator(selector).first().boundingBox();
  if (!box) throw new Error(`no box for ${selector}`);
  return box;
};
const isFullscreen = () => session.page.evaluate(() => document.fullscreenElement !== null);
const fullscreen = () => button(session.page, "Fullscreen");
const openAlbum = async (url: string) => {
  await session.open(url);
  await reel(session.page).locator(".bo-rail").waitFor();
};
const openExplore = async () => {
  await session.open("/explore");
  await cards(session.page).first().waitFor();
};
const openCard = async () => {
  await cards(session.page).first().locator(".bo-card-media").click();
  await reel(session.page).locator(".bo-rail").waitFor();
  await fullscreenSettled(session.page);
};
const leave = async () => {
  await button(session.page, "Leave the reel").click();
  await reel(session.page).waitFor({ state: "detached" });
};
/** Paused, so that every change of place is a seek and any pause toggle shows. */
const openPausedLandscapeClip = async () => {
  await openAlbum(THREE_CLIPS);
  await expect.poll(async () => (await readReel(session.page)).clips[0]?.isPaused).toBe(false);
  await session.page.keyboard.press(" ");
  await session.page.keyboard.press("ArrowDown");
  await expect.poll(() => counter(session.page)).toBe("2/3");
  await settle();
  await expect.poll(async () => (await readReel(session.page)).isLandscape).toBe(true);
};
/** Double taps at `ahead` and `behind`, each of which has to seek and leave the clip paused. */
const expectSeeks = async (ahead: Point, behind: Point) => {
  await doubleTap(ahead);
  await expect.poll(at, { message: JSON.stringify(ahead) }).toBeCloseTo(10, 0);
  await session.page.waitForTimeout(RUN_OVER_MS);
  await doubleTap(behind);
  await expect.poll(at, { message: JSON.stringify(behind) }).toBeCloseTo(0, 0);
  await session.page.waitForTimeout(RUN_OVER_MS);
  expect(await isPaused()).toBe(true);
};

beforeAll(async () => {
  session = await launchShell();
});

beforeEach(async () => {
  // Playwright cannot size a page that is still fullscreen, as a test before may have left it.
  await session.page.goto("about:blank");
  await session.page.setViewportSize(VIEWPORT);
});

afterAll(async () => {
  await session?.close();
  expect(session.errors).toEqual([]);
});

describe("double taps around a fitted landscape clip", () => {
  it("seek in the black above, below and beside the controls, upright", async () => {
    await openPausedLandscapeClip();
    const picture = await pictureBox(session.page);
    const creator = await boxOf(".bo-caption-creator");
    const rail = await boxOf(".bo-rail-button");
    const beside = { x: creator.x + creator.width + 40, y: creator.y + creator.height / 2 };
    expect(beside.x).toBeLessThan(rail.x);
    await expectSeeks({ x: 300, y: picture.top - 20 }, { x: 100, y: picture.top - 20 });
    await expectSeeks({ x: 260, y: picture.bottom + 20 }, { x: 60, y: picture.bottom + 20 });
    // Right of the middle and left of it, on the caption's own line.
    expect(beside.x).toBeLessThan(VIEWPORT.width / 2 + 100);
    await expectSeeks({ x: rail.x - 20, y: beside.y }, { x: 20, y: creator.y - 6 });
    // Between two buttons of the rail.
    await expectSeeks(
      { x: rail.x + rail.width / 2, y: rail.y + rail.height + 2 },
      { x: 60, y: picture.bottom + 20 },
    );
    expect(path()).toBe(THREE_CLIPS);
    await session.screenshot("taps-landscape-390.png");
  });

  it("seek in the side bars when the phone is turned", async () => {
    await openPausedLandscapeClip();
    await session.page.setViewportSize(SIDEWAYS);
    await settle();
    await expectSeeks({ x: 810, y: 20 }, { x: 37, y: 315 });
    await expectSeeks({ x: 810, y: 370 }, { x: 37, y: 315 });
  });

  it("go on seeking with every further tap, and one tap alone plays after that", async () => {
    await openPausedLandscapeClip();
    const right = { x: 300, y: 500 };
    const left = { x: 90, y: 500 };
    await doubleTap(right);
    await session.page.waitForTimeout(400);
    await tap(right);
    // The clip is 12 s long: the third tap runs into its end.
    await expect.poll(at).toBeGreaterThan(11);
    await session.page.waitForTimeout(RUN_OVER_MS);
    await doubleTap(left);
    await session.page.waitForTimeout(400);
    await tap(left);
    await expect.poll(at).toBeLessThan(0.5);
    await session.page.waitForTimeout(RUN_OVER_MS);
    expect(await isPaused()).toBe(true);
    await tap(left);
    await expect.poll(isPaused).toBe(false);
  });
});

describe("the reel's way back into fullscreen", () => {
  it("is offered on an album opened by its address, and keeps the reel open", async () => {
    await openAlbum(THREE_CLIPS);
    expect(await isFullscreen()).toBe(false);
    await session.screenshot("reel-fullscreen-button-390.png");
    await session.page.setViewportSize(SIDEWAYS);
    await settle();
    expect(await overflow(session.page)).toBe(0);
    await session.screenshot("reel-fullscreen-button-844.png");
    await session.page.setViewportSize(VIEWPORT);
    await settle();
    await fullscreen().click();
    await expect.poll(isFullscreen).toBe(true);
    await fullscreenSettled(session.page);
    expect(await reel(session.page).count()).toBe(1);
    expect(await fullscreen().count()).toBe(0);
    // What Android's Back does first.
    await session.page.evaluate(() => document.exitFullscreen());
    await reel(session.page).waitFor({ state: "detached" });
  });

  it("is taken by the tap back from Erome's own page", async () => {
    await openAlbum(THREE_CLIPS);
    await button(session.page, "Show Erome's own page").click();
    await button(session.page, "Back to block-ome").click();
    await expect.poll(isFullscreen).toBe(true);
    await reel(session.page).locator(".bo-rail").waitFor();
  });

  it("is taken by a tap that plays a queued album or moves on to one", async () => {
    await session.seed({
      "bo:queue": { albums: [{ id: album(3).id, at: 1 }], profiles: [] },
    });
    await openAlbum(THREE_CLIPS);
    await button(session.page, /^Next Up/).click();
    await sheet(session.page)
      .getByRole("button", { name: /^Play Album/ })
      .click();
    await expect.poll(path).toBe(`/a/${album(3).id}`);
    await expect.poll(isFullscreen).toBe(true);
    // It leaves the queue as it starts to play; seeding before that would be overwritten.
    await expect.poll(async () => (await session.stored<Queue>("bo:queue"))?.albums).toEqual([]);

    await session.seed({
      "bo:queue": { albums: [{ id: album(5).id, at: 1 }], profiles: [] },
    });
    await openAlbum(THREE_CLIPS);
    expect(await isFullscreen()).toBe(false);
    await button(session.page, /Go on to/).click();
    await expect.poll(path).toBe(`/a/${album(5).id}`);
    await expect.poll(isFullscreen).toBe(true);
    await session.seed({ "bo:queue": { albums: [], profiles: [] } });
  });

  it("leaves a fullscreen list fullscreen when the reel closes", async () => {
    await openExplore();
    await fullscreen().click();
    await expect.poll(isFullscreen).toBe(true);
    await fullscreenSettled(session.page);
    expect(await fullscreen().count()).toBe(0);
    await openCard();
    await leave();
    await fullscreenSettled(session.page);
    expect(await isFullscreen()).toBe(true);
    await session.page.evaluate(() => document.exitFullscreen());
    await fullscreen().waitFor();
    // From a list that is not fullscreen, the reel's own fullscreen ends with it.
    await openCard();
    await leave();
    await expect.poll(isFullscreen).toBe(false);
    await nav(session.page, "Browse").waitFor();
  });

  it.each(["/search?q=meadow", "/creator-04"])("fits the top of %s at 320 px", async (list) => {
    await session.page.setViewportSize({ width: 320, height: VIEWPORT.height });
    await session.open(list);
    await cards(session.page).first().waitFor();
    const box = await fullscreen().boundingBox();
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(320);
    expect(await overflow(session.page)).toBe(0);
    await session.screenshot(
      `list-fullscreen-button-${list.startsWith("/search") ? "search" : "profile"}-320.png`,
    );
  });
});
