import { describe, expect, it } from "vitest";
import { applyOp, libraryOf } from "./ops";
import type { Op, StorageState } from "./ops";
import { EMPTY_LIBRARY, KEYS } from "./schema";
import type { Library } from "./schema";
import { EMPTY_SYNC } from "./sync";

const NOW = 1_700_000_000_000;
const META = { title: "Album", creator: "creator-02", videos: 2, images: 1 };

function apply(library: Library, op: Op, state: StorageState = {}) {
  const all = { ...state, [KEYS.library]: library };
  const { writes, inverse } = applyOp(all, op, NOW);
  return { after: libraryOf({ ...all, ...writes }), inverse };
}
const listed = (...ids: string[]) => ids.map((id) => ({ id, meta: META }));
const likedPage = (after: string | null, ...ids: string[]): Op => ({
  type: "mirrorPage",
  target: "liked",
  albums: listed(...ids),
  after,
});

describe("a page of a list", () => {
  it.each<[string, string[], string | null, string[], string[]]>([
    ["the first page of an empty list", [], null, ["c", "b", "a"], ["a", "b", "c"]],
    ["the page after it", ["d", "e"], "d", ["c", "b"], ["b", "c", "d", "e"]],
    ["one with a new album on top", ["a", "b"], null, ["c", "b"], ["a", "b", "c"]],
    ["one with an album in between", ["a", "c"], null, ["c", "b", "a"], ["a", "b", "c"]],
    ["one without an album that is here", ["a", "x", "b"], null, ["b", "a"], ["a", "x", "b"]],
    ["one whose neighbour is gone", ["a"], "zz", ["b"], ["a", "b"]],
  ])("goes in from old to new and takes nothing out: %s", (_name, liked, after, page, result) => {
    expect(apply({ ...EMPTY_LIBRARY, liked }, likedPage(after, ...page)).after.liked).toEqual(
      result,
    );
  });

  it("adds what it shows to what is known, tags included, and proves the album is there", () => {
    const known = { ...META, title: "Old", tags: ["#orbit"], goneAt: 5 };
    const library = { ...EMPTY_LIBRARY, liked: ["a"], albumMeta: { a: known } };
    expect(apply(library, likedPage(null, "a")).after.albumMeta).toEqual({
      a: { ...META, tags: ["#orbit"] },
    });
  });
});

describe("a follow Erome shows", () => {
  const base = { ...EMPTY_LIBRARY, starredCreators: ["private", "both"], followed: ["both"] };
  const show = (library: Library, name: string, isFollowing: boolean) => {
    const { after } = apply(library, { type: "mirrorFollow", name, isFollowing });
    const { starredCreators, followed, followPending } = after;
    return { starredCreators, followed, followPending };
  };

  it("brings a star, and its end takes away only the star that came with it", () => {
    expect(show(base, "New", true).starredCreators).toEqual(["private", "both", "new"]);
    expect(show(base, "both", false)).toEqual({ starredCreators: ["private"] });
    expect(show(base, "private", false).starredCreators).toEqual(["private", "both"]);
  });

  it("waits for a star or unstar Erome has yet to be told of", () => {
    const { after, inverse } = apply(base, {
      type: "starWant",
      name: "Both",
      isStarred: false,
      isPending: true,
    });
    expect(show(after, "both", true)).toEqual({
      starredCreators: ["private"],
      followed: ["both"],
      followPending: ["both"],
    });
    expect(show(after, "both", false)).toEqual({ starredCreators: ["private"] });
    expect(apply(after, inverse as Op).after).toEqual(base);
  });

  it("counts on a visit only for the account of the library, once it was synced", () => {
    const visit = (account: string): Op => ({
      type: "mirrorVisit",
      account,
      shown: {
        album: { albumId: "a", reactions: { like: true } },
        creator: { name: "new", isFollowing: true },
      },
    });
    const synced = { [KEYS.sync]: { ...EMPTY_SYNC, account: "creator-00", fullAt: 1 } };
    expect(apply(EMPTY_LIBRARY, visit("creator-07"), synced).after).toEqual(EMPTY_LIBRARY);
    const mine = { liked: ["a"], starredCreators: ["new"] };
    expect(apply(EMPTY_LIBRARY, visit("Creator-00"), synced).after).toMatchObject(mine);
    const early = { liked: ["a"], starredCreators: [] };
    expect(apply(EMPTY_LIBRARY, visit("creator-07")).after).toMatchObject(early);
  });
});
