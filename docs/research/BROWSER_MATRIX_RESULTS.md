# Browser matrix: measured results

**Update (2026-11-06, issue 131):** the matrix now runs the whole E2E suite in Firefox, and
WebKit stays on the engine spec because it has no OPFS. Current results:
[../roadmap/CROSS_BROWSER_E2E.md](../roadmap/CROSS_BROWSER_E2E.md). The sections below are the
original 2026-10-08 measurement.

**Status:** these are measurements only. Meridian does **not** claim to support Firefox or
Safari. Supported targets are still the ones named in `CURRENT_STATE.md`.

## What runs

`npm run test:e2e:matrix` builds the production bundle. It then runs only
`e2e/browser-matrix.spec.ts` (config `playwright.matrix.config.ts`) against `vite preview`,
in three Playwright projects: Chromium, Firefox and WebKit. Install the browsers once with
`npx playwright install firefox webkit`.

The default `npm run test:e2e` is unchanged: it runs Chromium only, with the same 82 tests,
and excludes the matrix spec.

The matrix spec has two tests in each engine:

1. **Boot matches the engine.** The test first checks, in a throwaway dedicated worker,
   which OPFS APIs the engine provides.
   - **All APIs present:** the real SQLite-WASM Store must open on `opfs-sahpool` with the
     `?seed=1` data. The data must still be there when the app is reopened in a new page
     without the seed parameter.
   - **Any API missing:** the app must show the "private on-device storage" refusal on
     `/transactions`, `/`, `/budget` and `/settings`. No data screen may render, and
     "Try again" must refuse again.
2. **Without OPFS in the DB worker.** The test serves the real production DB worker with the
   OPFS APIs deleted from its global scope, and blocks service workers. The app must show
   the same clear refusal and must still refuse on retry. axe must report 0 serious or
   critical violations on the refusal screen. This exercises the refusal path in every
   engine, including those that do have OPFS.

## Measured on 2026-10-08

Environment: Windows 11, Playwright 1.62.1, headless.

| Engine (Playwright build) | OPFS APIs in a dedicated worker | Boot outcome | Simulated no-OPFS refusal |
|---|---|---|---|
| Chromium 151.0.7922.34 | All present | Durable store on `opfs-sahpool`, schema v8, 5 seeded rows; persisted across reopen | Clear refusal; axe 0 serious/critical |
| Firefox 153.0 | All present | Durable store on `opfs-sahpool`, schema v8, 5 seeded rows; persisted across reopen | Clear refusal; axe 0 serious/critical |
| WebKit 26.5 | Missing: `FileSystemHandle`, `FileSystemDirectoryHandle`, `FileSystemFileHandle.createSyncAccessHandle`, `navigator.storage.getDirectory` | Clear refusal: `OPFS_UNAVAILABLE_MESSAGE`; nothing opened or written | Clear refusal; axe 0 serious/critical |

Result: 6 of 6 passed in each of 4 runs, with no flakes.

## Before this change (from reading the code)

This comparison comes from reading the code. It was not re-measured.

When an engine has no OPFS, sqlite-wasm throws `Missing required OPFS APIs.`. The worker's
`classifyError` did not recognise that message and reported it as
`WORKER_PERSISTENCE_FAILED`. The app therefore showed a generic `StorageBackendError` with
the raw sqlite-wasm text, not an explanation of the cause and the fix.

## Limits of this evidence

- Playwright's WebKit is not Safari. The DB worker notes that `opfs-sahpool` works on Safari 16.4 and later, but that is unmeasured
  here. The WebKit result shows only that the refusal path works and is honest.
- Playwright's Firefox is not a user's Firefox profile. Private windows, storage pressure
  and eviction are unmeasured.
- The tests check that the app opens and that data survives a reopen. They do not run the
  full journey suite in Firefox. Do not read these results as feature parity.
