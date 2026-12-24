/** Liked, Reposted and Collected on the cards, in a real Firefox. */

import { afterAll, beforeAll, expect, it } from "vitest";
import { album } from "../mock/server.mjs";
import { createRule } from "../src/domain/rules";
import type { Library } from "../src/domain/schema";
import { MARK, shardKey } from "../src/domain/schema";
import { VIEWPORT } from "./firefox";
import { cards, launchShell, overflow, sheet, undo } from "./shell";
import type { ShellSession } from "./shell";

const id = (index: number) => album(index).id;
const LIBRARY: Library = {
  collections: [
    { id: "own", name: "Evenings", albums: [id(1), id(3), id(9)], createdAt: 1, scope: "device" },
  ],
  albumTags: {},
  starredCreators: [],
  pinnedTags: [],
  albumMeta: {},
  liked: [id(1), id(2), id(6), id(9)],
  reposted: [id(1), id(5), id(9)],
};

let session: ShellSession;

beforeAll(async () => {
  session = await launchShell();
});

afterAll(async () => {
  await session?.close();
  expect(session.errors).toEqual([]);
});

/** Every pair of a card's parts that share a pixel, by class name. */
const collisions = () =>
  session.page.evaluate(() => {
    const parts = [
      ".bo-card-detail",
      ".bo-card-opened",
      ".bo-card-keeps",
      ".bo-card-more > span",
      ".bo-card-creator > *",
      ".bo-queue-button > span",
    ];
    const found: string[] = [];
    const root = document.querySelector("block-ome")?.shadowRoot;
    for (const element of root?.querySelectorAll(".bo-card") ?? []) {
      const boxes = parts.flatMap((part) =>
        [...element.querySelectorAll(part)].map((one) => ({
          part,
          box: one.getBoundingClientRect(),
        })),
      );
      const frame = element.getBoundingClientRect();
      boxes.forEach(({ part, box }, at) => {
        if (box.left < frame.left || box.right > frame.right) found.push(`${part} leaves the card`);
        for (const other of boxes.slice(at + 1)) {
          if (other.part === part) continue;
          const isApart =
            box.right <= other.box.left ||
            other.box.right <= box.left ||
            box.bottom <= other.box.top ||
            other.box.bottom <= box.top;
          if (!isApart) found.push(`${part} over ${other.part}`);
        }
      });
    }
    return [...new Set(found)];
  });

it("shows only what is true, clear of every other part of a card at every width", async () => {
  const rule = createRule({ kind: "block", on: "album", albumId: id(9), title: "x" }, 0);
  await session.seed({
    "bo:lib": LIBRARY,
    "bo:settings": { videosOnly: false, hiddenMode: "dim" },
    "bo:rules": { rules: [rule] },
    [shardKey(id(1))]: { [id(1)]: [MARK.opened, 1] },
    [shardKey(id(2))]: { [id(2)]: [MARK.seen, 1] },
    [shardKey(id(4))]: { [id(4)]: [MARK.opened, 1] },
  });
  await session.open("/explore");
  await cards(session.page).first().waitFor();
  const icons = await cards(session.page).evaluateAll((all) =>
    all.slice(0, 9).map((one) => one.querySelectorAll(".bo-card-keeps svg").length),
  );
  expect(icons).toEqual([3, 1, 1, 0, 1, 1, 0, 0, 3]);
  const names = await cards(session.page)
    .locator(".bo-card-media")
    .evaluateAll((all) => all.slice(0, 3).map((one) => one.getAttribute("aria-label") ?? ""));
  expect(names[0]).toMatch(/, liked, reposted, in a collection$/);
  expect(names[1]).toMatch(/, liked$/);
  expect(names[2]).toMatch(/, in a collection$/);
  const opacity = await cards(session.page)
    .first()
    .locator(".bo-card-keeps")
    .evaluate((pill) => getComputedStyle(pill).opacity);
  expect(opacity).toBe("1");
  for (const [width, height] of [
    [320, 640],
    [390, 844],
    [844, 390],
    [1440, 900],
  ] as const) {
    await session.page.setViewportSize({ width, height });
    expect(await collisions()).toEqual([]);
    expect(await overflow(session.page)).toBe(0);
    await session.screenshot(`card-keeps-${width}.png`);
  }
  await session.page.setViewportSize(VIEWPORT);
});

it("follows a like and a save from the card's own sheet without a reload", async () => {
  const last = cards(session.page).nth(6);
  const icons = last.locator(".bo-card-keeps svg");
  expect(await icons.count()).toBe(0);
  await last.locator(".bo-card-more").click();
  await sheet(session.page).getByRole("button", { name: /^Save/ }).click();
  await sheet(session.page).getByRole("button", { name: /^Like/ }).click();
  await expect.poll(() => icons.count()).toBe(1);
  await sheet(session.page).getByRole("checkbox").filter({ hasText: "Only on this phone" }).click();
  await expect.poll(() => icons.count()).toBe(2);
  await undo(session.page);
  await expect.poll(() => icons.count()).toBe(1);
});

it("learns of a like made on Erome itself once the album is opened", async () => {
  const { origin } = session.mock;
  const liked = album(8).id;
  await session.page.evaluate(
    (url) =>
      fetch(url, { method: "POST", headers: { "X-CSRF-TOKEN": "mock-csrf-token" } }).then(
        (answer) => answer.status,
      ),
    `${origin}/album/like/${liked}`,
  );
  await session.open(`/a/${liked}`);
  await expect.poll(async () => (await session.stored<Library>("bo:lib"))?.liked).toContain(liked);
  await session.open("/explore");
  await expect
    .poll(() => cards(session.page).nth(7).locator(".bo-card-media").getAttribute("aria-label"))
    .toContain("liked");
});
