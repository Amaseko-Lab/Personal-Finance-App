# Roadmap Stage 14 — Reporting & Analytics

## Objective

Spending and income summaries, trends, category breakdowns, net-worth views and
charts, with drill-down from every report figure into the underlying
transactions.

## What shipped

- **Periods.** `/reports` gains `?period=` — `month` (default, identical to
  repository Stage 14), `3m`, `ytd`, `12m` — always ending at the selected
  month. Multi-month category mixes are exact sums of the ledger's per-month
  buckets and still reconcile to the period total from `HistoricalBalances.flow`.
- **Views.** An accessible tab list (`?view=spending|cashflow|networth`, arrow
  keys, Home/End) splits the page into:
  - **Spending**: a composition bar with exact shares, the category table and
    in-page drill (now across every month of the period), **Biggest changes**
    against the preceding equal-length period, and spending over 12 months.
  - **Income & cash flow**: period income, spending, signed net, savings rate
    (net ÷ income, `n/a` without income) and average monthly spending; grouped
    income/spending columns per month with exact tooltips on hover and keyboard
    focus; income by category with its own drill.
  - **Net worth**: assets, liabilities, net worth and the change during the
    period; totals by account type and by account (with each account's
    movement and a drill to its transactions).
- **Ledger fold.** `Ledger.categoryIncomeForMonth` / `uncategorizedIncomeForMonth`
  classify cleared income exactly like spending (split children classify, the
  parent never counts twice) in the same single fold; a test proves they sum to
  cleared income. Spending semantics are unchanged.
- **Exact ratios.** `src/domain/money/ratio.ts` adds BigInt
  half-away-from-zero division, basis-point ratios, averages and rate helpers;
  `basisPointsText` renders percentages without floats. Nothing derived is
  persisted.
- **Ledger drill contract.** `/transactions?category=<id>` (or `none`) filters
  rows by their own category or any split allocation, with a new Category
  filter control. Report drills link straight to the filtered ledger.
- **Charts.** `CashFlowChart` (grouped columns on one shared zero-spanning
  scale, ≤ 12 px columns with rounded data ends and a 2 px gap, a legend,
  per-month focusable hit targets, exact table) and `CompositionBar` (fixed-order
  categorical slots, "Other" folding past six, 2 px surface gaps, legend with
  exact values and shares). Geometry comes only from the new
  `groupedBarGeometry` / `compositionGeometry` adapters.
- **Palette.** New `--c-series-1…6` and `--c-series-other` tokens, validated
  with the dataviz palette checks in both themes (adjacent CVD ΔE ≥ 8.4,
  normal-vision ΔE ≥ 19.3). Light slots 3–5 are below 3:1 on paper, so every
  chart using them also shows its values as text and a table.
- **Theme fix.** `:root[data-theme='dark']` now actually applies the dark
  tokens (it previously only set `color-scheme`), and an explicit light choice
  overrides an OS dark preference.

## Verification

- `npm run typecheck` → PASS; `npm test` → 96 files / 933 tests passed.
- E2E (Chromium) → 52 / 53; new `e2e/reports-analytics.spec.ts` (3). The one
  failure is the environment-only `pwa-offline.spec.ts:50` `in-incognito`
  probe described in the Stage 13 report.
- Compact layout: absolutely positioned visually-hidden text inside scrolling
  tables is now contained (`position: relative` on the wrappers), so no page
  overflow at 360/390 px.

## Deferred

Custom date ranges, budget-vs-actual reports and exporting report tables.
