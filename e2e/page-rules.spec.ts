/** Rules off for one page, and what blocks what on a list, in a real Firefox. */

import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import type { MockAlbum } from "../mock/server.mjs";
import { censoredLabel } from "../src/dev/censor";
import { createRule } from "../src/domain/rules";
import type { RuleInput } from "../src/domain/rules";
import type { RulesDoc, Settings } from "../src/domain/schema";
import { VIEWPORT } from "./firefox";
import { button, fullscreenSettled, reel } from "./reel";
import { albumRange, cards, launchShell, overflow, pill, sheet, undo } from "./shell";
import type { ShellSession } from "./shell";

const DESKTOP = { width: 1440, height: 900 };
const CREATOR = "creator-03";
/** The mock's first page of any search, Best sort. */
const RESULTS = albumRange(201, 236);
const SEARCH = "/search?q=meadow";
/** A pill's fade and the sheet's slide up, so that a picture shows where they end. */
const SETTLE_MS = 450;
/** A creator with a video album on that first page, and not the first card of it. */
const BLOCKED = (RESULTS.find((entry, at) => at > 0 && entry.videos > 0) as MockAlbum).user;

const isRuledOut = (entry: MockAlbum) => entry.videos === 0 || entry.user === BLOCKED;
const RULED_OUT = RESULTS.filter(isRuledOut).length;
const PHOTO_ONLY = RESULTS.filter((entry) => entry.videos === 0).length;

let session: ShellSession;

const chip = (name: string | RegExp) => session.page.locator(".bo-chip").filter({ hasText: name });
const cardCount = () => cards(session.page).count();
const pillText = () => pill(session.page).textContent();
/** The number on the pill while the rules are on. */
const hiddenOnPage = async () => Number.parseInt((await pillText()) ?? "", 10);
const ruleIds = async () =>
  ((await session.stored<RulesDoc>("bo:rules"))?.rules ?? []).map((rule) => rule.id);
const storedSettings = () => session.stored<Settings>("bo:settings");
const open = async (path: string) => {
  await session.open(path);
  await cards(session.page).first().waitFor();
};
const seedRules = (inputs: RuleInput[]) =>
  session.seed({ "bo:rules": { rules: inputs.map((input, at) => createRule(input, at)) } });
/**
 * Phone and desktop width. The wider grid ends sooner and so asks for the next page, which is why
 * the screenshots have their own test and no count is checked after one.
 */
const shoot = async (name: string) => {
  await session.page.waitForTimeout(SETTLE_MS);
  await session.screenshot(`page-rules-${name}-390.png`);
  await session.page.setViewportSize(DESKTOP);
  expect(await overflow(session.page)).toBe(0);
  await session.screenshot(`page-rules-${name}-1440.png`);
  await session.page.setViewportSize(VIEWPORT);
};

beforeAll(async () => {
  session = await launchShell();
});

beforeEach(async () => {
  await session.page.setViewportSize(VIEWPORT);
  await seedRules([{ kind: "block", on: "user", user: BLOCKED }]);
  await session.seed({ "bo:settings": {} });
});

afterAll(async () => {
  await session?.close();
  expect(session.errors).toEqual([]);
});

it("switches the rules off for one search page, plays what they block, and no longer", async () => {
  await open(SEARCH);
  await expect.poll(cardCount).toBe(RESULTS.length - RULED_OUT);
  const before = await storedSettings();

  await chip(`Show ${RULED_OUT} blocked`).click();
  await expect.poll(cardCount).toBe(RESULTS.length);
  expect(await chip(`Rules off (${RULED_OUT})`).getAttribute("aria-pressed")).toBe("true");
  expect(await pillText()).toBe("Rules off");
  expect(await session.page.locator(".bo-card.is-blocked").count()).toBe(0);
  expect(await storedSettings()).toEqual(before);
  expect(await ruleIds()).toEqual([`block:user:${BLOCKED}`]);
  expect(await overflow(session.page)).toBe(0);

  // The reel opens on the album before a blocked one and goes on to it, not past it.
  const at = RESULTS.findIndex((entry, index) => index > 0 && isRuledOut(entry)) - 1;
  const blocked = RESULTS[at + 1] as MockAlbum;
  await cards(session.page).nth(at).locator(".bo-card-media").click();
  await reel(session.page).locator(".bo-rail").waitFor();
  await fullscreenSettled(session.page);
  await reel(session.page).locator("button.bo-clip-line").click();
  await session.page.waitForURL(`**/a/${blocked.id}`);
  await reel(session.page).locator(".bo-rail").waitFor();
  await button(session.page, "Leave the reel").click();
  await reel(session.page).waitFor({ state: "detached" });
  expect(await chip(/^Rules off/).getAttribute("aria-pressed")).toBe("true");

  // Nothing but the blocked are taken off again, however many pages have come in meanwhile.
  await chip(/^Rules off/).click();
  await chip(/^Show \d+ blocked$/).waitFor();
  await expect.poll(async () => (await cardCount()) + (await hiddenOnPage())).toBeGreaterThan(0);
  await expect.poll(async () => ((await cardCount()) + (await hiddenOnPage())) % 36).toBe(0);
  expect(await session.page.locator(".bo-card.is-blocked").count()).toBe(0);

  // Another list, and this one anew, start with the rules on.
  await chip(/^Show \d+ blocked$/).click();
  await open("/search?q=harbor");
  await chip(`Show ${RULED_OUT} blocked`).waitFor();
  await open(SEARCH);
  await expect.poll(cardCount).toBe(RESULTS.length - RULED_OUT);
  await open("/explore");
  expect(await chip(/blocked|Rules|Bypass/).count()).toBe(0);
});

it("switches the rules off on a profile, and queues only what they let through", async () => {
  await seedRules([{ kind: "block", on: "user", user: CREATOR }]);
  await session.open(`/${CREATOR}`);
  // The creator's own albums are blocked; reposts keep their creators' names.
  await chip(/^Show \d+ blocked$/).waitFor();
  await cards(session.page).first().waitFor();
  const ruled = await cardCount();

  await chip(/^Show \d+ blocked$/).click();
  await chip(/^Rules off \(\d+\)$/).waitFor();
  await expect.poll(cardCount).toBeGreaterThan(ruled);
  expect(await pillText()).toBe("Rules off");
  // Every card shows, but the bulk queue takes only those the rules let through.
  await expect
    .poll(async () => {
      const off = (await chip(/^Rules off/).textContent()) ?? "";
      const allowed = (await cardCount()) - Number.parseInt(off.replace(/\D/g, ""), 10);
      const queue = session.page.getByRole("button", { name: /^Queue \d+ unopened/ });
      return (await queue.textContent()) === `Queue ${allowed} unopened albums`;
    })
    .toBe(true);

  // Under the top bar, the switch stays in reach however far the page scrolls.
  await session.page.locator(".bo-page").evaluate((page) => page.scrollTo({ top: 1200 }));
  await chip(/^Rules off/).click();
  await chip(/^Show \d+ blocked$/).waitFor();
  expect(await ruleIds()).toEqual([`block:user:${CREATOR}`]);
});

it("says which rule blocks what, censored, and lifts or dims from there", async () => {
  const hidden = RESULTS.find((entry) => entry.videos > 0 && entry.user !== BLOCKED) as MockAlbum;
  await seedRules([
    { kind: "block", on: "user", user: BLOCKED },
    { kind: "block", on: "album", albumId: hidden.id, title: hidden.title },
  ]);
  await open(SEARCH);
  const byCreator = RESULTS.filter((entry) => entry.videos > 0 && entry.user === BLOCKED).length;
  const total = PHOTO_ONLY + byCreator + 1;
  await pill(session.page).click();

  const breakdown = sheet(session.page).getByRole("region", { name: "Blocked on this page" });
  const rows = () => breakdown.locator(".bo-rule-row b").allTextContents();
  const creator = `Creator @${censoredLabel("creator", BLOCKED)}`;
  await expect
    .poll(rows)
    .toEqual([`Photos only · ${PHOTO_ONLY}`, `${creator} · ${byCreator}`, "Hidden album · 1"]);
  expect(await breakdown.textContent()).not.toContain(BLOCKED);
  expect(await breakdown.textContent()).not.toContain(hidden.title);

  await breakdown.getByRole("button", { name: `Remove: ${creator}` }).click();
  await expect.poll(rows).toEqual([`Photos only · ${PHOTO_ONLY}`, "Hidden album · 1"]);
  await undo(session.page);
  await expect.poll(async () => (await rows()).length).toBe(3);

  await breakdown.getByRole("button", { name: "Allow: Photos only" }).click();
  await expect.poll(async () => (await storedSettings())?.videosOnly).toBe(false);
  await expect.poll(async () => (await rows()).some((row) => row.startsWith("Photos"))).toBe(false);
  await undo(session.page);
  await expect.poll(async () => (await storedSettings())?.videosOnly).toBe(true);

  const dim = breakdown.getByRole("switch", { name: "Dim & show why" });
  await dim.click();
  await expect.poll(() => dim.getAttribute("aria-checked")).toBe("true");
  await sheet(session.page).getByRole("button", { name: "Done" }).click();
  await expect.poll(() => session.page.locator(".bo-card.is-blocked").count()).toBe(total);

  // Badges need the rules: asking for them ends the page's bypass.
  await chip(`Show ${total} blocked`).click();
  await expect.poll(() => session.page.locator(".bo-card.is-blocked").count()).toBe(0);
  await pill(session.page).click();
  expect(await dim.getAttribute("aria-checked")).toBe("false");
  await dim.click();
  await expect.poll(() => dim.getAttribute("aria-checked")).toBe("true");
  expect((await storedSettings())?.hiddenMode).toBe("dim");
  await sheet(session.page).getByRole("button", { name: "Done" }).click();
  await expect.poll(() => session.page.locator(".bo-card.is-blocked").count()).toBe(total);
  expect(await chip(`Show ${total} blocked`).getAttribute("aria-pressed")).toBe("false");
});

it("pictures the switch off and on, and the breakdown, at both widths", async () => {
  for (const [path, name] of [
    [SEARCH, "search"],
    [`/${CREATOR}`, "profile"],
  ] as const) {
    await seedRules([{ kind: "block", on: "user", user: name === "search" ? BLOCKED : CREATOR }]);
    await open(path);
    await chip(/^Show \d+ blocked$/).waitFor();
    await shoot(`${name}-on`);
    await open(path);
    await chip(/^Show \d+ blocked$/).click();
    await chip(/^Rules off/).waitFor();
    await shoot(`${name}-off`);
  }
  await seedRules([
    { kind: "block", on: "user", user: BLOCKED },
    { kind: "block", on: "word", word: "harbor", scope: "title" },
  ]);
  await open(SEARCH);
  await pill(session.page).click();
  const breakdown = sheet(session.page).getByRole("region", { name: "Blocked on this page" });
  await breakdown.waitFor();
  await shoot("breakdown");
  await breakdown.getByRole("switch", { name: "Dim & show why" }).click();
  await sheet(session.page).getByRole("button", { name: "Done" }).click();
  await session.page.locator(".bo-card.is-blocked").first().waitFor();
  await open(SEARCH);
  await session.page.locator(".bo-card.is-blocked").first().waitFor();
  await shoot("dimmed");
});
