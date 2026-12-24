import { describe, expect, it } from "vitest";
import { allUnsynced, collectionState, mirrorDialog } from "./collection-sync";
import { applyOp, libraryOf } from "./ops";
import type { Op } from "./ops";
import type { Reactions } from "../erome/reactions";
import { EMPTY_LIBRARY, KEYS } from "./schema";
import type { AlbumMeta, Library, LocalCollection } from "./schema";

const NOW = 1_700_000_000_000;
const META: AlbumMeta = { title: "Album 001", creator: "creator-02", videos: 2, images: 1 };

const linked: LocalCollection = {
  id: "erome-c1",
  eromeId: "c1",
  name: "One",
  albums: ["mk1", "mk2", "mk3"],
  createdAt: 1,
};
const own: LocalCollection = { id: "own", name: "Own", albums: ["mk1"], createdAt: 2 };
const LIBRARY: Library = {
  ...EMPTY_LIBRARY,
  collections: [linked, own],
  albumMeta: { mk1: META },
};

function apply(library: Library, op: Op) {
  const state = { [KEYS.library]: library };
  const { writes, inverse } = applyOp(state, op, NOW);
  return { after: libraryOf({ ...state, ...writes }), inverse };
}
const want = (id: string, albumId: string, isWanted: boolean): Op => ({
  type: "collectionWant",
  id,
  albumId,
  isWanted,
  isPending: true,
});
const [ONE, TWO] = [
  { id: "c1", name: "One" },
  { id: "c2", name: "Two" },
];

describe("a change the user makes", () => {
  it.each([
    ["taking out", "mk2", false, ["mk1", "mk3"]],
    ["putting in", "mk4", true, ["mk1", "mk2", "mk3", "mk4"]],
  ])("%s waits for Erome, and undo is exact", (_name, albumId, isWanted, albums) => {
    const { after, inverse } = apply(LIBRARY, want("erome-c1", albumId, isWanted));
    expect(after.collections[0]).toEqual({ ...linked, albums, pending: [albumId] });
    expect(apply(after, inverse as Op).after).toEqual(LIBRARY);
  });

  it("changes nothing when the album is there already, or the collection is not", () => {
    expect(apply(LIBRARY, want("erome-c1", "mk1", true)).inverse).toBeNull();
    expect(apply(LIBRARY, want("nine", "mk1", true)).inverse).toBeNull();
  });

  it("tracks nothing for a collection Erome does not have", () => {
    const { after } = apply(LIBRARY, want("own", "mk9", true));
    expect(after.collections[1]).toEqual({ ...own, albums: ["mk1", "mk9"] });
  });
});

describe("a Save dialog", () => {
  const mirror = (library: Library, savedIn: string[], collections = [ONE], albumId = "mk1") =>
    mirrorDialog(library, albumId, { collections, savedIn }, NOW)?.collections;

  it("settles a pending change it agrees with, and leaves one it does not", () => {
    const pending = { ...linked, albums: ["mk1"], pending: ["mk1"] };
    const library = { ...LIBRARY, collections: [pending] };
    expect(mirror(library, ["c1"])).toEqual([{ ...linked, albums: ["mk1"] }]);
    expect(mirror(library, [])).toBeUndefined();
  });

  it("is followed where nothing is pending", () => {
    const library = { ...LIBRARY, collections: [linked] };
    expect(mirror(library, [])).toEqual([{ ...linked, albums: ["mk2", "mk3"] }]);
    expect(mirror(library, ["c1"], [ONE], "mk9")?.[0]?.albums).toEqual([
      "mk1",
      "mk2",
      "mk3",
      "mk9",
    ]);
  });

  it("links a collection made here to Erome's of the same name, its other albums waiting", () => {
    const library = { ...LIBRARY, collections: [{ ...own, name: " two", albums: ["mk1", "mk2"] }] };
    expect(mirror(library, ["c2"], [TWO])).toEqual([
      {
        id: "own",
        name: "Two",
        eromeId: "c2",
        albums: ["mk1", "mk2"],
        pending: ["mk2"],
        createdAt: 2,
      },
    ]);
  });

  it("never ties a collection that is to stay on the phone to one of the same name", () => {
    const phone: LocalCollection = { ...own, name: "Two", scope: "device" };
    const after = mirror({ ...LIBRARY, collections: [phone] }, ["c2"], [TWO]);
    expect(after).toEqual([
      phone,
      { id: "erome-c2", eromeId: "c2", name: "Two", albums: ["mk1"], createdAt: NOW },
    ]);
  });

  it("ties a mirror an older version let go of to its twin again, with nothing to send", () => {
    const loose: LocalCollection = { ...linked, scope: "device" };
    delete loose.eromeId;
    expect(mirror({ ...LIBRARY, collections: [loose] }, ["c1"])).toEqual([linked]);
  });
});

describe("a Save dialog that leaves collections out", () => {
  const albumsOf = (at: number) => Array.from({ length: 30 }, (_, n) => `mk${at * 30 + n}`);
  const collections = Array.from({ length: 10 }, (_, at) => ({
    id: `erome-c${at}`,
    eromeId: `c${at}`,
    name: `Collection ${at}`,
    albums: albumsOf(at),
    createdAt: 1,
  }));
  const library: Library = { ...EMPTY_LIBRARY, collections };
  const offered = collections.map(({ eromeId, name }) => ({ id: eromeId, name }));
  const other = [{ id: "x1", name: "Collection 3" }];

  it.each([
    ["none, all being there", offered, ["c0"], 10],
    ["every one, having no rows", [], [], 10],
    ["every one, being another account's", other, ["x1"], 11],
    ["one, deleted on Erome", offered.slice(1), [], 10],
  ])("unlinks nothing and leaves nothing waiting: %s", (_name, rows, savedIn, linkedCount) => {
    const dialog = { collections: rows, savedIn };
    const after = mirrorDialog(library, "mk0", dialog, NOW) ?? library;
    expect(after.collections.filter(({ eromeId }) => eromeId)).toHaveLength(linkedCount);
    expect(allUnsynced(after)).toEqual([]);
    expect(after.collections.slice(0, 10)).toEqual(collections);
  });
});

describe("what is known of likes and reposts", () => {
  const mirrored = (library: Library, reactions: Reactions) =>
    apply(library, { type: "mirrorReactions", albumId: "mk9", reactions });

  it("follows Erome both ways, and leaves alone what Erome did not say", () => {
    const { after, inverse } = mirrored(LIBRARY, { like: true, repost: true });
    expect([after.liked, after.reposted, inverse]).toEqual([["mk9"], ["mk9"], null]);
    const { after: later } = mirrored(after, { like: false });
    expect([later.liked, later.reposted]).toEqual([[], ["mk9"]]);
  });

  it("keeps the details of a liked album", () => {
    const { after } = mirrored(LIBRARY, { like: true });
    const op: Op = { type: "libraryRemember", albumId: "mk9", meta: META };
    expect(apply(after, op).after.albumMeta.mk9).toEqual(META);
  });
});

describe("a library from before collections could stay on the phone", () => {
  it("keeps what Erome does not have there, and lets later ones go to both", () => {
    const old: Partial<Library> = { ...LIBRARY };
    delete old.liked;
    delete old.reposted;
    const state = { [KEYS.library]: old };
    const op: Op = { type: "createCollection", id: "new", name: "New" };
    const after = libraryOf({ ...state, ...applyOp(state, op, NOW).writes });
    expect(after.collections.map(({ id, scope }) => [id, scope])).toEqual([
      ["erome-c1", undefined],
      ["own", "device"],
      ["new", undefined],
    ]);
    expect(allUnsynced(after)).toEqual([]);
  });
});

describe("what is left of an album", () => {
  const seen: AlbumMeta = {
    ...META,
    title: "",
    cover: "https://cdn.invalid/1.jpg",
    tags: ["#orbit"],
  };

  it("gathers what pages show, without losing what one leaves out", () => {
    const op: Op = { type: "libraryRemember", albumId: "mk1", meta: seen };
    const { after, inverse } = apply(LIBRARY, op);
    expect(after.albumMeta.mk1).toEqual({ ...seen, title: META.title });
    expect(apply(after, inverse as Op).after).toEqual(LIBRARY);
    const unknown = { title: "", creator: "", videos: 0, images: 0 };
    expect(apply(after, { ...op, meta: unknown }).inverse).toBeNull();
  });

  it("stays when Erome removes the album, until a page shows it again", () => {
    const gone = apply(LIBRARY, { type: "albumGone", albumId: "mk1" }).after;
    expect(gone.albumMeta.mk1).toEqual({ ...META, goneAt: NOW });
    expect(gone.collections).toEqual(LIBRARY.collections);
    const back = apply(gone, { type: "libraryRemember", albumId: "mk1", meta: META }).after;
    expect(back).toEqual(LIBRARY);
  });

  it("is kept only for albums the user saved or tagged", () => {
    expect(apply(LIBRARY, { type: "albumGone", albumId: "mk9" }).inverse).toBeNull();
    const op: Op = { type: "libraryRemember", albumId: "mk9", meta: META };
    expect(apply(LIBRARY, op).inverse).toBeNull();
  });
});

describe("the state of a collection", () => {
  const goneMeta = { ...META, goneAt: 5 };
  it.each<[string, LocalCollection, Library["albumMeta"], string]>([
    ["confirmed", linked, {}, "synced"],
    ["with a change under way", { ...linked, pending: ["mk1"] }, {}, "waiting"],
    ["unknown to Erome", own, {}, "waiting"],
    ["kept on the phone", { ...own, scope: "device" }, {}, "device"],
    [
      "waiting only for a removed album",
      { ...linked, pending: ["mk1"] },
      { mk1: goneMeta },
      "synced",
    ],
    ["holding removed albums alone", own, { mk1: goneMeta }, "preserved"],
  ])("%s", (_name, collection, albumMeta, state) => {
    expect(collectionState({ ...EMPTY_LIBRARY, albumMeta }, collection)).toBe(state);
  });
});
