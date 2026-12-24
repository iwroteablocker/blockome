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
type Entry = (typeof withClips)[0];
const [firstShown, secondShown] = withClips as [Entry, Entry];

/** History shards holding these marks, made before any page of this run opened. */
const marked = (entries: readonly (readonly [Entry, 1 | 2])[]) => {
  const shards: Record<string, HistoryShard> = Object.fromEntries(
    firstPage.map(({ id }) => [shardKey(id), {}]),
  );
  for (const [{ id }, state] of entries) (shards[shardKey(id)] as HistoryShard)[id] = [state, 1];
  return shards;
};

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

describe("what the user has dealt with", () => {
  const [fresh, seen, opened, alsoFresh, blocked, highlighted] = withClips as [
    Entry,
    Entry,
    Entry,
    Entry,
    Entry,
    Entry,
  ];
  /** Dimming rather than hiding leaves every album of the page in the grid, in order. */
  const card = (entry: Entry) =>
    cards(session.page).nth(firstPage.findIndex(({ id }) => id === entry.id));
  const look = (entry: Entry) =>
    card(entry).evaluate((element) => {
      const style = (selector: string) =>
        getComputedStyle(element.querySelector(selector) as Element);
      return {
        picture: `${style(".bo-card-media img").filter} ${style(".bo-card-media img").opacity}`,
        title: style(".bo-card-creator b").opacity,
        badge: element.querySelector(".bo-card-opened")?.textContent ?? null,
      };
    });
  /** Pairs of the card's parts that lie over each other. */
  const collisions = (entry: Entry) =>
    card(entry).evaluate((element) => {
      const parts = [".bo-card-detail", ".bo-card-opened", ".bo-card-more > span", "b", "small"];
      const boxes = [...parts, ".bo-queue-button > span"].flatMap((selector) => {
        const part = element.querySelector(selector);
        return part ? [{ selector, box: part.getBoundingClientRect() }] : [];
      });
      return boxes.flatMap(({ selector, box }, at) =>
        boxes
          .slice(at + 1)
          .filter(
            (other) =>
              box.left < other.box.right &&
              other.box.left < box.right &&
              box.top < other.box.bottom &&
              other.box.top < box.bottom,
          )
          .map((other) => `${selector} ${other.selector}`),
      );
    });

  beforeAll(async () => {
    await session.seed({
      "bo:settings": { hiddenMode: "dim" },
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
          {
            id: `highlight:user:${highlighted.user}`,
            kind: "highlight",
            on: "user",
            user: highlighted.user,
            createdAt: 0,
          },
        ],
      },
      ...marked([
        [seen, 1],
        [opened, 2],
        [blocked, 1],
        [highlighted, 1],
      ]),
    });
    await session.open("/explore");
    await cards(session.page).first().waitFor();
  });

  afterAll(async () => {
    await session.seed({ "bo:settings": {}, "bo:rules": { rules: [] }, ...marked([]) });
    await session.page.setViewportSize(VIEWPORT);
    await session.open("/explore");
    await cards(session.page).first().waitFor();
  });

  it("sets seen and opened cards apart from fresh ones, and blocked ones stay blocked", async () => {
    const clear = { picture: "none 1", title: "1", badge: null };
    expect(await look(fresh)).toEqual(clear);
    expect(await look(alsoFresh)).toEqual(clear);
    expect(await look(seen)).toEqual({
      picture: "brightness(0.5) saturate(0.45) 1",
      title: "0.55",
      badge: null,
    });
    expect(await look(opened)).toEqual({
      picture: "brightness(0.28) grayscale(0.6) 1",
      title: "0.55",
      badge: "Opened",
    });
    expect((await look(blocked)).picture).toBe("grayscale(1) 0.16");
    await expect
      .poll(() => card(highlighted).getAttribute("class"))
      .toContain("is-highlight is-seen");
    const frame = await card(highlighted)
      .locator(".bo-card-media")
      .evaluate((media) => {
        const { boxShadow, zIndex } = getComputedStyle(media, "::before");
        return { boxShadow, zIndex };
      });
    expect(frame).toEqual({ boxShadow: "rgb(245, 158, 11) 0px 0px 0px 3px inset", zIndex: "1" });
    expect(
      await card(highlighted)
        .locator("em")
        .evaluate((em) => em.checkVisibility()),
    ).toBe(true);
  });

  it.each([320, 390, 1440])("keeps the badge clear of everything at %d px", async (width) => {
    await session.page.setViewportSize({ width, height: width > 700 ? 900 : VIEWPORT.height });
    await expect
      .poll(async () => (await boxes(1))[0]?.width)
      .toBeCloseTo(width > 700 ? (width - 10) / 6 : (width - 2) / 2, 0);
    for (const entry of [fresh, seen, opened, blocked, highlighted]) {
      expect(await collisions(entry)).toEqual([]);
    }
    expect(await overflow(session.page)).toBe(0);
    await session.screenshot(`ux-feed-marks-${width}.png`);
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
