/**
 * Runs the real v0.8.0 matcher, tokenizer and filter (read from the `legacy-v0.8.0` tag)
 * against the ported modules over a generated corpus, so any behaviour drift fails here.
 */

import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { classifyAlbum, compileRules } from "./classify";
import { createRule, keywordMatches } from "./rules";
import type { Rule, RuleInput } from "./rules";
import { tokenizeTitle } from "./tokenize";

type LegacyConfig = Record<string, unknown>;
type LegacyPlanEntry = {
  blocked: boolean;
  blockReason: { label: string } | null;
  highlight: { label: string | null };
};
type Legacy = {
  config: {
    keywordMatches(text: string, keyword: string): boolean;
    tokenizeText(value: string): string[];
    sanitizeConfig(value: LegacyConfig): LegacyConfig;
  };
  buildPlan(
    items: { title: string; user: string; hasVideos: boolean }[],
    config: LegacyConfig,
  ): { entries: LegacyPlanEntry[] };
};

const ROOT = fileURLToPath(new URL("../../", import.meta.url));

function loadLegacy(): Legacy {
  const source = (path: string) =>
    execFileSync("git", ["-C", ROOT, "show", `legacy-v0.8.0:${path}`], { encoding: "utf8" });
  const scope: Record<string, unknown> = { FeedFilterShared: { extensionApi: {} } };
  for (const path of ["shared/config.js", "content/filter.js"]) {
    new Function("globalThis", source(path))(scope);
  }
  const shared = scope.FeedFilterShared as { config: Legacy["config"] };
  const content = scope.FeedFilterContent as { filter: { buildPlan: Legacy["buildPlan"] } };
  return { config: shared.config, buildPlan: content.filter.buildPlan };
}

const legacy = loadLegacy();

const PIECES = [
  "meadow",
  "Lantern",
  "orbit",
  "élan",
  "🌊",
  "🌊🔥",
  "👩‍🚀",
  "a",
  "x-ray",
  "o'clock",
  "42",
  "(",
  "-",
  " ",
  "  ",
];

/** Every ordered pair and triple of pieces: deterministic and dense around boundaries. */
function corpus(): string[] {
  const texts: string[] = [];
  for (const first of PIECES) {
    for (const second of PIECES) {
      texts.push(first + second);
      for (const third of PIECES.slice(0, 6)) texts.push(first + second + third);
    }
  }
  return texts;
}

const KEYWORDS = [
  "meadow",
  "lantern",
  "élan",
  "🌊",
  "🌊🔥",
  "x-ray",
  "o'clock",
  "42",
  "meadow lantern",
  "an",
];

describe("parity with v0.8.0", () => {
  it("keywordMatches agrees on every corpus text and keyword", () => {
    const mismatches: string[] = [];
    for (const text of corpus().map((value) => value.toLowerCase())) {
      for (const keyword of KEYWORDS) {
        if (keywordMatches(text, keyword) !== legacy.config.keywordMatches(text, keyword)) {
          mismatches.push(`${JSON.stringify(text)} / ${keyword}`);
        }
      }
    }
    expect(mismatches).toEqual([]);
  });

  it("tokenizeTitle agrees on every corpus text", () => {
    for (const text of corpus())
      expect(tokenizeTitle(text)).toEqual(legacy.config.tokenizeText(text));
  });

  it("classifyAlbum gives the same verdict and label as buildPlan", () => {
    const config: LegacyConfig = {
      blockedUsers: ["creator-01"],
      blockedKeywords: ["orbit", "🌊"],
      blockedUserKeywords: [{ user: "creator-02", keyword: "meadow" }],
      highlightUsers: ["creator-03"],
      highlightKeywords: ["lantern", "creator"],
    };
    const inputs: RuleInput[] = [
      { kind: "block", on: "user", user: "creator-01" },
      { kind: "block", on: "word", word: "orbit", scope: "titleAndUser" },
      { kind: "block", on: "word", word: "🌊", scope: "titleAndUser" },
      { kind: "block", on: "userWord", user: "creator-02", word: "meadow" },
      { kind: "highlight", on: "user", user: "creator-03" },
      { kind: "highlight", on: "word", word: "lantern", scope: "titleAndUser" },
      { kind: "highlight", on: "word", word: "creator", scope: "titleAndUser" },
    ];
    const matcher = compileRules(inputs.map((input) => createRule(input, 0) as Rule));
    const users = ["", "creator-01", "Creator-02", "creator-03", "orbit-fan", "creator-09"];
    const items = corpus().flatMap((title) =>
      users.flatMap((user) => [true, false].map((hasVideos) => ({ title, user, hasVideos }))),
    );
    for (const settings of [{ videosOnly: true }, { videosOnly: false }]) {
      const plan = legacy.buildPlan(
        items,
        legacy.config.sanitizeConfig({ ...config, ...settings }),
      );
      items.forEach((item, index) => {
        const entry = plan.entries[index] as LegacyPlanEntry;
        const expected = entry.blocked
          ? `blocked: ${entry.blockReason?.label}`
          : entry.highlight.label
            ? `highlight: ${entry.highlight.label}`
            : "clear";
        const verdict = classifyAlbum(item, matcher, { enabled: true, ...settings });
        const actual = verdict.state === "clear" ? "clear" : `${verdict.state}: ${verdict.label}`;
        expect(actual, JSON.stringify(item)).toBe(expected);
      });
    }
  });
});
