# Erome facts

Structure only: recorded logged out on 2026-12-21 and 2026-12-22 from public pages, and logged in on 2026-12-23 with the dev capture. Which request a control sends, and what its script does with the answer, comes from Erome's own `main.js`, `auth.js` and the album page's inline script. No titles, usernames or media were stored. Re-check with `npm run canary` before each release: it runs the shipped parsers against four live pages and prints counts only. `mock/server.mjs` reproduces these signatures with neutral content.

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

| `/user/feed`, `/user/liked`, `/user/saved` | The visitor's own lists, logged in only: the usual card grid, 36 cards a page. **A full page has no `<link rel="next">`**, unlike a profile, so the client counts on with `?page=N` until a page has nothing new. The feed marks a repost with `div.album-user` holding `svg-fas-fa-retweet`, beside the uploader's `span.album-user`. |
| `/user/collections` | The visitor's collections, linked as a tab of `/user/saved`. **Its rows are not recorded**: the client reads links to `/c/<id>`, and falls back to a Save dialog where a row has no clear name. `/c/<id>` is one collection, **assumed** to be the usual card grid, `/c/<id>/edit` its editor. |
| `/user/edit`, `/user/upload`, `/user/notifications`, `/chat/messages`, `/s/<page>`, `/o/<code>`, `/version/<name>` | Account, messages, info pages, advertising redirects, orientation switch. |

**`/collections` is not a site page**: it is the profile of a user with that name, and reads as one.

Import reads `/a/<id>` as an album and any other single path segment as a profile, except the site pages listed in `src/erome/links.ts`: the first segments above, plus `/login`, `/faq` and the like, which are assumed rather than recorded. Import dedupes profiles by lower-cased name; album ids keep their case.

## Who is logged in

The navigation bar of every page has `a#nav-right[href="/<own name>"]` around `svg.svg-fas-fa-circle-user` for a logged-in visitor, and `a#nav-sign-in` for a guest.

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
- Comments: `div.comments > div.list-comment`, rendered by the server, missing on some albums. Erome's script names the parts of one comment `#comment_<number>`, `.comment-content` and `.comment-text`; the client shows the words of `.comment-text`, **assuming `<br>` is the only line break**. The author is the profile link beside it: `div#comment_<number>.comment > div.comment-content > a[href="/<name>"]` then `span.comment-text`. There is no picture and no time.
- Reposters: not on the page while logged out, only their number in `#repost_count`. **Not on the logged-in pages captured either**: they are in the Repost dialog, as `div.reposts > div.user-list-name` with two profile links each. The album parser still looks for `div.reposts` outside dialogs, so Activity names no reposters on the live site until it reads that dialog.

## Two names for everything

An album has its id (`/a/<id>`, eight letters and digits) and an internal number (seven or eight digits); a creator has a name and a number. Each endpoint takes one of the two and ignores the other:

| Takes the album's id                                                                           | Takes a number                                                                              |
| ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Every dialog; Like, Unlike and Repost; `.new-collection[data-album]`, `.album-repost[data-id]` | `add-album`, `unsave`, the create form (album number); Follow and Unfollow (creator number) |

The album's number is told by `input.checkbox-collection[data-album]`, by `.unsave-album-action[data-id]`, by the hidden `album_id` of the create and comment forms, and by a card's `album-<number>`.

Every change is a `POST` with `X-CSRF-TOKEN`; a stale token is expected to give 419.

## Save

- On an album page the button is `.save-collection` whether or not the album is saved; its icon is `svg-far-fa-bookmark` when it is not and `svg-fas-fa-bookmark.pink` when it is.
- `button#save-collection-<id>.save-collection` on an album page loads `GET /collections/modal/save/<id>`. **Opening that dialog most likely saves the album by itself**: Erome's script marks the button as saved before anything else is pressed, and the dialog comes with an Unsave button. So opening block-ome's Save sheet, which reads the dialog, is likely to put the album in `/user/saved`. Not confirmed by a request.
- The dialog: `button#save-collection-<id>.unsave-collection`, `button.new-collection[data-album=<id>]`, then `div.reposts` with one `div.form-group > div.checkbox > label` per collection. The label's text is the name; in it `input.checkbox-collection[data-collection=<10 letters and digits>][data-album=<number>]`, `checked` where the album is in it.
- A change posts `POST /c/<collection>/add-album` with body `album_id=<number>`, answered `{ status: "added" | "removed" }`. **It is a toggle**: the request carries no desired state. Never retry it blind; re-read the dialog.
- New collection: `GET /collections/modal/create/<id>` has `form#newCollectionFromAlbum[method=POST]` **without an action**: hidden `_token` and `album_id=<number>`, and `input#collectionName[name=name]`. Erome's script sends the form's fields to `POST /collections/create-from-album` and shows `msg`.
- Unsave: `GET /collections/modal/unsave/<id>` has `button.unsave-album-action[data-id=<number>]`, then `POST /collections/unsave/<number>` returns `{ status, album: <id>, msg }`.
- Logged out, Save, Like and Follow lose their classes and target `#needAccount`. `GET /collections/modal/save/<id>` then answers 401 JSON when it carries `X-Requested-With: XMLHttpRequest`, as Erome's own requests do, and otherwise 302 to the home page.

## Like and Repost

|        | Off                                                       | On                                                           | Request                                             | Answer                                                         |
| ------ | --------------------------------------------------------- | ------------------------------------------------------------ | --------------------------------------------------- | -------------------------------------------------------------- |
| Like   | `button.album-like[data-id=<id>]`, `svg-far-fa-heart`     | `button.album-unlike[data-id=<id>]`, `svg-fas-fa-heart.pink` | `POST /album/like/<id>`, `POST /album/unlike/<id>`  | `{ status, content: <new count> }`                             |
| Repost | `button.album-repost[data-id=<id>]`, `svg-fas-fa-retweet` | The same button, its icon with `.pink`                       | `POST /album/repost`, body `id=<id>`, for both ways | `{ status: "success", html: <the button's new content>, msg }` |

- **Repost is a toggle.** Its state before a change is in `GET /album/repost/<id>`: `button.repost[data-id=<id>]` is `.btn-pink` where a tap would repost and `.btn-grey` where it would take the repost back. After a change it is in the answer's `html`: the icon has `.pink` or not. The client reads the first, sends only if needed, and believes the second.
- A guest is given the Repost button and its dialog, pink, all the same. Only the navigation bar tells that nobody is logged in.
- **Assumed:** a page loaded after a repost shows the icon with `.pink`. The capture has it from the answer alone; the server prints the class list with room for it.

## Follow

On a profile the button is in `div#user`, on an album page in `div.user-profile`. Nothing on the visitor's own profile.

| State         | Button                                                                                          | Request                        | Answer                                                    |
| ------------- | ----------------------------------------------------------------------------------------------- | ------------------------------ | --------------------------------------------------------- |
| Not following | `button.btn-pink.user-follow.user-follow-<number>[data-id=<number>]`, `svg-fas-fa-plus`         | `POST /user/follow/<number>`   | `{ status, content: <svg-fas-fa-check.pink and a word> }` |
| Following     | `button.btn-grey.user-unfollow.user-follow-<number>[data-id=<number>]`, `svg-fas-fa-check.pink` | `POST /user/unfollow/<number>` | `{ status, content: <svg-fas-fa-plus and a word> }`       |

The feed shows posts of followed creators; the client takes the uploader of every card without a repost line as followed.

Still to capture: the rows of `/user/collections` and the grid of `/c/<id>`, a list of followed creators if there is one, and an album page loaded after it was reposted.

## Media

- Clips come from a CDN host that answers **403 without an `erome.com` Referer and 206 with one** (Range requests).
- Anti-bot interstitial: `<title>Please wait a few moments</title>` within the first 600 bytes. gallery-dl waits 5 s and retries up to 5 times. The shell falls back to Raw when the page itself is the wait page. When a fetched page is, it stops fetching and offers to open that page.
