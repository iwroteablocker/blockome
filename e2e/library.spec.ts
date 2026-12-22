/** Saves and the library in a real Firefox: Erome's dialog on the mock, the device, a backup. */

import { readFileSync } from "node:fs";
import type { Frame } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { findCollection } from "../src/domain/collection-sync";
import type { Op } from "../src/domain/ops";
import type { EromeCache, Library, Queue } from "../src/domain/schema";
import type { SaveDialog } from "../src/erome/collections";
import type { EromeResult } from "../src/erome/request";
import type {
  BackgroundRequest,
  LibraryQueueResult,
  Response,
  SaveOutcome,
} from "../src/platform/messages";
import { builtExtension, extensionUrl, launchFirefox, openExtensionPage } from "./firefox";
import type { Session } from "./firefox";

const dev = builtExtension("dev");
const ADMIN = extensionUrl(dev.id, "admin/index.html");
const EROME_ALBUM = "mk000001";

let session: Session;
let admin: Frame;
let csrfToken: string;

/** Sends a runtime message from the admin page, the way any extension context would. */
async function send<T>(request: BackgroundRequest): Promise<T> {
  const response = (await admin.evaluate(
    (message) => browser.runtime.sendMessage(message),
    request,
  )) as Response<T>;
  if (!response.ok) throw new Error(response.error);
  return response.value;
}

const storage = <T>(key: string) =>
  admin.evaluate(async (name) => (await browser.storage.local.get(name))[name], key) as Promise<T>;

const toggle = (albumId: string, saved: boolean) =>
  send<SaveOutcome>({ type: "bo:saveToggle", albumId, collectionId: "c101", saved, csrfToken });

const readDialog = (albumId: string) =>
  send<EromeResult<SaveDialog>>({ type: "bo:saveRead", albumId });

const cached = async (albumId: string) => (await storage<EromeCache>("bo:erome")).saved[albumId];

/** The local side of Erome's first collection. */
const mirror = async () => {
  const library = await storage<Library>("bo:lib");
  const { albums, pending } = findCollection(library, "c101") ?? { albums: [] };
  return { albums, pending };
};

const postsSince = (start: number) =>
  session.mock.requests.slice(start).filter((request) => request.startsWith("POST"));

beforeAll(async () => {
  session = await launchFirefox();
  expect(await session.rdp.installAddon(dev.path)).toBe(dev.id);
  await session.page.goto(`${session.mock.origin}/a/${EROME_ALBUM}`);
  csrfToken = await session.page.locator("meta[name=csrf-token]").evaluate((meta) => {
    return meta.getAttribute("content") ?? "";
  });
  admin = await openExtensionPage(session, ADMIN);
});

afterAll(() => session?.close());

describe("saving to Erome", () => {
  it("saves and unsaves with the page's CSRF token and caches what Erome confirms", async () => {
    expect(await readDialog(EROME_ALBUM)).toMatchObject({ kind: "ok", value: { savedIn: [] } });
    const on = await toggle(EROME_ALBUM, true);
    expect(on).toMatchObject({ kind: "ok", isConfirmed: true, isSavedOnDevice: false });
    expect(await cached(EROME_ALBUM)).toEqual(["c101"]);
    const off = await toggle(EROME_ALBUM, false);
    expect(off).toMatchObject({ kind: "ok", isConfirmed: true });
    expect(await cached(EROME_ALBUM)).toEqual([]);
    await toggle(EROME_ALBUM, true);
  });

  it("recovers from a 419 by re-reading, keeps the save here, and Undo takes that back", async () => {
    const start = session.mock.requests.length;
    session.mock.failNext("/c/", "419");
    const outcome = await toggle("mk000002", true);
    expect(outcome).toMatchObject({
      kind: "csrf_419",
      isConfirmed: false,
      isSavedOnDevice: true,
      dialog: { savedIn: [] },
    });
    expect(postsSince(start)).toHaveLength(1);
    expect(await cached("mk000002")).toEqual([]);
    expect(await mirror()).toEqual({ albums: [EROME_ALBUM, "mk000002"], pending: ["mk000002"] });
    await send({ type: "bo:op", op: outcome.inverse as Op });
    expect(await mirror()).toEqual({ albums: [EROME_ALBUM] });
  });

  it("learns from the re-read that a toggle whose answer never came did land", async () => {
    const start = session.mock.requests.length;
    session.mock.failNext("/c/", "lost");
    const outcome = await toggle("mk000003", true);
    expect(outcome).toMatchObject({ kind: "network", isConfirmed: true, isSavedOnDevice: false });
    expect(await cached("mk000003")).toEqual(["c101"]);
    expect(await toggle("mk000003", true)).toMatchObject({ kind: "ok", isConfirmed: true });
    expect(postsSince(start)).toHaveLength(1);
  });

  it("gives up on a dialog that never answers, and on the wait page, without retrying", async () => {
    const start = session.mock.requests.length;
    session.mock.failNext("/collections/modal/save", "timeout");
    expect(await readDialog("mk000004")).toEqual({ kind: "network" });
    session.mock.failNext("/collections/modal/save", "interstitial");
    expect(await readDialog("mk000004")).toEqual({ kind: "interstitial" });
    expect(session.mock.requests.slice(start)).toHaveLength(2);
    expect(await cached("mk000004")).toBeUndefined();
  });

  it("saves on the device while logged out", async () => {
    const start = session.mock.requests.length;
    session.mock.setGuest(true);
    expect(await readDialog("mk000005")).toEqual({ kind: "logged_out" });
    expect(await toggle("mk000005", true)).toMatchObject({
      kind: "logged_out",
      isConfirmed: false,
      isSavedOnDevice: true,
    });
    session.mock.setGuest(false);
    expect(postsSince(start)).toEqual([]);
    expect(await mirror()).toEqual({
      albums: [EROME_ALBUM, "mk000003", "mk000005"],
      pending: ["mk000005"],
    });
    expect(await cached(EROME_ALBUM)).toEqual(["c101"]);
  });
});

describe("the local library", () => {
  const LIBRARY_OPS: Op[] = [
    { type: "createCollection", id: "evenings", name: "Evenings" },
    {
      type: "libraryAdd",
      list: { kind: "collection", id: "evenings" },
      items: ["mk000010", "mk000011"],
    },
    { type: "libraryAdd", list: { kind: "albumTags", albumId: "mk000010" }, items: ["Lantern"] },
    { type: "libraryAdd", list: { kind: "pinnedTags" }, items: ["lantern"] },
    { type: "libraryAdd", list: { kind: "starredCreators" }, items: ["Creator-03"] },
  ];

  it("keeps collections, tags and stars across a page load", async () => {
    for (const op of LIBRARY_OPS) expect(await send({ type: "bo:op", op })).not.toBeNull();
    admin = await openExtensionPage(session, ADMIN);
    expect(await storage<Library>("bo:lib")).toMatchObject({
      collections: [
        { eromeId: "c101", albums: [EROME_ALBUM, "mk000003", "mk000005"] },
        { eromeId: "c102", albums: [] },
        { eromeId: "c103", albums: [] },
        { id: "evenings", name: "Evenings", albums: ["mk000010", "mk000011"] },
      ],
      albumTags: { mk000010: ["lantern"] },
      pinnedTags: ["lantern"],
      starredCreators: ["creator-03"],
    });
  });

  it("queries Erome's and local collections and queues a shuffled selection", async () => {
    const query = (filter: object) => send<string[]>({ type: "bo:libraryQuery", filter });
    expect(await query({ collection: { on: "erome", id: "c101" } })).toEqual([
      EROME_ALBUM,
      "mk000003",
    ]);
    expect(await query({ tag: "lantern" })).toEqual(["mk000010"]);
    const result = await send<LibraryQueueResult>({
      type: "bo:libraryQueue",
      filter: { collection: { on: "device", id: "evenings" } },
      isShuffled: true,
      placement: "end",
    });
    expect(result.added).toBe(2);
    const queued = async () => (await storage<Queue>("bo:queue")).albums.map((row) => row.id);
    expect((await queued()).sort()).toEqual(["mk000010", "mk000011"]);
    await send({ type: "bo:op", op: result.inverse as Op });
    expect(await queued()).toEqual([]);
  });

  it("comes back whole from an exported backup", async () => {
    const before = await storage<Library>("bo:lib");
    await admin.getByRole("tab", { name: "Backup" }).click();
    const [file] = await Promise.all([
      session.page.waitForEvent("download"),
      admin.getByRole("button", { name: "Export backup" }).click(),
    ]);
    const buffer = readFileSync(await file.path());
    for (const { id } of before.collections) {
      await send({ type: "bo:op", op: { type: "deleteCollection", id } });
    }
    expect((await storage<Library>("bo:lib")).collections).toEqual([]);
    await admin
      .getByLabel("Restore from file")
      .setInputFiles({ name: "backup.json", mimeType: "application/json", buffer });
    await expect.poll(() => storage<Library>("bo:lib")).toEqual(before);
  });
});
