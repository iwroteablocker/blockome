/** The way out in a real Firefox: Raw by choice, Raw as a fallback, and the dev capture button. */

import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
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
  const NOTICE = "Erome asks you to accept its age notice first.";
  const enter = () => session.page.getByRole("button", { name: "Enter" });

  beforeEach(() => session.context.clearCookies());

  it("is never covered or answered for the user", async () => {
    await session.open("/explore?notice=1");
    await session.page.getByText(NOTICE).waitFor();
    expect(await enter().isVisible()).toBe(true);
    expect(await nativePage()).toMatchObject({ isVisible: true });
    expect(session.mock.requests).not.toContain("POST /user/disclaimer");
  });

  it.each([
    ["a list, when it goes in place", "/explore?notice=1", ".bo-card"],
    ["a list, when the page loads again", "/explore?notice=reload", ".bo-card"],
    ["an album, when it goes in place", "/a/mk000001?notice=1", ".bo-rail"],
    ["an album, when the page loads again", "/a/mk000001?notice=reload", ".bo-rail"],
  ])("gives way to the shell without another tap on %s", async (_name, path, content) => {
    await session.open(path);
    await session.page.getByText(NOTICE).waitFor();
    await enter().click();
    await session.page.locator(content).first().waitFor();
    expect(await nativePage()).toMatchObject({ isVisible: false, scrolls: false });
    expect(await session.page.locator(".bo-raw-return").count()).toBe(0);
  });

  it("leaves the first frame after it to the shell, not to Erome's page", async () => {
    await session.open("/explore?notice=1");
    await session.page.getByText(NOTICE).waitFor();
    const visibility = await session.page.evaluate(async () => {
      document.querySelector("#disclaimer")?.remove();
      await new Promise(requestAnimationFrame);
      return getComputedStyle(document.body).visibility;
    });
    expect(visibility).toBe("hidden");
  });

  it.each([
    ["in place", "/explore?notice=1"],
    ["by loading the page again", "/explore?notice=reload"],
  ])("keeps a Raw the user chose when it goes %s", async (_name, path) => {
    await session.open("/explore");
    await toRaw();
    await session.open(path);
    await enter().click();
    await enter().waitFor({ state: "detached" });
    await session.page.getByRole("button", { name: "Back to block-ome" }).waitFor();
    // The shell would be up by the next frame, as the test above shows.
    await session.page.evaluate(() => new Promise(requestAnimationFrame));
    expect(await nativePage()).toMatchObject({ isVisible: true });
    expect(await cards(session.page).count()).toBe(0);
    await toShell();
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
