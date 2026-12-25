# block-ome

A browser extension that gives [Erome](https://www.erome.com), an adult media site, a layout made for a phone, with your own filters built in. It runs in Firefox and Waterfox for Android, and in Firefox on desktop.

- **[Install on Mozilla Add-ons](https://addons.mozilla.org/en-US/firefox/addon/block-ome/)** (Firefox 140 or newer, 142 or newer on Android)
- **[Feature walkthrough and how-to guide](https://iwroteablocker.github.io/blockome/)**

## Why this exists

This started as a simple blocking extension I built for myself. Then I vibecoded another iteration, and it turned into a whole mobile-first interface for Erome.

Erome has great content. Its interface is horrible, especially on a phone, and especially when you want to find things and play them. I figured other people using Firefox or Waterfox might want the fix too, so here it is.

## What it does

- **Block and highlight** by creator, title word, tag or single album. Blocked albums are hidden, or dimmed with the reason.
- **Next Up** is a queue of albums and profiles. Add to it from any card, or import the Erome tabs you already have open by scanning them or pasting a tab list.
- **Reel** plays albums fullscreen. Swipe up for the next clip; the next album follows.
- **Library** holds your collections and tags on the device, with a backup file you can export and restore. When you are logged in, saves are also sent to your Erome collections, and **Sync with Erome** brings your collections, saved albums, likes, reposts and followed creators here.
- **Raw** shows Erome's own page, with no rules and no block-ome layout.

## Screenshots

The album pictures are neutral placeholders (plain shapes), and the titles, creators, tags and words are made up.

**Browse in two columns, then watch fullscreen in the reel.**

![Two-column album grid next to the fullscreen reel](docs/screenshots/browse-and-reel.png)

**Block or highlight a creator or title word from any card. Rules keeps them in one place.**

![Highlight options for an album next to the list of blocked words](docs/screenshots/block-and-highlight.png)

**Line albums up in Next Up, and import the tabs you already have open.**

![The Next Up queue next to the tab import sheet](docs/screenshots/next-up-and-import.png)

**Collections stay on your device. A deleted album keeps its title, creator and tags.**

![The Library next to a saved album that Erome has deleted](docs/screenshots/library.png)

## Privacy and limits

- No server, no analytics, no ads. The extension talks only to Erome.
- Rules, queue, history, marks and saves stay in your browser. Removing the extension deletes them, so export a backup first if you might come back.
- Two permissions: `storage` and `https://www.erome.com/*`.
- It does not download Erome's photos or videos. If Erome deletes an album you saved, you keep its title, creator and tags, not the clips.
- Filtering happens in your browser. Erome still serves its pages and sees your visits as it would without the extension, so this is not a privacy tool or a parental control.
- After the first sync, starring a creator also follows them on Erome, which they may see. The Library looks for changes on Erome once a day when you open it; a switch turns that off.
- Syncing, saving to an Erome account, Like, Repost and Follow use the requests Erome's own pages were recorded sending, but the extension's have not been confirmed on a live account yet. A save that does not reach Erome stays on your device. The list of reposters stays empty on the live site for now.
- Erome can change its pages at any time. When the extension cannot read a page, it shows Erome's own page and says why.

block-ome is an independent project and is not affiliated with Erome.

## Build and verify

You need Node 24, npm 11 and git.

```sh
git clone https://github.com/iwroteablocker/blockome.git block-ome
cd block-ome
npm ci
npm run check
```

`npm run check` type-checks, lints, runs the unit tests, builds `dist/dev/` and `dist/release/`, lints both with `web-ext`, and checks that the release holds no development code, fits its size budget and builds byte for byte the same twice. Use a git clone rather than a source download: some tests read the `legacy-v0.8.0` tag.

To compare the published add-on with this source, check that `version` in `package.json` matches the version on Mozilla Add-ons, then run:

```sh
curl -L -o /tmp/block-ome.xpi https://addons.mozilla.org/firefox/downloads/latest/block-ome/latest.xpi
unzip -q /tmp/block-ome.xpi -d /tmp/block-ome-amo
diff -r -x META-INF -x manifest.json /tmp/block-ome-amo dist/release
diff <(jq -S . /tmp/block-ome-amo/manifest.json) <(jq -S . dist/release/manifest.json)
```

Both `diff` commands print nothing when they match. Mozilla's signing adds `META-INF/` and may reformat `manifest.json` without changing what it says.

The browser tests run headless Firefox against a local mock of Erome and take about five minutes:

```sh
npx playwright-core install firefox
npm run e2e
```

## Project layout

| Path                                 | Holds                                          |
| ------------------------------------ | ---------------------------------------------- |
| `src/domain/`                        | Rules, queue and library logic, pure           |
| `src/background/`                    | The only writer of stored state                |
| `src/content/`                       | The interface drawn over Erome                 |
| `src/erome/`                         | Every Erome selector and URL                   |
| `src/admin/`, `src/popup/`           | Settings page and toolbar popup                |
| `mock/`, `e2e/`                      | Mock Erome and the Firefox tests               |
| `scripts/`                           | Build, release check, packing and signing      |
| [`docs/spec/`](docs/spec/)           | Product, architecture and facts about the site |
| [`docs/release.md`](docs/release.md) | Builds, AMO releases and rollback              |

Contributors: [`AGENTS.md`](AGENTS.md) lists the commands, hard rules and pitfalls, and [`CONTEXT.md`](CONTEXT.md) is the glossary.

## License

[MIT](LICENSE). The bundled Figtree font is under the [SIL Open Font License](static/fonts/FIGTREE-LICENSE.txt).
