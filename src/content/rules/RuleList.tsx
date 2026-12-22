/** The rules of one group: chips to tap away, or rows where a title needs the room. */

import type { Rule, RuleKind } from "../../domain/rules";
import { EmptyState, RuleChip, TextButton } from "../../ui/primitives";
import { removeRule } from "../actions";
import { counted } from "../album-view";
import type { Labels } from "../labels";
import type { Shell } from "../shell";
import type { RuleGroup } from "./rule-groups";

export type CountedRule = { rule: Rule; count: number };

/** Said above a list, for what its rules cover. */
const NOTES: Partial<Record<RuleGroup, string>> = {
  tag: "Erome's lists do not show tags. A tag rule covers albums you have opened before.",
};

const EMPTY: Record<RuleKind, Partial<Record<RuleGroup, string>>> = {
  block: {
    word: "Type one above, or tap the dots on any card and pick a word of its title.",
    user: "Type a name above, or tap the dots on any card.",
    tag: "Type one above. It covers albums you have opened, as Erome's lists show no tags.",
    album: "Tap the dots on a card, then Hide this album.",
  },
  highlight: {
    word: "Type a word above. Albums with it in their title get a coloured frame.",
    user: "Type a name above. Their albums get a coloured frame.",
  },
};

function chipText(rule: Rule, labels: Labels): string {
  return rule.on === "word" ? labels.word(rule.word) : labels.rule(rule);
}

export function RuleList(props: {
  shell: Shell;
  kind: RuleKind;
  group: RuleGroup;
  rules: readonly CountedRule[];
  /** Text in the field narrows the list. */
  isSearching: boolean;
}) {
  const { shell, kind, group, rules, isSearching } = props;
  const { labels, run } = shell;
  const note = NOTES[group];

  if (rules.length === 0) {
    const canAdd = group !== "album";
    return isSearching ? (
      <EmptyState
        title="No rule matches"
        detail={canAdd ? "Add it with the button beside the field." : "Try another part of it."}
      />
    ) : (
      <EmptyState title="Nothing here yet" detail={EMPTY[kind][group] ?? ""} />
    );
  }
  if (group === "album") {
    return (
      <>
        {rules.map(({ rule }) => (
          <div key={rule.id} class="bo-rule-row">
            <span class="bo-row-text">
              <b>{labels.rule(rule)}</b>
            </span>
            <TextButton
              label={`Show ${labels.rule(rule)} again`}
              onPress={() => run(removeRule(rule, labels))}
            >
              Show again
            </TextButton>
          </div>
        ))}
      </>
    );
  }
  return (
    <>
      <p class="bo-form-note">
        {note ?? "Tap a rule to remove it. The number is how many albums here it covers."}
      </p>
      <div class="bo-chip-wrap">
        {rules.map(({ rule, count }) => (
          <RuleChip
            key={rule.id}
            kind={kind}
            text={chipText(rule, labels)}
            reach={counted(count, "album")}
            count={count}
            isOn
            onPress={() => run(removeRule(rule, labels))}
          />
        ))}
      </div>
    </>
  );
}
