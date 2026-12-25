/** Reads Erome's grid pages (Explore, search, profile) into typed cards, and fetches the next one. */

import { parseFollow } from "./follow";
import type { Follow } from "./follow";
import { isInterstitialPage } from "./interstitial";
import { parseEromeUrl } from "./links";
import { fetchPage, imageUrl, resolveUrl, textOf } from "./page-source";
import type { PageDeps, PageFailure } from "./page-source";
import type { ListRoute } from "./routes";

const GRID = "#albums";
const CARD = ".album";
const TABS = "#tabs";
const NEXT_PAGE = 'link[rel="next"]';
const PROFILE_AVATAR = "#user img.avatar";

/** What one card shows. `creator` is the uploader: on a repost, not the profile's owner. */
export type AlbumCard = {
  id: string;
  title: string;
  creator: string;
  avatar: string | null;
  cover: string | null;
  videos: number;
  images: number;
};

/** `profileAvatar` and `follow` are about the creator of a profile, and `null` on other lists. */
export type ListPage = {
  cards: AlbumCard[];
  nextUrl: string | null;
  profileAvatar: string | null;
  follow: Follow;
};

export type ListResult = { ok: true; page: ListPage } | { ok: false; reason: PageFailure };

function countOf(card: Element, selector: string): number {
  return Number(textOf(card, selector).replace(/\D/g, ""));
}

/**
 * The album's id is the one in its link. The number in the card's own `album-<n>` id is internal
 * to Erome and opens nothing. Erome names the uploader on every card except a profile's own albums.
 */
function parseCard(card: Element, owner: string, pageUrl: string): AlbumCard | null {
  const href = card.querySelector("a.album-link")?.getAttribute("href");
  const link = parseEromeUrl(resolveUrl(href, pageUrl) ?? "");
  if (link?.kind !== "album") return null;
  const { id } = link;
  return {
    id,
    title: textOf(card, ".album-title"),
    creator: textOf(card, ".album-user") || owner,
    avatar: imageUrl(card, "img.avatar", pageUrl),
    cover: imageUrl(card, "img.album-thumbnail", pageUrl),
    videos: countOf(card, ".album-videos"),
    images: countOf(card, ".album-images"),
  };
}

/** The cards of a grid; `owner` made those that name nobody. */
export function readCards(grid: ParentNode, owner: string, pageUrl: string) {
  const elements = [...grid.querySelectorAll(CARD)];
  const cards = elements
    .map((element) => parseCard(element, owner, pageUrl))
    .filter((card) => card !== null);
  return { cards, unreadCount: elements.length - cards.length };
}

/** The next page as Erome announces it, if it does. */
export function nextUrl(page: Document, pageUrl: string): string | null {
  const url = resolveUrl(page.querySelector(NEXT_PAGE)?.getAttribute("href"), pageUrl);
  return url && new URL(url).origin === new URL(pageUrl).origin ? url : null;
}

/** An empty list has no grid at all, only its tabs. A grid without one readable card is unknown. */
export function parseListPage(page: Document, route: ListRoute, pageUrl: string): ListResult {
  if (isInterstitialPage(page)) return { ok: false, reason: "interstitial" };
  const grid = page.querySelector(GRID);
  if (!grid && !page.querySelector(TABS)) return { ok: false, reason: "unreadable" };
  const owner = route.kind === "profile" ? route.name : "";
  const { cards, unreadCount } = grid
    ? readCards(grid, owner, pageUrl)
    : { cards: [], unreadCount: 0 };
  if (unreadCount > 0 && cards.length === 0) return { ok: false, reason: "unreadable" };
  const profileAvatar = imageUrl(page, PROFILE_AVATAR, pageUrl);
  const follow = route.kind === "profile" ? parseFollow(page) : null;
  return { ok: true, page: { cards, nextUrl: nextUrl(page, pageUrl), profileAvatar, follow } };
}

/** Fetches and reads one more page of the same list. */
export async function fetchListPage(
  url: string,
  route: ListRoute,
  deps: PageDeps,
): Promise<ListResult> {
  const result = await fetchPage(url, deps);
  return result.ok ? parseListPage(result.page, route, url) : result;
}
