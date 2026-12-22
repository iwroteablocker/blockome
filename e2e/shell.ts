/** Shared steps for the specs that drive the shell over the mock's pages. */

import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Locator, Page } from "playwright-core";
import { album } from "../mock/server.mjs";
import type { MockAlbum } from "../mock/server.mjs";
import { ARTIFACTS, builtExtension, launchFirefox } from "./firefox";
import type { Session } from "./firefox";

const dev = builtExtension("dev");

export type ShellSession = Session & {
  /** Uncaught errors and `console.error` lines of every page since launch. */
  errors: string[];
  open(path: string): Promise<void>;
  stored<T>(key: string): Promise<T | undefined>;
  /** Writes storage from the background page, the way another tab's change arrives. */
  seed(values: Record<string, unknown>): Promise<void>;
  screenshot(name: string): Promise<void>;
  /**
   * A finger going down, moving or coming up at a point of the page, as native input: Firefox
   * derives its own pointer events, scrolling, context menu and click from it. Playwright's
   * Firefox only taps.
   */
  touch(phase: "down" | "move" | "up", point: { x: number; y: number }): Promise<void>;
};

export async function launchShell(): Promise<ShellSession> {
  const session = await launchFirefox();
  const { page, rdp, mock } = session;
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await rdp.installAddon(dev.path);
  // A fresh window leaves the focus in the address bar, and Firefox then refuses fullscreen.
  await rdp.evalInBrowser(
    `(() => {
      const window = Services.wm.getMostRecentWindow("navigator:browser");
      Services.focus.activeWindow = window;
      window.gBrowser.selectedBrowser.focus();
    })()`,
  );
  return {
    ...session,
    errors,
    async open(path) {
      await page.goto(`${mock.origin}${path}`);
    },
    async stored<T>(key: string) {
      const values = await rdp.evalInBackground<Record<string, T>>(
        dev.id,
        `browser.storage.local.get(${JSON.stringify(key)})`,
      );
      return values[key];
    },
    async seed(values) {
      const json = JSON.stringify(values);
      await rdp.evalInBackground(dev.id, `browser.storage.local.set(${json})`);
    },
    async screenshot(name) {
      mkdirSync(ARTIFACTS, { recursive: true });
      await page.screenshot({ path: join(ARTIFACTS, name) });
    },
    async touch(phase, { x, y }) {
      const native = phase === "up" ? "TOUCH_REMOVE" : "TOUCH_CONTACT";
      await rdp.evalInBrowser(`(() => {
        const window = Services.wm.getMostRecentWindow("navigator:browser");
        const page = window.gBrowser.selectedBrowser.getBoundingClientRect();
        const { windowUtils, devicePixelRatio: scale } = window;
        windowUtils.sendNativeTouchPoint(1, windowUtils[${JSON.stringify(native)}],
          (window.mozInnerScreenX + page.x + ${x}) * scale,
          (window.mozInnerScreenY + page.y + ${y}) * scale, 1, 90);
      })()`);
    },
  };
}

/** The mock's albums `from`..`to`, in list order. */
export const albumRange = (from: number, to: number): MockAlbum[] =>
  Array.from({ length: to - from + 1 }, (_, offset) => album(from + offset));

/** Sideways overflow of the page and of the shell's own scroller, in pixels. */
export const overflow = (page: Page): Promise<number> =>
  page.evaluate(() => {
    const root = document.documentElement;
    const list = document.querySelector("block-ome")?.shadowRoot?.querySelector(".bo-page");
    return Math.max(
      root.scrollWidth - root.clientWidth,
      list ? list.scrollWidth - list.clientWidth : 0,
    );
  });

/** Where everything the page loaded came from. */
export const resourceOrigins = (page: Page): Promise<string[]> =>
  page.evaluate(() => [
    ...new Set(performance.getEntriesByType("resource").map((entry) => new URL(entry.name).origin)),
  ]);

export const cards = (page: Page): Locator => page.locator(".bo-card");
export const pill = (page: Page): Locator => page.locator(".bo-filter-pill");
export const sheet = (page: Page): Locator => page.getByRole("dialog");
export const nav = (page: Page, name: "Browse" | "Next Up" | "Library"): Locator =>
  page
    .getByRole("navigation", { name: "Main" })
    .getByRole("button", { name: new RegExp(`^${name}`) });
/** Sideways overflow inside the open sheet, in pixels. */
export const sheetOverflow = (page: Page): Promise<number> =>
  sheet(page)
    .locator(".bo-sheet-body")
    .evaluate((body) => body.scrollWidth - body.clientWidth);
export const snackbar = (page: Page): Locator => page.locator(".bo-snackbar");
export const undo = (page: Page): Promise<void> =>
  snackbar(page).getByRole("button", { name: "Undo" }).click();
