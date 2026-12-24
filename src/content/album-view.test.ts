import { describe, expect, it } from "vitest";
import type { StorageState } from "../domain/ops";
import { createRule } from "../domain/rules";
import type { Rule, RuleInput } from "../domain/rules";
import { DEFAULT_SETTINGS, EMPTY_LIBRARY, KEYS, MARK, shardKey } from "../domain/schema";
import type { AlbumCard } from "../erome/list-page";
import { toggleRule } from "./actions";
import { blockGroups, buildAlbumViews, canPlay, cardDetail, cardStatus } from "./album-view";
import { labelsFor } from "./labels";

const SHOWN_AT = 1000;
const plain = { [KEYS.dev]: { censored: false } };

const cardOf = (id: string, patch: Partial<AlbumCard> = {}): AlbumCard => ({
  id,
  title: "Album 001 meadow",
  creator: "creator-03",
  avatar: null,
  cover: null,
  videos: 1,
  images: 0,
  ...patch,
});

const rulesState = (...inputs: RuleInput[]): StorageState => ({
  ...plain,
  [KEYS.rules]: { rules: inputs.map((input) => createRule(input, 0) as Rule) },
});

function viewOf(state: StorageState, card = cardOf("a1")) {
  const [view] = buildAlbumViews([card], state, SHOWN_AT);
  if (!view) throw new Error("no view");
  return view;
}

const statusOf = (state: StorageState, card?: AlbumCard) =>
  cardStatus(viewOf(state, card), labelsFor(state));

describe("what blocks a page", () => {
  const state = rulesState(
    { kind: "block", on: "user", user: "creator-03" },
    { kind: "block", on: "word", word: "meadow", scope: "title" },
  );
  const views = buildAlbumViews(
    [
      cardOf("a1", { creator: "creator-04" }),
      cardOf("a2"),
      cardOf("a3"),
      cardOf("a4", { videos: 0 }),
      cardOf("a5", { creator: "creator-05", title: "Album 005 orbit" }),
    ],
    state,
    SHOWN_AT,
  );

  it("counts each blocked album under the one rule that blocks it, widest first", () => {
    const groups = blockGroups(views).map(({ rule, count }) => [rule?.id ?? null, count]);
    expect(groups).toEqual([
      ["block:user:creator-03", 2],
      ["block:word:title:meadow", 1],
      [null, 1],
    ]);
  });

  it("shows and plays a bypassed album while still saying the rules block it", () => {
    const bypassed = views.map((view) => ({ ...view, isBypassed: true }));
    expect(bypassed.every(canPlay)).toBe(true);
    expect(bypassed.map((view) => cardStatus(view, labelsFor(state)).state)).toEqual(
      views.map(() => "clear"),
    );
    expect(blockGroups(bypassed)).toEqual(blockGroups(views));
    expect(views.map(canPlay)).toEqual([false, false, false, false, true]);
  });
});

describe("what the user did with an album", () => {
  it("is read from the library, each on its own", () => {
    const collections = [{ id: "own", name: "Own", albums: ["a3"], createdAt: 1 }];
    const library = { ...EMPTY_LIBRARY, liked: ["a1", "a2"], reposted: ["a2"], collections };
    const state = { ...plain, [KEYS.library]: library };
    const cards = ["a1", "a2", "a3", "a4"].map((id) => cardOf(id));
    const known = buildAlbumViews(cards, state, SHOWN_AT).map((view) => [
      view.isLiked,
      view.isReposted,
      view.isSaved,
    ]);
    expect(known).toEqual([
      [true, false, false],
      [true, true, false],
      [false, false, true],
      [false, false, false],
    ]);
  });
});

describe("card status", () => {
  it("matches a tag rule only where the album's tags are known", () => {
    const state = rulesState({ kind: "block", on: "tag", tag: "Orbit" });
    expect(statusOf(state)).toEqual({ state: "clear" });
    const seen = { ...state, [KEYS.tags]: { albums: [["a1", ["orbit"]]] } };
    expect(statusOf(seen)).toEqual({ state: "blocked", reason: "#orbit" });
  });

  it("names the reason for photo-only and single-album blocks", () => {
    const state = rulesState({ kind: "block", on: "album", albumId: "a1", title: "Album 001" });
    expect(statusOf(state)).toEqual({ state: "blocked", reason: "This album" });
    expect(statusOf(state, cardOf("a2", { videos: 0 }))).toEqual({
      state: "blocked",
      reason: "Photos only",
    });
  });

  it("never lets a censored build name a real creator or word", () => {
    const state = {
      ...rulesState({ kind: "block", on: "user", user: "creator-03" }),
      [KEYS.dev]: { censored: true },
    };
    const labels = labelsFor(state);
    const drawn = [
      JSON.stringify(cardStatus(viewOf(state), labels)),
      labels.title("a1", "meadow walk"),
      labels.image("a1", "https://cdn.invalid/real.jpg"),
    ].join();
    expect(drawn).not.toMatch(/creator-03|meadow|real\.jpg/);
  });
});

describe("marks", () => {
  const withMark = (state: number, at: number) => ({ [shardKey("a1")]: { a1: [state, at] } });

  it.each([
    [
      "seen before this visit",
      withMark(MARK.seen, SHOWN_AT - 1),
      { isSeen: true, isOpened: false },
    ],
    [
      "seen during this visit",
      withMark(MARK.seen, SHOWN_AT + 1),
      { isSeen: false, isOpened: false },
    ],
    ["opened just now", withMark(MARK.opened, SHOWN_AT + 1), { isSeen: false, isOpened: true }],
  ])("%s", (_name, state, expected) => {
    expect(viewOf(state)).toMatchObject(expected);
  });
});

describe("toggleRule", () => {
  const labels = labelsFor(plain);

  it("lifts a word blocked under either scope, so an upgraded rule can be tapped away", () => {
    const state = rulesState(
      { kind: "block", on: "word", word: "meadow", scope: "titleAndUser" },
      { kind: "block", on: "word", word: "meadow", scope: "title" },
      { kind: "highlight", on: "word", word: "meadow", scope: "title" },
    );
    const input: RuleInput = { kind: "block", on: "word", word: "Meadow", scope: "title" };
    expect(toggleRule(state, input, labels, [])?.op).toEqual({
      type: "removeRules",
      ids: ["block:word:titleAndUser:meadow", "block:word:title:meadow"],
    });
  });

  it("does nothing for empty input", () => {
    expect(toggleRule(plain, { kind: "block", on: "tag", tag: " # " }, labels, [])).toBeNull();
  });

  const facts = (user: string) => ({ title: "Album 001 meadow", user, hasVideos: true });
  const albums = [facts("creator-03"), facts("creator-03"), facts("creator-04")];
  const settings = (patch: object) => ({ [KEYS.settings]: { ...DEFAULT_SETTINGS, ...patch } });

  it.each([
    ["how many it hides", "block", "creator-03", {}, "Blocked @creator-03 · 2 albums hidden"],
    [
      "how many it dims",
      "block",
      "creator-04",
      { hiddenMode: "dim" },
      "Blocked @creator-04 · 1 album dimmed",
    ],
    ["nothing it does not touch", "block", "creator-05", {}, "Blocked @creator-05"],
    [
      "nothing while filtering is off",
      "block",
      "creator-03",
      { enabled: false },
      "Blocked @creator-03",
    ],
    [
      "how many it frames",
      "highlight",
      "creator-03",
      {},
      "Highlighted @creator-03 · 2 albums here",
    ],
  ] as const)("says %s", (_name, kind, user, patch, text) => {
    const state = { ...plain, ...settings(patch) };
    expect(toggleRule(state, { kind, on: "user", user }, labels, albums)?.text).toBe(text);
  });

  it("lifts a highlight and leaves the block on the same creator alone", () => {
    const state = rulesState(
      { kind: "block", on: "user", user: "creator-03" },
      { kind: "highlight", on: "user", user: "creator-03" },
    );
    const input: RuleInput = { kind: "highlight", on: "user", user: "Creator-03" };
    expect(toggleRule(state, input, labels, albums)).toEqual({
      op: { type: "removeRules", ids: ["highlight:user:creator-03"] },
      text: "Highlight removed from @creator-03",
    });
  });
});

describe("cardDetail", () => {
  it.each([
    [{ videos: 3, images: 5 }, "3 clips · 5 photos"],
    [{ videos: 1, images: 0 }, "1 clip"],
    [{ videos: 0, images: 1 }, "1 photo"],
  ])("%o", (counts, expected) => {
    expect(cardDetail(cardOf("a1", counts))).toBe(expected);
  });
});
