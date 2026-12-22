/** Erome's pages by kind: reading a page's URL, and the URLs the shell navigates to. */

import { eromeOriginFor, isEromePage, parseEromeUrl } from "./links";

export type ExploreSort = "hot" | "new";
export type SearchSort = "best" | "new";
export type ProfileTab = "all" | "posts" | "reposts";

/** A page that is a grid of album cards. */
export type ListRoute =
  | { kind: "explore"; sort: ExploreSort }
  | { kind: "search"; query: string; sort: SearchSort }
  | { kind: "profile"; name: string; tab: ProfileTab };

export type EromeRoute = ListRoute | { kind: "album"; id: string };

function profileTab(value: string | null): ProfileTab {
  return value === "posts" || value === "reposts" ? value : "all";
}

/** What a URL shows, or `null` for a page the shell leaves alone. */
export function parseEromeRoute(url: string): EromeRoute | null {
  if (!isEromePage(url)) return null;
  const { pathname, searchParams } = new URL(url);
  switch (pathname.replace(/\/+$/, "")) {
    case "":
    case "/explore":
      return { kind: "explore", sort: "hot" };
    case "/explore/new":
      return { kind: "explore", sort: "new" };
    case "/search": {
      const sort = searchParams.get("o") === "new" ? "new" : "best";
      return { kind: "search", query: searchParams.get("q") ?? "", sort };
    }
  }
  const link = parseEromeUrl(url);
  if (link?.kind === "profile") return { ...link, tab: profileTab(searchParams.get("t")) };
  return link;
}

/** Absolute URL of a page, on the origin serving `pageUrl`. */
export function eromeUrl(route: EromeRoute, pageUrl: string): string {
  const url = new URL(eromeOriginFor(pageUrl));
  switch (route.kind) {
    case "explore":
      url.pathname = route.sort === "new" ? "/explore/new" : "/explore";
      break;
    case "search":
      url.pathname = "/search";
      url.searchParams.set("q", route.query);
      if (route.sort === "new") url.searchParams.set("o", "new");
      break;
    case "profile":
      url.pathname = `/${encodeURIComponent(route.name)}`;
      if (route.tab !== "all") url.searchParams.set("t", route.tab);
      break;
    case "album":
      url.pathname = `/a/${encodeURIComponent(route.id)}`;
  }
  return url.href;
}
