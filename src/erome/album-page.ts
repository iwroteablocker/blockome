/** Reads an album's page: its media, title, tags, and the people Erome names on it. */

import { accountOf } from "./account";
import { parseFollow } from "./follow";
import { isInterstitialPage } from "./interstitial";
import { parseEromeUrl } from "./links";
import { fetchPage, imageUrl, resolveUrl, textOf } from "./page-source";
import type { PageDeps, PageFailure } from "./page-source";
import { parseReactions } from "./reactions";
import type { Reactions } from "./reactions";

const TITLE = "h1.album-title-page";
const TAG = "a.album-tag";
const UPLOADER = "div.user-profile";
const MEDIA = "div.media-group";
/** One element per comment. What it says may link to profiles too, which are not its author. */
const COMMENT = ".list-comment [id^='comment_']";
const COMMENT_TEXT = ".comment-text";
/** Erome names reposters only to a logged-in visitor. Its Save dialog uses the class as well. */
const REPOSTS = "div.reposts";
const DIALOG = ".modal";

/** A creator Erome links to; `avatar` is the picture beside the link, if there is one. */
export type Person = { name: string; avatar: string | null };
/** `text` keeps the comment's line breaks; `author` is `null` where it links no profile. */
export type Comment = { id: string; author: Person | null; text: string };
export type MediaShape = "portrait" | "landscape";
/** `shape` is what the page announces, `null` when it says nothing; the file itself decides. */
export type AlbumMedia = {
  kind: "clip" | "photo";
  url: string;
  poster: string | null;
  shape: MediaShape | null;
};

export type AlbumPage = {
  id: string;
  title: string;
  creator: Person | null;
  /** As Erome prints them, with their `#`. */
  tags: string[];
  /** In page order. */
  media: AlbumMedia[];
  reposters: Person[];
  /** In page order. */
  comments: Comment[];
  /** What the page says about the logged-in visitor. Missing for anyone else. */
  visitor?: AlbumVisitor;
};

/** `isFollowing` is about the uploader, and `null` where the page does not say. */
export type AlbumVisitor = {
  account: string;
  reactions: Reactions;
  isFollowing: boolean | null;
};

export type AlbumResult = { ok: true; album: AlbumPage } | { ok: false; reason: PageFailure };

/** Tags as Erome prints them, or `null` when this is not an album page (410, wait page). */
export function parseAlbumTags(page: Document): string[] | null {
  if (!page.querySelector(TITLE)) return null;
  return [...page.querySelectorAll(TAG)].map((tag) => (tag.textContent ?? "").trim());
}

/** The profiles linked from these elements, each once, in order. An avatar has its own link. */
function peopleIn(areas: Iterable<Element>, pageUrl: string): Person[] {
  const people = new Map<string, Person>();
  for (const area of areas) {
    for (const anchor of area.querySelectorAll("a[href]")) {
      if (anchor.closest(COMMENT_TEXT)) continue;
      const link = parseEromeUrl(resolveUrl(anchor.getAttribute("href"), pageUrl) ?? "");
      if (link?.kind !== "profile") continue;
      const key = link.name.toLowerCase();
      const person = people.get(key) ?? { name: link.name, avatar: null };
      person.avatar ??= imageUrl(anchor, "img", pageUrl);
      people.set(key, person);
    }
  }
  return [...people.values()];
}

/** The words as the browser lays them out: `<br>` breaks a line, other white space is a space. */
function lineText(node: Node): string {
  if (node.nodeType === node.TEXT_NODE) return (node.nodeValue ?? "").replace(/\s+/g, " ");
  if (node.nodeName === "BR") return "\n";
  return Array.from(node.childNodes, lineText).join("");
}

function parseComment(comment: Element, pageUrl: string): Comment {
  const body = comment.querySelector(COMMENT_TEXT);
  const text = body ? lineText(body) : "";
  return {
    id: comment.id,
    author: peopleIn([comment], pageUrl)[0] ?? null,
    text: text
      .replace(/ *\n */g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim(),
  };
}

function clipShape(player: Element): MediaShape | null {
  if (player.classList.contains("vjs-portrait")) return "portrait";
  return player.classList.contains("vjs-16-9") ? "landscape" : null;
}

function photoShape(image: Element): MediaShape | null {
  const width = Number(image.getAttribute("width"));
  const height = Number(image.getAttribute("height"));
  if (!width || !height) return null;
  return width > height ? "landscape" : "portrait";
}

/** Erome fills `poster` on an album's first players and leaves the rest in `data-poster`. */
function parseMedia(group: Element, pageUrl: string): AlbumMedia | null {
  const player = group.querySelector("video");
  if (player) {
    const url = resolveUrl(player.querySelector("source")?.getAttribute("src"), pageUrl);
    const poster = player.getAttribute("poster") ?? player.getAttribute("data-poster");
    if (!url) return null;
    return { kind: "clip", url, poster: resolveUrl(poster, pageUrl), shape: clipShape(player) };
  }
  const image = group.querySelector("img.img-front");
  const url = resolveUrl(image?.getAttribute("src"), pageUrl);
  return image && url ? { kind: "photo", url, poster: null, shape: photoShape(image) } : null;
}

function parseVisitor(page: Document): AlbumVisitor | null {
  const account = accountOf(page);
  if (account.kind !== "in") return null;
  const follow = parseFollow(page);
  return {
    account: account.name,
    reactions: parseReactions(page) ?? {},
    isFollowing: follow === null || follow === "logged_out" ? null : follow.isFollowing,
  };
}

/** Reads everything from the page it is given; nothing here asks Erome for more. */
export function parseAlbumPage(page: Document, id: string, pageUrl: string): AlbumResult {
  if (isInterstitialPage(page)) return { ok: false, reason: "interstitial" };
  const tags = parseAlbumTags(page);
  if (!tags) return { ok: false, reason: "unreadable" };
  const visitor = parseVisitor(page);
  const reposts = [...page.querySelectorAll(REPOSTS)].filter((area) => !area.closest(DIALOG));
  const album: AlbumPage = {
    id,
    title: textOf(page, TITLE),
    creator: peopleIn(page.querySelectorAll(UPLOADER), pageUrl)[0] ?? null,
    tags,
    media: [...page.querySelectorAll(MEDIA)]
      .map((group) => parseMedia(group, pageUrl))
      .filter((item) => item !== null),
    reposters: peopleIn(reposts, pageUrl),
    comments: Array.from(page.querySelectorAll(COMMENT), (comment) =>
      parseComment(comment, pageUrl),
    ),
    ...(visitor ? { visitor } : {}),
  };
  return { ok: true, album };
}

/** Fetches and reads an album's page. */
export async function fetchAlbumPage(
  id: string,
  url: string,
  deps: PageDeps,
): Promise<AlbumResult> {
  const fetched = await fetchPage(url, deps);
  return fetched.ok ? parseAlbumPage(fetched.page, id, url) : fetched;
}
