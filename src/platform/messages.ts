/** Runtime messages from extension pages and content scripts to the background page. */

import type { ImportCounts } from "../domain/import-links";
import type { LibraryFilter } from "../domain/library-query";
import type { Op } from "../domain/ops";
import type { Placement } from "../domain/queue";
import type { AlbumMeta } from "../domain/schema";
import type { SyncMode, SyncTally } from "../domain/sync";
import { accountOf } from "../erome/account";
import type { SaveDialog } from "../erome/collections";
import type { Creator, FollowResult } from "../erome/follow";
import type { Reaction, ReactResult } from "../erome/reactions";
import type { EromeResult, FailureKind } from "../erome/request";

export type OpRequest = { type: "bo:op"; op: Op };
/**
 * `preview` counts what an import would add without writing or closing anything. `closeTabs`
 * closes the open tabs showing a pasted link, never a window's front tab.
 */
export type PasteRequest = {
  type: "bo:paste";
  text: string;
  placement: Placement;
  preview: boolean;
  closeTabs: boolean;
};
/** `closeTabs` closes the tabs it imported; `skipActive` leaves each window's front tab alone. */
export type ScanRequest = {
  type: "bo:scan";
  placement: Placement;
  preview: boolean;
  closeTabs: boolean;
  skipActive: boolean;
};
/** A content script reports the page its tab loaded, for the opt-in background-tab catch. */
export type TabLoadedRequest = { type: "bo:tabLoaded"; url: string };

export type LibraryQueryRequest = { type: "bo:libraryQuery"; filter: LibraryFilter };
export type LibraryQueueRequest = {
  type: "bo:libraryQueue";
  filter: LibraryFilter;
  isShuffled: boolean;
  placement: Placement;
};
/**
 * Who the page asking was served to. The background sends nothing to Erome for a library that
 * mirrors someone else's account.
 */
type FromVisitor = { account?: string };
export type SaveReadRequest = FromVisitor & { type: "bo:saveRead"; albumId: string };
/**
 * `saved` is the state the user wants. `collectionId` is a collection's own id or that of the
 * Erome collection it mirrors. `csrfToken` comes from the page the user is on.
 */
export type SaveToggleRequest = FromVisitor & {
  type: "bo:saveToggle";
  albumId: string;
  collectionId: string;
  saved: boolean;
  csrfToken: string;
  meta?: AlbumMeta;
};
/** Makes a collection holding this album, here at once and then on Erome. */
export type SaveCreateRequest = FromVisitor & {
  type: "bo:saveCreate";
  albumId: string;
  name: string;
  csrfToken: string;
  meta?: AlbumMeta;
};
/** Sends the oldest change Erome has not confirmed yet, one per request. */
export type SaveSendRequest = FromVisitor & { type: "bo:saveSend"; csrfToken: string };
export type ReactRequest = FromVisitor & {
  type: "bo:react";
  albumId: string;
  reaction: Reaction;
  isOn: boolean;
  csrfToken: string;
  meta?: AlbumMeta;
};
/** `isStarred` is what becomes of the creator's star once Erome has confirmed. */
export type FollowRequest = FromVisitor & {
  type: "bo:follow";
  creator: Creator;
  isFollowing: boolean;
  isStarred: boolean;
  csrfToken: string;
};
/** Stars a creator or takes the star off, and once the account is synced, follows suit there. */
export type StarRequest = FromVisitor & {
  type: "bo:star";
  name: string;
  isStarred: boolean;
  csrfToken: string;
};
/** One step of a sync. `isStart` begins a run, or goes on with one that stopped. */
export type SyncRequest = FromVisitor & {
  type: "bo:sync";
  mode: SyncMode;
  isStart: boolean;
  csrfToken: string;
};
export type AdminTab = "rules" | "settings" | "backup";
export type OpenAdminRequest = { type: "bo:openAdmin"; tab: AdminTab };

export type BackgroundRequest =
  | OpRequest
  | PasteRequest
  | ScanRequest
  | TabLoadedRequest
  | LibraryQueryRequest
  | LibraryQueueRequest
  | SaveReadRequest
  | SaveToggleRequest
  | SaveCreateRequest
  | SaveSendRequest
  | ReactRequest
  | FollowRequest
  | StarRequest
  | SyncRequest
  | OpenAdminRequest;

/**
 * `inverse` undoes the import when sent back through `sendOp`. `tabs` counts the open tabs
 * showing an imported link, those a `closeTabs` import closes; `closedTabs` the ones closed.
 */
export type ImportResult = {
  counts: ImportCounts;
  inverse: Op | null;
  tabs: number;
  closedTabs: number;
};

/** `added` leaves out albums already queued; `inverse` undoes the whole step. */
export type LibraryQueueResult = { added: number; inverse: Op | null };

/**
 * How a change to a collection went. It holds on this device at once. `isConfirmed`: Erome's
 * dialog shows the wanted state too, or Erome has no part in it. `dialog` is what it shows now,
 * `null` when unknown. Until Erome confirms, a save is only on this device, and `inverse` undoes
 * the change there; undoing a confirmed one is another toggle.
 */
export type SaveOutcome = {
  kind: "ok" | FailureKind;
  isConfirmed: boolean;
  dialog: SaveDialog | null;
  isSavedOnDevice: boolean;
  inverse: Op | null;
};

/** `ok` when the change was sent, or needed no sending; `left` counts what still waits. */
export type SendResult = { kind: "ok" | FailureKind; left: number };

/**
 * How a star went. It holds on this device at once; `isFollowing` is what Erome holds now, `null`
 * when unknown or not asked. `inverse` undoes the star here.
 */
export type StarOutcome = {
  kind: "ok" | FailureKind;
  isFollowing: boolean | null;
  inverse: Op | null;
};

/** `more` asks for another step. After `stopped` or a failure the run waits for the user. */
export type SyncStep =
  { kind: "more" } | { kind: "stopped" | FailureKind } | { kind: "done"; tally: SyncTally };

/** What the background page answers to each request; the catch answers whether it caught. */
export type ResponseValue = {
  "bo:op": Op | null;
  "bo:paste": ImportResult;
  "bo:scan": ImportResult;
  "bo:tabLoaded": boolean;
  "bo:libraryQuery": string[];
  "bo:libraryQueue": LibraryQueueResult;
  "bo:saveRead": EromeResult<SaveDialog>;
  "bo:saveToggle": SaveOutcome;
  "bo:saveCreate": SaveOutcome;
  "bo:saveSend": SendResult;
  "bo:react": ReactResult;
  "bo:follow": FollowResult;
  "bo:star": StarOutcome;
  "bo:sync": SyncStep;
  "bo:openAdmin": true;
};

export type Response<T> = { ok: true; value: T } | { ok: false; error: string };

const REQUEST_TYPES = new Set<unknown>([
  "bo:op",
  "bo:paste",
  "bo:scan",
  "bo:tabLoaded",
  "bo:libraryQuery",
  "bo:libraryQueue",
  "bo:saveRead",
  "bo:saveToggle",
  "bo:saveCreate",
  "bo:saveSend",
  "bo:react",
  "bo:follow",
  "bo:star",
  "bo:sync",
  "bo:openAdmin",
] satisfies BackgroundRequest["type"][]);

export function isBackgroundRequest(message: unknown): message is BackgroundRequest {
  return (
    typeof message === "object" &&
    message !== null &&
    "type" in message &&
    REQUEST_TYPES.has(message.type)
  );
}

async function send<R extends BackgroundRequest>(request: R): Promise<ResponseValue[R["type"]]> {
  const response = (await browser.runtime.sendMessage(request)) as Response<
    ResponseValue[R["type"]]
  >;
  if (!response.ok) throw new Error(response.error);
  return response.value;
}

function visitor(): FromVisitor {
  const account = accountOf(document);
  return account.kind === "in" ? { account: account.name } : {};
}

/** Sends an op to the background store and resolves to its inverse; sending that is Undo. */
export function sendOp(op: Op): Promise<Op | null> {
  return send({ type: "bo:op", op });
}

/** Imports the album and profile links in any text into Next Up. */
export function pasteLinks(options: Omit<PasteRequest, "type">): Promise<ImportResult> {
  return send({ type: "bo:paste", ...options });
}

/** Imports the loaded Erome tabs into Next Up. */
export function scanTabs(options: Omit<ScanRequest, "type">): Promise<ImportResult> {
  return send({ type: "bo:scan", ...options });
}

/** Reports this tab's page; resolves true when the background-tab catch queued and closed it. */
export function reportTabLoaded(url: string): Promise<boolean> {
  return send({ type: "bo:tabLoaded", url });
}

/** Ids of the library albums matching a filter, in library order. */
export function queryLibrary(filter: LibraryFilter): Promise<string[]> {
  return send({ type: "bo:libraryQuery", filter });
}

/** Queues the library albums matching a filter into Next Up, in order or shuffled. */
export function queueLibrary(
  options: Omit<LibraryQueueRequest, "type">,
): Promise<LibraryQueueResult> {
  return send({ type: "bo:libraryQueue", ...options });
}

/** Reads the Save dialog Erome shows for an album. */
export function readSaveDialog(albumId: string): Promise<EromeResult<SaveDialog>> {
  return send({ type: "bo:saveRead", ...visitor(), albumId });
}

/** Puts an album in a collection or takes it out, here at once and then on Erome. */
export function toggleSave(options: Omit<SaveToggleRequest, "type">): Promise<SaveOutcome> {
  return send({ type: "bo:saveToggle", ...visitor(), ...options });
}

/** Makes a collection holding an album. */
export function saveToNew(options: Omit<SaveCreateRequest, "type">): Promise<SaveOutcome> {
  return send({ type: "bo:saveCreate", ...visitor(), ...options });
}

/** Sends one waiting change to Erome. */
export function sendNextSave(csrfToken: string): Promise<SendResult> {
  return send({ type: "bo:saveSend", ...visitor(), csrfToken });
}

/** Likes or reposts an album on Erome, or takes that back. */
export function react(options: Omit<ReactRequest, "type">): Promise<ReactResult> {
  return send({ type: "bo:react", ...visitor(), ...options });
}

/** Follows a creator on Erome or stops following them, and keeps their star in step. */
export function followCreator(options: Omit<FollowRequest, "type">): Promise<FollowResult> {
  return send({ type: "bo:follow", ...visitor(), ...options });
}

/** Stars a creator here, or takes the star off, and follows suit on a synced account. */
export function starCreator(options: Omit<StarRequest, "type">): Promise<StarOutcome> {
  return send({ type: "bo:star", ...visitor(), ...options });
}

/** Has the background take one step of a sync, once Erome has had its pause. */
export function syncStep(options: Omit<SyncRequest, "type">): Promise<SyncStep> {
  return send({ type: "bo:sync", ...visitor(), ...options });
}

/** Opens the add-on's own page in a new tab. */
export function openAdmin(tab: AdminTab): Promise<true> {
  return send({ type: "bo:openAdmin", tab });
}
