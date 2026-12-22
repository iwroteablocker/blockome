/**
 * Live Erome structure check, run by hand before a release: the shipped parsers against four
 * public pages. Prints counts only, never a title, name or address, and stops at the first
 * wait page. Run: `npm run canary`.
 */

import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { Window } from "happy-dom";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const SITE = "https://www.erome.com";
const PAUSE_MS = 3000;
const TIMEOUT_MS = 15_000;
const USER_AGENT = "Mozilla/5.0 (Android 15; Mobile; rv:151.0) Gecko/151.0 Firefox/151.0";

const { outputFiles } = await build({
  stdin: {
    contents: `export * from "./src/erome/list-page"; export * from "./src/erome/routes";
      export * from "./src/erome/album-page";`,
    resolveDir: ROOT,
  },
  bundle: true,
  format: "esm",
  define: { __DEV__: "false" },
  write: false,
});
const erome = await import(
  `data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString("base64")}`
);
globalThis.DOMParser = new Window({ settings: { disableJavaScriptEvaluation: true } }).DOMParser;

const pause = () => new Promise((resolve) => setTimeout(resolve, PAUSE_MS));
const request = (url, init) =>
  fetch(url, { ...init, headers: { "user-agent": USER_AGENT, accept: "text/html" } });

function fail(what) {
  console.error(`canary: ${what}`);
  process.exit(1);
}

async function checkList(name, route) {
  const url = erome.eromeUrl(route, SITE);
  const result = await erome.fetchListPage(url, route, { fetch: request, timeoutMs: TIMEOUT_MS });
  if (!result.ok) fail(`${name}: ${result.reason}`);
  const { cards, nextUrl } = result.page;
  const having = (test) => cards.filter(test).length;
  console.log(
    `${name}: ${cards.length} cards, ${having((card) => card.creator)} with a creator, ` +
      `${having((card) => card.cover)} with a cover, ${having((card) => card.title)} with a title, ` +
      `${having((card) => card.videos + card.images > 0)} with a count, next page ${nextUrl ? "yes" : "no"}`,
  );
  if (!cards.length || having((card) => !card.creator || !card.cover))
    fail(`${name}: cards lack parts`);
  await pause();
  return cards;
}

const hot = await checkList("explore", { kind: "explore", sort: "hot" });
await checkList("search", { kind: "search", query: "video", sort: "new" });
await checkList("profile", { kind: "profile", name: hot[0].creator, tab: "all" });
const page = await request(erome.eromeUrl({ kind: "album", id: hot[0].id }, SITE));
const html = new DOMParser().parseFromString(await page.text(), "text/html");
const result = erome.parseAlbumPage(
  html,
  hot[0].id,
  erome.eromeUrl({ kind: "album", id: hot[0].id }, SITE),
);
if (!result.ok) fail(`album: ${result.reason}`);
const { album } = result;
const clips = album.media.filter((item) => item.kind === "clip");
console.log(
  `album: ${album.tags.length} tags, ${clips.length} clips, ${clips.filter((clip) => clip.poster).length} with a still, ` +
    `${clips.filter((clip) => clip.shape).length} with a shape, ${album.media.length - clips.length} photos, ` +
    `creator ${album.creator ? "yes" : "no"}, ${album.reposters.length} reposters, ${album.commenters.length} commenters`,
);
const { videos, images } = hot[0];
if (!album.creator || clips.length !== videos || album.media.length !== videos + images)
  fail("album: parts are missing");
