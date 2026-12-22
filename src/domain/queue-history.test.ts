import { describe, expect, it } from "vitest";
import { QUEUE_HISTORY_LIMIT } from "../config/tunables";
import { applyOp, queueHistoryOf, queueOf } from "./ops";
import type { Op, StorageState } from "./ops";
import { pickNext } from "./queue";
import { KEYS, MARK } from "./schema";
import type { LeftRow, Mark, Queue } from "./schema";

const NOW = 1_700_000_000_000;

const QUEUED: Queue = {
  albums: [
    { id: "mk000001", at: 10 },
    { id: "mk000002", at: 20 },
  ],
  profiles: [{ name: "Creator-01", at: 10 }],
};

function step(state: StorageState, op: Op, now = NOW) {
  const { writes, inverse } = applyOp(state, op, now);
  return { state: { ...state, ...writes }, inverse };
}
const left = (state: StorageState) =>
  queueHistoryOf(state).entries.map(({ outcome, row }) => [
    "id" in row ? row.id : row.name,
    outcome,
  ]);
const leave = (id: string, outcome: LeftRow["outcome"]): Op => ({
  type: "queueLeave",
  albums: [id],
  profiles: [],
  outcome,
});

describe("leaving Next Up", () => {
  const start: StorageState = { [KEYS.queue]: QUEUED };

  it("records rows as they were queued, newest first, and undo restores both lists", () => {
    const first = step(start, leave("mk000001", "skipped"), 100);
    const both = step(
      first.state,
      { type: "queueLeave", albums: [], profiles: ["creator-01"], outcome: "played" },
      200,
    );
    expect(queueHistoryOf(both.state).entries).toEqual([
      { list: "profiles", row: { name: "Creator-01", at: 10 }, outcome: "played", at: 200 },
      { list: "albums", row: { id: "mk000001", at: 10 }, outcome: "skipped", at: 100 },
    ]);
    const undone = step(step(both.state, both.inverse as Op).state, first.inverse as Op);
    expect(queueOf(undone.state)).toEqual(QUEUED);
    expect(left(undone.state)).toEqual([]);
  });

  it("records nothing for an album that was not queued", () => {
    expect(applyOp(start, leave("mk000009", "played"), NOW)).toEqual({ writes: {}, inverse: null });
  });

  it("lists an album once, as it last left, and undo brings the older entry back", () => {
    const first = step(start, leave("mk000001", "skipped"), 100);
    const again = step(first.state, {
      type: "queueAdd",
      albums: [{ id: "mk000001" }],
      profiles: [],
      placement: "end",
    });
    const second = step(again.state, leave("mk000001", "removed"), 300);
    expect(left(second.state)).toEqual([["mk000001", "removed"]]);
    expect(left(step(second.state, second.inverse as Op).state)).toEqual([["mk000001", "skipped"]]);
  });

  it("turns a skipped album into a played one", () => {
    const { state } = step(start, leave("mk000002", "skipped"));
    const op: Op = { type: "historyOutcome", albumId: "mk000002", outcome: "played" };
    const played = step(state, op);
    expect(left(played.state)).toEqual([["mk000002", "played"]]);
    expect(applyOp(played.state, op, NOW).inverse).toBeNull();
    expect(left(step(played.state, played.inverse as Op).state)).toEqual([["mk000002", "skipped"]]);
  });
});

it(`keeps the last ${QUEUE_HISTORY_LIMIT}, and undo brings the one that fell off back`, () => {
  const entries = Array.from({ length: QUEUE_HISTORY_LIMIT }, (_, index): LeftRow => ({
    list: "albums",
    row: { id: `old${index}`, at: 0 },
    outcome: "played",
    at: QUEUE_HISTORY_LIMIT - index,
  }));
  const start = { [KEYS.queue]: QUEUED, [KEYS.queueHistory]: { entries } };
  const { state, inverse } = step(start, leave("mk000001", "removed"));
  expect(left(state)).toHaveLength(QUEUE_HISTORY_LIMIT);
  expect(left(state)[0]).toEqual(["mk000001", "removed"]);
  expect(queueHistoryOf(step(state, inverse as Op).state)).toEqual({ entries });
});

describe("what plays next", () => {
  const opened = (): Mark => [MARK.opened, 50];

  it("plays opened albums too once Skip opened is off", () => {
    expect(pickNext(QUEUED, opened, null).album).toBeNull();
    const pick = pickNext(QUEUED, opened, null, { isSkippingOpened: false });
    expect(pick).toEqual({ album: QUEUED.albums[0], opened: [] });
  });

  it("passes over a blocked album without calling it opened", () => {
    const pick = pickNext(QUEUED, () => undefined, null, {
      isPassedOver: ({ id }) => id === "mk000001",
    });
    expect(pick).toEqual({ album: QUEUED.albums[1], opened: [] });
  });

  it("plays a re-queued album although it was opened before", () => {
    const gone = step({ [KEYS.queue]: QUEUED }, leave("mk000001", "skipped"));
    const op: Op = {
      type: "queueAdd",
      albums: [{ id: "mk000001" }],
      profiles: [],
      placement: "end",
    };
    const queue = queueOf(step(gone.state, op).state);
    expect(pickNext(queue, opened, null).album).toEqual({ id: "mk000001", at: NOW });
  });
});
