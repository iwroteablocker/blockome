# Glossary

**Album** — one Erome post at `/a/<id>`: a title, a creator, tags, and media (clips and images). The unit every rule, mark, queue row and save refers to, by album id.

**Clip** — one video inside an album. Erome's CDN serves it only with an `erome.com` Referer.

**Profile** — a creator's page at `/<user>`, with tabs for all, posts and reposts.

**Creator** — the uploader named on a card or profile. Rules and stars match the lower-cased name.

**Card** — one album in a grid (Explore, search, profile or collection pages).

**Rule** — a user's instruction to block or highlight albums: by creator, by word (title only, or title and username), by creator plus title word, by tag, or by single album. Block rules win over highlights. A tag rule matches only albums whose tags are known.

**Bypass** — the rules switched off for one search or profile page, until it is left. Nothing stored changes.

**Mark** — what the user has done with an album: seen (scrolled past) or opened. Marks only move up, seen to opened.

**Shell** — the extension's own UI drawn over Erome pages in a Shadow DOM: grids, sheets, the reel.

**Raw** — the escape hatch: Erome exactly as the site serves it, with no shell and no rules applied.

**Reel** — the fullscreen vertical player that plays an album's clips, then the next album: of the list it was opened from, and once the reel drains it, from Next Up.

**Activity** — what an album's page says besides its clips: the creator, tags, reposters and comments.

**Trail** — the albums one reel has shown, in order. Scrolling up walks back along it, and going on again retraces it.

**Autoplay** — the reel moving on by itself when a clip ends. Off, the clip repeats.

**Next Up** — the user's queue, in two lists: albums to watch and profiles to browse. The reel drains the album list; a queued profile opens its grid so the user picks.

**Import** — adding Erome links to Next Up in one undoable step, from loaded tabs (Scan) or from pasted text such as the links the browser's tab tray shares (Paste).

**Skipped** — an album that left Next Up in its first clip before 8 seconds of it were played. **Played** is any other album the reel took from Next Up, and a queued profile that was opened. **Removed** is one the user took off.

**Re-queue** — putting something from the Next Up history back. It plays even if it was opened before.

**Bridge** — the client for Erome's own Save, Like, Repost and Follow requests.

**Follow** — Erome's own, which the creator may see. It brings a star with it. A star from before the first sync is private: it stays on this device until the user sends it.

**Sync** — bringing the Erome account and this device in step. A **full** one reads everything and is started by the user; a **refresh** looks for what is new, once a day.

**Collection** — a named group of saved albums, in one list whether Erome has it or not. The copy on the device is what the user sees; one that mirrors an Erome collection is kept in step with it.

**Waiting** — a save or removal that holds on this device and that Erome has yet to confirm.

**Only on this phone** — a collection Erome is not told about until the user sends it.

**Preserved** — a saved album Erome has removed: its title, creator and tags are kept, and it cannot play.

**Tag (own)** — the user's own label on an album, on this device only. Erome's tags are the uploader's.

**Library** — the user's collections, likes and reposts, own tags, pinned searches and starred creators.

**Op** — one typed change to stored state, applied by the background store, which returns its inverse for Undo.

**Snapshot** — an automatic copy of rules and settings taken before a bulk change.

**Dev build** — the build with its own add-on ID, censored mode on by default, and test resources. **Release build** — what AMO receives.
