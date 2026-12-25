/** Storage keys and the value shapes stored under them (schema 9). */

import type { SCHEMA_VERSION } from "../config/tunables";
import { DEFAULT_HIGHLIGHT_COLOR, HISTORY_SHARD_COUNT } from "../config/tunables";
import { hashText } from "./hash";
import type { Rule } from "./rules";
import type { SyncState } from "./sync";

export const KEYS = {
  schema: "bo:schema",
  settings: "bo:settings",
  rules: "bo:rules",
  library: "bo:lib",
  erome: "bo:erome",
  snapshots: "bo:snapshots",
  dev: "bo:dev",
  queue: "bo:queue",
  tags: "bo:tags",
  queueHistory: "bo:queueHistory",
  sync: "bo:sync",
} as const;

/** v0.8.0 keys. Read for migration and the 0.8.0 backup; never written or removed. */
export const LEGACY_KEYS = { config: "feedFilterConfig", history: "feedFilterHistory" } as const;

export type Settings = {
  enabled: boolean;
  videosOnly: boolean;
  hiddenMode: "hide" | "dim";
  marks: { seen: boolean; opened: boolean };
  highlight: { color: string; strength: number };
  /**
   * `random` picks the next album at random; `catchBackgroundTabs` queues and closes them.
   * `skipOpened` passes over albums opened after they were queued; missing means on.
   */
  nextUp: { random: boolean; catchBackgroundTabs: boolean; skipOpened?: boolean };
  /** Surface of the shell's bars: `flat` drops the blur. Missing on installs older than the shell. */
  glass?: "blur" | "flat";
  /** How the reel places clips of each shape. Missing until the user first picks Fill. */
  reelFit?: ReelFit;
  /** Whether a clip that ends moves the reel on. Off, it starts over. Missing means on. */
  reelAutoplay?: boolean;
  /** Whether opening the Library looks once a day for what is new on Erome. Missing means on. */
  dailySync?: boolean;
};

/** `fit` shows the whole picture, `fill` crops it to the screen. */
export type FitMode = "fit" | "fill";
export type ReelFit = { portrait: FitMode; landscape: FitMode };

export const DEFAULT_SETTINGS: Settings = {
  enabled: true,
  videosOnly: true,
  hiddenMode: "hide",
  marks: { seen: true, opened: true },
  highlight: { color: DEFAULT_HIGHLIGHT_COLOR, strength: 3 },
  nextUp: { random: false, catchBackgroundTabs: false },
};

export function fitOf(settings: Settings): ReelFit {
  return settings.reelFit ?? { portrait: "fit", landscape: "fit" };
}

export function isAutoplaying(settings: Settings): boolean {
  return settings.reelAutoplay ?? true;
}

export function isSyncingDaily(settings: Settings): boolean {
  return settings.dailySync ?? true;
}

export function isSkippingOpened({ nextUp }: Settings): boolean {
  return nextUp.skipOpened ?? true;
}

export type RulesDoc = { rules: Rule[] };

/** Mark ladder: an album only moves up from seen to opened. */
export const MARK = { seen: 1, opened: 2 } as const;
export type MarkState = (typeof MARK)[keyof typeof MARK];
/** Stored as a tuple to keep 50,000 marks small: [state, epoch ms]. */
export type Mark = [MarkState, number];
export type HistoryShard = Record<string, Mark>;

/**
 * A collection as the user sees it, kept on this device. With an `eromeId` it mirrors that Erome
 * collection, and `pending` lists the albums added or removed here that Erome has yet to confirm.
 * `scope: "device"` keeps one off Erome altogether until the user sends it there.
 */
export type LocalCollection = {
  id: string;
  name: string;
  albums: string[];
  createdAt: number;
  eromeId?: string;
  pending?: string[];
  scope?: "device";
};

/**
 * Things the user keeps locally: collections, per-album tags, starred creators, pinned tags.
 * `albumMeta` is what pages showed of the saved albums: it filters without a fetch, and it is
 * what is left of an album Erome removes. `liked` and `reposted` are the albums Erome has shown to
 * be so, newest last; one missing there may also just not have been looked at. `saved` is the same
 * for Erome's own Saved list, which holds albums of collections and others. `followed` are the
 * creators Erome has shown to be followed, and `followPending` those whose star, or lack of one,
 * it has yet to be told; a missing list is an empty one.
 */
export type Library = {
  collections: LocalCollection[];
  albumTags: Record<string, string[]>;
  starredCreators: string[];
  pinnedTags: string[];
  albumMeta: Record<string, AlbumMeta>;
  liked: string[];
  reposted: string[];
  saved?: string[];
  followed?: string[];
  followPending?: string[];
};

export const EMPTY_LIBRARY: Library = {
  collections: [],
  albumTags: {},
  starredCreators: [],
  pinnedTags: [],
  albumMeta: {},
  liked: [],
  reposted: [],
};

/**
 * Read cache of the user's Erome collections. Erome stays the source of truth. `saved` holds
 * the collection ids of each album whose Save dialog was read; a missing album is unknown.
 */
export type EromeCache = {
  collections: { id: string; name: string }[];
  saved: Record<string, string[]>;
  readAt: number;
};

export const EMPTY_EROME: EromeCache = { collections: [], saved: {}, readAt: 0 };

/**
 * Tags Erome's album pages have shown, newest last. Erome's grids show none, so this is all a
 * tag rule can match besides `Library.albumTags`. An album without an entry is unknown.
 */
export type TagCache = { albums: [albumId: string, tags: string[]][] };

export const EMPTY_TAGS: TagCache = { albums: [] };

export type Snapshot = { at: number; reason: string; rules: Rule[]; settings: Settings };

/**
 * What a card or album page already showed about an album. Nothing ever fetches it. `goneAt` is
 * when Erome was found to have removed the album.
 */
export type AlbumMeta = {
  title: string;
  creator: string;
  videos: number;
  images: number;
  cover?: string;
  tags?: string[];
  goneAt?: number;
};

/** An album waiting in Next Up; `at` is when it was queued. */
export type QueuedAlbum = { id: string; at: number; meta?: AlbumMeta };

/** A creator waiting in Next Up; `name` keeps the case it was queued with. */
export type QueuedProfile = { name: string; at: number };

/** Pending rows only: seen and opened state lives in the history marks. */
export type Queue = { albums: QueuedAlbum[]; profiles: QueuedProfile[] };

export const EMPTY_QUEUE: Queue = { albums: [], profiles: [] };

/** `played` for a profile means its page was opened. */
export type QueueOutcome = "played" | "skipped" | "removed";
/** A row that left Next Up, as it was queued. */
export type LeftRow = { outcome: QueueOutcome; at: number } & (
  { list: "albums"; row: QueuedAlbum } | { list: "profiles"; row: QueuedProfile }
);
/** Newest first. */
export type QueueHistory = { entries: LeftRow[] };

export const EMPTY_QUEUE_HISTORY: QueueHistory = { entries: [] };

/** Dev-build state. Release builds never read it. */
export type DevState = { censored: boolean };

/** Every storage key a schema-9 install may hold, by value type. */
export type StoredValues = {
  [KEYS.schema]: typeof SCHEMA_VERSION;
  [KEYS.settings]: Settings;
  [KEYS.rules]: RulesDoc;
  [KEYS.library]: Library;
  [KEYS.erome]: EromeCache;
  [KEYS.snapshots]: Snapshot[];
  [KEYS.dev]: DevState;
  [KEYS.queue]: Queue;
  [KEYS.tags]: TagCache;
  [KEYS.queueHistory]: QueueHistory;
  [KEYS.sync]: SyncState;
};

/** History shard key for an album id. The hash is part of the stored format; never change it. */
export function shardKey(albumId: string): string {
  return shardKeyAt(hashText(albumId) % HISTORY_SHARD_COUNT);
}

export function shardKeyAt(index: number): string {
  return `bo:hist:${index.toString(16).padStart(2, "0")}`;
}

export const ALL_SHARD_KEYS: readonly string[] = Array.from(
  { length: HISTORY_SHARD_COUNT },
  (_, index) => shardKeyAt(index),
);
