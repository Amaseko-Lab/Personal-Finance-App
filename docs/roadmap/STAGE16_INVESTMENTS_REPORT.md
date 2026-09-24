# Roadmap Stage 16 — Investment Tracking

## Objective

Investment accounts, holdings, contributions and withdrawals, returns and
portfolio tracking, feeding investment data into net worth and projections.

## Product decision

Repository Stage 15 kept holdings value out of net worth (decision B). The
owner's roadmap asks for investment data to feed net worth. Both are honoured:

- `Ledger.netWorth()` is **unchanged** and stays the authoritative book figure
  (`net-worth` on the Overview, the telemetry rail, reports).
- A separately named **net worth at market value** is added:
  `ledger net worth + Σ(holdings value − ledger balance)` over investment
  accounts whose holdings are *all* priced. The adjustment is always shown, so
  the figure is auditable. Accounts with unpriced holdings stay at book value
  and are flagged.

## What shipped

- **Domain.** `Holding.costBasis?` (exact non-negative `Money`) and
  `Holding.assetClass?` (`stocks`, `bonds`, `cash`, `real-estate`, `crypto`,
  `other`). `investmentFlows` classifies an investment account's cleared
  ledger rows (transfers in and opening balances = contributions, transfers out
  = withdrawals, income = dividends/interest, expense = fees; they reconcile
  exactly to the cleared balance). `investmentPerformance` derives per-account
  mode (`market` / `partial` / `book`), market value, net contributions, gain
  and gain %, cost basis and unrealized gain, price change since the first
  recorded price, allocation by asset class and the market adjustment. All
  BigInt; percentages via the exact basis-point helper.
- **Application.** `marketNetWorth()` is the single place the ledger and
  holdings valuation are combined. The Investments page adds a Portfolio
  section (market value, net contributions, total gain %, unrealized gain on
  cost basis, income), the ledger → adjustment → market-value net-worth line,
  allocation composition bars by asset class and by account, per-account
  "Contributions, withdrawals and gain" with a drill to the account's ledger,
  cost-basis and unrealized-gain columns, and cost basis / asset class fields
  in the holding form.
- **Persistence — schema v8** (additive): `holdings.cost_basis_cents`,
  `holdings.asset_class` (CHECK-constrained) and the roadmap Stage 15
  `plan_scenarios` / `plan_events` tables. **Backup format 4** carries cost
  basis, asset class and plan scenarios; formats 1–3 still restore (with no
  scenarios and no cost basis) and older formats carrying the new fields are
  rejected. The restore summary lists planning scenarios.
- **Test corpus.** `?seed=portfolio` (opt-in, like the existing seeds) — a
  12-month household with a priced brokerage, goals and budgets, whose exact
  figures are documented in `src/app/store/seed-portfolio.ts` and asserted by a
  unit test.

## Adapted tests (format/schema bump only)

As in repository Stage 15: "current format" fixtures gained
`planScenarios: []`; "future format 4" cases became "future format 5"
(including `e2e/fixtures/backup-unsupported-version.json`); pinned current
`formatVersion` 3 → 4 and schema 7 → 8 assertions; absent-collection lists for
formats 1/2 gained "planning scenarios"; the exported-key list gained
`planScenarios`. No assertion was weakened or removed.

## Verification

- `npm test` → 948+ tests passed (new: `performance`, `v8-investments-plans`,
  `investments-portfolio-ui`, `seed-portfolio`).
- E2E: `e2e/portfolio.spec.ts` plus the existing investments and data
  journeys pass.

## Deferred

Lots and realized gains, trade history (quantity stays authoritative), time-
weighted returns, historical portfolio valuation and market data feeds.
