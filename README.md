# block-ome

A browser extension that gives [Erome](https://www.erome.com), an adult media site, a layout made for a phone, with your own filters built in. It runs in Firefox and Waterfox for Android, and in Firefox on desktop.

- **Block and highlight** by creator, title word, tag or single album. Blocked albums are hidden, or dimmed with the reason.
- **Next Up** is a queue of albums and profiles. Add to it from any card, or import the Erome tabs you already have open by scanning them or pasting a tab list.
- **Reel** plays albums fullscreen. Swipe up for the next clip; the next album follows.
- **Library** holds your collections and tags on the device, with a backup file you can export and restore. When you are logged in, saves are also sent to your Erome collections.
- **Raw** shows Erome's own page, with no rules and no block-ome layout.

## Install

**<https://addons.mozilla.org/en-US/firefox/addon/block-ome/>**

Needs Firefox 140 or newer, or 142 or newer on Android.

## Privacy and limits

- No server, no analytics, no ads. The extension talks only to Erome.
- Rules, queue, history, marks and saves stay in your browser. Removing the extension deletes them, so export a backup first if you might come back.
- Two permissions: `storage` and `https://www.erome.com/*`.
- It does not download Erome's photos or videos. If Erome deletes an album you saved, you keep its title, creator and tags, not the clips.
- Filtering happens in your browser. Erome still serves its pages and sees your visits as it would without the extension, so this is not a privacy tool or a parental control.
- Saving to an Erome account, Like, Repost, and the lists of reposters and commenters have not been confirmed on a live logged-in account. A save that does not reach Erome stays on your device.
- Erome can change its pages at any time. When the extension cannot read a page, it shows Erome's own page and says why.

block-ome is an independent project and is not affiliated with Erome.

## Build and verify

You need Node 24, npm 11 and git.

```sh
git clone <this repository> block-ome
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
