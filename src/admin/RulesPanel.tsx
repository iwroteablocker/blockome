/** Rule manager: add, search, filter and remove rules, each change undoable. */

import { useState } from "preact/hooks";
import { censoredRule } from "../dev/censor";
import { createRule, describeRule } from "../domain/rules";
import type { Rule, RuleInput, RuleKind } from "../domain/rules";
import type { RunOp } from "./App";

type Target = "user" | "word" | "userWord" | "tag";
type Filter = "all" | RuleKind;

/** Dev builds with censoring on show synthetic names instead of the user's rule text. */
function ruleLabel(rule: Rule, censored: boolean): string {
  return describeRule(__DEV__ && censored ? censoredRule(rule) : rule);
}

function scopeNote(rule: Rule): string {
  switch (rule.on) {
    case "user":
      return "creator";
    case "userWord":
      return "creator + title word";
    case "word":
      return rule.scope === "titleAndUser" ? "title or username" : "title only";
    case "tag":
      return "tag, once the album has been opened";
    case "album":
      return "one album";
  }
}

function AddRuleForm({ run }: { run: RunOp }) {
  const [kind, setKind] = useState<RuleKind>("block");
  const [target, setTarget] = useState<Target>("user");
  const [user, setUser] = useState("");
  const [word, setWord] = useState("");
  const [matchUsernames, setMatchUsernames] = useState(true);
  const isBlockOnly = target === "userWord" || target === "tag";
  const effectiveTarget = kind === "highlight" && isBlockOnly ? "user" : target;

  function inputFor(): RuleInput {
    if (effectiveTarget === "user") return { kind, on: "user", user };
    if (effectiveTarget === "word") {
      return { kind, on: "word", word, scope: matchUsernames ? "titleAndUser" : "title" };
    }
    if (effectiveTarget === "tag") return { kind: "block", on: "tag", tag: word };
    return { kind: "block", on: "userWord", user, word };
  }

  function submit(event: Event) {
    event.preventDefault();
    const rule = createRule(inputFor(), Date.now());
    if (!rule) return;
    void run(
      { type: "addRules", rules: [rule] },
      `${kind === "block" ? "Block" : "Highlight"} rule added`,
    );
    setUser("");
    setWord("");
  }

  return (
    <form class="card stack" onSubmit={submit} aria-label="Add rule">
      <div class="segmented" role="group" aria-label="Rule kind">
        {(["block", "highlight"] as const).map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={kind === value}
            onClick={() => setKind(value)}
          >
            {value === "block" ? "Block" : "Highlight"}
          </button>
        ))}
      </div>
      <label class="field">
        <span>Match</span>
        <select
          value={effectiveTarget}
          onChange={(event) => setTarget(event.currentTarget.value as Target)}
        >
          <option value="user">Creator</option>
          <option value="word">Word</option>
          {kind === "block" && <option value="userWord">Creator + title word</option>}
          {kind === "block" && <option value="tag">Tag</option>}
        </select>
      </label>
      {(effectiveTarget === "user" || effectiveTarget === "userWord") && (
        <label class="field">
          <span>Creator</span>
          <input
            value={user}
            onInput={(event) => setUser(event.currentTarget.value)}
            autocomplete="off"
            autocapitalize="none"
          />
        </label>
      )}
      {effectiveTarget !== "user" && (
        <label class="field">
          <span>{effectiveTarget === "tag" ? "Tag" : "Word"}</span>
          <input
            value={word}
            onInput={(event) => setWord(event.currentTarget.value)}
            autocomplete="off"
            autocapitalize="none"
          />
        </label>
      )}
      {effectiveTarget === "word" && (
        <label class="switch-row">
          <span>Also match usernames</span>
          <input
            type="checkbox"
            checked={matchUsernames}
            onChange={(event) => setMatchUsernames(event.currentTarget.checked)}
          />
        </label>
      )}
      <button type="submit" class="primary">
        Add rule
      </button>
    </form>
  );
}

export function RulesPanel(props: { rules: Rule[]; censored: boolean; run: RunOp }) {
  const { rules, censored, run } = props;
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const needle = query.trim().toLowerCase();
  const visible = rules
    .filter((rule) => filter === "all" || rule.kind === filter)
    .filter((rule) => !needle || ruleLabel(rule, censored).toLowerCase().includes(needle))
    .sort((left, right) => right.createdAt - left.createdAt);

  return (
    <section class="stack" aria-label="Rules">
      <AddRuleForm run={run} />
      <div class="card stack">
        <div class="row">
          <h2>Rules</h2>
          <span class="count">{rules.length}</span>
        </div>
        <input
          type="search"
          placeholder="Search rules"
          aria-label="Search rules"
          value={query}
          onInput={(event) => setQuery(event.currentTarget.value)}
        />
        <div class="segmented" role="group" aria-label="Filter rules">
          {(["all", "block", "highlight"] as const).map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={filter === value}
              onClick={() => setFilter(value)}
            >
              {value === "all" ? "All" : value === "block" ? "Block" : "Highlight"}
            </button>
          ))}
        </div>
        {visible.length === 0 ? (
          <p class="muted">{rules.length === 0 ? "No rules yet." : "No rules match."}</p>
        ) : (
          <ul class="rule-list">
            {visible.map((rule) => (
              <li key={rule.id} class={`rule rule-${rule.kind}`}>
                <div class="rule-text">
                  <strong>{ruleLabel(rule, censored)}</strong>
                  <span class="muted">
                    {rule.kind === "block" ? "Block" : "Highlight"} · {scopeNote(rule)}
                  </span>
                </div>
                <button
                  type="button"
                  class="icon-button"
                  aria-label="Remove rule"
                  onClick={() => void run({ type: "removeRules", ids: [rule.id] }, "Rule removed")}
                >
                  ✕
                </button>
              </li>
            ))}
          </ul>
        )}
        {rules.length > 0 && (
          <button
            type="button"
            class="danger"
            onClick={() =>
              void run(
                {
                  type: "batch",
                  ops: [
                    { type: "snapshot", reason: "before clearing rules" },
                    { type: "setRules", rules: [] },
                  ],
                },
                "All rules cleared",
              )
            }
          >
            Clear all rules
          </button>
        )}
      </div>
    </section>
  );
}
