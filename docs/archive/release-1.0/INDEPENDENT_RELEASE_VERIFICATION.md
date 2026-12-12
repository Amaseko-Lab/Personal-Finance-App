# Independent release verification — 1.0.0-rc.1

**Status: complete for the local release candidate. Verdict and remaining
limits are at the end.** Live deployment has **not** been verified (see
"Not verified").

| | |
|---|---|
| Audited baseline | `d6ece6b8929f02fea0b61b2b70fd3bffa5726c55` (`main` = `origin/main`), version `1.0.0-rc.1` |
| Audit started | 2026-09-24, at `9ad1d0d` and then the refreshed candidate; interrupted by an account usage limit |
| Audit resumed and completed | 2026-09-28, on `d6ece6b` |
| Version | unchanged, `1.0.0-rc.1` |

This file was the interrupted handoff record. It is now the completed record.
Sections 1–2 keep the original provisional state; sections 3 onward are the
resumed work. The unmerged remote branch `origin/rc1-defect-repair` holds an
earlier, never-verified repair attempt. It was used only as prior art
(reproduction ideas). Nothing was merged from it. Its M1 approach (a new
`/plan?month=` contract), broad M2 relabelling and `vitest.config.ts`
serialization were not adopted.

## 1. Original run (2026-09-24), as recorded then

| Check | Observed result |
|---|---|
| `npm run typecheck` | PASS |
| `npm test` | FAIL: 112 files, 1,035 tests; 1,031 passed, four five-second UI timeouts (csv-import-ui ×1, goals-ui ×1, plan-ui ×2) |
| `npm run build` | PASS |
| `npm run test:e2e` | PASS, 82 |
| `npm audit` | 0 vulnerabilities |
| Persistent normal Chromium profile | PASS: offline reopen with the same profile; schema 8, `opfs-sahpool`, exact net worth preserved |
| Live deployed headers / deep links | NOT VERIFIED |

Reviewer status then: the mechanical/release-consistency audit completed with
BLOCKER 0 / REQUIRED 0 / FOLLOW-UP 0. The financial and platform audits and
the M1 escalation were interrupted before reporting (unknown, not zero).

## 2. Original provisional findings (not accepted at the time)

| ID | Proposed | Area | Provisional finding |
|---|---|---|---|
| M1 | REQUIRED | Dashboard → Plan | Opening a saved plan from a past dashboard month changes the projection |
| M2 | REQUIRED | Assistant | All-dates net worth described as month-end net worth |
| M3 | REQUIRED | Release gate | Default `npm test` failed on UI timeouts |
| B1 | REQUIRED | Worker start-up | Failed `open` dereferenced as success; worker not closed |
| B2 | pending | Transactions | Independent overlapping transactions treated as nested |
| B3 | REQUIRED → rejected | Backup | Future `schemaVersion` rejection (withdrawn; format version is the gate) |
| A1 | REQUIRED | Import | Same-file identical no-ID rows deduplicated without override |

## 3. Resumed independent review (2026-09-28)

Two fresh read-only reviewers, each on one area, made no file changes and ran
no tests. The builder did all reproduction, adjudication and repair.

| Reviewer | Scope | Reported |
|---|---|---|
| Financial / data integrity | M1, M2, A1, sweep of roadmap Stages 13–18 | BLOCKER 0 / REQUIRED 1 (M1) / FOLLOW-UP 2 (M2, A1). No other defect with evidence |
| Persistence / platform / security | B1, B2, seed gate, CSP/headers, backup validation | BLOCKER 0 / REQUIRED 2 (B1, B2) / FOLLOW-UP 1 (no `worker.onerror`). Seed gate, headers and backup validation clean |
| Mechanical / release consistency | (completed 2026-09-24) | 0 / 0 / 0 |

Where the builder's adjudication differs from a reviewer, the table below
says so.

## 4. Adjudication

Executable reproductions were run on `d6ece6b` before any repair (throwaway
scripts, since deleted).

| ID | Final severity | Accepted | Evidence | Reasoning | Action |
|---|---|---|---|---|---|
| B2 | **BLOCKER** | Yes | Through the public Store API on **both** production adapters (oo1 and the worker client over an in-process `db.worker.js` stand-in): an independent `accounts.create` that **resolved** during another transaction was erased by that transaction's rollback (persisted `[]`); a transaction that **rejected** had its writes committed by an overlapping COMMIT (persisted `a1,b1,b2`) | Violates `SqliteConnection.transaction`/`Store.transaction` ("a single database transaction", "atomic multi-record writes") and the production persistence contract that multi-row writes commit all or none. Reachable when a user write overlaps a long root (import commit, rule application, restore). Reviewer rated REQUIRED pending an unforced UI flow; the builder rates it BLOCKER because the protocol defines lost/corrupted persisted data as BLOCKER and both variants were executed | Repaired |
| B1 | REQUIRED | Yes | Fake worker answering `open` with `{ok:false, code:'WORKER_UNSUPPORTED_ENVIRONMENT'}`: `ready()` and `createBrowserStore()` rejected with `TypeError: Cannot read properties of undefined (reading 'backend')`; worker `terminated=false` | The real worker reports OPFS unavailability only this way, so the factory's documented `DatabaseOpenError` path was unreachable and every "Try again" left a worker behind (also on migration failure) | Repaired |
| M1 | REQUIRED | Yes | Memory Store + `seedPortfolio` + one saved scenario: dashboard at 2026-08 shows 2056-08 **$4,043,345.67**; `/plan` for the same scenario shows 2056-09 **$4,043,219.60**. The only prior test compared matching months directly | Roadmap Stage 17: the card is "projected by the same engine and baseline as `/plan`". `/plan` has no month contract; it always uses the current month, and its baseline balances are all-dates. Fix follows reviewer option (b): the card uses `/plan`'s month. Adding `/plan?month=` would create a new contract and spread a hybrid baseline | Repaired |
| M2 | REQUIRED (narrow) | Yes | Production-shaped: current month Sep 2026 plus a cleared transaction dated 2026-10-05. Assistant: "Your net worth is **$68,700.00** … as of the end of Sep 2026"; the Sep month-end history point is **$70,700.00** | The Assistant (roadmap Stage 18, in this release) states a false temporal fact. The form defaults to cleared and allows future dates. Reviewer rated FOLLOW-UP (current month only); builder keeps REQUIRED because the false statement is reachable in production and the fix is wording only. Source stays `Ledger.netWorth()` (no second derivation) | Repaired (wording) |
| M3 | — | **Rejected** as a defect | On unmodified `d6ece6b` the default `npm test` passed **5 of 5** runs (113 files / 1,039 tests each). Slowest jsdom UI test under default parallelism: 2.47 s (goals-ui), then plan-ui 2.09 s and csv-import-ui 2.06 s, against the 5 s limit | The 2026-09-24 failures happened while several agents loaded the machine; this is the pre-existing load-sensitive jsdom flake recorded as F1 since repository Stage 13. No timeout, worker count or test was changed | None (FOLLOW-UP F1 stays) |
| A1 | — | **Rejected** as a defect | `src/import/types.ts` tuple identity; CSV/QIF same-file handling; tests `csv-import`, `qif-import`, `csv-import-ui` | `docs/archive/stages/STAGE6_REPORT.md`: "First same-file occurrence wins", duplicates visibly excluded and not force-includable; roadmap Stage 13 keeps the defaults byte-identical and scopes "Import anyway" to cross-source possible duplicates. The behaviour is the approved contract, visible and exportable, not silent loss | None; recorded as a known limitation |
| B3 | — | Rejected (2026-09-24) | — | Backup format version is the compatibility gate | None |

**Final counts:** BLOCKER 1 (B2) · REQUIRED 3 (B1, M1, M2) · all repaired.
Rejected: M3, A1, B3.

## 5. Repairs

No schema (v8), backup-format (4), money, ledger, budget, goals, investment,
import, projection-arithmetic, route or CSP change.

### B2 — transaction ownership

A browser has no async-context API, so no lock can tell a closure-nested call
from an independent one. Ownership is therefore passed as a handle.

- `src/persistence/transaction-ownership.ts` (new):
  - a per-connection FIFO gate admits every root operation, and a root
    transaction holds it from `BEGIN` to `COMMIT`/`ROLLBACK`, so independent
    work waits and never joins;
  - the callback receives a `TransactionHandle`, the only handle whose
    statements join; `handle.transaction()` is a uniquely named `SAVEPOINT`
    that holds its parent handle;
  - operations on one handle run one at a time;
  - handles expire when their transaction ends.
- `connection.ts`, `sqlite/oo1-connection.ts`, `browser/worker-client.ts`: the
  depth counters are removed and public methods go through the gate. The
  worker message protocol is unchanged.
- `store/store.ts`: `transaction(fn)` passes `tx`, the repositories bound to
  the handle (`TransactionStore`).
- Converted to the handle, as the legitimate nested callers:
  - `store/repositories.ts` (holdings, prices, transaction create, update,
    transfer and saveMany), `import-repository.ts` (commit, undo) and
    `plan-repository.ts`;
  - `persistence/migrations.ts`, `store/backup.ts` restore, and the then-existing
    spike `sqlite-repos.ts` / `persistence/backup.ts` (deleted in #67 on
    2026-10-14; [coverage preserved on production paths](../stages/PERSISTENCE_SPIKE_COVERAGE.md));
  - `app/transactions/categorization-commands.ts` and Settings rule
    reordering.
- **Contract:** inside a transaction callback, write through `tx`. Awaiting
  the root Store from inside it waits on itself. Recorded in
  `docs/architecture/DATABASE.md`.

### B1 — worker start-up

- `worker-client.ts` checks `ok` on the `open` reply, maps the envelope to the
  typed `PersistenceError`, and terminates the worker.
- `store/factory.ts` closes the connection on any start-up failure: a rejected
  `ready()`, an unavailable backend, or a failed initializer or migration.

### M1 — plan card baseline

- `app/overview/query.ts` adds `OverviewOptions.planMonth`, which defaults to
  the selected month, so direct callers are unchanged.
- `OverviewProvider.tsx` passes the current month.
- The card text now reads "projected from the current month's figures, as on
  the Plan page".

### M2 — assistant wording

In `app/assistant/engine.ts` (wording only; the source stays `Ledger.netWorth()`):

- the net-worth answer states the all-dates figure ("…the cleared balances of
  every account across all recorded dates…") instead of "as of the end of
  {month}";
- the monthly and 12-month movements are named as month-end figures:
  "Month-end net worth changed by … during {month}" and "Over the 12 months to
  the end of {month}, month-end net worth moved …, from … at the end of … to
  …". This second part was added after the fresh verifier found that the first
  wording still used "it" for the month-end movements (section 11);
- the summary line is "Net worth across all recorded dates: …".

## 6. Regression tests and mutation checks

| Test | Covers | Mutation check |
|---|---|---|
| `src/test/persistence/concurrent-transactions.test.ts` (10 scenarios × 2 adapters = 20) | Independent plain write during a failing transaction; failing transaction overlapping a committing one; two overlapping successes and their order; one fails and one succeeds; repository transfer atomicity during another transaction; intended nesting with outer rollback; caught nested failure; concurrent siblings on one handle; expired handle; 20 overlapping operations without deadlock | Emulating the old depth counter: 12 of 20 fail (every isolation scenario on both adapters); nesting scenarios pass as before. Removing the per-handle gate: both sibling runs fail |
| `src/test/persistence/worker-open-failure.test.ts` (4) | Typed `DatabaseOpenError` from `ready()` for unsupported/initialization failures; the factory terminates the worker on open failure and on migration failure after a good open | Removing the `ok` check: 3 fail. Removing the factory cleanup: the migration-leak test fails |
| `src/test/app/dashboard-ui.test.tsx` — "Dashboard → Plan drill" | Real navigation: `StoreProvider` + `OverviewProvider` + routes, `/?month=2026-08` with the clock at 2026-09, click "Open the plan →", compare with `/plan` | Removing `planMonth`: fails with the audit's exact figures ($4,043,345.67 vs $4,043,219.60) |
| `src/test/app/assistant-engine.test.ts` — "net-worth temporal attribution" | Cleared fact dated 2026-10-05 while asking in Sep 2026 | Failed on the original wording before the fix |

Seven existing test call sites used the old closure style
(`store.transaction(async () => store.x…)`). They were moved to the `tx`
handle with their assertions unchanged: `atomicity` (3), `performance`,
`lifecycle`, `store` and `overview-performance` (2). No test was removed,
skipped or weakened, and no timeout or worker setting changed.

## 7. Final gates (on the repaired tree)

| Gate | Result |
|---|---|
| `npm run typecheck` | PASS |
| `npm test` (default command) | PASS — **115 files / 1,065 tests** (baseline 113 / 1,039; +20 B2, +4 B1, +1 M1, +1 M2) |
| `npm run build` | PASS |
| `npm run test:e2e` | PASS — **82 / 82**, production build under the preview security headers |
| `npm audit` | **0 vulnerabilities** |
| `git diff --check` | PASS |


All six gates were re-run on the final tree, after the verifier's M2 repair
(section 11), with the same results: typecheck PASS; `npm test` 115 files /
1,065 tests PASS; build PASS; E2E 82 / 82 PASS; `npm audit` 0
vulnerabilities; `git diff --check` PASS.

## 8. Browser and persistence release evidence

**Local production-preview evidence (this run, `npm run test:e2e`, Chromium, 82/82).**

- Production bundle boot, plus the CSP/security headers served by
  `vite preview` from `src/security/headers.ts`. `hardening` checks both
  that the headers are served and that every page loads with no CSP
  violations.
- OPFS persistence across reload (`persistence-reload`, `transactions`).
- Offline reopen, service worker and deep links (`pwa-offline`, 3/3,
  including installability).
- Backup export and restore (`data-management`).
- Accessibility with 0 serious/critical violations (`accessibility`, both
  themes and phone width).
- Investment persistence (`investments`, `portfolio`).
- Projection and scenario persistence (`plan`, `dashboard`).
- Test seeds are honoured only on loopback hosts. This is covered by the
  unit test `src/test/security/seed-gate.test.ts` and was browser-checked on
  `127.0.0.2` during RC1. There is no automated non-loopback browser test;
  that remains an RC1 FOLLOW-UP.

**Persistent normal-profile reopen:** verified on 2026-09-24 (section 1). It
was not re-run in this session. B2 changes the call path inside the worker
client, not the storage format, and the offline-reopen and reload E2E journeys
above pass.

## 9. Not verified

- **Live deployment.** No deployed URL was supplied or tested. The live
  header, deep-link, `?seed` and install checks remain exactly as listed in
  `docs/archive/release-1.0/RC1_VERIFICATION_REPORT.md` ("Deployment and live-header
  gate"). All evidence here is local production preview.
- The browser's own install control (manual check after deployment).

> Later note (2026-09-30): this section is kept as written. Both items have
> since been verified on the production deployment; see section 14.

## 10. Deferred FOLLOW-UP items

- **F-M2b:** the Dashboard and Net Worth headlines label the all-dates
  `Ledger.netWorth()` "As of {selected month-end}". This is pre-existing
  (Stage 10) and asserted by `e2e/overview.spec.ts`. Changing it is a contract
  decision.
- **F-M2c:** the Claude data slice sends `netWorth` beside `month` without
  saying it covers all dates.
- **F-B1b:** `WorkerSqliteConnection` has no `worker.onerror`, so a worker
  script that fails to load leaves start-up pending.
- **F-A1:** there is no keep-both override for legitimate same-file twin rows
  without an ID. Mapping a CSV external-id column is the current workaround.
- **F1 (pre-existing):** load-sensitive jsdom timeouts under heavy machine
  load.
- **F-B2c (pre-existing):** `transactions.create`/`update` and
  `importBatches.commit` run their checks (duplicate id, archived account,
  split decision, currency) before opening their own transaction, so another
  write can land in between. Keys and foreign keys still reject bad rows.
> Later note (2026-10-08): F-M2b and F-M2c are resolved on `main`; see
> `CURRENT_STATE.md`.

- **F-M2d:** the assistant fact label "Change in {month}" could read
  "Month-end change, {month}".
- **F-B2b:** a future caller that awaits the root Store inside a transaction
  callback would hang rather than corrupt data. The contract is documented,
  and every production site was audited.

## 11. Fresh independent repair verification

**Cycle 1: fresh read-only verifier, which did not build the repairs.**

- Re-ran typecheck, the new regression files (53 tests) and the default
  `npm test` (115 / 1,065 PASS).
- Swept every transaction call site for deadlock and lost nesting.
- Wrote, ran and deleted 13 adversarial scratch tests:
  - restore overlapping plain writes;
  - a restore failing mid-way on a foreign key;
  - import commit/undo overlapping categorization;
  - COMMIT failure on both adapters;
  - `close()` during an open transaction;
  - a leaked savepoint handle;
  - an un-awaited handle operation.
- The B2, B1 and M1 behaviour held. The M3, A1 and B3 rejections and the
  B2/B1 severities were upheld.

```text
VERDICT: BLOCKER=0 REQUIRED=1 FOLLOW-UP=2 | FAIL
```

- **REQUIRED:** the M2 repair was incomplete. "It changed by …" and "Over the
  last 12 months it moved …" still read as movements of the all-dates figure.
  **Repaired** (section 5), and the M2 test was extended; putting the old
  sentence back makes it fail. All gates were re-run (section 7).
- **FOLLOW-UP:** the ownership contract is not enforced by types (F-B2b).
- **FOLLOW-UP:** some write methods validate before opening their own
  transaction (pre-existing, F-B2c).

**Cycle 2: fresh narrow re-verification of M2.** It covered every net-worth,
summary, insights, plan and affordability reply, in both the normal and the
later-dated scenario. The three assistant test files (34 tests) pass.

```text
VERDICT: BLOCKER=0 REQUIRED=0 FOLLOW-UP=1 | PASS
```

Its FOLLOW-UP is recorded as F-M2d. No BLOCKER or REQUIRED finding remains
open.

## 12. Release status

**READY FOR RELEASE PROMOTION**, as a verified local release candidate:

- every accepted BLOCKER and REQUIRED finding is repaired, with regression
  coverage;
- all six normal gates are green on the final tree;
- the fresh independent verification is green.

Before `1.0.0` goes live, the deployment checks in section 9 are still needed;
they were not verified here. At the time of writing the repairs are
uncommitted on `main`. The version is unchanged and nothing was pushed.

> Later note (2026-09-30): this section is kept as written. The repairs have
> since been committed, and a further BLOCKER was found and repaired. The
> current status is in section 13.

## 13. Branch audit finding before the main merge (2026-09-30)

Sections 1–12 are the record as it stood at `4de1215` and are unchanged. This
section adds one finding made afterwards, during the audit of
`rc1-release-verification-repairs` before its merge to `main`. It supersedes
the status in section 12.

### B4 — stale transaction editor state (BLOCKER)

**Reproduction.** On the Transactions screen, with the editor already open,
open another record without closing it first:

- **Edit A → edit B.** The heading changes to B, but every field still holds
  A's values. Saving writes A's account, date, amount, type, category and memo
  onto B's id. A is untouched; B is silently overwritten.
- **Edit transfer → edit ordinary transaction.** The form stays in transfer
  mode and still shows "From account" / "To account". Saving takes the
  add-transfer path, so a new transfer pair is created and the transaction the
  user opened is not edited.
- **Add → edit existing.** A draft typed into the Add form and abandoned by
  clicking an existing row is shown as that row's values, and is saved onto it.

Each case changes persisted ledger data — and therefore balances, net worth
and reports — without any error.

**Root cause.** `TransactionForm` initializes its field state with `useState`
from the `editing` prop, which React evaluates only on mount.
`TransactionsPage` rendered the form at the same position for every record, so
changing `editing` re-rendered the mounted component and kept the previous
record's state. `handleSubmit` in the page then paired that stale state with
the new `editing.id`.

**Fix.** One line in `src/app/transactions/TransactionsPage.tsx`: the form is
keyed by the record, `key={editing?.id ?? 'new'}`, so opening a different
record (or Add) remounts it and its state is seeded from that record. No
change to `TransactionForm`, the Store, persistence, repositories, transaction
commands or any money calculation.

**Regression coverage.** `src/test/app/transactions-ui.test.tsx`, "switching
the editor between records" (3 tests, over a real in-memory Store):

| Test | Proves |
|---|---|
| switches to the second transaction and saves only that one | The form shows B's values; saving updates B only; A is unchanged |
| leaves transfer mode behind when switching to an ordinary transaction | Transfer fields are gone; after saving there is still exactly one transfer pair and the expense is unchanged |
| does not carry an abandoned add form into an existing transaction | The draft's values do not appear in, or get saved onto, the existing row |

Before the fix all three fail (22 pass, 3 fail). With the fix the file passes
25 / 25. Mutation check: removing the `key` makes the same three fail again;
the fix was then restored.

**Gates on the fixed tree.**

| Gate | Result |
|---|---|
| `npm run typecheck` | PASS |
| `npm test` | PASS — **115 files / 1,068 tests** (was 1,065; +3 B4) |
| `npm run build` | PASS |
| `npm run test:e2e` | PASS — **82 / 82** |
| `git diff --check` | PASS |

The first E2E attempt did not start: a leftover `vite preview` process from an
earlier session still held port 4173. It was stopped and the suite re-run. No
test, timeout or configuration was changed.

**Commits.** The repairs in section 5 are committed on
`rc1-release-verification-repairs` as `4de1215` ("fix: resolve 1.0.0-rc.1
release verification findings"). The B4 fix and its tests are the next commit
on that branch ("fix: prevent stale transaction editor state overwrite").
Nothing described in this file is uncommitted. `main` is still at `d6ece6b`;
the branch is a fast-forward from it.

**Status.** B4 is repaired with regression coverage and no BLOCKER or REQUIRED
finding is open. The branch is ready to merge to `main`. The limits in section
9 (live deployment not verified) still apply.

## 14. Production verification (2026-09-30)

Sections 1–13 are unchanged. This section closes the two items left open in
section 9.

| | |
|---|---|
| Production URL | `https://personal-finance-app-one-omega.vercel.app` |
| Production commit | `b2c209cf07ba27656d7fd23277955399e60d95bd` (`main`; merge of PR #3, whose tree is identical to `5b048de`) |
| Deployment | Vercel Production, reported successful 2026-09-30 15:01 UTC |
| Version | unchanged, `1.0.0-rc.1` |

The served bundle file names (`main-GV-ygzFo.js`, `store-7-UaSZ10.js`,
`TransactionsRoute-C14Km4a2.js`) match a local build of the release candidate.

All checks below were made against the production URL, not a preview URL, by
HTTP requests and in a Chromium browser with a fresh profile.

| Check | Result |
|---|---|
| Homepage | PASS |
| Direct deep links | PASS |
| Security and cache headers | PASS |
| Seed protection | PASS |
| Harness protection | PASS |
| PWA, automated | PASS |
| PWA install control, manual | PASS |

**Homepage.** HTTP 200. The app reaches its ready state (`opfs-sahpool`,
schema version 8) and renders the Overview. One console error was seen, on the
first load only: a 404 for an unnamed resource. It did not recur on later
loads and did not affect start-up. Its source was not confirmed; the likely
cause is the SQLite library probing for its unhashed
`sqlite3-opfs-async-proxy.js`, which is not shipped under that name.

**Direct deep links.** `/net-worth`, `/transactions`, `/budget`, `/goals`,
`/reports`, `/investments`, `/plan`, `/assistant` and `/settings` each return
HTTP 200 on direct navigation, reach the ready state and render their own
page.

**Headers.** `/`, `/sw.js` and `/assets/main-GV-ygzFo.js` each carry, with the
values in `vercel.json`:

- `Content-Security-Policy` (the full policy from `src/security/headers.ts`);
- `X-Content-Type-Options: nosniff`;
- `Referrer-Policy: no-referrer`;
- `X-Frame-Options: DENY`;
- `Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()`;
- `Cross-Origin-Opener-Policy: same-origin`.

Caching: `/sw.js` is `Cache-Control: no-cache`; the hashed asset is
`public, max-age=31536000, immutable`; the HTML is
`public, max-age=0, must-revalidate`.

**Seed protection.** `/?seed=1` and `/?seed=portfolio` load the app with
`seeded: false`, 0 accounts and 0 transactions, and `/transactions` afterwards
still shows the first-run screen. Limit: the profile's database was empty, so
this shows that seeding does not run on the production host; it was not
repeated against existing data. The host gate itself is covered by
`src/test/security/seed-gate.test.ts`.

**Harness protection.** `/src/spike/harness.html?seed=1` serves the harness
page, which refuses to run: "The persistence harness runs only on a local
development host." Nothing was written.

**PWA, automated.** `/manifest.webmanifest` is served as
`application/manifest+json`; both icons return 200; the service worker is
activated and controls the page; all 69 precached URLs return 200.

**PWA install control, manual.** Checked separately by the owner in Chrome on
the production URL: the browser's install control is offered. PASS.

**Status.** Nothing in section 9 remains open, and no BLOCKER or REQUIRED
finding is open. Production at `b2c209c` is verified for promotion to `1.0.0`.
The version bump, tag and release have not been made.
