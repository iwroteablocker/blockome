/** What left Next Up and how: the last rows played, skipped or removed, newest first. */

import { QUEUE_HISTORY_LIMIT } from "../config/tunables";
import { rowKey } from "./queue";
import type { QueueOp } from "./queue";
import type { LeftRow, QueueHistory, QueueOutcome } from "./schema";

/**
 * `queueLeave` takes rows off Next Up and records them here in one step. `historyOutcome`
 * turns an album's "skipped" into "played" once enough of it was watched.
 */
export type QueueLeave = {
  type: "queueLeave";
  albums: string[];
  profiles: string[];
  outcome: QueueOutcome;
};
export type HistoryOp =
  | { type: "historyAdd"; entries: LeftRow[] }
  | { type: "historyRemove"; entries: LeftRow[] }
  | { type: "historyOutcome"; albumId: string; outcome: QueueOutcome };

/** The new history and the ops that undo the change; `null` when nothing changed. */
export type HistoryChange = { history: QueueHistory; inverse: HistoryOp[] } | null;

/** An album or profile appears once, as it last left. */
export function leftKey({ list, row }: LeftRow): string {
  return `${list}/${rowKey(row)}`;
}

const stampOf = (entry: LeftRow) => `${entry.at}/${leftKey(entry)}`;

function add({ entries }: QueueHistory, added: LeftRow[]): HistoryChange {
  if (added.length === 0) return null;
  const keys = new Set(added.map(leftKey));
  const replaced = entries.filter((entry) => keys.has(leftKey(entry)));
  const all = [...added, ...entries.filter((entry) => !keys.has(leftKey(entry)))].sort(
    (left, right) => right.at - left.at,
  );
  const lost = [...replaced, ...all.slice(QUEUE_HISTORY_LIMIT)];
  const inverse: HistoryOp[] = [{ type: "historyRemove", entries: added }];
  if (lost.length > 0) inverse.push({ type: "historyAdd", entries: lost });
  return { history: { entries: all.slice(0, QUEUE_HISTORY_LIMIT) }, inverse };
}

function remove({ entries }: QueueHistory, doomed: LeftRow[]): HistoryChange {
  const stamps = new Set(doomed.map(stampOf));
  const removed = entries.filter((entry) => stamps.has(stampOf(entry)));
  if (removed.length === 0) return null;
  return {
    history: { entries: entries.filter((entry) => !stamps.has(stampOf(entry))) },
    inverse: [{ type: "historyAdd", entries: removed }],
  };
}

function setOutcome(
  { entries }: QueueHistory,
  albumId: string,
  outcome: QueueOutcome,
): HistoryChange {
  const entry = entries.find((one) => leftKey(one) === `albums/${albumId}`);
  if (!entry || entry.outcome === outcome) return null;
  return {
    history: { entries: entries.map((one) => (one === entry ? { ...one, outcome } : one)) },
    inverse: [{ type: "historyOutcome", albumId, outcome: entry.outcome }],
  };
}

export function applyHistoryOp(history: QueueHistory, op: HistoryOp): HistoryChange {
  switch (op.type) {
    case "historyAdd":
      return add(history, op.entries);
    case "historyRemove":
      return remove(history, op.entries);
    case "historyOutcome":
      return setOutcome(history, op.albumId, op.outcome);
  }
}

/** The history entries for rows a `queueRemove` took off, read from its inverse. */
export function leftRows(undo: QueueOp, outcome: QueueOutcome, now: number): LeftRow[] {
  if (undo.type !== "queueRestore") return [];
  return [
    ...undo.albums.map(([, row]) => ({ list: "albums" as const, row, outcome, at: now })),
    ...undo.profiles.map(([, row]) => ({ list: "profiles" as const, row, outcome, at: now })),
  ];
}
