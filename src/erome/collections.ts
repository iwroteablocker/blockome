/** Client for Erome's Save endpoints: reads the dialogs and sends the page's own requests. */

import { createRequester, NEED_ACCOUNT } from "./request";
import type { EromeResult, FailureKind, RequestDeps } from "./request";

const SAVE_ROW = "input.checkbox-collection";
const UNSAVE_BUTTON = ".unsave-album-action[data-id]";
/** On every Save dialog, with or without collections. It names the album by its id. */
const NEW_COLLECTION = ".new-collection[data-album]";
const CREATE_FORM = "form#newCollectionFromAlbum";
/** The form names no address: Erome's script knows where it goes. */
const CREATE_PATH = "/collections/create-from-album";
const CREATE_ALBUM_FIELD = "album_id";
const CREATE_NAME_FIELD = "name";

/**
 * One album's Save dialog: every Erome collection, and the ids of those holding the album.
 * `albumNumber` is Erome's internal number for the album, which only the rows of the dialog tell;
 * without a collection there is no row, and nothing to use it for.
 */
export type SaveDialog = {
  collections: { id: string; name: string }[];
  savedIn: string[];
  albumNumber?: string;
};

/** An album by the id in its address and by the number `add-album` knows it by. */
export type AlbumRef = { id: string; number: string };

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
    album: AlbumRef,
    csrfToken: string,
  ): Promise<ChangeResult>;
  /** The album's number, which `unsaveAlbum` takes. */
  fetchUnsaveModal(albumId: string): Promise<EromeResult<string>>;
  unsaveAlbum(albumNumber: string, csrfToken: string): Promise<{ kind: "ok" | FailureKind }>;
  /** Fills in the dialog Erome serves for creating a collection from an album, and submits it. */
  createCollection(albumId: string, name: string, csrfToken: string): Promise<ChangeResult>;
  /** True only when Erome says it has removed the album. */
  isAlbumGone(albumId: string): Promise<boolean>;
};

/** Parsed value, or `null` for markup the parser does not know. */
type Parser<T> = (page: Document) => T | null;

function rowName(row: HTMLInputElement): string {
  const label = row.labels?.[0] ?? row.parentElement;
  return (label?.textContent ?? "").replace(/\s+/g, " ").trim();
}

/**
 * One unreadable row, or one about another album, rejects the whole dialog: a partial read would
 * be cached as the truth.
 */
function parseSaveDialog(page: Document, albumId: string): SaveDialog | null {
  if (page.querySelector(NEW_COLLECTION)?.getAttribute("data-album") !== albumId) return null;
  const dialog: SaveDialog = { collections: [], savedIn: [] };
  for (const row of page.querySelectorAll<HTMLInputElement>(SAVE_ROW)) {
    const { collection: id, album: number } = row.dataset;
    if (!id || !number || number !== (dialog.albumNumber ?? number)) return null;
    dialog.albumNumber = number;
    dialog.collections.push({ id, name: rowName(row) || id });
    if (row.checked) dialog.savedIn.push(id);
  }
  return dialog;
}

/** The form's hidden fields: the album's number, and a token of Erome's own. */
function parseCreateForm(page: Document): URLSearchParams | null {
  const fields = new URLSearchParams();
  const inputs = page.querySelectorAll(`${CREATE_FORM} input[type="hidden"][name]`);
  for (const input of inputs) {
    fields.set(input.getAttribute("name") ?? "", input.getAttribute("value") ?? "");
  }
  return fields.get(CREATE_ALBUM_FIELD) ? fields : null;
}

export function createCollectionsClient(deps: RequestDeps): CollectionsClient {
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

    toggleAlbumInCollection: (collectionId, album, csrfToken) =>
      change(
        album.id,
        post(
          `/c/${encodeURIComponent(collectionId)}/add-album`,
          csrfToken,
          new URLSearchParams({ album_id: album.number }),
        ),
      ),

    fetchUnsaveModal: (albumId) =>
      read(
        `/collections/modal/unsave/${encodeURIComponent(albumId)}`,
        (page) => page.querySelector(UNSAVE_BUTTON)?.getAttribute("data-id") || null,
      ),

    async unsaveAlbum(albumNumber, csrfToken) {
      const path = `/collections/unsave/${encodeURIComponent(albumNumber)}`;
      const { kind } = await post(path, csrfToken);
      return { kind };
    },

    async createCollection(albumId, name, csrfToken) {
      const path = `/collections/modal/create/${encodeURIComponent(albumId)}`;
      const form = await read(path, parseCreateForm);
      if (form.kind !== "ok") return { kind: form.kind, dialog: null };
      form.value.set(CREATE_NAME_FIELD, name);
      return change(albumId, post(CREATE_PATH, csrfToken, form.value));
    },

    async isAlbumGone(albumId) {
      return (await get(`/a/${encodeURIComponent(albumId)}`)).kind === "gone";
    },
  };
}
