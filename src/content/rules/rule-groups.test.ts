import { describe, expect, it } from "vitest";
import { createRule } from "../../domain/rules";
import type { Rule, RuleInput } from "../../domain/rules";
import { groupedRules, groupOf, inputFor, matchesText } from "./rule-groups";

const ruleOf = (input: RuleInput) => createRule(input, 0) as Rule;
const pair = ruleOf({ kind: "block", on: "userWord", user: "creator-03", word: "orbit" });

describe("finding rules by text", () => {
  it.each([
    ["a creator typed with its @", { kind: "block", on: "user", user: "creator-03" }, "@Creator"],
    ["a tag typed with its #", { kind: "block", on: "tag", tag: "night walk" }, "#night  WALK"],
    ["an album by its title", { kind: "block", on: "album", albumId: "a1", title: "Lantern" }, "l"],
    ["anything while nothing is typed", { kind: "block", on: "tag", tag: "orbit" }, "  "],
  ] as [string, RuleInput, string][])("finds %s", (_name, input, text) => {
    expect(matchesText(ruleOf(input), text)).toBe(true);
  });

  it("finds a creator plus word rule by either part, among the creators", () => {
    expect([matchesText(pair, "creator-03"), matchesText(pair, "orbit")]).toEqual([true, true]);
    expect(matchesText(pair, "harbor")).toBe(false);
    expect(groupOf(pair)).toBe("user");
  });
});

describe("adding by text", () => {
  it("makes the same rule with and without the sign the site prints", () => {
    const idOf = (...typed: Parameters<typeof inputFor>) => {
      const input = inputFor(...typed);
      return input && createRule(input, 0)?.id;
    };
    expect(idOf("highlight", "user", " @Creator-03")).toBe("highlight:user:creator-03");
    expect(idOf("block", "tag", "#Orbit")).toBe("block:tag:orbit");
    expect(idOf("highlight", "word", "Lantern")).toBe("highlight:word:title:lantern");
    expect(idOf("block", "album", "Lantern")).toBeNull();
  });

  it("makes no rule from a sign alone", () => {
    for (const group of ["word", "user", "tag"] as const) {
      const input = inputFor("block", group, " @# ");
      expect(input && createRule(input, 0)).toBeNull();
    }
  });
});

describe("grouping rules", () => {
  const items = (
    [
      { kind: "block", on: "word", word: "orbit", scope: "title" },
      { kind: "block", on: "userWord", user: "creator-03", word: "orbit" },
      { kind: "block", on: "tag", tag: "harbor" },
      { kind: "highlight", on: "word", word: "orbit", scope: "title" },
    ] as RuleInput[]
  ).map((input) => ({ rule: ruleOf(input) }));

  it("counts one side's matches in every group and lists the chosen one", () => {
    const { groups, rules } = groupedRules(items, "block", "user", "orbit");
    expect(groups.map(({ count }) => count)).toEqual([1, 1, 0, 0]);
    expect(rules.map(({ rule }) => rule.on)).toEqual(["userWord"]);
  });

  it("falls back to words on a side without the chosen group", () => {
    const { group, rules } = groupedRules(items, "highlight", "tag", "");
    expect([group, rules.length]).toEqual(["word", 1]);
  });
});
