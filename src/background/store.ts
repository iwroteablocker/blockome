/** The only writer of `storage.local`: applies ops one at a time and runs the v0.8.0 migration. */

import { SCHEMA_VERSION } from "../config/tunables";
import { applyOp, keysFor } from "../domain/ops";
import type { Op, StorageState } from "../domain/ops";
import { KEYS, LEGACY_KEYS } from "../domain/schema";
import { migrateV8, migratedStorage } from "./migrate-v8";

/** The slice of `storage.local` the store needs; tests pass an in-memory fake. */
export type StorageArea = {
  get(keys: string[]): Promise<StorageState>;
  set(items: StorageState): Promise<void>;
};

/** The real extension storage; lazy so unit tests can import this module without `browser`. */
export const extensionStorage: StorageArea = {
  get: (keys) => browser.storage.local.get(keys),
  set: (items) => browser.storage.local.set(items),
};

export type MigrationOutcome = "current" | "fresh" | "migrated";

export type Store = {
  /** Applies one op after every earlier one settles and resolves to its inverse. */
  dispatch(op: Op): Promise<Op | null>;
  /** The inverse `dispatch(op)` would return at this point in the line, without writing. */
  preview(op: Op): Promise<Op | null>;
  /** Stored values after every op dispatched so far. */
  read(keys: string[]): Promise<StorageState>;
  /** Brings storage to the current schema; ops dispatched later wait for it. */
  migrate(): Promise<MigrationOutcome>;
};

/**
 * Every op first makes sure the migration has finished in this page's lifetime, so an op
 * after a failed startup migration retries it instead of writing schema-9 keys the next
 * migration run would overwrite. A migration that fails again fails the op unapplied.
 */
export function createStore(area: StorageArea, now: () => number): Store {
  let tail: Promise<unknown> = Promise.resolve();
  let isCurrent = false;

  function enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = tail.then(task);
    tail = run.catch(() => undefined);
    return run;
  }

  async function read(keys: string[]): Promise<StorageState> {
    if (!isCurrent) await migrate();
    return area.get(keys);
  }

  async function apply(op: Op, shouldWrite: boolean): Promise<Op | null> {
    const state = await read(keysFor(op));
    const { writes, inverse } = applyOp(state, op, now());
    if (shouldWrite && Object.keys(writes).length > 0) await area.set(writes);
    return inverse;
  }

  /**
   * Writes every schema-9 key first and `bo:schema` last, so a crash part-way simply
   * re-runs the migration. Legacy keys are read only: reinstalling v0.8.0 finds them intact.
   */
  async function runMigration(): Promise<MigrationOutcome> {
    const stored = await area.get([KEYS.schema, LEGACY_KEYS.config, LEGACY_KEYS.history]);
    if (stored[KEYS.schema] === SCHEMA_VERSION) return "current";
    const legacyConfig = stored[LEGACY_KEYS.config];
    const legacyHistory = stored[LEGACY_KEYS.history];
    if (legacyConfig === undefined && legacyHistory === undefined) {
      await area.set({ [KEYS.schema]: SCHEMA_VERSION });
      return "fresh";
    }
    const at = now();
    await area.set(migratedStorage(migrateV8(legacyConfig, legacyHistory, at), at));
    await area.set({ [KEYS.schema]: SCHEMA_VERSION });
    return "migrated";
  }

  async function migrate(): Promise<MigrationOutcome> {
    if (isCurrent) return "current";
    const outcome = await runMigration();
    isCurrent = true;
    return outcome;
  }

  return {
    dispatch: (op) => enqueue(() => apply(op, true)),
    preview: (op) => enqueue(() => apply(op, false)),
    read: (keys) => enqueue(() => read(keys)),
    migrate: () => enqueue(migrate),
  };
}
