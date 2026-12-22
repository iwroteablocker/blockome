/** The Library's backup: what is kept here, what Erome has yet to hear, and the backup file. */

import { useRef, useState } from "preact/hooks";
import { buildBackup, parseBackup, restoreOp, restoreSummary } from "../../admin/backup";
import { SEND_PAUSE_MS } from "../../config/tunables";
import { allUnsynced, isGone } from "../../domain/collection-sync";
import { keptAlbums } from "../../domain/library-query";
import { libraryOf } from "../../domain/ops";
import { csrfTokenOf } from "../../erome/request";
import { downloadJson } from "../../platform/download";
import { openAdmin, sendNextSave } from "../../platform/messages";
import { Icon } from "../../ui/icon";
import { Button, SyncBadge } from "../../ui/primitives";
import { Sheet } from "../../ui/sheet";
import { counted } from "../album-view";
import { sheetSize } from "../shell";
import type { Shell } from "../shell";
import { FAILURE_REASONS } from "./use-save";

const pause = () => new Promise((resolve) => setTimeout(resolve, SEND_PAUSE_MS));

/** Sends what waits one album at a time, and stops at the first one Erome does not take. */
function useSending(shell: Shell) {
  const [isSending, setSending] = useState(false);
  const send = async () => {
    setSending(true);
    try {
      let result = await sendNextSave(csrfTokenOf(document));
      while (result.kind === "ok" && result.left > 0) {
        await pause();
        result = await sendNextSave(csrfTokenOf(document));
      }
      shell.notify(
        result.kind === "ok"
          ? "Everything is on Erome"
          : `${result.left} still waiting. ${FAILURE_REASONS[result.kind]}`,
      );
    } catch (error) {
      shell.notify(`Not sent: ${String(error)}`);
    }
    setSending(false);
  };
  return { isSending, send };
}

function Count({ value, label }: { value: number; label: string }) {
  return (
    <div>
      <dt>{value}</dt>
      <dd>{label}</dd>
    </div>
  );
}

export function BackupSheet({ shell }: { shell: Shell }) {
  const library = libraryOf(shell.state);
  const albums = keptAlbums(library);
  const waiting = allUnsynced(library).length;
  const { isSending, send } = useSending(shell);
  const body = useRef<HTMLDivElement>(null);

  const exportFile = async () => {
    const stored = await browser.storage.local.get(null);
    if (body.current) {
      downloadJson("block-ome-backup", buildBackup(stored, Date.now()), body.current);
    }
    shell.notify("Backup downloaded");
  };
  const restoreFile = async (input: HTMLInputElement) => {
    const file = input.files?.[0];
    if (!file) return;
    const restore = parseBackup(await file.text(), Date.now());
    input.value = "";
    if ("error" in restore) return shell.notify(restore.error);
    shell.run({
      op: restoreOp(restore, "before restoring a backup"),
      text: restoreSummary(restore),
    });
  };

  return (
    <Sheet title="Library backup" size={sheetSize(shell)} onClose={shell.closeSheet}>
      <div ref={body}>
        <p class="bo-sheet-note">
          Every save is written to this phone first, then to Erome. If an album or your account goes
          away, the title, creator and tags stay here.
        </p>
        <dl class="bo-counts">
          <Count value={library.collections.length} label="collections" />
          <Count value={albums.length} label="albums" />
          <Count value={albums.filter((id) => isGone(library, id)).length} label="preserved" />
          <Count value={waiting} label="waiting to sync" />
        </dl>
        {waiting > 0 && (
          <div class="bo-backup-state">
            <SyncBadge state={isSending ? "syncing" : "waiting"} />
            <Button icon="synced" isDisabled={isSending} onPress={() => void send()}>
              {isSending ? "Sending" : `Send ${counted(waiting, "change")}`}
            </Button>
          </div>
        )}
        <button type="button" class="bo-backup-row" onClick={() => void exportFile()}>
          <Icon name="export" size={20} />
          <span class="bo-row-text">
            <b>Export a backup file</b>
            <small>Collections, titles, tags, stars, rules and marks</small>
          </span>
        </button>
        <label class="bo-backup-row">
          <Icon name="import" size={20} />
          <span class="bo-row-text">
            <b>Restore from a file</b>
            <small>Replaces rules, settings and collections. Undo brings them back.</small>
          </span>
          <input
            type="file"
            accept="application/json,.json"
            aria-label="Restore from a file"
            onChange={(event) => void restoreFile(event.currentTarget)}
          />
        </label>
        <button type="button" class="bo-backup-row" onClick={() => void openAdmin("backup")}>
          <Icon name="shield" size={20} />
          <span class="bo-row-text">
            <b>Snapshots and settings</b>
            <small>Opens the add-on's own page in a new tab</small>
          </span>
          <Icon name="chevronRight" size={18} />
        </button>
      </div>
    </Sheet>
  );
}
