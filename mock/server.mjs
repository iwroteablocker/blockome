/**
 * Zero-dependency mock of the Erome pages and endpoints block-ome touches, with neutral
 * synthetic content. Page structure follows docs/spec/erome.md. Run: `npm run mock`.
 *
 * Failure switches on any route: `?fail=timeout` (never answers), `?fail=lost` (does the work,
 * then never answers), `?fail=419` (stale CSRF), `?fail=interstitial` (anti-bot wait page),
 * `?fail=slow` (answers as usual, but late), `?fail=unreadable` (a page nobody has seen before).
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
 *
 * Albums, creators and the visitor have an internal number beside their id or name, as on Erome:
 * `add-album`, `unsave` and `follow` take only the number, everything else only the id.
 *
 * The visitor's lists show what the account holds: `mock.account` is that state, for a test to
 * read and to change behind the add-on's back, and `setAccount` logs in somebody else. As recorded,
 * a full page of `/user/liked`, `/user/saved` or `/user/feed` does not announce the next one.
 *
 * Still placeholders, since nobody has recorded them: the rows of `/user/collections`, the grid of
 * `/c/<id>`, and `/user/following`, which exists only for the dev capture to read.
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
const USER_NUMBER_BASE = 1_000_000;
/** Whose account a logged-in visitor uses at first. The page of this creator is their own. */
const OWN_NAME = "creator-00";
const CREATOR_COUNT = 12;
const WORDS = ["sunrise", "harbor", "meadow", "lantern", "granite", "willow", "orbit", "pebble"];
const COLLECTIONS = [
  { id: "c101", name: "Collection one" },
  { id: "c102", name: "Collection two" },
  { id: "c103", name: "Collection three" },
];
/** Stand-ins for Erome's static files, which the dev capture learns its vocabulary from. */
const STATIC_FILES = {
  "/css/app.css": ["text/css", ".btn-pink { color: pink; }"],
  "/js/main.js": [
    "text/javascript",
    "/* Words Erome's scripts would use: collection_row album_id success added removed */",
  ],
};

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

const albumNumber = (id) => INTERNAL_ID_BASE + Number(id.slice(2));
const albumOf = (number) => `mk${pad(Number(number) - INTERNAL_ID_BASE, 6)}`;
const userNumber = (name) => USER_NUMBER_BASE + Number(name.slice(-2));

/** An icon as Erome draws it; `extra` is `pink` on a control that is on. */
const icon = (name, extra = "") => `<svg class="svg-fa svg-${name} ${extra}"></svg>`;
const NEED_ACCOUNT = `data-toggle="modal" data-target="#needAccount"`;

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

const followContent = (isOn) =>
  isOn ? `${icon("fas-fa-check", "pink")} Following` : `${icon("fas-fa-plus")} Follow`;

/** The visitor's own profile has no such button, and a guest's asks for an account. */
function followButton(name, { isGuest, follows, own }) {
  if (isGuest)
    return `<button class="btn btn-pink" ${NEED_ACCOUNT}>${followContent(false)}</button>`;
  if (name === own) return "";
  const number = userNumber(name);
  const isOn = follows.has(number);
  const state = isOn ? "btn-grey user-unfollow" : "btn-pink user-follow";
  return `<button class="btn ${state} user-follow-${number}" data-id="${number}">${followContent(isOn)}</button>`;
}

const profileHead = (name, state) => `<div id="user">
  <div class="text-center relative"><img class="avatar" src="/thumb/${name}.svg" alt=""></div>
  <div class="text-center"><h1 class="username">${name}</h1>${followButton(name, state)}</div>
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

function layout({ title, head = "", body, guest, own = OWN_NAME }) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="csrf-token" content="${CSRF_TOKEN}">
<title>${escapeHtml(title)}</title>${head}
<link rel="stylesheet" href="/css/app.css?v=1"><script src="/js/main.js?v=1" defer></script>
</head><body>
<nav id="navbar"><a href="/explore">Explore</a> <a href="/explore/new">New</a>
${guest ? `<a id="nav-sign-in" href="/user/login">Sign in</a>` : `<a href="/user/saved">Saved</a> <a id="nav-right" href="/${own}">${icon("fas-fa-circle-user")}</a>`}
<form action="/search" method="GET"><input name="q"></form></nav>
<div id="page">${body}</div>
<div id="dialogModal" class="modal"></div><div id="needAccount" class="modal"></div>
</body></html>`;
}

/** Erome leaves the grid out altogether when a list is empty; its tabs stay. */
function listPage(url, { isAccepted, isGuest, own }, options) {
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
    guest: isGuest,
    own,
    body: `${ageNotice(url, isAccepted)}${top}${tabs(kind)}${listed.length > 0 ? grid : "<p>No results</p>"}`,
  });
}

const SAVED_TABS = ["/user/saved", "/user/collections"];
const savedTabs = (path) =>
  `<div id="tabs">${SAVED_TABS.map((href) => `<a class="menu-tab${href === path ? " selected" : ""}" href="${href}">Tab</a>`).join("")}</div>`;

const entriesOf = (ids) => [...ids].reverse().map((id) => album(Number(id.slice(2))));

/** One page of a list, the latest first. An empty page has no grid. */
function accountPage(url, state, { top = "", entries, repostedBy = () => null }) {
  const page = Number(url.searchParams.get("page") ?? "1");
  const listed = entries.slice((page - 1) * CARDS_PER_PAGE, page * CARDS_PER_PAGE);
  const cards = listed.map((entry) => {
    const by = repostedBy(entry);
    const note = by && `<div class="album-user">${icon("fas-fa-retweet")} ${by}</div>`;
    const html = card(entry, "full");
    return note
      ? html.replace('<span class="album-user">', `${note}<span class="album-user">`)
      : html;
  });
  const grid = `<div id="albums" class="page-content row">\n${cards.join("\n")}\n</div>`;
  const body = `${top}${listed.length > 0 ? grid : "<p>Nothing here</p>"}`;
  return layout({ title: "Mine", body, own: state.own });
}

/** Two posts of everyone the visitor follows, and one that a creator among them reposted. */
function feedPage(url, state) {
  const numbers = [...state.follows].map((number) => number - USER_NUMBER_BASE);
  const posts = numbers.flatMap((number) => [number + 11, number + 23].map(album));
  const [first] = numbers;
  const shared = first === undefined ? [] : [album(first + 12)];
  const repostedBy = (entry) => (shared.includes(entry) ? creatorName(first - 1) : null);
  const top = `<div id="tabs"><a class="menu-tab selected" href="/user/feed">Tab</a></div>`;
  return accountPage(url, state, { top, entries: [...posts, ...shared], repostedBy });
}

function collectionsPage({ collections, own }) {
  const rows = collections.map(
    ({ id, name, albums }) =>
      `<div class="collection_row" id="collection_${id}" data-id="${id}"><a href="/c/${id}"><img src="/thumb/${id}.svg" alt=""><span>${albums.size}</span></a><a href="/c/${id}">${escapeHtml(name)}</a></div>`,
  );
  const links = `<a href="/user/logout">Log out</a> <a href="/user/following">Following</a>`;
  const body = `${links}\n${savedTabs("/user/collections")}\n${rows.join("\n")}`;
  return layout({ title: "Collections", body, own });
}

/** Erome's Saved list holds albums of collections and others alike. */
const savedBy = ({ saves, collections }) =>
  new Set([...saves, ...collections.flatMap(({ albums }) => [...albums])]);

/** The account pages, which only a logged-in visitor has. */
function handleAccount(url, response, state) {
  const path = url.pathname;
  const { collections, likes, isGuest } = state;
  const id = /^\/c\/(\w+)$/.exec(path)?.[1];
  const collection = collections.find((entry) => entry.id === id);
  const saved = savedBy(state);
  const pages = {
    "/user/collections": () => collectionsPage(state),
    "/user/liked": () => accountPage(url, state, { entries: entriesOf(likes) }),
    "/user/saved": () =>
      accountPage(url, state, { top: savedTabs(path), entries: entriesOf(saved) }),
    "/user/feed": () => feedPage(url, state),
    "/user/following": () => feedPage(url, state),
  };
  const show = collection
    ? () => accountPage(url, state, { entries: entriesOf(collection.albums) })
    : pages[path];
  if (!show && !id) return false;
  if (isGuest) return response.writeHead(302, { location: "/" }).end();
  if (!show) {
    return html(
      response,
      404,
      layout({ title: "Not found", body: "<h1>404</h1>", own: state.own }),
    );
  }
  return html(response, 200, show());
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

/**
 * The first commenter comes back at the end. The first comment has two lines and names a profile
 * in its text.
 */
function comments({ commenters, user }) {
  const authors = commenters.length ? [...commenters, commenters[0]] : [];
  const texts = [
    `Words for <a href="/${user}-elsewhere">somebody</a>.<br>
      The second line is about the light on the harbor, and it runs long enough to wrap on a phone.`,
    "Short and kind.",
    "Back again: the end of it is the best part.",
  ];
  const rows = authors.map(
    (name, at) =>
      `<div id="comment_${at + 1}">${personLinks(name)}<div class="comment-content"><span class="comment-text">${texts[at]}</span></div></div>`,
  );
  return `<div class="comments"><h2 class="comments-title">Comments</h2><div class="list-comment">${rows.join("\n")}</div></div>`;
}

const repostContent = (isOn, count) =>
  `${icon("fas-fa-retweet", isOn ? "pink" : "")}<b><span id="repost_count">${count || ""}</span></b>`;

/** Like changes its class with its state, Repost only its icon. A guest gets Repost all the same. */
function reactionButtons({ id, reposters }, { isGuest, likes, reposts }) {
  const isLiked = likes.has(id);
  const heart = icon(isLiked ? "fas-fa-heart" : "far-fa-heart", isLiked ? "pink" : "");
  const likeState = isLiked ? "album-unlike" : "album-like";
  const like = isGuest
    ? `<button class="btn btn-grey" ${NEED_ACCOUNT} aria-label="Like">${heart}</button>`
    : `<button class="btn btn-grey ${likeState}" data-id="${id}">${heart}<b><span id="like_count"></span></b></button>`;
  const isOn = !isGuest && reposts.has(id);
  const count = reposters.length + Number(isOn);
  return `${like}
<button class="btn btn-grey album-repost" data-id="${id}" aria-label="Repost">${repostContent(isOn, count)}</button>`;
}

function albumPage(url, index, state) {
  const { isGuest, isAccepted } = state;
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
    ? `<button class="btn btn-grey" id="album-${entry.id}" ${NEED_ACCOUNT}>${icon("far-fa-bookmark")}</button>`
    : `<button class="btn btn-grey save-collection" id="save-collection-${entry.id}">${savedBy(state).has(entry.id) ? icon("fas-fa-bookmark", "pink") : icon("far-fa-bookmark")}</button>`;
  // Assumed: the pages captured so far name reposters only in the Repost dialog.
  const reposts =
    isGuest || entry.reposters.length === 0
      ? ""
      : `<div class="reposts">${entry.reposters.map(personLinks).join("\n")}</div>`;
  return layout({
    title: entry.title,
    guest: isGuest,
    own: state.own,
    body: `${ageNotice(url, isAccepted)}<div class="user-profile">${personLinks(entry.user)}${followButton(entry.user, state)}</div>
<h1 class="album-title-page">${escapeHtml(entry.title)}</h1>
${save}
${reactionButtons(entry, state)}
${reposts}
${media}
<p class="mt-10">${tags}</p>
${comments(entry)}
<script>var next_page = 'mk${pad(index + 1, 6)}';</script>`,
  });
}

const dialogHead = `<div class="modal-header"><button type="button" class="close" data-dismiss="modal"><span>x</span></button><h4 class="modal-title">Title</h4></div>`;

function saveDialog(albumId, { collections }) {
  const rows = collections
    .map(({ id, name, albums }) => {
      const checked = albums.has(albumId) ? " checked" : "";
      return `<div class="form-group"><div class="checkbox"><label><input type="checkbox" class="checkbox-collection" data-collection="${id}" data-album="${albumNumber(albumId)}"${checked}> ${escapeHtml(name)}</label></div></div>`;
    })
    .join("\n");
  return `${dialogHead}<div class="modal-body">
<div><button class="btn btn-grey unsave-collection" id="save-collection-${albumId}">${icon("fas-fa-bookmark", "pink")}</button> Saved</div>
<button class="btn btn-pink new-collection" data-album="${albumId}">${icon("fas-fa-plus")} New collection</button>
<div class="reposts">${rows}</div></div>`;
}

const DIALOGS = {
  save: saveDialog,
  unsave: (albumId) =>
    `<div class="modal-body">Sure?</div><div class="modal-footer"><button type="button" class="btn btn-primary unsave-album-action" data-id="${albumNumber(albumId)}">Remove</button></div>`,
  create: (albumId) =>
    `${dialogHead}<div class="modal-body"><form id="newCollectionFromAlbum" class="form-horizontal" role="form" method="POST"><input type="hidden" name="_token" value="${CSRF_TOKEN}"><input type="hidden" name="album_id" value="${albumNumber(albumId)}"><label for="collectionName">Name</label><input type="text" class="form-control" id="collectionName" name="name" required><button type="submit" class="btn btn-pink submit-flag">Create</button></form></div>`,
};

/** Pink makes a repost and grey takes it back. A guest is shown the pink one. */
function repostDialog(id, { isGuest, reposts, own }) {
  const { reposters } = album(Number(id.slice(2)));
  const isOn = !isGuest && reposts.has(id);
  const names = [...(isOn ? [own] : []), ...reposters];
  const people = names.map((name) => `<div class="user-list-name">${personLinks(name)}</div>`);
  return `${dialogHead}<div class="modal-body"><button class="btn ${isOn ? "btn-grey" : "btn-pink"} repost" data-id="${id}">Repost</button><div class="reposts">${people.join("\n")}</div></div>`;
}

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

/** Like and Follow have an endpoint for each direction, Repost one that flips what it finds. */
async function handleReaction(request, response, path, { likes, reposts, follows }) {
  const like = /^\/album\/(like|unlike)\/(mk\d{6})$/.exec(path);
  if (like) {
    if (like[1] === "like") likes.add(like[2]);
    else likes.delete(like[2]);
    return json(response, 200, { status: "success", content: likes.has(like[2]) ? 1 : "" });
  }
  const follow = /^\/user\/(follow|unfollow)\/(\d+)$/.exec(path);
  if (follow) {
    const isOn = follow[1] === "follow";
    if (isOn) follows.add(Number(follow[2]));
    else follows.delete(Number(follow[2]));
    return json(response, 200, { status: "success", content: followContent(isOn) });
  }
  if (path !== "/album/repost") return false;
  const id = (await readBody(request)).get("id") ?? "";
  if (!/^mk\d{6}$/.test(id)) return json(response, 200, { status: "error", msg: "No." });
  const isOn = !reposts.delete(id);
  if (isOn) reposts.add(id);
  return json(response, 200, { status: "success", html: repostContent(isOn, 1), msg: "Done." });
}

async function handleSave(request, response, path, collections) {
  const add = /^\/c\/(\w+)\/add-album$/.exec(path);
  if (add) {
    const target = collections.find((collection) => collection.id === add[1]);
    const number = (await readBody(request)).get("album_id") ?? "";
    if (!target || !/^\d+$/.test(number)) return json(response, 404, {});
    const isAdded = !target.albums.delete(albumOf(number));
    if (isAdded) target.albums.add(albumOf(number));
    return json(response, 200, { status: isAdded ? "added" : "removed" });
  }
  const unsave = /^\/collections\/unsave\/(\d+)$/.exec(path);
  if (unsave) {
    const id = albumOf(unsave[1]);
    for (const { albums } of collections) albums.delete(id);
    return json(response, 200, { status: "success", album: id, msg: "Removed." });
  }
  if (path === "/collections/create-from-album") {
    const body = await readBody(request);
    const albums = new Set([albumOf(body.get("album_id"))]);
    collections.push({ id: `c${101 + collections.length}`, name: body.get("name"), albums });
    return json(response, 200, { status: "success", msg: "Created." });
  }
  return false;
}

async function handleActions(request, response, path, state) {
  const { collections, isGuest } = state;
  const dialog = /^\/collections\/modal\/(save|unsave|create)\/(\w+)$/.exec(path);
  if (dialog) {
    if (isGuest) return refuseGuest(request, response);
    return html(response, 200, DIALOGS[dialog[1]](dialog[2], state));
  }
  const repost = /^\/album\/repost\/(mk\d{6})$/.exec(path);
  if (repost) return html(response, 200, repostDialog(repost[1], state));
  if (request.method !== "POST") return false;
  if (request.headers["x-csrf-token"] !== CSRF_TOKEN) {
    return json(response, 419, { message: "CSRF token mismatch." });
  }
  if (isGuest) return refuseGuest(request, response);
  if ((await handleReaction(request, response, path, state)) !== false) return true;
  return handleSave(request, response, path, collections);
}

function handlePage(url, response, state) {
  const { removed } = state;
  const path = url.pathname;
  if (path === "/" || path === "/explore" || path === "/explore/new") {
    const offset = path === "/explore/new" ? 500 : 0;
    const entries = (page) => albumsFor(offset, page);
    const options = { title: "Explore", path, kind: "explore", byline: () => "full", entries };
    return html(response, 200, listPage(url, state, options));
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
      listPage(url, state, {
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
    const isOwnReposts = profile[1] === state.own && !state.isGuest && tab === "reposts";
    // Every sixth card of the "all" tab is a repost, which names its own creator.
    const isRepost = (entry) => tab === "reposts" || (tab !== "posts" && entry.index % 6 === 0);
    const entries = (page) =>
      isOwnReposts
        ? entriesOf(state.reposts).slice((page - 1) * CARDS_PER_PAGE, page * CARDS_PER_PAGE)
        : albumsFor(offset + creator * 10, page).map((entry) =>
            isRepost(entry) ? entry : { ...entry, user: profile[1] },
          );
    return html(
      response,
      200,
      listPage(url, state, {
        title: profile[1],
        path,
        kind: "profile",
        top: profileHead(profile[1], state),
        byline: (entry) => (isRepost(entry) ? "repost" : "none"),
        entries,
        ...(isOwnReposts ? { pageCount: Math.ceil(state.reposts.size / CARDS_PER_PAGE) } : {}),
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
  const { origin, requests, armed } = context;
  const url = new URL(request.url ?? "/", origin);
  const file = STATIC_FILES[url.pathname];
  if (file) {
    // Not logged: the specs count the pages and API calls, not the stylesheet of each page.
    return response.writeHead(200, { "content-type": file[0] }).end(file[1]);
  }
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
  if (fail === "unreadable") {
    return html(
      response,
      200,
      layout({ title: "New", body: "<main>New</main>", own: context.own }),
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
  const state = { ...context, isGuest, isAccepted };
  if ((await handleActions(request, response, path, state)) !== false) return;
  if (handleAccount(url, response, state) !== false) return;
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
      saves: new Set(),
      likes: new Set(),
      reposts: new Set(),
      follows: new Set(),
      removed: new Set(),
      requests: [],
      armed: [],
      isGuest: false,
      own: OWN_NAME,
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
        setAccount: (name) => {
          context.own = name;
        },
        account: {
          collections: context.collections,
          saves: context.saves,
          likes: context.likes,
          reposts: context.reposts,
          follows: context.follows,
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
