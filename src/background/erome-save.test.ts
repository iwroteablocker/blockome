import { Window } from "happy-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startMockServer } from "../../mock/server.mjs";
import type { MockServer } from "../../mock/server.mjs";
import { collectionState, findCollection } from "../domain/collection-sync";
import { DEVICE_COLLECTION } from "../domain/library";
import { eromeOf, libraryOf } from "../domain/ops";
import type { Op } from "../domain/ops";
import { EMPTY_LIBRARY, KEYS } from "../domain/schema";
import type { AlbumMeta, Library } from "../domain/schema";
import { createCollectionsClient } from "../erome/collections";
import type { CollectionsClient } from "../erome/collections";
import { createFollowClient } from "../erome/follow";
import { createReactionsClient } from "../erome/reactions";
import type { Reaction } from "../erome/reactions";
import type { SaveToggleRequest } from "../platform/messages";
import { createSaver } from "./erome-save";
import { createStore } from "./store";
import type { Store } from "./store";
import { memoryArea } from "./testdata/memory-area";

const NOW = 1_700_000_000_000;
const ALBUM = "mk000001";
const REF = { id: ALBUM, number: "7000001" };
const META: AlbumMeta = { title: "Album 001", creator: "creator-02", videos: 2, images: 1 };

let mock: MockServer;
let data: Record<string, unknown>;
let store: Store;
let saver: ReturnType<typeof createSaver>;
let client: CollectionsClient;

beforeEach(async () => {
  vi.stubGlobal("DOMParser", new Window().DOMParser);
  mock = await startMockServer();
  data = { [KEYS.schema]: 9 };
  store = createStore(memoryArea(data), () => NOW);
  let made = 0;
  saver = createSaver(store, () => `made-${++made}`);
  client = createCollectionsClient({
    fetch: (url, init) => fetch(url, init),
    baseOrigin: mock.origin,
    timeoutMs: 5000,
  });
});

afterEach(async () => {
  vi.unstubAllGlobals();
  await mock.close();
});

const toggle = (options: Partial<SaveToggleRequest> = {}) =>
  saver.toggle(client, {
    albumId: ALBUM,
    collectionId: "c101",
    saved: true,
    csrfToken: "mock-csrf-token",
    ...options,
  });

const cached = () => eromeOf(data).saved[ALBUM];
const onDevice = () =>
  libraryOf(data).collections.find((entry) => entry.id === DEVICE_COLLECTION.id)?.albums;
const mirror = (id: string) => findCollection(libraryOf(data), id);
const stateOf = (id: string) => {
  const collection = mirror(id);
  return collection && collectionState(libraryOf(data), collection);
};
const posts = () => mock.requests.filter((request) => request.startsWith("POST"));

describe("read", () => {
  it("caches what the dialog shows", async () => {
    await saver.read(client, { albumId: ALBUM });
    expect(eromeOf(data)).toEqual({
      collections: [
        { id: "c101", name: "Collection one" },
        { id: "c102", name: "Collection two" },
        { id: "c103", name: "Collection three" },
      ],
      saved: { [ALBUM]: [] },
      readAt: NOW,
    });
  });

  it("leaves the cache alone when logged out", async () => {
    await toggle();
    const before = eromeOf(data);
    mock.setGuest(true);
    expect(await saver.read(client, { albumId: ALBUM })).toEqual({ kind: "logged_out" });
    expect(eromeOf(data)).toEqual(before);
  });
});

describe("toggle", () => {
  it("saves and unsaves on Erome, caching only confirmed state", async () => {
    expect(await toggle({ meta: META })).toMatchObject({
      kind: "ok",
      isConfirmed: true,
      isSavedOnDevice: false,
      inverse: null,
    });
    expect(cached()).toEqual(["c101"]);
    expect(libraryOf(data).albumMeta).toEqual({ [ALBUM]: META });
    expect(await toggle({ saved: false })).toMatchObject({ kind: "ok", isConfirmed: true });
    expect(cached()).toEqual([]);
    expect(onDevice()).toBeUndefined();
  });

  it("sends one toggle for a double tap, so the second does not undo the first", async () => {
    const [first, second] = await Promise.all([toggle(), toggle()]);
    expect(first.isConfirmed && second.isConfirmed).toBe(true);
    expect(posts()).toHaveLength(1);
    expect(cached()).toEqual(["c101"]);
  });

  it("corrects a cache that Erome has moved past", async () => {
    await toggle();
    await client.toggleAlbumInCollection("c101", REF, "mock-csrf-token");
    expect(cached()).toEqual(["c101"]);
    await toggle({ saved: false });
    expect(posts()).toHaveLength(2);
    expect(cached()).toEqual([]);
  });

  it("keeps the save in its own collection on a stale token, and undo takes that back", async () => {
    await saver.read(client, { albumId: ALBUM });
    const before = libraryOf(data);
    const outcome = await toggle({ csrfToken: "stale", meta: META });
    expect(outcome).toMatchObject({ kind: "csrf_419", isConfirmed: false, isSavedOnDevice: true });
    expect(cached()).toEqual([]);
    expect(onDevice()).toBeUndefined();
    expect(mirror("c101")).toMatchObject({ albums: [ALBUM], pending: [ALBUM] });
    expect(libraryOf(data).albumMeta).toEqual({ [ALBUM]: META });
    await store.dispatch(outcome.inverse as Op);
    expect(libraryOf(data)).toEqual(before);
  });

  it("falls back to the device when logged out, without sending the toggle", async () => {
    mock.setGuest(true);
    expect(await toggle()).toMatchObject({
      kind: "logged_out",
      isConfirmed: false,
      dialog: null,
      isSavedOnDevice: true,
    });
    expect(posts()).toEqual([]);
    expect(onDevice()).toEqual([ALBUM]);
  });

  it("forgets the album when nobody knows whether the toggle landed", async () => {
    await saver.read(client, { albumId: ALBUM });
    expect(cached()).toEqual([]);
    const { toggleAlbumInCollection } = client;
    client = {
      ...client,
      async toggleAlbumInCollection(...args) {
        await toggleAlbumInCollection(...args);
        return { kind: "network", dialog: null };
      },
    };
    expect(await toggle()).toMatchObject({ kind: "network", isSavedOnDevice: true });
    expect(cached()).toBeUndefined();
    expect(eromeOf(data).collections).toHaveLength(3);
    expect(await toggle()).toMatchObject({ isConfirmed: true });
    expect(posts()).toHaveLength(1);
  });

  it("never saves to the device when removing fails", async () => {
    await toggle();
    const outcome = await toggle({ saved: false, csrfToken: "stale" });
    expect(outcome).toMatchObject({ kind: "csrf_419", isConfirmed: false, isSavedOnDevice: false });
    expect(cached()).toEqual(["c101"]);
    expect(onDevice()).toBeUndefined();
  });
});

const TOKEN = "mock-csrf-token";
const sendNext = () => saver.sendNext(client, { csrfToken: TOKEN });

describe("one list of collections", () => {
  it("mirrors Erome's collections by name and follows what each dialog says", async () => {
    await toggle({ meta: META });
    expect(libraryOf(data).collections).toEqual([
      {
        id: "erome-c101",
        eromeId: "c101",
        name: "Collection one",
        albums: [ALBUM],
        createdAt: NOW,
      },
      { id: "erome-c102", eromeId: "c102", name: "Collection two", albums: [], createdAt: NOW },
      { id: "erome-c103", eromeId: "c103", name: "Collection three", albums: [], createdAt: NOW },
    ]);
    expect(stateOf("c101")).toBe("synced");
    await client.toggleAlbumInCollection("c101", REF, TOKEN);
    await saver.read(client, { albumId: ALBUM });
    expect(mirror("c101")?.albums).toEqual([]);
  });

  it("shows a save at once, before Erome has answered", async () => {
    await saver.read(client, { albumId: ALBUM });
    let answer = () => {};
    const { fetchSaveModal } = client;
    client = {
      ...client,
      async fetchSaveModal(albumId) {
        await new Promise<void>((resolve) => (answer = resolve));
        return fetchSaveModal(albumId);
      },
    };
    const saving = toggle();
    await vi.waitFor(() => expect(mirror("c101")?.pending).toEqual([ALBUM]));
    expect(stateOf("c101")).toBe("waiting");
    answer();
    expect((await saving).isConfirmed).toBe(true);
    expect(stateOf("c101")).toBe("synced");
  });

  it("keeps saves and removals made while logged out, and sends them one at a time", async () => {
    await toggle();
    mock.setGuest(true);
    await toggle({ saved: false });
    await toggle({ albumId: "mk000002", collectionId: "erome-c102" });
    await saver.create(client, { albumId: "mk000003", name: "Evenings", csrfToken: TOKEN });
    expect([stateOf("c101"), stateOf("c102"), stateOf("made-1")]).toEqual(Array(3).fill("waiting"));
    expect(posts()).toHaveLength(1);
    expect(await sendNext()).toEqual({ kind: "logged_out", left: 3 });

    mock.setGuest(false);
    expect(await sendNext()).toEqual({ kind: "ok", left: 2 });
    expect(await sendNext()).toEqual({ kind: "ok", left: 1 });
    expect(await sendNext()).toEqual({ kind: "ok", left: 0 });
    expect(await sendNext()).toEqual({ kind: "ok", left: 0 });
    expect(posts()).toHaveLength(4);
    expect(mirror("c101")?.albums).toEqual([]);
    expect(mirror("c102")).toMatchObject({ albums: ["mk000002"] });
    expect(mirror("made-1")).toMatchObject({ eromeId: "c104", albums: ["mk000003"] });
    expect(libraryOf(data).collections.map(({ id }) => stateOf(id))).toEqual(
      Array(4).fill("synced"),
    );
  });

  it("does not let an album Erome removed hold up the rest", async () => {
    await saver.read(client, { albumId: ALBUM });
    await toggle({ albumId: "mk000002", csrfToken: "stale" });
    await toggle({ albumId: "mk000003", csrfToken: "stale" });
    mock.removeAlbum("mk000002");
    const { fetchSaveModal } = client;
    client = {
      ...client,
      fetchSaveModal: async (albumId) =>
        albumId === "mk000002" ? { kind: "network" } : fetchSaveModal(albumId),
    };
    expect(await sendNext()).toEqual({ kind: "ok", left: 1 });
    expect(libraryOf(data).albumMeta.mk000002?.goneAt).toBe(NOW);
    expect(await sendNext()).toEqual({ kind: "ok", left: 0 });
    expect(mirror("c101")?.albums).toEqual(["mk000002", "mk000003"]);
    expect(stateOf("c101")).toBe("synced");
  });
});

type Hold = { isHeld: boolean; release: () => void };

/** Holds the client's next call of one method until released, so a tap can land meanwhile. */
function holdNext(method: "fetchSaveModal" | "toggleAlbumInCollection" | "createCollection") {
  const call = client[method] as (...args: unknown[]) => Promise<unknown>;
  const hold: Hold = { isHeld: false, release: () => {} };
  const released = new Promise<void>((resolve) => (hold.release = resolve));
  let isArmed = true;
  client = {
    ...client,
    [method]: async (...args: unknown[]) => {
      if (isArmed) {
        isArmed = false;
        hold.isHeld = true;
        await released;
      }
      return call(...args);
    },
  };
  return hold;
}

const reached = (hold: Hold) => vi.waitFor(() => expect(hold.isHeld).toBe(true));
const wanted = (id: string, albums: string[]) =>
  vi.waitFor(() => expect(mirror(id)?.albums).toEqual(albums));

describe("a tap that takes back a change still on its way", () => {
  it.each(["fetchSaveModal", "toggleAlbumInCollection"] as const)(
    "keeps a re-checked album when the second request fails, tapped during %s",
    async (step) => {
      await toggle();
      const hold = holdNext(step);
      const removing = toggle({ saved: false });
      await reached(hold);
      const saving = toggle({ csrfToken: "stale" });
      await wanted("c101", [ALBUM]);
      hold.release();
      await Promise.all([removing, saving]);
      expect(mirror("c101")?.albums).toEqual([ALBUM]);
      // Whatever Erome was left with, the next send brings it to what the user sees.
      await sendNext();
      await saver.read(client, { albumId: ALBUM });
      expect(cached()).toEqual(["c101"]);
      expect(stateOf("c101")).toBe("synced");
    },
  );

  it("does not send it when it has not left yet", async () => {
    await toggle();
    const hold = holdNext("fetchSaveModal");
    const removing = toggle({ saved: false });
    await reached(hold);
    const saving = toggle();
    await wanted("c101", [ALBUM]);
    hold.release();
    expect((await removing).isConfirmed).toBe(false);
    expect((await saving).isConfirmed).toBe(true);
    expect(posts()).toHaveLength(1);
  });

  it("counts a waiting change taken back during its send as sent", async () => {
    await saver.read(client, { albumId: ALBUM });
    await toggle({ csrfToken: "stale" });
    const hold = holdNext("fetchSaveModal");
    const sending = sendNext();
    await reached(hold);
    const removing = toggle({ saved: false });
    await wanted("c101", []);
    hold.release();
    expect(await sending).toEqual({ kind: "ok", left: 0 });
    await removing;
    expect(posts()).toHaveLength(1);
    expect(stateOf("c101")).toBe("synced");
  });

  it("takes an album out of a collection Erome was still making", async () => {
    const hold = holdNext("createCollection");
    const creating = saver.create(client, { albumId: ALBUM, name: "Evenings", csrfToken: TOKEN });
    await reached(hold);
    await toggle({ collectionId: "made-1", saved: false });
    hold.release();
    await creating;
    expect(mirror("made-1")).toMatchObject({ eromeId: "c104", albums: [], pending: [ALBUM] });
    expect(await sendNext()).toEqual({ kind: "ok", left: 0 });
    expect(cached()).toEqual([]);
  });
});

describe("create", () => {
  const create = (name: string, csrfToken = TOKEN) =>
    saver.create(client, { albumId: ALBUM, name, csrfToken, meta: META });

  it("makes the collection here and on Erome, holding the album", async () => {
    expect(await create(" Evenings ")).toMatchObject({ kind: "ok", isConfirmed: true });
    expect(mirror("c104")).toEqual({
      id: "made-1",
      name: "Evenings",
      eromeId: "c104",
      albums: [ALBUM],
      createdAt: NOW,
    });
  });

  it("uses the collection that already has the name", async () => {
    await saver.read(client, { albumId: ALBUM });
    expect(await create("collection ONE")).toMatchObject({ isConfirmed: true });
    expect(libraryOf(data).collections).toHaveLength(3);
    expect(mirror("c101")?.albums).toEqual([ALBUM]);
  });

  it("undoes one that Erome never heard of", async () => {
    mock.setGuest(true);
    const outcome = await create("Evenings");
    expect(outcome).toMatchObject({ kind: "logged_out", isSavedOnDevice: true });
    await store.dispatch(outcome.inverse as Op);
    expect(libraryOf(data).collections).toEqual([]);
  });
});

describe("a collection the logged-in account does not have", () => {
  const LOST = { id: "erome-c900", eromeId: "c900", name: "Elsewhere", createdAt: 1 };
  const seed = (collections: Library["collections"]) =>
    store.dispatch({ type: "setLibrary", library: { ...EMPTY_LIBRARY, collections } });

  it("keeps the change waiting and sends nothing", async () => {
    await seed([{ ...LOST, albums: [] }]);
    const outcome = await toggle({ collectionId: "c900" });
    expect(outcome).toMatchObject({ kind: "missing", isConfirmed: false, isSavedOnDevice: true });
    expect(posts()).toEqual([]);
    expect(mirror("c900")).toMatchObject({ albums: [ALBUM], pending: [ALBUM] });
    expect(await toggle({ collectionId: "c900", saved: false })).toMatchObject({ kind: "missing" });
  });

  it("holds up no other change, and is reported once it is all that is left", async () => {
    await seed([
      { ...LOST, albums: [ALBUM, "mk000002"], pending: [ALBUM, "mk000002"] },
      { ...LOST, id: "one", eromeId: "c101", albums: ["mk000003"], pending: ["mk000003"] },
      { id: "own", name: "Own", albums: ["mk000004"], createdAt: 1 },
    ]);
    expect(await sendNext()).toEqual({ kind: "ok", left: 3 });
    expect(await sendNext()).toEqual({ kind: "ok", left: 2 });
    expect(await sendNext()).toEqual({ kind: "missing", left: 2 });
    expect(posts()).toEqual(["POST /collections/create-from-album", "POST /c/c101/add-album"]);
  });
});

describe("a collection kept on the phone", () => {
  const phone = () => mirror("phone");
  beforeEach(() =>
    store.dispatch({
      type: "setLibrary",
      library: {
        ...EMPTY_LIBRARY,
        collections: [
          { id: "phone", name: "Collection one", albums: [ALBUM], createdAt: 1, scope: "device" },
        ],
      },
    }),
  );

  it("takes saves and removals without a word to Erome", async () => {
    const album = { albumId: "mk000002", collectionId: "phone" };
    expect(await toggle(album)).toMatchObject({ kind: "ok", isConfirmed: true });
    const named = { albumId: "mk000003", name: "collection ONE", csrfToken: TOKEN };
    const saved = await saver.create(client, named);
    expect(phone()?.albums).toEqual([ALBUM, "mk000002", "mk000003"]);
    await store.dispatch(saved.inverse as Op);
    await toggle({ ...album, saved: false });
    expect(phone()?.albums).toEqual([ALBUM]);
    expect(await sendNext()).toEqual({ kind: "ok", left: 0 });
    expect(mock.requests).toEqual([]);
  });

  it("goes to Erome once the user sends it, into the collection of its name", async () => {
    await saver.read(client, { albumId: ALBUM });
    expect(phone()).not.toHaveProperty("eromeId");
    await store.dispatch({ type: "scopeCollection", id: "phone", isDeviceOnly: false });
    expect(await sendNext()).toEqual({ kind: "ok", left: 0 });
    expect(cached()).toHaveLength(1);
    expect(stateOf("phone")).toBe("synced");
  });
});

const deps = () => ({
  fetch: (url: string, init: RequestInit) => fetch(url, init),
  baseOrigin: mock.origin,
  timeoutMs: 5000,
});

describe("react", () => {
  const react = (reaction: Reaction, isOn: boolean, csrfToken = TOKEN) =>
    saver.react(createReactionsClient(deps()), {
      albumId: ALBUM,
      reaction,
      isOn,
      csrfToken,
      meta: META,
    });

  it.each([
    ["like", "liked"],
    ["repost", "reposted"],
  ] as const)("keeps a %s, with the album's details, once Erome has it", async (reaction, list) => {
    expect(await react(reaction, true)).toEqual({ kind: "ok", isOn: true });
    expect(libraryOf(data)).toMatchObject({ [list]: [ALBUM], albumMeta: { [ALBUM]: META } });
    expect(await react(reaction, false)).toEqual({ kind: "ok", isOn: false });
    expect(libraryOf(data)[list]).toEqual([]);
  });

  it("reposts once for a double tap", async () => {
    const both = await Promise.all([react("repost", true), react("repost", true)]);
    expect(both).toEqual(Array(2).fill({ kind: "ok", isOn: true }));
    expect(posts()).toEqual(["POST /album/repost"]);
  });

  it("records nothing after a stale token or while logged out", async () => {
    expect(await react("like", true, "stale")).toEqual({ kind: "csrf_419", isOn: null });
    mock.setGuest(true);
    expect(await react("like", true)).toEqual({ kind: "logged_out", isOn: null });
    expect(await react("repost", true)).toEqual({ kind: "logged_out", isOn: null });
    expect(libraryOf(data)).toMatchObject({ liked: [], reposted: [] });
  });
});

describe("follow", () => {
  const follow = (isFollowing: boolean, isStarred = isFollowing, csrfToken = TOKEN) =>
    saver.follow(createFollowClient(deps()), {
      creator: { name: "Creator-03", userId: "1000003" },
      isFollowing,
      isStarred,
      csrfToken,
    });
  const starred = () => libraryOf(data).starredCreators;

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
