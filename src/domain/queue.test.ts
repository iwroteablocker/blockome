import { describe, expect, it } from "vitest";
import { markIn } from "./marks";
import { applyOp, queueOf } from "./ops";
import type { Op, StorageState } from "./ops";
import { hydrateMeta, moveToTop, pickNext, queueKeys, shuffle } from "./queue";
import type { QueueOp } from "./queue";
import { KEYS, MARK } from "./schema";
import type { AlbumMeta, Mark, Queue } from "./schema";

const NOW = 1_700_000_000_000;

const meta = (n: number): AlbumMeta => ({
  title: `Album ${String(n).padStart(3, "0")}`,
  creator: "creator-03",
  videos: n,
  images: 1,
});

const stateOf = (queue: Queue): StorageState => ({ [KEYS.queue]: queue });

const QUEUED: Queue = {
  albums: [
    { id: "mk000001", at: 10 },
    { id: "mk000002", at: 20, meta: meta(2) },
    { id: "mk000003", at: 30 },
  ],
  profiles: [
    { name: "creator-01", at: 10 },
    { name: "Creator-02", at: 20 },
  ],
};

/** Applies an op, checks it changed something, then applies its inverse. */
function roundTrip(start: Queue, op: Op) {
  const forward = applyOp(stateOf(start), op, NOW);
  expect(forward.inverse).not.toBeNull();
  const after = queueOf({ ...stateOf(start), ...forward.writes });
  const backward = applyOp(stateOf(after), forward.inverse as Op, NOW);
  return { after, restored: queueOf({ ...stateOf(after), ...backward.writes }), forward };
}

const ids = (queue: Queue) => queueKeys(queue, "albums");

describe("queue ops", () => {
  it("appends new rows stamped with the time, dedupes, and undo removes only what it added", () => {
    const op: QueueOp = {
      type: "queueAdd",
      albums: [{ id: "mk000002" }, { id: "mk000004", meta: meta(4) }, { id: "mk000004" }],
      profiles: ["CREATOR-01", "creator-05", "Creator-05"],
      placement: "end",
    };
    const { after, restored, forward } = roundTrip(QUEUED, op);
    expect(ids(after)).toEqual(["mk000001", "mk000002", "mk000003", "mk000004"]);
    expect(after.albums[3]).toEqual({ id: "mk000004", at: NOW, meta: meta(4) });
    expect(after.profiles.map((row) => row.name)).toEqual([
      "creator-01",
      "Creator-02",
      "creator-05",
    ]);
    expect(forward.inverse).toEqual({
      type: "queueRemove",
      albums: ["mk000004"],
      profiles: ["creator-05"],
    });
    expect(restored).toEqual(QUEUED);
  });

  it("plays next: new rows go on top in the order given", () => {
    const { after } = roundTrip(QUEUED, {
      type: "queueAdd",
      albums: [{ id: "mk000008" }, { id: "mk000009" }],
      profiles: [],
      placement: "next",
    });
    expect(ids(after)).toEqual(["mk000008", "mk000009", "mk000001", "mk000002", "mk000003"]);
  });

  it("changes nothing and offers no undo when every row is already queued", () => {
    const op: Op = {
      type: "queueAdd",
      albums: [{ id: "mk000001" }],
      profiles: ["CREATOR-02"],
      placement: "end",
    };
    expect(applyOp(stateOf(QUEUED), op, NOW)).toEqual({ writes: {}, inverse: null });
  });

  it("removes rows by key and undo puts each back at its old position", () => {
    const { after, restored } = roundTrip(QUEUED, {
      type: "queueRemove",
      albums: ["mk000001", "mk000003"],
      profiles: ["creator-02"],
    });
    expect(ids(after)).toEqual(["mk000002"]);
    expect(after.profiles.map((row) => row.name)).toEqual(["creator-01"]);
    expect(restored).toEqual(QUEUED);
  });

  it("clears one list and undo restores it whole", () => {
    const { after, restored } = roundTrip(QUEUED, { type: "queueClear", list: "albums" });
    expect(after).toEqual({ albums: [], profiles: QUEUED.profiles });
    expect(restored).toEqual(QUEUED);
  });

  it("moves a row to the top and undo restores the old order", () => {
    const { after, restored } = roundTrip(QUEUED, moveToTop(QUEUED, "albums", "mk000003"));
    expect(ids(after)).toEqual(["mk000003", "mk000001", "mk000002"]);
    expect(restored).toEqual(QUEUED);
  });

  it("reorders profiles by any-case keys and keeps unnamed rows after the named ones", () => {
    const { after, restored } = roundTrip(QUEUED, {
      type: "queueOrder",
      list: "profiles",
      keys: ["CREATOR-02", "creator-99"],
    });
    expect(after.profiles.map((row) => row.name)).toEqual(["Creator-02", "creator-01"]);
    expect(restored).toEqual(QUEUED);
  });

  it("shuffles uniformly with an injected random source and undo restores the order", () => {
    const sequence = [0.1, 0.9];
    const op = shuffle(QUEUED, "albums", () => sequence.shift() ?? 0);
    expect(op).toEqual({
      type: "queueOrder",
      list: "albums",
      keys: ["mk000003", "mk000002", "mk000001"],
    });
    expect(roundTrip(QUEUED, op).restored).toEqual(QUEUED);
  });

  it("fills metadata the caller already holds and undo clears it again", () => {
    const known = new Map([
      ["mk000001", meta(1)],
      ["mk000002", meta(2)],
      ["mk000099", meta(99)],
    ]);
    const op = hydrateMeta(QUEUED, known) as QueueOp;
    expect(op).toEqual({ type: "queueMeta", entries: [["mk000001", meta(1)]] });
    const { after, restored } = roundTrip(QUEUED, op);
    expect(after.albums[0]?.meta).toEqual(meta(1));
    expect(restored).toEqual(QUEUED);
    expect(hydrateMeta(after, known)).toBeNull();
  });
});

describe("pickNext", () => {
  const marks: Record<string, Mark> = {
    mk000001: [MARK.opened, 15],
    mk000002: [MARK.opened, 5],
    mk000003: [MARK.seen, 99],
  };
  const markOf = (albumId: string) => marks[albumId];

  it("takes the first album in order, passing over albums opened after they were queued", () => {
    expect(pickNext(QUEUED, markOf, null)).toEqual({
      album: QUEUED.albums[1],
      opened: ["mk000001"],
    });
  });

  it("keeps an album opened only before it was queued, and a seen one", () => {
    const waiting = pickNext(QUEUED, markOf, () => 0.99);
    expect(waiting.album?.id).toBe("mk000003");
    expect(pickNext(QUEUED, markOf, () => 0).album?.id).toBe("mk000002");
  });

  it("picks at random among the albums left, from the injected source", () => {
    const picks = [0, 0.34, 0.67].map(
      (roll) =>
        pickNext(
          QUEUED,
          () => undefined,
          () => roll,
        ).album?.id,
    );
    expect(picks).toEqual(["mk000001", "mk000002", "mk000003"]);
  });

  it("reads marks straight from the stored history shards", () => {
    const opened: Op = {
      type: "recordMarks",
      marks: [{ albumId: "mk000003", state: MARK.opened, at: 50 }],
    };
    const history = applyOp({}, opened, NOW).writes;
    expect(pickNext(QUEUED, (albumId) => markIn(history, albumId), null)).toEqual({
      album: QUEUED.albums[0],
      opened: ["mk000003"],
    });
  });

  it("returns no album when every one was opened after queueing", () => {
    expect(pickNext(QUEUED, (): Mark => [MARK.opened, 100], null)).toEqual({
      album: null,
      opened: ["mk000001", "mk000002", "mk000003"],
    });
    expect(pickNext({ albums: [], profiles: [] }, markOf, () => 0.5).album).toBeNull();
  });
});
