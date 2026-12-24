/** A creator's page in a real Firefox: queue, star and follow, reposts, blocking the creator. */

import { afterAll, beforeAll, expect, it } from "vitest";
import { censoredLabel } from "../src/dev/censor";
import type { Library, Queue } from "../src/domain/schema";
import { cards, launchShell, overflow, pill, sheet, undo } from "./shell";
import type { ShellSession } from "./shell";

const CREATOR = "creator-03";

let session: ShellSession;

const tile = (name: RegExp) => session.page.getByRole("button", { name });
const profiles = async () =>
  ((await session.stored<Queue>("bo:queue"))?.profiles ?? []).map((row) => row.name);
const starred = async () => (await session.stored<Library>("bo:lib"))?.starredCreators ?? [];

beforeAll(async () => {
  session = await launchShell();
  await session.open(`/${CREATOR}`);
  await cards(session.page).first().waitFor();
});

afterAll(async () => {
  await session?.close();
  expect(session.errors).toEqual([]);
});

it("queues the profile and stars the creator separately, and both last across a reload", async () => {
  await tile(/^\+ Next Up/).click();
  await expect.poll(profiles).toEqual([CREATOR]);
  expect(await starred()).toEqual([]);
  await tile(/^Star creator/).click();
  await expect.poll(starred).toEqual([CREATOR]);
  await session.page.reload();
  await expect.poll(() => tile(/^In Next Up/).getAttribute("aria-pressed")).toBe("true");
  expect(await tile(/^Starred/).getAttribute("aria-pressed")).toBe("true");
  await session.page.getByText("Next Up is a to-do list").waitFor();
  expect(await overflow(session.page)).toBe(0);
  await session.screenshot("profile-390.png");
  await tile(/^In Next Up/).click();
  await expect.poll(profiles).toEqual([]);
  expect(await starred()).toEqual([CREATOR]);
});

it("follows on Erome and stars with it, and takes both back", async () => {
  const start = session.mock.requests.length;
  const posts = () =>
    session.mock.requests.slice(start).filter((line) => line.startsWith("POST /user/"));
  await tile(/^Starred/).click();
  await tile(/^Star creator/).click();
  await expect.poll(starred).toEqual([CREATOR]);
  // A star is the user's own: neither tap told Erome anything.
  expect(posts()).toEqual([]);
  await tile(/^Starred/).click();
  await expect.poll(starred).toEqual([]);

  await session.screenshot("profile-follow-390.png");
  await tile(/^Follow(?!ing)/).click();
  await expect.poll(() => tile(/^Following/).getAttribute("aria-pressed")).toBe("true");
  expect(posts()).toEqual(["POST /user/follow/1000003"]);
  expect(await starred()).toEqual([CREATOR]);
  expect(await overflow(session.page)).toBe(0);
  await session.screenshot("profile-following-390.png");

  await undo(session.page);
  await tile(/^Follow(?!ing)/).waitFor();
  await expect.poll(starred).toEqual([]);

  await tile(/^Follow(?!ing)/).click();
  await tile(/^Following/).waitFor();
  await session.page.getByRole("button", { name: "Show Erome's own page" }).click();
  await session.page.getByRole("button", { name: "Back to block-ome" }).click();
  await tile(/^Following/).waitFor();
  await session.page.reload();
  await tile(/^Following/).click();
  await tile(/^Follow(?!ing)/).waitFor();
  expect(posts().at(-1)).toBe("POST /user/unfollow/1000003");
  await expect.poll(starred).toEqual([]);
});

it("says why a follow did not go through, and sends nothing for a guest", async () => {
  session.mock.failNext("/user/follow/", "419");
  await tile(/^Follow(?!ing)/).click();
  await session.page.getByText("Nothing changed. Erome wants this page reloaded first.").waitFor();
  expect(await tile(/^Follow(?!ing)/).getAttribute("aria-pressed")).toBe("false");
  session.mock.setGuest(true);
  await session.page.reload();
  const start = session.mock.requests.length;
  await tile(/^Follow(?!ing)/).click();
  await session.page.getByText("Log in on Erome first.").waitFor();
  expect(session.mock.requests.slice(start).filter((line) => line.startsWith("POST"))).toEqual([]);
  session.mock.setGuest(false);
  await session.open("/creator-00");
  await cards(session.page).first().waitFor();
  expect(await tile(/^Follow/).count()).toBe(0);
  await session.open(`/${CREATOR}`);
  await cards(session.page).first().waitFor();
});

it("queues every unopened album the rules let through, as one undoable step", async () => {
  const count = await cards(session.page).count();
  await tile(/^Queue \d+ unopened albums/).click();
  const queued = async () => (await session.stored<Queue>("bo:queue"))?.albums.length;
  await expect.poll(queued).toBe(count);
  await tile(/^Nothing unopened to queue/).waitFor();
  await undo(session.page);
  await expect.poll(queued).toBe(0);
});

it("credits a repost to its own creator, so blocking the profile keeps the reposts", async () => {
  await session.page.getByRole("button", { name: "Posts", exact: true }).click();
  await session.page.waitForURL("**?t=posts");
  await cards(session.page).first().waitFor();
  await session.page.getByRole("button", { name: "All", exact: true }).click();
  await session.page.waitForURL(`**/${CREATOR}`);
  await cards(session.page).first().waitFor();

  await session.page.getByRole("button", { name: "Block", exact: true }).click();
  await session.page.getByRole("button", { name: "Unblock", exact: true }).waitFor();
  const captions = await cards(session.page).locator(".bo-card-creator small").allTextContents();
  expect(captions.length).toBeGreaterThan(0);
  expect(captions).not.toContain(censoredLabel("creator", CREATOR));

  await cards(session.page).first().locator(".bo-card-more").click();
  await sheet(session.page)
    .getByRole("button", { name: `Block ${captions[0]}` })
    .waitFor();
  await sheet(session.page).getByRole("button", { name: "Done" }).click();
  await session.page.getByRole("button", { name: "Unblock", exact: true }).click();
  // Blocking emptied the first page, so more pages came in; only photo albums stay hidden.
  const albumsPerPage = 36;
  await expect
    .poll(async () => {
      const hidden = Number.parseInt((await pill(session.page).textContent()) ?? "", 10);
      return (hidden + (await cards(session.page).count())) % albumsPerPage;
    })
    .toBe(0);
  await expect
    .poll(async () =>
      (await cards(session.page).locator(".bo-card-creator small").allTextContents()).includes(
        censoredLabel("creator", CREATOR),
      ),
    )
    .toBe(true);
});

it("opens the creator of a card in Browse", async () => {
  await session.open("/explore");
  await cards(session.page).first().locator(".bo-card-creator").click();
  await session.page.waitForURL(/\/creator-\d{2}$/);
  await session.page.locator(".bo-profile-head").waitFor();
});
