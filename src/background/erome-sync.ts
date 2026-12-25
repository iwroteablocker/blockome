/** Mirrors the user's Erome account here and sends what waits, one small step at a time. */

import { SYNC_GAP_MS, SYNC_PAUSE_MS } from "../config/tunables";
import { syncOf } from "../domain/ops";
import { KEYS } from "../domain/schema";
import { newRun, tallied, withJobs } from "../domain/sync";
import type { SyncMode, SyncRun, SyncState } from "../domain/sync";
import type { FailureKind } from "../erome/request";
import type { SyncRequest, SyncStep } from "../platform/messages";
import type { InTurn } from "./in-turn";
import { createTurns } from "./in-turn";
import type { Store } from "./store";
import type { Outcome, SyncClients, Work } from "./sync-jobs";

export type SyncDeps = {
  store: Store;
  /** The line that every conversation with Erome waits in. */
  inTurn: InTurn;
  work: Work;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
};
export type Syncer = {
  step(clients: SyncClients, request: Omit<SyncRequest, "type">): Promise<SyncStep>;
};

/** After these a second try may go better, and a third one would only hold up the rest. */
const isLost = (kind: FailureKind) => kind === "network" || kind === "refused";

/** A job Erome did not answer is left for later once, and given up the second time. */
function settled(run: SyncRun, outcome: Outcome): Exclude<Outcome, { skip: true }> {
  if ("run" in outcome) return outcome;
  if ("halt" in outcome && !(isLost(outcome.halt) && run.failed)) return outcome;
  // What could not be sent still shows as waiting.
  const skipped = run.tally.skipped + Number(run.jobs[0]?.kind !== "send");
  return { run: withJobs(tallied(run, { skipped }), []) };
}

export function createSyncer({ store, inTurn, work, now, sleep }: SyncDeps): Syncer {
  const inLine = createTurns();
  /** Kept in memory: a background page that was put away has let more time than this pass. */
  let earliest = 0;
  const readSync = async (): Promise<SyncState> => syncOf(await store.read([KEYS.sync]));

  async function stop(run: SyncRun, kind: FailureKind) {
    const isRefused = kind === "logged_out" || kind === "other_account";
    // Nothing was read yet, so there is nothing to go on with.
    const isUnstarted = isRefused && run.done === 0;
    const patch: Partial<SyncState> = {
      run: isUnstarted ? null : { ...run, failed: isLost(kind) },
      isStopped: !isUnstarted,
    };
    if (kind === "interstitial") patch.pausedUntil = now() + SYNC_PAUSE_MS;
    await store.dispatch({ type: "setSync", patch });
    return { kind };
  }

  async function advance(clients: SyncClients, csrfToken: string): Promise<SyncStep> {
    const { run, isStopped, pausedUntil } = await readSync();
    if (!run || isStopped) return { kind: "stopped" };
    if (pausedUntil > now()) {
      await store.dispatch({ type: "setSync", patch: { isStopped: true } });
      return { kind: "interstitial" };
    }
    const outcome = settled(run, await work(clients, run, csrfToken));
    earliest = now() + SYNC_GAP_MS;
    // A backup restored meanwhile has put another library in this one's place.
    if ((await readSync()).run?.startedAt !== run.startedAt) return { kind: "stopped" };
    if ("halt" in outcome) return stop(run, outcome.halt);
    const { run: next, ops = [] } = outcome;
    const isDone = next.jobs.length === 0;
    const at = now();
    const patch: Partial<SyncState> = isDone
      ? {
          run: null,
          refreshAt: at,
          last: { at, ...next.tally },
          ...(next.mode === "full" ? { fullAt: at } : {}),
        }
      : { run: next };
    await store.dispatch({ type: "batch", ops: [...ops, { type: "setSync", patch }] });
    return isDone ? { kind: "done", tally: next.tally } : { kind: "more" };
  }

  /** A full sync takes over from a refresh. A refresh never wakes a full one the user stopped. */
  async function begin(mode: SyncMode): Promise<void> {
    const { run, isStopped } = await readSync();
    if (mode === "refresh" && run?.mode === "full" && isStopped) return;
    const isFresh = !run || (mode === "full" && run.mode === "refresh");
    const patch = { run: isFresh ? newRun(mode, now()) : run, isStopped: false };
    await store.dispatch({ type: "setSync", patch });
  }

  return {
    step: (clients, { mode, isStart, csrfToken }) =>
      inLine(async () => {
        if (isStart) await begin(mode);
        // Waiting outside the turn lets a save or a like through between two steps.
        const wait = earliest - now();
        if (wait > 0) await sleep(wait);
        return inTurn(() => advance(clients, csrfToken));
      }),
  };
}
