// @vitest-environment happy-dom
import { h, render } from "preact";
import { act } from "preact/test-utils";
import { afterEach, describe, expect, it } from "vitest";
import { applyOp, queueOf } from "../../domain/ops";
import type { StorageState } from "../../domain/ops";
import { shardKey } from "../../domain/schema";
import type { Action } from "../actions";
import { buildAlbumViews } from "../album-view";
import type { AlbumView } from "../album-view";
import { labelsFor } from "../labels";
import type { Shell } from "../shell";
import { nextQueued } from "./next-up";
import { NextUpSheet } from "./NextUpSheet";

const card = {
  id: "a1",
  title: "Album 001",
  creator: "creator-03",
  avatar: null,
  cover: "https://cdn.invalid/1.jpg",
  videos: 2,
  images: 1,
};
const QUEUED_AT = 1000;
const OPENED_AT = 2000;
const NOW = 3000;
const queuedRow = { albums: [{ id: card.id, at: QUEUED_AT }], profiles: [] };
const opened = { [shardKey(card.id)]: { [card.id]: [2, OPENED_AT] } };

let actions: Action[];

async function open(state: StorageState) {
  actions = [];
  const shell = {
    state,
    labels: labelsFor(state),
    albumId: card.id,
    run: (action: Action) => actions.push(action),
    closeSheet: () => {},
  } as unknown as Shell;
  const current = buildAlbumViews([card], state, 0)[0] as AlbumView;
  await act(() => render(h(NextUpSheet, { shell, startTab: "albums", current }), document.body));
}
const strip = () => document.querySelector('[aria-label="This album"]') as Element;

/** Taps the strip's button and returns the storage that leaves behind. */
async function tap(state: StorageState): Promise<StorageState> {
  await act(() => (strip().querySelector("button") as HTMLButtonElement).click());
  const [action] = actions;
  if (!action) throw new Error("nothing was run");
  return { ...state, ...applyOp(state, action.op, NOW).writes };
}

afterEach(() => render(null, document.body));

describe("the album on screen in Next Up", () => {
  it("is added with what it shows, stamped now, though it was opened before", async () => {
    const state: StorageState = { ...opened };
    await open(state);
    const after = await tap(state);
    expect(queueOf(after).albums).toEqual([
      {
        id: card.id,
        at: NOW,
        meta: { title: card.title, creator: card.creator, videos: 2, images: 1, cover: card.cover },
      },
    ]);
    expect(nextQueued(after, null)?.id).toBe(card.id);
  });

  it("says it is queued, and takes it off again", async () => {
    const state: StorageState = { "bo:queue": queuedRow };
    await open(state);
    expect(strip().textContent).toContain("Waiting in Next Up");
    expect(queueOf(await tap(state)).albums).toEqual([]);
  });

  it("is stamped anew where having opened it would skip it", async () => {
    const state: StorageState = { "bo:queue": queuedRow, ...opened };
    await open(state);
    expect(strip().textContent).toContain("Would be skipped");
    expect(nextQueued(state, null)).toBeNull();
    const after = await tap(state);
    expect(queueOf(after).albums).toMatchObject([{ id: card.id, at: NOW }]);
    expect(nextQueued(after, null)?.id).toBe(card.id);
  });
});
