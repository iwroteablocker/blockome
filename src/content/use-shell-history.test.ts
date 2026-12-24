import { describe, expect, it } from "vitest";
import { wayOut } from "./use-shell-history";

const LIST = "https://www.erome.com/creator-04";
const EXPLORE = "https://www.erome.com/explore";
const below = { length: 3, referrer: LIST, list: LIST, explore: EXPLORE };

describe("leaving the reel", () => {
  it.each([
    ["back over the album pushed on a list", 1, false, { referrer: "" }, { back: 1 }],
    ["back over that and its spare sheet entry", 2, true, { referrer: "" }, { back: 2 }],
    ["back from an album's own page to the page that named it", 0, false, {}, { back: 1 }],
    ["back over a sheet entry on such a page too", 1, true, {}, { back: 2 }],
    ["on to the tab's last list where the browser names none", 1, true, { referrer: "" }, LIST],
    ["on to that list where nothing lies under the album", 0, false, { length: 1 }, LIST],
    ["to Explore in a tab that showed no list", 0, false, { referrer: "", list: null }, EXPLORE],
    [
      "never to an address that is not Erome's",
      0,
      false,
      { referrer: "", list: "https://example.invalid/" },
      EXPLORE,
    ],
  ])("goes %s", (_name, depth, isSheet, seen, way) => {
    expect(wayOut({ depth, isSheet }, { ...below, ...seen })).toEqual(
      typeof way === "string" ? { to: way } : way,
    );
  });
});
