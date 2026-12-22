/** Decides whether an album card is blocked, highlighted or clear, in v0.8.0's order. */

import { compileKeyword, describeRule, normalizeText } from "./rules";
import type { Rule, RuleKind, UserWordRule, WordRule } from "./rules";

/** `tags` are normalised, and missing when nothing has shown them: grid cards never do. */
export type AlbumFacts = {
  id?: string;
  title: string;
  user: string;
  hasVideos: boolean;
  tags?: readonly string[];
};
export type ClassifySettings = { enabled: boolean; videosOnly: boolean };

export type Verdict =
  | { state: "clear" }
  | { state: "blocked"; rule: Rule | null; label: string }
  | { state: "highlight"; rule: Rule; label: string };

type CompiledWord = { rule: WordRule; pattern: RegExp };

export type Matcher = {
  users: Record<RuleKind, Map<string, Rule>>;
  words: Record<RuleKind, CompiledWord[]>;
  combos: Map<string, { rule: UserWordRule; pattern: RegExp }[]>;
  albums: Map<string, Rule>;
  tags: Map<string, Rule>;
};

/** Compiles rules once so classification never builds a RegExp per card. */
export function compileRules(rules: readonly Rule[]): Matcher {
  const matcher: Matcher = {
    users: { block: new Map(), highlight: new Map() },
    words: { block: [], highlight: [] },
    combos: new Map(),
    albums: new Map(),
    tags: new Map(),
  };
  for (const rule of rules) {
    if (rule.on === "user") {
      if (!matcher.users[rule.kind].has(rule.user)) matcher.users[rule.kind].set(rule.user, rule);
    } else if (rule.on === "word") {
      matcher.words[rule.kind].push({ rule, pattern: compileKeyword(rule.word) });
    } else if (rule.on === "album") {
      matcher.albums.set(rule.albumId, rule);
    } else if (rule.on === "tag") {
      matcher.tags.set(rule.tag, rule);
    } else {
      const list = matcher.combos.get(rule.user) ?? [];
      list.push({ rule, pattern: compileKeyword(rule.word) });
      matcher.combos.set(rule.user, list);
    }
  }
  return matcher;
}

function findWord(words: CompiledWord[], text: string, userScopeOnly: boolean): WordRule | null {
  if (!text) return null;
  for (const { rule, pattern } of words) {
    if (userScopeOnly && rule.scope !== "titleAndUser") continue;
    if (pattern.test(text)) return rule;
  }
  return null;
}

function findExactBlock({ id, tags = [] }: AlbumFacts, matcher: Matcher): Rule | undefined {
  const album = id === undefined ? undefined : matcher.albums.get(id);
  if (album) return album;
  const tag = tags.find((entry) => matcher.tags.has(entry));
  return tag === undefined ? undefined : matcher.tags.get(tag);
}

/**
 * Applies v0.8.0 precedence, then the rules v0.8.0 did not have. Block reasons: not a video,
 * user, user + word, title word, a word found in the username, this album, a known tag.
 * Highlights apply only to unblocked albums: title word, word in the username, then user.
 */
export function classifyAlbum(
  facts: AlbumFacts,
  matcher: Matcher,
  settings: ClassifySettings,
): Verdict {
  if (!settings.enabled) return { state: "clear" };
  if (settings.videosOnly && !facts.hasVideos) {
    return { state: "blocked", rule: null, label: "not a video" };
  }
  const title = normalizeText(facts.title);
  const user = normalizeText(facts.user);

  const blockedUser = user ? matcher.users.block.get(user) : undefined;
  if (blockedUser) return { state: "blocked", rule: blockedUser, label: `user: ${user}` };

  const combo = user && title ? matcher.combos.get(user)?.find((c) => c.pattern.test(title)) : null;
  if (combo) {
    const label = `${combo.rule.user} + "${combo.rule.word}"`;
    return { state: "blocked", rule: combo.rule, label };
  }

  const titleBlock = findWord(matcher.words.block, title, false);
  if (titleBlock)
    return { state: "blocked", rule: titleBlock, label: `title: "${titleBlock.word}"` };

  const userBlock = findWord(matcher.words.block, user, true);
  if (userBlock) {
    return { state: "blocked", rule: userBlock, label: `user match: "${userBlock.word}"` };
  }

  const exact = findExactBlock(facts, matcher);
  if (exact) {
    const label = exact.on === "album" ? "this album" : `tag: ${describeRule(exact)}`;
    return { state: "blocked", rule: exact, label };
  }

  const titleHighlight = findWord(matcher.words.highlight, title, false);
  if (titleHighlight) {
    return { state: "highlight", rule: titleHighlight, label: `"${titleHighlight.word}"` };
  }
  const userHighlight = findWord(matcher.words.highlight, user, true);
  if (userHighlight) {
    return {
      state: "highlight",
      rule: userHighlight,
      label: `user match: "${userHighlight.word}"`,
    };
  }
  const highlightedUser = user ? matcher.users.highlight.get(user) : undefined;
  if (highlightedUser) return { state: "highlight", rule: highlightedUser, label: `@${user}` };

  return { state: "clear" };
}

/** How many of these albums the rule matches on its own, whatever the other rules do. */
export function countMatches(rule: Rule, albums: readonly AlbumFacts[]): number {
  const matcher = compileRules([rule]);
  const settings = { enabled: true, videosOnly: false };
  return albums.filter((album) => classifyAlbum(album, matcher, settings).state !== "clear").length;
}
