/** Settings: filtering, hidden-album display, marks, highlight style, and the dev censor toggle. */

import { HIGHLIGHT_STRENGTH_MAX, HIGHLIGHT_STRENGTH_MIN } from "../config/tunables";
import { isSkippingOpened } from "../domain/schema";
import type { DevState, Settings } from "../domain/schema";
import type { RunOp } from "./App";

type Props = { settings: Settings; markCount: number; dev: DevState; run: RunOp };

function Switch(props: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label class="switch-row">
      <span>{props.label}</span>
      <input
        type="checkbox"
        role="switch"
        checked={props.checked}
        onChange={(event) => props.onChange(event.currentTarget.checked)}
      />
    </label>
  );
}

export function SettingsPanel({ settings, markCount, dev, run }: Props) {
  const patch = (value: Partial<Settings>) =>
    void run({ type: "setSettings", patch: value }, "Setting saved");

  return (
    <section class="stack" aria-label="Settings">
      <div class="card stack">
        <h2>Filtering</h2>
        <Switch
          label="Filter Erome pages"
          checked={settings.enabled}
          onChange={(enabled) => patch({ enabled })}
        />
        <Switch
          label="Only albums with videos"
          checked={settings.videosOnly}
          onChange={(videosOnly) => patch({ videosOnly })}
        />
        <div class="field">
          <span>Blocked albums</span>
          <div class="segmented" role="group" aria-label="Blocked albums">
            {(["hide", "dim"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                aria-pressed={settings.hiddenMode === mode}
                onClick={() => patch({ hiddenMode: mode })}
              >
                {mode === "hide" ? "Hide" : "Dim with reason"}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div class="card stack">
        <h2>Look</h2>
        <Switch
          label="Flat bars, for phones where blur stutters"
          checked={settings.glass === "flat"}
          onChange={(isFlat) => patch({ glass: isFlat ? "flat" : "blur" })}
        />
      </div>

      <div class="card stack">
        <h2>Next Up</h2>
        <Switch
          label="Skip albums opened since they were queued"
          checked={isSkippingOpened(settings)}
          onChange={(skipOpened) => patch({ nextUp: { ...settings.nextUp, skipOpened } })}
        />
        <Switch
          label="Play in random order"
          checked={settings.nextUp.random}
          onChange={(random) => patch({ nextUp: { ...settings.nextUp, random } })}
        />
        <Switch
          label="Queue and close Erome tabs opened in the background"
          checked={settings.nextUp.catchBackgroundTabs}
          onChange={(catchBackgroundTabs) =>
            patch({ nextUp: { ...settings.nextUp, catchBackgroundTabs } })
          }
        />
      </div>

      <div class="card stack">
        <h2>Marks</h2>
        <Switch
          label="Dim albums I scrolled past"
          checked={settings.marks.seen}
          onChange={(seen) => patch({ marks: { ...settings.marks, seen } })}
        />
        <Switch
          label="Tag albums I opened"
          checked={settings.marks.opened}
          onChange={(opened) => patch({ marks: { ...settings.marks, opened } })}
        />
        <button
          type="button"
          disabled={markCount === 0}
          onClick={() => void run({ type: "clearMarks" }, "Marks cleared")}
        >
          Clear {markCount} marks
        </button>
      </div>

      <div class="card stack">
        <h2>Highlight</h2>
        <label class="field">
          <span>Colour</span>
          <input
            type="color"
            value={settings.highlight.color}
            onChange={(event) =>
              patch({ highlight: { ...settings.highlight, color: event.currentTarget.value } })
            }
          />
        </label>
        <label class="field">
          <span>Strength {settings.highlight.strength}</span>
          <input
            type="range"
            min={HIGHLIGHT_STRENGTH_MIN}
            max={HIGHLIGHT_STRENGTH_MAX}
            step={1}
            value={settings.highlight.strength}
            onChange={(event) =>
              patch({
                highlight: { ...settings.highlight, strength: Number(event.currentTarget.value) },
              })
            }
          />
        </label>
      </div>

      {__DEV__ && (
        <div class="card stack">
          <h2>Dev build</h2>
          <Switch
            label="Censored media and names"
            checked={dev.censored}
            onChange={(censored) =>
              void run({ type: "setDev", dev: { censored } }, "Dev setting saved")
            }
          />
        </div>
      )}
    </section>
  );
}
