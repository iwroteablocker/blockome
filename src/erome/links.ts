/** Erome links: parsing URLs and free text, the patterns of Erome tabs, and the site's origin. */

import { MOCK_HOST, MOCK_TAB_PATTERN } from "../dev/mock-erome";

export type EromeLink = { kind: "album"; id: string } | { kind: "profile"; name: string };

const EROME_ORIGIN = "https://www.erome.com";
const HOSTS = new Set(["erome.com", "www.erome.com"]);
const EROME_TAB_PATTERN = "*://*.erome.com/*";

/** Match patterns for `tabs.query`. Only tabs under the host permission come back. */
export const TAB_PATTERNS: string[] = __DEV__
  ? [EROME_TAB_PATTERN, MOCK_TAB_PATTERN]
  : [EROME_TAB_PATTERN];

/**
 * Single-segment paths that are site pages rather than profiles, and the first segments Erome's
 * own pages live under. `/collections` is not one: it is the profile of a user of that name.
 */
export const SITE_PAGES: ReadonlySet<string> = new Set([
  "a",
  "album",
  "c",
  "chat",
  "contact",
  "dmca",
  "explore",
  "faq",
  "login",
  "logout",
  "messages",
  "notifications",
  "o",
  "privacy",
  "register",
  "s",
  "search",
  "settings",
  "terms",
  "upload",
  "user",
  "version",
]);

const ALBUM_PATH = /^\/a\/([A-Za-z0-9]+)\/?$/;
const PROFILE_PATH = /^\/([A-Za-z0-9_-]+)\/?$/;
/** An Erome URL in free text, scheme and `www.` optional, ending at whitespace, a bracket or quote. */
const LINK_IN_TEXT = /(?<![\w.-])(?:https?:\/\/)?(?:www\.)?erome\.com(?:\/[^\s<>"'()[\]]*)?/gi;
/** Sentence punctuation and markdown emphasis that trail a URL in text. */
const TRAILING_PUNCTUATION = /[.,;:!?*]+$/;

function isEromeHost(hostname: string): boolean {
  return HOSTS.has(hostname) || (__DEV__ && hostname === MOCK_HOST);
}

/** True for any page of Erome, or in dev builds of the mock. */
export function isEromePage(url: string): boolean {
  if (!URL.canParse(url)) return false;
  const { protocol, hostname } = new URL(url);
  return (protocol === "https:" || protocol === "http:") && isEromeHost(hostname);
}

/** Where requests made for a page go: Erome, or in dev builds the mock serving that page. */
export function eromeOriginFor(pageUrl: string | undefined): string {
  if (__DEV__ && pageUrl && URL.canParse(pageUrl)) {
    const { hostname, origin } = new URL(pageUrl);
    if (hostname === MOCK_HOST) return origin;
  }
  return EROME_ORIGIN;
}

/** The album or profile an absolute URL points at, or `null` for any other page. */
export function parseEromeUrl(url: string): EromeLink | null {
  if (!isEromePage(url)) return null;
  const { pathname } = new URL(url);
  const album = ALBUM_PATH.exec(pathname)?.[1];
  if (album) return { kind: "album", id: album };
  const profile = PROFILE_PATH.exec(pathname)?.[1];
  if (profile && !SITE_PAGES.has(profile.toLowerCase())) return { kind: "profile", name: profile };
  return null;
}

/** Every album and profile link in a piece of text, in order, repeats included. */
export function findEromeLinks(text: string): EromeLink[] {
  const links: EromeLink[] = [];
  for (const [match] of text.matchAll(LINK_IN_TEXT)) {
    const trimmed = match.replace(TRAILING_PUNCTUATION, "");
    const link = parseEromeUrl(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
    if (link) links.push(link);
  }
  return links;
}
