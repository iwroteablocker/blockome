/** Sends one of Erome's own ajax requests and sorts its answer, without ever retrying. */

import { isInterstitialHtml } from "./interstitial";

/** Marks a control that asks a logged-out visitor to log in. */
export const NEED_ACCOUNT = '[data-target="#needAccount"]';

const REMOVED_STATUS = 410;

/**
 * Why a request did not do its work. `gone` is an album Erome has removed, `missing` a collection
 * the logged-in account does not have, `refused` an answer that does not show the change.
 * `network` is every other unusable one: offline, timed out, an error status, or markup the
 * parser does not know.
 */
export type FailureKind =
  "interstitial" | "logged_out" | "network" | "csrf_419" | "gone" | "missing" | "refused";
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
  /** For endpoints whose answer Erome's own script reads. Any other answer is `refused`. */
  postJson(
    path: string,
    csrfToken: string,
    body?: URLSearchParams,
  ): Promise<EromeResult<Record<string, unknown>>>;
};

function asObject(text: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === "object" ? (value as Record<string, unknown> | null) : null;
  } catch {
    return null;
  }
}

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

  const post: Requester["post"] = (path, csrfToken, body = new URLSearchParams()) =>
    request(path, { method: "POST", headers: { "X-CSRF-TOKEN": csrfToken }, body });

  return {
    get: (path) => request(path, { method: "GET" }),
    post,
    async postJson(path, csrfToken, body) {
      const answer = await post(path, csrfToken, body);
      if (answer.kind !== "ok") return answer;
      const value = asObject(answer.value);
      return value ? { kind: "ok", value } : { kind: "refused" };
    },
  };
}

/** The token Erome puts on every page for its own requests, empty when there is none. */
export function csrfTokenOf(page: Document): string {
  return page.querySelector('meta[name="csrf-token"]')?.getAttribute("content") ?? "";
}
