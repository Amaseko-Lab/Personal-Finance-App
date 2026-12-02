# Roadmap Stage 15 — Planning & Projections

## Objective

Long-term forecasting that combines accounts, budgets, goals, income and
expenses and investment assumptions, in the spirit of ProjectionLab: start from
the real numbers, change assumptions, see the long-run effect immediately, save
and compare scenarios.

## Boundary

A projection is **arithmetic on assumptions**. It never writes the ledger and
is never presented as a prediction or advice (the page says so in its intro).
Every starting figure comes from an existing authority; every rate comes from
the scenario.

## What shipped

- **Domain (`src/domain/planning`).**
  - `PlanScenario` / `PlanEvent` with validated construction
    (`createPlanScenario`, `createPlanEvent`, `InvalidScenarioError`) and
    `defaultScenarioInput` (30-year horizon, 6% return ± 2% band, 1.5% cash,
    2.5% inflation, 3% income growth, trailing spending, 70% of surplus
    invested, dated goals funded, debt paid first, 4% withdrawal rate).
  - `project(scenario, start)`: a deterministic month-by-month simulation of
    cash, investments and debt. Growth, then flows (income growth, retirement,
    inflation-indexed spending, planned one-off or repeating events), then
    surplus allocation (debt first, dated goals, invested share) or deficit
    drawdown (cash, investments, then new debt). Low / base / high runs from
    the return band. Real (today's money) net worth via an exact integer price
    index. Milestones: financial independence (investments ≥ yearly spending ÷
    withdrawal rate), debt-free, each goal funded, cash or investments running
    out. All BigInt with one documented half-away-from-zero rounding per rate
    application; no floating point.
- **Read model (`src/app/plan/query.ts`).** One Store snapshot builds the
  baseline: cash, investments (market value through the Stage 16
  `marketNetWorth` authority) and debt; trailing income and spending averaged
  over up to 12 complete months, never before the first cleared fact
  (`HistoricalBalances.flow`); this month's assigned budget; goal remaining
  amounts and target months (`calculateGoals`). Spending basis is trailing,
  budget (falling back to trailing, and saying so) or manual.
- **Persistence.** Schema v8 `plan_scenarios` / `plan_events` (added in the
  Stage 16 migration), `PlanScenarioRepository` with atomic save/delete, and
  backup format 4 carries scenarios.
- **UI (`/plan`).** Replaces the reserved placeholder. A first visit previews
  default assumptions over the real starting point ("Save as my plan").
  Assumptions sit beside results and re-project on every keystroke; an invalid
  field is named, the last valid projection stays visible and Save is
  disabled. KPIs (starting net worth, net worth at the horizon with the
  today's-money figure and low–high range, financial independence month,
  monthly surplus), a `ProjectionChart` (base line, real line, band, keyboard
  and pointer readout, exact by-year table), milestones, the starting point
  with its sources, planned events, a "How this is calculated" explainer and a
  scenario comparison table. Scenarios can be saved, duplicated, selected
  (`?scenario=` keeps a plan addressable) and deleted with confirmation.
- **Charts.** `multiLineGeometry` in `src/viz/selectors.ts` (several series plus
  an optional band, one shared scale) and the `ProjectionChart` component.

## Fixes found while testing

- Save/duplicate confirmations live above the keyed editor, so they survive
  the remount that selecting a newly saved scenario causes.
- The editor resets only when a reload changes the scenario's saved content,
  so the second read after a save cannot discard what is being typed.

## Verification

- Unit: `projection.test.ts` (engine arithmetic, compounding, deficits, debt,
  goals, events, retirement, milestones, band ordering), `plan-query.test.ts`
  (baseline figures on `?seed=portfolio`, spending basis fallbacks, commands,
  exact percent parsing), `plan-ui.test.tsx` (preview, live re-projection,
  validation, save, events, duplicate and compare, empty ledger).
- E2E: `e2e/plan.spec.ts` (save, edit, persistence across a reload, duplicate
  and compare; no horizontal scroll at 375 px).

## Deferred

Monte Carlo / sequence-of-returns risk, taxes, per-account return
assumptions, Social Security style benefit modelling and a projection feed on
the dashboard beyond the snapshot planned for roadmap Stage 17.
