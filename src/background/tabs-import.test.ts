import { describe, expect, it } from "vitest";
import { queueOf, settingsOf } from "../domain/ops";
import type { Op } from "../domain/ops";
import { DEFAULT_SETTINGS, KEYS } from "../domain/schema";
import { TAB_PATTERNS } from "../erome/links";
import { createStore } from "./store";
import { createImporter } from "./tabs-import";
import type { TabsApi } from "./tabs-import";
import { memoryArea } from "./testdata/memory-area";

const NOW = 1_700_000_000_000;

const tab = (id: number, url: string, active = false): browser.tabs.Tab => ({
  id,
  url,
  active,
  index: id,
  highlighted: active,
  pinned: false,
  incognito: false,
});

/** Browser tabs as `tabs.query` sees them without the `tabs` permission: Erome hosts only. */
function fakeTabs(initial: browser.tabs.Tab[]) {
  const open = new Map(initial.map((entry) => [entry.id, entry]));
  const queries: unknown[] = [];
  const api: TabsApi = {
    async query(info) {
      queries.push(info.url);
      return [...open.values()].filter((entry) =>
        /^https?:\/\/([\w-]+\.)?erome\.com\//.test(entry.url ?? ""),
      );
    },
    // Firefox rejects an id that names no tab.
    async remove(ids) {
      for (const id of [ids].flat()) if (!open.delete(id)) throw new Error(`Invalid tab ID: ${id}`);
    },
  };
  return { api, queries, openIds: () => [...open.keys()] };
}

function setup(tabs: browser.tabs.Tab[] = []) {
  const data: Record<string, unknown> = { [KEYS.schema]: 9 };
  const area = memoryArea(data);
  const store = createStore(area, () => NOW);
  const fake = fakeTabs(tabs);
  const importer = createImporter({
    store,
    tabs: fake.api,
    readSettings: async () => settingsOf(await area.get([KEYS.settings])),
  });
  return { data, store, importer, fake };
}

const LOADED = [
  tab(1, "https://www.erome.com/a/mk000001", true),
  tab(2, "https://www.erome.com/a/mk000002"),
  tab(3, "https://www.erome.com/creator-03?t=posts"),
  tab(4, "https://www.erome.com/explore"),
  tab(5, "https://www.erome.com/a/mk000002"),
  tab(6, "https://example.org/a/mk000006"),
];

describe("scan", () => {
  it("imports album and profile tabs, skips the front tab, and closes only what it imported", async () => {
    const { data, store, importer, fake } = setup(LOADED);
    const result = await importer.scan({
      placement: "end",
      preview: false,
      closeTabs: true,
      skipActive: true,
    });
    expect(fake.queries).toEqual([TAB_PATTERNS]);
    expect(result.counts).toEqual({
      addedAlbums: 1,
      addedProfiles: 1,
      skippedDuplicates: 1,
      ignoredLines: 1,
    });
    expect(result).toMatchObject({ tabs: 3, closedTabs: 3 });
    expect(fake.openIds()).toEqual([1, 4, 6]);
    expect(queueOf(data)).toEqual({
      albums: [{ id: "mk000002", at: NOW }],
      profiles: [{ name: "creator-03", at: NOW }],
    });
    await store.dispatch(result.inverse as Op);
    expect(queueOf(data)).toEqual({ albums: [], profiles: [] });
  });

  it("previews counts without writing or closing anything", async () => {
    const { data, importer, fake } = setup(LOADED);
    const result = await importer.scan({
      placement: "end",
      preview: true,
      closeTabs: true,
      skipActive: false,
    });
    expect(result).toEqual({
      counts: { addedAlbums: 2, addedProfiles: 1, skippedDuplicates: 1, ignoredLines: 1 },
      inverse: null,
      tabs: 4,
      closedTabs: 0,
    });
    expect(data[KEYS.queue]).toBeUndefined();
    expect(fake.openIds()).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it("leaves the tabs open when asked to", async () => {
    const { importer, fake } = setup(LOADED);
    const result = await importer.scan({
      placement: "next",
      preview: false,
      closeTabs: false,
      skipActive: false,
    });
    expect(result.closedTabs).toBe(0);
    expect(fake.openIds()).toHaveLength(LOADED.length);
  });
});

describe("paste", () => {
  it("imports in one undoable step and counts already-queued links as duplicates", async () => {
    const { data, store, importer } = setup();
    await store.dispatch({
      type: "queueAdd",
      albums: [{ id: "mk000001" }],
      profiles: [],
      placement: "end",
    });
    const text =
      "https://www.erome.com/a/mk000001\nwww.erome.com/a/mk000009\nerome.com/creator-05\nnotes";
    const result = await importer.paste({
      text,
      placement: "next",
      preview: false,
      closeTabs: false,
    });
    expect(result.counts).toEqual({
      addedAlbums: 1,
      addedProfiles: 1,
      skippedDuplicates: 1,
      ignoredLines: 1,
    });
    expect(queueOf(data).albums.map((row) => row.id)).toEqual(["mk000009", "mk000001"]);
    await store.dispatch(result.inverse as Op);
    expect(queueOf(data).albums.map((row) => row.id)).toEqual(["mk000001"]);
    expect(queueOf(data).profiles).toEqual([]);
  });
});

describe("tabs behind a paste", () => {
  const OPEN = [
    tab(1, "https://www.erome.com/a/mk000001", true),
    tab(2, "https://erome.com/a/mk000002"),
    tab(3, "https://www.erome.com/Creator-03?t=posts"),
    tab(4, "https://www.erome.com/a/mk000002"),
    tab(5, "https://www.erome.com/a/mk000005"),
    tab(6, "https://www.erome.com/explore"),
  ];
  const TEXT = [
    "https://www.erome.com/a/mk000001",
    "https://www.erome.com/a/mk000002",
    "https://www.erome.com/creator-03",
    "https://www.erome.com/a/MK000005",
  ].join("\n");
  const paste = { text: TEXT, placement: "end", preview: false, closeTabs: true } as const;

  it("closes those showing a pasted album or profile, never the front one", async () => {
    const { importer, fake } = setup(OPEN);
    expect(await importer.paste(paste)).toMatchObject({ tabs: 3, closedTabs: 3 });
    expect(fake.queries).toEqual([TAB_PATTERNS]);
    // Album ids keep their case, so MK000005 is another album than the one tab 5 shows.
    expect(fake.openIds()).toEqual([1, 5, 6]);
  });

  it("closes them although every link is queued already", async () => {
    const { importer, fake } = setup(OPEN);
    await importer.paste({ ...paste, closeTabs: false });
    expect(fake.openIds()).toHaveLength(OPEN.length);
    const again = await importer.paste(paste);
    expect(again.counts).toMatchObject({ addedAlbums: 0, addedProfiles: 0 });
    expect(again).toMatchObject({ inverse: null, tabs: 3, closedTabs: 3 });
    expect(fake.openIds()).toEqual([1, 5, 6]);
  });

  it("counts them in a preview and closes nothing", async () => {
    const { data, importer, fake } = setup(OPEN);
    const result = await importer.paste({ ...paste, preview: true });
    expect(result).toMatchObject({ tabs: 3, closedTabs: 0 });
    expect(data[KEYS.queue]).toBeUndefined();
    expect(fake.openIds()).toHaveLength(OPEN.length);
  });

  it("finds none when no open tab shows a pasted link", async () => {
    const { importer, fake } = setup(OPEN);
    const result = await importer.paste({ ...paste, text: "erome.com/a/mk000009" });
    expect(result).toMatchObject({ tabs: 0, closedTabs: 0 });
    expect(fake.openIds()).toHaveLength(OPEN.length);
  });

  it("closes the others when one is gone before its turn", async () => {
    const { importer, fake } = setup(OPEN);
    const { query } = fake.api;
    fake.api.query = async (info) => {
      const found = await query(info);
      await fake.api.remove(2);
      return found;
    };
    expect(await importer.paste(paste)).toMatchObject({ tabs: 3, closedTabs: 2 });
    expect(fake.openIds()).toEqual([1, 5, 6]);
  });

  it("imports the links when the tabs cannot be asked", async () => {
    const { data, importer, fake } = setup(OPEN);
    fake.api.query = async () => {
      throw new Error("no tabs");
    };
    expect(await importer.paste(paste)).toMatchObject({ tabs: 0, closedTabs: 0 });
    expect(queueOf(data).albums.map((row) => row.id)).toEqual(["mk000001", "mk000002", "MK000005"]);
  });
});

describe("background-tab catch", () => {
  const ALBUM = "https://www.erome.com/a/mk000007";

  async function enabled() {
    const context = setup([tab(7, ALBUM), tab(8, ALBUM, true)]);
    await context.store.dispatch({
      type: "setSettings",
      patch: { nextUp: { ...DEFAULT_SETTINGS.nextUp, catchBackgroundTabs: true } },
    });
    return context;
  }

  it("does nothing while the setting is off, which it is by default", async () => {
    const { data, importer, fake } = setup([tab(7, ALBUM)]);
    expect(await importer.catchTab(ALBUM, tab(7, ALBUM))).toBe(false);
    expect(data[KEYS.queue]).toBeUndefined();
    expect(fake.openIds()).toEqual([7]);
  });

  it("queues and closes an album tab that loaded in the background", async () => {
    const { data, importer, fake } = await enabled();
    expect(await importer.catchTab(ALBUM, tab(7, ALBUM))).toBe(true);
    expect(queueOf(data).albums).toEqual([{ id: "mk000007", at: NOW }]);
    expect(fake.openIds()).toEqual([8]);
  });

  it.each([
    ["the tab in front", ALBUM, tab(8, ALBUM, true)],
    ["a sender without a tab", ALBUM, undefined],
    ["a page that is not an album or profile", "https://www.erome.com/explore", tab(7, ALBUM)],
  ])("leaves %s alone", async (_name, url, sender) => {
    const { data, importer, fake } = await enabled();
    expect(await importer.catchTab(url, sender)).toBe(false);
    expect(data[KEYS.queue]).toBeUndefined();
    expect(fake.openIds()).toEqual([7, 8]);
  });
});
