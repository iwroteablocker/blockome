/** Gets an Erome page as a document, and reads text and safe addresses out of its markup. */

import { isInterstitialHtml } from "./interstitial";

export type PageFetch = (url: string, init: RequestInit) => Promise<Response>;
export type PageDeps = { fetch: PageFetch; timeoutMs: number };

/** `unreadable` is markup the parsers do not know; `gone` is an album Erome has removed. */
export type PageFailure = "interstitial" | "unreadable" | "network" | "gone";

const REMOVED_STATUS = 410;

/** Asks for a page once, as the page itself would. It never retries. */
export async function fetchPage(
  url: string,
  deps: PageDeps,
): Promise<{ ok: true; page: Document } | { ok: false; reason: PageFailure }> {
  try {
    const response = await deps.fetch(url, {
      credentials: "include",
      signal: AbortSignal.timeout(deps.timeoutMs),
    });
    const html = await response.text();
    if (isInterstitialHtml(html)) return { ok: false, reason: "interstitial" };
    if (response.status === REMOVED_STATUS) return { ok: false, reason: "gone" };
    if (!response.ok) return { ok: false, reason: "network" };
    return { ok: true, page: new DOMParser().parseFromString(html, "text/html") };
  } catch {
    return { ok: false, reason: "network" };
  }
}

export function textOf(parent: ParentNode, selector: string): string {
  return (parent.querySelector(selector)?.textContent ?? "").replace(/\s+/g, " ").trim();
}

/** An http(s) URL from an attribute, resolved against the page it was served on. */
export function resolveUrl(value: string | null | undefined, pageUrl: string): string | null {
  if (!value || !URL.canParse(value, pageUrl)) return null;
  const url = new URL(value, pageUrl);
  return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
}

export function imageUrl(parent: ParentNode, selector: string, pageUrl: string): string | null {
  return resolveUrl(parent.querySelector(selector)?.getAttribute("src"), pageUrl);
}
