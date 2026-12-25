import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { launchSync, TestParser, TOKEN } from "./testdata/sync-harness";
import type { Harness } from "./testdata/sync-harness";

const NUMBER = 1_000_003;
let home: Harness;

beforeEach(async () => {
  vi.stubGlobal("DOMParser", TestParser);
  home = await launchSync();
});

afterEach(async () => {
  vi.unstubAllGlobals();
  await home.mock.close();
});

const starred = () => home.library().starredCreators;
const posts = () => home.asked().filter((line) => line.startsWith("POST"));
const star = (isStarred: boolean, csrfToken = TOKEN, name = "creator-03") =>
  home.page.follower.star(home.clientsFor().follow, { name, isStarred, csrfToken });

describe("the Follow button", () => {
  const follow = (isFollowing: boolean, isStarred = isFollowing, csrfToken = TOKEN) =>
    home.page.follower.follow(home.clientsFor().follow, {
      creator: { name: "Creator-03", userId: String(NUMBER) },
      isFollowing,
      isStarred,
      csrfToken,
    });

  it("moves the star with what Erome confirms, and an undo can leave it as it was", async () => {
    expect(await follow(true)).toEqual({ kind: "ok", isFollowing: true });
    expect(starred()).toEqual(["creator-03"]);
    expect(await follow(false, true)).toEqual({ kind: "ok", isFollowing: false });
    expect(starred()).toEqual(["creator-03"]);
    await follow(false);
    expect(starred()).toEqual([]);
  });

  it("leaves the star alone when Erome does not take it", async () => {
    expect(await follow(true, true, "stale")).toMatchObject({ kind: "csrf_419" });
    expect(starred()).toEqual([]);
  });
});

describe("a star before the first sync", () => {
  it("says nothing to Erome, and undoes exactly", async () => {
    const { inverse } = await star(true);
    expect(starred()).toEqual(["creator-03"]);
    if (inverse) await home.dispatch(inverse);
    expect(starred()).toEqual([]);
    expect(home.asked()).toEqual([]);
  });

  it("stays private through the sync, until the user sends it", async () => {
    await star(true);
    await home.run();
    expect(posts()).toEqual([]);
    expect(home.library()).not.toHaveProperty("followed");
    const name = "creator-03";
    await home.dispatch({ type: "starWant", name, isStarred: true, isPending: true });
    await home.run();
    expect(posts()).toEqual([`POST /user/follow/${NUMBER}`]);
    expect(home.library()).toMatchObject({ followed: [name] });
  });
});

describe("a star after the first sync", () => {
  beforeEach(async () => void (await home.run()));

  it("follows and unfollows on Erome", async () => {
    expect(await star(true)).toMatchObject({ kind: "ok", isFollowing: true });
    expect(home.mock.account.follows).toEqual(new Set([NUMBER]));
    expect(await star(false)).toMatchObject({ kind: "ok", isFollowing: false });
    expect(home.mock.account.follows).toEqual(new Set());
    expect(home.library()).toMatchObject({ starredCreators: [] });
    expect(home.library()).not.toHaveProperty("followPending");
  });

  it("holds here while Erome cannot be told, and wins over the feed at the next sync", async () => {
    await star(true);
    home.mock.setGuest(true);
    expect(await star(false)).toMatchObject({ kind: "logged_out", isFollowing: null });
    expect(home.library()).toMatchObject({
      starredCreators: [],
      followPending: ["creator-03"],
    });
    home.mock.setGuest(false);
    await home.run();
    expect(starred()).toEqual([]);
    expect(home.mock.account.follows).toEqual(new Set());
  });

  it("sends the latest wish once where two taps came close together", async () => {
    await Promise.all([star(true), star(false)]);
    expect(posts()).toEqual([]);
    expect(starred()).toEqual([]);
  });

  it("keeps the star of a creator Erome does not have, with nothing left waiting", async () => {
    expect(await star(true, TOKEN, "nobody-here")).toMatchObject({ kind: "ok" });
    expect(starred()).toEqual(["nobody-here"]);
    expect(home.library()).not.toHaveProperty("followPending");
  });
});
