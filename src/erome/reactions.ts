/**
 * Like and Repost on an album. Like has an endpoint for each direction. Repost has one that flips
 * whatever it finds, so its dialog, which knows the state, is read before anything is sent.
 */

import { accountOf } from "./account";
import { createRequester } from "./request";
import type { EromeResult, FailureKind, RequestDeps } from "./request";

export type Reaction = "like" | "repost";
/** What the visitor did to an album, saving it included. A missing one is unknown. */
export type Reactions = Partial<Record<Reaction | "save", boolean>>;

const LIKE = ".album-like[data-id]";
const UNLIKE = ".album-unlike[data-id]";
const REPOST = ".album-repost[data-id]";
/** The button keeps its class either way; only the icon in it says whether the album is saved. */
const SAVED_ICON = ".save-collection .svg-fas-fa-bookmark";
const UNSAVED_ICON = ".save-collection .svg-far-fa-bookmark";
const REPOST_ICON = ".svg-fas-fa-retweet";
/** Erome's colour for "on". */
const ON = "pink";
/** The dialog's button: grey takes a repost back, pink makes one. */
const DIALOG_BUTTON = "button.repost[data-id]";
const TAKES_BACK = "btn-grey";
const MAKES = "btn-pink";

/** How a change ended. `isOn` is what Erome holds now, `null` when unknown. */
export type ReactResult = { kind: "ok" | FailureKind; isOn: boolean | null };

export type ReactionsClient = {
  /** Brings one reaction to the wanted state, and says so only once Erome has. */
  react(
    albumId: string,
    reaction: Reaction,
    isOn: boolean,
    csrfToken: string,
  ): Promise<ReactResult>;
};

const parse = (html: string) => new DOMParser().parseFromString(html, "text/html");

function repostShownIn(parent: ParentNode): boolean | null {
  return parent.querySelector(REPOST_ICON)?.classList.contains(ON) ?? null;
}

/** What an album's page says the visitor did, or `null` where it says nothing, as to a guest. */
export function parseReactions(page: Document): Reactions | null {
  // A guest gets the Repost button too, and it says nothing about them.
  if (accountOf(page).kind !== "in") return null;
  const reactions: Reactions = {};
  if (page.querySelector(UNLIKE)) reactions.like = true;
  else if (page.querySelector(LIKE)) reactions.like = false;
  const button = page.querySelector(REPOST);
  const isReposted = button && repostShownIn(button);
  if (isReposted !== null) reactions.repost = isReposted;
  if (page.querySelector(SAVED_ICON)) reactions.save = true;
  else if (page.querySelector(UNSAVED_ICON)) reactions.save = false;
  return Object.keys(reactions).length > 0 ? reactions : null;
}

/** Whether the visitor has reposted the album, by what the dialog's button would do. */
function parseRepostDialog(dialog: Document, albumId: string): boolean | null {
  const button = dialog.querySelector(DIALOG_BUTTON);
  if (button?.getAttribute("data-id") !== albumId) return null;
  if (button.classList.contains(TAKES_BACK)) return true;
  return button.classList.contains(MAKES) ? false : null;
}

/** After these the change may have landed all the same. */
const isInDoubt = (kind: FailureKind) => kind === "network" || kind === "refused";

export function createReactionsClient(deps: RequestDeps): ReactionsClient {
  const { get, postJson } = createRequester(deps);

  async function like(albumId: string, isOn: boolean, csrfToken: string): Promise<ReactResult> {
    const id = encodeURIComponent(albumId);
    const sent = await postJson(`/album/${isOn ? "like" : "unlike"}/${id}`, csrfToken);
    if (sent.kind === "ok") return { kind: "ok", isOn };
    if (!isInDoubt(sent.kind)) return { kind: sent.kind, isOn: null };
    const page = await get(`/a/${id}`);
    const shown = page.kind === "ok" ? parseReactions(parse(page.value))?.like : undefined;
    return { kind: sent.kind, isOn: shown ?? null };
  }

  async function readRepost(albumId: string): Promise<EromeResult<boolean>> {
    const dialog = await get(`/album/repost/${encodeURIComponent(albumId)}`);
    if (dialog.kind !== "ok") return dialog;
    const value = parseRepostDialog(parse(dialog.value), albumId);
    return value === null ? { kind: "unreadable" } : { kind: "ok", value };
  }

  async function repost(albumId: string, isOn: boolean, csrfToken: string): Promise<ReactResult> {
    const before = await readRepost(albumId);
    if (before.kind !== "ok") return { kind: before.kind, isOn: null };
    if (before.value === isOn) return { kind: "ok", isOn };
    const body = new URLSearchParams({ id: albumId });
    const sent = await postJson("/album/repost", csrfToken, body);
    if (sent.kind !== "ok" && !isInDoubt(sent.kind)) return { kind: sent.kind, isOn: null };
    // The answer carries the button's new face. Sending again to find out would flip it back.
    const isDone = sent.kind === "ok" && sent.value.status === "success";
    const shown = isDone ? repostShownIn(parse(String(sent.value.html))) : null;
    if (shown === isOn) return { kind: "ok", isOn };
    const after = await readRepost(albumId);
    return {
      kind: sent.kind === "ok" ? "refused" : sent.kind,
      isOn: after.kind === "ok" ? after.value : null,
    };
  }

  return {
    react: (albumId, reaction, isOn, csrfToken) =>
      (reaction === "like" ? like : repost)(albumId, isOn, csrfToken),
  };
}
