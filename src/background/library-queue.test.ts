import { describe, expect, it } from "vitest";
import { queueOf } from "../domain/ops";
import type { Op } from "../domain/ops";
import { KEYS, MARK } from "../domain/schema";
import type { AlbumMeta } from "../domain/schema";
import { queryLibrary, queueLibrary } from "./library-queue";
import { createStore } from "./store";
import { memoryArea } from "./testdata/memory-area";

const NOW = 1_700_000_000_000;
const META: AlbumMeta = { title: "Album 002", creator: "creator-03", videos: 1, images: 1 };

async function setup() {
  const data: Record<string, unknown> = { [KEYS.schema]: 9 };
  const store = createStore(memoryArea(data), () => NOW);
  await store.dispatch({
    type: "batch",
    ops: [
      { type: "createCollection", id: "local", name: "Local" },
      {
        type: "libraryAdd",
        list: { kind: "collection", id: "local" },
        items: ["mk000001", "mk000002", "mk000003", "mk000004"],
      },
      { type: "libraryMeta", entries: [["mk000002", META]] },
      { type: "recordMarks", marks: [{ albumId: "mk000001", state: MARK.opened, at: 5 }] },
      { type: "queueAdd", albums: [{ id: "mk000003" }], profiles: [], placement: "end" },
    ],
  });
  return { data, store };
}

const queued = (data: Record<string, unknown>) => queueOf(data).albums.map((row) => row.id);

describe("library queries over the store", () => {
  it("reads marks only the store knows", async () => {
    const { store } = await setup();
    expect(await queryLibrary(store, { mark: "opened" })).toEqual(["mk000001"]);
  });

  it("queues a selection in one undoable step, with metadata and without duplicates", async () => {
    const { data, store } = await setup();
    const request = { filter: { mark: "unopened" }, isShuffled: false, placement: "next" } as const;
    const result = await queueLibrary(store, request, () => 0);
    expect(result.added).toBe(2);
    expect(queued(data)).toEqual(["mk000002", "mk000004", "mk000003"]);
    expect(queueOf(data).albums[0]).toEqual({ id: "mk000002", at: NOW, meta: META });
    await store.dispatch(result.inverse as Op);
    expect(queued(data)).toEqual(["mk000003"]);
  });

  it("shuffles into Next Up", async () => {
    const { data, store } = await setup();
    const request = { filter: {}, isShuffled: true, placement: "end" } as const;
    await queueLibrary(store, request, () => 0);
    expect(queued(data)).toEqual(["mk000003", "mk000002", "mk000004", "mk000001"]);
  });

  it("adds nothing for an empty selection", async () => {
    const { store } = await setup();
    const request = { filter: { tag: "none" }, isShuffled: false, placement: "end" } as const;
    expect(await queueLibrary(store, request, () => 0)).toEqual({ added: 0, inverse: null });
  });
});
