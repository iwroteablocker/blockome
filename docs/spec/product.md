# Product

block-ome 1.0 is a phone-first way to browse Erome in Firefox or Waterfox for Android. One habit runs through it: **queue it, then watch it.** Cards and tabs go into Next Up, the reel drains Next Up, and Save writes to this phone and to Erome.

## Decided

| Question         | Decision                                                                                                                                                                                                                                                         |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A queued profile | Opens its grid and the user picks. It never auto-plays its albums.                                                                                                                                                                                               |
| Where saves live | One list of collections. Every save is written to the phone first and then to Erome, and each collection says where it stands. The phone's copy is for durability: it outlives a deleted album or a lost account. Tags are the user's own and stay on the phone. |
| Raw mode         | Erome untouched: no shell, no rules. A true escape hatch.                                                                                                                                                                                                        |
| Releasing        | Manual phone checks and the release are the maintainer's decision.                                                                                                                                                                                               |

## Surfaces

**Admin page** (extension page, Slice 1). Rules: add (block or highlight; creator, word, creator plus title word, or tag), search, filter, remove, clear all, each undoable. Settings: filtering on, videos-only, blocked albums hidden or dimmed with the reason, seen and opened marks, Next Up (skip opened, random order, the background-tab catch), highlight colour and strength, flat bars for phones where blur stutters. Backup: export a JSON file, restore a v1 or v0.8.0 file (undoable, with an automatic snapshot), restore a snapshot, and, while 0.8.0 data exists on the device, "Download 0.8.0 backup" in the old format.

**Shell over Erome** (Slice 2). Midnight Cinema: an edge-to-edge grid of 4:5 pictures, two columns on a phone and more on wider screens, over Explore (Hot and New), search with a New sort, and profiles (all, posts, reposts). Blocked cards are hidden or dimmed before first paint; marks dim cards scrolled past on an earlier visit and tag opened ones. The next page loads as the end of the grid comes near, one request at a time, and stops after three pages in a row with nothing the rules let through.

The top bar never leaves: search, `N hidden · Rules` (blocked albums in the list on screen, photo-only ones included) and Raw. Below it: the sort, Unopened, pinned searches, and Settings, which opens the admin page and also sits in the Library's header and in Rules. The shell falls back to Raw on its own, with a one-line reason, when it cannot read a page, Erome shows its wait page, or Erome's age notice is up. Accepting the notice brings the shell up at once, without another tap; Raw the user chose stays until they switch back.

**Blocking** (Slice 2). The dots or a long press on a card open Block / Filter: the creator, any title word, any known tag, or only this album, each one tap with Undo, plus + Next Up. A switch turns the same taps into highlights, for the creator and title words. Blocking the creator or the album closes the sheet; everything else leaves it open. The notice says how many albums of the list a new block hides or dims.

**Rules** holds every rule in short lists. Block and Highlight come first, each with its total, then the kind: words, creators (creator plus word rules included), tags, single albums. One field finds and adds: typing narrows the list, the counts beside the other kinds follow, and the button adds the text as a rule. A tap on a rule removes it, with Undo. Options holds Hide or Dim, photo-only albums, and the way to Settings. A tag rule covers only albums whose tags are known, because Erome's lists do not show tags: they become known when the album's own page is opened.

**Profile header** (Slice 2). + Next Up puts the profile on the to-do list; the star keeps the creator in the Library for good. Beside them: block or unblock, and queue every unopened album loaded so far. A repost counts as its own creator's, never the profile's.

**Reel** (Slice 3). A tap on a card opens the album fullscreen; leaving fullscreen closes the reel. An album's own address opens it too, filling the page, because a browser grants fullscreen only to a tap. Vertical swipe is native scroll-snap. Tap: play or pause. Double tap on the outer 40%: seek 10 s. Long press: 2x. Bottom strip: scrub. A clip that ends moves on to the next one; while a sheet is open, or with Autoplay off in the top row, it repeats instead. Scrolling up past the first clip leads back to the album shown before, at the clip it was left at, and so on to where the reel began; going on again retraces the same albums before anything new. It works for albums that have left Next Up too, and none of them is taken off or asked for twice. After the last clip comes the next album of the list that the rules let through, then those of Next Up, and at the end a card that offers the creator and the next queued profile. An album queued while that card is up is offered there; it never starts by itself. Android Back always leaves the reel to the grid at the same place, even if the phone was turned meanwhile.

Clips play with sound. Firefox allows that only once the user has touched the page, so an album opened by its address starts without, under a "Tap for sound" button. Muting lasts for the tab.

Any clip shows whole on black. Fit or Fill is remembered for portrait and for landscape clips on its own; both start on Fit. Upright, a landscape clip sits above the controls. With the phone on its side the picture takes the full height and the controls use the bars beside it. With "Only albums with videos" on, the reel leaves out the photos of an album that has clips.

Right rail: Save, Next Up, Block, Activity, Sound. Next Up counts the albums waiting and opens the queue over the clip. Block is the card's own Block / Filter sheet, with every tag of the album; it also puts the album on Next Up. **Activity** names the creator, the tags, the reposters (Erome shows them only while logged in) and the commenters, read from the album's page without another request: a tap opens the profile, puts it on Next Up, or stars it, and "Queue all" puts every reposter there. A tag, here or under the title, searches Erome. Like and Repost sit in the Save sheet, never on the rail. Raw is in the top row and opens Erome's own page of the album.

**Next Up** (Slices 4 and 5). One sheet, three tabs, reached from the nav with a badge for what waits. **+** on every card queues an album; + Next Up and "Queue N unopened albums" sit in profile headers.

- **Albums**: 80 by 60 pictures with the clip count. Drag the grip, send a row to the top, or remove it. Shuffle, **Random next** and **Skip opened** (on by default) sit above. An album is skipped as already opened only if it was opened after it was queued. One that a rule blocks, that was opened, or that Erome removed stays in the list, marked with the reason, and is passed over; a tap still plays it.
- **Profiles**: opening one takes it off the list, with Undo on its page. "Next: ..." on a queued profile's page leads to the one after it.
- **History**: the last 200 rows that left, as Played, Skipped or Removed, with **Re-queue**. Skipped means left in the first clip before 8 seconds. An explicit Re-queue beats Skip opened.

Play Next Up opens the reel on the queue. The round button beside the nav does the same in one tap. An album leaves the queue when it starts to play.

**Import** (Slice 4). One sheet with Scan (Erome tabs that are awake) and Paste (any text; the tab tray's Select all, Share, Copy to clipboard gives every open tab, sleeping ones too). On Android a sleeping tab does not exist for add-ons, whatever their permissions, so Scan cannot find it and no import can close it; the tray can. It previews counts, imports in one undoable step, dedupes by album id and lower-cased profile, fetches nothing at import, and closes, unless switched off, the open tabs it imported: after Scan the tabs it found, after Paste those showing a pasted link. The front tab always stays. An opt-in background-tab catch, switched on in the same sheet, queues and closes Erome album or profile tabs that load in the background.

**Save** (Slice 5). The same sheet from the reel and from a card's dots. Like and Repost on top: Erome's own, shown as on only once Erome says so. Below them the one list of collections, those holding the album first, each with its state: `Synced + backed up locally`, `Saved locally · syncing`, `Saved locally · offline`. A check moves at once and holds on the phone whatever Erome answers. New makes a collection in place, here and on Erome. Last, the user's own tags.

**Library** (Slice 5). From the nav, over any list: collections with their pictures and state, tags, pinned searches and starred creators, filtered by three chips. A collection or tag opens as a grid that the reel plays through, or shuffles into Next Up. A collection Erome does not have can be deleted. An album Erome has removed stays, marked `Preserved · deleted on Erome`: a tap shows its title, creator and tags, with ways to look for more like it. A collection with nothing else left says so instead of offering to play.

**Library backup** (Slice 5). How much is kept, how much waits for Erome with a button that sends it one album at a time, export and restore of a backup file, and the way to the admin page.

**Bottom nav** (Slice 5). Browse, Next Up, Library and a round Play button with the next album's picture on every list; gone in the reel and in Raw. Browse leads from the Library back to the same place in the list, and from any other list to Explore.

**Popup** (Slice 5). Number of rules, what waits in Next Up, Hide or Dim, and buttons for Erome, Rules and Backup.

## Manual phone checks

- **A**, after Slice 2: the shell covers the page above the toolbar; no flash before paint; smooth scrolling; Raw and back; Scan finds loaded tabs; "Share all tabs" exists.
- **B**, after Slice 3: fullscreen from the tap; Back exits; sound carries to the next album; ten albums without a decoder error; a background-opened tab reports inactive. One tap on the dev capture button while logged in.
- **C**, after Slice 5: export from 0.8.0, install the RC over it, rules and marks migrated, import the real tab pile, save and unsave on the real account, Like and Repost there and back, then go or no-go for the listed release.
