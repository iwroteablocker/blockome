/** Backup: export and restore files, rolling snapshots, and the untouched 0.8.0 data. */

import { KEYS } from "../domain/schema";
import type { Snapshot } from "../domain/schema";
import type { StorageState } from "../domain/ops";
import { downloadJson } from "../platform/download";
import type { RunOp } from "./App";
import {
  buildBackup,
  buildLegacyBackup,
  hasLegacyData,
  parseBackup,
  restoreOp,
  restoreSummary,
} from "./backup";

type Props = { state: StorageState; run: RunOp; notify: (text: string) => void };

export function BackupPanel({ state, run, notify }: Props) {
  const snapshots = (state[KEYS.snapshots] as Snapshot[] | undefined) ?? [];

  async function importFile(input: HTMLInputElement) {
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    const restore = parseBackup(await file.text(), Date.now());
    if ("error" in restore) {
      notify(restore.error);
      return;
    }
    await run(restoreOp(restore, "before restoring a backup"), restoreSummary(restore));
  }

  return (
    <section class="stack" aria-label="Backup">
      <div class="card stack">
        <h2>Backup file</h2>
        <p class="muted">
          The file holds rules, settings, collections with what is known of their albums, tags,
          stars, and seen and opened marks.
        </p>
        <button
          type="button"
          class="primary"
          onClick={() => {
            downloadJson("block-ome-backup", buildBackup(state, Date.now()), document.body);
            notify("Backup downloaded");
          }}
        >
          Export backup
        </button>
        <label class="file-button">
          <span>Restore from file</span>
          <input
            type="file"
            accept="application/json,.json"
            aria-label="Restore from file"
            onChange={(event) => void importFile(event.currentTarget)}
          />
        </label>
        <p class="muted">
          Restoring replaces rules, settings and collections, merges marks, and can be undone. A
          0.8.0 export file works too.
        </p>
      </div>

      <div class="card stack">
        <h2>Snapshots</h2>
        {snapshots.length === 0 ? (
          <p class="muted">Taken automatically before bulk changes.</p>
        ) : (
          <ul class="snapshot-list">
            {[...snapshots].reverse().map((snapshot) => (
              <li key={snapshot.at} class="row">
                <div class="rule-text">
                  <strong>{snapshot.reason}</strong>
                  <span class="muted">
                    {new Date(snapshot.at).toLocaleString()} · {snapshot.rules.length} rules
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    void run(
                      {
                        type: "batch",
                        ops: [
                          { type: "snapshot", reason: "before restoring a snapshot" },
                          { type: "setRules", rules: snapshot.rules },
                          { type: "setSettings", patch: snapshot.settings },
                        ],
                      },
                      "Snapshot restored",
                    )
                  }
                >
                  Restore
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {hasLegacyData(state) && (
        <div class="card stack">
          <h2>0.8.0 data</h2>
          <p class="muted">
            Your 0.8.0 rules and marks are still stored untouched. Reinstalling 0.8.0 finds them,
            and its settings page can import this file.
          </p>
          <button
            type="button"
            onClick={() => {
              downloadJson("block-ome-0.8.0-backup", buildLegacyBackup(state), document.body);
              notify("0.8.0 backup downloaded");
            }}
          >
            Download 0.8.0 backup
          </button>
        </div>
      )}
    </section>
  );
}
