/**
 * Dev builds only: neutral stand-ins for Erome media and text, so a screenshot from an agent
 * or a demo never shows real content. Every caller sits behind `__DEV__`, so release builds
 * contain none of this module.
 */

import { hashText } from "../domain/hash";
import type { Rule } from "../domain/rules";
import type { DevState } from "../domain/schema";
import { MOCK_HOST } from "./mock-erome";

/** `mock/clips/` bundled as `dev/clips/`: portrait and landscape both, as on Erome. */
export const CENSOR_CLIP_COUNT = 5;
const SHAPE_COUNT = 3;

export type CensorKind = "album" | "creator" | "word" | "collection";

/** Censoring is on unless the dev toggle was switched off. */
export function isCensored(dev: DevState | undefined): boolean {
  return dev?.censored ?? true;
}

function shapeMarkup(shape: number): string {
  if (shape === 0) return '<circle cx="135" cy="200" r="70" fill="#6b7280"/>';
  if (shape === 1) return '<rect x="70" y="135" width="130" height="130" fill="#6b7280"/>';
  return '<polygon points="135,120 215,270 55,270" fill="#6b7280"/>';
}

/** Grey geometric placeholder, stable for a seed such as an album id. */
export function censoredImage(seed: string): string {
  const hash = hashText(seed);
  const number = String(hash % 1000).padStart(3, "0");
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="270" height="480" viewBox="0 0 270 480">' +
    '<rect width="270" height="480" fill="#374151"/>' +
    shapeMarkup(hash % SHAPE_COUNT) +
    `<text x="135" y="380" font-family="sans-serif" font-size="40" fill="#d1d5db" text-anchor="middle">${number}</text>` +
    "</svg>";
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/** Path of one of the bundled neutral clips, stable for a seed. */
export function censoredClipPath(seed: string): string {
  return `dev/clips/clip-${(hashText(seed) % CENSOR_CLIP_COUNT) + 1}.mp4`;
}

/** What the reel plays for a clip. The mock serves the neutral clips itself, so they pass. */
export function censoredClip(seed: string, url: string): string {
  if (new URL(url).hostname === MOCK_HOST) return url;
  return browser.runtime.getURL(censoredClipPath(seed));
}

/** Synthetic label such as "Album 014" or "creator-03", stable for a seed. */
export function censoredLabel(kind: CensorKind, seed: string): string {
  const hash = hashText(seed);
  if (kind === "album") return `Album ${String(hash % 1000).padStart(3, "0")}`;
  return `${kind}-${String(hash % 100).padStart(2, "0")}`;
}

const FILLER = ["lorem", "ipsum", "dolor", "sit", "amet", "consectetur", "adipiscing", "elit"];

/** Filler with as many words on each line as the comment had, so that it wraps much alike. */
export function censoredComment(text: string): string {
  let at = 0;
  return text
    .split("\n")
    .map((line) => line.replace(/\S+/g, () => FILLER[at++ % FILLER.length] as string))
    .join("\n");
}

/** The rule with synthetic labels in place of the user's text; its id stays. */
export function censoredRule(rule: Rule): Rule {
  switch (rule.on) {
    case "user":
      return { ...rule, user: censoredLabel("creator", rule.user) };
    case "word":
      return { ...rule, word: censoredLabel("word", rule.word) };
    case "userWord":
      return {
        ...rule,
        user: censoredLabel("creator", rule.user),
        word: censoredLabel("word", rule.word),
      };
    case "tag":
      return { ...rule, tag: censoredLabel("word", rule.tag) };
    case "album":
      return { ...rule, title: censoredLabel("album", rule.albumId) };
  }
}
