import { describe, expect, it } from "vitest";
import { migrateV8, migratedStorage } from "../background/migrate-v8";
import realStorage from "../background/testdata/v8-storage.json";
import { applyOp, rulesOf, settingsOf, syncOf } from "../domain/ops";
import type { Op, StorageState } from "../domain/ops";
import { createRule } from "../domain/rules";
import { KEYS } from "../domain/schema";
import { EMPTY_SYNC } from "../domain/sync";
import {
  allMarks,
  buildBackup,
  buildLegacyBackup,
  hasLegacyData,
  parseBackup,
  restoreOp,
} from "./backup";

const NOW = 1_800_000_000_000;

/** A migrated install that still holds its v0.8.0 keys. */
const upgraded: StorageState = {
  ...realStorage,
  ...migratedStorage(
    migrateV8(realStorage.feedFilterConfig, realStorage.feedFilterHistory, NOW),
    NOW,
  ),
};

describe("v1 backup", () => {
  it("round-trips rules, settings, library and marks through a file", () => {
    const file = JSON.stringify(buildBackup(upgraded, NOW));
    const restore = parseBackup(file, NOW + 1);
    if ("error" in restore) throw new Error(restore.error);
    const restored = applyOp({}, restoreOp(restore, "test"), NOW + 1).writes;
    expect(rulesOf(restored)).toEqual(rulesOf(upgraded));
    expect(settingsOf(restored)).toEqual(settingsOf(upgraded));
    expect(restored[KEYS.library]).toEqual(upgraded[KEYS.library]);
    expect(allMarks(restored)).toEqual(allMarks(upgraded));
  });

  it("round-trips local collections, tags, stars and album metadata, minus malformed entries", () => {
    const library = {
      collections: [
        { id: "local", name: "Local", albums: ["mk000001"], createdAt: 7 },
        { id: "phone", name: "Phone", albums: ["mk000001"], createdAt: 8, scope: "device" },
      ],
      albumTags: { mk000001: ["meadow"] },
      starredCreators: ["creator-03"],
      pinnedTags: ["orbit"],
      albumMeta: { mk000001: { title: "Album 001", creator: "creator-03", videos: 1, images: 2 } },
      liked: ["mK000001", "mk000001"],
      reposted: ["mk000002"],
      saved: ["mk000003"],
      followed: ["creator-03"],
      followPending: ["creator-04"],
    };
    const backup = buildBackup({ [KEYS.library]: library }, NOW);
    const read = (file: object) => {
      const restore = parseBackup(JSON.stringify(file), NOW);
      if ("error" in restore) throw new Error(restore.error);
      return restore.library;
    };
    expect(read(backup)).toEqual(library);
    const albumMeta = { ...library.albumMeta, mk000002: { title: "Album 002" }, mk000003: null };
    expect(read({ ...backup, library: { ...library, albumMeta } })).toEqual(library);
  });

  it("round-trips the mirror of Erome's collections, removed albums and Skip opened", () => {
    const library = {
      collections: [
        {
          id: "erome-c1",
          eromeId: "c1",
          name: "One",
          albums: ["mk1"],
          pending: ["mk1"],
          createdAt: 7,
        },
      ],
      albumTags: {},
      starredCreators: [],
      pinnedTags: [],
      albumMeta: {
        mk1: {
          title: "Album 001",
          creator: "creator-03",
          videos: 1,
          images: 2,
          cover: "https://cdn.invalid/1.jpg",
          tags: ["#orbit"],
          goneAt: 5,
        },
      },
      liked: [],
      reposted: [],
    };
    const settings = settingsOf({
      [KEYS.settings]: { nextUp: { random: true, catchBackgroundTabs: false, skipOpened: false } },
    });
    const state = { [KEYS.library]: library, [KEYS.settings]: settings };
    const restore = parseBackup(JSON.stringify(buildBackup(state, NOW)), NOW);
    expect(restore).toMatchObject({ library, settings });
  });

  it("keeps the phone's own collections of an older file off Erome until the user sends them", () => {
    const collections = [
      { id: "own", name: "Own", albums: ["mk1"], createdAt: 1 },
      { id: "erome-c1", eromeId: "c1", name: "One", albums: ["mk1"], createdAt: 2 },
    ];
    const library = { collections, albumTags: {}, starredCreators: [], pinnedTags: [] };
    const restore = parseBackup(JSON.stringify({ format: "block-ome-backup", library }), NOW);
    expect(restore).toMatchObject({
      library: { collections: [{ ...collections[0], scope: "device" }, collections[1]] },
    });
  });

  it("keeps whose account the library mirrors, but not that it is in step with it", () => {
    const synced = { ...EMPTY_SYNC, account: "creator-00", fullAt: 5, refreshAt: 6 };
    const settings = { ...settingsOf({}), dailySync: false };
    const state = { [KEYS.sync]: synced, [KEYS.settings]: settings };
    const restore = parseBackup(JSON.stringify(buildBackup(state, NOW)), NOW);
    if ("error" in restore) throw new Error(restore.error);
    expect(restore.settings).toEqual(settings);
    const phone = { [KEYS.sync]: { ...synced, account: "creator-07", pausedUntil: 9 } };
    const { writes, inverse } = applyOp(phone, restoreOp(restore, "test"), NOW);
    expect(syncOf(writes)).toEqual({ ...EMPTY_SYNC, account: "creator-00", pausedUntil: 9 });
    expect(syncOf(applyOp(writes, inverse as Op, NOW).writes)).toEqual(phone[KEYS.sync]);
  });

  it("normalises the names and tags of a hand-edited library, and drops blank ones", () => {
    const library = {
      starredCreators: ["Creator-01", "creator-01 ", "", "  "],
      albumTags: { mk1: [], mk2: ["Orbit", " "] },
    };
    const restore = parseBackup(JSON.stringify({ format: "block-ome-backup", library }), NOW);
    expect(restore).toMatchObject({
      library: { starredCreators: ["creator-01"], albumTags: { mk2: ["orbit"] } },
    });
    expect(restore).not.toHaveProperty("library.albumTags.mk1");
  });

  it("round-trips tag and album rules and the look of the shell and reel", () => {
    const rules = [
      { kind: "block", on: "tag", tag: "harbor" } as const,
      { kind: "block", on: "album", albumId: "Ab12", title: "Album 001" } as const,
    ].map((input) => createRule(input, 7));
    const settings = {
      ...settingsOf({}),
      glass: "flat",
      reelFit: { portrait: "fit", landscape: "fill" },
      reelAutoplay: false,
    };
    const state = { [KEYS.rules]: { rules }, [KEYS.settings]: settings };
    const restore = parseBackup(JSON.stringify(buildBackup(state, NOW)), NOW);
    expect(restore).toMatchObject({ rules, settings });
  });

  it("drops malformed rules and settings from a hand-edited file", () => {
    const file = JSON.stringify({
      format: "block-ome-backup",
      rules: [
        { kind: "block", on: "user", user: "creator-01", createdAt: 4 },
        { kind: "highlight", on: "userWord", user: "creator-02", word: "orbit" },
        { kind: "block", on: "word", word: "granite", scope: "everywhere" },
        "not a rule",
      ],
      settings: { videosOnly: "yes", hiddenMode: "dim", highlight: { color: "red", strength: 9 } },
      marks: { mk000001: [2, 5], mk000002: [7, 5], mk000003: "seen" },
    });
    const restore = parseBackup(file, NOW);
    if ("error" in restore) throw new Error(restore.error);
    expect(restore.rules.map((rule) => rule.id)).toEqual(["block:user:creator-01"]);
    expect(restore.settings.videosOnly).toBe(true);
    expect(restore.settings.hiddenMode).toBe("dim");
    expect(restore.settings.highlight).toEqual({ color: "#f59e0b", strength: 3 });
    expect(restore.marks).toEqual([{ albumId: "mk000001", state: 2, at: 5 }]);
  });
});

describe("v0.8.0 files", () => {
  it("restores a v0.8.0 export through the migrator", () => {
    const exported = { ...realStorage.feedFilterConfig, history: realStorage.feedFilterHistory };
    const restore = parseBackup(JSON.stringify(exported), NOW);
    expect(restore).toEqual(
      migrateV8(realStorage.feedFilterConfig, realStorage.feedFilterHistory, NOW),
    );
  });

  it("rebuilds the v0.8.0 export from the untouched legacy keys", () => {
    expect(hasLegacyData(upgraded)).toBe(true);
    expect(buildLegacyBackup(upgraded)).toEqual({
      ...realStorage.feedFilterConfig,
      history: realStorage.feedFilterHistory,
    });
  });

  it("reports no legacy data on a fresh install", () => {
    expect(hasLegacyData({})).toBe(false);
  });
});

describe("parseBackup errors", () => {
  it.each([
    ["not JSON", "{", "This file is not valid JSON."],
    ["unrelated JSON", '{"hello":1}', "This file is not a block-ome backup."],
  ])("%s", (_name, text, error) => {
    expect(parseBackup(text, NOW)).toEqual({ error });
  });
});
