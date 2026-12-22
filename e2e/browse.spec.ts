/** Browse in a real Firefox: the grid's geometry, paging, marks, and the queue button. */

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { HistoryShard, Queue, TagCache } from "../src/domain/schema";
import { shardKey } from "../src/domain/schema";
import { VIEWPORT } from "./firefox";
import { albumRange, cards, launchShell, overflow, pill, resourceOrigins } from "./shell";
import type { ShellSession } from "./shell";

let session: ShellSession;

const firstPage = albumRange(1, 36);
const withClips = firstPage.filter((entry) => entry.videos > 0);
const [firstShown, secondShown] = withClips as [(typeof withClips)[0], (typeof withClips)[0]];

const boxes = (count: number) =>
  cards(session.page).evaluateAll(
    (elements, limit) =>
      elements.slice(0, limit).map((element) => {
        const { left, right, top, bottom, width, height } = element.getBoundingClientRect();
        return { left, right, top, bottom, width, height };
      }),
    count,
  );

const markOf = async (albumId: string) =>
  (await session.stored<HistoryShard>(shardKey(albumId)))?.[albumId]?.[0];

const scrollToEnd = () =>
  session.page.locator(".bo-page").evaluate((list) => list.scrollTo({ top: list.scrollHeight }));

beforeAll(async () => {
  session = await launchShell();
  await session.open("/explore");
  await cards(session.page).first().waitFor();
});

afterAll(async () => {
  await session?.close();
  expect(session.errors).toEqual([]);
});

describe("the grid", () => {
  it("runs edge to edge in two 4:5 columns with a 2 px gap on a phone", async () => {
    const [left, right, below] = await boxes(3);
    expect(left).toMatchObject({ left: 0, width: 194 });
    expect(right).toMatchObject({ left: 196, right: VIEWPORT.width });
    expect(left?.height).toBeCloseTo(194 * 1.25, 1);
    expect((below?.top ?? 0) - (left?.bottom ?? 0)).toBeCloseTo(2, 1);
    expect(await overflow(session.page)).toBe(0);
    await session.screenshot("browse-390.png");
  });

  it("ends a long title without spaces in an ellipsis instead of cutting a letter", async () => {
    const lines = await cards(session.page)
      .first()
      .locator(".bo-card-creator b")
      .evaluate((title) => {
        const shown = title.textContent;
        title.textContent = "Lanternmeadow".repeat(12);
        const { clientWidth, scrollWidth, clientHeight, scrollHeight } = title;
        const lineHeight = Number.parseFloat(getComputedStyle(title).lineHeight);
        title.textContent = shown;
        return {
          isWide: scrollWidth > clientWidth,
          shown: clientHeight / lineHeight,
          isClamped: scrollHeight > clientHeight,
        };
      });
    expect(lines).toEqual({ isWide: false, shown: 2, isClamped: true });
  });

  it("draws Midnight Cinema with the bundled font and requests nothing off the site", async () => {
    const look = await session.page.locator(".bo-view").evaluate((view) => ({
      canvas: getComputedStyle(view).backgroundColor,
      hasFont: document.fonts.check('600 13px "Figtree Variable"'),
    }));
    expect(look).toEqual({ canvas: "rgb(17, 19, 24)", hasFont: true });
    expect(await resourceOrigins(session.page)).toEqual([session.mock.origin]);
  });

  it("widens to more columns on a desktop, still edge to edge", async () => {
    await session.page.setViewportSize({ width: 1440, height: 900 });
    await expect.poll(async () => Math.round((await boxes(6)).at(-1)?.right ?? 0)).toBe(1440);
    expect((await boxes(1))[0]).toMatchObject({ left: 0 });
    expect(await overflow(session.page)).toBe(0);
    await session.screenshot("browse-1440.png");
    await session.page.setViewportSize(VIEWPORT);
  });
});

describe("the flat look", () => {
  it("drops the blur everywhere once the setting asks for it", async () => {
    const blur = () =>
      session.page
        .locator(".bo-search-row")
        .evaluate((row) => getComputedStyle(row).backdropFilter);
    expect(await blur()).toContain("blur(");
    await session.seed({ "bo:settings": { glass: "flat" } });
    await expect.poll(blur).toBe("none");
    await session.seed({ "bo:settings": {} });
  });
});

describe("a long list", () => {
  it("counts what the rules hide on screen and keeps the pill up while paging to the end", async () => {
    await session.open("/explore");
    await cards(session.page).first().waitFor();
    expect(await pill(session.page).textContent()).toBe("9 hidden · Rules");
    const start = session.mock.requests.length;
    await scrollToEnd();
    await expect.poll(() => cards(session.page).count()).toBe(54);
    await expect.poll(() => pill(session.page).textContent()).toBe("18 hidden · Rules");
    await scrollToEnd();
    await expect.poll(() => cards(session.page).count()).toBe(81);
    expect(await pill(session.page).boundingBox()).toMatchObject({ y: 4 });
    await expect.poll(() => session.page.locator(".bo-more").count()).toBe(0);
    const pages = session.mock.requests.slice(start).filter((line) => line === "GET /explore");
    expect(pages).toHaveLength(2);
    await session.screenshot("browse-scrolled-390.png");
  });

  it("marks the albums scrolled past as seen, and dims them on the next visit only", async () => {
    await expect.poll(() => markOf(firstShown.id), { timeout: 5000 }).toBe(1);
    expect(await session.page.locator(".is-seen").count()).toBe(0);
    await session.open("/explore");
    await expect.poll(() => session.page.locator(".is-seen").count()).toBeGreaterThan(0);
  });

  it("stops by itself when page after page has nothing the rules let through", async () => {
    const start = session.mock.requests.length;
    const searches = () =>
      session.mock.requests.slice(start).filter((line) => line === "GET /search").length;
    await session.open("/search?q=photos");
    const more = session.page.getByRole("button", { name: "Load more" });
    await more.waitFor();
    expect(searches()).toBe(4);
    await more.click();
    await expect.poll(searches).toBe(7);
    await more.waitFor();
    expect(searches()).toBe(7);
  });

  it("waits for the user when a page is refused, and never retries on its own", async () => {
    await session.open("/explore/new");
    await cards(session.page).first().waitFor();
    session.mock.failNext("/explore/new", "interstitial");
    const start = session.mock.requests.length;
    await scrollToEnd();
    await session.page.getByText("Erome asked for a short pause.").waitFor();
    await session.page.waitForTimeout(500);
    expect(
      session.mock.requests.slice(start).filter((line) => line === "GET /explore/new"),
    ).toHaveLength(1);
  });

  it("says so when a search finds nothing", async () => {
    await session.open("/search?q=nothing");
    await session.page.getByText("No albums here").waitFor();
    expect(await pill(session.page).textContent()).toBe("Rules");
  });
});

describe("getting around", () => {
  it("searches from the bar and re-sorts", async () => {
    await session.open("/explore");
    const field = session.page.getByRole("searchbox", { name: "Search Erome" });
    await field.fill("lantern walk");
    await field.press("Enter");
    await session.page.waitForURL("**/search?q=lantern+walk");
    await cards(session.page).first().waitFor();
    await session.page.getByRole("button", { name: "New", exact: true }).click();
    await session.page.waitForURL("**/search?q=lantern+walk&o=new");
    await cards(session.page).first().waitFor();
  });

  it("pins a search, which then leads back to it from Browse", async () => {
    await session.page.getByRole("button", { name: "Pin this search to Browse" }).click();
    await session.page.getByRole("button", { name: "Unpin this search" }).waitFor();
    await session.open("/explore");
    await session.page.locator(".bo-chip-scroller .bo-chip").nth(1).click();
    await session.page.waitForURL("**/search?q=lantern+walk");
  });

  it("opens an album on a tap, remembers it was opened, and learns its tags", async () => {
    await session.open("/explore");
    await cards(session.page).first().locator(".bo-card-media").click();
    await session.page.waitForURL(`**/a/${firstShown.id}`);
    await expect.poll(() => markOf(firstShown.id)).toBe(2);
    expect((await session.stored<TagCache>("bo:tags"))?.albums).toEqual([
      [firstShown.id, firstShown.tags],
    ]);
    await session.page.goBack();
    await session.page.locator(".bo-card.is-opened").waitFor();
    const all = await cards(session.page).count();
    await session.page.getByRole("button", { name: "Unopened" }).click();
    await expect.poll(() => cards(session.page).count()).toBe(all - 1);
  });
});

describe("Next Up", () => {
  it("queues a card with what it showed, across a reload, and takes it off again", async () => {
    await session.open("/explore");
    const button = cards(session.page).nth(1).locator(".bo-queue-button");
    await button.click();
    await session.page.getByText("Added to Next Up").waitFor();
    const queue = await session.stored<Queue>("bo:queue");
    expect(queue?.albums).toMatchObject([
      {
        id: secondShown.id,
        meta: {
          title: secondShown.title,
          creator: secondShown.user,
          videos: secondShown.videos,
          images: secondShown.images,
        },
      },
    ]);
    await session.page.reload();
    await expect.poll(() => button.getAttribute("aria-pressed")).toBe("true");
    await button.click();
    await expect.poll(async () => (await session.stored<Queue>("bo:queue"))?.albums).toEqual([]);
  });
});
