# Erome facts

Structure only, recorded logged out on 2026-12-21 and 2026-12-22 from public pages and Erome's own scripts. No titles, usernames or media were stored. Re-check with `npm run canary` before each release: it runs the shipped parsers against four live pages and prints counts only. `mock/server.mjs` reproduces these signatures with neutral content.

## Stack

- Laravel-style: cookies `XSRF-TOKEN` and `erome_session`; `meta[name=csrf-token]`; `main.js` sends it as `X-CSRF-TOKEN` on every ajax call. A Bunny Shield cookie is present.
- No Content-Security-Policy or Referrer-Policy header on HTML.

## Routes

| Route                      | Notes                                                                                                               |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `/explore`, `/explore/new` | Hot and New. `?page=N`, 36 cards per page, next page announced only by `<link rel="next">` in the head.             |
| `/search?q=<term>`         | `&o=new` sorts by new. Form `GET /search`, input `q`. Suggestions: `POST /search/autocomplete {q}` (unused in 1.0). |
| `/<user>`                  | Profile. Tabs: all, `?t=posts`, `?t=reposts`.                                                                       |
| `/a/<id>`                  | Album. A removed album answers 410.                                                                                 |

Import reads `/a/<id>` as an album and any other single path segment as a profile, except the site pages listed in `src/erome/links.ts`: the routes above plus `/collections` and `/c`, and account and info pages such as `/login` and `/upload` that are assumed rather than recorded. Import dedupes profiles by lower-cased name; album ids keep their case.

## Markup

- Grid root `div#albums.page-content.row`; on a profile also `.user-profile`.
- An empty list (a search without results) has no grid root at all; `div#tabs` with `a.menu-tab` links is still there.
- Card `div#album-<number>.album`. **The number is internal and is not the album's id**: the id is the eight letters and digits in the card's `a.album-link[href="/a/<id>"]`. Inside: `img.album-thumbnail[src]`, `a.album-title` (can be empty), `span.album-videos` and `span.album-images` (each absent when there are none), `span.album-bottom-views`. Cards never carry tags.
- Card uploader: Explore and search have `span.album-user` and `img.avatar` or `div.default-avatar`. On a profile, the creator's own albums name nobody, and a repost names its own creator in `div.album-user`. The "all" tab mixes both.
- Profile head: `div#user` with `img.avatar` or `span.default-avatar`, and `h1.username`.
- `div#disclaimer` is the 18+ notice. It covers the page until its `.enter` posts `/user/disclaimer`; Erome's script then removes the element in place. Unless Erome detects an ad blocker, it also opens the same page in a new tab and sends the old tab to `/o/p-1`. The shell steps aside while the notice shows and comes back the moment it is gone.
- Album page: `h1.album-title-page`, `div.user-profile` (two links to the uploader, one around `img.avatar` and one with the name), one `div.media-group` per item inside an element whose id is the item's own, `a.album-tag` links to `/search?q=<tag>`. Tags are set by the uploader; viewers cannot add them. Erome's own next-album scroll uses `infiniteScroll({path: '/a/' + next_page})`.
- Clip: `div.video > video.player`, one `source[src][res]`, `preload="none"`. The still is in `poster` on some players and in `data-poster` on others. `vjs-portrait` or `vjs-16-9` announces the shape; the file decides.
- Photo: `div.img img.img-front[src][width][height]`; `img.img-back` is the same picture blurred.
- Comments: `div.comments > div.list-comment`, rendered by the server, missing on some albums. Erome's script names the parts of one comment `#comment_<number>`, `.comment-content` and `.comment-text`. **How a comment links its author is assumed** (a profile link outside `.comment-text`): none of the ten albums sampled had a comment.
- Reposters: not on the page while logged out, only their number in `#repost_count`. **`div.reposts` with profile links is assumed** for logged-in pages. Version 0.8.0 found the same class inside a `.modal`, on the Save dialog's rows, so the parser skips dialogs.

## Save endpoints

From the handlers shipped on the public album page:

- Button `.save-collection#save-collection-<album>` loads `GET /collections/modal/save/<album>` into `#dialogModal`. Rows are `input.checkbox-collection[data-collection][data-album]`.
- A change posts `POST /c/<collection>/add-album` with body `album_id`. **It is a toggle**: the request carries no desired state and Erome ignores the response. Never retry it blind; re-read the dialog.
- Unsave: `GET /collections/modal/unsave/<album>`, then `POST /collections/unsave/<id>` returning `{ status, album, msg }`. New collection: `GET /collections/modal/create/<album>`.
- Logged out, the same buttons target `#needAccount`. `GET /collections/modal/save/<album>` then answers 401 JSON when it carries `X-Requested-With: XMLHttpRequest`, as Erome's own requests do, and otherwise 302 to the home page.
- The client assumes, until captured: a dialog without rows is genuine only if it mentions `/collections/modal/create`; a collection's name is the text of its checkbox's label; the create dialog holds one form with a text input for the name.

Still to capture once while logged in, at phone check B or C (all GET-shaped). Until then the Save sheet runs on the assumptions above and below; where one is wrong, saves stay on the phone as `Saved locally · offline` and nothing is lost: an album page that has comments and reposters, one Save-dialog row (where the ids, checked state and name sit, and whether an album is named there by its id or by the card's internal number), the create dialog's form, which id `.unsave-album-action[data-id]` carries, the logged-in Save button saved and unsaved, the collections index and one collection page URL and grid, the page-chrome marker for "logged in", and the status of a toggle sent with a stale token (expected 419).

## Like and Repost

**Assumed, not recorded**: neither control nor request was visible while logged out. `src/erome/reactions.ts` holds every guess in one table, to be corrected there from a logged-in capture:

- The album page carries `.album-like` and `.album-repost`, with `.active` on one the visitor used. Logged out they target `#needAccount`, as Save does.
- `POST /a/<id>/like` and `POST /a/<id>/repost`, with `X-CSRF-TOKEN`, flip the state. The client reads the page before and after, and sends nothing to a page without these controls, so on a live page that differs the tile says that block-ome cannot read the button.

To capture: both controls on an album page, used and unused, and the two requests they send.

## Media

- Clips come from a CDN host that answers **403 without an `erome.com` Referer and 206 with one** (Range requests).
- Anti-bot interstitial: `<title>Please wait a few moments</title>` within the first 600 bytes. gallery-dl waits 5 s and retries up to 5 times. The shell falls back to Raw when the page itself is the wait page. When a fetched page is, it stops fetching and offers to open that page.
