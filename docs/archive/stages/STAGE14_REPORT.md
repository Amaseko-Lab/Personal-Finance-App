# Stage 14 Report — Reports Beyond the Overview

## Status

Complete against the approved Stage 14 boundary. Independent verification: **PASS WITH FOLLOW-UPS** (cycle 2: 0 BLOCKER / 0 REQUIRED). Stage 15 has **not** begun.

## Baseline

- **Starting commit:** `53d051005f89122cf836bb9e6a25761eb3e4b118` — `feat: deliver Stage 13 PWA offline productization` (`HEAD == origin/main`).
- **Baseline gates (before any change):** typecheck PASS; `npm test` 78 files / 713 tests — 710 passed, 3 pre-existing 5000 ms jsdom timeouts (csv-import-ui, goals-ui, settings-page; 11/11 in isolation); build PASS; E2E **43 passed**; `git diff --check` clean.
- **Locked plan:** `docs/archive/plans/STAGE14_REPORTS_PLAN.md` (includes the repair-loop record, §17).
- **Final commit:** the single Stage 14 closeout commit `feat: deliver Stage 14 reports` on top of the baseline (no history rewritten).

## Human decisions

Investigation found a genuine conflict between existing authorities, which was put to the human approver before planning was locked:

- Overview month spending is `|Σ cleared expense|`; Budget `spent` is `|Σ per category|` (a Stage 8 test locks a net-refund category-month as positive `spent`); un-split uncategorized expenses sit in no category bucket. Category magnitudes therefore do **not** reconcile to month spending whenever a category nets to a refund.
- **Decision A (approved):** reports value every bucket as **signed net spending** (charge +, net refund −), so categories always reconcile exactly. Budget and Ledger semantics are unchanged.
- **Placement (approved):** `/reports` is a non-primary route (like `/net-worth`); the primary nav stays at five items (`docs/design/UX_RULES.md`).

## Delivered scope

- **`/reports`** (Store-gated), month-addressable via `?month=YYYY-MM` (default: current local month), kept in agreement with the URL so a reload reproduces the report on screen.
- **Spending by category** for the selected month: a semantic table (Category · Net spending · Type · visual bar · "View" action) with an exact "Net spending, all categories" total, an **Uncategorized** bucket, archived categories marked "(archived)", net refunds shown as `−$x` with the word "Net refund", and a note explaining the intentional difference from the Budget page when a net refund is present.
- **Drill-through** from every row to an in-page panel listing the exact source transactions and split allocations (date, memo, account, "split allocation" marker) with each row's contribution to net spending, adding up exactly to the row; plus a link to the locked `/transactions` URL for all cleared expenses in the month (honestly labelled — that URL contract has no category filter).
- **Spending over time:** 12 month buttons ending at the selected month (exact accessible names, `aria-pressed`, visual bars with an explicit zero baseline) plus an exact data table; selecting a month re-derives the category mix; a link to that month's cleared expenses in `/transactions`. No months after the selected month, no forecasts.
- **Entry points:** "Open the spending report for <Month YYYY>" in the Overview month-flow section; "Reports" in the desktop sidebar's secondary list (`SETTINGS_NAV` renamed `SECONDARY_NAV`).
- **States:** busy loading, alert + "Try again" on error, "No spending to report yet" for an empty ledger, "No cleared expenses in <month>" for an empty month; request-identity guard so a slower, older month never renders under a newer selection.
- **`?seed=reports`**: an opt-in deterministic corpus (existing seed pattern) exercising every rule below.

## Financial / report contracts

| Rule | Contract |
|---|---|
| Included | `status='cleared'` **and** `kind='expense'` only |
| Excluded | pending, income, transfer legs, opening balances |
| Splits | each child counts toward its own category with its signed amount; the parent is never counted separately |
| Uncategorized | un-split cleared expenses with no `categoryId` — one bucket (`categoryId: null`, id `uncategorized`) |
| Value | signed **net spending** = the negated signed expense sum (charge +, net refund −, exact zero kept) |
| Period | calendar month `monthStartDate..monthEndDate`, inclusive, timezone-free |
| Items present | every category/bucket with ≥ 1 cleared contribution that month (zero nets kept as `$0.00`); none fabricated |
| Ordering | value descending (exact integers), then label (code-unit), then id |
| Labels | Category name; else the raw category id; `Uncategorized` for the bucket; colliding labels get their identity appended (visible and accessible) |
| Total | `−HistoricalBalances.flow(month).expense` — the same authority as Overview; items sum to it exactly; equals Overview "Spending" whenever the month is a net charge |
| Series | 12 months ending at the selected month, oldest first, every month present; the selected month's value equals the category total |
| Drill | `reportDrill` over the shared Budget drill helpers; `Σ netSpending = row value`, `netSpending = −recorded` |
| Money | exact `Money` (BigInt minor units) throughout; no share/percentage; no float |

## Architecture

```text
Store facts → Ledger (single fold; additive signed accessors) + HistoricalBalances.flow
  → loadReports read model (src/app/reports/query.ts)
  → CategorySeries / MonthlySpendingSeries (src/viz/models.ts, exact Money)
  → categorySeriesTable / monthlySpendingTable (identity mappings) + barGeometry (only Money→number)
  → ReportsPage (text is authoritative; MoneyBar is aria-hidden)
```

- **Ledger (additive):** the existing fold now also keeps signed per-month category sums and a signed per-month uncategorized sum, exposed as `categoryNetSpendingForMonth` and `uncategorizedNetSpendingForMonth`. Every pre-existing output is computed exactly as before (verified by an independent side-by-side run of the baseline `ledger.ts` over 60 randomized seeds).
- **Drill helper (additive):** `uncategorizedSpendingTransactions` beside `categorySpendingTransactions` in `src/app/budget/spending-query.ts`.
- **No second engine:** the read model's only money operation is negation into net spending; `src/viz`, `src/components/charts` and the report components contain no money arithmetic; `Number(` appears only in the two geometry adapters.
- **Reuse:** `monthLabel`/`monthSequence` are now exported from `src/app/overview/query.ts` (no logic change); the page hook follows `useNetWorth`.
- `docs/architecture/VISUALIZATION_ARCHITECTURE.md` gained a Stage 14 refinement note: `CategorySeries` is built on exact `Money` and supersedes the `number`/`share` sketch.

No schema, migration, backup-format, Store, persistence, import, dependency or Budget/Ledger semantic change.

## Tests

- `src/test/domain/ledger/category-net-spending.test.ts` (10): charges, split children incl. opposite-sign child, net-refund and zero-net categories, uncategorized, pending/income/transfer/opening exclusion, Jul 31/Aug 1, Aug 31/Sep 1, Dec→Jan and leap-day boundaries, signed-64-bit scale, reconciliation to `−flow.expense`, agreement with the magnitude accessors.
- `src/test/app/budget-spending-query.test.ts` (+3): uncategorized drill and per-category drill reconciliation to signed net spending (existing 6 cases untouched).
- `src/test/viz/reports-selectors.test.ts` (8): direction, bar geometry (zero baseline, refunds, empty/all-zero, 64-bit finiteness), identity pass-through tables.
- `src/test/app/reports-query.test.ts` (12): the seeded corpus (exact ordered mix, total, archived/uncategorized/net refund), Overview agreement, 12-month series with honest zeros, adjacent months, empty month, single repository read each, brand-new Store, entity-less ids and tie ordering, zero buckets, net-refund month, leakage, split semantics, drill reconciliation in the displayed sign.
- `src/test/app/reports-ui.test.tsx` (13): populated mix, category/uncategorized/net-refund drills and toggling, trend selection and stale drill reset, month controls, URL/month agreement, default month written to a bare URL, label collisions (visible and accessible), empty ledger, empty month, loading, error + retry, stale-month guard.
- `e2e/reports.spec.ts` (3, production + real OPFS): exact seeded report, drills to source rows, series values, reload without seed, period selection, `/transactions` month drill = 9 records; entry points and Overview agreement; 360/390 px with no horizontal overflow (this test caught a real 408 px overflow, repaired before verification).
- Mutation checks: reverting the R1 drill sign fails 3 UI tests; removing the URL sync fails 2.

No existing test was weakened, deleted, skipped or retimed. All Stage 13 PWA/offline journeys still pass.

## Independent verification and repairs

**Cycle 1** (fresh read-only verifier; 60-seed randomized oracle, baseline-Ledger comparison, browser probes): **FAIL — 0 BLOCKER / 1 REQUIRED / 4 FOLLOW-UP.**

- **R1 (REQUIRED) — repaired:** the drill panel said its amounts "net to the value above" while listing them as recorded, so they summed to the negative of the row and a refund appeared `+` in the drill but `−` in the row. `reportDrill` now supplies each row's contribution to net spending, the panel states the convention, and the rows add up to the row value.
- **F1 — reclassified in scope, repaired:** the sidebar link dropped `?month=` while the screen kept the old month, so a reload showed a different report.
- **F2 — reclassified in scope, repaired:** a Category named "Uncategorized" produced duplicate accessible names.
- **F3 — repaired:** export formatting in `src/components/charts/index.ts`.
- **F4 — deferred:** pre-existing jsdom timeouts.

**Cycle 2** (re-review of the repairs and the complete diff): **PASS WITH FOLLOW-UPS — 0 BLOCKER / 0 REQUIRED.** New F5 (collision disambiguation not visible) was repaired as in-boundary polish with a visible-text assertion.

```text
PASS WITH FOLLOW-UPS — Stage 14 may close; listed follow-ups remain outside scope.
```

## Final verification

Fresh, after all documentation changes (full logs retained):

- `npm run typecheck` → PASS
- `npm test` → **82 files / 759 tests: 754 passed, 5 failed** — all five `Test timed out in 5000ms` in the known flake files (csv-import-ui ×2, goals-ui, settings-page, transactions-export-ui); those 4 files pass 14/14 in isolation
- `npm run build` → PASS
- `npm run test:e2e` → **46 passed** (Chromium; Stage 13 baseline 43 + 3 Stage 14)
- `git diff --check` → clean

**Gate note.** On this heavily loaded Windows machine the default parallel `npm test` intermittently times out a few jsdom journey tests at Vitest's 5000 ms default, in files that do not render Reports, the Overview or the nav (csv-import-ui, goals-ui, settings-page, transactions-export-ui). The same flake exists at the baseline; the files pass in isolation; `npx vitest run --maxWorkers=6` passes all 82 files / 759 tests. Timeouts and worker counts were not changed. Separately, one builder E2E run during the repair loop reported 1 failed / 45 passed without the failing title being captured; it was never reproduced in 7 later full runs and repeated focused runs and is recorded as unexplained.

## Deferred follow-ups

- **F4:** load-sensitive jsdom timeouts in default `npm test` (pre-existing, Stage 13 F1).
- **Budget net-refund display:** Budget shows a net-refund category-month's `spent` as a positive magnitude (and it reduces `remaining`); Reports keeps the sign. Changing Budget semantics was explicitly outside Stage 14 (decision A).
- **Category URL filter:** `/transactions` has no category parameter, so the category drill is in-page and the transactions link covers the whole month (the Stage 10 transaction-id-free URL contract stands).
- **Mobile entry point:** on small screens Reports is reached through the Overview link (the secondary sidebar list is desktop-only, as Settings already is).
- **Unexplained transient E2E failure** noted above.

## Non-goals honoured

No projections, forecasting, Monte Carlo, scenarios, investments, income reports, multi-month category aggregation, percentages/shares, treemaps, category hierarchy, transaction-id or category URL contracts, Budget/Ledger semantic change, schema/migration/backup/dependency change, primary-nav change, AI, sync, multi-tab, encryption, or Stage 15 work.

## Files

- Production: `src/domain/ledger/ledger.ts`, `src/app/budget/spending-query.ts`, `src/viz/models.ts`, `src/viz/selectors.ts`, `src/components/charts/{MoneyBars.tsx,charts.css,index.ts}`, `src/app/reports/{query.ts,useReports.ts,ReportsPage.tsx,ReportsPage.css,ReportsRoute.tsx}`, `src/app/App.tsx`, `src/app/shell/{nav.ts,AppShell.tsx,index.ts}`, `src/app/overview/{OverviewPage.tsx,query.ts}`, `src/app/store/state-reporter.ts`.
- Tests: `src/test/domain/ledger/category-net-spending.test.ts`, `src/test/app/budget-spending-query.test.ts`, `src/test/viz/reports-selectors.test.ts`, `src/test/app/reports-query.test.ts`, `src/test/app/reports-ui.test.tsx`, `e2e/reports.spec.ts`.
- Docs: `docs/archive/plans/STAGE14_REPORTS_PLAN.md`, `docs/archive/stages/STAGE14_REPORT.md`, `docs/architecture/VISUALIZATION_ARCHITECTURE.md`, `CURRENT_STATE.md`, `docs/NEXT_STAGES_PLAN.md`, `README.md`.

## Next boundary

Stage 15 (investment holdings and manual valuation) is the next approved candidate in `docs/NEXT_STAGES_PLAN.md` and requires its own authorization. It has not begun.
