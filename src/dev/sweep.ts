/**
 * Dev builds only: the "Capture account" pass. From an album page it reads a fixed list of pages
 * and dialogs, one GET at a time. It never sends anything else, never follows a link outside
 * that list, and stops at the first sign that Erome wants it to wait.
 */

import { parseAlbumPage } from "../erome/album-page";
import { isInterstitialHtml } from "../erome/interstitial";
import { parseEromeRoute } from "../erome/routes";
import { captureStructure } from "./capture";
import type { Redactor } from "./redact";
import { answerShape } from "./shapes";

const TIMEOUT_MS = 20_000;
const BACK_OFF_STATUSES = new Set([429, 503]);
/** A follow list is read only when a page links to one of exactly these. */
const FOLLOW_LISTS = new Set([
  "/user/following",
  "/user/follows",
  "/user/subscriptions",
  "/following",
  "/follows",
  "/subscriptions",
]);
const COLLECTION = /^\/c\/[A-Za-z0-9_-]+$/;

/** Erome's Repost button, which names the dialog its script loads. */
const REPOST_BUTTON = ".album-repost[data-id]";
const PLAIN_ID = /^[A-Za-z0-9]+$/;

/** What earlier pages told about where later steps go. */
type Found = {
  repost: string | null;
  collection: string | null;
  followList: string | null;
  creator: string | null;
};
type Step = {
  name: string;
  /** Asked for as Erome's script asks for a dialog. */
  isDialog?: boolean;
  path(albumId: string, found: Found): string | null;
};

const STEPS: readonly Step[] = [
  { name: "album page", path: (id) => `/a/${id}` },
  {
    name: "Save dialog",
    isDialog: true,
    path: (id) => `/collections/modal/save/${id}`,
  },
  {
    name: "Create dialog",
    isDialog: true,
    path: (id) => `/collections/modal/create/${id}`,
  },
  {
    name: "Unsave dialog",
    isDialog: true,
    path: (id) => `/collections/modal/unsave/${id}`,
  },
  { name: "Repost dialog", isDialog: true, path: (_id, found) => found.repost },
  { name: "collections", path: () => "/user/collections" },
  { name: "first collection", path: (_id, found) => found.collection },
  {
    name: "first collection, page 2",
    path: (_id, found) => found.collection && `${found.collection}?page=2`,
  },
  { name: "liked", path: () => "/user/liked" },
  { name: "saved", path: () => "/user/saved" },
  { name: "feed", path: () => "/user/feed" },
  { name: "follow list", path: (_id, found) => found.followList },
  { name: "creator profile", path: (_id, found) => found.creator },
];

export type SweepDeps = {
  fetch: typeof fetch;
  /** The wait between two requests. */
  pause(): Promise<void>;
  redactor: Redactor;
  learn(page: Document, pageUrl: string): Promise<void>;
  record(entry: string): Promise<void>;
  onProgress(step: number, total: number): void;
};

function linkPaths(page: Document, pageUrl: string): string[] {
  const origin = new URL(pageUrl).origin;
  return [...page.querySelectorAll("a[href]")].flatMap((link) => {
    const href = link.getAttribute("href") ?? "";
    if (!URL.canParse(href, pageUrl)) return [];
    const url = new URL(href, pageUrl);
    return url.origin === origin && !url.search ? [url.pathname.replace(/\/+$/, "")] : [];
  });
}

function note(found: Found, step: string, page: Document, albumId: string, pageUrl: string): void {
  const paths = linkPaths(page, pageUrl);
  const repostId = page.querySelector(REPOST_BUTTON)?.getAttribute("data-id") ?? "";
  if (PLAIN_ID.test(repostId)) found.repost ??= `/album/repost/${repostId}`;
  found.followList ??= paths.find((path) => FOLLOW_LISTS.has(path)) ?? null;
  if (step === "collections") {
    found.collection ??= paths.find((path) => COLLECTION.test(path)) ?? null;
  }
  const result = parseAlbumPage(page, albumId, pageUrl);
  if (result.ok && result.album.creator) {
    found.creator ??= `/${encodeURIComponent(result.album.creator.name)}`;
  }
}

/** One GET. `stop` says why nothing more should be asked for. */
async function read(step: Step, url: string, deps: SweepDeps) {
  const response = await deps.fetch(url, {
    method: "GET",
    credentials: "include",
    cache: "no-store",
    headers: step.isDialog ? { "X-Requested-With": "XMLHttpRequest" } : {},
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const text = await response.text();
  let stop: string | null = null;
  if (isInterstitialHtml(text)) stop = "Erome showed its wait page";
  else if (BACK_OFF_STATUSES.has(response.status)) stop = `Erome answered ${response.status}`;
  else if (step.isDialog && response.status === 401) stop = "Erome says you are logged out";
  const moved = response.redirected
    ? ` (redirected to ${deps.redactor.link(response.url, url)})`
    : "";
  return { status: `${response.status}${moved}`, text, stop };
}

/** A page's structure, or a dialog's and every other answer's shape. */
async function shapeOfAnswer(
  step: Step,
  text: string,
  url: string,
  deps: SweepDeps,
  visit: (page: Document) => void,
): Promise<string> {
  if (step.isDialog || !/^\s*</.test(text)) return answerShape(text, url, deps.redactor);
  const page = new DOMParser().parseFromString(text, "text/html");
  await deps.learn(page, url);
  visit(page);
  return `\n${captureStructure(page, url, deps.redactor)}`;
}

/** Reads the account from an album page. Returns how it ended, to show to the user. */
export async function sweepAccount(
  live: Document,
  pageUrl: string,
  deps: SweepDeps,
): Promise<string> {
  const route = parseEromeRoute(pageUrl);
  if (route?.kind !== "album") return "Open an album first.";
  const origin = new URL(pageUrl).origin;
  const found: Found = { repost: null, collection: null, followList: null, creator: null };
  await deps.learn(live, pageUrl);
  note(found, "live page", live, route.id, pageUrl);
  await deps.record(`=== album page on screen\n${captureStructure(live, pageUrl, deps.redactor)}`);

  let isFirst = true;
  for (const [at, step] of STEPS.entries()) {
    deps.onProgress(at + 1, STEPS.length);
    const head = `=== ${at + 1}/${STEPS.length} ${step.name}`;
    const path = step.path(route.id, found);
    if (!path) {
      await deps.record(`${head}: skipped, no link to it`);
      continue;
    }
    if (!isFirst) await deps.pause();
    isFirst = false;
    const url = `${origin}${path}`;
    const asked = `${head}: GET ${deps.redactor.link(path, url)}`;
    try {
      const { status, text, stop } = await read(step, url, deps);
      if (stop) {
        await deps.record(`${asked} -> ${status}, stopped: ${stop}`);
        return `Stopped: ${stop}.`;
      }
      const shape = await shapeOfAnswer(step, text, url, deps, (page) =>
        note(found, step.name, page, route.id, url),
      );
      await deps.record(`${asked} -> ${status} ${shape}`);
    } catch (error) {
      // Only the kind of fault: its message may carry an address.
      await deps.record(`${asked} -> failed: ${error instanceof Error ? error.name : "error"}`);
    }
  }
  return "Done";
}
