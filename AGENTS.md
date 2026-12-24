# block-ome

Firefox and Waterfox Android extension (Manifest V2) that reshapes Erome browsing: rules, Next Up, a reel, saves.
The box-wide engineering standard is the floor; this file carries only repo deltas.

## Commands

| Command          | Does                                                                                                                                              |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run check`  | `tsc`, ESLint, Prettier, Vitest, dev and release builds, `web-ext lint`, release gate (no dev code, size budget, reproducible build). Seconds.    |
| `npm run e2e`    | Builds, then headless Firefox at 390x844 against `mock/server.mjs`. Screenshots go to `$BO_ARTIFACTS` (default `artifacts/`). About five minutes. |
| `npm run mock`   | The mock Erome on `http://127.0.0.1:8787`.                                                                                                        |
| `npm run canary` | Live Erome structure check, counts only.                                                                                                          |

Both gates must be green before a pull request. There is no CI; the reviewer runs them.

## Hard rules

1. Censored mode stays on for agents. Dev builds default to it; never switch it off for a screenshot or recording.
2. Never print, store, commit or screenshot real Erome titles, usernames, thumbnails or media. Fixtures and tests use the mock's synthetic names (`Album 014`, `creator-03`).
3. Erome selectors and URLs live only in `src/erome/`, apart from the dev capture's probe list in `src/dev/sweep.ts`. ESLint enforces the URL half.
4. `storage.local` is written only by `src/background/store.ts`, through typed ops. Everything else reads, apart from the dev capture's own `bo:capture:*` keys (`src/dev/buffer.ts`, in no release). ESLint enforces it.
5. No new manifest permission without the maintainer's approval. The release manifest asks for `storage` and `https://www.erome.com/*`, never `tabs`.
6. Signing, uploading and releasing happen only on the maintainer's explicit decision (`docs/release.md`).

## Layout

- `src/domain/` pure TypeScript: rules, tokenizer, classifier, ops, marks, schema. No browser APIs.
- `src/background/` event page, `store.ts` (single serialized writer), `migrate-v8.ts` (pure).
- `src/admin/` the admin page (Preact): rules, settings, backup.
- `src/dev/` dev-build-only code. Every use sits behind `__DEV__`; the release gate fails if any of it ships.
- `mock/` single-file mock Erome, neutral clips. `e2e/` Firefox ring.

## Landmines

- `playwright-core` is pinned to the release whose Firefox build (1532, Firefox 151) the e2e ring runs against. Moving it downloads a new browser; do it as its own change.
- Playwright's Firefox cannot drive a top-level `moz-extension://` page. The e2e ring loads extension pages inside the mock's `/__frame` page (the dev manifest makes them web-accessible) and installs add-ons and reads background state over the remote debugging protocol (`e2e/rdp.ts`).
- The parity unit test and the upgrade e2e read the `legacy-v0.8.0` git tag. A clone without tags fails both.
- v0.8.0 storage keys (`feedFilterConfig`, `feedFilterHistory`) are never written or removed. They are the user's rollback.

## Docs

- `CONTEXT.md` glossary.
- `docs/spec/product.md` surfaces and flows. `docs/spec/architecture.md` modules, storage, ops, migration, testing.
- `docs/spec/erome.md` dated site facts. `docs/release.md` builds, phone installs, AMO release, rollback.
