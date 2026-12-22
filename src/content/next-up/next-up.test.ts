import { describe, expect, it } from "vitest";
import type { StorageState } from "../../domain/ops";
import { createRule } from "../../domain/rules";
import { DEFAULT_SETTINGS, EMPTY_LIBRARY, KEYS, MARK, shardKey } from "../../domain/schema";
import type { AlbumMeta, Settings } from "../../domain/schema";
import { labelsFor } from "../labels";
import { agoText } from "./ago";
import { nextQueued, queuedRows } from "./next-up";

const plain = { [KEYS.dev]: { censored: false } };
const meta = (creator: string, videos = 1): AlbumMeta => ({
  title: "Album",
  creator,
  videos,
  images: 1,
});
const nextUp = (patch: Partial<Settings["nextUp"]>) => ({
  [KEYS.settings]: { ...DEFAULT_SETTINGS, nextUp: { ...DEFAULT_SETTINGS.nextUp, ...patch } },
});

const state: StorageState = {
  ...plain,
  [KEYS.queue]: {
    albums: [
      { id: "opened", at: 10, meta: meta("creator-01") },
      { id: "blocked", at: 10, meta: meta("creator-02") },
      { id: "photos", at: 10, meta: meta("creator-01", 0) },
      { id: "gone", at: 10, meta: meta("creator-01") },
      { id: "imported", at: 10 },
      { id: "last", at: 10, meta: meta("creator-01") },
    ],
    profiles: [],
  },
  [KEYS.rules]: { rules: [createRule({ kind: "block", on: "user", user: "creator-02" }, 0)] },
  [KEYS.library]: {
    ...EMPTY_LIBRARY,
    albumMeta: { gone: { ...meta("creator-01"), goneAt: 5 } },
  },
  [shardKey("opened")]: { opened: [MARK.opened, 20] },
};

describe("Next Up", () => {
  it("says why a row would not play, and lets a link nobody has seen yet through", () => {
    const reasons = queuedRows(state, labelsFor(state)).map(({ passedOver }) => passedOver);
    expect(reasons).toEqual([
      "Opened already",
      "Blocked: @creator-02",
      "Blocked: Photos only",
      "Removed by Erome",
      null,
      null,
    ]);
  });

  it("plays what the rows promise, never the album that is playing", () => {
    expect(nextQueued(state, null)?.id).toBe("imported");
    expect(nextQueued(state, "imported")?.id).toBe("last");
    expect(nextQueued({ ...state, ...nextUp({ skipOpened: false }) }, null)?.id).toBe("opened");
    expect(nextQueued(plain, null)).toBeNull();
  });

  it("keeps its random pick while the same album plays", () => {
    const random = { ...state, ...nextUp({ random: true }) };
    const picks = Array.from({ length: 5 }, () => nextQueued({ ...random }, "x")?.id);
    expect(new Set(picks).size).toBe(1);
    expect(["imported", "last"]).toContain(picks[0]);
  });
});

it.each([
  [59_000, "just now"],
  [60_000, "1 min ago"],
  [3 * 3_600_000, "3 h ago"],
  [30 * 3_600_000, "yesterday"],
  [72 * 3_600_000, "3 days ago"],
])("puts %d ms as %s", (passed, text) => {
  expect(agoText(1000, 1000 + passed)).toBe(text);
});
