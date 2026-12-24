/** Where the reel's top-left button leads: back to whatever lies under the album. */

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { button, fullscreenSettled, reel } from "./reel";
import { cards, launchShell, nav, sheet } from "./shell";
import type { ShellSession } from "./shell";

const PROFILE = "/creator-04";

let session: ShellSession;

const address = () => {
  const { pathname, search } = new URL(session.page.url());
  return `${pathname}${search}`;
};
const openList = async (url: string) => {
  await session.open(url);
  await cards(session.page).first().waitFor();
};
const openCard = async () => {
  // The list under a Library screen stays in the page, hidden.
  await session.page.locator(".bo-card-media:visible").first().click();
  await reel(session.page).locator(".bo-rail").waitFor();
  await fullscreenSettled(session.page);
};
const rawAndBack = async () => {
  await button(session.page, "Show Erome's own page").click();
  await session.page.locator("h1.album-title-page").waitFor();
  await button(session.page, "Back to block-ome").click();
  await reel(session.page).locator(".bo-rail").waitFor();
  await fullscreenSettled(session.page);
};
const openAndCloseSheet = async () => {
  await button(session.page, /^Activity/).click();
  await sheet(session.page).waitFor();
  await button(session.page, "Close").last().click();
  await sheet(session.page).waitFor({ state: "detached" });
};
const leave = async () => {
  await button(session.page, "Leave the reel").click();
  await reel(session.page).waitFor({ state: "detached" });
  await cards(session.page).first().waitFor();
};
/** As Erome's own link does it, so that the browser names the page it came from. */
const followAlbumLink = async (referrerPolicy: "" | "no-referrer") => {
  await Promise.all([
    session.page.waitForURL("**/a/*"),
    session.page.evaluate((policy) => {
      const link = document.querySelector<HTMLAnchorElement>("#albums a.album-link");
      if (!link) throw new Error("no album on this page");
      link.referrerPolicy = policy as ReferrerPolicy;
      link.click();
    }, referrerPolicy),
  ]);
  await reel(session.page).locator(".bo-rail").waitFor();
};

beforeAll(async () => {
  session = await launchShell();
});

afterAll(async () => {
  await session?.close();
  expect(session.errors).toEqual([]);
});

describe("the top-left button of the reel", () => {
  it.each([PROFILE, "/search?q=meadow", "/explore/new"])(
    "leads back to %s after sheets and a visit to Raw",
    async (list) => {
      await openList(list);
      await openCard();
      await openAndCloseSheet();
      await rawAndBack();
      await openAndCloseSheet();
      await leave();
      expect(address()).toBe(list);
    },
  );

  it("leads back to the Library after a visit to Raw", async () => {
    await openList(PROFILE);
    await cards(session.page).first().locator(".bo-card-more").click();
    await sheet(session.page).getByRole("button", { name: /^Save/ }).first().click();
    await sheet(session.page).getByRole("checkbox").first().click();
    await openList(PROFILE);
    await nav(session.page, "Library").click();
    await session.page.locator(".bo-collection button").first().click();
    await session.page.getByRole("button", { name: "Play all" }).waitFor();
    await openCard();
    await rawAndBack();
    await button(session.page, "Leave the reel").click();
    await reel(session.page).waitFor({ state: "detached" });
    await session.page.getByRole("heading", { name: "Library" }).waitFor();
    expect(address()).toBe(PROFILE);
  });

  it("leads back from an album's own page to the list, sheets or not", async () => {
    await openList(PROFILE);
    await followAlbumLink("");
    await openAndCloseSheet();
    await leave();
    expect(address()).toBe(PROFILE);
  });

  it("finds the list this tab showed where the browser names no referrer", async () => {
    await openList(PROFILE);
    await followAlbumLink("no-referrer");
    expect(await session.page.evaluate(() => document.referrer)).toBe("");
    await openAndCloseSheet();
    await leave();
    expect(address()).toBe(PROFILE);
  });
});
