/** The jobs of a sync with Erome: what each one asks, and what its answer means for the library. */

import { SYNC_CHECK_LIMIT, SYNC_FEED_PAGES } from "../config/tunables";
import type { MirrorOp } from "../domain/account-mirror";
import { findCollection, isGone } from "../domain/collection-sync";
import { keptAlbums } from "../domain/library-query";
import { libraryOf, syncOf } from "../domain/ops";
import type { Op } from "../domain/ops";
import { normalizeText } from "../domain/rules";
import { KEYS } from "../domain/schema";
import type { Library } from "../domain/schema";
import { collectionJob, isOtherAccount, tallied, withJobs } from "../domain/sync";
import type { CollectionRow, Scan, SyncJob, SyncRun, SyncState } from "../domain/sync";
import type { AccountClient, AccountResult, GridPage } from "../erome/account-pages";
import type { FailureKind } from "../erome/request";
import type { Saver } from "./erome-save";
import type { SendClients, SendNext } from "./erome-send";
import type { Store } from "./store";

export type SyncClients = SendClients & { account: AccountClient };

type Job<K extends SyncJob["kind"]> = Extract<SyncJob, { kind: K }>;
/**
 * What a step came to: `run` as it goes on, with the `ops` to write beside it. A `halt` leaves the
 * job for later, a `skip` gives it up.
 */
export type Outcome = { run: SyncRun; ops?: Op[] } | { halt: FailureKind } | { skip: true };

/** The page's `ok` value, or how a page that is not one ends the step. */
function failureOf(kind: FailureKind): Outcome {
  return kind === "missing" || kind === "gone" || kind === "unreadable"
    ? { skip: true }
    : { halt: kind };
}

/** Does the first job of a run. For a task that already has its turn with Erome. */
export type Work = (clients: SyncClients, run: SyncRun, csrfToken: string) => Promise<Outcome>;

export function createWork(store: Store, saver: Saver, sendNext: SendNext): Work {
  const readLibrary = async (): Promise<Library> => libraryOf(await store.read([KEYS.library]));
  const readSync = async (): Promise<SyncState> => syncOf(await store.read([KEYS.sync]));

  /** The first page read says whose library this is; from then on any other account is refused. */
  async function fromAccount<T>(asked: Promise<AccountResult<T>>): Promise<AccountResult<T>> {
    const result = await asked;
    if (result.account === undefined) return result;
    const sync = await readSync();
    if (isOtherAccount(sync, result.account)) return { kind: "other_account" };
    if (sync.account === null) {
      await store.dispatch({ type: "setSync", patch: { account: result.account } });
    }
    return result;
  }

  /** What to do about the collections, now that Erome's are known. */
  async function planCollections(
    run: SyncRun,
    rows: CollectionRow[],
    isWhole: boolean,
  ): Promise<Outcome> {
    const { fullAt } = await readSync();
    const listed = new Set(rows.map(({ id }) => id));
    const unlisted = (await readLibrary()).collections.flatMap(({ eromeId }) =>
      eromeId === undefined || listed.has(eromeId) ? [] : [eromeId],
    );
    const jobs = [...listed].map((id) => collectionJob(id, false));
    if (run.mode === "full") jobs.push(...unlisted.map((id) => collectionJob(id, isWhole)));
    const next = withJobs(run, []);
    return {
      run: { ...next, jobs: [...jobs, ...next.jobs], collections: jobs.length },
      ops: [{ type: "mirrorIndex", rows, isFirst: fullAt === 0 }],
    };
  }

  async function readIndex(client: AccountClient, run: SyncRun, job: Job<"index">) {
    const page = await fromAccount(client.fetchIndex(job.next));
    if (page.kind === "unreadable" || page.kind === "missing") {
      return { run: withJobs(run, [{ kind: "saved" }]) };
    }
    if (page.kind !== "ok") return failureOf(page.kind);
    const known = new Set(job.rows.map(({ id }) => id));
    const fresh = page.value.rows.filter(({ id }) => !known.has(id));
    const rows = [...job.rows, ...fresh];
    const { next } = page.value;
    if (next === null || fresh.length === 0) return planCollections(run, rows, true);
    return { run: withJobs(run, [{ ...job, next, rows }]) };
  }

  /**
   * Any album will do to open a Save dialog on, but opening one may itself save the album, so it
   * has to be one that is saved already.
   */
  async function findSaved(client: AccountClient, run: SyncRun): Promise<Outcome> {
    const page = await fromAccount(client.fetchList("saved", "", null));
    const isUnreadable = page.kind === "unreadable" || page.kind === "missing";
    if (page.kind !== "ok" && !isUnreadable) return failureOf(page.kind);
    const library = await readLibrary();
    const albumId =
      (page.kind === "ok" ? page.value.albums[0]?.id : undefined) ??
      library.collections
        .filter(({ eromeId }) => eromeId !== undefined)
        .flatMap(({ albums }) => albums)
        .find((id) => !isGone(library, id));
    if (albumId === undefined) return planCollections(run, [], false);
    return { run: withJobs(run, [{ kind: "dialog", albumId }]) };
  }

  async function readDialog(clients: SyncClients, run: SyncRun, { albumId }: Job<"dialog">) {
    const dialog = await saver.now.read(clients.collections, albumId);
    if (dialog.kind === "ok") return planCollections(run, dialog.value.collections, false);
    const isUseless = dialog.kind === "gone" || (dialog.kind === "network" && run.failed);
    return isUseless ? planCollections(run, [], false) : { halt: dialog.kind };
  }

  /** Albums to ask about one by one, as far as this run still may. */
  function withChecks(
    run: SyncRun,
    suspects: readonly string[],
    ask: Job<"verify">["ask"],
  ): SyncRun {
    const planned = new Map(
      run.jobs.flatMap((job) => (job.kind === "verify" ? [[job.albumId, job] as const] : [])),
    );
    for (const albumId of suspects) {
      const known = planned.get(albumId);
      if (!known && planned.size >= SYNC_CHECK_LIMIT) continue;
      planned.set(albumId, {
        kind: "verify",
        albumId,
        ask: known && known.ask.length > ask.length ? known.ask : ask,
      });
    }
    const others = run.jobs.filter(({ kind }) => kind !== "verify" && kind !== "send");
    const sends = run.jobs.filter(({ kind }) => kind === "send");
    return { ...run, jobs: [...others, ...planned.values(), ...sends], checks: planned.size };
  }

  /**
   * One page of a list. It only adds; whatever a whole scan did not come across is asked about on
   * its own, since a deleted album or one that moved between two pages looks the same.
   */
  function readPage(
    run: SyncRun,
    job: Job<"collection"> | Job<"list">,
    page: GridPage,
    /** What is here now; `pending` are changes Erome has yet to hear about. */
    here: { library: Library; albums: readonly string[]; pending: readonly string[] },
  ): Outcome {
    const scanned = new Set(job.seen);
    const known = new Set([...here.albums, ...here.pending]);
    const ids = page.albums.map(({ id }) => id);
    const unread = ids.filter((id) => !scanned.has(id));
    const fresh = unread.filter((id) => !known.has(id));
    // Erome's Saved list holds the albums of collections too, which were counted there.
    const isSavedList = job.kind === "list" && job.list === "saved";
    const counted = new Set(isSavedList ? keptAlbums(here.library) : []);
    const added = run.tally.added + fresh.filter((id) => !counted.has(id)).length;
    const op: MirrorOp = {
      type: "mirrorPage",
      target: job.kind === "list" ? job.list : { eromeId: job.eromeId },
      albums: page.albums,
      after: job.seen.at(-1) ?? null,
    };
    const scan: Scan = {
      next: page.next,
      seen: [...job.seen, ...unread],
      isPartial: job.isPartial || page.isPartial,
    };
    const next = tallied(run, { added });
    const hasNews = (run.mode === "full" ? unread : fresh).length > 0;
    if (page.next !== null && hasNews) {
      return { run: withJobs(next, [{ ...job, ...scan }]), ops: [op] };
    }
    const done = withJobs(next, []);
    if (run.mode === "refresh" || scan.isPartial) return { run: done, ops: [op] };
    const seen = new Set(scan.seen);
    const missing = here.albums.filter(
      (id) => !seen.has(id) && !here.pending.includes(id) && !isGone(here.library, id),
    );
    const ask: Job<"verify">["ask"] = job.kind === "list" ? ["page"] : ["page", "dialog"];
    return { run: withChecks(done, missing, ask), ops: [op] };
  }

  async function readCollection(client: AccountClient, run: SyncRun, job: Job<"collection">) {
    const page = await fromAccount(client.fetchCollection(job.eromeId, job.next));
    const isDeleted = page.kind === "missing" || page.kind === "gone";
    if (isDeleted && job.isUnlisted && job.next === null) {
      const ops: Op[] = [{ type: "detachCollection", eromeId: job.eromeId }];
      return { run: withJobs(run, []), ops };
    }
    if (page.kind !== "ok") return failureOf(page.kind);
    const library = await readLibrary();
    const { albums = [], pending = [] } = findCollection(library, job.eromeId) ?? {};
    return readPage(run, job, page.value, { library, albums, pending });
  }

  async function readList(client: AccountClient, run: SyncRun, job: Job<"list">) {
    const account = (await readSync()).account ?? "";
    const page = await fromAccount(client.fetchList(job.list, account, job.next));
    if (page.kind !== "ok") return failureOf(page.kind);
    const library = await readLibrary();
    return readPage(run, job, page.value, {
      library,
      albums: library[job.list] ?? [],
      pending: [],
    });
  }

  async function readFollowed(
    client: AccountClient,
    run: SyncRun,
    job: Job<"following">,
  ): Promise<Outcome> {
    const page = await fromAccount(client.fetchFollowed(job.next));
    if (page.kind !== "ok") return failureOf(page.kind);
    const { followed = [] } = await readLibrary();
    const own = normalizeText((await readSync()).account);
    const names = page.value.names.map(normalizeText).filter((name) => name !== own);
    const ops = names.map((name): Op => ({ type: "mirrorFollow", name, isFollowing: true }));
    const { next } = page.value;
    const pages = job.pages + 1;
    // The feed is by date, so a page of known names says nothing of the ones on later pages.
    const hasNews = run.mode === "full" || names.some((name) => !followed.includes(name));
    const goesOn = next !== null && hasNews && pages < SYNC_FEED_PAGES;
    return { run: withJobs(run, goesOn ? [{ ...job, next, pages }] : []), ops };
  }

  const placesOf = ({ collections }: Library, albumId: string) =>
    collections.filter(({ albums }) => albums.includes(albumId)).map(({ id }) => id);

  /** The album's own page tells whether it still exists; only then is its Save dialog opened. */
  async function verify(clients: SyncClients, run: SyncRun, job: Job<"verify">): Promise<Outcome> {
    const { albumId } = job;
    const [question, ...later] = job.ask;
    const rest = later.length > 0 ? [{ ...job, ask: later }] : [];
    const before = await readLibrary();
    if (question === "dialog") {
      const dialog = await saver.now.read(clients.collections, albumId);
      if (dialog.kind !== "ok") return failureOf(dialog.kind);
      const kept = new Set(placesOf(await readLibrary(), albumId));
      const removed = placesOf(before, albumId)
        .filter((collectionId) => !kept.has(collectionId))
        .map((collectionId) => ({ collectionId, albumId }));
      const next = tallied(run, { removed: [...run.tally.removed, ...removed] });
      return { run: withJobs(next, rest) };
    }
    const page = await fromAccount(clients.account.fetchReactions(albumId));
    if (page.kind === "gone") {
      return { run: withJobs(run, []), ops: [{ type: "albumGone", albumId }] };
    }
    if (page.kind !== "ok") return failureOf(page.kind);
    const { like, repost, save } = page.value;
    const cleared =
      Number(like === false && before.liked.includes(albumId)) +
      Number(repost === false && before.reposted.includes(albumId)) +
      Number(save === false && (before.saved?.includes(albumId) ?? false));
    const next = tallied(run, { cleared: run.tally.cleared + cleared });
    const ops: Op[] = [{ type: "mirrorReactions", albumId, reactions: page.value }];
    return { run: withJobs(next, rest), ops };
  }

  async function sendWaiting(clients: SyncClients, run: SyncRun, csrfToken: string) {
    const { kind, left } = await sendNext(clients, csrfToken);
    if (kind === "ok") return { run: withJobs(run, left > 0 ? [{ kind: "send" }] : []) };
    // What Erome cannot take now goes on waiting here, and must not keep the run from ending.
    const isStuck = kind === "missing" || kind === "gone" || kind === "unreadable";
    return isStuck ? { run: withJobs(run, []) } : { halt: kind };
  }

  return (clients, run, csrfToken) => {
    const { account } = clients;
    const [job] = run.jobs;
    switch (job?.kind) {
      case "index":
        return readIndex(account, run, job);
      case "saved":
        return findSaved(account, run);
      case "dialog":
        return readDialog(clients, run, job);
      case "collection":
        return readCollection(account, run, job);
      case "list":
        return readList(account, run, job);
      case "following":
        return readFollowed(account, run, job);
      case "verify":
        return verify(clients, run, job);
      default:
        return sendWaiting(clients, run, csrfToken);
    }
  };
}
