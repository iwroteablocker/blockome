import { describe, expect, it } from "vitest";
import { MARK } from "../domain/schema";
import { migrateV8, migratedStorage } from "./migrate-v8";
import realStorage from "./testdata/v8-storage.json";
import rawShapes from "./testdata/v8-raw-shapes.json";

const NOW = 1_800_000_000_000;

const golden = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

describe("migrateV8 goldens", () => {
  it("converts a config and history as v0.8.0 stores them", async () => {
    const migrated = migrateV8(realStorage.feedFilterConfig, realStorage.feedFilterHistory, NOW);
    await expect(golden(migrated)).toMatchFileSnapshot("./testdata/v8-storage.migrated.json");
  });

  it("converts older shapes: string lists, user|word strings, the legacy keywords key", async () => {
    const migrated = migrateV8(rawShapes.feedFilterConfig, rawShapes.feedFilterHistory, NOW);
    await expect(golden(migrated)).toMatchFileSnapshot("./testdata/v8-raw-shapes.migrated.json");
  });
});

describe("migrateV8 rules", () => {
  it("prefers blockedKeywords over the legacy keywords key", () => {
    const migrated = migrateV8(
      { blockedKeywords: ["orbit"], keywords: ["granite"] },
      undefined,
      NOW,
    );
    expect(migrated.rules.map((rule) => rule.id)).toEqual(["block:word:titleAndUser:orbit"]);
  });

  it("falls back to defaults for a missing config", () => {
    const migrated = migrateV8(undefined, { mk000001: { st: 2, ts: 3 } }, NOW);
    expect(migrated.rules).toEqual([]);
    expect(migrated.settings.videosOnly).toBe(true);
    expect(migrated.marks).toEqual([{ albumId: "mk000001", state: MARK.opened, at: 3 }]);
  });
});

describe("migratedStorage", () => {
  it("keeps every mark of a full v0.8.0 history (25,000 seen and 25,000 opened)", () => {
    const history: Record<string, { st: number; ts: number }> = {};
    for (let index = 0; index < 50_000; index += 1) {
      history[`album${index}`] = { st: index % 2 === 0 ? 1 : 2, ts: index };
    }
    const values = migratedStorage(migrateV8({}, history, NOW), NOW);
    const shards = Object.entries(values).filter(([key]) => key.startsWith("bo:hist:"));
    const total = shards.reduce((sum, [, shard]) => sum + Object.keys(shard as object).length, 0);
    expect(total).toBe(50_000);
  });

  it("never emits the schema marker or a legacy key", () => {
    const keys = Object.keys(
      migratedStorage(
        migrateV8(realStorage.feedFilterConfig, realStorage.feedFilterHistory, NOW),
        NOW,
      ),
    );
    expect(keys).not.toContain("bo:schema");
    expect(keys.filter((key) => !key.startsWith("bo:"))).toEqual([]);
  });
});
