/** Whether Erome served a page to a logged-in visitor, and who that is. */

const OWN_PROFILE = "a#nav-right[href]";
const SIGN_IN = "#nav-sign-in";
const PROFILE_NAME = /^(?:https?:\/\/[^/]+)?\/([^/?#]+)/;

export type Account = { kind: "in"; name: string } | { kind: "out" } | { kind: "unknown" };

/** The menu links the visitor's own profile, or offers to sign in. `unknown` has neither. */
export function accountOf(page: Document): Account {
  const href = page.querySelector(OWN_PROFILE)?.getAttribute("href") ?? "";
  const name = PROFILE_NAME.exec(href)?.[1];
  if (name) return { kind: "in", name };
  return { kind: page.querySelector(SIGN_IN) ? "out" : "unknown" };
}
