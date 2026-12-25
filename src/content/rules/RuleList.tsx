/** The rules of one group: chips to tap away, or rows where a title needs the room. */

import { useState } from "preact/hooks";
import { RULE_PAGE_SIZE } from "../../config/tunables";
import type { Rule, RuleKind } from "../../domain/rules";
import { EmptyState, IconButton, RuleChip, TextButton } from "../../ui/primitives";
import { removeRule } from "../actions";
import { counted } from "../album-view";
import type { Labels } from "../labels";
import type { Shell } from "../shell";
import type { RuleGroup } from "./rule-groups";

/** What a rule list needs from where it is drawn: the shell, or the add-on's own page. */
export type RuleHost = Pick<Shell, "state" | "labels" | "run">;

/** `count` is how many albums on screen the rule covers, where there is a list on screen. */
export type CountedRule = { rule: Rule; count?: number };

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

/** A chip's small print: its reach in this list, or else that a word matches usernames too. */
function chipDetail({ rule, count }: CountedRule) {
  if (count !== undefined) return { detail: count, reach: counted(count, "album") };
  if (rule.on === "word" && rule.scope === "titleAndUser") {
    return { detail: "+ names", reach: "also in usernames" };
  }
  return {};
}

function AlbumRow({ rule, host }: { rule: Rule; host: RuleHost }) {
  const name = host.labels.rule(rule);
  return (
    <div class="bo-rule-row">
      <span class="bo-row-text">
        <b>{name}</b>
      </span>
      <TextButton
        label={`Show ${name} again`}
        onPress={() => host.run(removeRule(rule, host.labels))}
      >
        Show again
      </TextButton>
    </div>
  );
}

function PairRow({ rule, host }: { rule: Rule; host: RuleHost }) {
  const name = host.labels.rule(rule);
  return (
    <div class="bo-rule-row">
      <span class="bo-row-text">
        <b>{name}</b>
        <small>Creator + title word</small>
      </span>
      <IconButton
        icon="close"
        size={18}
        label={`Unblock ${name}`}
        onPress={() => host.run(removeRule(rule, host.labels))}
      />
    </div>
  );
}

/** Key it by kind and group, so that each list starts at its first page. */
export function RuleList(props: {
  shell: RuleHost;
  kind: RuleKind;
  group: RuleGroup;
  rules: readonly CountedRule[];
  /** Text in the field narrows the list, and shows every match. */
  isSearching: boolean;
  /** Creator plus word rules as rows of their own, below the chips. */
  hasPairRows?: boolean;
}) {
  const { shell, kind, group, rules, isSearching, hasPairRows = false } = props;
  const [limit, setLimit] = useState(RULE_PAGE_SIZE);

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
  const page = isSearching ? rules : rules.slice(0, limit);
  const isRow = ({ rule }: CountedRule) =>
    rule.on === "album" || (hasPairRows && rule.on === "userWord");
  const chips = page.filter((entry) => !isRow(entry));
  const hasCounts = chips.some((entry) => entry.count !== undefined);
  const hasNames = !hasCounts && chips.some((entry) => chipDetail(entry).detail !== undefined);
  return (
    <>
      {chips.length > 0 && (
        <>
          <p class="bo-form-note">
            {NOTES[group] ??
              `Tap a rule to remove it.${hasCounts ? " The number is how many albums here it covers." : ""}${hasNames ? " “+ names” also matches usernames." : ""}`}
          </p>
          <div class="bo-chip-wrap">
            {chips.map((entry) => (
              <RuleChip
                key={entry.rule.id}
                kind={kind}
                text={chipText(entry.rule, shell.labels)}
                {...chipDetail(entry)}
                isOn
                onPress={() => shell.run(removeRule(entry.rule, shell.labels))}
              />
            ))}
          </div>
        </>
      )}
      {page.filter(isRow).map(({ rule }) => {
        const Row = rule.on === "album" ? AlbumRow : PairRow;
        return <Row key={rule.id} rule={rule} host={shell} />;
      })}
      {page.length < rules.length && (
        <div class="bo-rule-row">
          <span class="bo-row-text">
            <small>
              Showing {page.length} of {rules.length}
            </small>
          </span>
          <TextButton onPress={() => setLimit(limit + RULE_PAGE_SIZE)}>Show more</TextButton>
        </div>
      )}
    </>
  );
}
