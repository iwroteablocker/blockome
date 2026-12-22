/**
 * Sends a build to AMO to be signed. Only on the maintainer's explicit decision: see docs/release.md.
 *
 *   node scripts/sign-amo.mjs dev      unlisted, dev add-on ID, for phone checks
 *   node scripts/sign-amo.mjs rc       unlisted, production ID, the release candidate
 *   node scripts/sign-amo.mjs listed   listed, production ID, with the source for the reviewer
 *   ... --dry-run                      builds, packs, and prints the command instead of running it
 *
 * `web-ext` reads WEB_EXT_API_KEY and WEB_EXT_API_SECRET from the environment itself. This
 * script only checks that they are there; it never prints them or puts them on a command line.
 */

import { spawnSync } from "node:child_process";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { AMO_DIR, packageForAmo } from "./package-amo.mjs";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const CREDENTIALS = ["WEB_EXT_API_KEY", "WEB_EXT_API_SECRET"];
const PLANS = {
  dev: { target: "dev", channel: "unlisted" },
  rc: { target: "release", channel: "unlisted" },
  listed: { target: "release", channel: "listed" },
};

function fail(message) {
  console.error(`sign-amo: ${message}`);
  process.exit(1);
}

const [name, ...flags] = process.argv.slice(2);
const plan = Object.hasOwn(PLANS, name ?? "") ? PLANS[name] : null;
if (!plan) fail(`say what to sign: ${Object.keys(PLANS).join(", ")}`);
const isDryRun = flags.includes("--dry-run");
const missing = CREDENTIALS.filter((variable) => !process.env[variable]);
if (!isDryRun && missing.length > 0) fail(`${missing.join(" and ")} must be set`);
const isDirty = spawnSync("git", ["-C", ROOT, "status", "--porcelain"]).stdout.length > 0;
if (!isDryRun && isDirty) fail("commit or remove local changes first: the source zip holds HEAD");

const { source } = await packageForAmo();
const args = [
  "sign",
  `--channel=${plan.channel}`,
  `--source-dir=${join(ROOT, "dist", plan.target)}`,
  `--artifacts-dir=${join(AMO_DIR, "signed")}`,
  "--no-config-discovery",
  "--no-input",
  ...(plan.channel === "listed" ? [`--upload-source-code=${source}`] : []),
];
if (isDryRun) {
  console.log(["web-ext", ...args].join(" ").replaceAll(ROOT, ""));
} else {
  const command = join(ROOT, "node_modules/.bin/web-ext");
  const { status } = spawnSync(command, args, { cwd: ROOT, stdio: "inherit" });
  if (status === 0) console.log(`signed files are in ${relative(ROOT, join(AMO_DIR, "signed"))}`);
  process.exit(status ?? 1);
}
