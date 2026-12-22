/** Live read-only view of storage keys for a page's UI, kept current by onChanged. */

import { useEffect, useState } from "preact/hooks";
import type { StorageState } from "../domain/ops";

/** Returns null until the first read lands. `keys` must be the same array on every render. */
export function useStorage(keys: readonly string[]): StorageState | null {
  const [state, setState] = useState<StorageState | null>(null);

  useEffect(() => {
    let alive = true;
    const read = () =>
      browser.storage.local.get([...keys]).then((stored: StorageState) => {
        if (alive) setState(stored);
      });
    const onChanged = (changes: Record<string, browser.storage.StorageChange>, area: string) => {
      if (area !== "local") return;
      setState((previous) => {
        const next: StorageState = { ...previous };
        for (const [key, change] of Object.entries(changes)) {
          if (change.newValue === undefined) delete next[key];
          else next[key] = change.newValue;
        }
        return next;
      });
    };
    // A page kept in the back-forward cache hears no changes while it is away.
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) void read();
    };
    void read();
    browser.storage.onChanged.addListener(onChanged);
    addEventListener("pageshow", onPageShow);
    return () => {
      alive = false;
      browser.storage.onChanged.removeListener(onChanged);
      removeEventListener("pageshow", onPageShow);
    };
  }, [keys]);

  return state;
}
