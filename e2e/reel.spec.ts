/** The reel in a real Firefox: the ways in and out, clip shapes, playback, and moving on. */

import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { HistoryShard, Settings, TagCache } from "../src/domain/schema";
import { shardKey } from "../src/domain/schema";
import { VIEWPORT } from "./firefox";
import {
  button,
  controlBoxes,
  counter,
  doTouch,
  fullscreenSettled,
  pictureBox,
  playing,
  readReel,
  reel,
} from "./reel";
import { albumRange, cards, launchShell, overflow, resourceOrigins } from "./shell";
import type { ShellSession } from "./shell";

const PORTRAIT = "clip-5.mp4";
const LANDSCAPE = "clip-4.mp4";
const SHORT = "clip-2.mp4";
const SIDEWAYS = { width: 844, height: 390 };
/** Three clips: portrait, landscape, and a short portrait one. */
const THREE_CLIPS = "/a/mk000002";
/** The reel's own slide between two clips, and the layout's move for a new shape. */
const SETTLE_MS = 700;
/** Long enough for a page to load and its first clip to start. */
const UNTOUCHED_MS = 2000;

let session: ShellSession;

const shown = albumRange(1, 36).filter((entry) => entry.videos > 0);
const path = () => new URL(session.page.url()).pathname;
const press = (key: string) => session.page.keyboard.press(key);
const settle = () => session.page.waitForTimeout(SETTLE_MS);
const onScreen = () => expect.poll(() => counter(session.page));
const pause = async () => {
  await expect.poll(() => playing(session.page)).toHaveLength(1);
  await press(" ");
  await expect.poll(() => playing(session.page)).toEqual([]);
};
const albumRequests = (since: number) =>
  session.mock.requests.slice(since).filter((line) => line.startsWith("GET /a/"));

const openExplore = async () => {
  await session.open("/explore");
  await cards(session.page).first().waitFor();
};
const openCard = async (at: number) => {
  await cards(session.page).nth(at).locator(".bo-card-media").click();
  await reel(session.page).waitFor();
  await fullscreenSettled(session.page);
};
const openAlbum = async (url: string) => {
  await session.open(url);
  await reel(session.page).locator(".bo-rail").waitFor();
};

beforeAll(async () => {
  session = await launchShell();
});

beforeEach(async () => {
  // Playwright cannot size a page that is still fullscreen, as a test before may have left it.
  const isFullscreen = await session.page.evaluate(() => document.fullscreenElement !== null);
  if (isFullscreen) await session.page.goto("about:blank");
  await session.page.setViewportSize(VIEWPORT);
});

afterAll(async () => {
  await session?.close();
  expect(session.errors).toEqual([]);
});

describe("from Browse", () => {
  it("opens fullscreen on one request, and Back returns to the same place in the grid", async () => {
    await openExplore();
    const list = session.page.locator(".bo-page");
    await list.evaluate((element) => element.scrollTo({ top: 600 }));
    await expect.poll(() => list.evaluate((element) => element.scrollTop)).toBe(600);
    const start = session.mock.requests.length;
    const [entry] = shown.slice(8);
    await openCard(8);
    expect(path()).toBe(`/a/${entry?.id}`);
    await expect.poll(() => playing(session.page)).toEqual([PORTRAIT]);
    await expect
      .poll(() => session.page.evaluate(() => document.fullscreenElement?.localName))
      .toBe("html");
    expect(albumRequests(start)).toEqual([`GET /a/${entry?.id}`]);
    const id = entry?.id ?? "";
    await expect
      .poll(async () => (await session.stored<HistoryShard>(shardKey(id)))?.[id]?.[0])
      .toBe(2);
    expect((await session.stored<TagCache>("bo:tags"))?.albums).toContainEqual([id, entry?.tags]);

    await session.page.goBack();
    await reel(session.page).waitFor({ state: "detached" });
    expect(path()).toBe("/explore");
    expect(await list.evaluate((element) => element.scrollTop)).toBe(600);
    expect(await session.page.locator("video").count()).toBe(0);
    expect(await session.page.evaluate(() => document.fullscreenElement)).toBeNull();
  });

  it("finds the same place again after the phone was turned in the reel", async () => {
    await openExplore();
    const list = session.page.locator(".bo-page");
    const at = () => list.evaluate((element) => Math.round(element.scrollTop));
    const place = 1500;
    await list.evaluate((element, top) => element.scrollTo({ top }), place);
    await openCard(14);
    await session.page.evaluate(() => document.exitFullscreen());
    await reel(session.page).waitFor({ state: "detached" });
    // Forward opens the reel without fullscreen, in which Playwright cannot turn the screen.
    await session.page.goForward();
    await reel(session.page).waitFor();
    await session.page.setViewportSize(SIDEWAYS);
    await settle();
    await session.page.setViewportSize(VIEWPORT);
    await settle();
    await session.page.goBack();
    await reel(session.page).waitFor({ state: "detached" });
    await expect.poll(at).toBe(place);
  });

  it("leaves when fullscreen ends, which is what Back does first on Android", async () => {
    await openExplore();
    await openCard(1);
    await expect.poll(() => playing(session.page)).toHaveLength(1);
    await session.page.evaluate(() => document.exitFullscreen());
    await reel(session.page).waitFor({ state: "detached" });
    expect(path()).toBe("/explore");
  });

  it("goes on to the next album in the same document, and leaves in one step", async () => {
    await openExplore();
    await session.page.evaluate(() => (document.documentElement.dataset.sameDocument = "yes"));
    await openCard(0);
    await onScreen().toBe("1/2");
    await expect.poll(async () => (await readReel(session.page)).clips[0]?.isMuted).toBe(false);
    expect(await button(session.page, "Tap for sound").count()).toBe(0);
    await press("ArrowDown");
    await onScreen().toBe("2/2");
    await press("ArrowDown");
    await expect.poll(path).toBe(`/a/${shown[1]?.id}`);
    await onScreen().toBe("1/3");
    await expect.poll(() => playing(session.page)).toEqual([PORTRAIT]);
    expect((await readReel(session.page)).clips[0]?.isMuted).toBe(false);
    await button(session.page, "Leave the reel").click();
    await reel(session.page).waitFor({ state: "detached" });
    expect(path()).toBe("/explore");
    expect(await session.page.evaluate(() => document.documentElement.dataset.sameDocument)).toBe(
      "yes",
    );
  });

  it("says why an album did not open, and tries again only when asked", async () => {
    await openExplore();
    session.mock.failNext("/a/", "419");
    const start = session.mock.requests.length;
    await openCard(0);
    await session.page.getByText("This album did not load").waitFor();
    expect(albumRequests(start)).toHaveLength(1);
    await button(session.page, "Try again").click();
    await onScreen().toBe("1/2");
    await session.page.goBack();
    session.mock.failNext("/a/", "interstitial");
    await openCard(1);
    await session.page.getByText("Erome asked for a short pause").waitFor();
    await button(session.page, "Back to browsing").click();
    await reel(session.page).waitFor({ state: "detached" });
  });

  it("comes back to the reel from a creator's page", async () => {
    await openExplore();
    await openCard(1);
    await reel(session.page).locator(".bo-caption-creator").click();
    await session.page.waitForURL("**/creator-*");
    await cards(session.page).first().waitFor();
    await session.page.goBack();
    await onScreen().toBe("1/3");
    expect(path()).toBe(`/a/${shown[1]?.id}`);
    await button(session.page, "Leave the reel").click();
    await cards(session.page).first().waitFor();
    expect(path()).toBe("/explore");
  });
});

describe("an album's own address", () => {
  it("plays from the page the browser loaded, without asking for it again", async () => {
    const start = session.mock.requests.length;
    await openAlbum(THREE_CLIPS);
    await expect.poll(() => playing(session.page)).toEqual([PORTRAIT]);
    expect(await counter(session.page)).toBe("1/3");
    expect(albumRequests(start)).toEqual([`GET ${THREE_CLIPS}`]);
    expect(await resourceOrigins(session.page)).toEqual([session.mock.origin]);
    await button(session.page, "Leave the reel").click();
    await cards(session.page).first().waitFor();
    expect(path()).toBe("/explore");
  });

  it("survives a reload over a list: Back still leads to that list", async () => {
    await openExplore();
    await openCard(1);
    // Playwright's own reload adds a history entry; the browser's does not.
    await Promise.all([
      session.page.waitForEvent("load"),
      session.page.evaluate(() => location.reload()),
    ]);
    await onScreen().toBe("1/3");
    await session.page.goBack();
    await cards(session.page).first().waitFor();
    expect(path()).toBe("/explore");
  });

  it("shows Erome's page as served in Raw, and comes back to the reel", async () => {
    await openAlbum(THREE_CLIPS);
    const served = await session.page.evaluate(async () => {
      const html = await (await fetch(location.href)).text();
      return new DOMParser().parseFromString(html, "text/html").body.outerHTML;
    });
    await button(session.page, "Show Erome's own page").click();
    await reel(session.page).waitFor({ state: "detached" });
    const native = await session.page.evaluate(() => ({
      html: document.body.outerHTML,
      visibility: getComputedStyle(document.body).visibility,
    }));
    expect(native).toEqual({ html: served, visibility: "visible" });
    await session.page.evaluate(() => document.querySelector("video")?.play());
    await button(session.page, "Back to block-ome").click();
    await onScreen().toBe("1/3");
    expect(await session.page.evaluate(() => document.querySelector("video")?.paused)).toBe(true);
  });

  it("opens the album's real page when Raw is chosen over a list", async () => {
    await openExplore();
    await openCard(1);
    await button(session.page, "Show Erome's own page").click();
    await session.page.locator("h1.album-title-page").waitFor();
    expect(path()).toBe(`/a/${shown[1]?.id}`);
    await session.page.goBack();
    await session.page.locator("#albums").waitFor();
    await button(session.page, "Back to block-ome").click();
    await cards(session.page).first().waitFor();
  });

  it.each([
    ["the age notice", "/a/mk000002?notice=1", "Erome asks you to accept its age notice first."],
    ["the wait page", "/a/mk000002?fail=interstitial", "Erome is showing its wait page."],
    ["a removed album", "/a/gone0001", "block-ome cannot read this page."],
  ])("steps aside for %s", async (_name, url, reason) => {
    await session.open(url);
    await session.page.getByText(reason).waitFor();
    expect(await reel(session.page).count()).toBe(0);
    expect(await session.page.evaluate(() => getComputedStyle(document.body).visibility)).toBe(
      "visible",
    );
  });

  it("plays a bundled neutral clip in place of a real one while censored", async () => {
    const requested: string[] = [];
    session.page.on("request", (request) => requested.push(request.url()));
    await openAlbum(`${THREE_CLIPS}?media=offsite`);
    await expect.poll(() => playing(session.page)).toHaveLength(1);
    const sources = await session.page
      .locator("block-ome video")
      .evaluateAll((videos) => videos.map((video) => (video as HTMLVideoElement).src));
    expect(sources.length).toBeGreaterThan(0);
    for (const source of sources) {
      expect(source).toMatch(/^moz-extension:.*\/dev\/clips\/clip-\d\.mp4$/);
    }
    expect(requested.filter((url) => url.includes("media.invalid"))).toEqual([]);
  });
});

describe("clip shapes", () => {
  it("fits a portrait clip whole, and a landscape one above the controls", async () => {
    await openAlbum(THREE_CLIPS);
    await pause();
    await expect.poll(async () => (await pictureBox(session.page)).fit).toBe("contain");
    const upright = await pictureBox(session.page);
    expect(upright).toMatchObject({ left: 0, right: VIEWPORT.width });
    expect((upright.bottom - upright.top) / VIEWPORT.width).toBeCloseTo(480 / 270, 2);
    expect(upright.bottom - upright.top).toBeLessThan(VIEWPORT.height);
    await session.screenshot("reel-portrait-390.png");

    await press("ArrowDown");
    await onScreen().toBe("2/3");
    await press(" ");
    await settle();
    await pause();
    const picture = await pictureBox(session.page);
    expect(picture).toMatchObject({ fit: "contain", left: 0, right: VIEWPORT.width });
    expect(VIEWPORT.width / (picture.bottom - picture.top)).toBeCloseTo(480 / 270, 1);
    const controls = await controlBoxes(session.page);
    expect(Object.keys(controls)).toHaveLength(6);
    for (const [name, box] of Object.entries(controls)) {
      expect({ name, isOver: doTouch(picture, box) }).toEqual({ name, isOver: false });
    }
    expect(await overflow(session.page)).toBe(0);
    await session.screenshot("reel-landscape-390.png");
  });

  it("moves the controls into the side bars when the phone is turned", async () => {
    await session.page.setViewportSize(SIDEWAYS);
    await settle();
    expect(await counter(session.page)).toBe("2/3");
    const picture = await pictureBox(session.page);
    expect(picture.fit).toBe("contain");
    expect(picture.bottom - picture.top).toBeGreaterThan(SIDEWAYS.height * 0.98);
    const { ".bo-scrubber": scrubber, ...sides } = await controlBoxes(session.page);
    expect(Object.keys(sides)).toHaveLength(4);
    const boxes = Object.entries(sides);
    for (const [name, box] of boxes) {
      expect({ name, isOver: doTouch(picture, box) }).toEqual({ name, isOver: false });
      expect(box.top).toBeGreaterThanOrEqual(0);
      expect(box.bottom).toBeLessThanOrEqual(SIDEWAYS.height);
      for (const [other, otherBox] of boxes) {
        if (name !== other)
          expect([name, other, doTouch(box, otherBox)]).toEqual([name, other, false]);
      }
      expect(scrubber && doTouch(scrubber, box)).toBe(false);
    }
    expect(await overflow(session.page)).toBe(0);
    await session.screenshot("reel-sideways-844.png");
  });

  it("remembers Fit or Fill for each shape on its own, across a reload", async () => {
    await openAlbum(THREE_CLIPS);
    await pause();
    const fit = async () => (await pictureBox(session.page)).fit;
    await button(session.page, "Fill the screen, crops the edges").click();
    await expect.poll(fit).toBe("cover");
    const filled = await pictureBox(session.page);
    expect(filled).toMatchObject({ top: 0, bottom: VIEWPORT.height });
    await press("ArrowDown");
    await onScreen().toBe("2/3");
    await settle();
    expect(await fit()).toBe("contain");
    expect((await session.stored<Settings>("bo:settings"))?.reelFit).toEqual({
      portrait: "fill",
      landscape: "fit",
    });
    await session.page.reload();
    await expect.poll(fit).toBe("cover");
    await button(session.page, "Fit the whole picture").click();
    await expect.poll(fit).toBe("contain");
  });

  it("shows the photos of an album without clips, with no playback controls", async () => {
    await openAlbum("/a/mk000004");
    expect(await counter(session.page)).toBe("1/5");
    expect(await button(session.page, "Photos").count()).toBe(0);
    expect(await session.page.locator(".bo-slide .bo-clip").count()).toBe(2);
    expect(await session.page.getByRole("slider").count()).toBe(0);
    await press("ArrowDown");
    await onScreen().toBe("2/5");
  });

  it("drops the blur with the flat look", async () => {
    await session.seed({ "bo:settings": { glass: "flat" } });
    await openAlbum(THREE_CLIPS);
    const blur = await reel(session.page)
      .locator(".bo-rail-icon")
      .first()
      .evaluate((icon) => getComputedStyle(icon).backdropFilter);
    expect(blur).toBe("none");
    await session.seed({ "bo:settings": {} });
  });
});

describe("photos among the clips", () => {
  const photos = () => button(session.page, "Photos");
  const isOn = () => photos().getAttribute("aria-pressed");
  /** Tags the video on screen, to tell it from one mounted anew. */
  const tag = () =>
    session.page.locator(".bo-slide video").evaluateAll((videos) => {
      const playing = videos.find((video) => !(video as HTMLVideoElement).paused);
      playing?.setAttribute("data-kept", "");
    });
  const kept = () => session.page.locator(".bo-slide video[data-kept]");
  const keptAt = () => kept().evaluate((video) => (video as HTMLVideoElement).currentTime);

  beforeAll(async () => {
    // Clips repeat, so that none runs out while a check is made.
    await session.seed({ "bo:settings": { reelAutoplay: false } });
  });

  afterAll(async () => {
    await session.seed({ "bo:settings": {} });
  });

  it("come and go with one tap while the clip on screen plays on", async () => {
    await openAlbum(THREE_CLIPS);
    await expect.poll(() => playing(session.page)).toEqual([PORTRAIT]);
    expect(await isOn()).toBe("false");
    expect(await counter(session.page)).toBe("1/3");
    await tag();
    await expect.poll(keptAt).toBeGreaterThan(1);
    await photos().click();
    await onScreen().toBe("1/6");
    expect(await isOn()).toBe("true");
    expect(await keptAt()).toBeGreaterThan(1);
    expect(await playing(session.page)).toEqual([PORTRAIT]);
    expect((await session.stored<Settings>("bo:settings"))?.videosOnly).toBeUndefined();
    await photos().click();
    await onScreen().toBe("1/3");
    expect(await kept().count()).toBe(1);
  });

  it("leave the viewer on the nearest clip when the photo on screen goes", async () => {
    await openAlbum(THREE_CLIPS);
    await photos().click();
    await onScreen().toBe("1/6");
    for (let at = 2; at <= 5; at += 1) {
      await press("ArrowDown");
      await onScreen().toBe(`${at}/6`);
      await settle();
    }
    await photos().click();
    await onScreen().toBe("3/3");
    await expect.poll(() => playing(session.page)).toEqual([SHORT]);
    await photos().click();
    await onScreen().toBe("3/6");
    expect(await playing(session.page)).toEqual([SHORT]);
    await press("ArrowDown");
    await onScreen().toBe("4/6");
  });

  it("stay as chosen from album to album, until the reel is left", async () => {
    await openExplore();
    await openCard(0);
    await onScreen().toBe("1/2");
    await photos().click();
    await onScreen().toBe("1/4");
    for (let at = 2; at <= 4; at += 1) {
      await press("ArrowDown");
      await onScreen().toBe(`${at}/4`);
      await settle();
    }
    await press("ArrowDown");
    await expect.poll(path).toBe(`/a/${shown[1]?.id}`);
    await onScreen().toBe("1/6");
    await settle();
    await photos().click();
    await onScreen().toBe("1/3");
    // Back up to the album left on a photo that no longer shows: its last clip.
    await press("ArrowUp");
    await expect.poll(path).toBe(`/a/${shown[0]?.id}`);
    await onScreen().toBe("2/2");
    await button(session.page, "Leave the reel").click();
    await reel(session.page).waitFor({ state: "detached" });
    await openCard(0);
    await onScreen().toBe("1/2");
    expect(await isOn()).toBe("false");
    await button(session.page, "Leave the reel").click();
    await reel(session.page).waitFor({ state: "detached" });
  });

  it.each([320, 360, 390, 844])("fit the top row at %d px", async (width) => {
    const isSideways = width > 700;
    await openAlbum(THREE_CLIPS);
    await pause();
    await session.page.setViewportSize(isSideways ? SIDEWAYS : { width, height: VIEWPORT.height });
    await settle();
    for (const state of ["off", "on"]) {
      if (state === "on") await photos().click();
      await onScreen().toBe(state === "on" ? "1/6" : "1/3");
      const targets = await session.page.locator(".bo-reel-top button").evaluateAll((buttons) =>
        buttons.map((element) => {
          const { left, right, top, bottom } = element.getBoundingClientRect();
          // What is drawn may be wider than the target that holds it.
          const drawn = (element.firstElementChild as Element).getBoundingClientRect();
          return {
            name: element.getAttribute("aria-label"),
            left: Math.min(left, drawn.left),
            right: Math.max(right, drawn.right),
            top,
            bottom,
          };
        }),
      );
      // Leave, Fullscreen, Autoplay, Photos, Fit and Raw.
      expect(targets).toHaveLength(6);
      // The dev build's capture button floats over every page, and must leave the row its taps.
      const capture = await session.page.locator(".bo-capture-open").boundingBox();
      if (!capture) throw new Error("no capture button");
      const { x, y, width: wide, height } = capture;
      const floating = { left: x, right: x + wide, top: y, bottom: y + height };
      for (const target of targets) expect(doTouch(target, floating)).toBe(false);
      for (const [at, target] of targets.entries()) {
        expect(target.left).toBeGreaterThanOrEqual(0);
        expect(target.right).toBeLessThanOrEqual(isSideways ? 74 : width);
        // Upright it is one row, with Fullscreen under Leave.
        if (!isSideways && target.name !== "Fullscreen") expect(target.top).toBe(targets[0]?.top);
        for (const other of targets.slice(at + 1)) expect(doTouch(target, other)).toBe(false);
      }
      expect(await overflow(session.page)).toBe(0);
      await session.screenshot(`ux-reel-photos-${state}-${width}.png`);
    }
  });
});

describe("moving between clips", () => {
  it("follows a finger's swipe, plays only what is on screen, and unloads the rest", async () => {
    await openAlbum(THREE_CLIPS);
    await expect.poll(() => playing(session.page)).toEqual([PORTRAIT]);
    const swipeUp = async () => {
      await session.touch("down", { x: 195, y: 600 });
      for (let y = 560; y >= 160; y -= 40) await session.touch("move", { x: 195, y });
      await session.touch("up", { x: 195, y: 160 });
    };
    await swipeUp();
    await onScreen().toBe("2/3");
    await expect.poll(() => playing(session.page)).toEqual([LANDSCAPE]);
    expect((await readReel(session.page)).isLandscape).toBe(true);
    await settle();
    await swipeUp();
    await onScreen().toBe("3/3");
    await expect.poll(() => playing(session.page)).toEqual([SHORT]);
    const files = (await readReel(session.page)).clips.map((clip) => clip.file);
    expect(files).toEqual([LANDSCAPE, SHORT]);
  });

  it("follows the wheel and the arrow keys, both ways", async () => {
    await openAlbum(THREE_CLIPS);
    await pause();
    await session.page.mouse.move(195, 300);
    await session.page.mouse.wheel(0, 700);
    await onScreen().toBe("2/3");
    await settle();
    await press("ArrowUp");
    await onScreen().toBe("1/3");
    await press("ArrowDown");
    await press("ArrowDown");
    await onScreen().toBe("3/3");
  });

  it("moves without sliding when the user asked for less motion", async () => {
    await session.page.emulateMedia({ reducedMotion: "reduce" });
    await openAlbum(THREE_CLIPS);
    await pause();
    const top = () =>
      session.page.locator(".bo-reel-scroller").evaluate((scroller) => scroller.scrollTop);
    await press("ArrowDown");
    expect(await top()).toBe(VIEWPORT.height);
    await session.page.emulateMedia({ reducedMotion: null });
  });

  it("goes on by itself when a clip ends, up to the end of the album", async () => {
    await openAlbum(THREE_CLIPS);
    await pause();
    await press("ArrowDown");
    await press("ArrowDown");
    await onScreen().toBe("3/3");
    await settle();
    await press(" ");
    await session.page.locator(".bo-reel.is-end").waitFor();
    await expect.poll(() => playing(session.page)).toEqual([]);
    await button(session.page, /^More from creator-/).click();
    await session.page.waitForURL("**/creator-*");
  });
});

describe("playback", () => {
  const first = async () => (await readReel(session.page)).clips[0];

  it("plays without sound where Firefox allows no more, says so, and pauses on a tap", async () => {
    await session.open(THREE_CLIPS);
    // Playwright's own look at a page counts as the user's touch, so the clip has to start first.
    await session.page.waitForTimeout(UNTOUCHED_MS);
    await expect.poll(() => playing(session.page)).toHaveLength(1);
    expect((await first())?.isMuted).toBe(true);
    await session.screenshot("reel-tap-for-sound-390.png");
    await button(session.page, "Tap for sound").click();
    await expect.poll(async () => (await first())?.isMuted).toBe(false);
    expect(await button(session.page, "Tap for sound").count()).toBe(0);
    expect((await first())?.isPaused).toBe(false);
    await session.page.mouse.click(195, 300);
    await expect.poll(async () => (await first())?.isPaused).toBe(true);
    await session.page.locator(".bo-paused").waitFor();
    await session.page.mouse.click(195, 300);
    await expect.poll(async () => (await first())?.isPaused).toBe(false);
    await press("m");
    await expect.poll(async () => (await first())?.isMuted).toBe(true);
    // The tab remembers it, for the tests after this one too.
    await press("m");
    await expect.poll(async () => (await first())?.isMuted).toBe(false);
  });

  it("stays muted for the tab once the user muted it, and sound is back on a tap", async () => {
    await openExplore();
    await openCard(1);
    await expect.poll(() => playing(session.page)).toHaveLength(1);
    expect((await first())?.isMuted).toBe(false);
    await button(session.page, "Mute").click();
    await expect.poll(async () => (await first())?.isMuted).toBe(true);
    await session.page.goBack();
    await reel(session.page).waitFor({ state: "detached" });
    await openCard(2);
    await expect.poll(() => playing(session.page)).toHaveLength(1);
    expect((await first())?.isMuted).toBe(true);
    expect(await button(session.page, "Tap for sound").count()).toBe(0);
    await button(session.page, "Turn sound on").click();
    await expect.poll(async () => (await first())?.isMuted).toBe(false);
    // Playwright cannot size a page that is still fullscreen.
    await button(session.page, "Leave the reel").click();
    await reel(session.page).waitFor({ state: "detached" });
  });

  it("repeats a clip instead of going on while autoplay is off, across a reload", async () => {
    await openAlbum(THREE_CLIPS);
    const autoplay = button(session.page, "Autoplay");
    expect(await autoplay.getAttribute("aria-pressed")).toBe("true");
    await autoplay.click();
    await expect.poll(() => autoplay.getAttribute("aria-pressed")).toBe("false");
    await session.page.getByText("a clip repeats until you swipe").waitFor();
    expect((await session.stored<Settings>("bo:settings"))?.reelAutoplay).toBe(false);
    await session.page.reload();
    await onScreen().toBe("1/3");
    await press("ArrowDown");
    await press("ArrowDown");
    await onScreen().toBe("3/3");
    await settle();
    const at = async () => (await readReel(session.page)).clips.at(-1)?.at ?? 0;
    await expect.poll(at).toBeGreaterThan(1.5);
    await expect.poll(at).toBeLessThan(1);
    await onScreen().toBe("3/3");
    expect(await playing(session.page)).toEqual([SHORT]);
    await session.screenshot("reel-autoplay-off-390.png");
    await autoplay.click();
    await session.page.locator(".bo-reel.is-end").waitFor();
  });

  it("scrubs from the strip, holding the clip still meanwhile", async () => {
    await openAlbum(THREE_CLIPS);
    await expect.poll(() => playing(session.page)).toHaveLength(1);
    const strip = await session.page.getByRole("slider").boundingBox();
    if (!strip) throw new Error("no scrubber");
    const y = strip.y + strip.height / 2;
    await session.page.mouse.move(strip.x + strip.width * 0.25, y);
    await session.page.mouse.down();
    await session.page.mouse.move(strip.x + strip.width * 0.5, y, { steps: 5 });
    await expect.poll(async () => (await first())?.at).toBeCloseTo(6, 0);
    expect((await first())?.isPaused).toBe(true);
    await session.page.mouse.up();
    await expect.poll(async () => (await first())?.isPaused).toBe(false);
    expect(await counter(session.page)).toBe("1/3");
    await pause();
    await session.page.getByRole("slider").focus();
    const before = (await first())?.at ?? 0;
    await press("ArrowLeft");
    await expect.poll(async () => (await first())?.at).toBeCloseTo(before - 5, 0);
  });

  it("seeks on a double tap at the side and doubles the speed while held", async () => {
    await openAlbum(THREE_CLIPS);
    await expect.poll(() => playing(session.page)).toHaveLength(1);
    await session.page.mouse.dblclick(350, 300);
    await session.page.getByText("10 s ahead").waitFor();
    expect((await first())?.at).toBeGreaterThan(10);
    await session.page.mouse.dblclick(40, 300);
    await expect.poll(async () => (await first())?.at).toBeLessThan(3);
    expect((await first())?.isPaused).toBe(false);
    await session.page.mouse.move(195, 300);
    await session.page.mouse.down();
    await expect.poll(async () => (await first())?.rate).toBe(2);
    await session.page.mouse.up();
    await expect.poll(async () => (await first())?.rate).toBe(1);
    expect((await first())?.isPaused).toBe(false);
  });
});
