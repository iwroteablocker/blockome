/** Sync with Erome in the backup sheet: how far it is, how the last one went, and the daily one. */

import { settingsOf, syncOf } from "../../domain/ops";
import { isSyncingDaily } from "../../domain/schema";
import { stageOf } from "../../domain/sync";
import type { SyncState } from "../../domain/sync";
import { Button, SectionHeader } from "../../ui/primitives";
import { SwitchRow } from "../../ui/switch-row";
import { agoText } from "../next-up/ago";
import type { Shell } from "../shell";
import { tallyText } from "./use-sync";

const clockTime = (at: number) =>
  new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

function Progress({ sync, onStop }: { sync: SyncState; onStop: () => void }) {
  const { run } = sync;
  const total = run ? run.done + run.jobs.length : 1;
  return (
    <div class="bo-sync-progress">
      <div>
        <span role="status">{run ? stageOf(run) : "Starting"}</span>
        <Button icon="close" onPress={onStop}>
          Stop
        </Button>
      </div>
      <progress aria-label="Sync with Erome" value={run?.done ?? 0} max={total} />
    </div>
  );
}

function restingText({ run, last, pausedUntil }: SyncState, now: number): string {
  if (run && pausedUntil > now) {
    return `Erome asked for a short pause. You can go on after ${clockTime(pausedUntil)}.`;
  }
  if (run) return `Stopped at: ${stageOf(run)}.`;
  if (last) return `Synced ${agoText(last.at, now)}: ${tallyText(last)}.`;
  return "Brings your collections, saved albums, likes, reposts and followed creators here, and sends what waits. Collections that are only on this phone stay here until you send them. From then on a star also follows the creator on Erome, which they may see.";
}

export function SyncPanel({ shell }: { shell: Shell }) {
  const { state, run: runAction, sync: control } = shell;
  const sync = syncOf(state);
  const isDaily = isSyncingDaily(settingsOf(state));
  return (
    <section aria-label="Erome account">
      <SectionHeader title="Erome account" icon="synced" />
      {control.isRunning ? (
        <Progress sync={sync} onStop={control.stop} />
      ) : (
        <>
          <p class="bo-sheet-note">{restingText(sync, Date.now())}</p>
          <div class="bo-wide-action is-sheet">
            <Button tone="primary" icon="synced" onPress={control.start}>
              {sync.run ? "Continue" : "Sync with Erome"}
            </Button>
          </div>
        </>
      )}
      <SwitchRow
        title="Look for changes every day"
        detail="When you open the Library, once the account has been synced"
        isOn={isDaily}
        onPress={() =>
          runAction({ op: { type: "setSettings", patch: { dailySync: !isDaily } }, text: null })
        }
      />
    </section>
  );
}
