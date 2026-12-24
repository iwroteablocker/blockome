/**
 * Builds the extension. `dev` adds the censor module, bundled clips, its own add-on ID and
 * the test-frame resources; `release` is what AMO receives. Output is byte-for-byte
 * reproducible: no timestamps, no minified names, no source maps.
 *
 *   node scripts/build.mjs                  -> dist/dev and dist/release
 *   node scripts/build.mjs release <outDir> -> one target into outDir
 */

import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { build as esbuild } from "esbuild";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

export const RELEASE_ID = "{3d1fdf57-15f6-467d-85f8-cfde5074f6f6}";
export const DEV_ID = "block-ome-dev@block-ome.invalid";

const EROME_PAGES = "https://www.erome.com/*";
const MOCK_PAGES = "http://127.0.0.1/*";

const POPUP = "popup/index.html";

const ICONS = {
  16: "icon-16.png",
  32: "icon-32.png",
  48: "icon-48.png",
  96: "icon-96.png",
  128: "icon-128.png",
};

function manifest(target, version) {
  const isDev = target === "dev";
  const iconPaths = Object.fromEntries(
    Object.entries(ICONS).map(([size, file]) => [size, `icons/${file}`]),
  );
  return {
    manifest_version: 2,
    name: isDev ? "block-ome (dev)" : "block-ome: Erome blocklist & filter",
    version,
    description:
      "Filter the Erome feed locally. Block by user, title word, or combo. Hide photo-only albums. Highlight rules. No tracking.",
    // The mock Erome's host lets the Firefox ring scan loaded mock tabs; release never asks.
    permissions: ["storage", EROME_PAGES, ...(isDev ? [MOCK_PAGES] : [])],
    background: { scripts: ["background.js"], persistent: false },
    content_scripts: [
      {
        matches: [EROME_PAGES, ...(isDev ? [MOCK_PAGES] : [])],
        // The mock's frame page hosts extension pages in the Firefox ring; it is not Erome.
        ...(isDev ? { exclude_matches: [`${MOCK_PAGES.slice(0, -1)}__frame*`] } : {}),
        js: ["font.js", "content.js"],
        run_at: "document_start",
      },
    ],
    options_ui: { page: "admin/index.html", open_in_tab: true },
    browser_action: {
      default_title: "block-ome",
      default_popup: POPUP,
      default_icon: { 16: iconPaths[16], 32: iconPaths[32] },
    },
    icons: iconPaths,
    ...(isDev ? { web_accessible_resources: ["admin/index.html", POPUP, "dev/clips/*.mp4"] } : {}),
    browser_specific_settings: {
      gecko: {
        id: isDev ? DEV_ID : RELEASE_ID,
        strict_min_version: "140.0",
        data_collection_permissions: { required: ["none"] },
      },
      gecko_android: { strict_min_version: "142.0" },
    },
  };
}

/** The shell's styles ship inside content.js as strings, where their comments would ship too. */
const cssAsText = {
  name: "css-as-text",
  setup(bundler) {
    bundler.onLoad({ filter: /\.css$/ }, async ({ path }) => {
      const styles = await readFile(path, "utf8");
      return { contents: styles.replace(/\/\*[\s\S]*?\*\//g, ""), loader: "text" };
    });
  },
};

/** Builds one target into outDir, replacing whatever was there. */
export async function build(target, outDir) {
  const isDev = target === "dev";
  const { version } = JSON.parse(await readFile(`${ROOT}package.json`, "utf8"));
  await rm(outDir, { recursive: true, force: true });
  await mkdir(outDir, { recursive: true });
  const shared = {
    absWorkingDir: ROOT,
    outdir: outDir,
    bundle: true,
    format: "iife",
    target: "firefox140",
    jsx: "automatic",
    jsxImportSource: "preact",
    define: { __DEV__: String(isDev) },
    minifySyntax: true,
    legalComments: "eof",
    charset: "utf8",
    logLevel: "warning",
  };
  await esbuild({
    ...shared,
    entryPoints: {
      background: "src/background/main.ts",
      "admin/admin": "src/admin/main.tsx",
      "popup/popup": "src/popup/main.tsx",
    },
  });
  // The shell carries its styles and font inside scripts: files it could load from the page
  // would have to be web-accessible, which would let Erome detect the add-on. The font is a
  // script of its own, so that the admin page and the popup load the same single copy.
  await esbuild({
    ...shared,
    entryPoints: { content: "src/content/main.tsx" },
    plugins: [cssAsText],
  });
  await esbuild({
    ...shared,
    entryPoints: { font: "src/ui/font-data.ts" },
    loader: { ".woff2": "binary" },
  });
  await cp(`${ROOT}static/icons`, `${outDir}/icons`, { recursive: true });
  await cp(`${ROOT}static/fonts`, `${outDir}/licenses`, { recursive: true });
  await cp(`${ROOT}src/admin/index.html`, `${outDir}/admin/index.html`);
  await cp(`${ROOT}src/popup/index.html`, `${outDir}/${POPUP}`);
  if (isDev) await cp(`${ROOT}mock/clips`, `${outDir}/dev/clips`, { recursive: true });
  await writeFile(
    `${outDir}/manifest.json`,
    `${JSON.stringify(manifest(target, version), null, 2)}\n`,
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [target, outDir] = process.argv.slice(2);
  if (target) await build(target, outDir ?? `${ROOT}dist/${target}`);
  else
    await Promise.all([build("dev", `${ROOT}dist/dev`), build("release", `${ROOT}dist/release`)]);
}
