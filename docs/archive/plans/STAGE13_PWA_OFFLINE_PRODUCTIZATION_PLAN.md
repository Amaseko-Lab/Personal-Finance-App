# Stage 13 Implementation Plan — PWA Install / Offline Productization

## Baseline and boundary

- **Authorized baseline:** `e1e90d0f3aa6b3bb49064217daa52454a9a8f96f` — `feat: deliver Stage 12 ledger CSV export` on `main`.
- **Initial verification:** `HEAD == origin/main`; working tree clean; `npm run typecheck` PASS; `npm test` PASS (**74 files / 685 tests**); `npm run build` PASS; `npm run test:e2e` PASS (**40 Chromium tests**); `git diff --check` was not changed by verification.
- **Stage boundary:** make the existing Meridian Vite application installable and prove an installed/cached production revisit can launch offline, open the real OPFS Store, recover existing local financial facts, and navigate supported local routes.
- **Explicit non-goals:** cloud sync, background sync, push notifications, telemetry, network APIs, financial/domain changes, schema/migration changes, backup-format changes, Stage 14 reports, investments, projections, accessibility/browser hardening stage, multi-tab synchronization, encryption, and broad dependency or framework changes.
- **Persistence boundary:** Cache Storage contains only the application shell/static resources. SQLite-WASM over OPFS remains the sole authoritative financial-data store; no financial facts enter Cache Storage, localStorage, or the service worker.

## Repository evidence

- Vite is a static SPA build with `index.html` plus the developer-only `src/spike/harness.html` entry (`vite.config.ts:4-19`). The production build emits hashed JavaScript/CSS chunks, the SQLite worker chunks, and `sqlite3.wasm`; no PWA plugin or public application assets exist yet.
- The production Store opens a dedicated OPFS worker (`src/persistence/browser/open-browser.ts:1-18`, `src/persistence/browser/db.worker.js:29-58`) and refuses an unavailable backend (`src/store/factory.ts:35-51`). The worker receives the bundled WASM URL from Vite, so the worker chunk and WASM asset are required offline resources.
- `App` owns one Store lifecycle and already distinguishes loading from OPFS/database failure (`src/app/App.tsx:32-57`, `src/app/store/StoreProvider.tsx:69-130`). PWA/network messaging must not replace or relabel that persistence failure.
- The shell is the stable global UI insertion point (`src/app/shell/AppShell.tsx:74-149`) and existing state primitives use actionable status/error patterns (`src/components/ui/States.tsx:27-45`).
- Production E2E uses `vite preview`, Chromium, one fresh Playwright context per test, and a real OPFS Store (`playwright.config.ts:13-31`, `e2e/helpers.ts:26-59`). The offline proof must use `page.context().setOffline(true)`, not a `navigator.onLine` mock, and must remain in one context across the online-cache and offline-reload legs.

## Locked Stage 13 contract

### Installability contract

| Field | Locked value |
|---|---|
| Application name | `Meridian` |
| Short name | `Meridian` |
| `id` / start URL / scope | `/` / `/` / `/` |
| Display | `standalone` (with `display_override: ["window-controls-overlay", "standalone"]` only if it does not reduce compatibility) |
| Theme/background | `theme_color: #2f5d50`; `background_color: #f4f2ed`; follows the existing Meridian spruce/paper visual language |
| Manifest | `/manifest.webmanifest`, emitted from the static public assets |
| Icons | same-origin 192×192 and 512×512 install icons, plus a maskable-compatible variant where the browser supports it; branded with the existing square Meridian mark; every referenced file is checked in and validated in the production build |
| Shell | keep the current application shell and BrowserRouter; add only the global offline/update status surface and production service-worker registration |
| HTML metadata | link the manifest, theme color, and icon from `index.html`; preserve the existing title and viewport |

Installability is machine-tested through manifest fetch/validation, icon fetch/validation, service-worker registration, and the production artifact list. Browser automation cannot guarantee the OS/browser install prompt, so any remaining manual-install limitation will be named rather than implied away.

### Cache contract

Use a small in-repository Vite build plugin and a hand-written service-worker template; do not add a PWA dependency. The build plugin emits `/sw.js` with a content-derived cache version and the exact current output asset list.

- **Precached:** the production `index.html`, the developer harness HTML needed by the existing persistence smoke, every hashed Vite JS/CSS/output asset including the SQLite worker chunks and `sqlite3.wasm`, `/manifest.webmanifest`, `/offline.html`, and all referenced application icons. Install is atomic: a missing required resource makes the worker installation fail rather than producing a partially cached shell.
- **Navigation:** cache-first against the versioned app-shell cache. `/` and supported BrowserRouter deep links serve the cached production `index.html`; the harness path serves its own cached HTML. A navigation cache miss while offline returns the honest `/offline.html` fallback, never fabricated financial UI.
- **Hashed JS/CSS/worker/WASM/icons/manifest:** cache-first from the current versioned precache; network fallback is allowed only for a cache miss and is not persisted by a broad runtime cache.
- **Network-only:** `/sw.js` update checks, unknown same-origin GETs, and all cross-origin requests. No runtime API cache is introduced.
- **Never cached:** non-GET/mutation requests, arbitrary future network/API responses, OPFS/SQLite data, user exports/backups, and service-worker update scripts themselves.
- **Version mixing:** the active worker does not force an update or reload. A new worker precaches its complete immutable output and waits; old HTML remains active until the user accepts the update. Old caches are deleted only during activation of the selected new worker.
- **Unsupported/failed requests:** static-resource misses propagate a real network failure; navigation misses return the explicit offline fallback. The application StoreGate remains the authority for OPFS/database failure.

### Offline contract

After one successful production online visit in one browser context, with the PWA resources installed/cached:

1. wait for the service worker to be registered, active, and controlling the page;
2. seed or create identifiable local financial facts through the real production Store;
3. navigate away from any seed URL so the reload cannot recreate the fixture;
4. disable network with actual Playwright browser-context offline mode;
5. reload the production app at `/`, boot the real OPFS Store, and read the same persisted facts;
6. navigate to representative local routes (`/transactions`, `/budget`, `/goals`, and a direct deep link) while offline;
7. verify derived state from the recovered data, not Cache Storage contents;
8. show an offline banner that says the cached shell/local data are usable and that no cloud synchronization is implied.

First-ever uncached offline launch is not promised. If the cached shell or required static resource is unavailable, `/offline.html` says the app shell is unavailable and the user must reconnect; it does not claim that OPFS failed or that financial data were lost.

### Update contract

- Registration uses `updateViaCache: 'none'`; discovery occurs on normal registration and on a later online/visibility opportunity without remote telemetry.
- A newly installed worker never calls `skipWaiting()` automatically. While it waits, the current session continues on its current shell.
- When a waiting worker is detected, the global banner says **“A new Meridian version is ready.”** The user action is **“Reload to update”**.
- The action posts a typed activation message to the waiting worker. Only after `controllerchange` does the app reload, and it reloads once. There is no uncontrolled mid-session reload.
- If registration or activation fails, the current app stays usable; the banner reports that offline updates are unavailable and offers no false persistence/network diagnosis. A later online retry can register/check again.
- Old versioned caches are removed only by the newly activated worker after its complete precache succeeds.

### Offline/status UX contract

- `offline + controlled/cached`: a non-blocking `role="status"` banner: **“Offline — using Meridian’s cached app shell and this device’s local data. Cloud sync is not enabled.”**
- `offline + no confirmed controller`: a non-blocking warning: **“Offline — this app shell is not confirmed cached. Stay on this page; reconnect before reloading.”**
- required app asset unavailable: `/offline.html` explains that the cached application shell is unavailable and asks the user to reconnect; it does not mention OPFS failure.
- OPFS/Store boot failure: preserve the existing **“Your local database could not be opened”** error and retry action; do not relabel it as offline.
- update available: show the user-mediated update banner described above; no automatic reload.
- service-worker registration failure while the app is otherwise bootable: show a compact status explaining that local data still works in the current session but offline app-shell support could not be registered and can be retried online.

### E2E isolation contract

- Keep the existing Chromium project and do not weaken/skip current tests.
- Playwright’s per-test browser contexts remain the isolation boundary; no persistent context is introduced. Each context starts with a clean service-worker registration/cache namespace. The central offline test performs all online/offline legs in one context.
- Add a focused helper/assertion for registration, active control, and cache readiness. Do not clear Cache Storage or unregister the worker during the central acceptance flow.
- Existing harness and normal tests remain valid because the service worker precaches and routes the harness explicitly; no test-affordance URL is used to fake offline state.
- If service-worker state causes a deterministic regression, isolate only the affected spec/context via explicit setup rather than globally blocking service workers.

## Delivery slices

1. **Static install surface (TDD/static first):** add the manifest, branded icons, offline fallback, HTML links, and a build-output validator test/helper. Validate referenced paths and required sizes/types against the production build.
2. **Build-integrated service worker:** add the template and Vite plugin that injects the exact build asset list/version. Implement install, activate/old-cache cleanup, cache-first navigation/static fetches, offline fallback, network-only boundaries, and user-mediated activation messaging. Build and inspect `dist` before wiring UI.
3. **Registration/status seam (TDD):** add a renderer-neutral PWA lifecycle module with injectable browser seams. Cover offline/online transitions, registration failure, waiting-update detection, one-shot activation/reload, and no automatic update reload. Keep it outside financial/domain/store code.
4. **Global status/update UI:** mount the PWA status surface in `AppShell`, reuse existing tokens/primitives, preserve StoreGate/OPFS copy, and add component coverage for controlled/offline, unconfirmed-offline, registration-failure, and update-available states plus compact layout.
5. **Production offline E2E:** extend Playwright helpers and add one focused spec that builds/loads online, waits for the real service worker, seeds a real OPFS dataset, navigates away from the seed URL, sets actual context offline, reloads, verifies recovered facts/derived state and representative deep links, and asserts the honest offline UI. Add static manifest/icon/worker artifact checks and update-UI behavior where browser automation can deterministically exercise it.
6. **Builder gates and full diff audit:** run the full gate chain, inspect `git diff --stat`, `git diff --check`, complete diff, generated output, dependency changes, and service-worker versioning. Confirm no schema, backup, Store, financial, import, or Stage 14 files changed.
7. **Independent verification:** perform a fresh read-only review against this plan and `docs/VERIFICATION_PROTOCOL.md`, including installability, cache strategy, worker/WASM availability, OPFS separation, update lifecycle, offline navigation, E2E isolation, online regression, and scope. Repair only accepted BLOCKER/REQUIRED findings with regression coverage.
8. **Documentation/closeout after clean review:** update `CURRENT_STATE.md`, create `docs/archive/stages/STAGE13_REPORT.md`, append the current Stage 13 status and next boundary to `docs/NEXT_STAGES_PLAN.md`, and update `README.md` for install/offline behavior. Run all final gates after documentation, commit one stage-level commit with `feat: deliver Stage 13 PWA offline productization`, verify the new SHA and clean status, and stop before Stage 14.

## Verification commands

Focused commands will be run during each slice. The required final sequence is:

```text
npm run typecheck
npm test
npm run build
npm run test:e2e
git diff --check
```

Final acceptance must report exact Vitest file/test counts and Chromium E2E count from fresh command output. No earlier baseline result will be reused as a final result.

## Stop conditions

Stop for human direction if repository evidence requires a new persistence/backup contract, a dependency with materially competing architectures, destructive data behavior, a forced update/reload of active financial work, a service-worker strategy that could make incompatible HTML/assets or compromise OPFS behavior, or any request that belongs to Stage 14 or later.
