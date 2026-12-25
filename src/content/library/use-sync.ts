/** Drives a sync with Erome from the page: the background does one step each time it is asked. */

import { useEffect, useRef, useState } from "preact/hooks";
import { settingsOf, syncOf } from "../../domain/ops";
import type { Op, StorageState } from "../../domain/ops";
import { isSyncingDaily } from "../../domain/schema";
import { isRefreshDue } from "../../domain/sync";
import type { SyncMode, SyncTally } from "../../domain/sync";
import { accountOf } from "../../erome/account";
import { csrfTokenOf } from "../../erome/request";
import { sendOp, syncStep } from "../../platform/messages";
import type { SyncStep } from "../../platform/messages";
import { documentParsed } from "../document-parsed";
import type { Shell } from "../shell";
import { FAILURE_REASONS } from "./use-save";

/** `start` begins a sync, or goes on with one that stopped. */
export type SyncControl = { isRunning: boolean; start: () => void; stop: () => void };

/** What a sync changed here, in a few words. */
export function tallyText({ added, removed, cleared, skipped }: SyncTally): string {
  const takenOut = removed.length + cleared;
  const parts = [
    added > 0 && `${added} added`,
    takenOut > 0 && `${takenOut} taken out`,
    skipped > 0 && `${skipped} not readable`,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(", ") : "nothing new";
}

/** Puts albums a sync took out back into their collections, and has Erome told so. */
function putBackOp({ removed }: SyncTally): Op {
  const ops = removed.map(({ collectionId: id, albumId }): Op => ({
    type: "collectionWant",
    id,
    albumId,
    isWanted: true,
    isPending: true,
  }));
  return { type: "batch", ops };
}

function report(notify: Shell["notify"], step: Exclude<SyncStep, { kind: "more" }>): void {
  if (step.kind === "stopped") return;
  if (step.kind !== "done") return notify(`Sync stopped. ${FAILURE_REASONS[step.kind]}`);
  const { tally } = step;
  const undo = tally.removed.length > 0 ? () => sendOp(putBackOp(tally)) : null;
  notify(`Synced with Erome: ${tallyText(tally)}`, undo);
}

/**
 * `canAsk` is off where Erome's own page is what the user sees, such as its wait page. A refresh
 * runs without a word; a full sync is one the user asked for, on this page or the one before.
 */
export function useSync(options: {
  state: StorageState | null;
  canAsk: boolean;
  isLibraryOpen: boolean;
  notify: Shell["notify"];
}): SyncControl {
  const { state, canAsk, isLibraryOpen, notify } = options;
  const [isDriving, setDriving] = useState(false);
  const isBusy = useRef(false);
  const sync = syncOf(state ?? {});
  const isReady = state !== null && canAsk;

  const drive = async (mode: SyncMode) => {
    if (isBusy.current) return;
    isBusy.current = true;
    const say = mode === "full" ? notify : () => undefined;
    const ask = (isStart: boolean) => syncStep({ mode, isStart, csrfToken: csrfTokenOf(document) });
    try {
      await documentParsed();
      if (accountOf(document).kind === "out") say(FAILURE_REASONS.logged_out);
      else {
        setDriving(true);
        let step = await ask(true);
        while (step.kind === "more") step = await ask(false);
        report(say, step);
      }
    } catch (error) {
      say(`Sync stopped: ${String(error)}`);
    }
    isBusy.current = false;
    setDriving(false);
  };

  /** A run the last page began goes on here, unless it waits for the user. */
  useEffect(() => {
    if (!isReady || !sync.run || sync.isStopped || document.visibilityState !== "visible") return;
    if (sync.pausedUntil <= Date.now()) void drive(sync.run.mode);
  }, [isReady]);

  useEffect(() => {
    if (!isReady || !isLibraryOpen || !isSyncingDaily(settingsOf(state))) return;
    if (isRefreshDue(sync, Date.now())) void drive("refresh");
  }, [isReady, isLibraryOpen]);

  const start = () => {
    if (!navigator.onLine) return notify("You are offline.");
    // Stopped a moment ago, the last step may still be under way, and goes on from here.
    if (isBusy.current) void sendOp({ type: "setSync", patch: { isStopped: false } });
    else void drive(sync.run?.mode ?? "full");
  };
  /** A refresh that is stopped is over: the next one is due in a day. */
  const stop = () => {
    const patch =
      sync.run?.mode === "refresh" ? { run: null, refreshAt: Date.now() } : { isStopped: true };
    void sendOp({ type: "setSync", patch });
  };
  return { isRunning: isDriving && !sync.isStopped, start, stop };
}
