# Stage 13 Report — PWA Install / Offline Productization

## Status

Complete against the approved Stage 13 boundary (independent verification: **PASS WITH FOLLOW-UPS**, 0 BLOCKER / 0 REQUIRED). Stage 14 has **not** begun.

## Baseline and history

- **Approved baseline:** `e1e90d0f3aa6b3bb49064217daa52454a9a8f96f` — `feat: deliver Stage 12 ledger CSV export`.
- **Stage 13 commits:** `00bcc6277a004d13722f4b02e8839e83d0504751` (`commit` — the locked plan plus the manifest, icons, offline page, service-worker template and build plugin, lifecycle seam, status UI and their first unit/component tests) and the closeout commit `feat: deliver Stage 13 PWA offline productization` (precache freshness repair, service-worker/plugin/lifecycle regression coverage, the production offline E2E, and this documentation). History was not rewritten.
- **Locked plan:** `docs/archive/plans/STAGE13_PWA_OFFLINE_PRODUCTIZATION_PLAN.md`.

## Reconciliation at resumption

Stage 13 was resumed from the repository, not restarted. At `00bcc62` slices 1–4 (static install surface, build-integrated service worker, lifecycle seam, status UI) existed; slice 5 (production offline E2E) had not started; the service worker and build plugin had no tests; build-output validation was missing; and one defect was found (below). Slices 6–8 (gates, independent verification, docs) had not started.

## Delivered scope

- **Installability.** `public/manifest.webmanifest` (`Meridian`, `id`/`start_url`/`scope` = `/`, `standalone`, theme `#2f5d50`, background `#f4f2ed`), same-origin 192×192 and 512×512 SVG icons (the 512 icon also declares `maskable`), and `index.html` links for the manifest, theme colour and icon. Chromium reports **no manifest errors and no installability errors** (`Page.getAppManifest` / `Page.getInstallabilityErrors`, asserted in E2E).
- **Build-integrated service worker, no new dependency.** `src/pwa/vite-plugin.ts` (build-only) reads `src/pwa/service-worker.template.js` and emits `dist/sw.js` with the exact output list and a content-derived cache name `meridian-shell-<16 hex>`. The current build precaches 21 URLs: every hashed JS/CSS chunk, the SQLite worker chunks (`db.worker`, `sqlite3-worker1`, `sqlite3-opfs-async-proxy`), `sqlite3.wasm`, `index.html`, the developer harness HTML, the manifest, `offline.html` and both icons. E2E proves the list equals every file in `dist/` except `sw.js`, and that every resource referenced by the built HTML is in it.
- **Cache strategy.** Atomic install (`cache.addAll`; one missing resource fails installation). Navigations are cache-first against the versioned shell: `/` and every BrowserRouter deep link receive the cached `index.html`; the harness path receives its own HTML; a navigation miss while offline receives `offline.html`, or an explicit 503 text response if even that is missing. Precached static resources are cache-first with a non-persisted network fallback. Non-GET, cross-origin, unknown same-origin paths and `/sw.js` are never handled or cached. No runtime cache exists.
- **Versioning and update.** Registration uses `updateViaCache: 'none'`; update checks run at registration and on `online`/`visibilitychange`, never while offline. A new worker never calls `skipWaiting()` on install; it waits, the banner says **“A new Meridian version is ready.”** with **“Reload to update”**, the action posts `{ type: 'SKIP_WAITING' }`, and the page reloads exactly once after `controllerchange`. The first-ever activation's `clients.claim()` does not reload. Old `meridian-shell-*` caches are deleted only by the newly activated worker; unrelated caches are untouched.
- **Status UI.** `PwaStatus` is mounted once in `AppShell`. Offline and controlled: **“Offline — using Meridian’s cached app shell and this device’s local data. Cloud sync is not enabled.”** Offline without confirmed control: **“Offline — this app shell is not confirmed cached. Stay on this page; reconnect before reloading.”** Registration failure: a compact notice that local data still works in this session with **“Retry offline support”**. Online with nothing to report: nothing renders. The StoreGate copy **“Your local database could not be opened”** is unchanged and never shown for network/PWA states.
- **Shell-unavailable fallback.** `offline.html` states that the cached application shell is unavailable, asks the user to reconnect and reload, and says this does not mean OPFS data was lost.

## Repair made during resumption

**Precache freshness (shell/version mixing).** The committed worker called `cache.addAll(PRECACHE_URLS)` with default fetch semantics, so the unhashed `index.html`, manifest and offline page could be filled from a stale HTTP cache and pair an old shell with a new version's hashed assets. The install now requests every URL with `cache: 'reload'`. Regression: `src/test/app/pwa-service-worker.test.ts` asserts every precache request bypasses the HTTP cache; it fails against the original template.

## Persistence boundary

Cache Storage holds application-shell/static resources only; SQLite-WASM over OPFS remains the sole authoritative financial store. The E2E asserts that, after creating facts, Cache Storage contains only the one shell cache with exactly the precache list and `localStorage` has no keys. No Store, persistence, domain, schema, migration, backup-format, import or dependency file changed (`git diff e1e90d0 -- src/store src/persistence src/domain src/app/store package.json package-lock.json` is empty).

## Tests

- `src/test/app/pwa-service-worker.test.ts` (9) executes the real template in a fake worker global: atomic HTTP-cache-bypassing install without `skipWaiting`, install failure on a missing resource, message-only activation, old-cache cleanup, deep-link and harness navigation, offline fallback, explicit 503, cache-first worker/WASM/manifest, and network-only boundaries.
- `src/test/app/pwa-vite-plugin.test.ts` (3): build-only plugin, exact de-duplicated precache list without `sw.js`, content-derived cache name.
- `src/test/app/pwa-lifecycle.test.ts` (11): offline/online transitions, registration failure and retry, `updateViaCache: 'none'`, waiting update without reload, mid-session `updatefound` → installed, one-shot reload, first install is not an update, redundant waiting worker keeps the current version, no update checks offline, launch offline with an existing controller, no registration outside production.
- `src/test/app/pwa-status-ui.test.tsx` (5): the four banner states and the empty online state.
- `e2e/pwa-offline.spec.ts` (3, production build, Chromium, real OPFS):
  1. **Artifacts and installability** — precache equals `dist/`, HTML references covered, manifest contract, icon fetch/type/size, registration scope/script/`updateViaCache`, cache contents, no manifest or installability errors.
  2. **Central offline acceptance** — online visit at `/budget?seed=1`; wait for registration, activation and control; create a budget assignment (groceries 200.00), an expense (`Offline proof coffee`, −42.50) and a goal (`Offline proof reserve`) with a 321.00 contribution through the real UI/Store; move to `/`; switch the browser context offline and reload; the real OPFS Store reopens with 6 transactions, cleared net worth **$4,807.50**, groceries remaining **+$50.00**, the goal and contribution, and available-to-budget **+$4,436.50** (derived from all three new facts); navigate in-app to `/transactions` and `/budget`, then load `/goals`, `/budget` and `/transactions` as direct offline document loads; assert the offline banner and the absence of the database-failure copy; reconnect and see the banner clear.
  3. **Shell unavailable** — remove the cached `index.html`, reload offline, see the honest `offline.html`, reconnect and recover the same OPFS facts.
- `e2e/helpers.ts` adds `waitForServiceWorkerControl` (application-shell readiness only) and `browserOffline`. Chromium resets the emulated `navigator.onLine` to `true` in a document loaded after `context.setOffline(true)` although the network stays blocked. `browserOffline` re-sends the same DevTools `Network.emulateNetworkConditions` condition that `setOffline` uses after each full document load and proves unreachability with a real request; it never scripts `navigator.onLine`. The verifier independently reproduced the reset and judged this genuine offline mode.

No existing test was weakened, deleted, skipped, relaxed or retimed.

## Independent verification

A fresh read-only verifier that did not build Stage 13 reviewed the full diff from `e1e90d0` plus the working tree against the locked plan and `docs/VERIFICATION_PROTOCOL.md`, built and inspected `dist/`, re-ran every gate, and ran its own Chromium probes against a scratch copy of `dist`: atomic install failure on a missing icon, deep links with zero server document/asset requests while offline, a registration 404 with honest status and working retry, and a real v2 `sw.js` update (banner shown, no reload in the following 3 s, exactly one reload on “Reload to update”, only the new cache remaining, OPFS still intact).

```text
PASS WITH FOLLOW-UPS — Stage 13 may close; listed follow-ups remain outside scope.
```

0 BLOCKER / 0 REQUIRED / 5 FOLLOW-UP (below). Per the protocol, follow-ups were not repaired inside the stage.

## Final verification

See the gate block recorded in `CURRENT_STATE.md` for the fresh closeout run. Summary: `npm run typecheck` PASS; `npm run build` PASS; `npm run test:e2e` **43 passed** (Chromium; 40 existing + 3 Stage 13); `git diff --check` clean. `npm test` collects **78 files / 713 tests**; see the gate note below.

**`npm test` gate note (pre-existing environment flakiness, not caused by Stage 13).** On this heavily loaded Windows machine, default parallel `npm test` intermittently times out 2–9 jsdom journey tests at Vitest's 5000 ms default (csv-import-ui, data-invalidation, goals-ui, net-worth-ui, overview-ui, settings-page, transactions-export-ui). None of these files renders `AppShell`/`PwaStatus`, they pass in isolation, and the untouched Stage 12 baseline fails the same way on this machine (3–8 of 685). The identical suite passes in full with reduced parallelism (`npx vitest run --maxWorkers=6` → 78 files / 713 tests). Test timeouts were deliberately not changed: that would retime existing tests outside the stage boundary. Recorded as FOLLOW-UP F1.

## Deferred follow-ups

- **F1 — Load-sensitive jsdom timeouts in `npm test`.** Pre-existing; raise the jsdom-journey timeout or cap workers in a separately approved change, and re-run on an unloaded machine.
- **F2 — Multi-tab stale update banner.** When another tab accepts an update, a second tab keeps an inert “Reload to update” banner on the old shell (`src/app/pwa/lifecycle.ts` does not clear `updateAvailable` on a `controllerchange` it did not initiate). Multi-tab synchronization is an explicit non-goal.
- **F3 — First-install failure is silent while online.** A first worker that goes `redundant` (failed precache) shows no status until the user is offline, where the honest “not confirmed cached” warning appears; a reload retries.
- **F4 — Cache version excludes the SW template/plugin code.** A template-only change reuses the cache name (the cached content is identical, so harmless).
- **F5 — SVG-only icons with a combined `any maskable` purpose; no PNG or `apple-touch-icon`.** Chromium reports no installability errors; Safari/iOS and some launchers may render a weaker icon.

## Remaining limitations

- The actual OS/browser install prompt cannot be driven by automation; installability is proved by Chromium's own installability check.
- Only Chromium is covered (as planned). A launch that is offline from the very first document (rather than an online-to-offline transition) is covered by unit tests; in E2E Chromium's emulation resets `navigator.onLine` on document load.
- A first-ever launch with no cached shell is not promised to work offline.
- Update behaviour across a real redeploy with different hashed assets was exercised by the verifier's probe with a changed `sw.js`, not by a committed E2E.
- `vite build` warns that `vite.config.ts` imports `./src/pwa/vite-plugin` without a file extension (only relevant to a future native config loader).

## Non-goals honoured

No cloud sync, background sync, push, telemetry, network API, financial/domain change, schema/migration/backup-format change, investment/projection work, new dependency, framework change or Stage 14 work.

## Files

- Production: `index.html`, `public/manifest.webmanifest`, `public/icons/icon-192.svg`, `public/icons/icon-512.svg`, `public/offline.html`, `src/pwa/service-worker.template.js`, `src/pwa/vite-plugin.ts`, `vite.config.ts`, `src/app/pwa/lifecycle.ts`, `src/app/pwa/PwaStatus.tsx`, `src/app/pwa/PwaStatus.css`, `src/app/shell/AppShell.tsx`.
- Tests: `src/test/app/pwa-service-worker.test.ts`, `src/test/app/pwa-vite-plugin.test.ts`, `src/test/app/pwa-lifecycle.test.ts`, `src/test/app/pwa-status-ui.test.tsx`, `e2e/pwa-offline.spec.ts`, `e2e/helpers.ts`.
- Plan/docs: `docs/archive/plans/STAGE13_PWA_OFFLINE_PRODUCTIZATION_PLAN.md`, `docs/archive/stages/STAGE13_REPORT.md`, `CURRENT_STATE.md`, `docs/NEXT_STAGES_PLAN.md`, `README.md`.

## Next boundary

Stage 14 (reports beyond the Overview) is the next approved candidate in `docs/NEXT_STAGES_PLAN.md` and requires its own authorization. It has not begun.
