/** Sends one of Erome's own ajax requests and sorts its answer, without ever retrying. */

import { isInterstitialHtml } from "./interstitial";

/** Marks a control that asks a logged-out visitor to log in. */
export const NEED_ACCOUNT = '[data-target="#needAccount"]';

const REMOVED_STATUS = 410;
const MISSING_STATUS = 404;
/** Too many requests, or Erome is overloaded: as good as its wait page. */
const BACK_OFF_STATUSES: ReadonlySet<number> = new Set([429, 503]);

/**
 * Why a request did not do its work. `gone` is an album Erome has removed, `missing` a collection
 * the logged-in account does not have, `refused` an answer that does not show the change.
 * `other_account` was never sent: the library here belongs to someone else. `unreadable` is a
 * page block-ome does not know. `network` is every other unusable answer: offline, timed out, an
 * error status, or a dialog the parser does not know.
 */
export type FailureKind =
  | "interstitial"
  | "logged_out"
  | "network"
  | "csrf_419"
  | "gone"
  | "missing"
  | "refused"
  | "other_account"
  | "unreadable";
export type EromeResult<T> = { kind: "ok"; value: T } | { kind: FailureKind };

export type RequestDeps = {
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  /** Erome's origin, or the mock server's. */
  baseOrigin: string;
  timeoutMs: number;
  /** Whether the visitor is someone else than the user this library mirrors. */
  isOtherAccount?: () => Promise<boolean>;
};

/** `isMissing`: Erome has no such page, or sent the visitor to another one. */
export type PageAnswer = { html: string; isMissing: boolean };

export type Requester = {
  get(path: string): Promise<EromeResult<string>>;
  /** Asks for a whole page, as following a link to it would. */
  getPage(path: string): Promise<EromeResult<PageAnswer>>;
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

export function createRequester(deps: RequestDeps): Requester {
  type Answer = { response: Response; text: string };

  /** An answer whose status and text do not already say that the request failed. */
  async function exchange(path: string, init: RequestInit): Promise<EromeResult<Answer>> {
    if (await deps.isOtherAccount?.()) return { kind: "other_account" };
    let response: Response;
    let text: string;
    try {
      response = await deps.fetch(`${deps.baseOrigin}${path}`, {
        ...init,
        credentials: "include",
        cache: "no-store",
        signal: AbortSignal.timeout(deps.timeoutMs),
      });
      text = await response.text();
    } catch {
      return { kind: "network" };
    }
    if (isInterstitialHtml(text)) return { kind: "interstitial" };
    if (response.status === 419) return { kind: "csrf_419" };
    if (response.status === 401) return { kind: "logged_out" };
    if (response.status === REMOVED_STATUS) return { kind: "gone" };
    return { kind: "ok", value: { response, text } };
  }

  /** Marking requests as ajax makes Erome answer a logged-out one with 401, not a redirect. */
  async function request(path: string, init: RequestInit): Promise<EromeResult<string>> {
    const headers = { "X-Requested-With": "XMLHttpRequest", ...init.headers };
    const answer = await exchange(path, { ...init, headers });
    if (answer.kind !== "ok") return answer;
    const { response, text } = answer.value;
    // Erome sends logged-out dialog requests home. A redirected POST proves nothing either way.
    if (response.redirected && init.method === "GET") return { kind: "logged_out" };
    return response.ok ? { kind: "ok", value: text } : { kind: "network" };
  }

  const post: Requester["post"] = (path, csrfToken, body = new URLSearchParams()) =>
    request(path, { method: "POST", headers: { "X-CSRF-TOKEN": csrfToken }, body });

  return {
    get: (path) => request(path, { method: "GET" }),
    async getPage(path) {
      const answer = await exchange(path, { method: "GET" });
      if (answer.kind !== "ok") return answer;
      const { response, text } = answer.value;
      if (BACK_OFF_STATUSES.has(response.status)) return { kind: "interstitial" };
      const isMissing = response.status === MISSING_STATUS || response.redirected;
      if (!response.ok && !isMissing) return { kind: "unreadable" };
      return { kind: "ok", value: { html: text, isMissing } };
    },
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
