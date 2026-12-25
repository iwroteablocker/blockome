/** Where the sync with the user's Erome account stands: a cursor any page can go on from. */

import { SYNC_REFRESH_MS } from "../config/tunables";

/** The lists of albums an account has beside its collections. */
export type AccountList = "saved" | "liked" | "reposted";

/**
 * One thing left to read or send. `next` is the page to ask for, `null` for the first; `seen` is
 * every album id the job has read, newest first.
 */
export type SyncJob =
  | { kind: "index"; next: string | null; rows: CollectionRow[] }
  /** The way round an index block-ome cannot read: any saved album's Save dialog names them all. */
  | { kind: "saved" }
  | { kind: "dialog"; albumId: string }
  /** `isUnlisted`: a whole index of this account left it out, so it may be gone from Erome. */
  | ({ kind: "collection"; eromeId: string; isUnlisted: boolean } & Scan)
  | ({ kind: "list"; list: AccountList } & Scan)
  | { kind: "following"; next: string | null; pages: number }
  /** Asks about one album a scan did not come across. */
  | { kind: "verify"; albumId: string; ask: ("page" | "dialog")[] }
  | { kind: "send" };
/** `isPartial`: a card could not be read, so what is missing proves nothing. */
export type Scan = { next: string | null; seen: string[]; isPartial: boolean };

export type CollectionRow = { id: string; name: string };

/** An album a sync took out of a collection, because Erome says it is no longer in it. */
export type TakenOut = { collectionId: string; albumId: string };

/** `cleared` counts saves, likes and reposts taken back on Erome; `skipped` what could not be read. */
export type SyncTally = {
  added: number;
  removed: TakenOut[];
  cleared: number;
  skipped: number;
};

/** `full` reads every page and checks what is missing; `refresh` stops at what it knows. */
export type SyncMode = "full" | "refresh";

/** `jobs[0]` is the one under way. `failed`: Erome did not answer it once already. */
export type SyncRun = {
  mode: SyncMode;
  startedAt: number;
  jobs: SyncJob[];
  failed: boolean;
  done: number;
  collections: number;
  checks: number;
  tally: SyncTally;
};

export type SyncState = {
  /** Whose library this is: the Erome user of the first sync. */
  account: string | null;
  run: SyncRun | null;
  /** The user or a failure stopped the run, which waits for the user to go on. */
  isStopped: boolean;
  /** The end of the last full sync and of the last one of either kind; 0 before the first. */
  fullAt: number;
  refreshAt: number;
  /** Erome's wait page came up: nothing is asked before this time. */
  pausedUntil: number;
  last: ({ at: number } & SyncTally) | null;
};

export const EMPTY_SYNC: SyncState = {
  account: null,
  run: null,
  isStopped: false,
  fullAt: 0,
  refreshAt: 0,
  pausedUntil: 0,
  last: null,
};

const FIRST_PAGE = { next: null, seen: [], isPartial: false };

export function newRun(mode: SyncMode, now: number): SyncRun {
  return {
    mode,
    startedAt: now,
    jobs: [
      { kind: "index", next: null, rows: [] },
      { kind: "list", list: "saved", ...FIRST_PAGE },
      { kind: "list", list: "liked", ...FIRST_PAGE },
      { kind: "list", list: "reposted", ...FIRST_PAGE },
      { kind: "following", next: null, pages: 0 },
      { kind: "send" },
    ],
    failed: false,
    done: 0,
    collections: 0,
    checks: 0,
    tally: { added: 0, removed: [], cleared: 0, skipped: 0 },
  };
}

export function collectionJob(eromeId: string, isUnlisted: boolean): SyncJob {
  return { kind: "collection", eromeId, isUnlisted, ...FIRST_PAGE };
}

/** The run with its first job replaced by `jobs`, none meaning that it is done. */
export function withJobs(run: SyncRun, jobs: readonly SyncJob[]): SyncRun {
  const done = run.done + (jobs.length === 0 ? 1 : 0);
  return { ...run, jobs: [...jobs, ...run.jobs.slice(1)], failed: false, done };
}

export function tallied(run: SyncRun, change: Partial<SyncTally>): SyncRun {
  return { ...run, tally: { ...run.tally, ...change } };
}

/** Erome treats names of any case as one. */
export function isOtherAccount({ account }: SyncState, name: string): boolean {
  return account !== null && account.toLowerCase() !== name.toLowerCase();
}

/** From the first full sync on, a star and a follow on Erome go together. */
export function areStarsLinked({ fullAt }: SyncState): boolean {
  return fullAt > 0;
}

/** Whether opening the Library should look for what is new, or go on doing so. */
export function isRefreshDue(sync: SyncState, now: number): boolean {
  if (sync.fullAt === 0 || sync.pausedUntil > now) return false;
  if (sync.run) return sync.run.mode === "refresh";
  return now - sync.refreshAt >= SYNC_REFRESH_MS;
}

const LIST_STAGES: Record<AccountList, string> = {
  saved: "Your saved albums",
  liked: "Your likes",
  reposted: "Your reposts",
};

/** What a run is doing, in the words of its progress line. */
export function stageOf({ jobs, collections, checks }: SyncRun): string {
  const left = (kind: SyncJob["kind"]) => jobs.filter((job) => job.kind === kind).length;
  const [job] = jobs;
  switch (job?.kind) {
    case "collection":
      return `Collection ${collections - left("collection") + 1} of ${collections}`;
    case "list":
      return LIST_STAGES[job.list];
    case "following":
      return "Creators you follow";
    case "verify":
      return `Checking album ${checks - left("verify") + 1} of ${checks}`;
    case "send":
      return "Sending what waits here";
    default:
      return "Your list of collections";
  }
}
