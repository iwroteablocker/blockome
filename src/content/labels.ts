/** Every title, name, word and picture the shell draws goes through here, so dev builds can censor it. */

import {
  censoredClip,
  censoredComment,
  censoredImage,
  censoredLabel,
  censoredRule,
  isCensored,
} from "../dev/censor";
import { devOf } from "../domain/ops";
import type { StorageState } from "../domain/ops";
import { describeRule } from "../domain/rules";
import type { Rule } from "../domain/rules";

export type Labels = {
  title(albumId: string, title: string): string;
  creator(name: string): string;
  word(word: string): string;
  comment(text: string): string;
  collection(name: string): string;
  rule(rule: Rule): string;
  /** `seed` names the picture in censored builds; `url` is the real one, if the page had one. */
  image(seed: string, url: string | null): string;
  clip(seed: string, url: string): string;
};

/** A 1x1 transparent picture: the frame's own colour shows through. */
const NO_IMAGE = "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==";

const plain: Labels = {
  title: (_albumId, title) => title || "Untitled album",
  creator: (name) => name,
  word: (word) => word,
  comment: (text) => text,
  collection: (name) => name,
  rule: describeRule,
  image: (_seed, url) => url ?? NO_IMAGE,
  clip: (_seed, url) => url,
};

/** What to draw for the current storage: the real thing, or in dev builds neutral stand-ins. */
export function labelsFor(state: StorageState): Labels {
  if (__DEV__ && isCensored(devOf(state))) {
    return {
      title: (albumId) => censoredLabel("album", albumId),
      creator: (name) => (name ? censoredLabel("creator", name.toLowerCase()) : ""),
      word: (word) => censoredLabel("word", word),
      comment: censoredComment,
      collection: (name) => censoredLabel("collection", name),
      rule: (rule) => describeRule(censoredRule(rule)),
      image: (seed) => censoredImage(seed),
      clip: censoredClip,
    };
  }
  return plain;
}
