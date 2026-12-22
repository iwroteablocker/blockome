/** Runs actions through the background store and keeps the one-line notice with its Undo. */

import { useCallback, useEffect, useState } from "preact/hooks";
import { UNDO_WINDOW_MS } from "../config/tunables";
import { sendOp } from "../platform/messages";
import type { Action } from "./actions";
import type { Undo } from "./shell";

export type Notice = { text: string; undo: Undo | null };

export function useNotice() {
  const [notice, setNotice] = useState<Notice | null>(null);
  const notify = useCallback(
    (text: string, undo: Undo | null = null) => setNotice({ text, undo }),
    [],
  );

  const run = useCallback(async ({ op, text }: Action) => {
    try {
      const inverse = await sendOp(op);
      if (text !== null) {
        notify(inverse ? text : "Nothing changed", inverse && (() => sendOp(inverse)));
      }
    } catch (error) {
      notify(`Not saved: ${String(error)}`);
    }
  }, []);

  const takeBack = useCallback(async (undo: Undo) => {
    try {
      await undo();
      notify("Undone");
    } catch (error) {
      notify(`Undo failed: ${String(error)}`);
    }
  }, []);

  useEffect(() => {
    if (!notice) return undefined;
    const timer = setTimeout(() => setNotice(null), UNDO_WINDOW_MS);
    return () => clearTimeout(timer);
  }, [notice]);

  return { notice, notify, run, takeBack };
}
