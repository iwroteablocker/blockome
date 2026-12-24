import { describe, expect, it } from "vitest";
import { DEVICE_COLLECTION, saveOnDeviceOp } from "./library";
import type { LibraryOp } from "./library";
import { applyOp, libraryOf } from "./ops";
import type { Op } from "./ops";
import { EMPTY_LIBRARY, KEYS } from "./schema";
import type { AlbumMeta, Library } from "./schema";

const NOW = 1_700_000_000_000;
const META: AlbumMeta = { title: "Album 001", creator: "creator-02", videos: 2, images: 1 };

const LIBRARY: Library = {
  collections: [
    { id: "one", name: "One", albums: ["mk000001", "mk000002", "mk000003"], createdAt: 1 },
    { id: "two", name: "Two", albums: [], createdAt: 2 },
    { id: "three", name: "Three", albums: ["mk000001"], createdAt: 3 },
  ],
  albumTags: { mk000001: ["meadow", "orbit"] },
  starredCreators: ["creator-01", "creator-02", "creator-03"],
  pinnedTags: ["harbor lights"],
  albumMeta: { mk000001: META },
  liked: [],
  reposted: [],
};

function apply(library: Library, op: Op) {
  const { writes, inverse } = applyOp({ [KEYS.library]: library }, op, NOW);
  return { after: libraryOf({ [KEYS.library]: library, ...writes }), writes, inverse };
}

const collection = (id: string) => ({ kind: "collection", id }) as const;
const tagsOf = (albumId: string) => ({ kind: "albumTags", albumId }) as const;

describe("library ops and their inverses", () => {
  const cases: [string, LibraryOp, Partial<Library>][] = [
    [
      "creates a collection with a trimmed name",
      { type: "createCollection", id: "four", name: "  Four " },
      {
        collections: [
          ...LIBRARY.collections,
          { id: "four", name: "Four", albums: [], createdAt: NOW },
        ],
      },
    ],
    [
      "renames a collection",
      { type: "renameCollection", id: "two", name: "Second" },
      {
        collections: LIBRARY.collections.map((entry) =>
          entry.id === "two" ? { ...entry, name: "Second" } : entry,
        ),
      },
    ],
    [
      "keeps a collection on the phone",
      { type: "scopeCollection", id: "two", isDeviceOnly: true },
      {
        collections: LIBRARY.collections.map((entry) =>
          entry.id === "two" ? { ...entry, scope: "device" } : entry,
        ),
      },
    ],
    [
      "deletes a collection from the middle",
      { type: "deleteCollection", id: "two" },
      { collections: LIBRARY.collections.filter((entry) => entry.id !== "two") },
    ],
    [
      "deletes a collection with its albums",
      { type: "deleteCollection", id: "one" },
      { collections: LIBRARY.collections.slice(1) },
    ],
    [
      "adds albums once, keeping the case of their ids",
      { type: "libraryAdd", list: collection("two"), items: ["aB1", "ab1", "aB1"] },
      {
        collections: LIBRARY.collections.map((entry) =>
          entry.id === "two" ? { ...entry, albums: ["aB1", "ab1"] } : entry,
        ),
      },
    ],
    [
      "removes albums from the ends of a collection",
      { type: "libraryRemove", list: collection("one"), items: ["mk000003", "mk000001"] },
      {
        collections: LIBRARY.collections.map((entry) =>
          entry.id === "one" ? { ...entry, albums: ["mk000002"] } : entry,
        ),
      },
    ],
    [
      "adds normalised tags to an album",
      { type: "libraryAdd", list: tagsOf("mk000002"), items: [" Granite  Hill ", "granite hill"] },
      { albumTags: { ...LIBRARY.albumTags, mk000002: ["granite hill"] } },
    ],
    [
      "removes one tag",
      { type: "libraryRemove", list: tagsOf("mk000001"), items: ["MEADOW"] },
      { albumTags: { mk000001: ["orbit"] } },
    ],
    [
      "drops the entry of an album without tags",
      { type: "libraryRemove", list: tagsOf("mk000001"), items: ["orbit", "meadow"] },
      { albumTags: {} },
    ],
    [
      "pins a tag",
      { type: "libraryAdd", list: { kind: "pinnedTags" }, items: ["Willow"] },
      { pinnedTags: ["harbor lights", "willow"] },
    ],
    [
      "unpins a tag",
      { type: "libraryRemove", list: { kind: "pinnedTags" }, items: ["harbor lights"] },
      { pinnedTags: [] },
    ],
    [
      "stars a creator by lower-cased name",
      { type: "libraryAdd", list: { kind: "starredCreators" }, items: ["Creator-04"] },
      { starredCreators: [...LIBRARY.starredCreators, "creator-04"] },
    ],
    [
      "unstars a creator",
      { type: "libraryRemove", list: { kind: "starredCreators" }, items: ["CREATOR-02"] },
      { starredCreators: ["creator-01", "creator-03"] },
    ],
    [
      "records and drops album metadata",
      {
        type: "libraryMeta",
        entries: [
          ["mk000001", null],
          ["mk000002", META],
        ],
      },
      { albumMeta: { mk000002: META } },
    ],
  ];

  it.each(cases)("%s", (_name, op, changed) => {
    const { after, inverse } = apply(LIBRARY, op);
    expect(after).toEqual({ ...LIBRARY, ...changed });
    const undone = apply(after, inverse as Op);
    expect(undone.after).toEqual(LIBRARY);
    // Undoing the undo redoes the change.
    expect(apply(LIBRARY, undone.inverse as Op).after).toEqual(after);
  });

  it.each<[string, LibraryOp]>([
    ["a blank collection name", { type: "createCollection", id: "four", name: "  " }],
    ["a collection id already in use", { type: "createCollection", id: "one", name: "Again" }],
    ["a rename to the same name", { type: "renameCollection", id: "one", name: " One" }],
    ["deleting a missing collection", { type: "deleteCollection", id: "nine" }],
    ["adding to a missing collection", { type: "libraryAdd", list: collection("x"), items: ["a"] }],
    [
      "an album already there",
      { type: "libraryAdd", list: collection("three"), items: ["mk000001"] },
    ],
    ["a blank tag", { type: "libraryAdd", list: tagsOf("mk000001"), items: ["  "] }],
    ["removing an absent tag", { type: "libraryRemove", list: tagsOf("mk9"), items: ["orbit"] }],
    ["the same metadata", { type: "libraryMeta", entries: [["mk000001", { ...META }]] }],
  ])("changes nothing for %s", (_name, op) => {
    expect(apply(LIBRARY, op)).toMatchObject({ writes: {}, inverse: null });
  });

  it("undoes a removal beside albums added since", () => {
    const removed = apply(LIBRARY, {
      type: "libraryRemove",
      list: collection("one"),
      items: ["mk000001"],
    });
    const later = apply(removed.after, {
      type: "libraryAdd",
      list: collection("one"),
      items: ["mk000009"],
    });
    expect(apply(later.after, removed.inverse as Op).after.collections[0]?.albums).toEqual([
      "mk000001",
      "mk000002",
      "mk000003",
      "mk000009",
    ]);
  });
});

describe("saveOnDeviceOp", () => {
  const saved = (library: Library) =>
    library.collections.find((entry) => entry.id === DEVICE_COLLECTION.id)?.albums;

  it("creates the device collection on the first save, and undo leaves no trace", () => {
    const first = apply(EMPTY_LIBRARY, saveOnDeviceOp("mk000001", META));
    expect(first.after.collections).toEqual([
      { ...DEVICE_COLLECTION, albums: ["mk000001"], createdAt: NOW },
    ]);
    expect(first.after.albumMeta).toEqual({ mk000001: META });
    expect(apply(first.after, first.inverse as Op).after).toEqual(EMPTY_LIBRARY);
  });

  it("undoing the first save keeps an album saved after it", () => {
    const first = apply(EMPTY_LIBRARY, saveOnDeviceOp("mk000001"));
    const second = apply(first.after, saveOnDeviceOp("mk000002"));
    expect(saved(apply(second.after, first.inverse as Op).after)).toEqual(["mk000002"]);
  });
});
