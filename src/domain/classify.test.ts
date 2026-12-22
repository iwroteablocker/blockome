import { describe, expect, it } from "vitest";
import { classifyAlbum, compileRules, countMatches } from "./classify";
import type { AlbumFacts } from "./classify";
import { createRule } from "./rules";
import type { Rule, RuleInput } from "./rules";

const rules: Rule[] = (
  [
    { kind: "block", on: "user", user: "creator-01" },
    { kind: "block", on: "word", word: "granite", scope: "title" },
    { kind: "block", on: "word", word: "pebble", scope: "titleAndUser" },
    { kind: "block", on: "userWord", user: "creator-02", word: "orbit" },
    { kind: "highlight", on: "user", user: "creator-05" },
    { kind: "highlight", on: "word", word: "lantern", scope: "title" },
    { kind: "highlight", on: "word", word: "willow", scope: "titleAndUser" },
  ] satisfies RuleInput[]
).map((input) => createRule(input, 0) as Rule);

const matcher = compileRules(rules);
const on = { enabled: true, videosOnly: true };

function verdict(facts: Partial<AlbumFacts>, settings = on) {
  const result = classifyAlbum(
    { title: "", user: "", hasVideos: true, ...facts },
    matcher,
    settings,
  );
  return result.state === "clear" ? "clear" : `${result.state}: ${result.label}`;
}

describe("classifyAlbum (v0.8.0 precedence goldens)", () => {
  it.each([
    ["no rule applies", { title: "Album 1 meadow", user: "creator-09" }, "clear"],
    [
      "photo-only album with videos-only on",
      { title: "granite", hasVideos: false },
      "blocked: not a video",
    ],
    ["blocked creator, case-insensitive", { user: "Creator-01" }, "blocked: user: creator-01"],
    [
      "blocked creator beats a title word",
      { title: "granite", user: "creator-01" },
      "blocked: user: creator-01",
    ],
    [
      "creator plus title word",
      { title: "Orbit run", user: "creator-02" },
      'blocked: creator-02 + "orbit"',
    ],
    ["combo needs the creator", { title: "Orbit run", user: "creator-03" }, "clear"],
    ["combo needs the word", { title: "harbor", user: "creator-02" }, "clear"],
    [
      "combo beats a title word",
      { title: "orbit granite", user: "creator-02" },
      'blocked: creator-02 + "orbit"',
    ],
    ["title word", { title: "Granite steps", user: "creator-09" }, 'blocked: title: "granite"'],
    ["title-only word ignores usernames", { title: "x", user: "granite" }, "clear"],
    [
      "word in username when scoped",
      { title: "x", user: "pebble" },
      'blocked: user match: "pebble"',
    ],
    [
      "title match wins over username match",
      { title: "pebble", user: "pebble" },
      'blocked: title: "pebble"',
    ],
    [
      "highlight title word",
      { title: "Lantern night", user: "creator-09" },
      'highlight: "lantern"',
    ],
    [
      "highlight word in username",
      { title: "x", user: "willow" },
      'highlight: user match: "willow"',
    ],
    ["highlight creator", { title: "x", user: "creator-05" }, "highlight: @creator-05"],
    [
      "title highlight beats creator highlight",
      { title: "lantern", user: "creator-05" },
      'highlight: "lantern"',
    ],
    [
      "blocks win over highlights",
      { title: "lantern granite", user: "creator-05" },
      'blocked: title: "granite"',
    ],
    ["mobile feed album without a user", { title: "Orbit lantern" }, 'highlight: "lantern"'],
  ])("%s", (_name, facts, expected) => {
    expect(verdict(facts)).toBe(expected);
  });

  it("does nothing when filtering is off", () => {
    expect(
      verdict({ user: "creator-01", hasVideos: false }, { enabled: false, videosOnly: true }),
    ).toBe("clear");
  });

  it("keeps photo-only albums when videos-only is off", () => {
    expect(
      verdict({ title: "meadow", hasVideos: false }, { enabled: true, videosOnly: false }),
    ).toBe("clear");
  });

  it("reports the matching rule so the UI can remove it", () => {
    const result = classifyAlbum({ title: "granite", user: "", hasVideos: true }, matcher, on);
    expect(result.state === "blocked" && result.rule?.id).toBe("block:word:title:granite");
  });
});

describe("album and tag rules", () => {
  const extra = [
    { kind: "block", on: "album", albumId: "Ab1", title: "Album 001" },
    { kind: "block", on: "tag", tag: "harbor" },
    { kind: "highlight", on: "word", word: "lantern", scope: "title" },
  ] satisfies RuleInput[];
  const compiled = compileRules(extra.map((input) => createRule(input, 0) as Rule));
  const labelOf = (facts: Partial<AlbumFacts>) => {
    const result = classifyAlbum({ title: "", user: "", hasVideos: true, ...facts }, compiled, on);
    return result.state === "clear" ? "clear" : `${result.state}: ${result.label}`;
  };

  it.each([
    ["the album itself", { id: "Ab1", title: "lantern" }, "blocked: this album"],
    ["an id that differs only in case", { id: "ab1" }, "clear"],
    ["a known tag", { id: "x", title: "lantern", tags: ["harbor"] }, "blocked: tag: #harbor"],
    ["a tag that only contains the word", { id: "x", tags: ["harbor lights"] }, "clear"],
    ["an album whose tags are unknown", { id: "x", title: "harbor" }, "clear"],
  ])("%s", (_name, facts, expected) => {
    expect(labelOf(facts)).toBe(expected);
  });
});

describe("countMatches", () => {
  it("counts what one rule covers, photo-only albums included", () => {
    const rule = createRule({ kind: "block", on: "word", word: "orbit", scope: "title" }, 0);
    const titles = ["orbit run", "Orbit", "orbits", "meadow"];
    const albums = titles.map((title) => ({ title, user: "", hasVideos: false }));
    expect(countMatches(rule as Rule, albums)).toBe(2);
  });
});
