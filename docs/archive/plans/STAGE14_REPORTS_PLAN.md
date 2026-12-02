# Stage 14 Implementation Plan — Reports Beyond the Overview

## Baseline

- **Verified starting SHA:** `53d051005f89122cf836bb9e6a25761eb3e4b118` — `feat: deliver Stage 13 PWA offline productization` on `main`; `HEAD == origin/main` (0 ahead / 0 behind). Only unrelated local change: `graphify-out/cache/last_query_stamp` (tool timestamp; left untouched).
- **Baseline gates (fresh, before any Stage 14 change):**
  - `npm run typecheck` → PASS
  - `npm test` → 78 files / 713 tests: **710 passed, 3 failed** — 5000 ms jsdom timeouts in `csv-import-ui`, `goals-ui`, `settings-page`; the same 3 files pass 11/11 in isolation. This is the documented pre-existing load-sensitive flake (Stage 13 F1), not a regression. Timeouts/worker counts are **not** changed by Stage 14.
  - `npm run build` → PASS
  - `npm run test:e2e` → **43 passed** (Chromium, production build, real OPFS)
  - `git diff --check` → clean
- **Human decisions recorded (2026-09-23):**
  1. **Signed net spending (option A)** for category values — see §2.
  2. **`/reports` is a non-primary route** (like `/net-worth`); primary nav stays at 5 items.

## 1. Authoritative repository evidence

| Concern | Existing authority | Evidence |
|---|---|---|
| Financial meaning | explicit `kind` (`income`/`expense`/`transfer`/`openingBalance`), never sign | `src/domain/ledger/transaction.ts:5-27` |
| Pending | excluded from all reporting (net worth, income, spending, category spending) | `transaction.ts:29-40`, `ledger.ts:36-41`, fold `ledger.ts:~350` |
| Ordinary spending | cleared `kind='expense'`, **net-then-magnitude** of the signed sum | `Ledger.ordinarySpending`, `HistoricalBalances.flow`, `docs/archive/stages/STAGE10_REPORT.md` "Monthly income / spending / net flow" |
| Category attribution | only `kind='expense'`; split **children** classify, else the un-split parent's `categoryId`; exactly one path runs (no double count) | `ledger.ts` fold "Category (reporting) classification" |
| Uncategorized | an un-split cleared expense with no `categoryId` counts in ordinary spending but in **no** category bucket | same fold (`else if (tx.categoryId !== undefined)`) |
| Transfers / opening balances | never spending, never categorized | fold `switch`, `continue` for non-expense |
| Month | calendar `YYYY-MM` from `date.slice(0,7)`; `monthStartDate`/`monthEndDate` inclusive, timezone-free | `ledger.ts`, `src/domain/budget/month.ts` |
| Category "spent" (Budget) | per-category-month **magnitude of the signed sum**; a net-refund category-month is reported as positive `spent` (locked by `src/test/app/budget-spending-query.test.ts:109-123`) | `Ledger.categorySpendingByMonth`, `Budget.computeRange` |
| Drill contributions | signed per-transaction contributions (split children signed, un-split parent signed), cleared expense, month-scoped, ordered by `compareTransactions` | `src/app/budget/spending-query.ts` |
| Category names/archived | `category?.name ?? categoryId`, `archived ?? false`; archived categories keep resolving for history | `src/app/budget/query.ts:32-42`, `src/domain/categorization/category.ts` |
| Viz boundary | neutral models carry exact `Money`; selectors map, never compute money; geometry adapter is the only `Money → number` point; every chart has an exact accessible equivalent | `src/viz/models.ts`, `src/viz/selectors.ts`, `docs/archive/stages/STAGE10_REPORT.md` §Visualization |
| Page data pattern | `?month=YYYY-MM` state mirrored to URL, request-identity stale guard, `useDataRevision` reload, explicit loading/error | `src/app/net-worth/useNetWorth.ts` |
| Transactions drill URL | locked params `accountId`, `kinds`, `status`, `from`, `to`, `search`, `page`; **no category param** | `src/app/overview/links.ts`, `src/app/transactions/TransactionsRoute.tsx:34-55` |
| Navigation | primary nav ≤ 5 (currently 5 incl. reserved Plan); non-primary deep-link precedent `/net-worth` | `docs/design/UX_RULES.md:25`, `src/app/shell/nav.ts`, `NetWorthRoute.tsx` |

## 2. The conflict and the recorded decision

For month *m*: `S(m) = Σ cleared expense amounts = Σ_c C_c + U` (signed; split children sum exactly to their parent). Overview spending is `|S|`; Budget `spent(c)` is `|C_c|`; `U` (uncategorized) has no bucket. `Σ|C_c| + |U| = |S|` only when every bucket nets to a charge.

**Decision A (approved):** reports value every bucket as **signed net spending** `N = −(signed sum)`: a charge is positive, a net refund is negative and is labelled "net refund" with an explicit `−` sign. Consequences, accepted:

- Buckets always reconcile exactly: `Σ_c N_c + N_uncategorized = −S(m)` = the report's month net-spending total.
- The month total equals Overview "Spending" whenever `S(m) ≤ 0` (the month is a net charge). In a net-refund month the report shows a negative net spending where Overview shows the magnitude; the report labels it.
- In a net-refund **category**-month, Reports shows `−$x` where Budget shows `spent $x`. Budget/Ledger semantics and the Stage 8 test are **not** changed; the Budget quirk is recorded as a FOLLOW-UP.

## 3. Exact Stage 14 boundary

A `/reports` route presenting, for a selected calendar month (URL `?month=YYYY-MM`, default = current local month as elsewhere):

1. **Spending by category** for that month (the `CategorySeries`), with total, uncategorized bucket, archived marking and in-page drill to exact contributing transactions/split allocations.
2. **Spending over time**: 12 calendar months ending at the selected month; selecting a month selects it for the category breakdown; each month drills to the existing `/transactions` cleared-expense link for that month.

Reached from the Overview month-flow section ("Spending report" link, carries `?month=`) and from the desktop sidebar's secondary navigation. No primary-nav change.

## 4. Financial/report semantics

| Rule | Locked value |
|---|---|
| Input facts | one Store snapshot: accounts, transactions, categories (read once each) |
| Included transactions | `status='cleared'` **and** `kind='expense'` only |
| Excluded | pending; income; transfer legs; opening balances (all kinds other than cleared expense) |
| Split | each child contributes its signed amount to its own category; the parent is never counted separately |
| Uncategorized | un-split cleared expense with no `categoryId` → one `Uncategorized` bucket |
| Value | signed **net spending** = negation of the signed sum (charge positive, net refund negative) |
| Period | calendar month, inclusive `monthStartDate..monthEndDate`, date string comparison; no timezone |
| Zero | a bucket with ≥ 1 contribution whose net is exactly zero is kept (value `$0.00`, direction `zero`); categories with no contribution are omitted; a month with no contributions has `items: []` and an honest empty message |
| Money | exact `Money` (BigInt minor units) end-to-end; no `share`/percentage, no float |
| Authority | category/uncategorized sums from the `Ledger` fold (additive signed accessor, §5); month totals from `HistoricalBalances.flow` (`−flow.expense`), the Overview authority |

## 5. `CategorySeries` contract (additive to `src/viz/models.ts`)

```ts
type SpendingDirection = 'charge' | 'net-refund' | 'zero'; // from Money.sign(), never colour alone

interface CategorySeriesItem {
  readonly id: string;               // `category:<categoryId>` | `uncategorized`
  readonly categoryId: string | null; // null = Uncategorized
  readonly label: string;            // category name, else the raw categoryId, else 'Uncategorized'
  readonly archived: boolean;        // true only for an archived Category entity
  readonly value: Money;             // signed net spending (charge +, net refund −)
  readonly direction: SpendingDirection;
}

interface CategorySeries {
  readonly id: string;               // `category-mix-YYYY-MM`
  readonly label: string;            // e.g. 'Spending by category'
  readonly unit: 'money';
  readonly currency: string;
  readonly month: Month;
  readonly period: SeriesPeriod;     // month start..end inclusive
  readonly items: readonly CategorySeriesItem[];
  readonly total: Money;             // read-model supplied: −HistoricalBalances.flow(period).expense
}
```

- **Ordering:** `value` descending by exact `minorUnits`; ties by `label` (code-unit ascending); then `id` ascending. Uncategorized follows the same rule. Deterministic.
- **Invariant (tested):** `Σ items.value === total`, exactly, for every month.
- **Drill identity:** `(month, categoryId | null)`; resolved by `categorySpendingTransactions` / new `uncategorizedSpendingTransactions` over the same snapshot. Invariant: `−Σ contribution.amount === item.value`.
- No React/SVG/CSS/colour/pixel/float fields.

`MonthlySpendingSeries` (additive): `periods: { id: 'spend-YYYY-MM', month, label ('Aug 2026'), netSpending: Money (−flow.expense), direction, sourcePeriod }[]`, 12 months oldest first, every month present (empty → exact `$0.00`, direction `zero`). Invariant: the selected month's `netSpending === CategorySeries.total`.

## 6. Ledger authority change (additive only)

`src/domain/ledger/ledger.ts`: the existing single fold additionally retains the **signed** per-month category sums and a signed per-month uncategorized sum, exposed as:

- `categoryNetSpendingForMonth(month): ReadonlyMap<string, Money>` (signed net spending = negated signed sum),
- `uncategorizedNetSpendingForMonth(month): Money`.

Existing outputs (`categorySpending`, `categorySpendingByMonth`, `categoryIdsSpendingInMonth`, `ordinarySpending`, balances) are computed exactly as before and must be byte-identical (existing tests untouched + a cross-check that `|categoryNet| === categorySpendingByMonth`).

## 7. Category-breakdown contract (UI)

Semantic table: *Category · Net spending · bar (aria-hidden) · action*. Caption names month and currency. Rows follow §5 ordering. Net refunds show `−$x` plus the visible text "net refund"; archived categories show "(archived)". A footer row states the exact total ("Net spending · Aug 2026"). Each row has a "View transactions for <label>" button that opens an in-page drill panel (Budget precedent) listing date, memo, account, split marker and the **signed** contribution, plus the exact net total that equals the row value. The panel also offers "All cleared expenses in <month>" linking to the locked `/transactions` URL (`kinds=expense&status=cleared&from&to`) — honestly labelled as the whole month, since the URL contract has no category filter. Bars come from the geometry adapter only; the table text is the authoritative value.

## 8. Spending-over-time contract (UI)

12 month columns (CSS bars from the same geometry adapter, zero baseline explicit) rendered as a list of buttons `"<Mon YYYY>, net spending <exact>"` with `aria-pressed` for the selected month; activating one selects that month (URL `?month=` updated, category breakdown re-derived). An exact `ChartDataTable` (Month · Net spending) accompanies the bars. A "Transactions for <month>" link uses the locked `/transactions` URL for cleared expenses in that month. No projection, no inferred future values: months after the selected month are never shown.

## 9. Accessibility contract

Every value is exact text (`exactSignedCellText`); bars are `aria-hidden`; sign is always a glyph and a word ("net refund"), never colour alone; buttons are native, keyboard-complete, with explicit accessible names; `aria-busy` loading, `role="alert"` error with Retry, honest empty states (no accounts / no transactions; month with no cleared expenses); one DOM responsive layout with no horizontal overflow at 360/390 px; drill panel labelled by category and month.

## 10. Route/navigation changes

- `App.tsx`: `/reports` behind `StoreGate`.
- `nav.ts`: `SETTINGS_NAV` → `SECONDARY_NAV` containing `Reports` then `Settings` (desktop sidebar secondary list; primary nav unchanged at 5).
- `OverviewPage.tsx`: "Spending report" link in the month-flow section → `/reports?month=<selected>`.

## 11. Expected production files

- `src/domain/ledger/ledger.ts` (additive accessors)
- `src/app/budget/spending-query.ts` (additive `uncategorizedSpendingTransactions`)
- `src/viz/models.ts`, `src/viz/selectors.ts` (additive types, `barGeometry`, `categorySeriesTable`, `monthlySpendingTable`)
- `src/components/charts/MoneyBars.tsx`, `charts.css`, `index.ts`
- `src/app/reports/{query.ts,useReports.ts,ReportsPage.tsx,ReportsPage.css,ReportsRoute.tsx}`
- `src/app/App.tsx`, `src/app/shell/nav.ts`, `src/app/shell/AppShell.tsx`, `src/app/overview/OverviewPage.tsx`
- `src/app/store/state-reporter.ts` (opt-in `?seed=reports` corpus; existing seeds untouched)

No schema, migration, backup-format, Store, persistence, import or dependency change.

## 12. Expected tests

- `src/test/domain/ledger/category-net-spending.test.ts` — signed accessors; splits incl. opposite-sign child; uncategorized; pending/income/transfer/opening exclusion; month boundaries (Jul 31/Aug 1, Aug 31/Sep 1, Dec→Jan, leap day); magnitude cross-check against `categorySpendingByMonth`; reconciliation to `−flow.expense`; signed-64-bit-scale exact values.
- `src/test/app/reports-query.test.ts` — `loadReports` over a real test Store: ordering incl. equal-value ties, archived/unknown/uncategorized labels, net refund, zero bucket, empty month, 12-month series with honest zeros, selected-month equality, total reconciliation, drill reconciliation for every item, single snapshot read.
- `src/test/app/budget-spending-query.test.ts` — added uncategorized-drill cases (existing cases untouched).
- `src/test/viz/reports-selectors.test.ts` — `barGeometry` (zero baseline, negatives, all-zero, empty, exact values carried), table mappings are identity pass-through of `Money`.
- `src/test/app/reports-ui.test.tsx` — populated, loading, error+retry, empty (no data / empty month), month navigation, category drill, uncategorized drill, net-refund text, time-series selection, accessible names, stale-month guard.
- `e2e/reports.spec.ts` — production + real OPFS with `?seed=reports`: exact category values and total, ordering, archived/uncategorized/net refund, drill rows and totals, time-series values and period selection, `/transactions` month drill count, reload from Store without seed, compact viewport no overflow, navigation entry points.

### `?seed=reports` corpus (selected month 2026-08)

Categories: `groceries` Groceries, `dining` Dining, `home` Home, `utilities` Utilities, `travel` Travel (**archived**), `electronics` Electronics. Accounts: checking, savings, credit card.

| Date | Row | Amount | Counts in Aug? |
|---|---|---|---|
| 2026-03-10 | groceries | −10.01 | Mar |
| 2026-07-20 | electronics (purchase) | −49.99 | Jul |
| 2026-07-31 | dining (boundary) | −33.00 | Jul |
| 2026-08-01 | opening balance checking | +5000.00 | no (opening) |
| 2026-08-01 | salary income | +4000.00 | no (income) |
| 2026-08-02 | groceries | −123.45 | yes |
| 2026-08-03 | dining (credit card) | −80.00 | yes |
| 2026-08-04 | split −200.00: groceries −150.00, home −60.00, dining **+10.00** | | yes |
| 2026-08-05 | uncategorized | −42.10 | yes |
| 2026-08-06 | utilities | −60.00 | yes |
| 2026-08-07 | travel (archived) | −300.00 | yes |
| 2026-08-08 | travel refund | +25.00 | yes |
| 2026-08-09 | groceries **pending** | −999.00 | no (pending) |
| 2026-08-10 | transfer checking→savings | −1000.00 / +1000.00 | no (transfer) |
| 2026-08-12 | electronics refund | +49.99 | yes |
| 2026-08-31 | groceries (boundary) | −0.55 | yes |
| 2026-09-01 | groceries (boundary) | −77.00 | no (Sep) |

Expected Aug 2026 breakdown (ordered): Travel (archived) **$275.00**; Groceries **$274.00**; Dining **$70.00**; Home **$60.00**; Utilities **$60.00** (tie → label order); Uncategorized **$42.10**; Electronics **−$49.99 net refund**. Total **$731.11** (= Overview Aug spending). Series: Mar 2026 $10.01, Jul 2026 $82.99, Aug 2026 $731.11, every other month in Sep 2025–Aug 2026 $0.00. `/transactions` month drill: 9 cleared expense records.

## 13. Explicit non-goals

Projections, forecasting, Monte Carlo, scenarios, investments, income reports, multi-month category aggregation, percentages/shares, treemaps/sunbursts, category hierarchy, a transactions category URL filter or transaction-id URL contract, Budget/Ledger semantic changes (incl. the Budget net-refund quirk), schema/migration/backup/dependency changes, primary-nav changes, AI, sync, multi-tab, encryption, accessibility/browser hardening beyond this surface, Stage 15.

## 14. Implementation slices

1. Ledger signed accessors + domain tests (TDD).
2. Uncategorized drill helper + tests.
3. Neutral models, geometry and table selectors + tests.
4. `loadReports` read model + adversarial tests.
5. `MoneyBars`, `useReports`, `ReportsPage`, route, nav, Overview link + component tests.
6. `?seed=reports` + production E2E.
7. Builder gates, full diff audit (money arithmetic grep in `src/viz`, `src/components/charts`, `src/app/reports/*.tsx`; no `Number(` on money outside geometry; no focused/skipped tests).
8. Independent verification → repair loop → docs → final gates → commit `feat: deliver Stage 14 reports`.

## 15. Verification strategy

Focused tests per slice; final `npm run typecheck`, `npm test`, `npm run build`, `npm run test:e2e`, `git diff --check` with exact counts; full diff from `53d0510`. `npm test` flake is reported exactly; if it recurs, the failing files are re-run in isolation and compared with the baseline set.

## 16. Risks and reversibility

- **Re-deriving money in the viz layer** (the Stage 10 R1 failure): mitigated by read-model-supplied `total`, identity pass-through tests and a grep audit.
- **Divergent split semantics:** mitigated by reusing the single Ledger fold and the Budget drill helper, and reconciliation tests to both `flow` and `categorySpendingByMonth`.
- **Budget vs Reports display difference for net-refund categories:** intentional (decision A), labelled in the UI, documented.
- **Seed affordance in the production bundle:** follows the existing opt-in `?seed=` pattern.
- Reversibility: every change is additive; removing the route/nav entry/link and the new modules restores Stage 13 behaviour with no data implications (nothing is persisted).

## 17. Independent-verification record (appended during the repair loop)

Verification cycle 1 (fresh read-only verifier): **FAIL — 0 BLOCKER / 1 REQUIRED / 4 FOLLOW-UP**. The lead's adjudication:

- **R1 (REQUIRED, accepted):** the drill panel claimed its amounts "net to the value above" while listing them as recorded (charges −), so they summed to the negative of the row and a refund showed `+` in the drill but `−` in the row. **Repair:** `reportDrill` (`src/app/reports/query.ts`) supplies each row's contribution to net spending (the recorded amount negated, charges +) from the shared drill helpers; the panel renders those and states the convention. Regression: read-model reconciliation of `Σ netSpending === item.value` for every item; UI and E2E assertions on Groceries, Dining (opposite-sign split child), Uncategorized, Travel and the Electronics net refund.
- **F1 → repaired (in scope):** following the new sidebar link dropped `?month=` while the screen kept the old month, so a reload showed a different report — a direct breach of "reload and reproduce the same report". `useReports` now keeps the URL month and the selection in agreement (URL month wins; a bare URL gets the selection written back). Regression UI tests + E2E URL assertion.
- **F2 → repaired (in scope):** a Category named "Uncategorized" produced two controls with the same accessible name (accessibility contract §9). Colliding labels now get their identity appended in accessible names. Regression UI test.
- **F3 → repaired:** two exports on one line in `src/components/charts/index.ts` (formatting of new code).
- **F4 (FOLLOW-UP, deferred):** the pre-existing load-sensitive jsdom `npm test` timeouts (Stage 13 F1); not caused by Stage 14.

F1–F3 were reclassified as in-boundary because each is a defect in new Stage 14 code tied to a locked contract; they are recorded here rather than silently repaired. Additional production file not listed in §11: `src/app/overview/query.ts` now exports its existing `monthLabel`/`monthSequence` helpers for reuse (no logic change).

Verification cycle 2 (same verifier, re-review of repairs + full diff): **PASS WITH FOLLOW-UPS — 0 BLOCKER / 0 REQUIRED**. New F5 (visible row/drill-heading text did not show the collision disambiguation that the accessible names carry) was repaired by the lead as in-boundary polish of new Stage 14 code: the visible label now uses the same disambiguated name, with a visible-text regression assertion. F4 (pre-existing jsdom timeouts) remains deferred. A single transient "1 failed / 45 passed" E2E run observed by the builder was never identified (output was filtered) and could not be reproduced in 7 subsequent full runs plus repeated focused runs; it is recorded as unexplained.
