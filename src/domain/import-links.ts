/** Import: Erome links from pasted text or loaded tabs, deduped and counted, as one queue op. */

import { findEromeLinks } from "../erome/links";
import type { EromeLink } from "../erome/links";
import type { Op } from "./ops";
import { profileKey } from "./queue";
import type { Placement, QueueOp } from "./queue";

/**
 * Links in first-seen order. A source is one non-blank pasted line or one scanned tab;
 * `ignoredLines` counts sources without an album or profile link, `skippedDuplicates` the
 * links seen before. A link repeated within one source counts once.
 */
export type ParsedLinks = {
  albums: string[];
  profiles: string[];
  skippedDuplicates: number;
  ignoredLines: number;
};

export type ImportCounts = {
  addedAlbums: number;
  addedProfiles: number;
  skippedDuplicates: number;
  ignoredLines: number;
};

/** What makes two links the same: an album's id, or a profile's lower-cased name. */
export function linkKey(link: EromeLink): string {
  return link.kind === "album" ? `a/${link.id}` : `p/${profileKey(link.name)}`;
}

/** Dedupes the links of each source, albums by id and profiles by lower-cased name. */
export function collectLinks(sources: readonly (readonly EromeLink[])[]): ParsedLinks {
  const albums = new Set<string>();
  const profiles = new Map<string, string>();
  let skippedDuplicates = 0;
  let ignoredLines = 0;
  for (const links of sources) {
    if (links.length === 0) ignoredLines += 1;
    const inSource = new Set<string>();
    for (const link of links) {
      const key = linkKey(link);
      if (inSource.has(key)) continue;
      inSource.add(key);
      if (link.kind === "album" ? albums.has(link.id) : profiles.has(profileKey(link.name))) {
        skippedDuplicates += 1;
      } else if (link.kind === "album") {
        albums.add(link.id);
      } else {
        profiles.set(profileKey(link.name), link.name);
      }
    }
  }
  return { albums: [...albums], profiles: [...profiles.values()], skippedDuplicates, ignoredLines };
}

/** Parses any text, such as the links the browser's tab tray shares, one line per source. */
export function parseLinks(text: string): ParsedLinks {
  const lines = text.split(/\r?\n/).filter((line) => line.trim() !== "");
  return collectLinks(lines.map(findEromeLinks));
}

/** The single queueAdd op that imports the links, so one Undo takes the whole import back. */
export function importOp(parsed: ParsedLinks, placement: Placement): QueueOp {
  return {
    type: "queueAdd",
    albums: parsed.albums.map((id) => ({ id })),
    profiles: parsed.profiles,
    placement,
  };
}

/** Counts for an import from the inverse of its op: links already queued count as duplicates. */
export function importCounts(parsed: ParsedLinks, inverse: Op | null): ImportCounts {
  const added = inverse?.type === "queueRemove" ? inverse : { albums: [], profiles: [] };
  const alreadyQueued =
    parsed.albums.length - added.albums.length + parsed.profiles.length - added.profiles.length;
  return {
    addedAlbums: added.albums.length,
    addedProfiles: added.profiles.length,
    skippedDuplicates: parsed.skippedDuplicates + alreadyQueued,
    ignoredLines: parsed.ignoredLines,
  };
}
