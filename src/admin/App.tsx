/** Admin page shell: tabs for rules, settings and backup, plus the undo snackbar. */

import { useCallback, useEffect, useState } from "preact/hooks";
import { UNDO_WINDOW_MS } from "../config/tunables";
import { isCensored } from "../dev/censor";
import { devOf, rulesOf, settingsOf } from "../domain/ops";
import type { Op } from "../domain/ops";
import { ALL_SHARD_KEYS, KEYS, LEGACY_KEYS } from "../domain/schema";
import { sendOp } from "../platform/messages";
import type { AdminTab } from "../platform/messages";
import { useStorage } from "../platform/use-storage";
import { allMarks } from "./backup";
import { BackupPanel } from "./BackupPanel";
import { RulesPanel } from "./RulesPanel";
import { SettingsPanel } from "./SettingsPanel";

const WATCHED = [...Object.values(KEYS), ...ALL_SHARD_KEYS, ...Object.values(LEGACY_KEYS)];

const TABS = [
  { id: "rules", label: "Rules" },
  { id: "settings", label: "Settings" },
  { id: "backup", label: "Backup" },
] as const satisfies { id: AdminTab; label: string }[];

type Notice = { text: string; undo: Op | null };

/** Sends an op and reports the outcome; the inverse, when there is one, backs the Undo button. */
export type RunOp = (op: Op, text: string) => Promise<void>;

/** Links from the popup and the shell name a tab in the address. */
function linkedTab(): AdminTab {
  return TABS.find(({ id }) => `#${id}` === location.hash)?.id ?? "rules";
}

export function App() {
  const state = useStorage(WATCHED);
  const [tab, setTab] = useState<AdminTab>(linkedTab);
  const [notice, setNotice] = useState<Notice | null>(null);

  const notify = useCallback((text: string) => setNotice({ text, undo: null }), []);
  const run = useCallback<RunOp>(async (op, text) => {
    try {
      const undo = await sendOp(op);
      setNotice({ text: undo ? text : "Nothing changed", undo });
    } catch (error) {
      setNotice({ text: `Failed: ${String(error)}`, undo: null });
    }
  }, []);
  const undoLast = useCallback(async (inverse: Op) => {
    try {
      await sendOp(inverse);
      setNotice({ text: "Undone", undo: null });
    } catch (error) {
      setNotice({ text: `Undo failed: ${String(error)}`, undo: null });
    }
  }, []);

  useEffect(() => {
    if (!notice) return undefined;
    const timer = setTimeout(() => setNotice(null), UNDO_WINDOW_MS);
    return () => clearTimeout(timer);
  }, [notice]);

  if (!state) return <main class="page" aria-busy="true" />;
  const censored = __DEV__ && isCensored(devOf(state));
  const undo = notice?.undo;

  return (
    <main class="page">
      <header class="page-header">
        <h1>block-ome{__DEV__ ? " (dev)" : ""}</h1>
        <p class="muted">Rules, settings and backups. Everything stays on this device.</p>
      </header>
      <nav class="tabs" role="tablist">
        {TABS.map((entry) => (
          <button
            key={entry.id}
            type="button"
            role="tab"
            aria-selected={tab === entry.id}
            class={tab === entry.id ? "tab is-active" : "tab"}
            onClick={() => setTab(entry.id)}
          >
            {entry.label}
          </button>
        ))}
      </nav>
      {tab === "rules" && <RulesPanel rules={rulesOf(state)} censored={censored} run={run} />}
      {tab === "settings" && (
        <SettingsPanel
          settings={settingsOf(state)}
          markCount={Object.keys(allMarks(state)).length}
          dev={devOf(state)}
          run={run}
        />
      )}
      {tab === "backup" && <BackupPanel state={state} run={run} notify={notify} />}
      {notice && (
        <div class="snackbar" role="status">
          <span>{notice.text}</span>
          {undo && (
            <button type="button" class="text-button" onClick={() => void undoLast(undo)}>
              Undo
            </button>
          )}
        </div>
      )}
    </main>
  );
}
