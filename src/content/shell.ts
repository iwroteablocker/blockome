/** What every part of the shell gets: the stored state, how to draw it, and what taps can do. */

import type { StorageState } from "../domain/ops";
import type { EromeRoute } from "../erome/routes";
import type { Action } from "./actions";
import type { Labels } from "./labels";
import type { AccountList } from "../domain/sync";
import type { SyncControl } from "./library/use-sync";

export type QueueTab = "albums" | "profiles" | "history";

/**
 * `activity` and `save` belong to an album on screen; `kept` shows what is left of one Erome has
 * removed.
 */
export type SheetState =
  | { type: "album"; albumId: string }
  | { type: "save"; albumId: string }
  | { type: "kept"; albumId: string }
  | { type: "rules" }
  | { type: "activity" }
  | { type: "queue"; tab?: QueueTab }
  | { type: "import" }
  | { type: "backup" };

/** A screen of the Library, over the list the browser loaded. */
export type Place =
  | { kind: "library" }
  | { kind: "collection"; id: string }
  | { kind: "tag"; tag: string }
  | { kind: "list"; list: AccountList };

/** Takes back what a notice reports. */
export type Undo = () => Promise<unknown>;

export type Shell = {
  state: StorageState;
  labels: Labels;
  sheet: SheetState | null;
  /** The album in the reel, `null` while a list is on screen. */
  albumId: string | null;
  /** The reel plays Next Up, so it goes on there and what it plays leaves the queue. */
  isFromQueue: boolean;
  /** The Library screen that is open, also while the reel covers it. */
  place: Place | null;
  sync: SyncControl;
  run(action: Action): void;
  notify(text: string, undo?: Undo | null): void;
  /** Opens the reel on an album, or moves the open reel on to it. */
  openAlbum(albumId: string): void;
  /** The same for an album of Next Up. */
  playQueued(albumId: string): void;
  leaveAlbum(): void;
  openPlace(place: Place): void;
  /** Back to the list, or from another list to Explore. */
  browse(): void;
  goTo(route: EromeRoute): void;
  goBack(): void;
  openSheet(sheet: SheetState): void;
  closeSheet(): void;
  showRaw(): void;
};

/** Over the reel a sheet takes the lower part, so the picture stays in view above it. */
export function sheetSize(shell: Shell): "half" | "tall" {
  return shell.albumId === null ? "tall" : "half";
}
