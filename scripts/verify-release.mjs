/**
 * Release gate run by `npm run check` after the builds: no dev code or dev resources in the
 * release bundle, the production add-on ID and permissions, a size budget, and a
 * byte-for-byte identical result when the release is built twice.
 */

import { createHash } from "node:crypto";
import { mkdtemp, readFile, readdir, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { build, DEV_ID, RELEASE_ID } from "./build.mjs";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const RELEASE_DIR = join(ROOT, "dist/release");
const DEV_DIR = join(ROOT, "dist/dev");

/** Release code and styles, icons excluded. Raise deliberately when a slice adds a surface. */
const SIZE_BUDGET_BYTES = 500_000;
/** esbuild names every bundled module in a comment; dev-only modules live in src/dev/. */
const DEV_MODULE_MARKER = "// src/dev/";
/** The dev-only Capture button's label; its absence proves the button itself is gone. */
const CAPTURE_LABEL = "Capture DOM structure";
/** Exactly what a release may ask for; any change needs the maintainer's approval. */
const RELEASE_PERMISSIONS = ["storage", "https://www.erome.com/*"];
/** The only pages the content script may run on. */
const RELEASE_MATCHES = ["https://www.erome.com/*"];

const failures = [];
const fail = (message) => failures.push(message);

/** True when a manifest asks for anything beyond, or short of, the release allowlist. */
function hasUnapprovedPermissions(manifest) {
  const asked = JSON.stringify([...(manifest.permissions ?? [])].sort());
  return (
    asked !== JSON.stringify([...RELEASE_PERMISSIONS].sort()) || "optional_permissions" in manifest
  );
}

async function listFiles(dir) {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => relative(dir, join(entry.parentPath, entry.name)))
    .sort();
}

async function fingerprint(dir) {
  const lines = [];
  for (const file of await listFiles(dir)) {
    const hash = createHash("sha256")
      .update(await readFile(join(dir, file)))
      .digest("hex");
    lines.push(`${hash}  ${file}`);
  }
  return lines.join("\n");
}

async function bundleText(dir) {
  const files = (await listFiles(dir)).filter((file) => file.endsWith(".js"));
  const texts = await Promise.all(files.map((file) => readFile(join(dir, file), "utf8")));
  return texts.join("\n");
}

const releaseManifest = JSON.parse(await readFile(join(RELEASE_DIR, "manifest.json"), "utf8"));
const devManifest = JSON.parse(await readFile(join(DEV_DIR, "manifest.json"), "utf8"));

if (releaseManifest.browser_specific_settings.gecko.id !== RELEASE_ID) {
  fail("release manifest must carry the production add-on ID");
}
if (devManifest.browser_specific_settings.gecko.id !== DEV_ID) {
  fail("dev manifest must carry the dev add-on ID");
}
if (hasUnapprovedPermissions(releaseManifest)) {
  fail(
    `release permissions ${JSON.stringify(releaseManifest.permissions)} must be exactly ` +
      `${JSON.stringify(RELEASE_PERMISSIONS)}, with no optional_permissions`,
  );
}
if (!hasUnapprovedPermissions(devManifest)) {
  fail("dev manifest lacks its mock host permission, so the permission check above proves nothing");
}
const matches = releaseManifest.content_scripts.flatMap((script) => script.matches);
if (JSON.stringify(matches) !== JSON.stringify(RELEASE_MATCHES)) {
  fail(`release content scripts run on ${JSON.stringify(matches)}`);
}
if ("web_accessible_resources" in releaseManifest) {
  fail("release exposes web_accessible_resources");
}

const releaseFiles = await listFiles(RELEASE_DIR);
if (releaseFiles.some((file) => file.startsWith("dev/"))) fail("release contains dev/ resources");
if ((await bundleText(RELEASE_DIR)).includes(DEV_MODULE_MARKER)) {
  fail("release bundle contains dev-only modules (src/dev/)");
}
if ((await bundleText(RELEASE_DIR)).includes(CAPTURE_LABEL)) {
  fail("release bundle contains the Capture DOM button");
}
for (const marker of [DEV_MODULE_MARKER, CAPTURE_LABEL]) {
  if (!(await bundleText(DEV_DIR)).includes(marker)) {
    fail(`dev bundle lacks ${JSON.stringify(marker)}, so its check above proves nothing`);
  }
}

let releaseBytes = 0;
for (const file of releaseFiles.filter((name) => !name.startsWith("icons/"))) {
  releaseBytes += (await stat(join(RELEASE_DIR, file))).size;
}
if (releaseBytes > SIZE_BUDGET_BYTES) {
  fail(`release is ${releaseBytes} bytes, over the ${SIZE_BUDGET_BYTES}-byte budget`);
}

const scratch = await mkdtemp(join(tmpdir(), "block-ome-repro-"));
try {
  await build("release", join(scratch, "a"));
  await build("release", join(scratch, "b"));
  const [first, second, committed] = await Promise.all([
    fingerprint(join(scratch, "a")),
    fingerprint(join(scratch, "b")),
    fingerprint(RELEASE_DIR),
  ]);
  if (first !== second || first !== committed) fail("release build is not reproducible");
} finally {
  await rm(scratch, { recursive: true, force: true });
}

if (failures.length > 0) {
  for (const message of failures) console.error(`verify-release: ${message}`);
  process.exit(1);
}
console.log(
  `verify-release: ok (${releaseBytes} of ${SIZE_BUDGET_BYTES} bytes, no dev code, reproducible)`,
);
