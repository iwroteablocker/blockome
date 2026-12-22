import { describe, expect, it } from "vitest";
import { SCHEMA_VERSION } from "../config/tunables";
import { rulesOf } from "../domain/ops";
import type { Op } from "../domain/ops";
import { createRule } from "../domain/rules";
import type { Rule } from "../domain/rules";
import { KEYS, LEGACY_KEYS } from "../domain/schema";
import { createStore } from "./store";
import type { StorageArea } from "./store";
import realStorage from "./testdata/v8-storage.json";

/** In-memory storage.local with async gaps between read and write, like the real one. */
function fakeArea(initial: Record<string, unknown> = {}) {
  const data: Record<string, unknown> = structuredClone(initial);
  const writes: string[][] = [];
  let failNextWrite = false;
  const tick = () => Promise.resolve();
  const area: StorageArea = {
    async get(keys) {
      await tick();
      return structuredClone(
        Object.fromEntries(keys.filter((key) => key in data).map((key) => [key, data[key]])),
      );
    },
    async set(items) {
      await tick();
      if (failNextWrite) {
        failNextWrite = false;
        throw new Error("storage write failed");
      }
      writes.push(Object.keys(items));
      Object.assign(data, structuredClone(items));
    },
  };
  return { area, data, writes, failOnce: () => (failNextWrite = true) };
}

const rule = (user: string) => createRule({ kind: "block", on: "user", user }, 1) as Rule;

describe("store", () => {
  it("serialises concurrent ops so no update is lost", async () => {
    const { area, data } = fakeArea();
    const store = createStore(area, () => 1);
    await Promise.all(
      Array.from({ length: 20 }, (_, index) =>
        store.dispatch({ type: "addRules", rules: [rule(`creator-${index}`)] }),
      ),
    );
    expect(rulesOf(data)).toHaveLength(20);
  });

  it("keeps working after a failed write", async () => {
    const { area, data, failOnce } = fakeArea();
    const store = createStore(area, () => 1);
    failOnce();
    await expect(
      store.dispatch({ type: "addRules", rules: [rule("creator-1")] }),
    ).rejects.toThrow();
    await store.dispatch({ type: "addRules", rules: [rule("creator-2")] });
    expect(rulesOf(data).map((entry) => entry.id)).toEqual(["block:user:creator-2"]);
  });

  it("previews an op's inverse without writing", async () => {
    const { area, data, writes } = fakeArea({ [KEYS.schema]: SCHEMA_VERSION });
    const store = createStore(area, () => 1);
    const op: Op = { type: "addRules", rules: [rule("creator-1")] };
    expect(await store.preview(op)).toEqual({ type: "removeRules", ids: ["block:user:creator-1"] });
    expect(writes).toEqual([]);
    expect(rulesOf(data)).toEqual([]);
  });

  it("returns the inverse op for undo", async () => {
    const { area, data } = fakeArea();
    const store = createStore(area, () => 1);
    const inverse = await store.dispatch({ type: "addRules", rules: [rule("creator-1")] });
    expect(inverse).toEqual({ type: "removeRules", ids: ["block:user:creator-1"] });
    await store.dispatch(inverse as NonNullable<typeof inverse>);
    expect(rulesOf(data)).toEqual([]);
  });
});

describe("store.migrate", () => {
  it("marks a fresh install current without other writes", async () => {
    const { area, data, writes } = fakeArea();
    expect(await createStore(area, () => 1).migrate()).toBe("fresh");
    expect(writes).toEqual([[KEYS.schema]]);
    expect(data[KEYS.schema]).toBe(SCHEMA_VERSION);
  });

  it("migrates v0.8.0 data, writes the schema marker last, and leaves legacy keys untouched", async () => {
    const { area, data, writes } = fakeArea(realStorage);
    expect(await createStore(area, () => 1).migrate()).toBe("migrated");
    expect(writes.at(-1)).toEqual([KEYS.schema]);
    expect(writes.flat()).not.toContain(LEGACY_KEYS.config);
    expect(writes.flat()).not.toContain(LEGACY_KEYS.history);
    expect(data[LEGACY_KEYS.config]).toEqual(realStorage.feedFilterConfig);
    expect(data[LEGACY_KEYS.history]).toEqual(realStorage.feedFilterHistory);
    expect(rulesOf(data)).toHaveLength(7);
  });

  it("re-runs a migration that crashed before the marker", async () => {
    const { area, data, failOnce } = fakeArea(realStorage);
    const store = createStore(area, () => 1);
    failOnce();
    await expect(store.migrate()).rejects.toThrow();
    expect(data[KEYS.schema]).toBeUndefined();
    expect(await store.migrate()).toBe("migrated");
    expect(data[KEYS.schema]).toBe(SCHEMA_VERSION);
  });

  it("does nothing once the schema is current", async () => {
    const { area, writes } = fakeArea({ ...realStorage, [KEYS.schema]: SCHEMA_VERSION });
    expect(await createStore(area, () => 1).migrate()).toBe("current");
    expect(writes).toEqual([]);
  });

  it("retries a failed startup migration before an op, so the op never lands unmigrated", async () => {
    const { area, data, failOnce } = fakeArea(realStorage);
    const store = createStore(area, () => 1);
    failOnce();
    await expect(store.migrate()).rejects.toThrow();
    await store.dispatch({ type: "addRules", rules: [rule("creator-new")] });
    expect(data[KEYS.schema]).toBe(SCHEMA_VERSION);
    expect(rulesOf(data)).toHaveLength(8);
    expect(await store.migrate()).toBe("current");
    expect(rulesOf(data)).toHaveLength(8);
  });

  it("fails an op unapplied while the migration keeps failing", async () => {
    const { area, data, failOnce } = fakeArea(realStorage);
    const store = createStore(area, () => 1);
    failOnce();
    await expect(store.migrate()).rejects.toThrow();
    failOnce();
    await expect(
      store.dispatch({ type: "addRules", rules: [rule("creator-new")] }),
    ).rejects.toThrow();
    expect(data[KEYS.schema]).toBeUndefined();
    expect(data[KEYS.rules]).toBeUndefined();
  });

  it("runs ops queued during migration against the migrated state", async () => {
    const { area, data } = fakeArea(realStorage);
    const store = createStore(area, () => 1);
    const migration = store.migrate();
    const added = store.dispatch({ type: "addRules", rules: [rule("creator-new")] });
    await Promise.all([migration, added]);
    expect(rulesOf(data)).toHaveLength(8);
  });
});
