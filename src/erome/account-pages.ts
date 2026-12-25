/** Reads the pages only a logged-in visitor has: their collections, likes, reposts and feed. */

import type { ListedAlbum } from "../domain/account-mirror";
import type { AccountList, CollectionRow } from "../domain/sync";
import { accountOf } from "./account";
import { parseEromeUrl } from "./links";
import { nextUrl, readCards } from "./list-page";
import type { AlbumCard } from "./list-page";
import { resolveUrl, textOf } from "./page-source";
import { parseReactions } from "./reactions";
import type { Reactions } from "./reactions";
import { createRequester } from "./request";
import type { FailureKind, RequestDeps } from "./request";

/** What these pages keep their content in, beside the navigation and the dialogs. */
const CONTENT = "#page";
const GRID = "#albums";
/** `/user/saved` links the index as a tab, so the index has to show that tab as its own. */
const INDEX_TAB = '#tabs a.menu-tab.selected[href$="/user/collections"]';
const COLLECTION_PATH = /^\/c\/([A-Za-z0-9]+)\/?$/;
const CARD_TITLE = ".album-title";
/** In the feed, the line that says who reposted the album. */
const REPOSTED_BY = "div.album-user";
/** Unlike a profile, the visitor's own lists do not announce their next page. */
const FULL_PAGE = 36;

/**
 * What a page served to `account` shows. `missing` is a page Erome does not have, `unreadable` one
 * block-ome does not know.
 */
export type AccountResult<T> =
  { kind: "ok"; account: string; value: T } | { kind: FailureKind; account?: string };

/** `isPartial`: a card could not be read. `next` is the address to ask for next. */
export type GridPage = { albums: ListedAlbum[]; isPartial: boolean; next: string | null };

/** `next` asks for a later page of the same list; `null` asks for the first. */
export type AccountClient = {
  /** Answers only with a whole page of named collections. */
  fetchIndex(
    next: string | null,
  ): Promise<AccountResult<{ rows: CollectionRow[]; next: string | null }>>;
  fetchCollection(eromeId: string, next: string | null): Promise<AccountResult<GridPage>>;
  /** `account` names the profile that holds the visitor's reposts. */
  fetchList(
    list: AccountList,
    account: string,
    next: string | null,
  ): Promise<AccountResult<GridPage>>;
  /** Creators whose own posts the feed shows, which are the ones the visitor follows. */
  fetchFollowed(
    next: string | null,
  ): Promise<AccountResult<{ names: string[]; next: string | null }>>;
  /** What an album's own page says the visitor did to it. */
  fetchReactions(albumId: string): Promise<AccountResult<Reactions>>;
};

const LIST_PATHS: Record<AccountList, (account: string) => string> = {
  liked: () => "/user/liked",
  saved: () => "/user/saved",
  reposted: (account) => `/${encodeURIComponent(account)}?t=reposts`,
};

function pathOf(url: string): string {
  const { pathname, search } = new URL(url);
  return `${pathname}${search}`;
}

/** The announced page, or for a full one that announces nothing, the one its number leads to. */
function nextPath(page: Document, pageUrl: string, count: number): string | null {
  const announced = nextUrl(page, pageUrl);
  if (announced) return pathOf(announced);
  if (count < FULL_PAGE || parseEromeUrl(pageUrl)?.kind === "profile") return null;
  const url = new URL(pageUrl);
  url.searchParams.set("page", String(Number(url.searchParams.get("page") ?? "1") + 1));
  return pathOf(url.href);
}

function toListed({ id, title, creator, videos, images, cover }: AlbumCard): ListedAlbum {
  return { id, meta: { title, creator, videos, images, ...(cover ? { cover } : {}) } };
}

/** Erome leaves the grid out where a list is empty. */
function parseGrid(page: Document, pageUrl: string): GridPage | null {
  const grid = page.querySelector(GRID) ?? page.querySelector(CONTENT);
  if (!grid) return null;
  const { cards, unreadCount } = readCards(grid, "", pageUrl);
  if (cards.length === 0 && unreadCount > 0) return null;
  return {
    albums: cards.map(toListed),
    isPartial: unreadCount > 0,
    next: nextPath(page, pageUrl, cards.length + unreadCount),
  };
}

const ownText = (element: Element): string =>
  Array.from(element.childNodes, (node) =>
    node.nodeType === node.TEXT_NODE ? node.nodeValue : " ",
  )
    .join("")
    .replace(/\s+/g, " ")
    .trim();

/** A name only where a collection's links agree on one; counts sit in elements of their own. */
function nameOf(links: readonly Element[]): string | null {
  const titles = links.flatMap((link) =>
    link.matches(CARD_TITLE) ? [link] : [...link.querySelectorAll(CARD_TITLE)],
  );
  const names = new Set((titles.length > 0 ? titles : links).map(ownText).filter(Boolean));
  return names.size === 1 ? ([...names][0] ?? null) : null;
}

/**
 * The rows of this page are not recorded, so all of it has to make sense: the tab, at least one
 * collection, and a name for each. Without that, the Save dialog has to say what there is.
 */
function parseIndex(page: Document, pageUrl: string) {
  if (!page.querySelector(INDEX_TAB)) return null;
  const linksById = new Map<string, Element[]>();
  for (const link of page.querySelectorAll(`${CONTENT} a[href]`)) {
    const url = resolveUrl(link.getAttribute("href"), pageUrl);
    const id = url && COLLECTION_PATH.exec(new URL(url).pathname)?.[1];
    if (id) linksById.set(id, [...(linksById.get(id) ?? []), link]);
  }
  const rows: CollectionRow[] = [];
  for (const [id, links] of linksById) {
    const name = nameOf(links);
    if (name === null) return null;
    rows.push({ id, name });
  }
  return rows.length > 0 ? { rows, next: nextPath(page, pageUrl, rows.length) } : null;
}

/** On a repost the feed names someone the visitor may not follow, so only own posts count. */
function parseFeed(page: Document, pageUrl: string) {
  const grid = parseGrid(page, pageUrl);
  if (!grid) return null;
  const cards = [...page.querySelectorAll(`${GRID} .album`)];
  const names = cards
    .filter((card) => !card.querySelector(REPOSTED_BY))
    .map((card) => textOf(card, ".album-user"));
  return { names: [...new Set(names)].filter(Boolean), next: grid.next };
}

export function createAccountClient(deps: RequestDeps): AccountClient {
  const { getPage } = createRequester(deps);

  async function visit<T>(
    path: string,
    parse: (page: Document, pageUrl: string) => T | null,
  ): Promise<AccountResult<T>> {
    const answer = await getPage(path);
    if (answer.kind !== "ok") return answer;
    const page = new DOMParser().parseFromString(answer.value.html, "text/html");
    const account = accountOf(page);
    if (account.kind === "out") return { kind: "logged_out" };
    if (account.kind === "unknown") return { kind: "unreadable" };
    if (answer.value.isMissing) return { kind: "missing", account: account.name };
    const value = parse(page, `${deps.baseOrigin}${path}`);
    if (value === null) return { kind: "unreadable", account: account.name };
    return { kind: "ok", account: account.name, value };
  }

  return {
    fetchIndex: (next) => visit(next ?? "/user/collections", parseIndex),
    fetchCollection: (eromeId, next) =>
      visit(next ?? `/c/${encodeURIComponent(eromeId)}`, parseGrid),
    fetchList: (list, account, next) => visit(next ?? LIST_PATHS[list](account), parseGrid),
    fetchFollowed: (next) => visit(next ?? "/user/feed", parseFeed),
    fetchReactions: (albumId) => visit(`/a/${encodeURIComponent(albumId)}`, parseReactions),
  };
}
