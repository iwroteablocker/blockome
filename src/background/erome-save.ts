/** Changes the user's Erome account and keeps this device in step. Saves land here first. */

import { allUnsynced, findCollection, isDeviceOnly } from "../domain/collection-sync";
import { saveOnDeviceOp } from "../domain/library";
import { eromeOf, libraryOf } from "../domain/ops";
import type { Op } from "../domain/ops";
import { normalizeText } from "../domain/rules";
import { KEYS } from "../domain/schema";
import type { AlbumMeta, Library, LocalCollection } from "../domain/schema";
import type { ChangeResult, CollectionsClient, SaveDialog } from "../erome/collections";
import type { FollowClient, FollowResult } from "../erome/follow";
import type { ReactionsClient, ReactResult } from "../erome/reactions";
import type { EromeResult } from "../erome/request";
import type {
  FollowRequest,
  ReactRequest,
  SaveCreateRequest,
  SaveOutcome,
  SaveReadRequest,
  SaveSendRequest,
  SaveToggleRequest,
  SendResult,
} from "../platform/messages";
import type { Store } from "./store";

type Request<T> = Omit<T, "type">;

export type Saver = {
  /** Reads an album's Save dialog and mirrors what it shows. */
  read(
    client: CollectionsClient,
    request: Request<SaveReadRequest>,
  ): Promise<EromeResult<SaveDialog>>;
  toggle(client: CollectionsClient, request: Request<SaveToggleRequest>): Promise<SaveOutcome>;
  create(client: CollectionsClient, request: Request<SaveCreateRequest>): Promise<SaveOutcome>;
  sendNext(client: CollectionsClient, request: Request<SaveSendRequest>): Promise<SendResult>;
  react(client: ReactionsClient, request: Request<ReactRequest>): Promise<ReactResult>;
  follow(client: FollowClient, request: Request<FollowRequest>): Promise<FollowResult>;
};

/** One album's wanted place in one collection. */
type Change = { albumId: string; collectionId: string; saved: boolean; csrfToken: string };
/** `isReversed`: the user took the change back before it was sent, so nothing was. */
type Reached = ChangeResult & { isConfirmed: boolean; isReversed?: true };

/** Whether Erome has no part in this change. A save makes a collection there that lacks one. */
const isLocalChange = (collection: LocalCollection | undefined, saved: boolean) =>
  isDeviceOnly(collection) || (!saved && collection !== undefined && !collection.eromeId);

export function createSaver(store: Store, newId: () => string): Saver {
  let tail: Promise<unknown> = Promise.resolve();

  /** One conversation with Erome at a time, so an older read never overwrites a newer one. */
  function inTurn<T>(task: () => Promise<T>): Promise<T> {
    const run = tail.then(task);
    tail = run.catch(() => undefined);
    return run;
  }

  const readLibrary = async (): Promise<Library> => libraryOf(await store.read([KEYS.library]));

  async function read(client: CollectionsClient, albumId: string) {
    const result = await client.fetchSaveModal(albumId);
    if (result.kind === "ok") {
      await store.dispatch({ type: "cacheSaveDialog", albumId, dialog: result.value });
    } else if (result.kind === "gone") {
      await store.dispatch({ type: "albumGone", albumId });
    }
    return result;
  }

  /**
   * The endpoint flips whatever it finds, so the dialog is read first and nothing is sent when
   * Erome already holds the wanted state: a second tap or a repeat after a lost answer is safe.
   * Reading can also find the Erome twin of a collection made here; without one, saving makes it.
   * A collection this account does not have cannot take the change, which goes on waiting.
   *
   * `isRecorded`: the library held the wish when it was made, so a library that says otherwise
   * now has a newer one. The older change is then not sent: it would flip Erome the wrong way,
   * and the answer would overwrite the newer wish.
   */
  async function reach(
    client: CollectionsClient,
    change: Change,
    isRecorded: boolean,
  ): Promise<Reached> {
    const { albumId, collectionId, saved, csrfToken } = change;
    const eromeIdNow = async () => {
      const collection = findCollection(await readLibrary(), collectionId);
      return collection ? collection.eromeId : collectionId;
    };
    const holds = async (dialog: SaveDialog | null) => {
      const eromeId = await eromeIdNow();
      if (!dialog || eromeId === undefined) return false;
      return dialog.savedIn.includes(eromeId) === saved;
    };

    const before = await read(client, albumId);
    if (before.kind !== "ok") return { kind: before.kind, dialog: null, isConfirmed: false };
    const { collections, albumNumber = "" } = before.value;
    const eromeId = await eromeIdNow();
    if (eromeId !== undefined && !collections.some(({ id }) => id === eromeId)) {
      return { kind: "missing", dialog: before.value, isConfirmed: false };
    }
    if (await holds(before.value)) {
      return { kind: "ok", dialog: before.value, isConfirmed: true };
    }
    if (isRecorded && (await isReversed(change))) {
      return { kind: "ok", dialog: before.value, isConfirmed: false, isReversed: true };
    }
    const name = findCollection(await readLibrary(), collectionId)?.name ?? collectionId;
    const after = await (eromeId === undefined
      ? client.createCollection(albumId, name, csrfToken)
      : client.toggleAlbumInCollection(eromeId, { id: albumId, number: albumNumber }, csrfToken));
    await mirrorAnswer(change, after.dialog, isRecorded);
    return { ...after, isConfirmed: await holds(after.dialog) };
  }

  /** Whether a later tap, or an Undo, has taken the change back. */
  async function isReversed({ albumId, collectionId, saved }: Change): Promise<boolean> {
    const collection = findCollection(await readLibrary(), collectionId);
    return (collection?.albums.includes(albumId) ?? false) !== saved;
  }

  /**
   * Mirrors what Erome answered to a change. A wish reversed while it was under way is put back:
   * in a collection Erome has only just made, it could not be marked as pending when it was made.
   */
  async function mirrorAnswer(change: Change, dialog: SaveDialog | null, isRecorded: boolean) {
    const { albumId, collectionId, saved } = change;
    // Both queue on the store at once, so no tap lands between the question and the mirroring.
    const [wasReversed] = await Promise.all([
      isRecorded && isReversed(change),
      store.dispatch(
        dialog
          ? { type: "cacheSaveDialog", albumId, dialog }
          : { type: "forgetSavedAlbum", albumId },
      ),
    ]);
    if (!wasReversed) return;
    const id = findCollection(await readLibrary(), collectionId)?.id;
    if (id === undefined) return;
    await store.dispatch({
      type: "collectionWant",
      id,
      albumId,
      isWanted: !saved,
      isPending: true,
    });
  }

  /** The change on this device. `undefined` when the collection is not known here. */
  async function want(
    { albumId, collectionId, saved }: Change,
    meta: AlbumMeta | undefined,
  ): Promise<Op | null | undefined> {
    const collection = findCollection(await readLibrary(), collectionId);
    if (!collection) return undefined;
    const ops: Op[] = [
      { type: "collectionWant", id: collection.id, albumId, isWanted: saved, isPending: true },
    ];
    if (saved && meta) ops.push({ type: "libraryRemember", albumId, meta });
    return store.dispatch({ type: "batch", ops });
  }

  async function save(
    client: CollectionsClient,
    change: Change,
    meta: AlbumMeta | undefined,
    done: Op | null | undefined,
  ): Promise<SaveOutcome> {
    const { albumId, saved } = change;
    const { kind, dialog, isConfirmed } = await reach(client, change, done !== undefined);
    const isSavedOnDevice = saved && !isConfirmed;
    if (isConfirmed) {
      if (saved && meta) await store.dispatch({ type: "libraryRemember", albumId, meta });
      return { kind, isConfirmed, dialog, isSavedOnDevice, inverse: null };
    }
    // The first read may have brought in the collection this save is meant for.
    let inverse = done;
    if (inverse === undefined) inverse = await want(change, meta);
    if (inverse === undefined && saved) {
      inverse = await store.dispatch(saveOnDeviceOp(albumId, meta));
    }
    return { kind, isConfirmed, dialog, isSavedOnDevice, inverse: inverse ?? null };
  }

  async function toggle(client: CollectionsClient, request: Request<SaveToggleRequest>) {
    const { meta, ...change } = request;
    const done = await want(change, meta);
    const collection = findCollection(await readLibrary(), change.collectionId);
    if (isLocalChange(collection, change.saved)) {
      const inverse = done ?? null;
      return {
        kind: "ok",
        isConfirmed: true,
        dialog: null,
        isSavedOnDevice: false,
        inverse,
      } as const;
    }
    return inTurn(() => save(client, change, meta, done));
  }

  /** A name already in use means that collection, as the user sees only one list. */
  async function create(client: CollectionsClient, request: Request<SaveCreateRequest>) {
    const { albumId, csrfToken, meta } = request;
    const name = request.name.trim();
    const known = (await readLibrary()).collections.find(
      (entry) => normalizeText(entry.name) === normalizeText(name),
    );
    const change = { albumId, collectionId: known?.id ?? newId(), saved: true, csrfToken };
    if (known) return toggle(client, meta ? { ...change, meta } : change);
    const made = await store.dispatch({
      type: "createCollection",
      id: change.collectionId,
      name,
    });
    const saved = await want(change, meta);
    const ops = [saved, made].filter((op) => op != null);
    return inTurn(() => save(client, change, meta, { type: "batch", ops }));
  }

  /** Changes for collections the last dialog did not offer come last: they may hold up nothing. */
  async function nextUnsynced() {
    const state = await store.read([KEYS.library, KEYS.erome]);
    const offered = new Set(eromeOf(state).collections.map(({ id }) => id));
    const waiting = allUnsynced(libraryOf(state));
    return (
      waiting.find(({ collection: { eromeId } }) => !eromeId || offered.has(eromeId)) ?? waiting[0]
    );
  }

  async function sendNext(
    client: CollectionsClient,
    { csrfToken }: Request<SaveSendRequest>,
  ): Promise<SendResult> {
    const next = await nextUnsynced();
    if (!next) return { kind: "ok", left: 0 } as const;
    const { collection, albumId, isWanted: saved } = next;
    const change = { albumId, collectionId: collection.id, saved, csrfToken };
    const { kind, isConfirmed, isReversed } = await reach(client, change, true);
    if (kind === "missing") {
      // That dialog may have shown which of the others this account can take.
      const other = await nextUnsynced();
      if (other?.albumId !== albumId || other.collection.id !== collection.id) {
        return sendNext(client, { csrfToken });
      }
    }
    // An album Erome has removed would otherwise block everything queued up behind it.
    const isGone =
      !isConfirmed &&
      (kind === "gone" || (kind === "network" && (await client.isAlbumGone(albumId))));
    if (isGone) await store.dispatch({ type: "albumGone", albumId });
    const left = allUnsynced(await readLibrary()).length;
    if (isConfirmed || isReversed || isGone) return { kind: "ok", left } as const;
    return { kind: kind === "ok" ? "network" : kind, left } as const;
  }

  /** Only what Erome shows is recorded, so a like on the cards is one Erome has. */
  async function react(client: ReactionsClient, request: Request<ReactRequest>) {
    const { albumId, reaction, isOn, csrfToken, meta } = request;
    const result = await client.react(albumId, reaction, isOn, csrfToken);
    if (result.isOn !== null) {
      const reactions = { [reaction]: result.isOn };
      const ops: Op[] = [{ type: "mirrorReactions", albumId, reactions }];
      if (meta) ops.push({ type: "libraryRemember", albumId, meta });
      await store.dispatch({ type: "batch", ops });
    } else if (result.kind === "gone") {
      await store.dispatch({ type: "albumGone", albumId });
    }
    return result;
  }

  async function follow(client: FollowClient, request: Request<FollowRequest>) {
    const { creator, isFollowing, isStarred, csrfToken } = request;
    const result = await client.setFollowing(creator, isFollowing, csrfToken);
    if (result.isFollowing === isFollowing) {
      await store.dispatch({
        type: isStarred ? "libraryAdd" : "libraryRemove",
        list: { kind: "starredCreators" },
        items: [creator.name],
      });
    }
    return result;
  }

  return {
    read: (client, { albumId }) => inTurn(() => read(client, albumId)),
    toggle,
    create,
    sendNext: (client, request) => inTurn(() => sendNext(client, request)),
    react: (client, request) => inTurn(() => react(client, request)),
    follow: (client, request) => inTurn(() => follow(client, request)),
  };
}
