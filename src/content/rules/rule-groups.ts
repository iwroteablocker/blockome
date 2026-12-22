/** How the Rules sheet sorts rules into short lists, and what the text typed over one means. */

import { describeRule, normalizeText } from "../../domain/rules";
import type { Rule, RuleInput, RuleKind } from "../../domain/rules";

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
export function matchesText(rule: Rule, text: string): boolean {
  const wanted = normalizeText(text.replace(/^[\s@#]+/, ""));
  return describeRule(rule).toLowerCase().includes(wanted);
}

/** The rule the text would make, `null` for single albums: those are picked on their card. */
export function inputFor(kind: RuleKind, group: RuleGroup, text: string): RuleInput | null {
  switch (group) {
    case "word":
      return { kind, on: "word", word: text, scope: "title" };
    case "user":
      return { kind, on: "user", user: text.replace(/^[\s@]+/, "") };
    case "tag":
      return { kind: "block", on: "tag", tag: text };
    case "album":
      return null;
  }
}
