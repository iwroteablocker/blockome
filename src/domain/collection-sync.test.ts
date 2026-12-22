import { describe, expect, it } from "vitest";
import { collectionState, mirrorDialog } from "./collection-sync";
import { applyOp, libraryOf } from "./ops";
import type { Op } from "./ops";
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

  it("keeps the collections of an account that is gone, and links them again when it is back", () => {
    const library = { ...LIBRARY, collections: [linked] };
    const other = mirrorDialog(library, "mk9", { collections: [TWO], savedIn: [] }, NOW);
    expect(other?.collections[0]).toEqual({ ...linked, eromeId: undefined });
    const back = mirrorDialog(
      other as Library,
      "mk1",
      { collections: [ONE], savedIn: ["c1"] },
      NOW,
    );
    expect(back?.collections[0]).toEqual({ ...linked, pending: ["mk2", "mk3"] });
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
