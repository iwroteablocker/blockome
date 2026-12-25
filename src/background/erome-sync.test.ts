import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SYNC_CHECK_LIMIT, SYNC_GAP_MS, SYNC_PAUSE_MS } from "../config/tunables";
import { collectionState } from "../domain/collection-sync";
import { collection, ids, launchSync, range, START, TestParser } from "./testdata/sync-harness";
import type { Harness } from "./testdata/sync-harness";

let home: Harness;

beforeEach(async () => {
  vi.stubGlobal("DOMParser", TestParser);
  home = await launchSync();
});

afterEach(async () => {
  vi.unstubAllGlobals();
  await home.mock.close();
});

const own = (rest: object = {}) => ({
  id: "own",
  name: "Evenings",
  albums: ids(5),
  createdAt: 2,
  ...rest,
});
const posts = (from = 0) => home.asked(from).filter((line) => line.startsWith("POST"));
const stateOf = (id: string) => {
  const found = home.mirror(id);
  return found && collectionState(home.library(), found);
};
/** Steps of a run until its first job is one of this kind. */
async function runTo(kind: string) {
  let isStart = true;
  while (home.sync().run?.jobs[0]?.kind !== kind) {
    expect((await home.step("full", isStart)).kind).toBe("more");
    isStart = false;
  }
}

describe("the first full sync", () => {
  it("brings everything on the account here, newest last, with the details of each album", async () => {
    home.holds("c101", range(1, 80));
    home.mock.account.saves.add("mk000090");
    for (const id of range(100, 40)) home.mock.account.likes.add(id);
    for (const id of range(200, 50)) home.mock.account.reposts.add(id);
    home.mock.account.follows.add(1_000_004);

    expect(await home.run()).toMatchObject({ kind: "done", tally: { added: 171, removed: [] } });
    expect(home.mirror("c101")?.albums).toEqual(range(1, 80));
    expect(home.mirror("c102")?.albums).toEqual([]);
    expect(home.library()).toMatchObject({
      saved: ["mk000090", ...range(1, 80)],
      liked: range(100, 40),
      reposted: range(200, 50),
      // The feed also shows what creator-04 reposted, which was made by somebody else.
      starredCreators: ["creator-04"],
      followed: ["creator-04"],
    });
    expect(home.library().albumMeta.mk000001).toMatchObject({ creator: "creator-02", videos: 2 });
    expect(home.sync()).toMatchObject({ account: "creator-00", run: null });
    expect(posts()).toEqual([]);
  });

  it("asks one thing at a time, three seconds apart", async () => {
    await home.run();
    const gaps = home.sentAt.slice(1).map((at, index) => at - (home.sentAt[index] ?? 0));
    expect(gaps.length).toBeGreaterThan(5);
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(SYNC_GAP_MS);
  });

  it("keeps collections of the phone there, and sends those made afterwards", async () => {
    await home.seed({ collections: [own()] });
    await home.run();
    expect(stateOf("own")).toBe("device");
    expect(posts()).toEqual([]);

    await home.dispatch({ type: "createCollection", id: "later", name: "Later" });
    const list = { kind: "collection", id: "later" } as const;
    await home.dispatch({ type: "libraryAdd", list, items: ids(7) });
    await home.run();
    expect(stateOf("later")).toBe("synced");
    expect(posts()).toEqual(["POST /collections/create-from-album"]);
  });

  it("joins a waiting collection with Erome's of the same name before it sends anything", async () => {
    home.holds("c101", ids(1));
    await home.seed({ collections: [own({ name: "collection ONE" })] });
    await home.run();
    expect(home.library().collections).toHaveLength(3);
    expect(home.mirror("c101")).toMatchObject({ id: "own", name: "Collection one" });
    expect(new Set(home.mirror("c101")?.albums)).toEqual(new Set(ids(1, 5)));
    expect(posts()).toEqual(["POST /c/c101/add-album"]);
    expect(home.mock.account.collections[0]?.albums).toEqual(new Set(ids(1, 5)));
  });
});

describe("an index of collections block-ome cannot read", () => {
  beforeEach(() => home.mock.failNext("/user/collections", "unreadable"));

  it("lists the collections from the Save dialog of an album that is saved already", async () => {
    home.holds("c102", ids(3, 4));
    expect(await home.run()).toMatchObject({ kind: "done", tally: { skipped: 0 } });
    expect(home.mirror("c102")?.albums).toEqual(ids(3, 4));
    expect(home.library().collections).toHaveLength(3);
    expect(home.asked().slice(1, 3)).toEqual([
      "GET /user/saved",
      "GET /collections/modal/save/mk000004",
    ]);
  });

  it("unlinks nothing, not even a collection Erome no longer has", async () => {
    home.holds("c101", ids(1));
    await home.seed({ collections: [collection("c900", ids(9))] });
    expect(await home.run()).toMatchObject({ kind: "done" });
    expect(home.mirror("c900")).toMatchObject({ eromeId: "c900", albums: ids(9) });
    expect(home.mirror("c900")).not.toHaveProperty("scope");
  });

  it("goes on without collections where nothing is saved to ask about", async () => {
    home.mock.account.likes.add("mk000001");
    expect(await home.run()).toMatchObject({ kind: "done" });
    expect(home.library()).toMatchObject({ collections: [], liked: ids(1) });
  });
});

describe("a change on both sides", () => {
  it("follows Erome where nothing waits here, and lets a waiting change win", async () => {
    home.holds("c101", ids(1, 2, 3));
    await home.seed({
      // 2 was taken out here and 4 put in; 5 was taken out on Erome and 3 put in there.
      collections: [collection("c101", ids(1, 4, 5), { pending: ids(2, 4) })],
    });
    const result = await home.run();
    expect(result).toMatchObject({
      kind: "done",
      // 3 in the collection, and 2 in the Saved list, which no waiting change speaks of.
      tally: { added: 2, removed: [{ collectionId: "erome-c101", albumId: "mk000005" }] },
    });
    expect(new Set(home.mirror("c101")?.albums)).toEqual(new Set(ids(1, 3, 4)));
    expect(home.mirror("c101")).not.toHaveProperty("pending");
    expect(home.mock.account.collections[0]?.albums).toEqual(new Set(ids(1, 3, 4)));
    expect(posts()).toHaveLength(2);
  });

  it("takes over a new name", async () => {
    await home.seed({ collections: [collection("c101", [], { name: "Old name" })] });
    await home.run();
    expect(home.mirror("c101")?.name).toBe("Collection one");
  });
});

describe("what a scan does not come across", () => {
  it("stays, marked, where Erome has removed the album", async () => {
    home.mock.removeAlbum("mk000009");
    await home.seed({ collections: [collection("c101", ids(9))], liked: ids(9) });
    expect(await home.run()).toMatchObject({ tally: { removed: [], cleared: 0 } });
    expect(home.mirror("c101")?.albums).toEqual(ids(9));
    expect(home.library()).toMatchObject({ liked: ids(9) });
    expect(home.library().albumMeta.mk000009?.goneAt).toBeGreaterThan(START);
    // A dialog opened on it might save it again.
    expect(home.asked().filter((line) => line.includes("/modal/"))).toEqual([]);
  });

  it("is cleared where the album's own page says so", async () => {
    home.mock.account.reposts.add("mk000002");
    home.mock.account.saves.add("mk000003");
    await home.seed({ liked: ids(1), reposted: ids(1, 2), saved: ids(1, 3) });
    expect(await home.run()).toMatchObject({ tally: { cleared: 3 } });
    expect(home.library()).toMatchObject({ liked: [], reposted: ids(2), saved: ids(3) });
  });

  it("stays while its own page cannot be read", async () => {
    await home.seed({ collections: [collection("c101", ids(1))], liked: ids(1) });
    home.mock.failNext("/a/mk000001", "unreadable");
    expect(await home.run()).toMatchObject({ tally: { skipped: 1, removed: [], cleared: 0 } });
    expect(home.mirror("c101")?.albums).toEqual(ids(1));
    expect(home.library().liked).toEqual(ids(1));
  });

  it("is asked about for a limited number of albums, and the rest stay for the next sync", async () => {
    const extra = 3;
    await home.seed({ liked: range(1, SYNC_CHECK_LIMIT + extra) });
    expect(await home.run()).toMatchObject({ tally: { cleared: SYNC_CHECK_LIMIT } });
    expect(home.library().liked).toHaveLength(extra);
    expect(await home.run()).toMatchObject({ tally: { cleared: extra } });
    expect(home.library().liked).toEqual([]);
  });

  it("is left alone by a refresh", async () => {
    await home.seed({ collections: [collection("c101", ids(1))], liked: ids(2) });
    expect(await home.run("refresh")).toMatchObject({ kind: "done", tally: { removed: [] } });
    expect(home.mirror("c101")?.albums).toEqual(ids(1));
    expect(home.library().liked).toEqual(ids(2));
    expect(home.asked().filter((line) => line.startsWith("GET /a/"))).toEqual([]);
  });
});

describe("a collection deleted on Erome", () => {
  const lost = () => collection("c900", ids(1, 2), { pending: ids(2) });

  it("stays on the phone and is never made again", async () => {
    await home.seed({ collections: [lost()] });
    await home.run();
    expect(home.library().collections.find(({ id }) => id === "erome-c900")).toEqual({
      ...collection("c900", ids(1, 2)),
      eromeId: undefined,
      scope: "device",
    });
    await home.run();
    expect(posts()).toEqual([]);
    expect(home.mock.account.collections).toHaveLength(3);
  });

  it("stays linked where only the index left it out", async () => {
    // Erome still answers for it, so the index did not tell the whole story.
    home.holds("c103", ids(1));
    const { collections } = home.mock.account;
    await home.seed({ collections: [collection("c103", ids(1))] });
    const [hidden] = collections.splice(2, 1);
    await home.step("full", true);
    if (hidden) collections.push(hidden);
    let answer = await home.step("full", false);
    while (answer.kind === "more") answer = await home.step("full", false);
    expect(home.mirror("c103")).toMatchObject({ eromeId: "c103", albums: ids(1) });
  });
});

describe("another account", () => {
  const before = () => ({ collections: [collection("c101", ids(1, 2))], liked: ids(3) });
  beforeEach(async () => {
    home.holds("c101", ids(1, 2));
    home.mock.account.likes.add("mk000003");
    await home.seed(before());
    await home.run();
    home.mock.setAccount("creator-07");
    home.mock.account.likes.clear();
    home.mock.account.collections.splice(0);
  });

  it("is refused on its first page, with nothing changed and nothing to go on with", async () => {
    const library = home.library();
    const from = home.mock.requests.length;
    expect(await home.run()).toEqual({ kind: "other_account" });
    expect(home.asked(from)).toEqual(["GET /user/collections"]);
    expect(home.library()).toEqual(library);
    expect(home.sync()).toMatchObject({ account: "creator-00", run: null });
  });

  it("is refused without a request where the page already says who it is", async () => {
    const from = home.mock.requests.length;
    expect(await home.step("full", true, "creator-07")).toEqual({ kind: "other_account" });
    const { collections } = home.clientsFor("creator-07");
    const saved = await home.page.saver.toggle(collections, {
      albumId: "mk000009",
      collectionId: "c101",
      saved: true,
      csrfToken: "mock-csrf-token",
    });
    expect(saved).toMatchObject({ kind: "other_account", isSavedOnDevice: true });
    expect(home.mirror("c101")?.pending).toEqual(ids(9));
    expect(home.asked(from)).toEqual([]);
  });

  it("stops a run it comes up in the middle of, which its owner can finish", async () => {
    home.mock.setAccount("creator-00");
    await runTo("list");
    home.mock.setAccount("creator-07");
    expect(await home.step("full", false)).toEqual({ kind: "other_account" });
    expect(home.library().liked).toEqual(ids(3));
    home.mock.setAccount("Creator-00");
    expect((await home.run()).kind).toBe("done");
  });
});

describe("a run that is interrupted", () => {
  it("goes on where it was after the background page was put away", async () => {
    home.holds("c101", range(1, 80));
    await home.step("full", true);
    await home.step("full", false);
    expect(home.mirror("c101")?.albums).toHaveLength(36);
    home.restart();
    expect(await home.run()).toMatchObject({ kind: "done", tally: { added: 80 } });
    expect(home.mirror("c101")?.albums).toEqual(range(1, 80));
    expect(home.asked().filter((line) => line === "GET /user/collections")).toHaveLength(1);
    expect(home.asked().filter((line) => line === "GET /c/c101")).toHaveLength(3);
  });

  it("stops at the wait page at once, and asks nothing until the pause is over", async () => {
    await home.step("full", true);
    home.mock.failNext("/c/c102", "interstitial");
    await home.step("full", false);
    expect(await home.step("full", false)).toEqual({ kind: "interstitial" });
    const { pausedUntil } = home.sync();
    expect(pausedUntil).toBeGreaterThanOrEqual(START + SYNC_PAUSE_MS);
    expect(home.sync()).toMatchObject({ isStopped: true, run: { done: 2 } });

    const from = home.mock.requests.length;
    expect(await home.step("full", false)).toEqual({ kind: "stopped" });
    expect(await home.run()).toEqual({ kind: "interstitial" });
    expect(home.asked(from)).toEqual([]);

    home.clock.now = pausedUntil;
    expect((await home.run()).kind).toBe("done");
    expect(home.asked(from)[0]).toBe("GET /c/c102");
  });

  it("stops when the user says so, in the middle of a step too", async () => {
    await home.step("full", true);
    const step = home.step("full", false);
    await home.dispatch({ type: "setSync", patch: { isStopped: true } });
    await step;
    const from = home.mock.requests.length;
    expect(await home.step("full", false)).toEqual({ kind: "stopped" });
    expect(await home.step("refresh", true)).toEqual({ kind: "stopped" });
    expect(home.asked(from)).toEqual([]);
    expect((await home.run()).kind).toBe("done");
  });

  it("stops where Erome does not answer, and gives the page up the second time", async () => {
    await home.step("full", true);
    home.mock.failNext("/c/c101", "timeout");
    expect(await home.step("full", false)).toEqual({ kind: "network" });
    home.mock.failNext("/c/c101", "timeout");
    expect(await home.run()).toMatchObject({ kind: "done", tally: { skipped: 1 } });
  });

  it("has nothing to go on with when nobody is logged in", async () => {
    home.mock.setGuest(true);
    expect(await home.run()).toEqual({ kind: "logged_out" });
    expect(home.sync()).toMatchObject({ account: null, run: null, fullAt: 0 });
  });

  it("ends when a backup puts another library in place meanwhile", async () => {
    await home.step("full", true);
    home.mock.failNext("/c/c101", "slow");
    const step = home.step("full", false);
    await vi.waitFor(() => expect(home.asked()).toContain("GET /c/c101"));
    await home.dispatch({ type: "setSync", patch: { run: null, account: null } });
    expect(await step).toEqual({ kind: "stopped" });
    expect(home.sync()).toMatchObject({ run: null, account: null });
  });

  it("lets a save through between two steps, and paces two tabs as one", async () => {
    await home.step("full", true);
    const { collections } = home.clientsFor();
    const both = [home.step("full", false), home.step("full", true)];
    await home.page.saver.read(collections, { albumId: "mk000001" });
    await Promise.all(both);
    expect(home.sync().run?.done).toBe(3);
    const lists = home.sentAt.filter((_, at) => home.asked()[at]?.startsWith("GET /c/c"));
    expect(lists).toHaveLength(2);
    expect((lists[1] ?? 0) - (lists[0] ?? 0)).toBeGreaterThanOrEqual(SYNC_GAP_MS);
  });
});

describe("a refresh", () => {
  it("reads each list only as far as it knows it, and keeps new albums in order", async () => {
    home.holds("c101", range(1, 80));
    await home.run();
    home.mock.account.collections[0]?.albums.add("mk000090");
    home.mock.account.likes.add("mk000091");
    const from = home.mock.requests.length;
    expect(await home.run("refresh")).toMatchObject({ kind: "done", tally: { added: 2 } });
    expect(home.mirror("c101")?.albums).toEqual([...range(1, 80), "mk000090"]);
    // One page has news, so the next one is read too, and has none.
    expect(home.asked(from).filter((line) => line === "GET /c/c101")).toHaveLength(2);
    const { fullAt, refreshAt } = home.sync();
    expect(refreshAt).toBeGreaterThan(fullAt);
  });
});
