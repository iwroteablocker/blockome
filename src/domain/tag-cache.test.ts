import { describe, expect, it } from "vitest";
import { TAG_CACHE_LIMIT } from "../config/tunables";
import { applyOp, keysFor, tagCacheOf } from "./ops";
import type { StorageState } from "./ops";
import { EMPTY_LIBRARY, KEYS } from "./schema";
import { knownTags } from "./tag-cache";

const cacheTags = (state: StorageState, albumId: string, tags: string[]) => {
  const result = applyOp(state, { type: "cacheAlbumTags", albumId, tags }, 0);
  expect(result.inverse).toBeNull();
  return { ...state, ...result.writes };
};

describe("tag cache", () => {
  it("normalises tags the way tag rules do, and replaces what it knew", () => {
    let state = cacheTags({}, "a1", ["#Meadow", " meadow ", "Night  Walk", "#"]);
    expect(tagCacheOf(state).albums).toEqual([["a1", ["meadow", "night walk"]]]);
    state = cacheTags(state, "b2", []);
    state = cacheTags(state, "a1", ["orbit"]);
    expect(tagCacheOf(state).albums).toEqual([
      ["b2", []],
      ["a1", ["orbit"]],
    ]);
  });

  it("writes only its own key, and nothing for tags it already holds", () => {
    const op = { type: "cacheAlbumTags", albumId: "a1", tags: ["#Orbit"] } as const;
    expect(keysFor({ ...op, tags: [...op.tags] })).toEqual([KEYS.tags]);
    const state = cacheTags({}, "a1", ["orbit"]);
    expect(applyOp(state, { ...op, tags: [...op.tags] }, 0).writes).toEqual({});
  });

  it("drops the oldest album past the limit", () => {
    const albums = Array.from({ length: TAG_CACHE_LIMIT }, (_, index) => [`a${index}`, ["x"]]);
    const state = cacheTags({ [KEYS.tags]: { albums } }, "new", ["y"]);
    const kept = tagCacheOf(state).albums;
    expect(kept).toHaveLength(TAG_CACHE_LIMIT);
    expect([kept[0]?.[0], kept.at(-1)?.[0]]).toEqual(["a1", "new"]);
  });

  it("joins Erome's tags with the user's own", () => {
    const library = { ...EMPTY_LIBRARY, albumTags: { a1: ["mine", "orbit"], b2: ["mine"] } };
    const known = knownTags({ albums: [["a1", ["orbit"]]] }, library);
    expect([...known]).toEqual([
      ["a1", ["orbit", "mine"]],
      ["b2", ["mine"]],
    ]);
  });
});
