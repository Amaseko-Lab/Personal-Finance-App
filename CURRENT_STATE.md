# Receipt scanning (2026-10-10, branch `feature/receipt-scanning`, not merged)

- **Transactions → Scan receipt:** photo, image or PDF; read by the person's
  chosen AI provider after per-session consent naming provider and model, or
  typed in by hand; reviewed in a form before anything is saved; category from
  the person's own rules; possible duplicates (same account, exact amount,
  within 3 days) ask: don't add (default), fill in empty memo/category, or add
  anyway. Images are never stored; photos are re-encoded on the device (EXIF
  and location dropped).
- **Settings → AI providers** (`src/ai/`): Anthropic or OpenRouter with the
  person's own key; session-only by default, opt-in "Remember on this device"
  (unencrypted `localStorage`); never in the database, backups or sync.
  OpenRouter PDFs only to models that read them natively (`native` engine
  pinned). The assistant keeps its own Claude key entry for now.
- **Imports:** typed or scanned transactions now match statement/CSV rows
  within 3 days; imported ones keep the exact-date rule. No schema change.
- **CSP:** `connect-src` adds `https://openrouter.ai`.
- **Decision:** review is the gate, so no `ai_log` for receipts
  (`AI_ARCHITECTURE.md` updated). Security review table and CSP block brought
  up to date (it also lacked the Drive sync host).
- **Gates (2026-10-10):** typecheck and build pass; E2E **94/94** (new
  `e2e/receipts.spec.ts` against a simulated OpenRouter, receipt dialog added
  to the keyboard and axe checks); `npm test --maxWorkers=6` **1,224 / 1,225**
  in 134 files, the one failure being the known load-sensitive
  `sync-ui` "typo" lookup (F1), which passes alone (6/6) and touches no
  changed code; `git diff --check` clean.
- Not verified: a real Anthropic/OpenRouter call; phone camera capture.
  [Report](docs/roadmap/RECEIPT_SCANNING_REPORT.md).

---

# Plain-language UI, second tab, data safety and ledger (2026-10-09, branch `feature/impeccable-round-1`)

Branch `feature/impeccable-round-1` is not yet merged to `main`; the commits
are awaiting review.

- **Data safety:** a failed storage install no longer deletes data. sqlite-wasm
  3.53's `installOpfsSAHPoolVfs()` cleans up a failed install with `removeVfs()`,
  which recursively deletes `.opfs-sahpool`. The build-time transform
  `src/persistence/browser/sahpool-install-guard.ts` replaces that call with a
  non-destructive release, and fails the build if the library code drifts from
  the reviewed 3.53 text. A presence marker (`.meridian.db.exists`) makes a
  missing or empty database fail with `DatabaseMissingError` until the user
  confirms "Start with an empty database". `WORKER_DATABASE_UNREADABLE` (not
  retried) is now separate from `WORKER_DATABASE_LOCKED` (retried).
- **Second tab:** an origin-wide Web Lock `meridian-db:<name>` admits one tab.
  A second tab gets `DatabaseInUseError` (`DATABASE_IN_USE`) and a "Use here"
  takeover over BroadcastChannel. The holder finishes in-flight transactions,
  closes, runs `pauseVfs`, then releases the lock. The worker probes the pool's
  access handles before installing and reports a busy file as
  `WORKER_DATABASE_LOCKED`. Browsers without Web Locks are refused. The
  telemetry rail shows "—" when figures are unavailable.
- **Audit follow-ups:** takeover ordering (the requester queues for the lock
  before asking; the holder hands over only while a request is pending); the
  worker refuses operations after close; `DatabaseTooNewError` with Reload; a
  transaction save and its provenance in one transaction; an import's commit
  and read-back in one transaction; the sync engine aborts when the store
  leaves `ready` and never marks synced once stopped.
- **Plain-language copy:** engine jargon removed from the UI. Shared helpers in
  `src/app/format/` (`formatDate`, `formatMonth`, `DateText`, account-type
  labels). "Available capacity" is now "Available for goals". The Budget and
  Overview empty states link to the next step. The Goals deadline warning uses
  `role="status"`.
- **Page consistency:** PageHeader on every page; shared `Readout`/`ReadoutRow`,
  `Callout` and `MonthNav` in `src/components/ui`; Settings on the shared Table;
  `.eyebrow` and decorative side stripes removed; type and radius tokens; the
  telemetry rail fits 375px.
- **Transactions ledger:** URL-synced query and page size 25/50/100; "Filters (n)"
  disclosure with chips; Category column; row selection and bulk bar (atomic
  bulk categorize; bulk delete confirms); single delete is immediate with an
  Undo toast (`deleteEntries`/`restoreEntries` snapshots restore splits,
  provenance and import rows); shortcuts `/` `n` `j`/`k` `x` `e` `?` and
  Ctrl/Cmd+Z, with a shortcut sheet and a single-key off switch (WCAG 2.1.4);
  "Save and add another"; [UX rules §4](docs/design/UX_RULES.md) updated.
- Gates: typecheck passes; `npm test` **136 files / 1,289 tests** (the known load-sensitive
  `sync-ui` join test can time out under full parallel load and passes alone);
  E2E **100/100**. Design critique: **30/40**, up from 21/40
  ([2026-10-09](.impeccable/critique/2026-10-09T09-08-43Z__src-app.md)).
  Next design work (from the critique): rebuild Budget on the shared
  components, trim the ledger header and row actions, move the import dialog
  onto the design system, split Settings into sections, mute chart colours.

### Remaining work and follow-ups

Full brief for the next round: [DESIGN_ROUND_2_CONTINUATION.md](docs/roadmap/DESIGN_ROUND_2_CONTINUATION.md).

- The net-worth chart still shows zero months before the first data.
- Transactions CSS still has hard-coded sizes and a 999px radius.
- Deferred ledger items: sortable headers, inline category edit, bulk
  mark-cleared, undo for bulk categorize, merging the two import buttons, and
  shift+x range select.
- A sqlite-wasm upgrade requires re-validating the install guard before it ships.
- Some UI tests are load-sensitive under full parallel runs (`sync-ui`,
  `shell.spec`).

---

# CSP tightening, assistant month comparison, E2E date fix (2026-10-08)

- **CSP:** `style-src 'unsafe-inline'` dropped; the policy is `style-src 'self'`.
  The offline page and persistence harness link `offline.css` / `harness.css`
  (`offline.css` is precached). Docs updated: security review §7, Stage 20
  deferred list, next-stages table.
- **E2E date fix:** `e2e/assistant.spec.ts` needed its clock pinned (the
  assistant answers for the current month; the portfolio corpus ends in
  2026-09). `main` already carried the same fix, so this branch's duplicate
  commit was dropped in the rebase.
- **Assistant:** answers "Which month did I spend the most?" (highest and
  lowest months in the recent window, exact difference, linked facts); added
  as a suggested question.
- **Gates after rebasing onto the Drive sync work (2026-10-08):** typecheck
  and build pass; E2E **93/93** (the hardening spec loads every page, sync
  included, with no CSP violations); `npm test` **1,162 / 1,167** in a full
  run, with the 5 failures being 5-second timeouts in untouched UI files that
  pass in isolation (38/38); `git diff --check` clean.
- **Dependency advisories:** `npm audit fix` (lockfile only) moved the
  dev-only `undici` (via jsdom) to 8.11.2 and `source-map-js` to 1.2.2;
  `npm audit` reports 0. Afterwards `npm test` **126 files / 1,167 tests** and
  E2E **93/93** pass.
- **Production verified (2026-10-08):** Vercel Production deployed `22e5baa`;
  the live CSP sends `style-src 'self'`, `/offline.css` is served, and
  `/assistant` loads with no console errors and shows the new suggestion.
- Branch `csp-and-assistant-month-comparison`, rebased onto the Drive sync
  work (the CSP keeps its `www.googleapis.com` connect source) and merged to
  `main`.

---

# Encrypted Google Drive sync (2026-10-08, branch `feature/drive-sync`)

The owner chose simple sync over the multi-phase Secure Sync programme:
G1 = **T1**, one AES-256-GCM-encrypted snapshot of the whole database in the
person's Google Drive app folder (`drive.appdata`), Google sign-in by redirect
(no Google script), a random recovery code / QR to add devices, and a
"which copy to keep" choice instead of merging (the other copy is kept as an
encrypted conflict copy). Racing uploads and an older copy put back in Drive
are detected and asked about. Code: `src/sync/` (engine, envelope, Drive
client, sign-in, recovery code, device state) and `src/app/sync/` (provider,
Settings panel, banner, conflict dialog, QR). Store gained `onChange` and
transactional export. CSP `connect-src` adds `www.googleapis.com`;
`Permissions-Policy` allows the camera for this origin (QR scan). New
dependency `uqr` (QR encoder, MIT, no dependencies). Sync is off unless the
build has `VITE_GOOGLE_CLIENT_ID` ([setup](docs/SYNC_SETUP.md)); the E2E build
(`vite build --mode e2e`) uses a placeholder id and a simulated Google.
[Decision, construction and accepted risks](docs/security/SYNC_DECISION.md).
Not yet done: the owner's Google client ID and deployment, and the on-device
installed-PWA checks in the setup guide; no independent crypto review.

---

# Accessibility and browser-hardening port (2026-10-08)

The unmerged repository Stage 16 branches were re-implemented on current
`main` (not merged; references kept as tags `archive/stage16-accessibility-wip`,
`archive/sharp-ptolemy-stage16`): accessible `Dialog`/`ConfirmDialog` replacing
`window.confirm`, modal import wizards, editor and route-change focus, keyboard
E2E, a clear refusal without OPFS (`StorageUnavailableError`), and an opt-in
Firefox/WebKit matrix (Chromium and Firefox durable; WebKit refused —
[results](docs/research/BROWSER_MATRIX_RESULTS.md); not a support claim).
Follow-ups **F-M2b/F-M2c are resolved**: headlines labelled "As of {month-end}"
show net worth through that date, with today's figure labelled separately,
and the Claude data slice scopes `endOfMonth` and `today` (adapted from
`archive/rc1-defect-repair`). Gates: typecheck and build pass; E2E **92/92**; matrix **6/6**;
`npm test` **118 files / 1,109 tests** with `--maxWorkers=6` (the default run
shows the known load-sensitive UI timeouts, follow-up F1, which pass alone).
Remaining work: [POST_1.0_REMAINING_WORK.md](docs/roadmap/POST_1.0_REMAINING_WORK.md).

---

# Secure Sync Phase 0 design/research (2026-10-03)

Implementation-grade candidate [design and decision gates](docs/security/SECURE_SYNC_PHASE0_DESIGN.md),
[state inventory](docs/security/SECURE_SYNC_STATE_INVENTORY.md),
[protocol state machines](docs/security/SECURE_SYNC_PROTOCOL.md) and
[verification/review record](docs/security/SECURE_SYNC_PHASE0_VERIFICATION.md) are documented.
Isolated synthetic Chromium capability evidence is recorded; installed desktop Chrome PWA
and Android Chrome PWA measurements remain blocked. Owner chose those Chrome targets
and a random offline kit restoring data plus owner authority, with optional passphrase wrapping.
G1 threat acceptance is undecided; G3 construction and G4/G5 require specialist review;
G6 ordering/import compatibility and convergence proof remain gated. **Phase 0 exit is
not satisfied. Phase 1 is not authorized.** No production sync/auth/crypto format, schema,
dependency, financial semantics, infrastructure or deployment changed.
The starting tree contained existing encrypted-backup planning edits, retained locally.

---

# CURRENT_STATE.md — Roadmap Stages 13–20 Complete (version 1.0.0)

## Encrypted-backup planning investigation (2026-10-02–03)

Documentation-only [plan, evidence and review gates](docs/roadmap/ENCRYPTED_BACKUP_PLAN.md)
and [candidate container specification](docs/security/ENCRYPTED_BACKUP_FORMAT.md).
No encrypted backup is implemented; existing export remains plaintext logical
format 4 and restore accepts 1–4. Optional recovery-key planning reflects the
owner's choice. Cryptographic specialist, dependency, parameter and browser
verification gates remain before production approval. Two independent agent
reviews and repair rechecks found no unresolved required documentation findings;
they are not cryptographic certification. The plan explicitly gates coherent
snapshot capture and persistence-owned uncertain-restore recovery for later work.

## Secure cross-device sync investigation (2026-10-02)

Planning/security documentation only: [investigation and evidence](docs/security/SYNC_SECURITY_REVIEW.md)
and [proposed staged plan](docs/roadmap/SECURE_SYNC_PLAN.md). No production sync,
authentication, encryption format, dependency, migration or infrastructure was
implemented. The application remains local-first; implementation requires the
documented decision gates and separate authorization.

> After repository Stage 15, the owner's product roadmap (Stages 13–20) was
> delivered in full. Roadmap stage numbers overlap repository stage numbers,
> so they are always written **roadmap Stage N**; their reports are in
> [`docs/roadmap/`](docs/roadmap/README.md). The repository-stage history
> below is unchanged and still accurate for what it describes, except where a
> roadmap report records a deliberate change (for example, holdings now count
> in a separately named *net worth at market value*; `Ledger.netWorth()` is
> unchanged).

## Roadmap stages delivered

| Roadmap stage | What it added | Report |
|---|---|---|
| 13 Import | OFX/QFX/QIF, CSV dialects, cross-source duplicates, reconciliation, import history | [STAGE13](docs/roadmap/STAGE13_IMPORT_REPORT.md) |
| 14 Reporting | Income, cash flow, category trends, net-worth breakdown, drill-down | [STAGE14](docs/roadmap/STAGE14_REPORTING_REPORT.md) |
| 15 Planning | Exact projection engine, `/plan` scenarios, events, milestones | [STAGE15](docs/roadmap/STAGE15_PLANNING_REPORT.md) |
| 16 Investments | Cost basis, asset classes, flows, gains, market-value net worth; schema v8, backup format 4 | [STAGE16](docs/roadmap/STAGE16_INVESTMENTS_REPORT.md) |
| 17 Dashboard | Overview as the unified dashboard; background refresh across routes | [STAGE17](docs/roadmap/STAGE17_DASHBOARD_REPORT.md) |
| 18 Assistant | On-device assistant with sourced facts; optional consent-gated Claude | [STAGE18](docs/roadmap/STAGE18_ASSISTANT_REPORT.md) |
| 19 UX polish | axe WCAG 2.2 AA gate (0 serious/critical), AA tokens, More menu, theme setting | [STAGE19](docs/roadmap/STAGE19_UX_REPORT.md) |
| 20 Release | Code splitting, CSP and headers, size limits, migration chain, security review | [STAGE20](docs/roadmap/STAGE20_RELEASE_REPORT.md) |

## 1.0 release-candidate verification (verified in production; promoted to 1.0.0)

See [`docs/roadmap/RC1_VERIFICATION_REPORT.md`](docs/roadmap/RC1_VERIFICATION_REPORT.md)
and the completed independent audit in
[`docs/INDEPENDENT_RELEASE_VERIFICATION.md`](docs/INDEPENDENT_RELEASE_VERIFICATION.md).
The release candidate was `1.0.0-rc.1`; it was promoted to `1.0.0` on
2026-09-30 with no code change.

**Independent release audit (completed 2026-09-28, on `d6ece6b`).**

- **Repaired BLOCKER B2:** independent overlapping transactions no longer
  merge.
  - Transaction ownership is now passed as a handle
    (`src/persistence/transaction-ownership.ts`).
  - `Store.transaction(fn)` gives `fn` a `tx` with repositories bound to the
    transaction.
  - Writes inside `fn` must go through `tx`.
- **Repaired REQUIRED:**
  - **B1:** a failed worker open is now a typed error, and the worker is
    terminated.
  - **M1:** the dashboard plan card uses `/plan`'s current-month baseline.
  - **M2:** the assistant's net-worth wording no longer claims a month-end
    date.
- **Rejected:**
  - **M3:** the default `npm test` passes; its earlier failures were the known
    load-sensitive timeouts.
  - **A1:** same-file tuple dedupe is the Stage 6 contract.
- **Gates on the repaired tree:**
  - `npm test`: **115 files / 1,065 tests** pass.
  - E2E: **82/82**.
  - Build and typecheck: pass.
  - `npm audit`: 0.
  - `git diff --check`: clean.
- **Repaired BLOCKER B4 (found 2026-09-30, in the branch audit before the
  merge to `main`):** the transaction editor kept the previous record's values
  when another row was opened without closing it, so saving could overwrite
  the wrong transaction or add a duplicate transfer. The form is now keyed by
  the record (`src/app/transactions/TransactionsPage.tsx`).
- **Gates after B4:** `npm test` **115 files / 1,068 tests**; E2E **82/82**;
  build, typecheck and `git diff --check` pass.
- **Where the repairs are:** branch `rc1-release-verification-repairs`,
  committed (`4de1215` for B2/B1/M1/M2, then the B4 fix), and since merged to
  `main`.
- **Production verified (2026-09-30):** PR #3 merged to `main` as `b2c209c`
  and deployed to `https://personal-finance-app-one-omega.vercel.app`.
  - Homepage and all nine direct deep links: pass.
  - Security and cache headers on `/`, `/sw.js` and a hashed asset: pass.
  - `?seed=` links do not seed, and the persistence harness refuses to run:
    pass.
  - Manifest, service worker and precache: pass.
  - Browser install control, checked by hand in Chrome: pass.
  - Details: section 14 of `docs/INDEPENDENT_RELEASE_VERIFICATION.md`.
- **Still open:** nothing from the release audit. The version is `1.0.0`, tagged
  `v1.0.0`.

- **Repaired BLOCKER:** crafted `?seed=…` and `/src/spike/harness.html?seed=1`
  links could erase the local database on any host. Seeding now runs only on
  loopback hosts (`src/app/store/seed-hosts.ts`).
- **PWA gate passed on a normal (non-incognito) profile**, in headless
  Chromium 141 (r1194). All 3 tests in
  `pwa-offline.spec.ts` pass, including installability with no errors. A full
  offline relaunch of all 10 routes and a user-mediated update were also
  verified. The browser's own install control still needs a manual check
  after deployment.
- **Unresolved:** deploy the repaired commit to Vercel and confirm the headers
  live. The report lists the exact checks.
- Gates on the repaired tree:
  - `npm run typecheck`: pass.
  - `npm test`: **113 files / 1,039 tests** pass.
  - `npm run build`: pass.
  - `npm run test:e2e`: 81 of 82 in Playwright's off-the-record context. The
    one failure is `in-incognito`, which passes on a normal profile.
  - `npm audit`: 0 vulnerabilities.

## Stage 20 verification (at `9ad1d0d`, superseded above)

- `npm run typecheck`: pass.
- `npm test`: **112 files / 1,035 tests** pass.
- `npm run build`: pass; main JS 272 kB (80.6 kB gzip), no chunk-size warning.
- `npm run test:e2e`: **81 of 82** pass under the production CSP. The
  exception is `pwa-offline.spec.ts:50`, whose installability check reports
  `in-incognito` because this sandbox's Chromium profile is incognito. It fails
  identically on the pre-roadmap baseline, after its manifest and precache
  assertions pass. Verify it on a normal profile before release.
- `npm audit`: 0 vulnerabilities.

## Where things live now

- Schema **v8**, backup format **4** (1–3 restore), migrations proved from
  every version (`src/test/persistence/migration-chain.test.ts`).
- Security headers: `src/security/headers.ts` → `vercel.json` and `vite preview`.
- Security and privacy review: [`docs/SECURITY_PRIVACY_REVIEW.md`](docs/SECURITY_PRIVACY_REVIEW.md).
- Test seeds: `?seed=1|history|large|reports|portfolio` (opt-in URL param,
  honoured only on `localhost`, `127.0.0.1` and `[::1]`).
- Storage install guard (build-time, must be re-reviewed on a sqlite-wasm
  upgrade): `src/persistence/browser/sahpool-install-guard.ts`.
- Next candidates: [`docs/NEXT_STAGES_PLAN.md`](docs/NEXT_STAGES_PLAN.md) (top section).

---

# Repository-stage history

## Stage 15 (Investment Holdings and Manual Valuation) Complete

> Stages 0/0.5 (product + architecture), 1A (`Money`), 1B (ledger), 1C (budget
> engine), 1G (SQLite-WASM + OPFS spike), 2 (production Store), 3
> (savings-goals domain + persistence), 4 (design-system foundation + application
> shell), 5 (transaction application UI), 6 (safe CSV import), 7
> (account/category lifecycle and categorization), 8 (monthly budget application
> UI), 9 (savings goals application UI and available-funds planning), 10
> (authoritative financial read models, renderer-neutral visualization and the
> Overview / net-worth journey), Stage 11 local data ownership, Stage 12 ledger
> CSV / spreadsheet export, Stage 13 PWA install / offline productization,
> Stage 14 reports beyond the Overview, and **Stage 15 — investment holdings and
> manual valuation — are complete. See `docs/STAGE15_REPORT.md`.**
> Repository Stage 16 was superseded by the owner's roadmap Stages 13–20 (above).

## What Stage 15 produced

- **Manual investment holdings** on investment accounts (name, optional
  non-unique symbol, exact quantity ≤ 8 dp) and **dated manual prices** (≤ 6 dp,
  one per holding per date; the latest date is current).
- **Exact current valuation:** quantity × latest price in BigInt, rounded half-up
  to the cent once per holding; account and total holdings values are sums of the
  rounded values; unpriced holdings are "Not valued" and excluded (counted).
- **Approved decision B:** holdings value is a separate read model and is **not
  in net worth**. `Ledger.netWorth()`, the net-worth history, telemetry,
  Reports, Budget and Goals availability are unchanged (proved byte-identical
  with and without holdings in tests and in production E2E).
- **Schema v7** (`holdings`, `holding_prices`, integer CHECKs, cascades,
  triggers keeping holdings on investment accounts and locking such an account's
  type/currency) and **backup format 3** (v1/v2 still restore, with empty
  holdings the restore summary names).
- **`/investments`** non-primary route (desktop secondary nav + Overview link;
  primary nav stays at five): totals, per-account ledger balance beside holdings
  value, holdings table, price history panel, two-step delete, archived
  read-only, stacked layout at 390 px.

## Stage 15 verification

Fresh, sequential, after all code and documentation changes:

- `npm run typecheck` → PASS.
- `npm test` → **88 files / 866 tests: 864 passed, 2 failed** — both
  `Test timed out in 5000ms` in the pre-existing flake files `csv-import-ui` and
  `goals-ui` (the baseline shows the same pattern; the verifier reproduced it on
  an extracted `0060c31`). Both files pass 9/9 in isolation;
  `npx vitest run --maxWorkers=6` passes **88 / 866** (supplementary only).
- `npm run build` → PASS.
- `npm run test:e2e` → **48 passed** (Chromium production build, real OPFS;
  Stage 14 baseline 46 + 2 Stage 15; all Stage 13 offline and Stage 14 Reports
  journeys preserved).
- `git diff --check` → PASS.

During closeout one Stage 15 journey test (create → price → edit) also hit the
5000 ms limit under load in one run; it was split into two shorter tests with
every assertion kept (no timeout change), and it did not time out again.
No existing test was weakened, deleted, skipped, relaxed or retimed.

## Independent verification (Stage 15)

A fresh read-only verifier (full diff, all gates re-run, baseline comparison,
~44k-pair rounding oracle, 9 adversarial scratch tests):

```text
VERDICT: BLOCKER=0 REQUIRED=0 FOLLOW-UP=4 | PASS
```

F2 (restore-refresh test), F3 (database currency-lock trigger) and F4
(entry-point coverage) were repaired in scope; F1 (pre-existing jsdom timeouts)
is deferred. Details in `docs/STAGE15_REPORT.md`.

A fresh cycle-2 verifier then re-checked the repairs, the split test (every original assertion retained), the documentation and the test counts:

```text
VERDICT: BLOCKER=0 REQUIRED=0 FOLLOW-UP=0 | PASS
```

## What Stage 14 produced (previous)

- **`/reports`** — a Store-gated, non-primary route (like `/net-worth`) reached
  from the Overview month-flow section and the desktop sidebar's secondary list;
  the primary nav stays at five items. The selected month lives in `?month=` and
  stays in agreement with the URL, so a reload reproduces the report on screen.
- **Spending by category** for the selected month as an accessible table with an
  exact total, an `Uncategorized` bucket, archived categories marked, and net
  refunds shown as `−$x` labelled "Net refund". Every row drills (in page) to the
  exact source transactions and split allocations, whose contributions to net
  spending add up exactly to the row; a link opens the month's cleared expenses
  in `/transactions`.
- **Spending over time** — 12 selectable months ending at the selected month,
  with exact accessible names and an exact data table; no forecasts.
- **Approved semantic (decision A):** reports value categories as **signed net
  spending** (charge +, net refund −) so they reconcile exactly to the month
  total, which equals Overview spending for any net-charge month. Budget keeps its
  per-category magnitude `spent`; the page explains the difference when a net
  refund is present.
- **Architecture:** additive signed accessors in the single `Ledger` fold
  (`categoryNetSpendingForMonth`, `uncategorizedNetSpendingForMonth`), month
  totals from `HistoricalBalances.flow` (the Overview authority), exact-`Money`
  `CategorySeries`/`MonthlySpendingSeries` neutral models, identity table
  mappings, and `barGeometry` as the only new `Money → number` point. No schema,
  migration, backup-format, persistence, dependency or Budget/Ledger semantic
  change. An opt-in `?seed=reports` corpus supports the E2E.

## Stage 14 verification

- `npm run typecheck` → PASS.
- `npm test` → **82 files / 759 tests collected** (Stage 13 baseline 78 / 713;
  +46 tests). See the gate note below.
- `npm run build` → PASS.
- `npm run test:e2e` → **46 passed** (Chromium production build against real OPFS;
  +3 Stage 14 journeys; all Stage 13 PWA/offline journeys preserved).
- `git diff --check` → PASS.

**Gate note.** The pre-existing load-sensitive jsdom timeouts (Stage 13 F1) persist
on this heavily loaded machine: default `npm test` intermittently times out a few
journey tests at 5000 ms in files that do not render Reports, the Overview or the
nav; they pass in isolation, the baseline fails the same way, and
`npx vitest run --maxWorkers=6` passes all 82 files / 759 tests. Timeouts were not
changed. One builder E2E run during the repair loop showed 1 failed / 45 passed
without the failing title captured; it never reproduced in 7 later full runs and
is recorded as unexplained.

No existing test was weakened, deleted, skipped, relaxed or retimed.

## Independent verification (Stage 14)

Cycle 1 (fresh read-only verifier with a 60-seed randomized oracle, a side-by-side
baseline-Ledger comparison and production browser probes): **FAIL — 0 BLOCKER /
1 REQUIRED / 4 FOLLOW-UP**. R1 (the drill panel's reconciliation statement was
false in sign) was repaired; F1 (sidebar link dropped `?month=`), F2 (duplicate
accessible names on label collision) and F3 (export formatting) were reclassified
as in-boundary and repaired with regression coverage. Cycle 2:

```text
PASS WITH FOLLOW-UPS — Stage 14 may close; listed follow-ups remain outside scope.
```

A new minor F5 (collision disambiguation not visible) was repaired. Deferred:
the pre-existing jsdom timeouts, the Budget net-refund display, the absence of a
category filter in the `/transactions` URL contract, and the mobile entry point
being the Overview link. Details in `docs/STAGE14_REPORT.md`.

## What Stage 13 produced (previous)

- **Installable app.** `public/manifest.webmanifest` (`Meridian`, `id`/`start_url`/
  `scope` `/`, `standalone`, spruce/paper colours), 192 and 512 SVG icons (512 also
  `maskable`) and `index.html` manifest/theme/icon links. Chromium reports no
  manifest or installability errors.
- **Build-generated service worker without a new dependency.** A build-only Vite
  plugin (`src/pwa/vite-plugin.ts`) emits `dist/sw.js` from
  `src/pwa/service-worker.template.js` with the exact output list and a
  content-derived `meridian-shell-<hash>` cache. It precaches every hashed
  chunk, the SQLite worker chunks and `sqlite3.wasm`, `index.html`, the developer
  harness HTML, the manifest, `offline.html` and the icons, atomically and
  bypassing the HTTP cache.
- **Offline behaviour.** Navigations (`/` and every BrowserRouter deep link) are
  served cache-first from the versioned shell; the real OPFS Store boots from the
  cached worker/WASM. A navigation miss offline returns the honest `offline.html`
  (shell unavailable, reconnect, OPFS data not implied lost). Mutations,
  cross-origin, unknown paths and `sw.js` are never cached; there is no runtime cache.
- **User-mediated updates.** `updateViaCache: 'none'`; a new worker waits; the
  banner “A new Meridian version is ready.” offers “Reload to update”, which
  activates it and reloads exactly once after `controllerchange`. No automatic
  mid-session reload; old shell caches are removed only by the activated worker.
- **Honest status surface** (`src/app/pwa/*`, mounted once in `AppShell`):
  offline-and-cached, offline-unconfirmed and registration-failure (with retry)
  states. The StoreGate “Your local database could not be opened” error is
  unchanged and is never used for network/PWA states.
- **Boundary.** Cache Storage holds only application-shell resources; SQLite-WASM
  over OPFS remains the sole financial store. No financial data in Cache Storage,
  localStorage or the worker. No Store, persistence, domain, schema, migration,
  backup-format, import or dependency change.
- **Repair during resumption.** The precache install now uses `cache: 'reload'`
  so an unhashed shell file cannot be taken from a stale HTTP cache and mixed
  with a newer build's assets (regression test fails on the original template).

## Stage 13 verification

- `npm run typecheck` → PASS.
- `npm test` → **78 files / 713 tests collected**. See the gate note below.
- `npm run build` → PASS (`dist/sw.js` with 21 precached URLs).
- `npm run test:e2e` → **43 passed** (Chromium production build against real OPFS;
  Stage 12 baseline 40; +3 Stage 13 specs, including the central offline relaunch).
- `git diff --check` → PASS.

**`npm test` gate note.** On this heavily loaded Windows machine the default
parallel run intermittently times out a few jsdom journey tests at Vitest's 5000 ms
default, in files that do not render the PWA surface. The untouched Stage 12
baseline fails the same way on the same machine, and the identical suite passes in
full with `npx vitest run --maxWorkers=6` (78 files / 713 tests). Timeouts were not
changed (that would retime existing tests outside the stage). Deferred as F1 in
`docs/STAGE13_REPORT.md`.

No existing test was weakened, deleted, skipped, relaxed or retimed.

## Independent verification (Stage 13)

A fresh read-only verifier that did not build Stage 13 audited the full diff from
`e1e90d0`, inspected `dist/`, re-ran every gate and probed real Chromium
(atomic-install failure, offline deep links, registration 404 and retry, a real
v2 service-worker update with one user-initiated reload):

```text
PASS WITH FOLLOW-UPS — Stage 13 may close; listed follow-ups remain outside scope.
```

0 BLOCKER / 0 REQUIRED / 5 FOLLOW-UP: load-sensitive jsdom timeouts (pre-existing),
a stale update banner in a second tab (multi-tab is a non-goal), silent first-install
failure while online, cache version excluding template code, and SVG-only icons.
Details in `docs/STAGE13_REPORT.md`.

## What Stage 12 produced (previous)

- **Local CSV export from `/transactions`:** the complete current filtered result
  is downloaded through the existing local Blob/object-URL seam, not sent across
  a network and not persisted. Pagination is deliberately ignored: all matching
  rows export in the ledger query's stable `(date DESC, transaction ID ASC)`
  order, with split children in their stored child-index order.
- **One locked 18-column allocation-row contract:** unsplit transactions,
  transfer legs and opening balances each emit one row; split transactions emit
  child allocation rows only, so spreadsheet sums cannot double-count the parent.
  The exact column names/order, missing-field rules, transfer counterparties,
  status/kind representation and child reconciliation rule live in
  `docs/STAGE12_REPORT.md` and `.hermes/plans/STAGE12_LEDGER_CSV_EXPORT_PLAN.md`.
- **Exact financial representation:** `Amount` is `Money.toDecimalString()`
  signed fixed-two-decimal text, never a float or locale display. Stored `Kind`
  distinguishes income, expense, transfer and opening balance; `Status` preserves
  pending/cleared without changing reporting semantics.
- **Safe, deterministic CSV dialect:** UTF-8 without BOM, LF records, RFC4180
  quoting/doubled quotes, Unicode retention and deterministic UTC-date filenames
  `meridian-ledger-YYYY-MM-DD.csv`. Formula-looking textual cells are apostrophe
  escaped at export only and explicitly flagged; numeric negative amounts stay
  numeric and unescaped.
- **Interaction and boundaries:** accessible keyboard action, status/error/empty
  feedback and compact header wrapping. CSV remains a spreadsheet projection, not
  a Stage 6 re-import promise or a Stage 11 complete JSON backup. No Store write,
  schema/migration/backup-format/dependency/import change or financial semantic
  change occurred.

## Stage 12 verification (all green)

- `npm run typecheck` → PASS.
- `npm test` → **74 files / 685 tests, 0 failures**.
- `npm run build` → PASS.
- `npm run test:e2e` → **40 passed** (Chromium production build against real OPFS).
- `git diff --check` → PASS.

No existing test was weakened, deleted, skipped, relaxed or retimed.

## Independent verification (Stage 12)

A fresh read-only verifier that did not build Stage 12 audited the complete diff
against `bb391c1`, directly inspected the locked plan/serializer/UI/download
seam, tested real Chromium downloads, and byte-checked UTF-8/no-BOM/LF output at
default and 390px viewports:

```text
PASS — no open BLOCKER/REQUIRED findings.
```

It found **0 BLOCKER / 0 REQUIRED / 2 FOLLOW-UP**. The follow-ups are outside
the acceptance boundary: existing compact-viewport coverage already exercises
the new wrapping action but does not name it in a dedicated assertion, and the
synchronous serialize/download handler cannot visibly paint its busy label. Full
detail and evidence are in `docs/STAGE12_REPORT.md`.

## What Stage 11 produced (previous)

- **Complete backup export from `/settings`:** one `store.backup.export()` call
  produces the authoritative format 2 payload, downloaded as
  `meridian-backup-YYYY-MM-DD.json` (the filename is derived from the same
  `created` timestamp embedded in the payload). No second serializer, no
  reformatting, no re-computation, no network — the download boundary is a local
  `Blob` + object URL.
- **A `Your data` section inside the existing `/settings` route**, built from the
  existing design-system primitives. No new primary-navigation destination.
- **Validated restore with an explicit destructive confirmation:**
  file → read → `JSON.parse` → **`store.backup.validate` before any write** →
  a summary of every collection the payload carries → a warning that the
  **entire dataset** is replaced (not only overlapping records) naming any
  collection the payload does not carry as becoming **empty** → a recommended
  but never required **Export current data first** → exact typed confirmation
  (`REPLACE`) → atomic REPLACE restore → **application-wide invalidation** →
  success/failure state. A malformed, unsupported or unreadable payload writes
  nothing; there is no merge restore.
- **Legacy format 1 semantics are explicit:** a v1 backup restores with the
  newer collections empty, and the confirmation says so. Legacy payloads are
  never silently reinterpreted.
- **Post-restore invalidation (acceptance requirement):** restore replaces the
  live database behind every mounted surface, and the app deliberately has no
  app-wide cache, so a single integer revision (`DataRevisionProvider`) is bumped
  by the restore command and included in the load-effect dependencies of every
  fact-reading surface: `OverviewProvider` (Overview page **and** the shell
  telemetry rail), the transactions ledger, the budget page, the goals page and
  the settings lists. Ordinary writes keep their own single reload-after-write
  path; the mechanism is the narrowest reliable one, not a new global state
  architecture.
- **Storage durability UX:** one `store.status()` read for this screen surfaces
  the backend, the durability classification, whether persistent storage is
  granted, quota/usage where the browser reports it, and the best-effort
  private-mode signal. `unknown`/`null` are presented neutrally — never as
  durable and never as a failure — and the app never invents a number.
- **Explicit, user-initiated persistence request:** `Request durable storage`
  calls `store.requestPersistentStorage()` only on user action (never on load)
  and reports the real outcome (granted / denied / API unavailable / failed).
- **Non-destructive integrity check:** `store.integrity()` on demand, with an
  understandable clean state and, on problems, guidance toward the
  backup/restore workflow that does not claim restore is guaranteed to repair
  every storage problem.
- **Accessibility and responsive behavior:** real labels, `role="alert"` errors,
  `role="status"` results, `aria-busy` for reading/restoring/checking/loading,
  focus moved to the failure summary when an error appears, a keyboard-completable
  export→restore→confirm journey, no colour-only signalling of the destructive
  action, and a single-DOM compact layout with no horizontal overflow at 390px
  (proved in production).
- **Persistence and boundaries:** no schema change, no migration, no
  backup-format change, no new dependency, and no financial arithmetic in the new
  modules. Nothing derived is persisted.

## Stage 11 verification (all green)

- `npm run typecheck` → PASS.
- `npm test` → **72 files / 675 tests, 0 failures** (Stage 10 baseline 68 / 617;
  +58 tests across 4 new files).
- `npm run build` → PASS.
- `npm run test:e2e` → **39 passed** (Chromium, production build against the real
  OPFS path; Stage 10 baseline 35; +4 Stage 11 journeys).
- `git diff --check` → PASS.

No existing test was weakened, deleted, retimed, relaxed or skipped. One
pre-existing E2E spec was **adapted without relaxing it**: `e2e/stage7.spec.ts`
used an unqualified `getByRole('table')` that the newly-added durability table
made ambiguous; it is now scoped to the named rule-impact table with the same
asserted text.

## Independent verification (Stage 11)

A fresh auditor that built none of this stage read the entire diff, traced every
fact-reading surface, ran all gates itself and ran the production E2E twice
(39/39 both times, no flakes):

```text
VERDICT: BLOCKER=0 REQUIRED=0 FOLLOW-UP=2 | PASS
```

Both FOLLOW-UP items were repaired rather than deferred, the full gate chain was
re-run, and a **second fresh agent re-verified the whole stage diff**:

- **F1 — focus was not moved to the error summary on failure** (§7.9). Repaired
  with an `ErrorFocus` wrapper around the export-failure, restore-failure/invalid
  and storage-status-error surfaces, plus two component tests proving focus lands
  on the summary.
- **F2 — indentation damage in `src/app/transactions/useTransactions.ts`**
  introduced while adding the revision dependency (whitespace only, no behaviour
  change). Repaired by rewriting the file; the introduced change is exactly the
  intended `[store, revision]` load dependency.

```text
VERDICT: BLOCKER=0 REQUIRED=0 FOLLOW-UP=0 | PASS — Stage 11 satisfies the approved acceptance boundary.
```

Remaining limitations are recorded in `docs/STAGE11_REPORT.md`; none is an open
finding against the approved boundary. Two are worth knowing: legacy v1 restore
empties newer collections **by design**, and `validateBackup` does not require a
categorization-provenance `transactionId` to exist in the payload (such a payload
is rejected at write time by the real foreign key, inside the atomic transaction,
leaving the store unchanged) — a pre-existing validator strictness gap outside
Stage 11 scope.

## What Stage 10 produced

- **Overview replaces the `/` placeholder:** `/` renders the production
  Store-gated Overview (net-worth headline and history, account balances,
  current-month income/spending/ordinary net flow, budget pulse,
  goal/availability pulse, recent transactions). `/plan` remains the reserved
  post-MVP placeholder, and `/net-worth` is a stable **non-primary** deep link
  that continues the same read model for the historical journey.
- **One fact snapshot per load:** `loadOverview` reads the six repositories in a
  single `Promise.all`, builds one validated `Ledger` and one `Budget`, and
  composes goals from the same snapshot. Repository call counts are asserted;
  the Store is never re-read for one Overview render.
- **Current net worth reproduces `Ledger.netWorth()` exactly:** the cleared
  signed balances of every account in the validated Ledger — all six types
  **including archived accounts**. No assets-only filter, no account-type sign
  inversion, no debt normalisation.
- **Current and cleared balances are never conflated:** current includes pending
  and is labelled as such; cleared is authoritative for reporting. Pending can
  never move net worth, income, spending or any reporting value.
- **Historical/as-of net worth is deterministic and timezone-free:** one bounded
  fold (`HistoricalBalances`) over cleared facts sorted by `(date, id)`, with
  per-account cumulative arrays and income/expense prefix arrays queried by
  binary search. Inclusive end-of-day `CalendarDate` boundaries; pending
  excluded; opening balances counted in balances/net worth but never income;
  split parents moving balance once; cross-date transfer legs respected at each
  leg's own recorded date; requested periods generated independently of fact
  presence so empty/sparse months stay honest. `asOf(≥ all facts).netWorth` is
  asserted equal to `Ledger.netWorth()` and every per-account value equal to
  `ledger.clearedBalance(id)` — the fold provably cannot drift from the
  authority.
- **Monthly flow uses authoritative kind/status semantics:** income is the signed
  sum of cleared `kind='income'` (mirroring `Ledger.ordinaryIncome()`); spending
  is net-then-magnitude of the signed expense sum (mirroring
  `Ledger.ordinarySpending()`, preserving refunds and opposite-signed rows);
  ordinary net = income + signed expense. Transfers and opening balances are
  excluded. Sign never determines classification.
- **Budget pulse** is `Budget.monthResults(selectedMonth)` unchanged with signed
  `remaining` (overspending stays negative, never clamped) and an overspent
  count; it links to `/budget` at the selected month.
- **Stage 9 availability is preserved verbatim**, now single-sourced in
  `src/app/goals/availability.ts`: `liquidCleared − budgetRemaining −
  allocatedToGoals`, with **only** `availableCapacity = max(value, 0)` clamped.
  The signed `availableToBudget` remains authoritative and visible.
  `GoalsModel`/`loadGoals` stay shape- and behaviour-compatible and every
  existing goals test passes untouched. Net worth remains a **separately named
  rule** from Stage 9 available funds; neither redefines the other.
- **Visualization architecture and the Money precision boundary:** exact
  `Money`/BigInt is carried through the neutral models; `lineChartGeometry` is
  the only place a `Money` becomes a finite `number`, and only for SVG
  coordinates. The viz layer performs **no money arithmetic** — the Change
  column is an application-supplied `change` value mapped verbatim. Explicit
  zero baseline, negative values preserved and rendered below it, custom SVG
  only (no chart library, no canvas).
- **Accessibility:** every chart has an exact accessible table equivalent whose
  numeric cells carry both the formatted text and the exact `Money`; the SVG is
  `role="img"` with `aria-describedby` to that table plus a visually-hidden
  exact summary; point selection is keyboard-complete
  (`ArrowLeft`/`ArrowRight`/`Home`/`End` with `aria-activedescendant` /
  `aria-selected`) and never hover-dependent; sign glyph and marker pattern
  accompany colour; empty/sparse series state honestly instead of drawing a fake
  flat line; the one-DOM compact layout has no horizontal overflow at 360/390px.
- **Drill-through uses one locked URL contract:** all links are built in
  `src/app/overview/links.ts` over the existing `accountId`/`kinds`/`status`/
  `from`/`to`/`search`/`page` params; the transactions route initialises from
  them and never writes them back, so behaviour with no params is unchanged.
  Income/spending drills carry `kinds` + `status=cleared` + the month's exact
  dates; budget/goal pulses retain the selected month; a net-worth point opens
  per-account `opening`/`closing`/`delta` rows (archived included and marked)
  and per-account filtered transactions.
- **Telemetry rail shares the one Overview model** through `OverviewProvider`,
  so the rail and the page can never disagree; it degrades to clearly-labelled
  placeholders while the Store boots.
- **Persistence and boundaries:** no derived balance, history or chart value is
  persisted. No schema or migration change, and no new dependency.

## Stage 10 verification (all green)

- `npm run typecheck` → PASS.
- `npm test` → **68 files / 617 tests, 0 failures** (Stage 9 baseline 56 / 527).
- `npm run build` → PASS.
- `npm run test:e2e` → **35 tests passing** (Chromium, production build against
  the real OPFS path; Stage 9 baseline 25).
- `git diff --check` → PASS.

No existing test was weakened, deleted, retimed, relaxed or skipped — the
tracked-test diff is empty, because every Stage 10 test is new.

Measured performance (observational only, **not** a gate, and **not** the ~200 ms
product target): 10,059-transaction deterministic corpus, 9 timed runs after a
warm-up, Node-WASM in-memory SQLite — Store batch insert 276.6 ms median,
full six-repository fact load **89.7 ms**, `Ledger.from` 2.5 ms,
`HistoricalBalances.from` 3.6 ms, 24-point series 0.2 ms, **`loadOverview`
end-to-end 101.7 ms median / 108.4 ms p95**, budget and goal composition 0.1 ms
each, drill query 1.0 ms. The browser large-corpus smoke reported boot + seed +
render to headline at 1455–2032 ms. No millisecond threshold was invented or
committed; the ~200 ms statement remains an unproven hypothesis.

## Independent verification (Stage 10)

Two fresh read-only audits ran against the approved plan — a financial-semantics
audit (**0 BLOCKER / 3 REQUIRED / 2 FOLLOW-UP**) and a UI/accessibility/E2E
audit (**0 BLOCKER / 0 REQUIRED / 7 FOLLOW-UP**). All three REQUIRED findings
were repaired and re-verified `REPAIRED-CORRECT` by a third fresh agent, leaving
**0 BLOCKER / 0 REQUIRED**:

- **R1 — the viz layer recalculated authoritative money** (`netWorthTable`
  derived Change with `Money.minus`). Repaired by making `change` a required
  application-supplied `Money` on every series point, populated from the new
  exact `HistoricalBalances.netWorthBefore(date)`; `NetWorthPoint.delta` is now
  `point.change`, so one rule feeds both surfaces. Regression: an
  object-identity pass-through test that fails on the old implementation.
- **R2 — the Overview production boot-failure journey was missing** (plan §11
  item 9). Repaired with a Chromium journey on `/?forceBootFailure=1` asserting
  the explicit failure surface, a retry action and that nothing financial
  renders (E2E 34 → 35).
- **R3 — the transaction set was folded twice per Overview load**
  (`Ledger.from` plus `HistoricalBalances.from` re-running `Ledger.from`).
  Repaired with `HistoricalBalances.fromValidated(...)`, used by both
  application load paths, so one validated ledger is folded once. Validation was
  not weakened (`Ledger`'s constructor is private and `fromValidated` is only
  reachable through a `Ledger.from`-built ledger); results were re-verified
  byte-identical at nine probe dates.

The re-verification's only FOLLOW-UP was a header comment in
`src/viz/selectors.ts` that the R1 repair had made false; it was corrected as
part of that repair (comment only).

A further fresh **read-only closeout verification** then checked the complete
implementation and this documentation independently, re-ran every gate and
reproduced the counts exactly, and returned:

```text
VERDICT: BLOCKER=0 REQUIRED=0 FOLLOW-UP=1 | PASS — Stage 10 satisfies the approved acceptance boundary.
```

Its one FOLLOW-UP was a documentation inaccuracy in `docs/STAGE10_REPORT.md`
(a stale-async test's location described wrongly); the wording was corrected,
along with a mismatch between the `MonthlyFlowPeriod.income` comment in
`src/viz/models.ts` ("non-negative magnitude") and the **signed** value the
application actually supplies (comment only, no behaviour change). Both repairs
are documentation/comment-only and the full gate chain was re-run afterwards.

Remaining FOLLOW-UP items are recorded in `docs/STAGE10_REPORT.md` and are all
outside the Stage 10 acceptance boundary — including the two that would require
an explicit scope decision the stage forbids (`/net-worth` issuing its own
snapshot rather than an app-wide cache, and the date-scoped-not-unique drill
that would need a transaction-id URL contract).

## What Stage 9 produced (previous)

- **Production savings-goals page at `/goals`:** goals can be created, edited,
  deleted, and displayed with target, target month, account/category planning
  metadata, progress, remaining, overfunded amount, and completion state.
- **Signed contribution workflow:** contributions can be added, edited, and
  deleted with canonical dates and exact signed amounts. Contribution history is
  visible per goal. Positive contributions reserve funds; negative contributions
  release funds. Saved amounts are never capped at the target, and completed or
  overfunded goals remain allocated until authoritative goal/contribution state
  changes.
- **Authoritative available-funds composition:** the application query layer
  computes exactly `L - B_remaining(m) - G`, where `L` is cleared balances from
  non-archived checking, savings, and cash accounts; `B_remaining(m)` is the
  signed sum of selected-month `Budget.monthResults(m)[].remaining`; and `G`
  is the signed sum of `calculateGoals(...).progress.saved` across all goals.
  Pending, investment, credit, liability, and archived accounts are excluded.
  The signed `availableToBudget` value remains visible; separate
  `availableCapacity = max(availableToBudget, 0)` is used only for non-negative
  allocation/deadline guidance.
- **Auditability and honest limitations:** the query model exposes cleared
  liquid funds, signed budget remaining, signed goal allocations, signed
  availability, and capacity. Goal contributions are not inferred to overlap
  with budget assignments because the existing model has no provenance link;
  both remain explicit reservations. Negative availability is explained in the
  UI rather than clamped or hidden.
- **Deadline guidance:** target-month goals expose required monthly funding,
  capacity-limited guidance, and an impossible-deadline warning when the
  remaining target cannot be met under the signed planning result. Completed and
  overdue goals do not produce misleading deadline warnings.
- **States, accessibility, and responsive behavior:** loading, load-error,
  write-error, empty, signed-negative-availability, labelled month controls,
  semantic alerts/statuses, and compact responsive layouts are covered in the
  component tests and styles. Goal arithmetic remains in the application/query
  layer, never in React components or `src/domain/goals`.
- **Persistence and production wiring:** the existing Stage 3 goals and
  contributions schema/repositories are reused without a schema migration.
  `/goals` is wired through the production Store gate. The production Chromium
  journey creates a goal, records a contribution, verifies signed availability,
  navigates without the seed URL, and confirms persisted history.

## Stage 9 verification (previous)

- `npm run typecheck` → PASS.
- `npm test` → **56 files / 527 tests, 0 failures**.
- `npm run build` → PASS (production build succeeds).
- `npm run test:e2e` → **25 tests passing** (Chromium), including 2 Stage 9
  savings-goal journeys.
- `git diff --check` → PASS.

The Stage 9 requirements audit found 0 unresolved BLOCKER or REQUIRED findings.
The two initial E2E numeric failures were repaired by aligning the assertions
with signed overspending in the selected month's `remaining` value: the seeded
month's unassigned `$150` expense makes budget remaining `-$150`, producing
`+$4,750.00` after a `$250` contribution and `-$1,000.00` after a `$6,000`
contribution. (At Stage 9 close, no Stage 10 work had begun; Stage 10 is now
complete — see above.)

## What Stage 8 produced


- **Month-addressable budget page at `/budget`:** a header month label with
  Previous / Next / "This month" navigation and a dense envelope table — one row
  per category with Category, Assignment (inline editor), Carry in, Spent
  (drill-through button), Remaining, and an explicit Status badge (`no
  assignment`, `overspent`, `exhausted`, `carried deficit`, `no spending`,
  `available`). Status is labelled, never colour alone.
- **Authoritative composition:** every envelope number is derived by the pure
  Stage 1C `Budget` engine over Store facts (`loadBudgetMonth` reads ledger +
  assignments + categories, `Ledger.from` + `Budget.from`, single reload path).
  React never computes a budget amount. `spent` is the ledger fold's cleared
  expense contribution by kind/date/category; income, transfers, and pending
  rows never enter the equation. Each month's `spent` reconciles exactly to the
  drill-through below.
- **Assignment editing (single-statement atomic):** `saveAssignment` validates
  (`createBudgetAssignment` + `assertRolloverPolicy`, non-negative amount) and
  `upsert`s on the natural `(categoryId, month)` key; `resetAssignment` deletes
  the row. An invalid value surfaces an inline field error; a failed write
  surfaces a per-row alert. Rollover policy is stored on each monthly assignment
  and edited inline (No rollover / Surplus only / Full).
- **Domain-defined rollover:** carry-in into a month is always
  `rolloverCarry(policyOf(prev), remaining(prev))` — a prior surplus carries
  according to the prior month's effective policy, a deficit guides `full` /
  `none`, and the earliest known month carries zero (history is never invented).
  Verified at the component boundary (surplus carries into the selected month)
  and throughout the existing budget-calc / rollover-policy / ledger-integration
  domain tests.
- **Transaction drill-through / auditability:** clicking a month's Spent value
  opens an audit panel listing every transaction that produced it (date, memo,
  exact **signed** contribution), reusing the ledger's exact classification rule
  (split children contribute their own amount; un-split expenses their parent
  amount; only that calendar month; cleared expenses only). The magnitude of the
  panel's signed contributions reconciles to the row's `spent` — including when
  a category-month mixes a refund and a charge (a net-then-magnitude rule
  matching `Ledger.categorySpendingByMonth`).
- **States and accessibility:** loading skeleton (`aria-busy`), an honest empty
  state, an explicit error note on load failure, a real button for drill-through
  (keyboard-reachable), labelled fields, labelled month controls, and Enter-to-save
  on the assignment editor. Below 1024px the table reflows to stacked records in
  a single DOM (no horizontal page overflow at 360px, verified in production).
  Rows are only ever rendered for the month actually selected: while a newly-
  chosen month's reload is in flight (or the first load is pending) the page
  stays on the loading skeleton instead of showing the previous month's rows
  under the new month's heading (a stale-month render gate).
- **Coverage:** application/unit (`budget-query`, `budget-commands`,
  `budget-spending-query`), Store integration (`budget-assignments`), component
  (`budget-ui`: 11 tests incl. rollover carry, overspent labelling, assignment
  save/clear, month navigation, drill, plus loading / stale-month / load-error
  state coverage), and six production Chromium E2E journeys in
  `e2e/budget.spec.ts` (column-model and compact semantic-cell placement
  integrity, authoritative spent, assignment
  persistence over a page reload, drill-through, compact-viewport no-overflow,
  keyboard commit). The `/budget` placeholder assertion in `e2e/shell.spec.ts`
  was updated to the real page.

## Stage 8 verification (all green)

- `npm run typecheck` → PASS.
- `npm test` → **53 files / 513 tests, 0 failures** (508 committed Stage 8 + 3
  state-branch repair tests + 2 drill mixed-sign regression tests).
- `npm run build` → PASS (production build succeeds).
- `npm run test:e2e` → **23 tests passing** (Chromium): the 17 Stage 7 suite plus
  6 Stage 8 budget journeys (incl. the responsive column-model integrity test).
- `git diff --check` → PASS.

All gates above were re-run **after** the independent-verification repairs and
the responsive semantic-cell mapping reconciliation landed; the recorded counts
are from that post-repair run.

## Independent verification (Stage 8)

An independent verifier (separate from the builder) reviewed the Stage 8 commit
`05637335587402964` per `docs/VERIFICATION_PROTOCOL.md` (against a clean detached
worktree of the commit; it measured 53 files / 508 tests and 22 E2E on that
committed state). Its verdict was **`FAIL — REQUIRED findings remain`** with a
single REQUIRED: **drill-through mixed-sign reconciliation** (the drill summed
per-transaction magnitudes while `spent` is net-then-magnitude, so a
category-month mixing a refund or opposite-sign split child with a charge
over-stated the panel total). That finding was adjudicated valid
(`ledger.ts:377-385,423-429` vs the old drill), repaired in `spending-query.ts`
(signed contributions, magnitude-of-sum reconciliation, sign-aware display), and
re-verified green with two adversarial regression tests. Builder-side findings
are 0 BLOCKER / 0 REQUIRED / 6 FOLLOW-UP (deferred, not repaired). A later
documentation REQUIRED for stale pre-repair wording in `docs/STAGE8_REPORT.md`
was fixed without production changes. A fresh narrow independent re-verification
confirmed both documents agree and returned **`PASS — Stage 8 satisfies the
approved acceptance boundary.`** The Stage 8 repairs are included in the
committed Stage 8 baseline.

## What Stage 7 produced (previous)

- **Account lifecycle:** accounts can be created, edited, archived, restored,
  and displayed with archive state. Archived accounts remain available for
  history but are excluded from new transaction selectors; Store repositories
  reject new transactions against archived accounts.
- **Categorization:** categories and manual transaction categorization are
  persisted through Store commands. Manual replacement and uncategorization
  clear stale rule provenance.
- **Rules:** rules can be created, edited, enabled/disabled, and reordered.
  Order is persisted and deterministic; enabled rules alone participate in
  application, with atomic Store transaction boundaries.
- **Inspectable preview:** Settings lists each affected transaction with date,
  memo, old category, new category, and matching rule before application.
  Preview is pure and non-mutating.
- **Persistence and backup:** Stage 7 categories, rules, priority/state,
  account archive state, categorized transactions, provenance, and split
  category state round-trip through the existing backup format and validation.
- **Coverage:** Settings component tests cover lifecycle, rule management,
  preview, and application; production Chromium E2E covers the complete
  account/rule/preview/apply/reload journey.

## Stage 7 verification (green)

- `npm run typecheck` → PASS.
- `npm test` → **48 files / 487 tests, 0 failures**.
- `npm run build` → PASS.
- `npm run test:e2e` → **17 tests passing** (Chromium).
- `git diff --check` → PASS.

Independent final audit found no unresolved Stage 7 REQUIRED/BLOCKER findings.

## Key decisions (Stage 6, retained)

1. **A narrow, documented CSV dialect beats convenience** (one delimiter, one
   encoding, LF or CRLF, explicit date formats); anything else is an actionable
   rejection rather than a guess.
2. **Sign never determines classification on its own** — the user states amount
   orientation once; the importer writes explicit income/expense kinds.
3. **Dedupe identity is adapter + account scoped** — external id when present,
   else the normalized (date, amount, status, memo) tuple.
4. **Provenance is a first-class table** (`import_batches` / `import_rows`).
5. **Undo scope is the batch, decided by ownership.**
6. **Backup format is versioned honestly** — import provenance is v2; v1 keeps
   restoring.

## Files (important)

```text
src/app/budget/{query,commands,spending-query,useBudget,BudgetRoute,BudgetPage,month-label}.ts(x)
src/app/budget/BudgetPage.css
src/app/App.tsx                                        # /budget now renders BudgetRoute
src/test/app/budget-query.test.ts                      # exact carry/available/spent/remaining, missing month, repeat query
src/test/app/budget-commands.test.ts                   # save/reset, negative/currency rejection
src/test/app/budget-spending-query.test.ts             # drill classification incl. splits + exclusions
src/test/store/budget-assignments.test.ts              # persistence, rollover config, archived category, atomicity
src/test/app/budget-ui.test.tsx                        # budget screen component tests
e2e/budget.spec.ts                                     # production budget journeys (6)
e2e/shell.spec.ts                                      # /budget placeholder → real page
src/domain/budget/{budget,rollover-policy,assignment,month,errors}.ts  # reused Stage 1C engine (unchanged)
```

## Known / deferred limitations (Stage 8)

- The browser suite runs Playwright Chromium only; mobile coverage is a compact
  viewport, not a real-device browser project (pre-existing).
- The `?seed=1` and `?forceBootFailure=1` test URL switches remain in the
  production bundle (pre-existing).
- The budget page's **default** visible month is the caller's local current month
  (`currentMonthKey`, used only to pick the initial view); every budget
  calculation and month derivation remains timezone-free and deterministic.
- No budget performance threshold is defined; a large ledger is not benchmarked
  in this stage (pre-existing style for all screens).
- Import streaming, delete-confirmation UX, and `npm audit` remain deferred from
  earlier stages.

## Known / deferred limitations (Stage 9)

- Goal contributions and budget assignments have no shared provenance link, so
  the application intentionally keeps both as explicit reservations and does not
  infer, prohibit, or deduplicate overlap.
- The browser suite runs Playwright Chromium only; compact viewport coverage is
  not a real-device browser project (pre-existing).
- The `?seed=1` and `?forceBootFailure=1` test URL switches remain in the
  production bundle for browser verification (pre-existing).
- No performance threshold is defined for a large ledger, and import streaming,
  delete-confirmation UX, and `npm audit` remain deferred from earlier stages.

## Known / deferred limitations (Stage 10)

- The ~200 ms product performance statement is **unproven**. Stage 10 measured a
  Node-WASM `loadOverview` end-to-end median of 101.7 ms at 10,059 transactions,
  and a production-browser large-corpus smoke of 1455–2032 ms to headline. No
  millisecond threshold was committed.
- `/net-worth` issues its own fact snapshot rather than sharing one app-wide
  Overview load. Rule-identical and correct, but a second read (closing it would
  require an app-wide cache, which is out of scope).
- The recent-transaction drill filters account + status + a single day, which
  contains but does not uniquely identify the source row; the account drill has
  no date scope. A transaction-id URL contract is out of scope.
- `lineChartGeometry` has no explicit `Number.isFinite` guard; the case is
  unreachable in practice and no displayed value derives from the geometry
  numbers.
- No page-level jsdom test for the Net Worth stale-async guard (covered by the
  preserved audit test) and no page-level jsdom compact-overflow test (browser
  E2E covers overflow). No reconciliation test between a date-filtered drill
  period total and the historical fold.
- The "accounts exist but zero transactions" Overview state is honest (`$0.00`
  plus the chart's own empty message and "No transactions yet") but has no
  dedicated sparse note or test.
- The browser suite runs Playwright Chromium only; mobile coverage is a compact
  viewport, not a real-device browser project (pre-existing).
- The `?seed=1`, `?seed=large` and `?forceBootFailure=1` test URL switches remain
  in the production bundle for browser verification (pre-existing pattern).
- Pre-existing and untouched: unconditional `aria-current="page"` on every
  `NavLink`, the cosmetic `INEFFECTIVE_DYNAMIC_IMPORT` build warning, import
  streaming, delete-confirmation UX, and `npm audit`.
- `README.md` still claims "Current stage: 0.5" and `docs/NEXT_STAGES_PLAN.md`
  retains historical Stage 5 framing; both predate Stage 10 and were deliberately
  left historical.
- Full list, with each item re-checked against the implementation at closeout:
  `docs/STAGE10_REPORT.md`.

## Next recommended task

No next-stage implementation has begun. **Stage 16 has not begun.** Stage 15 is
the completed baseline. Stage 16 (accessibility and browser hardening) requires
separate explicit authorization and a fresh baseline verification.
