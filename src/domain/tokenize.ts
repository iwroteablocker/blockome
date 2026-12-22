/** Splits an album title into rule suggestions, ported from v0.8.0. */

import { normalizeText } from "./rules";

const TOKEN_PATTERN =
  /[\p{L}\p{N}][\p{L}\p{N}'’-]*|\p{Extended_Pictographic}(?:\p{Extended_Pictographic}|\u200d|\ufe0f)*/gu;

/**
 * Returns unique normalised tokens in title order. Words shorter than two characters are
 * dropped; adjacent emoji (with joiners and variation selectors) stay one token, because a
 * useful emoji keyword is often a single character.
 */
export function tokenizeTitle(value: string): string[] {
  const seen = new Set<string>();
  const tokens: string[] = [];
  for (const match of value.match(TOKEN_PATTERN) ?? []) {
    const token = normalizeText(match);
    if (!token || seen.has(token)) continue;
    const isEmoji = /^\p{Extended_Pictographic}/u.test(token);
    if (!isEmoji && token.length < 2) continue;
    seen.add(token);
    tokens.push(token);
  }
  return tokens;
}
