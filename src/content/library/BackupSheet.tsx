/** The Library's sync and backup: Erome's account, what is kept here, and the backup file. */

import { useRef } from "preact/hooks";
import { buildBackup, parseBackup, restoreOp, restoreSummary } from "../../admin/backup";
import { isGone } from "../../domain/collection-sync";
import { waitingCount } from "../../domain/follow-sync";
import { keptAlbums } from "../../domain/library-query";
import { libraryOf } from "../../domain/ops";
import { downloadJson } from "../../platform/download";
import { openAdmin } from "../../platform/messages";
import { Icon } from "../../ui/icon";
import { Button, SectionHeader, SyncBadge } from "../../ui/primitives";
import { Sheet } from "../../ui/sheet";
import { counted } from "../album-view";
import { sheetSize } from "../shell";
import type { Shell } from "../shell";
import { SyncPanel } from "./SyncPanel";
import { useSending } from "./use-sending";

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
  const waiting = waitingCount(library);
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
    <Sheet title="Sync and backup" size={sheetSize(shell)} onClose={shell.closeSheet}>
      <div ref={body}>
        <SyncPanel shell={shell} />
        <SectionHeader title="Kept on this phone" icon="phone" />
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
        {waiting > 0 && !shell.sync.isRunning && (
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
