/** How the rule lists sort rules into short groups, and what the text typed over one means. */

import { describeRule, normalizeText } from "../../domain/rules";
import type { Rule, RuleInput, RuleKind, WordScope } from "../../domain/rules";

/** A creator plus title word rule is listed with the creators. */
export type RuleGroup = "word" | "user" | "tag" | "album";

/** Highlights know words and creators only. */
export const RULE_GROUPS: Record<RuleKind, readonly RuleGroup[]> = {
  block: ["word", "user", "tag", "album"],
  highlight: ["word", "user"],
};

export function groupOf(rule: Rule): RuleGroup {
  return rule.on === "userWord" ? "user" : rule.on;
}

/** The typed text both finds rules and names a new one, so a leading @ or # never counts. */
export function withoutSign(text: string): string {
  return text.replace(/^[\s@#]+/, "");
}

export function matchesText(rule: Rule, text: string): boolean {
  return describeRule(rule)
    .toLowerCase()
    .includes(normalizeText(withoutSign(text)));
}

/** The rule the text would make, `null` for single albums: those are picked on their card. */
export function inputFor(
  kind: RuleKind,
  group: RuleGroup,
  text: string,
  scope: WordScope = "title",
): RuleInput | null {
  const typed = withoutSign(text);
  switch (group) {
    case "word":
      return { kind, on: "word", word: typed, scope };
    case "user":
      return { kind, on: "user", user: typed };
    case "tag":
      return { kind: "block", on: "tag", tag: typed };
    case "album":
      return null;
  }
}

/**
 * What one side shows for the typed text: each group with how many of its rules match, and the
 * matching rules of the chosen group, or of words when this side has no such group.
 */
export function groupedRules<Item extends { rule: Rule }>(
  items: readonly Item[],
  kind: RuleKind,
  chosen: RuleGroup,
  text: string,
) {
  const group = RULE_GROUPS[kind].includes(chosen) ? chosen : "word";
  const found = items.filter(({ rule }) => rule.kind === kind && matchesText(rule, text));
  const inGroup = (wanted: RuleGroup) => found.filter(({ rule }) => groupOf(rule) === wanted);
  return {
    group,
    groups: RULE_GROUPS[kind].map((value) => ({ value, count: inGroup(value).length })),
    rules: inGroup(group),
  };
}
