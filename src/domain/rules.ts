/** Rule model, text normalisation and keyword matching; creator and word rules match as in v0.8.0. */

export type RuleKind = "block" | "highlight";
export type WordScope = "title" | "titleAndUser";

export type UserRule = { id: string; kind: RuleKind; on: "user"; user: string; createdAt: number };
export type WordRule = {
  id: string;
  kind: RuleKind;
  on: "word";
  word: string;
  scope: WordScope;
  createdAt: number;
};
export type UserWordRule = {
  id: string;
  kind: "block";
  on: "userWord";
  user: string;
  word: string;
  createdAt: number;
};
/** Matches only albums whose tags are known: Erome's grid cards carry none. */
export type TagRule = { id: string; kind: "block"; on: "tag"; tag: string; createdAt: number };
/** Hides one album. `title` is what its card showed, so the rule can be named in a list. */
export type AlbumRule = {
  id: string;
  kind: "block";
  on: "album";
  albumId: string;
  title: string;
  createdAt: number;
};
export type Rule = UserRule | WordRule | UserWordRule | TagRule | AlbumRule;

export type RuleInput =
  | { kind: RuleKind; on: "user"; user: string }
  | { kind: RuleKind; on: "word"; word: string; scope: WordScope }
  | { kind: "block"; on: "userWord"; user: string; word: string }
  | { kind: "block"; on: "tag"; tag: string }
  | { kind: "block"; on: "album"; albumId: string; title: string };

/** Lower-case, collapse whitespace and trim, exactly as v0.8.0 stored every keyword. */
export function normalizeText(value: unknown): string {
  return String(value ?? "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** A tag as rules and the tag cache compare it: normalised, without Erome's leading `#`. */
export function normalizeTag(value: string): string {
  return normalizeText(value.replace(/^[\s#]+/, ""));
}

/** Builds a rule with normalised text, or null when a required part is empty. */
export function createRule(input: RuleInput, createdAt: number): Rule | null {
  if (input.on === "tag") {
    const tag = normalizeTag(input.tag);
    return tag ? { ...input, tag, id: `block:tag:${tag}`, createdAt } : null;
  }
  if (input.on === "album") {
    const { albumId } = input;
    const title = input.title.replace(/\s+/g, " ").trim();
    return albumId ? { ...input, title, id: `block:album:${albumId}`, createdAt } : null;
  }
  if (input.on === "user") {
    const user = normalizeText(input.user);
    return user ? { ...input, user, id: `${input.kind}:user:${user}`, createdAt } : null;
  }
  if (input.on === "word") {
    const word = normalizeText(input.word);
    if (!word) return null;
    return { ...input, word, id: `${input.kind}:word:${input.scope}:${word}`, createdAt };
  }
  const user = normalizeText(input.user);
  const word = normalizeText(input.word);
  if (!user || !word) return null;
  return { ...input, user, word, id: `block:userWord:${user}|${word}`, createdAt };
}

/** Parses v0.8.0's combo shapes: a `user|word` string or a `{ user, keyword }` object. */
export function parseUserWord(value: unknown): { user: string; word: string } | null {
  if (value && typeof value === "object") {
    const record = value as { user?: unknown; keyword?: unknown };
    const user = normalizeText(record.user);
    const word = normalizeText(record.keyword);
    return user && word ? { user, word } : null;
  }
  const raw = String(value ?? "");
  const separator = raw.indexOf("|");
  if (separator === -1) return null;
  const user = normalizeText(raw.slice(0, separator));
  const word = normalizeText(raw.slice(separator + 1));
  return user && word ? { user, word } : null;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Compiles a keyword matcher. A word boundary is required only on a side where the keyword
 * itself ends in a letter or number, so emoji keywords still match when jammed against text.
 */
export function compileKeyword(keyword: string): RegExp {
  let pattern = "";
  if (/^[\p{L}\p{N}]/u.test(keyword)) pattern += "(?:^|[^\\p{L}\\p{N}])";
  pattern += escapeRegex(keyword);
  if (/[\p{L}\p{N}]$/u.test(keyword)) pattern += "(?=$|[^\\p{L}\\p{N}])";
  return new RegExp(pattern, "u");
}

/** True when normalised `text` contains `keyword` under the boundary rule above. */
export function keywordMatches(text: string, keyword: string): boolean {
  if (!text || !keyword) return false;
  return compileKeyword(keyword).test(text);
}

/** Human label for a rule, shared by the admin list and reason chips. */
export function describeRule(rule: Rule): string {
  switch (rule.on) {
    case "user":
      return `@${rule.user}`;
    case "word":
      return `"${rule.word}"`;
    case "userWord":
      return `@${rule.user} + "${rule.word}"`;
    case "tag":
      return `#${rule.tag}`;
    case "album":
      return rule.title || "Untitled album";
  }
}

/** Two rules do the same thing when their ids agree; a word's scope does not count. */
function targetOf(rule: Rule): string {
  return rule.on === "word" ? `${rule.kind}:word:${rule.word}` : rule.id;
}

/** The rules of this kind on exactly this target. A word has two when both scopes were added. */
export function findRules(rules: readonly Rule[], input: RuleInput): Rule[] {
  const wanted = createRule(input, 0);
  if (!wanted) return [];
  const target = targetOf(wanted);
  return rules.filter((rule) => targetOf(rule) === target);
}
