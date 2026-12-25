/** The built dev extension loads and its admin page works at 390x844. */

import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Frame } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import realStorage from "../src/background/testdata/v8-storage.json";
import { censoredLabel } from "../src/dev/censor";
import { createRule } from "../src/domain/rules";
import type { RuleInput } from "../src/domain/rules";
import {
  ARTIFACTS,
  builtExtension,
  extensionUrl,
  launchFirefox,
  openExtensionPage,
  VIEWPORT,
} from "./firefox";
import type { Session } from "./firefox";

const dev = builtExtension("dev");
const ADMIN = extensionUrl(dev.id, "admin/index.html");

let session: Session;
let admin: Frame;

const storage = <T>(key: string) =>
  admin.evaluate(async (name) => (await browser.storage.local.get(name))[name], key) as Promise<T>;

const ruleIds = async () =>
  (await storage<{ rules: { id: string }[] }>("bo:rules")).rules.map((rule) => rule.id);

const view = (name: "Block" | "Highlight") =>
  admin
    .getByRole("group", { name: "Rules shown" })
    .getByRole("button", { name: new RegExp(`^${name}`) });
const kinds = () => admin.getByRole("group", { name: "Kind of rule" }).getByRole("button");
const group = (name: string) => kinds().filter({ hasText: name });
const field = (name: string) => admin.getByRole("textbox", { name, exact: true });
const submit = () => admin.locator(".bo-rule-form button");
const chips = () => admin.locator(".bo-rule-chip");

const overflow = () => admin.evaluate(() => document.documentElement.scrollWidth - innerWidth);

async function screenshot(name: string) {
  mkdirSync(ARTIFACTS, { recursive: true });
  await session.page.screenshot({ path: join(ARTIFACTS, name) });
}

async function download(button: string): Promise<unknown> {
  const [file] = await Promise.all([
    session.page.waitForEvent("download"),
    admin.getByRole("button", { name: button }).click(),
  ]);
  return JSON.parse(readFileSync(await file.path(), "utf8"));
}

beforeAll(async () => {
  session = await launchFirefox();
  expect(await session.rdp.installAddon(dev.path)).toBe(dev.id);
  admin = await openExtensionPage(session, ADMIN);
});

afterAll(() => session?.close());

describe("dev extension", () => {
  it("loads, migrates a fresh install and renders the admin page", async () => {
    await expect
      .poll(() => session.rdp.evalInBackground(dev.id, 'browser.storage.local.get("bo:schema")'), {
        timeout: 15_000,
      })
      .toEqual({ "bo:schema": 9 });
    await admin.getByRole("heading", { name: "block-ome (dev)" }).waitFor();
  });

  it("shares the shell's font and accent", async () => {
    const look = await admin.evaluate(async () => ({
      faces: (await document.fonts.load('16px "Figtree Variable"')).length,
      font: getComputedStyle(document.body).fontFamily,
      accent: getComputedStyle(document.body).getPropertyValue("--bo-accent"),
    }));
    expect(look).toEqual({
      faces: 1,
      font: expect.stringContaining("Figtree Variable"),
      accent: "#ff9a6b",
    });
    const popup = await openExtensionPage(session, extensionUrl(dev.id, "popup/index.html"));
    expect(
      await popup.evaluate(
        async () => (await document.fonts.load('16px "Figtree Variable"')).length,
      ),
    ).toBe(1);
    admin = await openExtensionPage(session, ADMIN);
  });

  it("fits a 390 px wide phone without sideways scrolling", async () => {
    const width = await admin.evaluate(() => ({
      scroll: document.documentElement.scrollWidth,
      view: innerWidth,
    }));
    expect(width).toEqual({ scroll: VIEWPORT.width, view: VIEWPORT.width });
  });
});

describe("rules", () => {
  it("adds rules through the store and shows them censored", async () => {
    await group("Creators").click();
    await field("Find or block a creator").fill("@Creator-03");
    await submit().click();
    await admin.getByText(`@${censoredLabel("creator", "creator-03")}`, { exact: true }).waitFor();
    await view("Highlight").click();
    await group("Words").click();
    await field("Find or highlight a word").fill("Lantern");
    await submit().click();
    await admin.getByText(censoredLabel("word", "lantern"), { exact: true }).waitFor();

    expect(await admin.getByText("@creator-03").count()).toBe(0);
    expect(await ruleIds()).toEqual([
      "block:user:creator-03",
      "highlight:word:titleAndUser:lantern",
    ]);
    await screenshot("admin-rules-390.png");
  });

  it("removes a rule and undoes the removal", async () => {
    await view("Block").click();
    await group("Creators").click();
    await admin.getByRole("button", { name: /^Unblock @creator-/ }).click();
    await admin.getByText(/^Unblocked @creator-/).waitFor();
    expect(await ruleIds()).toHaveLength(1);
    await admin.getByRole("button", { name: "Undo" }).click();
    await admin.getByText("Undone").waitFor();
    expect(await ruleIds()).toHaveLength(2);
  });
});

describe("settings", () => {
  it("saves settings and the dev censor toggle", async () => {
    await admin.getByRole("tab", { name: "Settings" }).click();
    await admin.getByRole("switch", { name: "Only albums with videos" }).uncheck();
    await admin.getByRole("button", { name: "Dim with reason" }).click();
    await expect
      .poll(() => storage<{ videosOnly: boolean; hiddenMode: string }>("bo:settings"))
      .toMatchObject({ videosOnly: false, hiddenMode: "dim" });
    await screenshot("admin-settings-390.png");

    await admin.getByRole("switch", { name: "Censored media and names" }).uncheck();
    await admin.getByRole("tab", { name: "Rules" }).click();
    await group("Creators").click();
    await admin.getByText("@creator-03").waitFor();
    await admin.getByRole("tab", { name: "Settings" }).click();
    await admin.getByRole("switch", { name: "Censored media and names" }).check();
  });
});

describe("backup", () => {
  it("exports a v1 backup file", async () => {
    await admin.getByRole("tab", { name: "Backup" }).click();
    const backup = (await download("Export backup")) as { format: string; rules: unknown[] };
    expect(backup.format).toBe("block-ome-backup");
    expect(backup.rules).toHaveLength(2);
  });

  it("restores a v0.8.0 export file, and undo brings the old rules back", async () => {
    const exported = { ...realStorage.feedFilterConfig, history: realStorage.feedFilterHistory };
    await admin.getByLabel("Restore from file").setInputFiles({
      name: "block-ome-rules.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(exported)),
    });
    await admin.getByText("Restored 7 rules and 5 marks").waitFor();
    expect((await storage<{ rules: unknown[] }>("bo:rules")).rules).toHaveLength(7);
    await admin.getByText("before restoring a backup").waitFor();
    await screenshot("admin-backup-390.png");
    await admin.getByRole("button", { name: "Undo" }).click();
    await admin.getByText("Undone").waitFor();
    expect((await storage<{ rules: unknown[] }>("bo:rules")).rules).toHaveLength(2);
  });

  it("offers the 0.8.0 backup only when 0.8.0 data exists, rebuilt from the untouched keys", async () => {
    expect(await admin.getByRole("button", { name: "Download 0.8.0 backup" }).count()).toBe(0);
    await session.rdp.evalInBackground(
      dev.id,
      `browser.storage.local.set(${JSON.stringify(realStorage)})`,
    );
    const legacy = await download("Download 0.8.0 backup");
    expect(legacy).toEqual({
      ...realStorage.feedFilterConfig,
      history: realStorage.feedFilterHistory,
    });
  });
});

describe("a long rule list", () => {
  const LONG = "pebble".repeat(10);
  /** Oldest first; the list shows newest first, so `pebble0` is on its last page. */
  const inputs: RuleInput[] = [
    ...Array.from({ length: 129 }, (_, at): RuleInput => {
      return { kind: "block", on: "word", word: `pebble${at}`, scope: "title" };
    }),
    { kind: "block", on: "word", word: LONG, scope: "titleAndUser" },
    { kind: "block", on: "user", user: "creator-05" },
    { kind: "block", on: "userWord", user: "creator-03", word: "orbit" },
    { kind: "block", on: "tag", tag: "harbor" },
    { kind: "block", on: "album", albumId: "a1", title: `${LONG} ${LONG}` },
    { kind: "highlight", on: "word", word: "lantern", scope: "title" },
  ];
  const rules = inputs.map((input, at) => createRule(input, at));

  beforeAll(async () => {
    await session.rdp.evalInBackground(
      dev.id,
      `browser.storage.local.set(${JSON.stringify({ "bo:rules": { rules } })})`,
    );
    admin = await openExtensionPage(session, ADMIN);
  });

  it("counts every group and pages a long one without sideways scrolling", async () => {
    expect(await view("Block").textContent()).toBe("Block134");
    expect(await view("Highlight").textContent()).toBe("Highlight1");
    expect(await kinds().allTextContents()).toEqual([
      "Words 130",
      "Creators 2",
      "Tags 1",
      "Albums 1",
    ]);
    expect(await chips().count()).toBe(60);
    const top = await chips()
      .first()
      .evaluate((chip) => chip.getBoundingClientRect().top);
    expect(top).toBeLessThan(VIEWPORT.height / 2);
    expect(await overflow()).toBe(0);
    await screenshot("admin-rules-large-390.png");

    await admin.getByText("Showing 60 of 130").waitFor();
    await admin.getByRole("button", { name: "Show more" }).click();
    await expect.poll(() => chips().count()).toBe(120);
    await admin.getByRole("button", { name: "Show more" }).click();
    await expect.poll(() => chips().count()).toBe(130);
    expect(await admin.getByRole("button", { name: "Show more" }).count()).toBe(0);
    const toolbar = await admin
      .locator(".rules-toolbar")
      .evaluate((bar) => bar.getBoundingClientRect().top);
    expect(toolbar).toBe(0);
  });

  it("searches every rule at once and will not add one twice or a bare sign", async () => {
    await admin.getByRole("tab", { name: "Settings" }).click();
    await admin.getByRole("tab", { name: "Rules" }).click();
    await field("Find or block a word").fill("#Pebble0");
    await expect.poll(() => chips().count()).toBe(1);
    expect(await submit().textContent()).toBe("Blocked");
    expect(await submit().isDisabled()).toBe(true);
    for (const bare of ["@", "#", " @# "]) {
      await field("Find or block a word").fill(bare);
      expect([bare, await submit().isDisabled()]).toEqual([bare, true]);
    }
    await field("Find or block a word").fill("orbit");
    await expect
      .poll(() => kinds().allTextContents())
      .toEqual(["Words 0", "Creators 1", "Tags 0", "Albums 0"]);
    expect(await submit().isDisabled()).toBe(false);
  });

  it("lists a creator plus word rule and a hidden album as rows, each undoable", async () => {
    await field("Find or block a word").fill("");
    await group("Creators").click();
    expect(await chips().count()).toBe(1);
    await admin.getByRole("button", { name: /^Unblock @creator-\d+ \+ "word-\d+"$/ }).click();
    await expect.poll(async () => (await ruleIds()).length).toBe(134);
    await admin.getByRole("button", { name: "Undo" }).click();
    await expect.poll(async () => (await ruleIds()).length).toBe(135);
    await group("Albums").click();
    await admin.getByRole("button", { name: /^Show Album \d+ again$/ }).click();
    await expect.poll(async () => (await ruleIds()).length).toBe(134);
    await admin.getByRole("button", { name: "Undo" }).click();
    await expect.poll(async () => (await ruleIds()).length).toBe(135);
    expect(await overflow()).toBe(0);
  });

  it("adds a creator plus word rule and clears everything from More options", async () => {
    await admin.getByText("More options").click();
    const pair = admin.getByRole("form", { name: "Block a creator's title word" });
    const add = pair.locator("button");
    await field("Creator").fill("@creator-03");
    await field("Title word").fill("Orbit");
    expect([await add.textContent(), await add.isDisabled()]).toEqual(["Blocked", true]);
    await field("Title word").fill("#");
    expect(await add.isDisabled()).toBe(true);
    await field("Title word").fill("meadow");
    await add.click();
    await expect.poll(ruleIds).toContain("block:userWord:creator-03|meadow");
    expect(await overflow()).toBe(0);

    await admin.getByRole("button", { name: "Clear all rules" }).click();
    await expect.poll(ruleIds).toEqual([]);
    await admin.getByRole("button", { name: "Undo" }).click();
    await expect.poll(async () => (await ruleIds()).length).toBe(136);
  });
});
