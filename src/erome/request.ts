/** Sends one of Erome's own ajax requests and sorts its answer, without ever retrying. */

import { isInterstitialHtml } from "./interstitial";

/** Marks a control that asks a logged-out visitor to log in. */
export const NEED_ACCOUNT = '[data-target="#needAccount"]';

const REMOVED_STATUS = 410;

/**
 * Why a request gave no answer. `gone` is an album Erome has removed. `network` is every other
 * unusable one: offline, timed out, an error status, or markup the parser does not know.
 */
export type FailureKind = "interstitial" | "logged_out" | "network" | "csrf_419" | "gone";
export type EromeResult<T> = { kind: "ok"; value: T } | { kind: FailureKind };

export type RequestDeps = {
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  /** Erome's origin, or the mock server's. */
  baseOrigin: string;
  timeoutMs: number;
};

export type Requester = {
  get(path: string): Promise<EromeResult<string>>;
  post(path: string, csrfToken: string, body?: URLSearchParams): Promise<EromeResult<string>>;
};

export function createRequester({ fetch, baseOrigin, timeoutMs }: RequestDeps): Requester {
  /** Marking requests as ajax makes Erome answer a logged-out one with 401, not a redirect. */
  async function request(path: string, init: RequestInit): Promise<EromeResult<string>> {
    let response: Response;
    let text: string;
    try {
      response = await fetch(`${baseOrigin}${path}`, {
        ...init,
        headers: { "X-Requested-With": "XMLHttpRequest", ...init.headers },
        credentials: "include",
        cache: "no-store",
        signal: AbortSignal.timeout(timeoutMs),
      });
      text = await response.text();
    } catch {
      return { kind: "network" };
    }
    if (isInterstitialHtml(text)) return { kind: "interstitial" };
    if (response.status === 419) return { kind: "csrf_419" };
    if (response.status === 401) return { kind: "logged_out" };
    if (response.status === REMOVED_STATUS) return { kind: "gone" };
    // Erome sends logged-out dialog requests home. A redirected POST proves nothing either way.
    if (response.redirected && init.method === "GET") return { kind: "logged_out" };
    return response.ok ? { kind: "ok", value: text } : { kind: "network" };
  }

  return {
    get: (path) => request(path, { method: "GET" }),
    post: (path, csrfToken, body = new URLSearchParams()) =>
      request(path, { method: "POST", headers: { "X-CSRF-TOKEN": csrfToken }, body }),
  };
}

/** The token Erome puts on every page for its own requests, empty when there is none. */
export function csrfTokenOf(page: Document): string {
  return page.querySelector('meta[name="csrf-token"]')?.getAttribute("content") ?? "";
}
