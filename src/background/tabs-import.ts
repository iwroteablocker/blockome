/** Import into Next Up: pasted text, loaded Erome tabs (Scan), and the background-tab catch. */

import { collectLinks, importCounts, importOp, linkKey, parseLinks } from "../domain/import-links";
import type { ParsedLinks } from "../domain/import-links";
import type { Placement } from "../domain/queue";
import type { Settings } from "../domain/schema";
import { parseEromeUrl, TAB_PATTERNS } from "../erome/links";
import type { ImportResult, PasteRequest, ScanRequest } from "../platform/messages";
import type { Store } from "./store";

/**
 * The slice of `browser.tabs` import uses. Neither call needs the `tabs` permission: `query`
 * by URL returns only tabs under the Erome host permission, with their URLs.
 */
export type TabsApi = Pick<typeof browser.tabs, "query" | "remove">;

export type ImporterDeps = {
  store: Store;
  tabs: TabsApi;
  readSettings: () => Promise<Settings>;
};

export type Importer = {
  paste(request: Omit<PasteRequest, "type">): Promise<ImportResult>;
  scan(request: Omit<ScanRequest, "type">): Promise<ImportResult>;
  /** Queues and closes a tab that loaded an album or profile in the background, if enabled. */
  catchTab(url: string, tab: browser.tabs.Tab | undefined): Promise<boolean>;
};

export function createImporter({ store, tabs, readSettings }: ImporterDeps): Importer {
  async function importParsed(parsed: ParsedLinks, placement: Placement, preview: boolean) {
    const op = importOp(parsed, placement);
    const inverse = preview ? await store.preview(op) : await store.dispatch(op);
    return { counts: importCounts(parsed, inverse), inverse: preview ? null : inverse };
  }

  /** Loaded Erome tabs, each with the album or profile it shows. */
  async function eromeTabs(skipActive: boolean) {
    const found = await tabs.query({ url: TAB_PATTERNS });
    return found
      .filter((tab) => !(skipActive && tab.active))
      .map((tab) => ({ id: tab.id, link: parseEromeUrl(tab.url ?? "") }));
  }

  /** The tabs behind the front ones that show one of the links. */
  async function tabsShowing({ albums, profiles }: ParsedLinks): Promise<number[]> {
    const wanted = new Set([
      ...albums.map((id) => linkKey({ kind: "album", id })),
      ...profiles.map((name) => linkKey({ kind: "profile", name })),
    ]);
    if (wanted.size === 0) return [];
    // Pasted links import without any tab, so a failed query only leaves none to close.
    const open = await eromeTabs(true).catch(() => []);
    return open.flatMap(({ id, link }) =>
      link && id !== undefined && wanted.has(linkKey(link)) ? [id] : [],
    );
  }

  /** One by one, so a tab that is gone already cannot keep the others open. Counts the closed. */
  async function closeAll(tabIds: number[]): Promise<number> {
    const results = await Promise.allSettled(tabIds.map((id) => tabs.remove(id)));
    return results.filter((result) => result.status === "fulfilled").length;
  }

  async function paste({ text, placement, preview, closeTabs }: Omit<PasteRequest, "type">) {
    const parsed = parseLinks(text);
    const result = await importParsed(parsed, placement, preview);
    const tabIds = await tabsShowing(parsed);
    const closedTabs = closeTabs && !preview ? await closeAll(tabIds) : 0;
    return { ...result, tabs: tabIds.length, closedTabs };
  }

  async function scan({ placement, preview, closeTabs, skipActive }: Omit<ScanRequest, "type">) {
    const scanned = await eromeTabs(skipActive);
    const tabIds = scanned.flatMap(({ id, link }) => (link && id !== undefined ? [id] : []));
    const parsed = collectLinks(scanned.map(({ link }) => (link ? [link] : [])));
    const result = await importParsed(parsed, placement, preview);
    const closedTabs = closeTabs && !preview ? await closeAll(tabIds) : 0;
    return { ...result, tabs: tabIds.length, closedTabs };
  }

  async function catchTab(url: string, tab: browser.tabs.Tab | undefined) {
    if (tab?.active !== false || tab.id === undefined) return false;
    const link = parseEromeUrl(url);
    if (!link || !(await readSettings()).nextUp.catchBackgroundTabs) return false;
    await store.dispatch(importOp(collectLinks([[link]]), "end"));
    await tabs.remove(tab.id);
    return true;
  }

  return { paste, scan, catchTab };
}
