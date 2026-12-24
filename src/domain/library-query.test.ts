import { describe, expect, it } from "vitest";
import { selectAlbums, starredShelf, tagShelf } from "./library-query";
import type { LibraryFilter, LibraryView } from "./library-query";
import { MARK } from "./schema";
import type { AlbumMeta, Mark } from "./schema";

const meta = (creator: string, videos: number): AlbumMeta => ({
  title: "Album",
  creator,
  videos,
  images: 1,
});

const MARKS: Record<string, Mark> = { mk1: [MARK.opened, 5], mk2: [MARK.seen, 5] };

const VIEW: LibraryView = {
  library: {
    collections: [
      { id: "local", name: "Local", albums: ["mk3", "mk1"], createdAt: 1 },
      { id: "c101", name: "Same id as on Erome", albums: ["mk4"], createdAt: 2 },
    ],
    albumTags: { mk1: ["meadow"], mk5: ["meadow", "orbit"] },
    starredCreators: ["creator-01"],
    pinnedTags: [],
    liked: [],
    reposted: [],
    albumMeta: {
      mk1: meta("Creator-01", 2),
      mk2: meta("creator-02", 0),
      mk3: meta("creator-01", 0),
    },
  },
  erome: {
    collections: [{ id: "c101", name: "Collection one" }],
    saved: { mk1: ["c101", "c102"], mk2: ["c101"], mk6: [] },
    readAt: 1,
  },
  markOf: (albumId) => MARKS[albumId],
};

describe("selectAlbums", () => {
  it.each<[string, LibraryFilter, string[]]>([
    ["everything kept, once each", {}, ["mk3", "mk1", "mk4", "mk2", "mk5"]],
    ["a local collection", { collection: { on: "device", id: "local" } }, ["mk3", "mk1"]],
    ["an Erome collection", { collection: { on: "erome", id: "c101" } }, ["mk1", "mk2"]],
    ["a missing collection", { collection: { on: "device", id: "gone" } }, []],
    ["a tag, however it is typed", { tag: " Meadow" }, ["mk1", "mk5"]],
    ["a creator, however it is typed", { creator: "CREATOR-01" }, ["mk3", "mk1"]],
    ["no album for a blank creator", { creator: "  " }, []],
    ["starred creators", { starredOnly: true }, ["mk3", "mk1"]],
    ["opened albums", { mark: "opened" }, ["mk1"]],
    ["unopened albums, seen ones included", { mark: "unopened" }, ["mk3", "mk4", "mk2", "mk5"]],
    ["videos only, unknown counts kept", { videosOnly: true }, ["mk1", "mk4", "mk5"]],
    [
      "all conditions together",
      {
        collection: { on: "erome", id: "c101" },
        tag: "meadow",
        starredOnly: true,
        videosOnly: true,
      },
      ["mk1"],
    ],
  ])("picks %s", (_name, filter, expected) => {
    expect(selectAlbums(VIEW, filter, null)).toEqual(expected);
  });

  it("shuffles without losing, repeating or reordering the stored albums", () => {
    const collection = { on: "device", id: "local" } as const;
    expect(selectAlbums(VIEW, { collection }, () => 0)).toEqual(["mk1", "mk3"]);
    expect(VIEW.library.collections[0]?.albums).toEqual(["mk3", "mk1"]);
    const all = selectAlbums(VIEW, {}, () => 0.4);
    expect([...all].sort()).toEqual(["mk1", "mk2", "mk3", "mk4", "mk5"]);
  });
});

describe("the shelves", () => {
  it("lists the user's tags with their albums", () => {
    expect(tagShelf(VIEW.library)).toEqual([
      { tag: "meadow", albums: ["mk1", "mk5"] },
      { tag: "orbit", albums: ["mk5"] },
    ]);
  });

  it("lists starred creators once, never a blank one, with how much of theirs is saved", () => {
    const starredCreators = ["creator-01", " Creator-01", "", "  ", "creator-09"];
    const library = {
      ...VIEW.library,
      starredCreators,
      albumMeta: { ...VIEW.library.albumMeta, mk4: meta(" ", 1) },
    };
    expect(starredShelf(library)).toEqual([
      { name: "creator-01", count: 2 },
      { name: "creator-09", count: 0 },
    ]);
    const view = { ...VIEW, library };
    expect(selectAlbums(view, { starredOnly: true }, null)).toEqual(["mk3", "mk1"]);
  });
});
