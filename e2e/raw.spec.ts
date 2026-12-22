/** The way out in a real Firefox: Raw by choice, Raw as a fallback, and the dev capture button. */

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fullscreenSettled } from "./reel";
import { cards, launchShell, sheet } from "./shell";
import type { ShellSession } from "./shell";

let session: ShellSession;

const toRaw = () => session.page.getByRole("button", { name: "Show Erome's own page" }).click();
const toShell = () => session.page.getByRole("button", { name: "Back to block-ome" }).click();
const nativePage = () =>
  session.page.evaluate(() => ({
    html: document.body.outerHTML,
    isVisible: getComputedStyle(document.body).visibility === "visible",
    scrolls: getComputedStyle(document.documentElement).overflowY !== "hidden",
  }));

beforeAll(async () => {
  session = await launchShell();
});

afterAll(async () => {
  await session?.close();
  expect(session.errors).toEqual([]);
});

describe("Raw", () => {
  it("shows Erome's page exactly as served, and usable", async () => {
    await session.open("/explore");
    await cards(session.page).first().waitFor();
    const served = await session.page.evaluate(async () => {
      const html = await (await fetch(location.href)).text();
      return new DOMParser().parseFromString(html, "text/html").body.outerHTML;
    });
    expect(await nativePage()).toEqual({ html: served, isVisible: false, scrolls: false });
    await toRaw();
    await expect.poll(nativePage).toEqual({ html: served, isVisible: true, scrolls: true });
    expect(await cards(session.page).count()).toBe(0);
    await session.screenshot("raw-390.png");
    await session.page.locator("#navbar").getByRole("link", { name: "New" }).click();
    await session.page.waitForURL("**/explore/new");
  });

  it("lasts for the tab until switched back, and returns to the same place", async () => {
    await session.page.getByRole("button", { name: "Back to block-ome" }).waitFor();
    expect(await cards(session.page).count()).toBe(0);
    await toShell();
    await cards(session.page).first().waitFor();
    const list = session.page.locator(".bo-page");
    await list.evaluate((element) => element.scrollTo({ top: 900 }));
    await expect.poll(() => list.evaluate((element) => element.scrollTop)).toBe(900);
    await toRaw();
    await toShell();
    await expect.poll(() => list.evaluate((element) => element.scrollTop)).toBe(900);
  });

  it.each([
    ["the wait page", "/explore?fail=interstitial", "Erome is showing its wait page."],
    ["a page it cannot read", "/no-such-page", "block-ome cannot read this page."],
  ])("steps aside by itself for %s", async (_name, path, reason) => {
    await session.open(path);
    await session.page.getByText(reason).waitFor();
    expect(await nativePage()).toMatchObject({ isVisible: true });
    await session.open("/explore");
    await cards(session.page).first().waitFor();
  });
});

describe("Erome's age notice", () => {
  it("is never covered: the shell waits until the user has accepted it", async () => {
    await session.open("/explore?notice=1");
    await session.page.getByText("Erome asks you to accept its age notice first.").waitFor();
    await session.page.getByRole("button", { name: "Enter" }).click();
    await session.page.getByRole("button", { name: "Try block-ome again" }).click();
    await cards(session.page).first().waitFor();
  });
});

describe("the dev capture button", () => {
  it("captures the album, not the list below, from a reel opened over a list", async () => {
    await session.open("/explore");
    await cards(session.page).first().locator(".bo-card-media").click();
    await session.page.locator(".bo-rail").waitFor();
    await fullscreenSettled(session.page);
    await session.page.getByRole("button", { name: "Capture DOM structure" }).last().click();
    const text = await sheet(session.page).getByRole("textbox", { name: "Structure" }).inputValue();
    expect(text).toMatch(/^page \/a\/\*\n/);
    expect(text).toContain("div.reposts");
    expect(text).not.toContain("div#albums");
  });

  it.each([
    ["Browse", "/explore", "div#albums.page-content.row"],
    ["an album page", "/a/mk000001", ".save-collection[data-target=#dialogModal]"],
  ])("captures the structure of %s without a name, id or word of it", async (_name, path, part) => {
    await session.open(path);
    await session.page.getByRole("button", { name: "Capture DOM structure" }).click();
    const text = await sheet(session.page).getByRole("textbox", { name: "Structure" }).inputValue();
    expect(text).toContain(part);
    expect(text).not.toMatch(/mk\d|creator-\d|Album \d|sunrise|harbor|meadow|lantern|granite/);
    await session.page.getByRole("button", { name: "Copy structure" }).click();
    await session.page.getByRole("button", { name: "Copied" }).waitFor();
  });
});
