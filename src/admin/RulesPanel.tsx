/** Rule manager: the Rules sheet's lists on the add-on's own page, plus what needs more room. */

import { useMemo, useState } from "preact/hooks";
import { toggleRule } from "../content/actions";
import { labelsFor } from "../content/labels";
import { groupedRules, withoutSign } from "../content/rules/rule-groups";
import type { RuleGroup } from "../content/rules/rule-groups";
import { GroupChips, RuleField } from "../content/rules/RuleField";
import { RuleList } from "../content/rules/RuleList";
import type { RuleHost } from "../content/rules/RuleList";
import { rulesOf } from "../domain/ops";
import type { StorageState } from "../domain/ops";
import { createRule, findRules } from "../domain/rules";
import type { RuleInput, RuleKind } from "../domain/rules";
import { Segmented } from "../ui/primitives";
import type { RunOp } from "./App";

/** No list of albums is on this page, so rules say nothing about how many they cover. */
const NO_ALBUMS = [] as const;

/** Creator plus title word: the one rule the field above the list cannot express. */
function PairRuleForm({ host }: { host: RuleHost }) {
  const [user, setUser] = useState("");
  const [word, setWord] = useState("");
  const input: RuleInput = {
    kind: "block",
    on: "userWord",
    user: withoutSign(user),
    word: withoutSign(word),
  };
  const isEmpty = createRule(input, 0) === null;
  const isKnown = findRules(rulesOf(host.state), input).length > 0;

  function submit(event: Event) {
    event.preventDefault();
    const action = !isKnown && toggleRule(host.state, input, host.labels, NO_ALBUMS);
    if (!action) return;
    host.run(action);
    setUser("");
    setWord("");
  }

  return (
    <form class="stack" onSubmit={submit} aria-label="Block a creator's title word">
      <p class="muted">Block only the albums of one creator that have a word in their title.</p>
      <label class="field">
        <span>Creator</span>
        <input
          value={user}
          onInput={(event) => setUser(event.currentTarget.value)}
          autocomplete="off"
          autocapitalize="none"
        />
      </label>
      <label class="field">
        <span>Title word</span>
        <input
          value={word}
          onInput={(event) => setWord(event.currentTarget.value)}
          autocomplete="off"
          autocapitalize="none"
        />
      </label>
      <button type="submit" class="primary" disabled={isEmpty || isKnown}>
        {isKnown ? "Blocked" : "Block both"}
      </button>
    </form>
  );
}

export function RulesPanel({ state, run }: { state: StorageState; run: RunOp }) {
  const [kind, setKind] = useState<RuleKind>("block");
  const [chosen, setChosen] = useState<RuleGroup>("word");
  const [text, setText] = useState("");
  const [matchUsernames, setMatchUsernames] = useState(true);
  const rules = rulesOf(state);
  const newest = useMemo(
    () =>
      [...rules].sort((left, right) => right.createdAt - left.createdAt).map((rule) => ({ rule })),
    [rules],
  );
  const { group, groups, rules: shown } = groupedRules(newest, kind, chosen, text);
  const totalOf = (wanted: RuleKind) => rules.filter((rule) => rule.kind === wanted).length;
  const host: RuleHost = {
    state,
    labels: labelsFor(state),
    run: (action) => void run(action.op, action.text ?? "Rules updated"),
  };

  const clearAll = () =>
    void run(
      {
        type: "batch",
        ops: [
          { type: "snapshot", reason: "before clearing rules" },
          { type: "setRules", rules: [] },
        ],
      },
      "All rules cleared",
    );

  return (
    <section class="stack" aria-label="Rules">
      <div class="bo-rules-toolbar rules-toolbar">
        <Segmented
          label="Rules shown"
          value={kind}
          options={[
            { value: "block", label: "Block", count: totalOf("block") },
            { value: "highlight", label: "Highlight", count: totalOf("highlight") },
          ]}
          onChange={setKind}
        />
        <GroupChips groups={groups} value={group} onChange={setChosen} />
        <RuleField
          shell={host}
          albums={NO_ALBUMS}
          kind={kind}
          group={group}
          text={text}
          onText={setText}
          scope={matchUsernames ? "titleAndUser" : "title"}
        />
      </div>
      <div class="rules-list">
        <RuleList
          key={`${kind}:${group}`}
          shell={host}
          kind={kind}
          group={group}
          rules={shown}
          isSearching={text.trim() !== ""}
          hasPairRows
        />
      </div>
      <details class="rules-more">
        <summary>More options</summary>
        <div class="card stack">
          <label class="switch-row">
            <span>Words added here also match usernames</span>
            <input
              type="checkbox"
              checked={matchUsernames}
              onChange={(event) => setMatchUsernames(event.currentTarget.checked)}
            />
          </label>
          <PairRuleForm host={host} />
          <button type="button" class="danger" disabled={rules.length === 0} onClick={clearAll}>
            Clear all rules
          </button>
        </div>
      </details>
    </section>
  );
}
