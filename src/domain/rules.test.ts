import { describe, expect, it } from "vitest";
import { createRule, describeRule, keywordMatches, normalizeText, parseUserWord } from "./rules";

describe("keywordMatches (v0.8.0 boundary semantics)", () => {
  it.each([
    ["whole word", "a lantern glow", "lantern", true],
    ["word inside a longer word", "lanterns", "lantern", false],
    ["word as a prefix", "lanternfish", "lantern", false],
    ["start of text", "lantern at dusk", "lantern", true],
    ["end of text", "the lantern", "lantern", true],
    ["punctuation boundary", "(lantern)!", "lantern", true],
    ["hyphen counts as a boundary", "lantern-lit", "lantern", true],
    ["digits are word characters", "orbit2", "orbit", false],
    ["multi-word phrase", "a quiet meadow walk", "meadow walk", true],
    ["phrase split differently", "a quiet meadowwalk", "meadow walk", false],
    ["unicode letters are word characters", "élan", "lan", false],
    ["accented keyword", "un élan vif", "élan", true],
    ["emoji jammed against letters", "sunrise🌊harbor", "🌊", true],
    ["emoji keyword with trailing word side", "x🌊harbor y", "🌊harbor", true],
    ["emoji keyword, word side needs a boundary", "x🌊harbors", "🌊harbor", false],
    ["regex characters are literal", "price (a+b)", "(a+b)", true],
    ["regex characters do not act as patterns", "aab", "a+b", false],
    ["empty keyword never matches", "anything", "", false],
    ["empty text never matches", "", "word", false],
  ])("%s", (_name, text, keyword, expected) => {
    expect(keywordMatches(text, keyword)).toBe(expected);
  });
});

describe("normalizeText", () => {
  it("lower-cases, collapses whitespace and trims", () => {
    expect(normalizeText("  Harbor \t\n  LIGHTS  ")).toBe("harbor lights");
  });

  it("treats null and undefined as empty", () => {
    expect(normalizeText(undefined)).toBe("");
    expect(normalizeText(null)).toBe("");
  });
});

describe("parseUserWord", () => {
  it.each([
    ["string combo", "Creator-03|Lantern", { user: "creator-03", word: "lantern" }],
    ["first separator splits", "creator-03|a|b", { user: "creator-03", word: "a|b" }],
    [
      "object combo",
      { user: " Creator-04 ", keyword: "Orbit" },
      { user: "creator-04", word: "orbit" },
    ],
    ["missing separator", "creator-03 lantern", null],
    ["empty user", "|lantern", null],
    ["empty word", "creator-03|  ", null],
    ["object missing keyword", { user: "creator-03" }, null],
  ])("%s", (_name, input, expected) => {
    expect(parseUserWord(input)).toEqual(expected);
  });
});

describe("createRule", () => {
  it("derives a stable id from the normalised rule", () => {
    expect(createRule({ kind: "block", on: "user", user: " Creator-03 " }, 5)).toEqual({
      id: "block:user:creator-03",
      kind: "block",
      on: "user",
      user: "creator-03",
      createdAt: 5,
    });
    expect(
      createRule({ kind: "highlight", on: "word", word: "Lantern", scope: "title" }, 5)?.id,
    ).toBe("highlight:word:title:lantern");
    expect(
      createRule({ kind: "block", on: "userWord", user: "Creator-03", word: "Orbit" }, 5)?.id,
    ).toBe("block:userWord:creator-03|orbit");
  });

  it("normalises tags without their #, and keeps an album id's case", () => {
    const tag = createRule({ kind: "block", on: "tag", tag: " #Night  Walk" }, 5);
    expect(tag).toMatchObject({ id: "block:tag:night walk", tag: "night walk" });
    const input = { kind: "block", on: "album", albumId: "Ab12", title: " Album  001 " } as const;
    const album = createRule(input, 5);
    expect(album).toMatchObject({ id: "block:album:Ab12", albumId: "Ab12", title: "Album 001" });
    expect([tag, album].map((rule) => rule && describeRule(rule))).toEqual([
      "#night walk",
      "Album 001",
    ]);
  });

  it("rejects empty parts", () => {
    expect(createRule({ kind: "block", on: "tag", tag: "#" }, 1)).toBeNull();
    expect(createRule({ kind: "block", on: "album", albumId: "", title: "x" }, 1)).toBeNull();
    expect(createRule({ kind: "block", on: "user", user: "  " }, 1)).toBeNull();
    expect(
      createRule({ kind: "block", on: "userWord", user: "creator-03", word: "" }, 1),
    ).toBeNull();
  });
});
