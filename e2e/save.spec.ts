/** The Save sheet in a real Firefox: Like and Repost, one list of collections, sync, and tags. */

import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { album } from "../mock/server.mjs";
import { censoredLabel } from "../src/dev/censor";
import { findCollection } from "../src/domain/collection-sync";
import type { Library } from "../src/domain/schema";
import { button, fullscreenSettled, reel } from "./reel";
import { cards, launchShell, nav, overflow, sheet, sheetOverflow, snackbar, undo } from "./shell";
import type { ShellSession } from "./shell";

const ALBUM = album(2);
const SYNCED = "Synced + backed up locally";
const SYNCING = "Saved locally · syncing";
const OFFLINE = "Saved locally · offline";

let session: ShellSession;

const collection = (name: string) => censoredLabel("collection", name);
const row = (name: string) =>
  sheet(session.page).getByRole("checkbox", { name: new RegExp(collection(name)) });
const badge = (name: string) => row(name).locator(".bo-sync").textContent();
const isChecked = (name: string) => row(name).getAttribute("aria-checked");
const tile = (name: RegExp) => sheet(session.page).getByRole("button", { name });
const library = async () => (await session.stored<Library>("bo:lib")) as Library;
const mirror = async (id: string) => findCollection(await library(), id);
const posts = (since: number) =>
  session.mock.requests.slice(since).filter((line) => line.startsWith("POST"));

const openSave = async (id = ALBUM.id) => {
  await session.open(`/a/${id}`);
  await button(session.page, "Save this album").click();
  await sheet(session.page).waitFor();
};

beforeAll(async () => {
  session = await launchShell();
});

beforeEach(() => session.mock.setGuest(false));

afterAll(async () => {
  await session?.close();
  expect(session.errors).toEqual([]);
});

describe("the sheet", () => {
  it("has Like and Repost on top and Erome's collections in the one list below", async () => {
    await openSave();
    await row("Collection one").waitFor();
    const top = async (name: RegExp) => (await tile(name).boundingBox())?.y ?? NaN;
    const list = sheet(session.page).getByRole("region", { name: "Collections" });
    const listTop = (await list.boundingBox())?.y ?? NaN;
    expect(await top(/^Like/)).toBeLessThan(listTop);
    expect(await top(/^Repost/)).toBeLessThan(listTop);
    expect(await list.count()).toBe(1);
    expect(await sheet(session.page).getByRole("checkbox").count()).toBe(3);
    expect(await badge("Collection one")).toBe(SYNCED);
    expect(await isChecked("Collection one")).toBe("false");
    expect(await sheetOverflow(session.page)).toBe(0);
    expect(await overflow(session.page)).toBe(0);
    await session.screenshot("save-reel-390.png");
  });

  it("checks a collection at once, syncs it, and Undo takes it off Erome again", async () => {
    const start = session.mock.requests.length;
    await openSave();
    await expect.poll(() => badge("Collection one")).toBe(SYNCED);
    session.mock.failNext("/collections/modal/save", "slow");
    await row("Collection one").click();
    await expect.poll(() => badge("Collection one")).toBe(SYNCING);
    expect(await isChecked("Collection one")).toBe("true");
    await expect.poll(() => badge("Collection one")).toBe(SYNCED);
    expect(await mirror("c101")).toMatchObject({ albums: [ALBUM.id] });
    expect((await library()).albumMeta[ALBUM.id]).toMatchObject({
      title: ALBUM.title,
      creator: ALBUM.user,
      tags: ALBUM.tags,
      cover: expect.stringContaining("/thumb/"),
    });
    expect(posts(start)).toHaveLength(1);
    await undo(session.page);
    await expect.poll(() => isChecked("Collection one")).toBe("false");
    await expect.poll(async () => (await mirror("c101"))?.albums).toEqual([]);
    expect(posts(start)).toHaveLength(2);
  });

  it("makes a collection in place, here and on Erome", async () => {
    await openSave();
    await tile(/^New: Collection name/).click();
    await sheet(session.page).getByRole("textbox", { name: "Collection name" }).fill("Evenings");
    await sheet(session.page).getByRole("button", { name: "Add", exact: true }).click();
    await expect.poll(() => isChecked("Evenings")).toBe("true");
    await expect.poll(() => badge("Evenings")).toBe(SYNCED);
    expect(await mirror("c104")).toMatchObject({ name: "Evenings", albums: [ALBUM.id] });
    await undo(session.page);
    await expect.poll(async () => (await mirror("c104"))?.albums).toEqual([]);
  });

  it("puts the user's own tags on the album, and offers them on the next one", async () => {
    await openSave();
    await tile(/^New: Tag name/).click();
    await sheet(session.page).getByRole("textbox", { name: "Tag name" }).fill("Rainy Day");
    await sheet(session.page).getByRole("textbox", { name: "Tag name" }).press("Enter");
    await expect
      .poll(async () => (await library()).albumTags)
      .toEqual({ [ALBUM.id]: ["rainy day"] });
    await openSave("mk000003");
    const chip = tile(new RegExp(`^${censoredLabel("word", "rainy day")}$`));
    expect(await chip.getAttribute("aria-pressed")).toBe("false");
    await chip.click();
    await expect.poll(() => chip.getAttribute("aria-pressed")).toBe("true");
    await undo(session.page);
    await expect.poll(() => chip.getAttribute("aria-pressed")).toBe("false");
  });

  it("opens from a card in Browse too, over the grid", async () => {
    await session.open("/explore");
    await cards(session.page).first().locator(".bo-card-more").click();
    await tile(/^Save/).click();
    await row("Collection one").waitFor();
    await session.screenshot("save-browse-390.png");
    await row("Collection two").click();
    await expect.poll(() => badge("Collection two")).toBe(SYNCED);
    await expect.poll(() => isChecked("Collection two")).toBe("true");
    await sheet(session.page).getByRole("button", { name: "Done" }).click();
    await cards(session.page).first().locator(".bo-card-more").click();
    expect(await tile(/^Saved/).getAttribute("aria-pressed")).toBe("true");
  });
});

describe("Like and Repost", () => {
  it("shows what Erome confirms, survives reopening the sheet, and undoes", async () => {
    await openSave();
    await tile(/^Like/).click();
    await expect.poll(() => tile(/^Liked/).count()).toBe(1);
    expect(await tile(/^Liked/).getAttribute("aria-pressed")).toBe("true");
    await tile(/^Repost/).click();
    await expect.poll(() => tile(/^Reposted/).count()).toBe(1);
    await session.screenshot("save-reactions-390.png");
    await sheet(session.page).getByRole("button", { name: "Done" }).click();
    await sheet(session.page).waitFor({ state: "detached" });
    await button(session.page, "Save this album").click();
    await tile(/^Liked/).waitFor();
    await undo(session.page);
    await tile(/^Repost(?!ed)/).waitFor();
    await openSave();
    await tile(/^Liked/).waitFor();
  });

  it("asks a logged-out visitor to log in, and sends nothing", async () => {
    session.mock.setGuest(true);
    await openSave("mk000003");
    const start = session.mock.requests.length;
    await tile(/^Like/).click();
    await expect
      .poll(() => snackbar(session.page).textContent())
      .toContain("Log in on Erome first.");
    expect(await tile(/^Like/).getAttribute("aria-pressed")).toBe("false");
    expect(posts(start)).toEqual([]);
  });
});

describe("while logged out", () => {
  it("keeps saves in the same list, marked as waiting, until the Library sends them", async () => {
    session.mock.setGuest(true);
    await openSave("mk000006");
    await sheet(session.page).getByText("Saves stay on this phone").waitFor();
    await row("Collection one").click();
    await expect.poll(() => badge("Collection one")).toBe(OFFLINE);
    expect(await isChecked("Collection one")).toBe("true");
    await expect.poll(async () => (await mirror("c101"))?.pending).toEqual(["mk000006"]);
    await session.screenshot("save-offline-390.png");

    session.mock.setGuest(false);
    await session.open("/explore");
    await nav(session.page, "Library").click();
    await session.page.getByRole("button", { name: /^Backed up on this phone/ }).click();
    await session.screenshot("backup-waiting-390.png");
    await sheet(session.page).getByRole("button", { name: "Send 1 change" }).click();
    await session.page.getByText("Everything is on Erome").waitFor();
    const { pending, albums } = (await mirror("c101")) ?? {};
    expect({ pending, albums }).toEqual({ albums: ["mk000006"] });
    await openSave("mk000006");
    await expect.poll(() => badge("Collection one")).toBe(SYNCED);
  });
});

describe("an album Erome removed", () => {
  it("stays in its collection, read-only, with a way to find more like it", async () => {
    const lost = album(7);
    await openSave(lost.id);
    await row("Collection three").click();
    await expect.poll(() => badge("Collection three")).toBe(SYNCED);
    session.mock.removeAlbum(lost.id);

    await session.open("/explore");
    await nav(session.page, "Library").click();
    await session.page
      .locator(".bo-collection button", { hasText: collection("Collection three") })
      .click();
    const place = session.page.locator(".bo-layer:not([hidden])").last();
    await place.getByRole("button", { name: /^Play Album/ }).click();
    await session.page.getByText("This album is gone").waitFor();
    await fullscreenSettled(session.page);
    await button(session.page, "Back to browsing").click();
    await reel(session.page).waitFor({ state: "detached" });

    await place.locator(".bo-card.is-preserved").waitFor();
    expect(await place.getByText("Preserved · deleted on Erome").count()).toBe(1);
    expect(await place.getByRole("button", { name: "Play all" }).count()).toBe(0);
    await place.locator(".bo-card-media").click();
    await sheet(session.page).getByText("Preserved · deleted on Erome").waitFor();
    const names = await sheet(session.page).getByRole("button").allTextContents();
    expect(names.join()).not.toMatch(/play|next up|like|repost/i);
    await sheet(session.page).getByText(censoredLabel("creator", lost.user)).first().waitFor();
    await session.screenshot("preserved-390.png");
    await tile(/^Find similar/).click();
    await session.page.waitForURL(`**/search?q=${lost.tags[0]}`);
    await cards(session.page).first().waitFor();
  });
});
