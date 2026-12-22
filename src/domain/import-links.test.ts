import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { importCounts, importOp, parseLinks } from "./import-links";
import type { ParsedLinks } from "./import-links";
import { applyOp } from "./ops";
import { KEYS } from "./schema";

/** 150 link lines in the shapes a "Share all tabs" paste or a note holds, blank lines between. */
const SHARE_ALL_TABS = readFileSync(
  new URL("./testdata/share-all-tabs.txt", import.meta.url),
  "utf8",
);

const parsed = (albums: string[], profiles: string[], skippedDuplicates = 0, ignoredLines = 0) =>
  ({ albums, profiles, skippedDuplicates, ignoredLines }) satisfies ParsedLinks;

describe("parseLinks on a 150-link paste", () => {
  const result = parseLinks(SHARE_ALL_TABS);

  it("counts 90 albums, 25 profiles, 15 duplicates and 20 ignored lines", () => {
    expect(SHARE_ALL_TABS.split("\n").filter((line) => line.trim())).toHaveLength(150);
    expect({ ...result, albums: result.albums.length, profiles: result.profiles.length }).toEqual({
      albums: 90,
      profiles: 25,
      skippedDuplicates: 15,
      ignoredLines: 20,
    });
  });

  it("keeps first-seen order and the case a profile was first written in", () => {
    expect(result.albums.slice(0, 3)).toEqual(["mk000001", "mk000002", "mk000003"]);
    expect(result.albums.at(-1)).toBe("mk000090");
    expect(result.profiles.slice(0, 3)).toEqual(["creator-01", "creator-02", "creator-03"]);
    expect(result.profiles).not.toContain("Creator-03");
  });
});

describe("parseLinks edge cases", () => {
  it.each([
    ["empty text", "", parsed([], [])],
    ["blank lines only", "\n  \n\t\n", parsed([], [])],
    [
      "several links on one whitespace-separated line",
      "https://www.erome.com/a/mk000001\thttps://www.erome.com/a/mk000002 erome.com/creator-03",
      parsed(["mk000001", "mk000002"], ["creator-03"]),
    ],
    [
      "a markdown link whose text is the same URL counts once",
      "[https://www.erome.com/a/mk000001](https://www.erome.com/a/mk000001)",
      parsed(["mk000001"], []),
    ],
    [
      "CRLF lines and a repeat on a later line",
      "https://www.erome.com/a/mk000001\r\nhttps://erome.com/a/mk000001\r\n",
      parsed(["mk000001"], [], 1),
    ],
    [
      "brackets, quotes and trailing punctuation around a URL",
      '(see https://www.erome.com/creator-03). "www.erome.com/a/mk000004", **erome.com/a/mk000005**!',
      parsed(["mk000004", "mk000005"], ["creator-03"]),
    ],
    [
      "album ids keep their case; hosts and schemes do not matter",
      "HTTPS://WWW.EROME.COM/a/AbC123\nhttp://erome.com/a/abc123",
      parsed(["AbC123", "abc123"], []),
    ],
    [
      "profiles dedupe by lower-cased name",
      "https://www.erome.com/Creator-03?t=posts\nhttps://www.erome.com/creator-03/",
      parsed([], ["Creator-03"], 1),
    ],
    [
      "site pages, lookalike hosts and deeper paths are ignored",
      [
        "https://www.erome.com/Explore",
        "https://www.erome.com/search?q=orbit",
        "https://www.erome.com/collections",
        "https://www.erome.com/c/c101/add-album",
        "https://fakeerome.com/a/mk000001",
        "https://cdn.erome.com/a/mk000001",
        "https://www.erome.com/creator-03/followers",
        "https://www.erome.com/a/mk000001/extra",
        "Album 014 lantern",
      ].join("\n"),
      parsed([], [], 0, 9),
    ],
  ])("%s", (_name, text, expected) => {
    expect(parseLinks(text)).toEqual(expected);
  });
});

describe("importCounts", () => {
  it("counts links already queued as duplicates, using the op's inverse", () => {
    const links = parsed(["mk000001", "mk000002"], ["creator-03", "creator-04"], 2, 1);
    const queued = { [KEYS.queue]: { albums: [{ id: "mk000001", at: 1 }], profiles: [] } };
    const { inverse } = applyOp(queued, importOp(links, "end"), 5);
    expect(importCounts(links, inverse)).toEqual({
      addedAlbums: 1,
      addedProfiles: 2,
      skippedDuplicates: 3,
      ignoredLines: 1,
    });
  });

  it("counts everything as a duplicate when nothing was added", () => {
    expect(importCounts(parsed(["mk000001"], ["creator-03"]), null)).toEqual({
      addedAlbums: 0,
      addedProfiles: 0,
      skippedDuplicates: 2,
      ignoredLines: 0,
    });
  });
});
