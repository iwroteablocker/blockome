/**
 * Zero-dependency mock of the Erome pages and endpoints block-ome touches, with neutral
 * synthetic content. Page structure follows docs/spec/erome.md. Run: `npm run mock`.
 *
 * Failure switches on any route: `?fail=timeout` (never answers), `?fail=lost` (does the work,
 * then never answers), `?fail=419` (stale CSRF), `?fail=interstitial` (anti-bot wait page),
 * `?fail=slow` (answers as usual, but late).
 * `?as=guest` is a logged-out visitor. A test holding the server handle can set both without a
 * query, for requests whose URL it does not choose: `failNext` and `setGuest`. `removeAlbum`
 * makes an album answer 410, as one its creator deleted does.
 *
 * `?notice=1` puts the age notice on the page until it is accepted.
 *
 * An album plays a long portrait clip, a long landscape one, then a short one, as far as it has
 * clips. `?media=offsite` points them at another host, as Erome's do; nothing answers there.
 *
 * Searches: `/search?q=nothing` finds no album, `/search?q=photos` many pages of photo albums.
 */

import { createReadStream, statSync } from "node:fs";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";

const CLIP_DIR = fileURLToPath(new URL("./clips/", import.meta.url));
const CSRF_TOKEN = "mock-csrf-token";
const SLOW_MS = 1500;
const CARDS_PER_PAGE = 36;
const PAGE_COUNT = 3;
const PHOTO_PAGE_COUNT = 9;
const INTERNAL_ID_BASE = 7_000_000;
const CREATOR_COUNT = 12;
const WORDS = ["sunrise", "harbor", "meadow", "lantern", "granite", "willow", "orbit", "pebble"];
const COLLECTIONS = [
  { id: "c101", name: "Collection one" },
  { id: "c102", name: "Collection two" },
  { id: "c103", name: "Collection three" },
];

/** The clip files of an album's first, second and third clip, and how the page announces them. */
const ALBUM_CLIPS = [
  { file: "clip-5.mp4", player: "vjs-portrait" },
  { file: "clip-4.mp4", player: "vjs-16-9" },
  { file: "clip-2.mp4", player: "vjs-portrait" },
];
/** Every so many albums one has no comments, and one no reposters. */
const QUIET_EVERY = 5;
const UNSHARED_EVERY = 7;

const pad = (value, width) => String(value).padStart(width, "0");
const escapeHtml = (value) =>
  String(value).replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

const creatorName = (index) => `creator-${pad((index % CREATOR_COUNT) + 1, 2)}`;

/** Album n (1-based) is fully determined by its index, so every run serves the same pages. */
export function album(index) {
  const words = [WORDS[index % WORDS.length], WORDS[(index * 3 + 1) % WORDS.length]];
  return {
    id: `mk${pad(index, 6)}`,
    index,
    title: `Album ${pad(index, 3)} ${words.join(" ")}`,
    user: creatorName(index),
    videos: index % 4 === 0 ? 0 : (index % 3) + 1,
    images: (index % 5) + 1,
    views: index * 37,
    tags: words,
    reposters: index % UNSHARED_EVERY ? [creatorName(index + 3), creatorName(index + 4)] : [],
    commenters: index % QUIET_EVERY ? [creatorName(index + 5), creatorName(index + 6)] : [],
  };
}

const albumsFor = (offset, page) =>
  Array.from({ length: CARDS_PER_PAGE }, (_, slot) =>
    album(offset + (page - 1) * CARDS_PER_PAGE + slot + 1),
  );

/**
 * `byline` is how the list names the uploader: Explore and search in full, reposts by name only.
 * As on Erome, the number in the element's id is not the album's id.
 */
function card(entry, byline) {
  const avatar =
    entry.index % 2
      ? `<img class="avatar" src="/thumb/${entry.user}.svg" alt="">`
      : `<div class="default-avatar">C</div>`;
  const user = {
    full: `<span class="album-user">${entry.user}</span>`,
    repost: `<div class="album-user">${entry.user}</div>`,
    none: "",
  }[byline];
  return `<div id="album-${INTERNAL_ID_BASE + entry.index}" class="col-sm-6 col-md-4 col-lg-3 album">
  <div class="album-thumbnail-container">
    <a class="album-link" href="/a/${entry.id}">
      <img class="album-thumbnail img-responsive active" src="/thumb/${entry.id}.svg" alt="" width="100%">
      <span class="album-bottom-right">
        ${entry.videos ? `<span class="album-videos">${entry.videos}</span>` : ""}
        <span class="album-images">${entry.images}</span>
      </span>
      <span class="album-bottom-views">${entry.views}</span>
    </a>
  </div>
  <div class="album-infos">
    ${byline === "full" ? avatar : ""}
    <div>
      <a class="album-title" href="/a/${entry.id}">${escapeHtml(entry.title)}</a>
      ${user}
    </div>
  </div>
</div>`;
}

const TAB_LINKS = {
  explore: ["/explore", "/explore/new"],
  search: ["/search?q=", "/search?q=&o=new"],
  profile: ["", "?t=posts", "?t=reposts"],
};
const tabs = (kind) =>
  `<div id="tabs">${TAB_LINKS[kind].map((href) => `<a class="menu-tab" href="${href}">Tab</a>`).join("")}</div>`;

const profileHead = (name) => `<div id="user">
  <div class="text-center relative"><img class="avatar" src="/thumb/${name}.svg" alt=""></div>
  <div class="text-center"><h1 class="username">${name}</h1></div>
</div>`;

/**
 * `?notice` asks for Erome's 18+ notice, shown until this browser has accepted it. Accepting takes
 * it off the page in place, as Erome does; with `?notice=reload` the page loads again instead.
 */
const ACCEPTED_COOKIE = "mock_disclaimer=1";
function ageNotice(url, isAccepted) {
  const mode = url.searchParams.get("notice");
  if (mode === null || isAccepted) return "";
  const clear =
    mode === "reload" ? "location.reload()" : "document.getElementById('disclaimer').remove()";
  return `<div id="disclaimer" style="position:fixed;inset:0;background:#fff"><button class="enter" onclick="fetch('/user/disclaimer',{method:'POST'}).then(()=>${clear})">Enter</button></div>`;
}

function layout({ title, head = "", body, guest }) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="csrf-token" content="${CSRF_TOKEN}">
<title>${escapeHtml(title)}</title>${head}
</head><body${guest ? "" : ' class="logged-in"'}>
<nav id="navbar"><a href="/explore">Explore</a> <a href="/explore/new">New</a>
<form action="/search" method="GET"><input name="q"></form></nav>
<div id="page">${body}</div>
<div id="dialogModal" class="modal"></div><div id="needAccount" class="modal"></div>
</body></html>`;
}

/** Erome leaves the grid out altogether when a list is empty; its tabs stay. */
function listPage(url, isAccepted, options) {
  const { title, path, entries, byline, kind } = options;
  const { pageCount = PAGE_COUNT, top = "", extraClass = "" } = options;
  const page = Number(url.searchParams.get("page") ?? "1");
  const next = new URL(url);
  next.searchParams.set("page", String(page + 1));
  const listed = entries(page);
  const hasNext = page < pageCount && listed.length > 0;
  const head = hasNext
    ? `\n<link rel="next" href="${escapeHtml(`${next.pathname}${next.search}`)}">`
    : "";
  const cards = listed.map((entry) => card(entry, byline(entry))).join("\n");
  const grid = `<div id="albums" class="page-content row${extraClass}" data-path="${path}">\n${cards}\n</div>`;
  return layout({
    title,
    head,
    guest: url.searchParams.get("as") === "guest",
    body: `${ageNotice(url, isAccepted)}${top}${tabs(kind)}${listed.length > 0 ? grid : "<p>No results</p>"}`,
  });
}

const personLinks = (name) =>
  `<a href="/${name}"><img class="avatar" src="/thumb/${name}.svg" alt=""></a><a href="/${name}">${name}</a>`;

/** Erome sets `poster` on the first player of a page and `data-poster` on the rest. */
function clipItem(entry, slot, mediaBase) {
  const { file, player } = ALBUM_CLIPS[slot];
  const poster = `${slot ? "data-poster" : "poster"}="/thumb/${entry.id}-clip-${slot}.svg"`;
  return `<div class="video"><video id="player-${slot}" class="player video-js ${player} vjs-big-play-centered" controls preload="none" playsinline ${poster}><source src="${mediaBase}/media/${file}" type="video/mp4" label="HD" res="720"></video></div>`;
}

const photoItem = (entry, slot) =>
  `<div class="img"><div class="img-box"><img class="img-front" src="/thumb/${entry.id}-${slot}.svg" width="270" height="480" alt=""></div><div class="img-blur"><img class="img-back" src="/thumb/${entry.id}-${slot}.svg" alt=""></div></div>`;

/** The first commenter comes back at the end, and a comment names a profile in its text. */
function comments({ commenters, user }) {
  const authors = commenters.length ? [...commenters, commenters[0]] : [];
  const rows = authors.map(
    (name, at) =>
      `<div id="comment_${at + 1}">${personLinks(name)}<div class="comment-content"><span class="comment-text">Words for <a href="/${user}-elsewhere">somebody</a></span></div></div>`,
  );
  return `<div class="comments"><h2 class="comments-title">Comments</h2><div class="list-comment">${rows.join("\n")}</div></div>`;
}

/** The class names and endpoints are assumed, as src/erome/reactions.ts explains. */
function reactionButtons(entry, isGuest, reactions) {
  const target = isGuest ? ` data-toggle="modal" data-target="#needAccount"` : "";
  const isOn = (kind) => (reactions.has(`/a/${entry.id}/${kind}`) ? " active" : "");
  const button = (kind) => `<a class="album-${kind}${isOn(kind)}"${target}>${kind}</a>`;
  return `${button("like")}\n${button("repost")}`;
}

function albumPage(url, index, { isGuest, reactions, isAccepted }) {
  const entry = album(index);
  const mediaBase = url.searchParams.get("media") === "offsite" ? "https://media.invalid" : "";
  const media = [
    ...Array.from({ length: entry.videos }, (_, slot) => clipItem(entry, slot, mediaBase)),
    ...Array.from({ length: entry.images }, (_, slot) => photoItem(entry, slot)),
  ]
    .map(
      (item, at) =>
        `<div id="Mk${pad(at, 6)}x"><div id="${at + 1}" class="media-group">${item}</div></div>`,
    )
    .join("\n");
  const tags = entry.tags
    .map((tag) => `<a class="album-tag" href="/search?q=${tag}">#${tag}</a>`)
    .join(" ");
  const save = isGuest
    ? `<a class="save-collection" data-toggle="modal" data-target="#needAccount">Save</a>`
    : `<a class="save-collection" id="save-collection-${entry.id}" data-target="#dialogModal">Save</a>`;
  const reposts =
    isGuest || entry.reposters.length === 0
      ? ""
      : `<div class="reposts">${entry.reposters.map(personLinks).join("\n")}</div>`;
  return layout({
    title: entry.title,
    guest: isGuest,
    body: `${ageNotice(url, isAccepted)}<div class="user-profile">${personLinks(entry.user)}</div>
<h1 class="album-title-page">${escapeHtml(entry.title)}</h1>
${save}
${reactionButtons(entry, isGuest, reactions)}
${reposts}
${media}
<p class="mt-10">${tags}</p>
${comments(entry)}
<script>var next_page = 'mk${pad(index + 1, 6)}';</script>`,
  });
}

function saveDialog(albumId, collections) {
  const rows = collections
    .map(({ id, name, albums }) => {
      const checked = albums.has(albumId) ? " checked" : "";
      return `<label class="collection-row"><input type="checkbox" class="checkbox-collection" data-collection="${id}" data-album="${albumId}"${checked}> <span class="collection-name">${escapeHtml(name)}</span></label>`;
    })
    .join("\n");
  return `<div class="modal-content save-dialog">\n${rows}\n<a class="create-collection" href="/collections/modal/create/${albumId}">New collection</a></div>`;
}

const DIALOGS = {
  save: (albumId, collections) => saveDialog(albumId, collections),
  unsave: (albumId) =>
    `<div class="modal-content"><button class="unsave-album-action" data-id="${albumId}">Remove</button></div>`,
  create: (albumId) =>
    `<div class="modal-content"><form class="create-collection-form" action="/collections/create" method="POST"><input type="hidden" name="album_id" value="${albumId}"><input name="name"><button type="submit">Create</button></form></div>`,
};

const svg = (seed) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="270" height="480"><rect width="270" height="480" fill="#4b5563"/><text x="135" y="250" font-size="28" fill="#d1d5db" text-anchor="middle" font-family="sans-serif">${escapeHtml(seed)}</text></svg>`;

function readBody(request) {
  return new Promise((resolve) => {
    let body = "";
    request.on("data", (chunk) => (body += chunk));
    request.on("end", () => resolve(new URLSearchParams(body)));
  });
}

/** Erome's CDN answers 403 without an erome.com Referer; here the mock origin stands in. */
function serveClip(request, response, name, origin) {
  const referer = request.headers.referer ?? "";
  if (!referer.startsWith(`${origin}/`)) {
    response.writeHead(403, { "content-type": "text/plain" }).end("Forbidden");
    return;
  }
  const file = `${CLIP_DIR}${name}`;
  const size = statSync(file).size;
  const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.range ?? "");
  const headers = { "content-type": "video/mp4", "accept-ranges": "bytes" };
  if (!range) {
    response.writeHead(200, { ...headers, "content-length": size });
    createReadStream(file).pipe(response);
    return;
  }
  const start = range[1] ? Number(range[1]) : size - Number(range[2]);
  const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
  if (start >= size || start > end) {
    response.writeHead(416, { "content-range": `bytes */${size}` }).end();
    return;
  }
  response.writeHead(206, {
    ...headers,
    "content-length": end - start + 1,
    "content-range": `bytes ${start}-${end}/${size}`,
  });
  createReadStream(file, { start, end }).pipe(response);
}

/** Pages must be asked for again each time, as Laravel's default headers demand. */
const html = (response, status, body) =>
  response
    .writeHead(status, {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-cache, private",
    })
    .end(body);
const json = (response, status, body) =>
  response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));

/** Erome answers a logged-out ajax request with 401 and sends any other one home. */
function refuseGuest(request, response) {
  if (request.headers["x-requested-with"] === "XMLHttpRequest") {
    return json(response, 401, { error: "Unauthenticated." });
  }
  return response.writeHead(302, { location: "/" }).end();
}

async function handleActions(request, response, path, { collections, reactions, isGuest }) {
  const dialog = /^\/collections\/modal\/(save|unsave|create)\/(\w+)$/.exec(path);
  if (dialog) {
    if (isGuest) return refuseGuest(request, response);
    return html(response, 200, DIALOGS[dialog[1]](dialog[2], collections));
  }
  if (request.method !== "POST") return false;
  if (request.headers["x-csrf-token"] !== CSRF_TOKEN) {
    return json(response, 419, { message: "CSRF token mismatch." });
  }
  if (isGuest) return refuseGuest(request, response);
  if (/^\/a\/\w+\/(like|repost)$/.test(path)) {
    if (!reactions.delete(path)) reactions.add(path);
    return json(response, 200, {});
  }
  const add = /^\/c\/(\w+)\/add-album$/.exec(path);
  const target = add && collections.find((collection) => collection.id === add[1]);
  if (target) {
    const albumId = (await readBody(request)).get("album_id") ?? "";
    if (!target.albums.delete(albumId)) target.albums.add(albumId);
    return json(response, 200, {});
  }
  const unsave = /^\/collections\/unsave\/(\w+)$/.exec(path);
  if (unsave) {
    for (const { albums } of collections) albums.delete(unsave[1]);
    return json(response, 200, { status: "success", album: unsave[1], msg: "Removed." });
  }
  if (path === "/collections/create") {
    const body = await readBody(request);
    const id = `c${101 + collections.length}`;
    collections.push({ id, name: body.get("name"), albums: new Set([body.get("album_id")]) });
    return json(response, 200, {});
  }
  return false;
}

function handlePage(url, response, state) {
  const { removed, isAccepted } = state;
  const path = url.pathname;
  if (path === "/" || path === "/explore" || path === "/explore/new") {
    const offset = path === "/explore/new" ? 500 : 0;
    const entries = (page) => albumsFor(offset, page);
    const options = { title: "Explore", path, kind: "explore", byline: () => "full", entries };
    return html(response, 200, listPage(url, isAccepted, options));
  }
  if (path === "/search") {
    const offset = url.searchParams.get("o") === "new" ? 300 : 200;
    const query = url.searchParams.get("q");
    const found = (page) => {
      if (query === "nothing") return [];
      if (query !== "photos") return albumsFor(offset, page);
      return albumsFor(offset, page).map((entry) => ({ ...entry, videos: 0 }));
    };
    return html(
      response,
      200,
      listPage(url, isAccepted, {
        title: "Search",
        path,
        kind: "search",
        byline: () => "full",
        entries: found,
        pageCount: query === "photos" ? PHOTO_PAGE_COUNT : PAGE_COUNT,
      }),
    );
  }
  const albumMatch = /^\/a\/(\w+)$/.exec(path);
  if (albumMatch) {
    const index = /^mk(\d{6})$/.exec(albumMatch[1]);
    if (!index || removed.has(albumMatch[1]))
      return html(response, 410, layout({ title: "Gone", body: "<h1>410</h1>" }));
    return html(response, 200, albumPage(url, Number(index[1]), state));
  }
  const profile = /^\/(creator-\d{2})$/.exec(path);
  if (profile) {
    const creator = Number(profile[1].slice(-2));
    const tab = url.searchParams.get("t");
    const offset = tab === "reposts" ? 700 : 100;
    // Every sixth card of the "all" tab is a repost, which names its own creator.
    const isRepost = (entry) => tab === "reposts" || (tab !== "posts" && entry.index % 6 === 0);
    const entries = (page) =>
      albumsFor(offset + creator * 10, page).map((entry) =>
        isRepost(entry) ? entry : { ...entry, user: profile[1] },
      );
    return html(
      response,
      200,
      listPage(url, isAccepted, {
        title: profile[1],
        path,
        kind: "profile",
        top: profileHead(profile[1]),
        byline: (entry) => (isRepost(entry) ? "repost" : "none"),
        entries,
        extraClass: " user-profile",
      }),
    );
  }
  return false;
}

/** Test harness only: frames an extension page full-viewport (Playwright cannot open them). */
function framePage(url) {
  const src = escapeHtml(url.searchParams.get("src") ?? "about:blank");
  return `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>html,body{margin:0;height:100%;overflow:hidden}iframe{border:0;width:100%;height:100%;display:block}</style></head><body><iframe src="${src}"></iframe></body></html>`;
}

/** The failure for this request: from its query, or armed by `failNext` for its path. */
function failureFor(url, armed) {
  const index = armed.findIndex(({ prefix }) => url.pathname.startsWith(prefix));
  return url.searchParams.get("fail") ?? (index < 0 ? null : armed.splice(index, 1)[0].mode);
}

async function route(request, response, context) {
  const { origin, collections, reactions, removed, requests, armed } = context;
  const url = new URL(request.url ?? "/", origin);
  requests.push(`${request.method} ${url.pathname}`);
  const fail = failureFor(url, armed);
  if (fail === "timeout") return;
  if (fail === "slow") await new Promise((resolve) => setTimeout(resolve, SLOW_MS));
  if (fail === "lost") response.writeHead = () => ({ end() {} });
  if (fail === "419") return json(response, 419, { message: "CSRF token mismatch." });
  if (fail === "interstitial") {
    return html(
      response,
      200,
      "<!doctype html><html><head><title>Please wait a few moments</title></head><body></body></html>",
    );
  }
  const path = url.pathname;
  const clip = /^\/media\/(clip-[1-5]\.mp4)$/.exec(path);
  if (clip) return serveClip(request, response, clip[1], origin);
  const thumb = /^\/thumb\/([\w-]+)\.svg$/.exec(path);
  if (thumb) {
    return response.writeHead(200, { "content-type": "image/svg+xml" }).end(svg(thumb[1]));
  }
  if (path === "/__frame") return html(response, 200, framePage(url));
  if (path === "/user/disclaimer") {
    return response.writeHead(200, { "set-cookie": `${ACCEPTED_COOKIE}; Path=/` }).end();
  }
  const isGuest = context.isGuest || url.searchParams.get("as") === "guest";
  const isAccepted = (request.headers.cookie ?? "").includes(ACCEPTED_COOKIE);
  const state = { collections, reactions, removed, isGuest, isAccepted };
  if ((await handleActions(request, response, path, state)) !== false) return;
  if (handlePage(url, response, state) !== false) return;
  html(response, 404, layout({ title: "Not found", body: "<h1>404</h1>" }));
}

/** Starts the mock on 127.0.0.1; port 0 picks a free port. */
export function startMockServer(port = 0) {
  return new Promise((resolve) => {
    const sockets = new Set();
    const context = {
      origin: "",
      collections: COLLECTIONS.map((entry) => ({ ...entry, albums: new Set() })),
      reactions: new Set(),
      removed: new Set(),
      requests: [],
      armed: [],
      isGuest: false,
    };
    const server = createServer((request, response) => {
      route(request, response, context).catch((error) => {
        response.writeHead(500).end(String(error));
      });
    });
    server.on("connection", (socket) => {
      sockets.add(socket);
      socket.on("close", () => sockets.delete(socket));
    });
    server.listen(port, "127.0.0.1", () => {
      context.origin = `http://127.0.0.1:${server.address().port}`;
      resolve({
        origin: context.origin,
        requests: context.requests,
        failNext: (prefix, mode) => context.armed.push({ prefix, mode }),
        setGuest: (isGuest) => {
          context.isGuest = isGuest;
        },
        removeAlbum: (id) => context.removed.add(id),
        close: () =>
          new Promise((done) => {
            for (const socket of sockets) socket.destroy();
            server.close(() => done());
          }),
      });
    });
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { origin } = await startMockServer(Number(process.env.PORT ?? 8787));
  console.log(`mock Erome on ${origin}`);
}
