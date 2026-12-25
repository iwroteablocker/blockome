# Architecture

Manifest V2 with a non-persistent event page, for Firefox and Waterfox Android. TypeScript (strict), bundled by esbuild without renaming or minifying, Preact for UI.

## Modules

```
src/
  config/tunables.ts   limits and timings
  domain/              pure: rules, tokenize, classify, schema, marks, ops, hash, queue, import-links,
                       library, library-query, collection-sync, account-mirror (what Erome shows), follow-sync
                       (stars and follows), sync (the cursor of a sync), queue-history, erome-cache, tag-cache
  background/          main.ts (event page), store.ts (only writer), migrate-v8.ts (pure), tabs-import.ts,
                       erome-save.ts, erome-follow.ts, erome-send.ts (what waits), erome-sync.ts (the steps of a sync)
                       and sync-jobs.ts (what each step does), in-turn.ts, library-queue.ts
  platform/            messages.ts: one typed function per request; use-storage.ts: live view of storage keys;
                       download.ts
  popup/               the toolbar popup: counts, Hide or Dim, ways into Erome and the admin page
  admin/               admin page: App, RulesPanel, SettingsPanel, BackupPanel, backup.ts
  dev/                 censor, native-page censor, account capture, mock-erome; dev builds only
  erome/               the only folder with Erome selectors and URLs: links, routes, page-source (fetch and safe
                       values), list-page and album-page (parsers), interstitial, age-notice, request (ajax, failure kinds, CSRF token), collections (Save
                       client), reactions (Like and Repost), follow, account (who is logged in),
                       account-pages (collections, likes, reposts and feed of the visitor)
  ui/                  design tokens and primitives (Midnight Cinema); no app state, no storage
  content/             main.tsx (entry), shell-host.ts (shadow root), ShellFrame, BottomNav, ListScreen, AlbumScreen,
                       ShellReel (what plays next), ListView, sheets, actions, album-view,
                       tab-choice (Raw, mute and the last list, per tab)
  content/rules/       the Rules sheet: its lists, the field that finds and adds, options
  content/library/     LibraryScreen, KeptListScreen (one shelf), Save, sync and backup, and preserved sheets
  content/next-up/     the Next Up sheet, its rows and history, import, opening a queued profile
  content/reel/        Reel, slides, trail, clips, sound, controls, gestures, keys, ActivitySheet
mock/                  server.mjs, clips/
e2e/                   Firefox ring
scripts/               build.mjs, verify-release.mjs, package-amo.mjs, sign-amo.mjs, canary.mjs, make-clips.sh
```

## State

`storage.local` is the state. Every context sends an op to the background page; `store.ts` applies ops one at a time on a promise chain: read the keys the op names, apply the pure `applyOp`, write only changed keys, return the inverse op. Undo sends the inverse. Views read storage and follow `storage.onChanged`, so the admin page, the popup and every tab stay in step. If Android killed the event page, the message wakes it.

| Key                        | Value                                                                                                                                                                                                                                                                       |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bo:schema`                | `9`, written last by the migration                                                                                                                                                                                                                                          |
| `bo:settings`              | `{ enabled, videosOnly, hiddenMode: "hide" \| "dim", marks: { seen, opened }, highlight: { color, strength }, nextUp: { random, catchBackgroundTabs, skipOpened? }, glass?, reelFit?, reelAutoplay?, dailySync? }`                                                          |
| `bo:rules`                 | `{ rules: Rule[] }` on a creator, word, creator plus word, tag or album; a rule's id is derived from its normalised content, so duplicates cannot exist                                                                                                                     |
| `bo:tags`                  | `{ albums: [albumId, tags][] }`: Erome's tags of the last 2,000 albums whose page was opened; all a tag rule can match, with `albumTags`                                                                                                                                    |
| `bo:hist:00`..`bo:hist:1f` | `{ [albumId]: [state, ts] }`, 32 shards by FNV-1a of the album id; per shard at most 1,000 marks per state, oldest evicted                                                                                                                                                  |
| `bo:lib`                   | `{ collections: [{ id, name, albums, createdAt, eromeId?, pending?, scope? }], albumTags: { [albumId]: string[] }, starredCreators, pinnedTags, albumMeta: { [albumId]: AlbumMeta }, liked: albumId[], reposted: albumId[], saved?: albumId[], followed?, followPending? }` |
| `bo:sync`                  | `{ account, run, isStopped, fullAt, refreshAt, pausedUntil, last }`: whose library this is and where the sync with it stands                                                                                                                                                |
| `bo:erome`                 | `{ collections: [{ id, name }], saved: { [albumId]: collectionId[] }, readAt }`: read cache of Erome, never the truth; an album without an entry is unknown                                                                                                                 |
| `bo:snapshots`             | last 5 `{ at, reason, rules, settings }`                                                                                                                                                                                                                                    |
| `bo:dev`                   | `{ censored }`; dev builds only read it                                                                                                                                                                                                                                     |

`AlbumMeta` is `{ title, creator, videos, images, cover?, tags?, goneAt? }`. A missing `skipOpened`, `reelAutoplay` or `dailySync` means on.

`bo:queueHistory` is `{ entries: LeftRow[] }`, newest first and at most 200: rows that left Next Up, each with its `outcome` (`played`, `skipped`, `removed`), when, and the row as it was queued. An album or profile appears once, as it last left.

`bo:queue` holds Next Up: `{ albums: [{ id, at, meta? }], profiles: [{ name, at }] }`, pending rows only; `at` is when a row was queued and `meta` (title, creator, counts, picture) is filled only from what a page already showed. Albums dedupe by id, profiles by lower-cased name. History marks own seen and opened: `pickNext` passes over an album opened after it was queued unless `nextUp.skipOpened` is off, and any row a rule blocks. Re-queueing stamps a new `at`, so an explicit Re-queue always plays.

Ops: `addRules`, `removeRules`, `setRules`, `setSettings`, `recordMarks` (ladder up only), `setMarks` (exact; the inverse of every mark op), `clearMarks`, `setLibrary`, `snapshot`, `setDev`, `batch` (undone in reverse order), `queueAdd` (append or play next), `queueRemove`, `queueRestore` (rows back at their old positions; the inverse of remove and clear), `queueOrder` (reorder, move to top, shuffle), `queueClear`, `queueMeta`, `createCollection`, `renameCollection`, `deleteCollection`, `restoreCollection`, `libraryAdd`, `libraryRemove` and `libraryRestore` (items of one list: a collection's albums, an album's tags, starred creators or pinned tags), `libraryMeta`, `libraryRemember` (adds what a page showed of a kept album), `albumGone`, `collectionWant` (an album in or out of a collection, with whether Erome has yet to confirm it), `scopeCollection` (kept on the phone, or free to go to Erome), `queueLeave` (off Next Up and into its history as one change), `historyAdd`, `historyRemove`, `historyOutcome`, `cacheSaveDialog` (which also updates the mirror), `forgetSavedAlbum`, `cacheAlbumTags`, `mirrorReactions`, `mirrorFollow`, `mirrorIndex`, `mirrorPage`, `detachCollection`, `mirrorVisit` (reactions and follow of a page, for the account it was served to), `starWant` (a star, with whether Erome has yet to be told) and `setSync`. Those named `cache`, `forget`, `mirror` or `detach` record what Erome showed and have no inverse: undoing one would contradict Erome.

## Messages and Import

`src/platform/messages.ts` is the only client of the background page: `sendOp` (any op; sending its inverse is Undo), `pasteLinks`, `scanTabs`, `reportTabLoaded`, the saves and reactions below, and `openAdmin`, as a content script cannot open the add-on's pages itself. Each answers `{ ok, value }`. Paste and Scan take `preview` to count without writing, and import in one `queueAdd`, so one Undo takes an import back.

Scan calls `tabs.query` with Erome URL patterns and `tabs.remove`; neither needs the `tabs` permission, because a URL query returns only tabs under the Erome host permission. On Android a tab restored after a browser start has no Gecko window until it is opened, so `tabs.query` leaves it out (Mozilla bug 1583281); on Waterfox 1.2.13 the `tabs` permission with `<all_urls>` changed nothing. Paste asks the same way for the tabs showing a pasted album or profile, so that either import can close them. The background-tab catch, off by default, queues and closes a tab whose content script reports an album or profile while the tab is not in front.

## Saves and the library

`src/erome/collections.ts` is the client for Erome's Save endpoints. Every call answers with a `kind`: `ok`, `interstitial`, `logged_out`, `csrf_419`, `gone` (410), `missing` (a collection this account does not have), `refused` (an answer that does not show the change), `other_account` (not sent, see below), `unreadable` (a page block-ome does not know), or `network` for any other unusable answer, unknown markup included. It never retries. After a change it re-reads the Save dialog, except behind the interstitial or logged out.

**One list of collections.** `bo:lib.collections` is what the user sees. A collection with an `eromeId` mirrors that Erome collection; `mirrorDialog` keeps it in step with every Save dialog read. A dialog names all of Erome's collections but says only for its own album where that is saved, so the mirror fills up as albums are saved, not all at once. A collection made here and one on Erome with the same name become one. **A dialog never unlinks**: one that leaves a collection out may come from another account or a page that changed, so the collection stays as it is, with nothing newly waiting. A change to a collection the logged-in account does not have answers `missing`, waits, and holds up no other.

A collection with `scope: "device"` stays on the phone: it is never sent and never tied to an Erome collection of the same name until the user presses Send to Erome (`scopeCollection`). `libraryOf` gives that scope to every collection Erome lacks in a library written before `liked` existed, and restoring an older backup does the same; collections made since go to both.

A change holds here first: `collectionWant` moves the album at once and lists it in `pending`. The background then reads the dialog, sends the toggle only if Erome does not already hold that state, because its endpoint only flips, and creates the collection on Erome where it has no twin yet. A dialog that agrees clears `pending`; one that does not leaves it. Where nothing is pending, Erome's word is followed. A change the user has taken back since is not sent, and the answer to one already under way does not undo the newer wish. Requests to Erome run one at a time and are never retried. Undo of an unconfirmed change is its inverse here; undoing a confirmed one is another toggle.

| State     | When                                                                                       |
| --------- | ------------------------------------------------------------------------------------------ |
| synced    | linked, nothing pending                                                                    |
| syncing   | a request for it is under way; known to the open sheet only, so it can never be left stuck |
| waiting   | changes pending, or Erome does not have the collection                                     |
| device    | kept on this phone until the user sends it                                                 |
| preserved | every album in it has been removed by Erome                                                |

`sendNextSave` sends one waiting change. The backup sheet repeats it with a pause and stops at the first one Erome does not take. An album Erome answers 410 for gets `goneAt`, from the reel or from a send: its title, creator, tags and picture address stay, it is never played or sent, and a page that shows it again clears the mark.

`src/erome/reactions.ts` likes and reposts. Like has an endpoint for each way, so it is sent as it is. Repost only flips, so its dialog is read first and nothing is sent where Erome already holds the wanted state; the answer shows the new one. After a lost or unclear answer the album's page or the dialog is asked, never the endpoint again. `liked` and `reposted` hold what Erome showed: after a change, during a sync, and whenever an album's page is read (`mirrorVisit`, in the same batch as the visit), except one the browser went back to, which can be an older copy. A card without a mark may be one nobody has looked at.

`src/erome/follow.ts` follows a creator. The Follow button moves the star once Erome confirms. The star itself is the user's own until the first full sync; from then on it moves at once, waits in `followPending`, and the background reads the creator's page and follows or unfollows if that page differs. Stars from before the sync are in neither `followed` nor `followPending`: they are private until the user sends them. Erome has no list of followed creators, so follows are learned from the feed's own posts and from every profile and album page the user opens. The end of a follow takes the star off only where the follow was known here.

## Sync with Erome

`bo:sync` is a cursor. `run.jobs` is what is left to do, the first one under way: `index` (the collections), one `collection` for each, `list` for saved albums, likes and reposts, `following` (the feed, at most 10 pages), `verify` for single albums, and `send`. A page of the shell asks for one step at a time (`bo:sync`); the background does it, then writes the data and the moved cursor in one `storage.set`. So a reload, another tab or a killed event page goes on where the last step ended, and the next page the user opens does so by itself unless the run was stopped.

- **Pace.** Steps wait in a line of their own until 3 seconds after the last one, then take a turn in the line of all requests to Erome, so a save or a like goes in between and two tabs are no faster than one.
- **Account.** The first page read names the account the library belongs to. A page served to anyone else ends the step with `other_account`, and every request for Save, Like, Repost or Follow made from such a page is refused before it is sent. A backup file carries the account.
- **Wait page**, 429 or 503: the run stops at once and `pausedUntil` is 15 minutes ahead. Nothing is asked before that, and nothing goes on by itself.
- **No answer.** The run stops with its place kept. A job that fails a second time is given up and counted, as is a page block-ome cannot read.
- **Adding.** `mirrorPage` only adds, and places each album before its newer neighbour, since lists here run from old to new. An album taken out here that Erome has yet to hear of stays out.
- **Removing** needs a word on that one album. After a whole scan, an album it did not come across gets a `verify`: its own page first (410 means Preserved; otherwise it tells Like, Repost and Saved), then its Save dialog if it is in a collection. At most 25 albums a run; the rest wait for the next. A scan with a card it could not read proves nothing missing.
- **A deleted collection** is let go of (`detachCollection`) only when a whole index left it out and its own address is gone too. It stays on the phone with `scope: "device"`, so nothing makes it again.
- **The index** is believed only if every row has a name and the page shows its own tab. Otherwise the Save dialog of an album in `/user/saved` lists the collections, and nothing is let go of.
- **First sync.** Collections without a twin on Erome get `scope: "device"`. Those made later go to both. Reading comes before sending, so a collection made on both sides is joined by name first.
- **Refresh.** With `dailySync`, opening the Library a day after the last sync reads each list until a page has nothing new, checks nothing and says nothing.

`queryLibrary` picks album ids by collection (Erome's or local), likes, reposts, tag, creator, starred creators, opened mark and videos-only. `queueLibrary` puts such a pick into Next Up, in order or shuffled, as one undoable op. Videos-only and creator filters rely on `albumMeta`, which a save fills from what the page showed: an album with unknown counts passes videos-only, one with an unknown creator matches no creator, and neither does a blank filter. Albums Erome removed are never queued.

## Shell

`content.js` runs at `document_start` on Erome's pages. On a list (Explore, search, profile) and on an album's page it puts one `<block-ome>` element beside `<body>`, with a shadow root (closed in release builds) holding the styles, the font and the Preact tree. Erome's page stays laid out but `visibility: hidden` under it, and nothing inside `<body>` is changed, so Raw only removes one stylesheet. Raw is remembered per tab in `sessionStorage`. Styles and font are bundled in scripts, because a file the page could load would let Erome detect the add-on; the font is registered through `document.fonts`, as shadow roots ignore `@font-face`. The font's bytes are a script of their own, `font.js`, which the content script, the admin page and the popup all load, so the package holds them once.

The list is Erome's own document first, then pages fetched from its `rel=next` link through `content.fetch`, as the page would send them. `buildAlbumViews` joins the cards with rules, marks, tags and queue on every storage change; nothing about a card is stored in the view. All text and pictures pass through `labelsFor`, which censors in dev builds.

`ShellFrame` holds what every screen shares: stored state, the open sheet, the notice with Undo, history and Raw. `ListScreen` puts a list in it, with the Library's screens over it, and `AlbumScreen` the reel over an album's own page. `Shell.openAlbum(albumId)`, and `playQueued` for an album of Next Up, decide what a tap does: they enter fullscreen from inside the tap, put `/a/<id>` in the address, and mount the reel over the list, which stays mounted under it. The reel also calls them when it moves on by itself, which is no tap and asks for nothing.

Fullscreen is the only way the shell hides the browser's bars. GeckoView moves Firefox for Android's toolbar only for a gesture the root scroller takes, and `.bo-page` is a scroller of its own over a root that does not scroll. Scrolling the root instead would mean taking Erome's `body` out of the layout or scrolling its page under the shell, and giving `.bo-view`, the sheets and the nav a height and a position that no longer come from the fixed host.

## Reel

`useDocumentAlbum` parses the page the browser loaded; `useFetchedAlbum` asks for one page through `content.fetch`, as opening the album would, and records the visit. Both give `parseAlbumPage`'s result, so tags and people never cost a request of their own. The next album replaces the current one in the same document, which keeps fullscreen and the permission to play with sound.

`ShellReel` decides what comes next: down the list the reel was opened from, past what the rules block, and after its end into Next Up; opened from Next Up, only along that. `useQueueOutcome` takes an album that plays from Next Up off the queue as soon as its page is there, recorded as skipped, and turns that into played at 8 seconds (`SKIP_THRESHOLD_S`), at the clip's end or at the second clip. The phone can end the page at any moment, so the history is right all along. An album that did not load stays queued.

`ShellReel` also keeps the trail (`trail.ts`): the albums this reel has shown, each with the clip it was left at. The album before the current one is the reel's first slide, and coming to rest on it goes back there. An album read once is kept for as long as the reel is open, so going back costs no request. An album taken off Next Up by a stop of the trail is not taken off again when the reel comes back to it, so one the user queued again stays. The trail ends with the reel; the Next Up history is what lasts.

`slidesFor` turns an album into slides: the album before, its clips, then the next album or the end. `useSnapScroll` follows the browser's own scroll-snap. Only the clip on screen and its two neighbours are mounted, and one that leaves drops its source at once, because phones have few video decoders. The shape comes from `vjs-portrait` or `vjs-16-9` until the file's metadata gives the real one. The layout for a phone on its side is a container query, without script. `reelFit` in the settings holds Fit or Fill per shape, `reelAutoplay` whether a clip that ends moves on.

`useSound` starts every reel with sound. When Firefox answers `play()` with `NotAllowedError`, the clip plays muted under the "Tap for sound" button, and the next album tries again once the page has had a touch. Only the user's own mute is remembered, in `sessionStorage`. The Photos pill holds for as long as the reel is open and changes no setting; slides are keyed by item, so the clip on screen plays on while photos come and go around it.

History (`useShellHistory`): the reel owns one entry, each Library screen and each open sheet one more. Erome's scripts can read `history.state`, so it holds no names, only that the Library is open; after a reload its front page stands in for a collection. Moving on to another album replaces the address, so one Back always leaves the reel. Ending fullscreen, which is what Back does first on Android, leaves it too. After a reload Back can name a page the document does not hold; the frame then reloads. Raw over a list reloads too: only a reload keeps the entry's state, and with it how far down the list lies. The reel's top-left button goes back that far (`wayOut`). On an album page loaded directly it goes back when the referrer names an Erome page, and otherwise on to the last list the tab showed, kept in `sessionStorage`, or to Explore.

An open sheet owns one history entry, so Back closes it. A sheet ignores clicks until a press has begun inside it: lifting the finger that held a card open would otherwise press whatever the sheet put under it.

## Migration from v0.8.0

v0.8.0 stored `feedFilterConfig` (one object; lists as arrays or newline strings; combos as `user|word` strings or `{ user, keyword }`; a legacy `keywords` key) and `feedFilterHistory` (`{ [albumId]: { st, ts } }`).

On every background start, `store.migrate()` runs before any op, and every op first re-runs a migration that has not succeeded in this page's lifetime, so an op never writes over an unmigrated install. If `bo:schema` is missing: no legacy keys means a fresh install (write the marker); otherwise `migrateV8` converts, the store writes every new key, then `bo:schema`. A crash before the marker re-runs the migration. The legacy keys are never written or removed, so reinstalling 0.8.0 finds them, and the admin page can rebuild the 0.8.0 export from them. Version 1.1 removes them.

Conversion: the global "match usernames" toggle becomes word-rule scope (`titleAndUser` when it was on); every listed rule is kept; `previewHidden` becomes `hiddenMode: "dim"`; saved-search categories become pinned tags, favourites first; history keeps every mark of a full 25,000 + 25,000 history.

## Dev builds

`__DEV__` is an esbuild define. The dev build has its own add-on ID (`block-ome-dev@block-ome.invalid`, installs beside 0.8.0), bundles five neutral clips, portrait and landscape, makes the admin page web-accessible for the e2e frame, and asks for `http://127.0.0.1/*` so Scan finds the mock's tabs (`src/dev/mock-erome.ts`). `src/dev/censor.ts` supplies grey geometric SVGs, clips and synthetic labels (`Album 014`, `creator-03`) stable per seed; censoring defaults on. The admin page and the shell show text and pictures through it, and Erome's own pages get their media blacked out and names blurred. A clip the mock serves is neutral already and plays as it is.

### Capture

A dev build puts an "Open capture" button on every Erome page, with or without a shell (`src/dev/mount.tsx`, the one `__DEV__` branch of `src/content/main.tsx`). Its sheet shows one redacted text, kept across pages and tabs under `bo:capture:*` keys, with Copy, "Download .txt" (the whole text as a file, since Android cuts a paste off at about 20 KB) and Clear.

- **Redaction is an allowlist** (`redact.ts`): a word is printed only when it is built in (`words.ts`) or found in a stylesheet or script Erome serves from its own origin, asked for without cookies. Inline scripts are never read, and words from titles, names and profile addresses are never taken from those files. Everything else is a shape such as `<8 letters+digits>`; text, field values and JSON values other than booleans and `null` are never kept.
- **Capture account** (`sweep.ts`), from an album page: a fixed list of GETs three seconds apart (album, Save, Create, Unsave and Repost dialogs, collections, one collection and its page 2, liked, saved, feed, a follow list at a known address if a page links to one, the uploader). No other method, no other link; it stops at the wait page, a 429 or 503, and a logged-out dialog.
- **Recorder** (`record.ts`, `interactions.ts`): the page's own XHR, `fetch`, form submissions and `form.submit()` calls, what is pressed, and dialogs that come up. It wraps the page's globals through `wrappedJSObject` and `exportFunction`, so it needs no permission; calls pass through unchanged.
- **Capture this page** adds the structure of what is on screen.
- **A page's structure** is its body and, from the head, the CSRF `meta` alone. Video.js's control bar, menus and overlays are left out; each player keeps its wrapper, `video` and `source`.

## Testing

| Ring                    | Runs                                                             | Covers                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ----------------------- | ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unit (`npm run check`)  | Vitest, happy-dom where a DOM is needed                          | rule, tokenizer and classifier goldens plus parity against the real v0.8.0 code from the `legacy-v0.8.0` tag; ops and inverses; queue ops, inverses and `pickNext`; the link parser on a 150-link paste; Scan, Paste and the catch over fake tabs; library ops, inverses and queries; the page parsers against the mock; the reel's slides; card status, marks and block toggles; the capture's redaction and fixed account pass; the mirror of Erome's collections and its inverses; the Next Up history; what Next Up passes over; Like and Repost; the Save client and the saver against the mock in every failure mode; the sync against the mock with a clock of its own (conflicts, removals, account switches, wait page, resuming), store serialisation, migration order and recovery from a failed startup migration; migration goldens (`src/background/testdata/*.migrated.json`); backup files; the mock's Erome signatures |
| Firefox (`npm run e2e`) | `playwright-core` Firefox, built extension, mock server, 390x844 | the dev build loads and its admin page works; the Referer rule in a real browser; a real upgrade from the v0.8.0 tree over the production ID; the shell on phone and desktop (geometry, paging, blocking with Undo, mouse and native-touch long press, Raw against the served HTML, profile actions across a reload); the reel (ways in and out, both clip shapes upright and sideways, a native swipe, playback, the people and tags of an album page); the capture button, recorder and account pass; Scan over loaded mock tabs without `tabs`, a 150-link Paste and its Undo; Save toggles against the mock with a stale token, a lost answer, the wait page and logged out; the Save sheet with its sync states, Like, Repost and tags; a removed album; Next Up with its history, Skip opened and both imports; the reel through Next Up; the Library, the nav, the backup sheet and the popup; the library through a backup      |
| Phone                   | manual, by the maintainer                                        | fullscreen, Back, sound, decoders, real touch                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |

The release gate also lints both builds with `web-ext lint`, enforces a size budget, and builds the release twice to prove byte-identical output.

`scripts/make-clips.sh` regenerates the neutral clips with ffmpeg; the committed files are the source of truth.
