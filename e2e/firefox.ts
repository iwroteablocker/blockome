/**
 * Headless Firefox for the e2e ring: Playwright's cached Firefox at 390x844, the mock Erome
 * server, and a debugger connection for installing the built extension.
 */

import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { firefox } from "playwright-core";
import type { BrowserContext, Frame, Page } from "playwright-core";
import { startMockServer } from "../mock/server.mjs";
import type { MockServer } from "../mock/server.mjs";
import { RdpClient } from "./rdp";

export const ROOT = fileURLToPath(new URL("../", import.meta.url));
export const ARTIFACTS = process.env.BO_ARTIFACTS ?? join(ROOT, "artifacts");
export const VIEWPORT = { width: 390, height: 844 };
/** When this Firefox takes a touch for a long press; later than usual so tests can tell sides apart. */
export const FIREFOX_LONG_PRESS_MS = 1500;

/** Built extension directory and the add-on ID its manifest declares. */
export function builtExtension(target: "dev" | "release"): { path: string; id: string } {
  const path = join(ROOT, "dist", target);
  const manifest = JSON.parse(readFileSync(join(path, "manifest.json"), "utf8")) as {
    browser_specific_settings: { gecko: { id: string } };
  };
  return { path, id: manifest.browser_specific_settings.gecko.id };
}

/** Fixed internal UUIDs so extension page URLs are known before install. */
const UUIDS: Record<string, string> = {
  [builtExtension("dev").id]: "0b0e0d0e-0000-4000-8000-00000000de70",
  [builtExtension("release").id]: "0b0e0d0e-0000-4000-8000-0000000001e1",
};

export function extensionUrl(addonId: string, path: string): string {
  return `moz-extension://${UUIDS[addonId]}/${path}`;
}

async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  await new Promise((resolve) => server.close(resolve));
  if (!address || typeof address === "string") throw new Error("no free port");
  return address.port;
}

export type Session = {
  context: BrowserContext;
  page: Page;
  rdp: RdpClient;
  mock: MockServer;
  close(): Promise<void>;
};

export async function launchFirefox(): Promise<Session> {
  const port = await freePort();
  const profile = await mkdtemp(join(tmpdir(), "block-ome-e2e-"));
  const context = await firefox.launchPersistentContext(profile, {
    headless: true,
    viewport: VIEWPORT,
    acceptDownloads: true,
    args: ["-start-debugger-server", String(port)],
    firefoxUserPrefs: {
      "devtools.debugger.remote-enabled": true,
      "devtools.debugger.prompt-connection": false,
      "devtools.chrome.enabled": true,
      "dom.w3c_touch_events.enabled": 1,
      // Playwright lets every page play aloud; a real Firefox waits for the user's first touch.
      "media.autoplay.default": 1,
      // Fullscreen then covers the emulated phone screen instead of resizing the headless window.
      "full-screen-api.ignore-widgets": true,
      "ui.click_hold_context_menus.delay": FIREFOX_LONG_PRESS_MS,
      "extensions.webextensions.uuids": JSON.stringify(UUIDS),
      // Event pages would otherwise suspend mid-test and drop the debugger target.
      "extensions.background.idle.timeout": 600_000,
    },
  });
  const [rdp, mock] = await Promise.all([RdpClient.connect(port), startMockServer()]);
  const page = context.pages()[0] ?? (await context.newPage());
  return {
    context,
    page,
    rdp,
    mock,
    async close() {
      rdp.close();
      await context.close();
      await mock.close();
      await rm(profile, { recursive: true, force: true });
    },
  };
}

/**
 * Opens an extension page full-viewport inside the mock's test frame. Playwright's Firefox
 * cannot drive a top-level moz-extension page, but it can drive one in a frame; the dev
 * build lists its pages as web-accessible for exactly this.
 */
export async function openExtensionPage(session: Session, url: string): Promise<Frame> {
  await session.page.goto(`${session.mock.origin}/__frame?src=${encodeURIComponent(url)}`);
  const deadline = Date.now() + 10_000;
  for (;;) {
    const frame = session.page
      .frames()
      .find((candidate) => candidate.url().startsWith("moz-extension:"));
    if (frame) {
      await frame.waitForLoadState("load");
      return frame;
    }
    if (Date.now() > deadline) throw new Error(`extension page did not load: ${url}`);
    await session.page.waitForTimeout(100);
  }
}
