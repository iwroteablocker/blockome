/** Client for Erome's Save endpoints: reads the dialogs and sends the page's own requests. */

import { createRequester, NEED_ACCOUNT } from "./request";
import type { EromeResult, FailureKind, RequestDeps } from "./request";

const SAVE_ROW = "input.checkbox-collection";
const UNSAVE_BUTTON = ".unsave-album-action[data-id]";
const CREATE_DIALOG_PATH = "/collections/modal/create";
const NAME_INPUT = 'input[name]:not([type]), input[name][type="text"]';

/** One album's Save dialog: every Erome collection, and the ids of those holding the album. */
export type SaveDialog = { collections: { id: string; name: string }[]; savedIn: string[] };

/**
 * How a change ended, and the Save dialog re-read after it. `dialog` is the truth whatever
 * `kind` says; when it is `null`, what Erome holds is unknown until the next read.
 */
export type ChangeResult = { kind: "ok" | FailureKind; dialog: SaveDialog | null };

export type CollectionsClient = {
  fetchSaveModal(albumId: string): Promise<EromeResult<SaveDialog>>;
  /** Flips membership once; Erome's endpoint cannot be told which state is wanted. */
  toggleAlbumInCollection(
    collectionId: string,
    albumId: string,
    csrfToken: string,
  ): Promise<ChangeResult>;
  /** The id `unsaveAlbum` takes for this album. */
  fetchUnsaveModal(albumId: string): Promise<EromeResult<string>>;
  unsaveAlbum(id: string, csrfToken: string): Promise<{ kind: "ok" | FailureKind }>;
  /** Fills in and submits the dialog Erome serves for creating a collection from an album. */
  createCollection(albumId: string, name: string, csrfToken: string): Promise<ChangeResult>;
  /** True only when Erome says it has removed the album. */
  isAlbumGone(albumId: string): Promise<boolean>;
};

type CreateForm = { action: string; fields: URLSearchParams; nameField: string };
/** Parsed value, or `null` for markup the parser does not know. */
type Parser<T> = (page: Document) => T | null;

function rowName(row: HTMLInputElement): string {
  const label = row.labels?.[0] ?? row.parentElement;
  return (label?.textContent ?? "").replace(/\s+/g, " ").trim();
}

/**
 * One unreadable row rejects the whole dialog: a partial read would be cached as the truth.
 * A dialog without rows counts only if it offers to create the first collection.
 */
function parseSaveDialog(page: Document, albumId: string): SaveDialog | null {
  const dialog: SaveDialog = { collections: [], savedIn: [] };
  for (const row of page.querySelectorAll<HTMLInputElement>(SAVE_ROW)) {
    const { collection: id, album } = row.dataset;
    if (!id || album !== albumId) return null;
    dialog.collections.push({ id, name: rowName(row) || id });
    if (row.checked) dialog.savedIn.push(id);
  }
  const isDialog =
    dialog.collections.length > 0 || page.body.innerHTML.includes(CREATE_DIALOG_PATH);
  return isDialog ? dialog : null;
}

function parseCreateForm(page: Document, baseOrigin: string): CreateForm | null {
  const form = page.querySelector("form");
  const action = form?.getAttribute("action");
  const nameField = form?.querySelector(NAME_INPUT)?.getAttribute("name");
  if (!form || !action || !nameField || !URL.canParse(action, baseOrigin)) return null;
  const target = new URL(action, baseOrigin);
  // The CSRF token goes along with this request, so it must stay on Erome.
  if (target.origin !== baseOrigin) return null;
  const fields = new URLSearchParams();
  for (const input of form.querySelectorAll('input[type="hidden"][name]')) {
    fields.set(input.getAttribute("name") ?? "", input.getAttribute("value") ?? "");
  }
  return { action: `${target.pathname}${target.search}`, fields, nameField };
}

export function createCollectionsClient(deps: RequestDeps): CollectionsClient {
  const { baseOrigin } = deps;
  const { get, post } = createRequester(deps);

  async function read<T>(path: string, parse: Parser<T>): Promise<EromeResult<T>> {
    const answer = await get(path);
    if (answer.kind !== "ok") return answer;
    const page = new DOMParser().parseFromString(answer.value, "text/html");
    const value = parse(page);
    if (value !== null) return { kind: "ok", value };
    return { kind: page.querySelector(NEED_ACCOUNT) ? "logged_out" : "network" };
  }

  const fetchSaveModal = (albumId: string) =>
    read(`/collections/modal/save/${encodeURIComponent(albumId)}`, (page) =>
      parseSaveDialog(page, albumId),
    );

  /**
   * Sends a change once and asks Erome what came of it, because a lost answer may still have
   * landed. Behind the wait page or logged out, another request would say nothing new.
   */
  async function change(albumId: string, sending: Promise<EromeResult<string>>) {
    const sent = await sending;
    if (sent.kind === "interstitial" || sent.kind === "logged_out") {
      return { kind: sent.kind, dialog: null };
    }
    const reread = await fetchSaveModal(albumId);
    if (reread.kind !== "ok") return { kind: reread.kind, dialog: null };
    return { kind: sent.kind, dialog: reread.value };
  }

  return {
    fetchSaveModal,

    toggleAlbumInCollection: (collectionId, albumId, csrfToken) =>
      change(
        albumId,
        post(
          `/c/${encodeURIComponent(collectionId)}/add-album`,
          csrfToken,
          new URLSearchParams({ album_id: albumId }),
        ),
      ),

    fetchUnsaveModal: (albumId) =>
      read(
        `/collections/modal/unsave/${encodeURIComponent(albumId)}`,
        (page) => page.querySelector(UNSAVE_BUTTON)?.getAttribute("data-id") || null,
      ),

    async unsaveAlbum(id, csrfToken) {
      const { kind } = await post(`/collections/unsave/${encodeURIComponent(id)}`, csrfToken);
      return { kind };
    },

    async createCollection(albumId, name, csrfToken) {
      const form = await read(`${CREATE_DIALOG_PATH}/${encodeURIComponent(albumId)}`, (page) =>
        parseCreateForm(page, baseOrigin),
      );
      if (form.kind !== "ok") return { kind: form.kind, dialog: null };
      const { action, fields, nameField } = form.value;
      fields.set(nameField, name);
      return change(albumId, post(action, csrfToken, fields));
    },

    async isAlbumGone(albumId) {
      return (await get(`/a/${encodeURIComponent(albumId)}`)).kind === "gone";
    },
  };
}
