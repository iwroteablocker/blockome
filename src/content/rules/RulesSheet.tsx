/** Every rule in one place: blocks and highlights in short lists, and how blocked albums show. */

import { useMemo, useState } from "preact/hooks";
import { countMatches } from "../../domain/classify";
import type { AlbumFacts } from "../../domain/classify";
import { rulesOf, settingsOf } from "../../domain/ops";
import type { RuleKind } from "../../domain/rules";
import { Button, Segmented } from "../../ui/primitives";
import { Sheet } from "../../ui/sheet";
import { sheetSize } from "../shell";
import type { Shell } from "../shell";
import { BlockedHere } from "./BlockedHere";
import type { ListPageRules } from "./BlockedHere";
import { groupedRules } from "./rule-groups";
import type { RuleGroup } from "./rule-groups";
import { GroupChips, RuleField } from "./RuleField";
import { RuleList } from "./RuleList";
import type { CountedRule } from "./RuleList";
import { RuleOptions } from "./RuleOptions";

type View = RuleKind | "options";

/** Newest first, each with how many albums of this list it covers. */
function useCountedRules(shell: Shell, albums: readonly AlbumFacts[]): CountedRule[] {
  const rules = rulesOf(shell.state);
  return useMemo(
    () =>
      rules
        .map((rule) => ({ rule, count: countMatches(rule, albums) }))
        .sort((left, right) => right.rule.createdAt - left.rule.createdAt),
    [rules, albums],
  );
}

export function RulesSheet(props: {
  shell: Shell;
  albums: readonly AlbumFacts[];
  /** The list under the sheet, left out over the reel. */
  page?: ListPageRules | undefined;
}) {
  const { shell, albums, page } = props;
  const counted = useCountedRules(shell, albums);
  const [view, setView] = useState<View>("block");
  const [chosen, setChosen] = useState<RuleGroup>("word");
  const [text, setText] = useState("");
  const kind = view === "options" ? null : view;
  const { group, groups, rules } = groupedRules(counted, kind ?? "block", chosen, text);
  const totalOf = (wanted: RuleKind) => counted.filter(({ rule }) => rule.kind === wanted).length;

  return (
    <Sheet
      title="Rules"
      size={sheetSize(shell)}
      onClose={shell.closeSheet}
      toolbar={
        <div class="bo-rules-toolbar">
          <Segmented
            label="Rules shown"
            value={view}
            options={[
              { value: "block", label: "Block", count: totalOf("block") },
              { value: "highlight", label: "Highlight", count: totalOf("highlight") },
              { value: "options", label: "Options" },
            ]}
            onChange={setView}
          />
          {kind && (
            <>
              <GroupChips groups={groups} value={group} onChange={setChosen} />
              <RuleField
                shell={shell}
                albums={albums}
                kind={kind}
                group={group}
                text={text}
                onText={setText}
              />
            </>
          )}
        </div>
      }
      footer={
        <Button tone="primary" onPress={shell.closeSheet}>
          Done
        </Button>
      }
    >
      {!settingsOf(shell.state).enabled && (
        <p class="bo-sheet-note">Filtering is off in the add-on's settings, so no rule applies.</p>
      )}
      {page && view === "block" && text === "" && (
        <BlockedHere shell={shell} albums={albums} page={page} />
      )}
      {kind ? (
        <RuleList
          key={`${kind}:${group}`}
          shell={shell}
          kind={kind}
          group={group}
          rules={rules}
          isSearching={text.trim() !== ""}
        />
      ) : (
        <RuleOptions shell={shell} albums={albums} />
      )}
    </Sheet>
  );
}
