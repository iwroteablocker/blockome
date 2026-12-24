/** What the rules block on the list under the sheet, rule by rule, each with the way to lift it. */

import type { AlbumFacts } from "../../domain/classify";
import { settingsOf } from "../../domain/ops";
import type { Rule } from "../../domain/rules";
import { SectionHeader, TextButton } from "../../ui/primitives";
import { SwitchRow } from "../../ui/switch-row";
import { toggleRule } from "../actions";
import { blockGroups, counted } from "../album-view";
import type { AlbumView } from "../album-view";
import type { Labels } from "../labels";
import type { Shell } from "../shell";
import type { Bypass } from "../TopBar";

export type ListPageRules = { views: readonly AlbumView[]; bypass: Bypass };

const KIND_NAMES: Record<Rule["on"], string> = {
  word: "Word",
  user: "Creator",
  userWord: "Creator",
  tag: "Tag",
  album: "Hidden album",
};

/** A single album is named below its kind, as titles run long. */
function nameOf(rule: Rule | null, labels: Labels): string {
  if (!rule) return "Photos only";
  const kind = KIND_NAMES[rule.on];
  return rule.on === "album" ? kind : `${kind} ${labels.rule(rule)}`;
}

export function BlockedHere(props: {
  shell: Shell;
  albums: readonly AlbumFacts[];
  page: ListPageRules;
}) {
  const { shell, albums, page } = props;
  const { state, labels, run } = shell;
  const { bypass } = page;
  const groups = blockGroups(page.views);
  if (groups.length === 0) return null;
  const total = groups.reduce((sum, { count }) => sum + count, 0);
  const { hiddenMode } = settingsOf(state);
  const isDimmed = !bypass.isOn && hiddenMode === "dim";

  /** Badges need the rules on, so asking for them ends the page's bypass. */
  const toggleDim = () => {
    bypass.set(false);
    const mode = isDimmed ? "hide" : "dim";
    if (mode === hiddenMode) return;
    run({
      op: { type: "setSettings", patch: { hiddenMode: mode } },
      text: mode === "hide" ? "Blocked albums are hidden" : "Blocked albums are dimmed",
    });
  };

  const lift = (rule: Rule | null) => {
    if (!rule) {
      return run({
        op: { type: "setSettings", patch: { videosOnly: false } },
        text: "Photo-only albums allowed",
      });
    }
    // Every rule on the target, so that a word added in both scopes does not stay blocked.
    const action = toggleRule(state, rule, labels, albums);
    if (action) run(action);
  };

  return (
    <section aria-label="Blocked on this page">
      <SectionHeader title="Blocked on this page" detail={counted(total, "album")} />
      <SwitchRow
        title="Dim & show why"
        detail={
          bypass.isOn
            ? "Rules are off on this page. This turns them back on."
            : "Shows blocked cards in the grid, each with its rule."
        }
        isOn={isDimmed}
        onPress={toggleDim}
      />
      {groups.map(({ rule, count }) => {
        const name = nameOf(rule, labels);
        const album = rule?.on === "album" ? labels.rule(rule) : null;
        const verb = !rule ? "Allow" : album ? "Show again" : "Remove";
        return (
          <div key={rule?.id ?? "photos"} class="bo-rule-row">
            <span class="bo-row-text">
              <b>
                {name} · {count}
              </b>
              {album && <small>{album}</small>}
            </span>
            <TextButton label={`${verb}: ${album ?? name}`} onPress={() => lift(rule)}>
              {verb}
            </TextButton>
          </div>
        );
      })}
    </section>
  );
}
