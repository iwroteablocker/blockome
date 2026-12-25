/** The top of a rule list: which group is shown, and one field that finds and adds. */

import type { AlbumFacts } from "../../domain/classify";
import { rulesOf } from "../../domain/ops";
import { createRule, findRules } from "../../domain/rules";
import type { RuleKind, WordScope } from "../../domain/rules";
import { Icon } from "../../ui/icon";
import { Chip } from "../../ui/primitives";
import { toggleRule } from "../actions";
import { inputFor } from "./rule-groups";
import type { RuleGroup } from "./rule-groups";
import type { RuleHost } from "./RuleList";

const RULE_MAX_LENGTH = 60;

const GROUP_LABELS: Record<RuleGroup, string> = {
  word: "Words",
  user: "Creators",
  tag: "Tags",
  album: "Albums",
};

const NOUNS: Record<Exclude<RuleGroup, "album">, string> = {
  word: "word",
  user: "creator",
  tag: "tag",
};

const VERBS: Record<RuleKind, { act: string; done: string }> = {
  block: { act: "Block", done: "Blocked" },
  highlight: { act: "Highlight", done: "Highlighted" },
};

/** The counts follow the text in the field, so they also say where else it is found. */
export function GroupChips(props: {
  groups: readonly { value: RuleGroup; count: number }[];
  value: RuleGroup;
  onChange: (group: RuleGroup) => void;
}) {
  return (
    <div class="bo-chip-scroller" role="group" aria-label="Kind of rule">
      {props.groups.map(({ value, count }) => (
        <Chip key={value} isOn={value === props.value} onPress={() => props.onChange(value)}>
          {GROUP_LABELS[value]} <small>{count}</small>
        </Chip>
      ))}
    </div>
  );
}

export function RuleField(props: {
  shell: RuleHost;
  albums: readonly AlbumFacts[];
  kind: RuleKind;
  group: RuleGroup;
  text: string;
  onText: (text: string) => void;
  /** Where a word typed here is looked for. */
  scope?: WordScope;
}) {
  const { shell, kind, group, text, onText } = props;
  const { state, labels, run } = shell;
  const { act, done } = VERBS[kind];
  const input = inputFor(kind, group, text, props.scope);
  const isEmpty = input !== null && createRule(input, 0) === null;
  const isKnown = input !== null && findRules(rulesOf(state), input).length > 0;
  const label =
    group === "album" ? "Find a hidden album" : `Find or ${act.toLowerCase()} a ${NOUNS[group]}`;

  const submit = (event: Event) => {
    event.preventDefault();
    const action = input && !isKnown && toggleRule(state, input, labels, props.albums);
    if (!action) return;
    run(action);
    onText("");
  };

  return (
    <form class="bo-rule-form" onSubmit={submit}>
      <Icon name="search" size={17} />
      <input
        value={text}
        maxLength={RULE_MAX_LENGTH}
        autocomplete="off"
        autocapitalize="none"
        enterkeyhint="done"
        aria-label={label}
        placeholder={label}
        onInput={(event) => onText(event.currentTarget.value)}
      />
      {input && (
        <button type="submit" class="bo-text-button" disabled={isKnown || isEmpty}>
          {isKnown ? done : act}
        </button>
      )}
    </form>
  );
}
