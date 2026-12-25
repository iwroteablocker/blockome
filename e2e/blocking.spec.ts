/** Blocking in a real Firefox: the Block / Filter sheet, long press, Undo, and the Rules sheet. */

import { afterAll, beforeEach, describe, expect, it, beforeAll } from "vitest";
import type { MockAlbum } from "../mock/server.mjs";
import { censoredLabel } from "../src/dev/censor";
import { createRule } from "../src/domain/rules";
import type { RuleInput } from "../src/domain/rules";
import type { Queue, RulesDoc, Settings } from "../src/domain/schema";
import { tokenizeTitle } from "../src/domain/tokenize";
import { FIREFOX_LONG_PRESS_MS } from "./firefox";
import { albumRange, cards, launchShell, overflow, pill, sheet, snackbar, undo } from "./shell";
import type { ShellSession } from "./shell";

const HOLD_MS = 420;
/** The sheet's slide up, after which its buttons are where they stay. */
const SHEET_ENTRANCE_MS = 450;

let session: ShellSession;

const firstPage = albumRange(1, 36);
const shown = firstPage.filter((entry) => entry.videos > 0);
const first = shown[0] as MockAlbum;
const PHOTO_ONLY = firstPage.length - shown.length;

const word = (value: string) => censoredLabel("word", value);
const hiddenBy = (matches: (entry: MockAlbum) => boolean) =>
  `${PHOTO_ONLY + shown.filter(matches).length} hidden · Rules`;
const pillText = () => pill(session.page).textContent();
const ruleIds = async () =>
  ((await session.stored<RulesDoc>("bo:rules"))?.rules ?? []).map((rule) => rule.id);
const openFirstSheet = async () => {
  await cards(session.page).first().locator(".bo-card-more").click();
  await sheet(session.page).waitFor();
};
/** Middle of the first card's picture, clear of its three corner buttons. */
const firstPicture = async () => {
  const box = await cards(session.page).first().locator(".bo-card-media").boundingBox();
  if (!box) throw new Error("no card on screen");
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

beforeAll(async () => {
  session = await launchShell();
});

beforeEach(async () => {
  await session.seed({ "bo:rules": { rules: [] } });
  await session.open("/explore");
  await cards(session.page).first().waitFor();
  expect(await pillText()).toBe("9 hidden · Rules");
});

afterAll(async () => {
  await session?.close();
  expect(session.errors).toEqual([]);
});

describe("Block / Filter", () => {
  it("blocks the creator in one tap, closes, and undoes", async () => {
    await openFirstSheet();
    await session.screenshot("block-filter-390.png");
    expect(await overflow(session.page)).toBe(0);
    await sheet(session.page)
      .getByRole("button", { name: /^Block creator-/ })
      .click();
    await sheet(session.page).waitFor({ state: "detached" });
    await expect.poll(pillText).toBe(hiddenBy((entry) => entry.user === first.user));
    const blocked = firstPage.filter((entry) => entry.user === first.user).length;
    expect(await snackbar(session.page).textContent()).toContain(`· ${blocked} albums hidden`);
    expect(await ruleIds()).toEqual([`block:user:${first.user}`]);
    await undo(session.page);
    await expect.poll(pillText).toBe("9 hidden · Rules");
  });

  it("hides one album in one tap, closes, and undoes", async () => {
    await openFirstSheet();
    await sheet(session.page).getByRole("button", { name: "Hide this album" }).click();
    await sheet(session.page).waitFor({ state: "detached" });
    await expect.poll(pillText).toBe(hiddenBy((entry) => entry === first));
    expect(await ruleIds()).toEqual([`block:album:${first.id}`]);
    await undo(session.page);
    await expect.poll(() => cards(session.page).count()).toBe(shown.length);
  });

  it("blocks title words one after another with the sheet open, each with its own Undo", async () => {
    const [one, two] = tokenizeTitle(first.title).slice(-2) as [string, string];
    await openFirstSheet();
    const chip = (value: string) =>
      sheet(session.page).getByRole("button", { name: new RegExp(`lock ${word(value)},`) });
    await chip(one).click();
    await expect.poll(() => chip(one).getAttribute("aria-pressed")).toBe("true");
    await chip(two).click();
    await expect.poll(() => chip(two).getAttribute("aria-pressed")).toBe("true");
    expect(await ruleIds()).toEqual([`block:word:title:${one}`, `block:word:title:${two}`]);
    await session.screenshot("block-words-390.png");
    await undo(session.page);
    await expect.poll(ruleIds).toEqual([`block:word:title:${one}`]);
    expect(await sheet(session.page).count()).toBe(1);
    await sheet(session.page).getByRole("button", { name: "Done" }).click();
    await expect.poll(pillText).toBe(hiddenBy((entry) => tokenizeTitle(entry.title).includes(one)));
  });

  it("offers an album's tags once its page has been opened, and keeps the sheet open", async () => {
    await openFirstSheet();
    await sheet(session.page).getByText("Erome shows tags only on the album's own page.").waitFor();
    await session.open(`/a/${first.id}`);
    await expect.poll(() => session.stored("bo:tags")).toBeDefined();
    await session.open("/explore");
    await openFirstSheet();
    const tag = first.tags[0] as string;
    const chips = sheet(session.page).locator(".bo-chip-wrap").last().getByRole("button");
    expect(await chips.count()).toBe(first.tags.length);
    await chips.first().click();
    await expect.poll(ruleIds).toEqual([`block:tag:${tag}`]);
    expect(await sheet(session.page).count()).toBe(1);
    // Only the opened album: the others that carry the tag have never shown it.
    await expect.poll(pillText).toBe(hiddenBy((entry) => entry === first));
    await undo(session.page);
    await expect.poll(ruleIds).toEqual([]);
  });

  it("highlights the creator and a title word from the card, with the sheet open", async () => {
    await openFirstSheet();
    const inSheet = (name: string | RegExp) => sheet(session.page).getByRole("button", { name });
    await sheet(session.page)
      .getByRole("group", { name: "Kind of rule" })
      .getByRole("button", { name: "Highlight" })
      .click();
    await inSheet(/^Highlight creator-/).click();
    await inSheet(/^Stop highlighting creator-/).waitFor();
    const [last] = tokenizeTitle(first.title).slice(-1) as [string];
    await inSheet(new RegExp(`^Highlight ${word(last)},`)).click();
    await expect
      .poll(ruleIds)
      .toEqual([`highlight:user:${first.user}`, `highlight:word:title:${last}`]);
    await session.screenshot("card-highlight-390.png");
    expect(await pillText()).toBe("9 hidden · Rules");
    await undo(session.page);
    await expect.poll(ruleIds).toEqual([`highlight:user:${first.user}`]);
    await inSheet("Done").click();
    await session.page.locator(".bo-card.is-highlight").first().waitFor();
  });

  it("queues the album without closing", async () => {
    await openFirstSheet();
    await sheet(session.page)
      .getByRole("button", { name: /\+ Next Up/ })
      .click();
    await sheet(session.page)
      .getByRole("button", { name: /In Next Up/ })
      .waitFor();
    await undo(session.page);
    await sheet(session.page)
      .getByRole("button", { name: /\+ Next Up/ })
      .waitFor();
  });

  it("closes on the browser's Back and stays on the page", async () => {
    await openFirstSheet();
    await session.page.evaluate(() => history.back());
    await sheet(session.page).waitFor({ state: "detached" });
    expect(new URL(session.page.url()).pathname).toBe("/explore");
    expect(await cards(session.page).count()).toBe(shown.length);
  });
});

describe("long press", () => {
  const expectOnlyTheSheet = async () => {
    await session.page.waitForTimeout(300);
    expect(await sheet(session.page).count()).toBe(1);
    expect(new URL(session.page.url()).pathname).toBe("/explore");
    expect(await ruleIds()).toEqual([]);
    expect((await session.stored<Queue>("bo:queue"))?.albums ?? []).toEqual([]);
  };

  it("opens the sheet under a held mouse button, and letting go opens nothing else", async () => {
    const { x, y } = await firstPicture();
    await session.page.mouse.move(x, y);
    await session.page.mouse.down();
    await sheet(session.page).waitFor({ timeout: HOLD_MS * 4 });
    await session.page.mouse.up();
    await expectOnlyTheSheet();
    // The hold must not swallow the next tap on the same card.
    await sheet(session.page).getByRole("button", { name: "Done" }).click();
    await session.page.mouse.click(x, y);
    await session.page.waitForURL(`**/a/${first.id}`);
  });

  it("opens the sheet under a finger, before and in place of Firefox's own long press", async () => {
    const point = await firstPicture();
    await session.touch("down", point);
    await sheet(session.page).waitFor({ timeout: FIREFOX_LONG_PRESS_MS });
    await session.page.waitForTimeout(FIREFOX_LONG_PRESS_MS);
    await session.touch("up", point);
    await expectOnlyTheSheet();
    await sheet(session.page).getByRole("button", { name: "Done" }).click();
    await session.touch("down", point);
    await session.touch("up", point);
    await session.page.waitForURL(`**/a/${first.id}`);
  });

  it("ignores the click Firefox sends when the finger lifts over the sheet that just opened", async () => {
    const { x } = await firstPicture();
    await openFirstSheet();
    await session.page.waitForTimeout(SHEET_ENTRANCE_MS);
    const tile = await sheet(session.page)
      .getByRole("button", { name: /\+ Next Up/ })
      .boundingBox();
    await sheet(session.page).getByRole("button", { name: "Done" }).click();
    const point = { x, y: (tile?.y ?? 0) + (tile?.height ?? 0) / 2 };
    await session.touch("down", point);
    await sheet(session.page).waitFor();
    // Past the sheet's entrance, so its Next Up tile lies right under the finger.
    await session.page.waitForTimeout(SHEET_ENTRANCE_MS);
    await session.touch("up", point);
    await expectOnlyTheSheet();
    await session.touch("down", point);
    await session.touch("up", point);
    await sheet(session.page)
      .getByRole("button", { name: /In Next Up/ })
      .waitFor();
  });

  it("leaves the secondary mouse button alone", async () => {
    const { x, y } = await firstPicture();
    await session.page.mouse.move(x, y);
    await session.page.mouse.down({ button: "right" });
    await session.page.waitForTimeout(HOLD_MS * 2);
    await session.page.mouse.up({ button: "right" });
    expect(await sheet(session.page).count()).toBe(0);
  });

  it("stays a scroll when the finger moves", async () => {
    const { x, y } = await firstPicture();
    await session.page.mouse.move(x, y);
    await session.page.mouse.down();
    await session.page.mouse.move(x, y - 40, { steps: 4 });
    await session.page.waitForTimeout(HOLD_MS * 2);
    expect(await sheet(session.page).count()).toBe(0);
    await session.page.mouse.move(2, 2);
    await session.page.mouse.up();
  });
});

describe("Rules", () => {
  const openRules = async () => {
    await pill(session.page).click();
    await sheet(session.page).waitFor();
  };
  const inSheet = (name: string | RegExp) =>
    sheet(session.page).getByRole("button", { name, exact: typeof name === "string" });
  const field = (name: string) => sheet(session.page).getByRole("textbox", { name });
  const view = (name: "Block" | "Highlight" | "Options") =>
    sheet(session.page)
      .getByRole("group", { name: "Rules shown" })
      .getByRole("button", { name: new RegExp(`^${name}`) });
  const group = (name: string) =>
    sheet(session.page)
      .getByRole("group", { name: "Kind of rule" })
      .getByRole("button", { name: new RegExp(`^${name}`) });
  const groupTexts = () =>
    sheet(session.page)
      .getByRole("group", { name: "Kind of rule" })
      .getByRole("button")
      .allTextContents();
  const submit = () => sheet(session.page).locator(".bo-rule-form button");
  const add = async (kind: string, label: string, value: string) => {
    await group(kind).click();
    await field(label).fill(value);
    await submit().click();
    await expect.poll(() => field(label).inputValue()).toBe("");
  };
  const seedRules = (inputs: RuleInput[]) =>
    session.seed({ "bo:rules": { rules: inputs.map((input, at) => createRule(input, at)) } });

  it("adds word, creator and tag rules by typing, each in its own list, and removes them", async () => {
    await openRules();
    await add("Words", "Find or block a word", "Granite");
    await add("Creators", "Find or block a creator", "@Creator-05");
    await add("Tags", "Find or block a tag", "#Harbor");
    await expect
      .poll(ruleIds)
      .toEqual(["block:word:title:granite", "block:user:creator-05", "block:tag:harbor"]);
    await expect.poll(groupTexts).toEqual(["Words 1", "Creators 1", "Tags 1", "Albums 0"]);
    expect(await overflow(session.page)).toBe(0);
    await expect
      .poll(pillText)
      .toBe(
        hiddenBy(
          (entry) => entry.user === "creator-05" || tokenizeTitle(entry.title).includes("granite"),
        ),
      );
    await group("Words").click();
    await inSheet(/^Unblock word-/).click();
    await group("Creators").click();
    await inSheet(/^Unblock @creator-/).click();
    await expect.poll(ruleIds).toEqual(["block:tag:harbor"]);
    await undo(session.page);
    await expect.poll(async () => (await ruleIds()).length).toBe(2);
  });

  it("narrows a long list while typing, and counts where else the text is found", async () => {
    await seedRules([
      ...Array.from({ length: 60 }, (_, at): RuleInput => {
        return { kind: "block", on: "word", word: `pebble${at}`, scope: "title" };
      }),
      { kind: "block", on: "word", word: "orbit", scope: "title" },
      { kind: "block", on: "user", user: "orbiter" },
      { kind: "block", on: "userWord", user: "creator-03", word: "orbit" },
      { kind: "block", on: "album", albumId: first.id, title: first.title },
      { kind: "highlight", on: "word", word: "lantern", scope: "titleAndUser" },
    ]);
    await openRules();
    expect(await view("Block").textContent()).toBe("Block64");
    expect(await groupTexts()).toEqual(["Words 61", "Creators 2", "Tags 0", "Albums 1"]);
    await session.screenshot("rules-words-390.png");
    await sheet(session.page).getByText("Showing 60 of 61").waitFor();
    await inSheet("Show more").click();
    await expect.poll(() => sheet(session.page).locator(".bo-rule-chip").count()).toBe(61);
    await field("Find or block a word").fill("orbi");
    await expect.poll(groupTexts).toEqual(["Words 1", "Creators 2", "Tags 0", "Albums 0"]);
    expect(await sheet(session.page).locator(".bo-rule-chip").count()).toBe(1);
    await group("Creators").click();
    expect(await sheet(session.page).locator(".bo-rule-chip").count()).toBe(2);
    await group("Tags").click();
    await sheet(session.page).getByText("No rule matches").waitFor();
    await session.screenshot("rules-search-390.png");
    await field("Find or block a tag").fill("");
    await group("Albums").click();
    expect(await submit().count()).toBe(0);
    await inSheet(/^Show Album \d+ again$/).click();
    await expect.poll(async () => (await ruleIds()).length).toBe(64);
    expect(await overflow(session.page)).toBe(0);
  });

  it("adds and removes highlights without leaving the page", async () => {
    await openRules();
    await view("Highlight").click();
    expect(await groupTexts()).toEqual(["Words 0", "Creators 0"]);
    await add("Creators", "Find or highlight a creator", first.user);
    await add("Words", "Find or highlight a word", "lantern");
    await expect
      .poll(ruleIds)
      .toEqual([`highlight:user:${first.user}`, "highlight:word:title:lantern"]);
    await session.screenshot("rules-highlight-390.png");
    await inSheet(/^Stop highlighting word-/).click();
    await expect.poll(ruleIds).toEqual([`highlight:user:${first.user}`]);
    await inSheet("Done").click();
    const framed = shown.filter((entry) => entry.user === first.user).length;
    await expect.poll(() => session.page.locator(".bo-card.is-highlight").count()).toBe(framed);
    await session.screenshot("highlighted-390.png");
  });

  it("says a rule exists instead of adding it twice", async () => {
    await openRules();
    await add("Words", "Find or block a word", "granite");
    await expect.poll(ruleIds).toHaveLength(1);
    await field("Find or block a word").fill("GRANITE");
    await expect.poll(() => submit().textContent()).toBe("Blocked");
    expect(await submit().isDisabled()).toBe(true);
    await group("Creators").click();
    await field("Find or block a creator").fill("@");
    await expect.poll(() => submit().textContent()).toBe("Block");
    expect(await submit().isDisabled()).toBe(true);
  });

  it("dims blocked albums with the reason instead of hiding them, across a reload", async () => {
    await openRules();
    await add("Creators", "Find or block a creator", first.user);
    await view("Options").click();
    await session.screenshot("rules-options-390.png");
    await inSheet("Dim, show why").click();
    await expect
      .poll(async () => (await session.stored<Settings>("bo:settings"))?.hiddenMode)
      .toBe("dim");
    await sheet(session.page).getByRole("button", { name: "Done" }).click();
    await session.page.reload();
    await expect.poll(() => cards(session.page).count()).toBe(firstPage.length);
    const blocked = session.page.locator(".bo-card.is-blocked");
    const byCreator = shown.filter((entry) => entry.user === first.user).length;
    expect(await blocked.count()).toBe(PHOTO_ONLY + byCreator);
    const reason = `@${censoredLabel("creator", first.user)}`;
    expect(await blocked.locator("em", { hasText: reason }).count()).toBe(byCreator);
    expect(await blocked.locator("em", { hasText: "Photos only" }).count()).toBe(PHOTO_ONLY);
    await session.screenshot("dim-390.png");
    await openRules();
    await view("Options").click();
    await inSheet("Hide").click();
    await expect.poll(() => cards(session.page).count()).toBe(shown.length - byCreator);
    await snackbar(session.page).waitFor();
  });
});
