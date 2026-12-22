/**
 * Import in a real Firefox: Scan over loaded mock Erome tabs without `tabs`, Paste and Undo, and
 * closing the tabs behind pasted links.
 */

import { readFileSync } from "node:fs";
import type { Frame } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ImportCounts } from "../src/domain/import-links";
import type { Queue } from "../src/domain/schema";
import type { BackgroundRequest, ImportResult, Response } from "../src/platform/messages";
import { builtExtension, extensionUrl, launchFirefox, openExtensionPage } from "./firefox";
import type { Session } from "./firefox";

const dev = builtExtension("dev");
const SHARE_ALL_TABS = readFileSync(
  new URL("../src/domain/testdata/share-all-tabs.txt", import.meta.url),
  "utf8",
);
const LOADED_PATHS = ["/a/mk000001", "/a/mk000002", "/creator-03", "/explore", "/a/mk000002"];

let session: Session;
let admin: Frame;

/** Sends a runtime message from the admin page, the way any extension context would. */
async function send<T>(request: BackgroundRequest): Promise<T> {
  const response = (await admin.evaluate(
    (message) => browser.runtime.sendMessage(message),
    request,
  )) as Response<T>;
  if (!response.ok) throw new Error(response.error);
  return response.value;
}

const queue = () =>
  admin.evaluate(async () => (await browser.storage.local.get("bo:queue"))["bo:queue"]) as Promise<
    Queue | undefined
  >;

/** Paths of every open tab, as the extension sees them through its host permissions. */
const openPaths = () =>
  session.rdp.evalInBackground<string[]>(
    dev.id,
    `browser.tabs.query({}).then((tabs) =>
      tabs.map((tab) => (tab.url ? new URL(tab.url).pathname : "")).sort())`,
  );

beforeAll(async () => {
  session = await launchFirefox();
  expect(await session.rdp.installAddon(dev.path)).toBe(dev.id);
});

afterAll(() => session?.close());

describe("scan", () => {
  it("runs without the tabs permission", async () => {
    await expect
      .poll(() => session.rdp.evalInBackground(dev.id, 'browser.storage.local.get("bo:schema")'), {
        timeout: 15_000,
      })
      .toEqual({ "bo:schema": 9 });
    admin = await openExtensionPage(session, extensionUrl(dev.id, "admin/index.html"));
    const granted = await session.rdp.evalInBackground<{ tabs: boolean; permissions: string[] }>(
      dev.id,
      `browser.permissions.contains({ permissions: ["tabs"] }).then((tabs) => ({
        tabs,
        permissions: browser.runtime.getManifest().permissions,
      }))`,
    );
    expect(granted.tabs).toBe(false);
    expect(granted.permissions).not.toContain("tabs");
  });

  it("previews, then imports the loaded album and profile tabs and closes them", async () => {
    // Playwright gives each new page its own window, where it is the front tab. Background
    // tabs in the test page's window are what a pile of "Open in new tab" leaves on a phone.
    const urls = LOADED_PATHS.map((path) => `${session.mock.origin}${path}`);
    await session.rdp.evalInBackground(
      dev.id,
      `Promise.all(${JSON.stringify(urls)}.map((url) => browser.tabs.create({ url, active: false })))`,
    );
    await expect.poll(openPaths).toEqual(["/__frame", ...LOADED_PATHS].sort());
    const scan = { type: "bo:scan", placement: "end", closeTabs: true, skipActive: true } as const;
    const counts: ImportCounts = {
      addedAlbums: 2,
      addedProfiles: 1,
      skippedDuplicates: 1,
      ignoredLines: 1,
    };

    const preview = await send<ImportResult>({ ...scan, preview: true });
    expect(preview).toEqual({ counts, inverse: null, tabs: 4, closedTabs: 0 });
    expect(await queue()).toBeUndefined();

    const result = await send<ImportResult>({ ...scan, preview: false });
    expect(result).toMatchObject({ counts, tabs: 4, closedTabs: 4 });
    await expect.poll(openPaths).toEqual(["/__frame", "/explore"]);
    const queued = await queue();
    expect(queued?.albums.map((row) => row.id)).toEqual(["mk000001", "mk000002"]);
    expect(queued?.profiles.map((row) => row.name)).toEqual(["creator-03"]);
  });
});

describe("paste", () => {
  it("imports a 150-link paste in one step that one Undo takes back", async () => {
    const before = await queue();
    const paste = {
      type: "bo:paste",
      text: SHARE_ALL_TABS,
      placement: "end",
      closeTabs: true,
    } as const;
    const counts: ImportCounts = {
      addedAlbums: 88,
      addedProfiles: 24,
      skippedDuplicates: 18,
      ignoredLines: 20,
    };

    expect((await send<ImportResult>({ ...paste, preview: true })).counts).toEqual(counts);
    const result = await send<ImportResult>({ ...paste, preview: false });
    expect(result.counts).toEqual(counts);
    const imported = await queue();
    expect(imported?.albums).toHaveLength(90);
    expect(imported?.profiles).toHaveLength(25);

    expect(
      await send({ type: "bo:op", op: result.inverse as NonNullable<ImportResult["inverse"]> }),
    ).not.toBeNull();
    expect(await queue()).toEqual(before);
  });

  it("closes the open tabs showing pasted links, also ones queued already", async () => {
    const TAB_PATHS = ["/a/mk000001", "/creator-03", "/a/mk000009"];
    const urls = TAB_PATHS.map((path) => `${session.mock.origin}${path}`);
    await session.rdp.evalInBackground(
      dev.id,
      `Promise.all(${JSON.stringify(urls)}.map((url) => browser.tabs.create({ url, active: false })))`,
    );
    await expect.poll(openPaths).toEqual(["/__frame", "/explore", ...TAB_PATHS].sort());
    const paste = {
      type: "bo:paste",
      text: "https://www.erome.com/a/mk000001\nerome.com/Creator-03",
      placement: "end",
      closeTabs: true,
    } as const;

    expect(await send<ImportResult>({ ...paste, preview: true })).toMatchObject({
      tabs: 2,
      closedTabs: 0,
    });
    expect(await send<ImportResult>({ ...paste, preview: false })).toMatchObject({
      tabs: 2,
      closedTabs: 2,
    });
    await expect.poll(openPaths).toEqual(["/__frame", "/a/mk000009", "/explore"]);
  });
});
