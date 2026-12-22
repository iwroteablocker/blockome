import { describe, expect, it } from "vitest";
import { MARKS_PER_SHARD_PER_STATE, SNAPSHOT_LIMIT } from "../config/tunables";
import { applyOp, keysFor, rulesOf, settingsOf } from "./ops";
import type { Op, StorageState } from "./ops";
import { createRule } from "./rules";
import type { Rule } from "./rules";
import { KEYS, MARK, shardKey } from "./schema";

const NOW = 1_700_000_000_000;

const userRule = (user: string) => createRule({ kind: "block", on: "user", user }, NOW) as Rule;

/** Applies an op, then its inverse, the way the store does, and returns both states. */
function roundTrip(start: StorageState, op: Op) {
  const forward = applyOp(start, op, NOW);
  const after = { ...start, ...forward.writes };
  expect(forward.inverse).not.toBeNull();
  const backward = applyOp(after, forward.inverse as Op, NOW);
  return { after, restored: { ...after, ...backward.writes }, forward };
}

/** Storage holding the given marks, sharded the way the store writes them. */
function withMarks(marks: Record<string, [1 | 2, number]>): StorageState {
  const state: StorageState = {};
  for (const [albumId, mark] of Object.entries(marks)) {
    const key = shardKey(albumId);
    state[key] = { ...(state[key] as object), [albumId]: mark };
  }
  return state;
}

function markOf(state: StorageState, albumId: string) {
  return (state[shardKey(albumId)] as Record<string, unknown> | undefined)?.[albumId];
}

describe("rule ops", () => {
  const start = { [KEYS.rules]: { rules: [userRule("creator-01")] } };

  it("adds new rules, skips duplicates, and undoes exactly", () => {
    const op: Op = { type: "addRules", rules: [userRule("creator-01"), userRule("creator-02")] };
    const { after, restored, forward } = roundTrip(start, op);
    expect(rulesOf(after).map((rule) => rule.id)).toEqual([
      "block:user:creator-01",
      "block:user:creator-02",
    ]);
    expect(forward.inverse).toEqual({ type: "removeRules", ids: ["block:user:creator-02"] });
    expect(restored).toEqual(start);
  });

  it("removes rules and undo puts them back", () => {
    const { after, restored } = roundTrip(start, {
      type: "removeRules",
      ids: ["block:user:creator-01"],
    });
    expect(rulesOf(after)).toEqual([]);
    expect(rulesOf(restored)).toEqual(rulesOf(start));
  });

  it("writes nothing and offers no undo when nothing changes", () => {
    expect(applyOp(start, { type: "addRules", rules: [userRule("creator-01")] }, NOW)).toEqual({
      writes: {},
      inverse: null,
    });
    expect(applyOp(start, { type: "removeRules", ids: ["missing"] }, NOW).inverse).toBeNull();
  });
});

describe("setSettings", () => {
  it("patches over defaults and undoes only the patched keys", () => {
    const { after, restored, forward } = roundTrip(
      {},
      { type: "setSettings", patch: { videosOnly: false } },
    );
    expect(settingsOf(after).videosOnly).toBe(false);
    expect(forward.inverse).toEqual({ type: "setSettings", patch: { videosOnly: true } });
    expect(settingsOf(restored)).toEqual(settingsOf({}));
  });
});

describe("mark ops", () => {
  it("moves marks up the ladder only", () => {
    const start = withMarks({ seenAlbum: [MARK.seen, 1], openedAlbum: [MARK.opened, 1] });
    const op: Op = {
      type: "recordMarks",
      marks: [
        { albumId: "seenAlbum", state: MARK.opened, at: 2 },
        { albumId: "openedAlbum", state: MARK.seen, at: 2 },
        { albumId: "newAlbum", state: MARK.seen, at: 2 },
      ],
    };
    const { after, restored } = roundTrip(start, op);
    expect(markOf(after, "seenAlbum")).toEqual([MARK.opened, 2]);
    expect(markOf(after, "openedAlbum")).toEqual([MARK.opened, 1]);
    expect(markOf(after, "newAlbum")).toEqual([MARK.seen, 2]);
    expect(markOf(restored, "seenAlbum")).toEqual([MARK.seen, 1]);
    expect(markOf(restored, "newAlbum")).toBeUndefined();
  });

  it("touches only the shards of the albums involved", () => {
    const op: Op = { type: "recordMarks", marks: [{ albumId: "one", state: MARK.seen, at: 1 }] };
    expect(keysFor(op)).toEqual([shardKey("one")]);
    expect(Object.keys(applyOp({}, op, NOW).writes)).toEqual([shardKey("one")]);
  });

  it("evicts the oldest marks of a state past the shard cap, and undo restores them", () => {
    const target = shardKey("album-0");
    const sameShard: string[] = [];
    for (let index = 0; sameShard.length <= MARKS_PER_SHARD_PER_STATE; index += 1) {
      if (shardKey(`album-${index}`) === target) sameShard.push(`album-${index}`);
    }
    const [newest, ...older] = sameShard as [string, ...string[]];
    const start = withMarks(
      Object.fromEntries(older.map((id, index) => [id, [MARK.seen, index + 10]])),
    );
    const { after, restored } = roundTrip(start, {
      type: "recordMarks",
      marks: [{ albumId: newest, state: MARK.seen, at: NOW }],
    });
    expect(Object.keys(after[target] as object)).toHaveLength(MARKS_PER_SHARD_PER_STATE);
    expect(markOf(after, older[0] as string)).toBeUndefined();
    expect(markOf(after, newest)).toEqual([MARK.seen, NOW]);
    expect(restored[target]).toEqual(start[target]);
  });

  it("clears every shard and undo brings every mark back", () => {
    const start = withMarks({ a1: [MARK.seen, 1], b2: [MARK.opened, 2], c3: [MARK.seen, 3] });
    const { after, restored } = roundTrip(start, { type: "clearMarks" });
    for (const key of Object.keys(start)) expect(after[key]).toEqual({});
    expect(restored).toEqual(start);
  });
});

describe("snapshot and batch", () => {
  it("keeps the newest snapshots up to the limit", () => {
    let state: StorageState = {};
    for (let index = 0; index < SNAPSHOT_LIMIT + 2; index += 1) {
      state = {
        ...state,
        ...applyOp(state, { type: "snapshot", reason: `r${index}` }, index).writes,
      };
    }
    const reasons = (state[KEYS.snapshots] as { reason: string }[]).map((entry) => entry.reason);
    expect(reasons).toEqual(["r2", "r3", "r4", "r5", "r6"]);
  });

  it("undoes a batch in reverse order", () => {
    const start = { [KEYS.rules]: { rules: [userRule("creator-01")] } };
    const op: Op = {
      type: "batch",
      ops: [
        { type: "snapshot", reason: "before clearing rules" },
        { type: "setRules", rules: [] },
        { type: "addRules", rules: [userRule("creator-07")] },
      ],
    };
    const { after, restored } = roundTrip(start, op);
    expect(rulesOf(after).map((rule) => rule.id)).toEqual(["block:user:creator-07"]);
    expect(rulesOf(restored)).toEqual(rulesOf(start));
    expect(restored[KEYS.snapshots]).toEqual(after[KEYS.snapshots]);
  });
});
