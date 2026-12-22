import { describe, expect, it } from "vitest";
import { tokenizeTitle } from "./tokenize";

describe("tokenizeTitle (v0.8.0 goldens)", () => {
  it.each([
    ["plain words in order", "Sunrise over the Harbor", ["sunrise", "over", "the", "harbor"]],
    ["duplicates collapse", "Orbit orbit ORBIT", ["orbit"]],
    ["single letters are dropped", "a b meadow c", ["meadow"]],
    ["digits count as words", "Album 014 x 7", ["album", "014"]],
    [
      "apostrophes and hyphens stay inside a word",
      "Willow's lantern-lit path",
      ["willow's", "lantern-lit", "path"],
    ],
    ["curly apostrophe stays inside a word", "willow’s", ["willow’s"]],
    ["adjacent emoji form one token", "🌊🔥 harbor", ["🌊🔥", "harbor"]],
    ["spaced emoji are separate tokens", "🌊 🔥", ["🌊", "🔥"]],
    ["a single emoji is kept", "🌊", ["🌊"]],
    ["zero-width joiner sequences stay whole", "👩‍🚀 orbit", ["👩‍🚀", "orbit"]],
    ["variation selector stays attached", "❤️ meadow", ["❤️", "meadow"]],
    ["emoji jammed against a word", "harbor🌊", ["harbor", "🌊"]],
    ["punctuation is ignored", "!!! ... ???", []],
    ["empty title", "", []],
  ])("%s", (_name, title, expected) => {
    expect(tokenizeTitle(title)).toEqual(expected);
  });
});
