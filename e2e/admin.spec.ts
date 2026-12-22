/** The built dev extension loads and its admin page works at 390x844. */

import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Frame } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import realStorage from "../src/background/testdata/v8-storage.json";
import { censoredLabel } from "../src/dev/censor";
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
    await admin.getByRole("textbox", { name: "Creator", exact: true }).fill("creator-03");
    await admin.getByRole("button", { name: "Add rule" }).click();
    await admin.getByRole("button", { name: "Highlight" }).first().click();
    await admin.getByLabel("Match").selectOption("word");
    await admin.getByRole("textbox", { name: "Word", exact: true }).fill("Lantern");
    await admin.getByRole("button", { name: "Add rule" }).click();

    await admin.getByText(`@${censoredLabel("creator", "creator-03")}`).waitFor();
    await admin.getByText(`"${censoredLabel("word", "lantern")}"`).waitFor();
    expect(await admin.getByText("@creator-03").count()).toBe(0);
    const rules = await storage<{ rules: { id: string }[] }>("bo:rules");
    expect(rules.rules.map((rule) => rule.id)).toEqual([
      "block:user:creator-03",
      "highlight:word:titleAndUser:lantern",
    ]);
    await screenshot("admin-rules-390.png");
  });

  it("removes a rule and undoes the removal", async () => {
    await admin.getByRole("button", { name: "Remove rule" }).first().click();
    await admin.getByText("Rule removed").waitFor();
    expect((await storage<{ rules: unknown[] }>("bo:rules")).rules).toHaveLength(1);
    await admin.getByRole("button", { name: "Undo" }).click();
    await admin.getByText("Undone").waitFor();
    expect((await storage<{ rules: unknown[] }>("bo:rules")).rules).toHaveLength(2);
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
