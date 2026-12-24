/** The reel's rail in a real Firefox: Next Up, an album's Activity and tags, Block / Filter. */

import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { album } from "../mock/server.mjs";
import { censoredLabel } from "../src/dev/censor";
import type { Library, Queue, RulesDoc } from "../src/domain/schema";
import { VIEWPORT } from "./firefox";
import { button, counter, fullscreenSettled, playing, readReel, reel } from "./reel";
import { launchShell, overflow, sheet, sheetOverflow, undo } from "./shell";
import type { ShellSession } from "./shell";

const ALBUM = album(2);
const creator = (name: string) => censoredLabel("creator", name);

let session: ShellSession;

const queue = () => session.stored<Queue>("bo:queue");
const queuedProfiles = async () => ((await queue())?.profiles ?? []).map((row) => row.name);
const starred = async () => (await session.stored<Library>("bo:lib"))?.starredCreators ?? [];
const ruleIds = async () =>
  ((await session.stored<RulesDoc>("bo:rules"))?.rules ?? []).map((rule) => rule.id);
const people = (group: string) =>
  sheet(session.page).getByRole("region", { name: group }).locator(".bo-person");
const openActivity = async () => {
  await button(session.page, /^Activity/).click();
  await sheet(session.page).waitFor();
};

beforeAll(async () => {
  session = await launchShell();
});

beforeEach(async () => {
  await session.seed({
    "bo:rules": { rules: [] },
    "bo:queue": { albums: [], profiles: [] },
  });
  session.mock.setGuest(false);
  await session.open(`/a/${ALBUM.id}`);
  await reel(session.page).locator(".bo-rail").waitFor();
});

afterAll(async () => {
  await session?.close();
  expect(session.errors).toEqual([]);
});

describe("the rail", () => {
  it("opens Next Up over the clip and counts the albums waiting there", async () => {
    const next = button(session.page, /^Next Up/);
    expect(await next.getAttribute("aria-label")).toBe("Next Up");
    await session.seed({
      "bo:queue": {
        albums: [album(3), album(5)].map(({ id }) => ({ id, at: 1 })),
        profiles: [{ name: "creator-05", at: 1 }],
      },
    });
    await expect.poll(() => next.getAttribute("aria-label")).toBe("Next Up, 2 albums waiting");
    expect(await next.locator(".bo-badge").textContent()).toBe("2");
    await session.screenshot("reel-rail-390.png");
    await next.click();
    expect(await sheet(session.page).locator(".bo-queue li").count()).toBe(2);
    await sheet(session.page).getByRole("button", { name: "Random next" }).waitFor();
    await session.screenshot("reel-next-up-390.png");
    await sheet(session.page).locator(".bo-queue-main").last().click();
    await expect.poll(() => new URL(session.page.url()).pathname).toBe(`/a/${album(5).id}`);
  });

  it("queues the album from Block / Filter with what its page showed, and takes it off", async () => {
    await button(session.page, "Block or filter this album").click();
    await sheet(session.page)
      .getByRole("button", { name: /^\+ Next Up/ })
      .click();
    await expect
      .poll(async () => (await queue())?.albums)
      .toMatchObject([
        {
          id: ALBUM.id,
          meta: { title: ALBUM.title, creator: ALBUM.user, videos: 3, images: ALBUM.images },
        },
      ]);
    await sheet(session.page)
      .getByRole("button", { name: /^In Next Up/ })
      .click();
    await expect.poll(async () => (await queue())?.albums).toEqual([]);
  });

  it("keeps Like and Repost off the rail, and opens the Save sheet from it", async () => {
    const labels = await reel(session.page).locator(".bo-rail small").allTextContents();
    expect(labels.slice(0, 4)).toEqual(["Save", "Next Up", "Block", "Activity"]);
    expect(labels[4]).toMatch(/^(Sound|Muted)$/);
    await button(session.page, "Save this album").click();
    await sheet(session.page).getByRole("button", { name: /^Like/ }).waitFor();
  });
});

describe("Activity", () => {
  it("names creator and reposters once, and shows every comment, from the page alone", async () => {
    const start = session.mock.requests.length;
    await openActivity();
    const names = (group: string) => people(group).locator("b").allTextContents();
    expect(await names("Creator")).toEqual([creator(ALBUM.user)]);
    expect(await names("Reposted by")).toEqual(ALBUM.reposters.map(creator));
    const [first = "", second = ""] = ALBUM.commenters;
    expect(await names("Comments")).toEqual([first, second, first].map(creator));
    // The mock's own words, replaced while censored: same words per line, none of them the page's.
    const texts = sheet(session.page).locator(".bo-comment-text");
    const shown = await texts.allTextContents();
    expect(shown.map((text) => text.split("\n").map((line) => line.split(" ").length))).toEqual([
      [3, 20],
      [3],
      [10],
    ]);
    expect(shown.join(" ")).not.toMatch(/somebody|harbor|kind|again/i);
    const heights = await texts.evaluateAll((elements) =>
      elements.map((element) => element.getBoundingClientRect().height),
    );
    expect(heights[0]).toBeGreaterThan(70);
    const pages = session.mock.requests
      .slice(start)
      .filter((line) => !/\/(media|thumb)\//.test(line));
    expect(pages).toEqual([]);
    expect(await overflow(session.page)).toBe(0);
    expect(await sheetOverflow(session.page)).toBe(0);
    await session.screenshot("reel-activity-390.png");
    await sheet(session.page).locator(".bo-comment").last().scrollIntoViewIfNeeded();
    await session.screenshot("ux-activity-comments-390.png");
    await session.page.setViewportSize({ width: 1440, height: 900 });
    await sheet(session.page).locator(".bo-comment").last().scrollIntoViewIfNeeded();
    expect(await sheetOverflow(session.page)).toBe(0);
    await session.screenshot("ux-activity-comments-1440.png");
    await session.page.setViewportSize(VIEWPORT);
  });

  it("queues a profile and stars a creator in one tap each, and both last", async () => {
    const [reposter, commenter] = [ALBUM.reposters[0] ?? "", ALBUM.commenters[1] ?? ""];
    await openActivity();
    await button(session.page, `Queue ${creator(reposter)} in Next Up`).click();
    await expect.poll(queuedProfiles).toEqual([reposter]);
    await button(session.page, `Star ${creator(commenter)} in Library`).click();
    await expect.poll(starred).toEqual([commenter]);
    expect(await sheet(session.page).count()).toBe(1);
    await session.page.reload();
    await openActivity();
    const queued = button(session.page, `Remove ${creator(reposter)} from Next Up`);
    expect(await queued.getAttribute("aria-pressed")).toBe("true");
    await button(session.page, `Unstar ${creator(commenter)}`).click();
    await expect.poll(starred).toEqual([]);
    await undo(session.page);
    await expect.poll(starred).toEqual([commenter]);
  });

  it("queues every reposter in one tap, those not queued yet, with one Undo", async () => {
    await session.seed({
      "bo:queue": { albums: [], profiles: [{ name: ALBUM.reposters[0], at: 1 }] },
    });
    await openActivity();
    const queueAll = button(session.page, "Queue all: Reposted by");
    await queueAll.click();
    await expect.poll(queuedProfiles).toEqual(ALBUM.reposters);
    await queueAll.waitFor({ state: "detached" });
    await session.page.getByText("1 profile added to Next Up").waitFor();
    await undo(session.page);
    await expect.poll(queuedProfiles).toEqual([ALBUM.reposters[0]]);
  });

  it("searches Erome for a tag, from the sheet and from the caption", async () => {
    const [first, second] = ALBUM.tags as [string, string];
    await openActivity();
    const tags = sheet(session.page).getByRole("region", { name: "Tags" }).getByRole("button");
    expect(await tags.allTextContents()).toEqual(
      ALBUM.tags.map((tag) => censoredLabel("word", tag)),
    );
    await tags.first().click();
    await session.page.waitForURL(`**/search?q=${first}`);
    await session.page.goBack();
    await button(session.page, `Search ${censoredLabel("word", second)}`).click();
    await session.page.waitForURL(`**/search?q=${second}`);
  });

  it("opens a commenter's grid", async () => {
    await openActivity();
    await people("Comments").first().locator(".bo-person-open").click();
    await session.page.waitForURL(`**/${ALBUM.commenters[0]}`);
    await session.page.locator(".bo-profile-head").waitFor();
  });

  it("says so where a logged-out page names no reposters, and where nobody commented", async () => {
    session.mock.setGuest(true);
    await session.open("/a/mk000005");
    await openActivity();
    expect(await people("Creator").count()).toBe(1);
    expect(await people("Reposted by").count()).toBe(0);
    await sheet(session.page).getByText("only while you are logged in").waitFor();
    await sheet(session.page).getByText("No comments on this album.").waitFor();
  });

  it("repeats the clip under an open sheet instead of moving on", async () => {
    await session.page.keyboard.press("ArrowDown");
    await session.page.keyboard.press("ArrowDown");
    await expect.poll(() => counter(session.page)).toBe("3/3");
    await openActivity();
    const shortClipMs = 2000;
    await session.page.waitForTimeout(shortClipMs * 1.5);
    expect(await counter(session.page)).toBe("3/3");
    expect(await playing(session.page)).toHaveLength(1);
    expect(await sheet(session.page).count()).toBe(1);
  });

  it("closes on Back and leaves the reel where it was", async () => {
    await openActivity();
    await session.page.goBack();
    await sheet(session.page).waitFor({ state: "detached" });
    expect(new URL(session.page.url()).pathname).toBe(`/a/${ALBUM.id}`);
    expect(await counter(session.page)).toBe("1/3");
    expect(await playing(session.page)).toHaveLength(1);
  });
});

describe("Block / Filter", () => {
  it("blocks a tag the page carries, keeps the sheet open, and undoes", async () => {
    await button(session.page, "Block or filter this album").click();
    const chips = sheet(session.page).locator(".bo-chip-wrap").last().getByRole("button");
    await expect.poll(() => chips.count()).toBe(ALBUM.tags.length);
    await chips.first().click();
    await expect.poll(ruleIds).toEqual([`block:tag:${ALBUM.tags[0]}`]);
    expect(await chips.first().getAttribute("aria-pressed")).toBe("true");
    await session.screenshot("reel-block-390.png");
    await undo(session.page);
    await expect.poll(ruleIds).toEqual([]);
    expect(await sheet(session.page).count()).toBe(1);
  });

  it("blocks the creator in one tap and goes back to the clip", async () => {
    await button(session.page, "Block or filter this album").click();
    await sheet(session.page)
      .getByRole("button", { name: `Block ${creator(ALBUM.user)}` })
      .click();
    await sheet(session.page).waitFor({ state: "detached" });
    await expect.poll(ruleIds).toEqual([`block:user:${ALBUM.user}`]);
    expect((await readReel(session.page)).counter).toBe("1/3");
    await undo(session.page);
    await expect.poll(ruleIds).toEqual([]);
  });

  it("leaves a blocked album out of what the reel plays next", async () => {
    const [skipped, next] = [album(2), album(3)];
    await session.seed({
      "bo:rules": {
        rules: [
          {
            id: `block:album:${skipped.id}`,
            kind: "block",
            on: "album",
            albumId: skipped.id,
            title: "",
            createdAt: 0,
          },
        ],
      },
    });
    await session.open("/explore");
    await session.page.locator(".bo-card-media").first().click();
    await reel(session.page).waitFor();
    await fullscreenSettled(session.page);
    await reel(session.page).locator(".bo-clip-line").click();
    await expect.poll(() => new URL(session.page.url()).pathname).toBe(`/a/${next.id}`);
  });
});
