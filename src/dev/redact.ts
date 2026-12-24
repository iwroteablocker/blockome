/**
 * Dev builds only: decides what a capture may print. A word is printed only when it is the same
 * for every visitor: built in, or found in one of Erome's static stylesheets or scripts. Anything
 * else becomes a shape such as `<8 letters+digits>`.
 */

import { PRIVATE_TEXT } from "../erome/private-content";
import { builtinWords } from "./words";

/** Punctuation that joins words in class names, ids, field names and file names. */
const SEPARATORS = /([-_:.#[\]]+)/;
const WORD = /[\p{L}\p{N}]+/gu;
/** Shorter words and words with digits in static files are mostly minified noise. */
const LEARNABLE = /^[A-Za-z]{3,32}$/;
const STATIC_FILE = /\.(css|js)$/;
const NO_ADDRESS = /^(javascript|mailto|tel|data|blob):/i;

export type Redactor = {
  /** Takes in the words of one of Erome's static files. */
  learn(source: string): void;
  /** Marks words that name someone or something: static files never make them printable. */
  forbid(text: string): void;
  /** Redacts word by word, keeping the punctuation between them. */
  words(value: string): string;
  /** A path part: printed whole or not at all. */
  segment(value: string): string;
  /** The shape of an address: path parts redacted, query values dropped. */
  link(value: string, pageUrl: string): string;
};

export function shapeOf(value: string): string {
  let kind = "chars";
  if (/^\p{N}+$/u.test(value)) kind = "digits";
  else if (/^\p{L}+$/u.test(value)) kind = "letters";
  else if (/^[\p{L}\p{N}]+$/u.test(value)) kind = "letters+digits";
  return `<${[...value].length} ${kind}>`;
}

/** Firefox hands content scripts URLSearchParams whose iterators do not iterate; forEach works. */
function queryOf(url: URL): [key: string, value: string][] {
  const query: [string, string][] = [];
  url.searchParams.forEach((value, key) => query.push([key, value]));
  return query;
}

export function createRedactor(): Redactor {
  const builtin = builtinWords();
  const learnt = new Set<string>();
  const forbidden = new Set<string>();
  const isPrintable = (word: string) =>
    builtin.has(word) || (learnt.has(word) && !forbidden.has(word.toLowerCase()));

  /** Odd parts of the split are the separators themselves. */
  const words = (value: string) =>
    value
      .split(SEPARATORS)
      .map((part, at) => (at % 2 || part === "" || isPrintable(part) ? part : shapeOf(part)))
      .join("");
  const segment = (value: string) => (words(value) === value ? value : shapeOf(value));

  return {
    words,
    segment,
    learn(source) {
      for (const [word] of source.matchAll(WORD)) if (LEARNABLE.test(word)) learnt.add(word);
    },
    forbid(text) {
      for (const [word] of text.matchAll(WORD)) forbidden.add(word.toLowerCase());
    },
    link(value, pageUrl) {
      if (value.startsWith("#")) return `#${words(value.slice(1))}`;
      const scheme = NO_ADDRESS.exec(value)?.[0];
      if (scheme) return scheme.toLowerCase();
      if (!URL.canParse(value, pageUrl)) return "?";
      const url = new URL(value, pageUrl);
      if (url.origin !== new URL(pageUrl).origin) return "[external]";
      const path = url.pathname
        .split("/")
        .map((part) => (part === "" ? part : segment(part)))
        .join("/");
      const query = queryOf(url)
        .map(([key]) => `${words(key)}=*`)
        .join("&");
      return query ? `${path}?${query}` : path;
    },
  };
}

/**
 * Forbids what a page says about people and albums: its title, the names and titles Erome prints,
 * and the words of addresses that name a profile or a search.
 */
export function forbidPrivate(redactor: Redactor, page: Document, pageUrl: string): void {
  redactor.forbid(page.title);
  for (const element of page.querySelectorAll(PRIVATE_TEXT)) {
    redactor.forbid(element.textContent ?? "");
  }
  const links = [...page.querySelectorAll("a[href]")].map(
    (link) => link.getAttribute("href") ?? "",
  );
  for (const href of [pageUrl, ...links]) {
    if (!URL.canParse(href, pageUrl)) continue;
    const url = new URL(href, pageUrl);
    const parts = url.pathname.split("/").filter(Boolean);
    if (parts.length === 1) redactor.forbid(parts[0] ?? "");
    for (const [, value] of queryOf(url)) redactor.forbid(value);
  }
}

/**
 * Learns the vocabulary of the static files a page links on its own origin. They are asked for
 * without cookies, so what is learnt is what any visitor gets; inline scripts are never read.
 */
export function createVocabulary(redactor: Redactor, fetch: typeof globalThis.fetch) {
  const files = new Map<string, Promise<void>>();
  const read = async (url: string) => {
    try {
      const response = await fetch(url, { credentials: "omit", cache: "force-cache" });
      if (response.ok) redactor.learn(await response.text());
    } catch (error) {
      console.warn("block-ome: a static file was not read", error);
    }
  };
  return async (page: Document, pageUrl: string): Promise<void> => {
    const origin = new URL(pageUrl).origin;
    const wanted: Promise<void>[] = [];
    for (const element of page.querySelectorAll("link[rel~=stylesheet][href], script[src]")) {
      const address = element.getAttribute("href") ?? element.getAttribute("src") ?? "";
      if (!URL.canParse(address, pageUrl)) continue;
      const url = new URL(address, pageUrl);
      if (url.origin !== origin || !STATIC_FILE.test(url.pathname)) continue;
      const file = files.get(url.href) ?? read(url.href);
      files.set(url.href, file);
      wanted.push(file);
    }
    await Promise.all(wanted);
  };
}
