/** How the rules show in a list: Hide or Dim, albums without clips, and the way to Settings. */

import type { AlbumFacts } from "../../domain/classify";
import { settingsOf } from "../../domain/ops";
import { openAdmin } from "../../platform/messages";
import { Button, SectionHeader, Segmented } from "../../ui/primitives";
import { SwitchRow } from "../../ui/switch-row";
import { counted } from "../album-view";
import type { Shell } from "../shell";

const HIDDEN_MODES = [
  { value: "hide", label: "Hide" },
  { value: "dim", label: "Dim, show why" },
] as const;

export function RuleOptions({ shell, albums }: { shell: Shell; albums: readonly AlbumFacts[] }) {
  const { hiddenMode, videosOnly } = settingsOf(shell.state);
  const photoOnly = albums.filter((album) => !album.hasVideos).length;
  return (
    <>
      <SectionHeader title="Blocked albums" />
      <div class="bo-rule-option">
        <Segmented
          label="Blocked albums"
          value={hiddenMode}
          options={HIDDEN_MODES}
          onChange={(mode) =>
            shell.run({
              op: { type: "setSettings", patch: { hiddenMode: mode } },
              text: mode === "hide" ? "Blocked albums are hidden" : "Blocked albums are dimmed",
            })
          }
        />
      </div>
      <SwitchRow
        title="Block photo-only albums"
        detail={`${counted(photoOnly, "album")} in this list without a single clip.`}
        isOn={videosOnly}
        onPress={() =>
          shell.run({
            op: { type: "setSettings", patch: { videosOnly: !videosOnly } },
            text: videosOnly ? "Photo-only albums allowed" : "Photo-only albums blocked",
          })
        }
      />
      <div class="bo-rule-option">
        <p>Marks, the highlight colour and creator plus word rules are in Settings.</p>
        <Button icon="settings" onPress={() => void openAdmin("settings")}>
          All settings
        </Button>
      </div>
    </>
  );
}
