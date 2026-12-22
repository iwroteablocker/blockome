/** Seen and opened marks across history shards: ladder merge, exact restore, eviction. */

import { MARKS_PER_SHARD_PER_STATE } from "../config/tunables";
import { shardKey } from "./schema";
import type { HistoryShard, Mark, MarkState } from "./schema";

export type MarkRecord = { albumId: string; state: MarkState; at: number };
/** `null` removes the album's mark. */
export type MarkEntry = [albumId: string, mark: Mark | null];

type Shards = Record<string, HistoryShard>;

export type MarkChange = { shards: Shards; previous: MarkEntry[] };

/** The album's mark in stored history shards, if it has one. */
export function markIn(
  state: Readonly<Record<string, unknown>>,
  albumId: string,
): Mark | undefined {
  return (state[shardKey(albumId)] as HistoryShard | undefined)?.[albumId];
}

/** Shard keys touched by these album ids, without duplicates. */
export function shardKeysFor(albumIds: Iterable<string>): string[] {
  const keys = new Set<string>();
  for (const albumId of albumIds) keys.add(shardKey(albumId));
  return [...keys];
}

function copyShard(working: Shards, source: Shards, key: string): HistoryShard {
  const existing = working[key];
  if (existing) return existing;
  const copy = { ...source[key] };
  working[key] = copy;
  return copy;
}

/** Drops the oldest marks of a state once a shard holds more than its cap of that state. */
function evict(shard: HistoryShard, state: MarkState, previous: MarkEntry[]): void {
  const ofState = Object.entries(shard).filter(([, mark]) => mark[0] === state);
  const excess = ofState.length - MARKS_PER_SHARD_PER_STATE;
  if (excess <= 0) return;
  ofState.sort((left, right) => left[1][1] - right[1][1]);
  for (const [albumId, mark] of ofState.slice(0, excess)) {
    previous.push([albumId, mark]);
    delete shard[albumId];
  }
}

/** Raises marks up the seen-to-opened ladder; a mark never moves down. */
export function recordMarks(source: Shards, records: readonly MarkRecord[]): MarkChange {
  const working: Shards = {};
  const previous: MarkEntry[] = [];
  const raised = new Map<string, Set<MarkState>>();
  for (const { albumId, state, at } of records) {
    const key = shardKey(albumId);
    const current = (working[key] ?? source[key])?.[albumId];
    if (current && current[0] >= state) continue;
    const shard = copyShard(working, source, key);
    previous.push([albumId, current ?? null]);
    shard[albumId] = [state, at];
    const states = raised.get(key) ?? new Set();
    states.add(state);
    raised.set(key, states);
  }
  for (const [key, states] of raised) {
    for (const state of states) evict(working[key] as HistoryShard, state, previous);
  }
  return { shards: working, previous: previous.reverse() };
}

/**
 * Sets or removes exact marks; the inverse of every mark change. `previous` lists the old
 * values newest change first, so replaying it restores the starting state.
 */
export function setMarks(source: Shards, entries: readonly MarkEntry[]): MarkChange {
  const working: Shards = {};
  const previous: MarkEntry[] = [];
  for (const [albumId, mark] of entries) {
    const key = shardKey(albumId);
    const current = (working[key] ?? source[key])?.[albumId] ?? null;
    if (current === mark || (current && mark && current[0] === mark[0] && current[1] === mark[1])) {
      continue;
    }
    const shard = copyShard(working, source, key);
    previous.push([albumId, current]);
    if (mark) shard[albumId] = mark;
    else delete shard[albumId];
  }
  return { shards: working, previous: previous.reverse() };
}

/** Empties every shard that holds marks. */
export function clearMarks(source: Shards): MarkChange {
  const working: Shards = {};
  const previous: MarkEntry[] = [];
  for (const [key, shard] of Object.entries(source)) {
    const entries = Object.entries(shard);
    if (entries.length === 0) continue;
    for (const [albumId, mark] of entries) previous.push([albumId, mark]);
    working[key] = {};
  }
  return { shards: working, previous };
}
