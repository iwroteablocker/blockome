# Release

Signing, uploading and listing happen only on the maintainer's explicit decision. Nothing here runs automatically.

## Builds

`npm run build` writes `dist/dev/` and `dist/release/`. Requirements: Node 24 and npm 11 with the committed lockfile (`npm ci`). The release build is reproducible byte for byte (`npm run check` proves it), unminified and without source maps, so AMO reviewers can rebuild it from the source zip.

|           | Dev                                                                     | Release                                  |
| --------- | ----------------------------------------------------------------------- | ---------------------------------------- |
| Add-on ID | `block-ome-dev@block-ome.invalid`                                       | `{3d1fdf57-15f6-467d-85f8-cfde5074f6f6}` |
| Name      | block-ome (dev)                                                         | block-ome: Erome blocklist & filter      |
| Extras    | censor module, Capture button, neutral clips, web-accessible admin page | none                                     |

The dev ID installs beside 0.8.0 and never touches its data.

## Credential

Signing needs an AMO API key and secret, as `WEB_EXT_API_KEY` and `WEB_EXT_API_SECRET` in the environment. Set them in the signing shell only; never print them, copy them into the repository, or pass them on a command line. `web-ext` reads both variables from the environment; the scripts only check that they are set.

## Packing and signing

| Command               | Does                                                                                           |
| --------------------- | ---------------------------------------------------------------------------------------------- |
| `npm run package:amo` | Builds both targets and writes `dist/amo/`: the dev and release XPIs, unsigned, and the source |
| `npm run sign:dev`    | Packs, then signs `dist/dev` on the unlisted channel                                           |
| `npm run sign:rc`     | Packs, then signs `dist/release` on the unlisted channel                                       |
| `npm run sign:listed` | Packs, then submits `dist/release` as a listed version with the source zip                     |

Add `-- --dry-run` to a sign command to pack and print the `web-ext` call without sending anything; it needs no credentials. The sign commands refuse to run without credentials or with uncommitted changes. The XPIs have sorted entries and fixed dates, so packing the same commit twice gives the same bytes; `package:amo` prints their SHA-256. Signed files land in `dist/amo/signed/`.

## Phone builds

1. `npm run sign:dev` returns a signed XPI in minutes.
2. Attach the signed dev XPI to a pre-release.
3. On the phone, download it and use Waterfox's install-from-file (Waterfox 1.2.8 and later).

`web-ext run -t firefox-android --firefox-apk net.waterfox.android.release` over adb stays available for hands-on debugging.

## Release candidate and 1.0

1. Versions are plain numbers (`0.9.0`, `0.9.1`, `1.0.0`); AMO accepts no letter suffixes. Bump `package.json` in its own commit.
2. RC: `npm run sign:rc` (production ID). The maintainer exports a backup from the 0.8.0 settings page, installs the RC over 0.8.0, and runs phone check C. This is the first real test of the MV3-to-MV2 update.
3. Listed: `npm run sign:listed`. The source zip holds the repository tree at the release commit with `package-lock.json`; the reviewer runs `npm ci && npm run build` and diffs `dist/release/`.

A listed add-on cannot carry `update_url`; updates come from AMO.

## Rollback

v1 never writes or removes the v0.8.0 storage keys. To roll back, reinstall 0.8.0 from the AMO versions page; it finds its rules and marks intact. The v1 admin page also offers "Download 0.8.0 backup", which 0.8.0's settings page can import.

If Waterfox refuses the MV3-to-MV2 update, ship the same code with an MV3 event-page manifest; only the manifest changes.
