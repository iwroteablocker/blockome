/**
 * Real upgrade: install the v0.8.0 tree from the `legacy-v0.8.0` tag, seed it through its
 * own config and history code, install the v1 release build over the same add-on ID, and
 * check the migration and that the v0.8.0 keys survive byte for byte.
 */

import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import seed from "../src/background/testdata/v8-storage.json";
import { builtExtension, launchFirefox, ROOT } from "./firefox";
import type { Session } from "./firefox";

type Stored = Record<string, unknown>;

const release = builtExtension("release");

/** Runs inside the v0.8.0 background page: loads its shared modules and saves like its import. */
const SEED_THROUGH_LEGACY_CODE = `(async () => {
  for (const path of ["shared/extension-api.js", "shared/config.js", "shared/history.js"]) {
    await new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "/" + path;
      script.onload = resolve;
      script.onerror = reject;
      document.head.append(script);
    });
  }
  const shared = globalThis.FeedFilterShared;
  await shared.config.saveConfig(${JSON.stringify(seed.feedFilterConfig)});
  await shared.history.ensureLoaded();
  shared.history.bulkImport(${JSON.stringify(seed.feedFilterHistory)});
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const stored = await browser.storage.local.get("feedFilterHistory");
    if (Object.keys(stored.feedFilterHistory ?? {}).length > 0) break;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return browser.storage.local.get();
})()`;

let session: Session;
let legacyDir: string;

beforeAll(async () => {
  legacyDir = await mkdtemp(join(tmpdir(), "block-ome-v080-"));
  const archive = join(legacyDir, "legacy.tar");
  execFileSync("git", ["-C", ROOT, "archive", "--format=tar", "-o", archive, "legacy-v0.8.0"]);
  execFileSync("tar", ["-xf", archive, "-C", legacyDir]);
  session = await launchFirefox();
});

afterAll(async () => {
  await session?.close();
  await rm(legacyDir, { recursive: true, force: true });
});

describe("upgrade from v0.8.0", () => {
  let before: Stored;
  let after: Stored;

  it("installs v0.8.0 on the production ID and seeds it through its own code", async () => {
    expect(await session.rdp.installAddon(legacyDir)).toBe(release.id);
    before = await session.rdp.evalInBackground<Stored>(release.id, SEED_THROUGH_LEGACY_CODE);
    expect(Object.keys(before).sort()).toEqual(["feedFilterConfig", "feedFilterHistory"]);
    expect(before.feedFilterHistory).toEqual(seed.feedFilterHistory);
  });

  it("installs the v1 release over it and migrates on start", async () => {
    expect(await session.rdp.installAddon(release.path)).toBe(release.id);
    await expect
      .poll(
        () =>
          session.rdp.evalInBackground<Stored>(
            release.id,
            'browser.storage.local.get("bo:schema")',
          ),
        {
          timeout: 15_000,
        },
      )
      .toEqual({ "bo:schema": 9 });
    after = await session.rdp.evalInBackground<Stored>(release.id, "browser.storage.local.get()");
  });

  it("leaves the v0.8.0 keys untouched", () => {
    expect(after.feedFilterConfig).toEqual(before.feedFilterConfig);
    expect(after.feedFilterHistory).toEqual(before.feedFilterHistory);
  });

  it("migrates rules, settings, pinned tags and every mark", () => {
    const rules = (after["bo:rules"] as { rules: { id: string }[] }).rules.map((rule) => rule.id);
    expect(rules).toEqual([
      "block:user:creator-01",
      "block:user:creator-02",
      "block:word:titleAndUser:granite",
      "block:word:titleAndUser:🌊",
      "block:userWord:creator-03|orbit",
      "highlight:user:creator-05",
      "highlight:word:titleAndUser:lantern",
    ]);
    expect(after["bo:settings"]).toEqual({
      enabled: true,
      videosOnly: false,
      hiddenMode: "dim",
      marks: { seen: false, opened: true },
      highlight: { color: "#22c55e", strength: 2 },
      nextUp: { random: false, catchBackgroundTabs: false },
    });
    expect((after["bo:lib"] as { pinnedTags: string[] }).pinnedTags).toEqual([
      "meadow",
      "lantern walk",
    ]);
    const marks = Object.entries(after)
      .filter(([key]) => key.startsWith("bo:hist:"))
      .flatMap(([, shard]) => Object.entries(shard as Record<string, [number, number]>));
    expect(Object.fromEntries(marks)).toEqual(
      Object.fromEntries(
        Object.entries(seed.feedFilterHistory).map(([id, mark]) => [id, [mark.st, mark.ts]]),
      ),
    );
    expect((after["bo:snapshots"] as { reason: string }[]).map((entry) => entry.reason)).toEqual([
      "from v0.8.0",
    ]);
  });
});
