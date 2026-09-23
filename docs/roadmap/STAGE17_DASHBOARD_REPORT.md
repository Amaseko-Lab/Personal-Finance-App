# Roadmap Stage 17 — Dashboard / Finance Overview

## Objective

One home screen that brings together balances, available money, spending,
budgets, goals, investments and net worth, with polished visualizations
inspired by Monarch Money and ProjectionLab.

## Approach

The Overview already owned the app's single fact snapshot (`loadOverview`,
shared by the page and the telemetry rail through `OverviewProvider`). Stage 17
extends that same snapshot rather than adding a second loader:

- The one `Promise.all` now also reads holdings, holding prices and plan
  scenarios (nine collections, still one read).
- The ledger, historical and budget folds are reused, not repeated, for every
  new section. The plan snapshot passes them into the Plan page's baseline
  builder (`buildBaseline(facts, month, folds)`, extracted from
  `loadBaseline` for this reason).
- Every existing section, figure, drill link and test id is unchanged.

## What shipped

- **Net worth at market value** beside the book figure (`net-worth` is
  unchanged; `net-worth-market` and the signed adjustment come from the
  Stage 16 `marketNetWorth` authority). Shown only when an investment account
  is valued at market.
- **Current-month flow** gains a six-month income/spending chart
  (`CashFlowChart`; activating a month moves the dashboard to that month)
  and an exact **savings rate** (ordinary net ÷ income, in basis points).
- **Where the money went**: selected-month net spending by category (refunds
  netted, uncategorized included) as a composition bar with exact shares, plus
  the top five categories. Each one drills into the ledger filtered to that
  category and month.
- **Budget pulse** gains per-category meters. Overspent categories come first
  and are shown in red with the overspent amount. Amber means 90% to 99.99%
  used; exactly on budget stays neutral.
- **Goals & availability** gains per-goal progress meters (incomplete first,
  overdue flagged).
- **Investments** card: value, gain vs. net contributions with an exact
  percentage, and allocation by asset class.
- **Plan** card: the first saved scenario's horizon net worth (nominal and in
  today's money) and financial-independence month, projected by the same
  engine and baseline as `/plan`. Without a plan it invites the person to
  build one.
- **Layout**: a two-column card grid at desktop widths and one column below
  1100 px. It keeps the hairline visual language, with no horizontal scroll at
  375 px.
- **New UI primitive**: `Meter` (`role="progressbar"`, exact `aria-valuetext`,
  fill animated with `transform` only and disabled under reduced motion).
- **Charts**: `FinancialLineChart` takes an optional `tableMaxHeight`. The
  Overview uses it to keep the 24-month exact table visible inside a bounded,
  keyboard-scrollable region that opens on the newest months.

## Fixes

- **Stale Overview after writes elsewhere.** Surfaces re-read only themselves
  after a write, so the Overview and the telemetry rail could show pre-write
  figures. `OverviewProvider` now refreshes in the background on every route
  change: the current model stays on screen until the fresh one replaces it,
  under the existing request-identity guard.
- **Undefined design tokens.** Several stylesheets used variables that were
  never defined (`--font-size-xs/sm/lg/xl`, `--text-sm`, `--shadow-md`,
  `--c-border-subtle`, `--c-danger`, `--c-surface-subtle`,
  `--c-surface-sunken`). They are now defined in `tokens.css`, the colour
  aliases resolving to canonical tokens so both themes follow.
- **Stats grids** no longer show a filled grey cell when a row is short.
- **Recent transactions**: the drill link had no grid column and wrapped
  onto its own row at desktop widths.

## Adapted tests

- `investments-ui.test.tsx`: the Overview link now reads "Investment holdings
  and market value →", because Stage 16 put priced holdings into net worth at
  market value.
- `investments-query.test.ts` (holdings isolation): the Overview's new
  `market` and `investments` fields are left out of the with/without-holdings
  equality, since showing holdings is their purpose. Every other Overview
  field, and the Net worth, Reports, Budget and Goals models, must still be
  identical.

## Verification

- Unit: `dashboard-query.test.ts` (market value, portfolio, six-month flow,
  savings rate, category spending, budget ordering and usage, goal progress,
  empty store, plan snapshot equal to the Plan page's projection) and
  `dashboard-ui.test.tsx` (every section, meters' accessible values, category
  drill links, plan snapshot, lean dashboard without investments, background
  refresh after navigating).
- E2E: `e2e/dashboard.spec.ts` (seeded figures, category drill, plan
  snapshot after saving a plan and navigating back, 375 px without horizontal
  scroll). The existing `e2e/overview.spec.ts` passes unchanged.

## Deferred

Customisable card order, recurring-bill detection and an upcoming-bills
card, and cash-flow forecasting within the month.
