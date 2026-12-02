# Stage 10 — Financial Read Models, Visualization, and Overview Implementation Plan

> **For Hermes:** Use the repository's staged implementation workflow and independent verification protocol to execute this plan. This document is a plan only; do not execute it as part of planning.

**Goal:** Deliver the smallest auditable Overview/net-worth journey over the completed Stage 0–9 financial facts, with deterministic historical selectors, exact Money-based visualization-neutral models, accessible chart equivalents, and production-browser verification.

**Architecture:** Store facts are loaded once and composed through the existing feature-local application query seams. Ledger/Budget/Goals remain the financial authorities; application read models expose exact derived values; `src/viz/` contains renderer-neutral series; chart components are replaceable presentation adapters. No derived values are persisted.

**Tech stack:** Existing React 19 + TypeScript + Vite, SQLite-WASM/OPFS Store, Vitest/jsdom, Playwright Chromium, existing design-system primitives, and custom SVG only unless implementation evidence proves that boundary inadequate. No new dependency is approved by this plan.

---

## Planning status and evidence

This plan incorporates the Stage 10 read-only fan-out findings. The fan-out inspected product/roadmap requirements, financial and persistence seams, shell/UI/chart architecture, fixtures, E2E infrastructure, and performance facilities. No production files were modified by those inspections.

The repository remains the source of truth over aspirational Stage 0 documents. In particular, `docs/NEXT_STAGES_PLAN.md:27-35` records the authority corrections: feature-local application queries are real, the centralized `engine.commands.*`/`engine.queries.*` façade is not, `createMemoryStore()` is real SQLite in memory rather than a fake adapter, and the implemented schema/migrations prevail over provisional database diagrams.

## 1. Baseline verification

Verified before planning changes:

- **HEAD:** `edc14e4f217c133e0b97af8398aab8c3cf8fae0c`
- **Subject:** `feat: deliver Stage 9 savings goals application`
- **Branch:** `main`, tracking `origin/main`
- **Working tree:** clean at verification time
- **`git diff --check`:** passed
- **`npm run typecheck`:** passed
- **`npm test`:** passed
- **`npm run build`:** passed
- **`npm run test:e2e`:** passed

The supplied Stage 9 baseline records **56 test files / 527 Vitest tests** and **25 Chromium E2E tests**. The completed production E2E process independently reported `25 passed (19.6s)` with exit code 0. The exact Vitest file/test counts must still be captured from fresh command output by the implementation agent before closeout rather than copied blindly.

Stage 9 is complete and Stage 10 is not implemented: `CURRENT_STATE.md:1-9,52-67,247-251`; `docs/archive/stages/STAGE9_REPORT.md` records that no Stage 10 behavior was introduced.

The plan file itself is the only requested planning artifact. No production source, schema, migration, test, or completion document is part of this planning change.

## 2. Repository findings

### Product boundary

`PRODUCT.md:48-57` makes the following Core-MVP requirements:

- Accounts and per-account balances
- Transactions, categorization, and budgets
- Savings goals
- Overview dashboard: current net worth, balances by account, current-month income/spending, budget pulse, cash flow, and recent transactions
- Net-worth tracking as a derived line over time

`PRODUCT.md:72-88` adds the quality bar: exact money, auditable numbers, local-first operation, keyboard access, calm/dense presentation, and reproducibility at approximately 10,000 transactions.

The Overview component set is frozen by the product/architecture evidence: current net worth, balances by account, current-month income/spending, budget pulse, cash flow, and recent transactions (`PRODUCT.md:55`; `docs/architecture/ARCHITECTURE.md:50`). Net-worth tracking is a separate Core-MVP requirement (`PRODUCT.md:56`) whose intended journey is Overview → time series → month/account deltas → transactions (`docs/architecture/ARCHITECTURE.md:90-91`). This is the Stage 10 surface; category-mix reports, projection charts, and other vocabulary in the visualization documents are not automatically included.

Deferred work includes investment holdings/current valuation, broader Reports, export/backup UI, PWA work, projections/scenarios, investment simulation, AI advice, bank sync, and desktop packaging (`PRODUCT.md:59-70`; `docs/NEXT_STAGES_PLAN.md:278-280`).

### Existing application surface

- `/` remains an Overview placeholder: `src/app/App.tsx:58-67`.
- `/transactions`, `/budget`, `/goals`, and `/settings` are Store-gated routes: `src/app/App.tsx:25-50,68-107`.
- `/plan` remains a reserved post-MVP placeholder: `src/app/App.tsx:92-101`.
- The telemetry rail currently shows sample Net worth, Budget remaining, and Month cash flow readings and explicitly says the query layer is pending: `src/app/shell/TelemetryRail.tsx:6-9,31-37` and `src/app/shell/AppShell.tsx:111`.
- The existing shell, `MoneyText`, `DeltaText`, `States`, table primitives, one-DOM responsive layout, and stale-request patterns are ready for reuse.

### Capability matrix

| Capability | Current authority | Current UI/application status | Stage 10 decision |
|---|---|---|---|
| Money | BigInt-backed `Money` in `src/domain/money` | `MoneyText` formats at UI boundary | Preserve exact Money through read models; geometry conversion is presentation-only |
| Accounts/types | `AccountType` includes checking, savings, credit, cash, investment, liability (`src/domain/ledger/account.ts:20-43`) | Account lifecycle/settings exist | Reuse labels; add no type-specific valuation |
| Archived accounts | `archived` flag; Store rejects new transactions against archived accounts (`src/store/repositories.ts:371-374`) | Archived accounts remain available for history | Do not silently copy Stage 9's liquid filter into net worth |
| Transactions | Explicit `kind`, status, date, amount, category, splits, optional transfer ID | Full transaction route/query exists | Reuse `queryTransactions` and authoritative Ledger classification |
| Transfers | `Ledger` validates exact two-leg, cross-account, opposite-signed pairs (`src/domain/ledger/ledger.ts:263-318`) | Existing commands/repositories support atomic transfer writes | Never classify as ordinary income/spending; test historical boundary behavior |
| Splits | Parent moves balance once; children classify (`ledger.ts:344-393`) | Existing split persistence and spending drill | Reuse; never double-count parent and children |
| Pending | Current balance includes pending; cleared balance/reporting excludes them (`ledger.ts:37-41,344-352`) | Status exists in transaction UI/query | Current and cleared must be separately labelled |
| Opening balances | Explicit `openingBalance` transaction; balance/net worth only | Persisted and tested | Include in balances/net worth, exclude from income/spending |
| Categories | Persisted category model and deterministic rules | Settings/transaction/budget surfaces exist | Reuse category IDs for spending drills; no category-mix report |
| Monthly income | Ledger has only all-time ordinary income (`ledger.ts:198-200,353-356`) | No month-scoped income query | Add one authoritative month fold; no UI-local sum |
| Monthly spending | Ledger has month-scoped cleared expense category spending | Budget query and spending drill exist | Reuse expense semantics and net-then-magnitude behavior |
| Cash flow | No dedicated series | Telemetry is placeholder | Add narrowly-defined ordinary current-month flow and monthly neutral series if needed |
| Budget | `Budget.from` and `monthResults` are authoritative | `/budget` is complete | Compose directly; preserve signed remaining and rollover |
| Goals/availability | `calculateGoals` and `loadGoals` are authoritative | `/goals` is complete | Reuse exact Stage 9 equation; do not infer transaction attribution |
| Current net worth | `Ledger.netWorth()` sums cleared balances for every Ledger account (`ledger.ts:185-196`) | Not queried by app; Overview is placeholder | Reuse after decision gate confirms account universe |
| Historical balances/net worth | No `asOf` API, series, or app selector exists | No UI | Add deterministic pure read capability and tests |
| Recent transactions | `queryTransactions` supports filters, sorting, paging | `/transactions` is complete | Reuse existing query/filter semantics |
| Charts | No runtime chart dependency, `src/viz/`, or `src/components/charts/` currently exists | No chart UI | Add only minimal custom SVG primitives and table equivalents |

### Current Store/performance evidence

`Store` exposes repositories for accounts, transactions, budget assignments, goals, contributions, and categories: `src/store/store.ts:55-96`. Existing application queries load full fact sets and construct `Ledger`/`Budget`/Goals separately (`src/app/budget/query.ts:24-48`; `src/app/goals/query.ts:51-122`). Stage 10 must avoid repeating those reads for one Overview render.

`TransactionRepository.list` supports optional account/date filters, but existing Overview-relevant application code uses full lists. The repository materializes split rows and has date/account indexes; this is useful evidence for measurement, not permission for schema changes.

The only current performance artifact is `src/test/persistence/performance.test.ts:20-90`: approximately 10,000 transactions, SQLite-WASM in memory, bulk insert, load, and `Ledger.from`, with loose sanity bounds. There is no established Overview threshold or browser benchmark. Treat the product's approximately 200ms statement as a hypothesis, not a new failing gate.

## 3. Documentation conflicts and decision gates

### Resolved by repository evidence

1. **The Overview is not implemented.** `src/app/App.tsx:58-67` is authoritative; the telemetry rail is also explicitly placeholder-only.
2. **`Ledger.netWorth()` currently includes all accounts passed to it.** There is no account-type or archive filter in `ledger.ts:190-196`.
3. **Stage 9 availability is a different composition.** `src/app/goals/query.ts:11,67-81` excludes archived, credit, liability, and investment accounts from liquid funds. It must not redefine net worth.
4. **Pending/transfer/split/opening-balance rules already exist and are tested.** Stage 10 must consume them, not recreate them in React.
5. **Graphify is not a chart renderer.** `docs/architecture/VISUALIZATION_ARCHITECTURE.md:5-14` and `docs/architecture/VISUALIZATION_ARCHITECTURE.md:5-12` keep it outside the runtime.
6. **No centralized engine façade exists.** Reuse feature-local `query.ts` seams, as required by `docs/NEXT_STAGES_PLAN.md:27-35`.

### Human product decision gates

These must be resolved in the approved Stage 10 contract before implementation changes financial behavior. The recommended default is stated, but the implementation agent must not silently choose a different rule.

**NW-1 — Overview net-worth account universe.** The current code's safe-preservation default is: all six account types, including archived accounts, contribute their cleared signed Ledger balances. This preserves `Ledger.netWorth()` exactly. If the product wants assets-only, archived exclusion, debt normalization, or a separate liabilities presentation, that is a domain/product change and must be approved separately rather than hidden in an Overview selector.

**NW-2 — Credit/liability sign presentation.** Current authority is signed balance addition; account types do not invert signs. Recommended Stage 10 presentation: show the signed account balance and explain the account type, without introducing a second debt-normalization convention. A different convention needs product approval and domain tests.

**NW-3 — Cross-date transfer pairs in historical series.** The repository validates pair identity and opposing amounts but does not document that both legs must have the same calendar date. Recommended default: an as-of snapshot uses each cleared leg's recorded date, so the series reflects stored historical facts; final full-range net worth remains transfer-neutral. If product requires a transfer pair to be atomic at every historical point, the pairing/date policy must be explicitly approved.

**NW-4 — Historical as-of boundary.** Recommended default: date points are inclusive end-of-day snapshots (`date <= point`), using timezone-free `CalendarDate`; pending rows remain excluded. Same-day ordering is irrelevant for end-of-day snapshots. If intraday ordering is later required, it is outside Stage 10.

**NW-5 — Current-month clock.** Existing budget behavior uses the caller's local current month only to choose the initial UI view (`CURRENT_STATE.md:227-229`); domain month arithmetic remains timezone-free. Reuse that behavior for the default Overview month, but use fixed explicit months in deterministic tests/E2E.

**NW-6 — One stage or two.** The roadmap explicitly leaves this as an approval-time decision (`docs/NEXT_STAGES_PLAN.md:274`). Recommended plan: keep one Stage 10 with internal read-model, visualization, and journey checkpoints. Do not silently create a new stage or close a partial stage.

**VIZ-1 — design/dependency review.** `docs/DEVELOPMENT_POLISH_NOTES.md:76-89` calls for a Stage 10 review of Motion.dev, Manus, Bklit UI, and Kokonut UI, but pre-approves none of them. Recommended default: treat those as reference-only and keep the renderer dependency-free, using existing CSS motion/tokens and bespoke SVG. Any dependency promotion requires explicit approval and evidence that it materially improves the approved Stage 10 surface without moving financial semantics into a library.

### Stale documentation to record, not opportunistically repair

- `README.md:5` still says current stage 0.5; `CURRENT_STATE.md` says Stage 9.
- `docs/NEXT_STAGES_PLAN.md:5-12` retains historical Stage 5 baseline framing.
- `FINANCIAL_ENGINE.md` contains aspirational `engine.queries.*` and unimplemented as-of API examples.
- Provisional `DATABASE.md` schema descriptions are not implementation authority.

These are not Stage 10 production fixes. Reconcile only in authorized closeout documentation, and only where Stage 10 actually changes the contract.

## 4. Proposed Stage 10 exact scope

Keep Stage 10 as **one approved stage** with three internally gated vertical slices. A formal split requires a later roadmap revision; it is not implied by this plan.

### Slice A — authoritative financial read models

Add pure/application read capabilities for:

- current signed net worth and account balances;
- current versus cleared account values where both are useful;
- current-month cleared income, spending, and ordinary cash flow;
- budget pulse from `Budget.monthResults`;
- goal/availability pulse from the unchanged Stage 9 equation;
- recent transactions through the existing transaction query;
- deterministic monthly historical net-worth samples;
- selected-period account balances/deltas and transaction drill inputs.

Historical facts must be derived from Store facts at read time. Do not persist balances, series, or chart snapshots.

### Slice B — accessible neutral visualization and presentation

Add the minimum presentation surface needed for the Overview/net-worth journey:

- one custom SVG financial line chart for net worth;
- one simple bar/flow presentation only if the Overview needs it beyond labelled text;
- exact accessible table/text equivalent for every chart;
- keyboard-reachable point/table navigation;
- signs, glyphs, labels, and patterns in addition to semantic color.

Do not build category treemaps, waterfall reports, projections, scenarios, or a general chart framework.

### Slice C — Overview/net-worth journey

- Replace `/` placeholder with a Store-gated Overview.
- Keep Overview as the only primary navigation addition; `/plan` remains reserved.
- Add a stable non-primary `/net-worth` deep link only if the focused historical journey cannot remain understandable on Overview. If added, it must be a thin continuation of the same read model, not a second calculation.
- Wire the telemetry rail to the same authoritative Overview model rather than creating a second query.
- Allow a historical point to select a period, show account deltas, and navigate to authoritative filtered transactions.

## 5. Explicit non-goals

Do not implement:

- projection/scenario modeling, Monte Carlo, retirement planning, or forecast flags;
- investment holdings, manual market prices, gains, or growth simulations;
- AI/chat/advice, bank sync, cloud sync, or authentication;
- export/backup UI or PWA work;
- schema migrations, denormalized derived tables, persistent balances/history, or speculative caches;
- broad design-system redesign or unrelated transaction/budget/goals cleanup;
- category-mix reports, treemaps, waterfalls, or a Reports surface;
- automatic goal-to-transaction attribution or recurring transfers;
- any change to the Stage 9 available-funds equation;
- replacing the existing transaction filter language;
- chart-library adoption without an explicit implementation-stage evaluation;
- expansion of Playwright beyond the existing Chromium project;
- opportunistic repair of stale documentation or known pre-existing limitations.

## 6. Read-model architecture

### Data flow

```text
SQLite/OPFS Store facts
  accounts, transactions, categories,
  budget assignments, goals, contributions
          │
          ▼
Ledger / Budget / Goal authoritative calculations
          │
          ▼
application financial read models (`src/app/overview`, `src/app/net-worth`)
          │
          ▼
visualization-neutral Money-based series (`src/viz`)
          │
          ▼
accessible presentation model / data table
          │
          ▼
custom SVG or existing tables/bars
```

### Fact snapshot

Create one Overview load path that requests the required repository collections once, preferably in one `Promise.all`:

- `store.accounts.list()`
- `store.transactions.list()`
- `store.categories.list()`
- `store.budgetAssignments.list()`
- `store.goals.list()`
- `store.goalContributions.list()`

Construct one validated `Ledger` and one `Budget` from that snapshot. Compose goals from the same snapshot rather than calling `loadGoals()` in a way that rereads the Store. Extract pure helpers only when existing Stage 8/9 public behavior stays identical.

### Authoritative calculation placement

- `src/domain/ledger`: additive pure historical/reporting primitives only if needed to avoid duplicating the Ledger's kind/status/split classification. No React, DOM, renderer, or Store imports.
- `src/domain/budget`: unchanged authority for assignments, carry, spent, and signed remaining.
- `src/domain/goals`: unchanged authority for signed contributions and progress.
- `src/app/overview/query.ts`: compose Store facts and authorities into one Overview model.
- `src/app/net-worth/query.ts`: compose the same historical model for focused drill-through, if the route is approved.
- `src/viz/selectors.ts`: map exact application results into neutral series, choose monthly sampling, and attach source-period metadata. It must not recalculate money.
- `src/components/charts`: translate neutral models into SVG/table presentation only.

### Historical selector implementation constraint

The current Ledger has no `asOf` API or monthly income series. Do not filter and reclassify transactions separately for every chart point. Prefer one additive, tested historical fold that reuses the existing classification rules. The first implementation should be a straightforward single-pass or bounded per-period selector; optimize only after the 10k measurement.

The selector must define and test:

- inclusive `CalendarDate` boundaries;
- requested period generation independent of transaction presence;
- zero/unchanged samples for empty periods;
- archived account behavior after NW-1;
- pending exclusion;
- opening-balance inclusion;
- transfer-pair behavior after NW-3;
- split-parent single-counting;
- account facts beginning partway through a range;
- stable ordering for equal dates and IDs.

### Proposed Overview model shape

Keep exact `Money` values and source metadata through the application boundary:

```text
OverviewModel {
  asOfDate: CalendarDate
  month: Month
  currency: string
  netWorth: Money
  accounts: Array<{
    account: Account
    currentBalance: Money
    clearedBalance: Money
    archived: boolean
  }>
  monthFlow: {
    income: Money
    spending: Money
    ordinaryNet: Money
  }
  budgetPulse: {
    assigned: Money
    spent: Money
    remaining: Money
    overspentCount: number
  }
  goalPulse: {
    availableToBudget: Money
    availableCapacity: Money
  }
  recentTransactions: TransactionQueryResult
  netWorthHistory: MoneyTimeSeries
}
```

This is a planning shape, not permission to add fields without a consumer. The UI must not calculate any of these values.

## 7. Financial semantics

### Current net worth

Recommended preservation rule:

```text
sum of cleared balances across every account in the validated Ledger
```

That currently includes checking, savings, cash, credit, investment, liability, and archived accounts at their signed values. Pending rows are excluded. Opening balances count. Transfers cancel when both legs are present. Split parents affect the balance once. No account-type sign inversion is introduced.

This rule is contingent on NW-1. If the product owner chooses a different universe, stop and treat it as an explicit domain/product contract change.

### Historical/as-of net worth

Recommended default:

```text
for point D, sum cleared transaction amounts dated <= D
```

Use timezone-free validated `CalendarDate` values. A transaction dated on the point is included. Pending rows are excluded. Opening balances count. Splits count through their parent amount once. Accounts with no prior fact contribute zero. Empty months remain in the requested series.

A cross-date transfer pair is the NW-3 gate: the default is to respect each leg's recorded date; do not invent a logical date. Test both same-date and cross-date pairs.

### Account balances

- Current balance: all transactions, including pending.
- Cleared balance: cleared transactions only.
- Signed values are authoritative; negative balances remain negative.
- UI labels current and cleared explicitly.

### Income

Only cleared transactions with `kind === 'income'`; do not infer from sign. Opening balances, transfers, expenses, and pending rows are excluded.

### Spending

Only cleared `kind === 'expense'` records. Split children classify; unsplit expense uses the parent. Preserve the existing category/spending fold's net-then-magnitude semantics for refunds/opposite-signed expenses. Do not sum absolute transaction magnitudes in a new drill.

### Ordinary cash flow

For the Overview's current-month summary, define and label:

```text
ordinary net flow = cleared ordinary income + cleared signed ordinary expense movement
```

Transfers and opening balances are excluded. This is not a full bank-statement cash-flow report and does not promote the deferred general `cashFlowSeries` report surface.

### Budget pulse

Use `Budget.monthResults(selectedMonth)` without reconstructing rollover. Preserve signed `remaining`, overspending, missing assignments, and the existing month policy timing. Link to `/budget` with the selected month.

### Goal/availability pulse

Reuse Stage 9 exactly:

```text
L = cleared balances from non-archived checking + savings + cash
B_remaining(m) = signed sum of Budget.monthResults(m)[].remaining
G = signed sum of calculateGoals(...).progress.saved
availableToBudget = L - B_remaining(m) - G
availableCapacity = max(availableToBudget, 0)
```

Show signed availability and capacity separately. Preserve completed/overfunded allocations and negative contributions. Do not infer that a goal contribution came from a transfer or account balance.

### Investment accounts

An investment account may enter net worth only through its persisted Ledger balance under NW-1. No holdings, price, valuation, or growth semantics are allowed.

## 8. Overview UX contract

### Information hierarchy

1. Net-worth headline and historical trend
2. Account balances
3. Current-month income, spending, and ordinary net flow
4. Budget pulse
5. Goal/availability pulse
6. Recent transactions

Use the existing Instrument direction: dense, flat, hairline-separated, tabular numbers, and restrained semantic color. This is a behavioral implementation, not a redesign.

### Drill-through contract

| Summary | Destination/behavior |
|---|---|
| Net-worth headline | Focused net-worth view or selected Overview history |
| Historical point | Selected period → account balances/deltas → filtered authoritative transactions |
| Account balance | `/transactions` with `accountId` and an explicit date/status scope |
| Income | `/transactions` with `kinds=['income']`, `status='cleared'`, and period dates |
| Spending | `/transactions` with `kinds=['expense']`, `status='cleared'`, and period dates |
| Budget pulse | `/budget` with selected month |
| Goal/availability pulse | `/goals` with selected month |
| Recent transaction | Existing transaction route/detail/filter behavior |

Reuse `TransactionQuery` (`src/app/transactions/query.ts:200-254`) rather than inventing another filter contract. If the transaction page cannot represent a summary's exact source set, add a narrowly-scoped query capability before adding a link; do not create an approximate drill.

### States

- Loading: existing skeleton pattern with `aria-busy`.
- Store error: existing `ErrorNote` with cause and recovery action.
- Empty new-user state: explain account creation/import next action.
- Empty/sparse history: explain that no facts exist in the selected interval; retain requested period labels.
- Negative net worth/availability: show signed value and explanation, never clamp or hide.
- Stale async range/month change: hold the loading gate or request identity so old results cannot render under a new heading.

### Accessibility and responsive behavior

- Heading hierarchy and real labels for all range/month controls.
- Visible focus rings and keyboard-complete journey.
- Every chart has an exact table/text equivalent; SVG is not the sole representation.
- Chart points or their table rows are keyboard reachable.
- Sign, glyph, label, or pattern accompanies color.
- Reuse the one-DOM responsive strategy below 1024px; no horizontal overflow at the existing compact widths.
- Reflow account/recent-transaction tables semantically rather than duplicating desktop/mobile DOM.

## 9. Visualization contract

### Neutral series

The architecture document's provisional neutral examples use `number` values (`docs/architecture/VISUALIZATION_ARCHITECTURE.md:45-86`). Do not use JavaScript `number` as the authoritative financial series because the repository's money model is BigInt-backed.

Use a minimal exact shape equivalent to:

```text
MoneyTimeSeries {
  label: string
  points: Array<{
    date: CalendarDate
    value: Money
    sourcePeriod: { from: CalendarDate; to: CalendarDate }
  }>
}

MonthlyFlowSeries {
  label: string
  periods: Array<{
    month: Month
    income: Money
    spending: Money
    net: Money
  }>
}
```

`Money`/BigInt values remain authoritative through the data-table and exact formatter. Renderer geometry may use a separate finite numeric projection after explicit conversion, but must never aggregate, round, compare financial values, or replace accessible exact values with that number.

### Renderer boundary

```text
Ledger/Budget/Goals facts
  → application financial read model
  → exact Money neutral series
  → renderer-only geometry adapter
  → SVG paths/bars + exact accessible table
```

No chart imports in `src/domain`. No chart-specific fields on Ledger, Account, Transaction, Budget, Goal, or Money.

### Initial primitives

Implement only what the Overview needs:

- `FinancialLineChart` for net worth history;
- `ChartDataTable` or equivalent textual table for exact values;
- optional `FinancialBarChart` only if current-month flow cannot remain clear as labelled values/CSS bars;
- minimal axis/legend/focus helpers, not a chart framework.

Use SVG as the default renderer, matching `VISUALIZATION_ARCHITECTURE.md:129-147`. Canvas and external libraries are not justified at the initial monthly point budget.

### Data behavior

- Chronological, monotonic points.
- Explicit zero baseline for mixed positive/negative values.
- Negative values remain negative.
- Empty and sparse ranges are honest and retain requested periods.
- Exact Money formatting for focus/table values.
- Keyboard interaction does not rely on hover.
- No projected/historical styling is needed because projections are a Stage 10 non-goal; do not add a fake projection boundary.

## 10. Performance plan

Measurement precedes optimization.

### Reusable infrastructure

- Extend or extract the deterministic generator from `src/test/persistence/performance.test.ts:20-90`.
- Reuse `src/test/store/fixtures.ts` and `src/test/persistence/spike-fixtures.ts` patterns.
- Use `createMemoryStore()` for Node Store integration; it is real SQLite in memory, not a fake adapter.
- Use the existing production build/OPFS Playwright harness for browser evidence.

### 10,000-record measurement

Build a deterministic corpus of approximately 10,000 transactions across at least 24–36 months with:

- multiple checking/savings/cash/credit/investment/liability accounts;
- archived accounts;
- income, expenses, transfers, opening balances, pending rows;
- splits and mixed-sign refund/expense cases;
- multiple categories;
- sparse and dense months;
- accounts beginning partway through the range;
- deterministic boundary dates, year rollover, and leap-day cases.

Measure separately:

1. Store batch insert.
2. Full fact load.
3. Ledger construction.
4. Historical monthly series construction.
5. Overview model construction.
6. Budget/goal composition over the same snapshot.
7. Drill query construction.
8. Production-browser Overview render and chart/table interaction where practical.

Report multiple repetitions using the repository's existing convention; median and p95 are preferred. The current loose insert/load/Ledger sanity bounds remain the only committed performance gates unless a human approves tighter thresholds. Do not add arbitrary failing millisecond assertions.

### Optimization trigger

Only optimize after measurement demonstrates a problem. First candidates are:

1. eliminate repeated Store reads;
2. use a single sorted historical fold rather than one full scan per point;
3. memoize pure selector output at the application/viz boundary;
4. bound Overview history to monthly points.

Do not add indexes, workers, persistent derived data, materialized views, or speculative caches without measured evidence and an explicit scope decision.

## 11. Required tests

### Unit/domain/read-model

Add pure coverage for:

- assets-only, liabilities-only, mixed, zero, and negative net worth;
- credit and investment accounts using signed ledger balances only;
- archived accounts under the approved NW-1 rule;
- current versus cleared/pending balances;
- opening balances;
- same-date and cross-date transfer pairs under NW-3;
- split expenses and no parent/child double count;
- refunds/opposite-signed spending and net-then-magnitude drill reconciliation;
- empty and sparse periods;
- accounts introduced mid-range;
- month/year/leap-day boundaries;
- current versus prior month;
- deterministic repeated execution and stable equal-date ordering;
- exact BigInt/Money values and currency validation;
- budget overspending and missing assignments;
- positive/negative/completed/overfunded goals;
- negative Stage 9 availability and capacity-only clamp;
- stale query request identity as a pure/state-machine behavior where practical.

### Store/integration

Verify:

- Overview fact snapshot reads the required repositories once per load;
- close/reopen and backup/restore preserve the source facts and reproduce read-model output;
- Store load failures surface without partial Overview values;
- existing schema version remains sufficient and no migration is added;
- optional transaction date filters, if used, reproduce the full-snapshot selector result;
- 10k fixture preserves transfer/split/FK integrity.

### Component/jsdom

Add coverage for:

- populated, loading, error, empty, negative, sparse, and stale-range states;
- exact rendered amounts and signs;
- chart/table value equivalence;
- keyboard point/table interaction;
- drill-through URLs and selected-month retention;
- compact 360px/390px reflow with no horizontal overflow;
- one DOM structure, not duplicated desktop/mobile content;
- no financial arithmetic in React components.

### Production E2E

Add Chromium journeys using the production build and real OPFS harness:

1. empty/new-user Overview;
2. seeded Overview exact net worth and month values;
3. account balance drill to filtered transactions;
4. historical net-worth selection to account period/delta view and transactions;
5. budget and goal pulse links retain month;
6. reload persistence;
7. keyboard-only chart/table journey;
8. compact viewport no-overflow;
9. Store boot/load failure using existing `?forceBootFailure=1` mechanism;
10. measured large-ledger smoke if the deterministic browser seed is extended.

The existing `?seed=1` dataset is single-month and checking/savings-focused (`src/app/store/state-reporter.ts:92-192`); extend it only for Stage 10 tests and do not treat that test switch as general product functionality.

The current seed already provides a useful correctness corpus containing two accounts, five labelled rows, a transfer pair, and a pending row. Use it for the first exact Overview assertions, then add a separate deterministic multi-month/large-data fixture for historical and performance coverage rather than weakening the small seed's purpose. `e2e/shell.spec.ts` currently checks navigation and heading structure rather than placeholder content, so add a dedicated `overview.spec.ts` rather than relying on a placeholder assertion.

### Performance

Keep measurement separate from correctness tests. Do not weaken existing 10k persistence tests to make new Overview tests pass.

## 12. Proposed file-level change map

This is a plan, not permission to edit these files yet.

### Likely additions

```text
src/app/overview/OverviewRoute.tsx
src/app/overview/OverviewPage.tsx
src/app/overview/OverviewPage.css
src/app/overview/query.ts
src/app/overview/useOverview.ts

src/app/net-worth/NetWorthRoute.tsx       # only if the focused deep link is approved
src/app/net-worth/NetWorthPage.tsx
src/app/net-worth/NetWorthPage.css
src/app/net-worth/query.ts
src/app/net-worth/useNetWorth.ts

src/viz/models.ts
src/viz/selectors.ts
src/viz/format.ts

src/components/charts/FinancialLineChart.tsx
src/components/charts/ChartDataTable.tsx
src/components/charts/charts.css

src/test/app/overview-query.test.ts
src/test/app/overview-ui.test.tsx
src/test/app/net-worth-query.test.ts
src/test/app/net-worth-ui.test.tsx
src/test/viz/selectors.test.ts
src/test/components/charts.test.tsx

e2e/overview.spec.ts
e2e/net-worth.spec.ts              # only if a separate deep link is approved
```

### Likely modifications

```text
src/app/App.tsx
src/app/shell/TelemetryRail.tsx
src/app/shell/nav.ts                 # only if a deliberate primary-nav change is approved
src/domain/ledger/ledger.ts           # additive historical/reporting API only, if needed
src/test/domain/ledger/historical.test.ts
src/test/persistence/performance.test.ts
src/test/store/fixtures.ts            # deterministic large/read-model seed helpers
src/app/store/state-reporter.ts      # only if E2E seeding needs a new explicit fixture
```

Prefer adding pure tests and application modules over modifying established Stage 8/9 query behavior. Do not modify `src/persistence/schema.ts`, `src/persistence/migrations.ts`, or persistence repositories unless measurement and an explicit decision prove a non-derived fact query is necessary.

### Authorized closeout documentation

Only after implementation, independent audit, and gates are complete—and only if stage-owner workflow authorizes documentation closeout—consider:

```text
CURRENT_STATE.md
docs/archive/stages/STAGE10_REPORT.md
docs/NEXT_STAGES_PLAN.md
docs/architecture/VISUALIZATION_ARCHITECTURE.md
docs/architecture/VISUALIZATION_ARCHITECTURE.md
```

Reconcile the provisional `number`-based neutral examples with the exact Money boundary if that contract changes.

## 13. Implementation sequence

1. Reconfirm the exact Stage 9 baseline and all gates.
2. Resolve NW-1 through NW-6; record approved decisions before production edits.
3. Write failing pure tests for as-of semantics, monthly flow, transfers, pending, splits, archives, and adversarial sign cases.
4. Add the minimal authoritative Ledger historical/monthly reporting capability, or a demonstrably single-source application fold if it can reuse the same classification without duplication.
5. Add Overview application query and one fact-snapshot composition path; prove repository call counts.
6. Add exact Money-based neutral series and selector tests.
7. Add the accessible table model and line chart primitive; prove table/chart value equivalence.
8. Add Overview states, responsive layout, and telemetry-rail wiring.
9. Add the selected-period net-worth drill and filtered transaction links; add a focused `/net-worth` route only if approved by the slice contract.
10. Add deterministic 10k measurement and record report-only results.
11. Add production Chromium E2E for seeded, empty, reload, keyboard, responsive, failure, and drill paths.
12. Run every gate after the final change:
    - `npm run typecheck`
    - `npm test`
    - `npm run build`
    - `npm run test:e2e`
    - `git diff --check`
13. Capture exact observed Vitest file/test counts and E2E pass count.
14. Dispatch an independent read-only audit against the approved contract. Treat BLOCKER/REQUIRED findings as stop conditions.
15. Repair only in-scope findings, rerun all gates, and re-audit as required.
16. Perform documentation closeout only when explicitly authorized.
17. Do not commit or push without explicit authorization; if the staged workflow later authorizes a commit, ensure the final diff contains only approved Stage 10 scope.

## 14. Acceptance criteria

Stage 10 is complete only when all of the following are observable:

- Overview replaces the `/` placeholder and remains reachable through the stable shell URL.
- Current net worth reproduces the approved NW-1 rule from cleared Ledger facts.
- Current and cleared account balances are not conflated.
- Historical net-worth samples are deterministic, inclusive by approved boundary, timezone-free, and retain empty periods.
- Pending, opening, transfer, split, refund, archived, credit, liability, and investment cases are covered at the correct layer.
- Monthly income/spending/ordinary flow use authoritative kind/status semantics.
- Budget pulse exactly matches `Budget.monthResults` and retains signed remaining.
- Goal/availability pulse exactly preserves the Stage 9 equation and negative/capacity distinction.
- Recent transactions and every financial summary have a truthful source drill-through or an explicit limitation.
- No financial arithmetic is introduced in React components.
- No derived balances, history, or chart data is persisted.
- The chart's accessible table/text equivalent contains exactly the same authoritative values.
- Chart interaction is keyboard reachable and does not rely on color or hover.
- The compact layout has no horizontal overflow and does not duplicate semantic content.
- Stale asynchronous requests cannot overwrite a newly selected range/month.
- Approximately 10,000 records are measured and reported without an invented threshold.
- Production Chromium verifies the primary Overview/net-worth journeys against the real production build and OPFS path.
- All gates pass with exact counts reported from real command output.
- Independent audit is actually performed and has no unresolved BLOCKER or REQUIRED finding.
- Documentation, commit, and working-tree closeout follow the authorized staged workflow.

## 15. Risks and mitigations

| Risk | Mitigation |
|---|---|
| Net-worth filter silently diverges from Ledger | Resolve NW-1 first; default to `Ledger.netWorth()` semantics and add exact adversarial tests |
| Credit/liability signs are normalized twice | Keep signed balances; account type is descriptive unless explicitly approved otherwise |
| Archived accounts leak from Stage 9 liquid availability into net worth | Keep net-worth account universe and Stage 9 liquid-funds universe as separate named rules |
| Cross-date transfer pairs produce an unexplained historical movement | Resolve NW-3; test same-date and straddling pairs and document the chosen rule |
| As-of points invent intraday ordering | Use inclusive end-of-day CalendarDate points only; defer intraday ordering |
| Parent and split children double-count | Reuse the Ledger fold and signed spending drill; add reconciliation assertions |
| Refunds are over-counted by absolute values | Preserve net-then-magnitude behavior from `ledger.ts` and `spending-query.ts` |
| Pending rows leak into reports | Use cleared-only historical/reporting paths and explicit current/cleared labels |
| Historical date boundaries shift by timezone | Use `CalendarDate`/`Month`; restrict wall-clock use to initial UI month selection |
| Old async results render under a new range | Use request identity/cancellation and a stale-render gate modeled on `useBudget`/`useGoals` |
| Chart numeric conversion loses exactness | Keep Money in neutral/accessibility models; numeric values are geometry-only |
| Chart is inaccessible | Require an exact table/text equivalent and keyboard path in component/E2E tests |
| Repeated Store reads or full folds become slow | Instrument first; one snapshot and one historical fold; optimize only with evidence |
| Dashboard accidentally introduces projection semantics | No projected flags, assumptions, forecast colors, or scenario inputs in this stage |
| Goal pulse implies transaction attribution | Link only to explicit goal/contribution authority; preserve Stage 9 limitation |
| Browser evidence relies on a mock | Use `vite preview`, existing production build, and OPFS-backed Playwright setup |
| Planning scope expands into unrelated cleanup | Apply the explicit non-goals and stop on out-of-scope findings |

## 16. Recommended implementation prompt

Copy the following prompt to the implementation agent only after the Stage 10 contract and decision gates are approved. Do not execute it as part of planning.

```text
Implement Meridian Stage 10 from the verified Stage 9 baseline.

Verified baseline:
- HEAD: edc14e4f217c133e0b97af8398aab8c3cf8fae0c
- Subject: feat: deliver Stage 9 savings goals application
- Branch: main tracking origin/main
- Working tree was clean at baseline verification
- npm run typecheck: passed
- npm test: passed; supplied Stage 9 count is 56 files / 527 tests
- npm run build: passed
- npm run test:e2e: passed; supplied Stage 9 count is 25 Chromium tests
- git diff --check: passed

Re-run all baseline gates before editing and report the actual counts from command output. If the repository differs materially from this baseline, stop and report the discrepancy.

Before code changes, obtain explicit decisions for:
1. Net-worth account universe. Recommended preservation rule: all account types, including archived accounts, contribute cleared signed Ledger balances exactly as Ledger.netWorth() currently does.
2. Credit/liability presentation. Recommended: preserve signed balances; do not introduce debt sign inversion.
3. Historical transfer pairs whose legs have different dates. Recommended: respect each leg's recorded date for end-of-day snapshots; document and test the result.
4. Historical point boundary. Recommended: inclusive CalendarDate end-of-day; pending excluded.
5. Default current-month clock. Recommended: reuse the existing local-month UI selection while keeping domain calculations timezone-free.
6. Keep this as one Stage 10 with internal vertical slices; do not silently split the roadmap.

Exact scope:
- Add authoritative read models for current net worth, current/cleared account balances, current-month income/spending/ordinary flow, budget pulse, Stage 9 goal/availability pulse, recent transactions, deterministic historical net-worth series, selected-period account deltas, and drill inputs.
- Replace the / Overview placeholder.
- Add the smallest net-worth historical journey; add a separate non-primary /net-worth deep link only if approved and needed.
- Add exact Money-based neutral series in src/viz.
- Add a custom SVG line chart and an exact accessible table/text equivalent. Add a bar chart only if the Overview needs it.
- Wire the existing telemetry rail to the same Overview model.
- Verify production Chromium and measure approximately 10,000 records.

Architecture is mandatory:
Store facts -> Ledger/Budget/Goal authorities -> application financial read models -> exact Money visualization-neutral models -> accessible presentation/table -> renderer.

Do not put financial math in React. Do not persist derived balances/history/chart data. Do not add migrations. Do not add a centralized engine facade. Do not reread the Store repeatedly for one Overview load. Reuse feature-local query seams and one fact snapshot.

Preserve all established invariants:
- BigInt/integer minor-unit Money; no float money arithmetic.
- Balances are derived, never stored.
- Pending affects current balance but not cleared balance or authoritative reporting.
- Transaction kind, not sign alone, determines income/expense/transfer meaning.
- Transfers are exact opposite two-leg pairs and are excluded from ordinary income/spending.
- Opening balances affect balances/net worth but never income.
- Split parents move account balance once; children classify spending.
- Mixed-sign refunds preserve existing net-then-magnitude semantics.
- Budget remaining is signed and comes from Budget.monthResults.
- Goal saved is the signed sum of explicit contributions and may be overfunded.
- Stage 9 availability remains exactly L - B_remaining(month) - G, with availableCapacity=max(value,0) only for guidance.
- Investment accounts may contribute only through existing ledger balances; do not add holdings or valuation.

Non-goals:
- projections, scenarios, Monte Carlo, retirement planning, investment growth
- AI/chat/advice, bank sync, cloud sync, authentication
- export/backup UI, PWA, schema changes
- persistent derived state, materialized views, speculative caching
- category reports, treemaps, waterfall reports, broad redesign
- automatic goal-to-transaction attribution
- unrelated transaction/budget/goals cleanup

Required Overview behavior:
- Net-worth headline/history
- Account balances with current versus cleared meaning where relevant
- Current-month income, spending, and ordinary flow
- Budget pulse linking to /budget at the selected month
- Goal/availability pulse linking to /goals at the selected month
- Recent transactions
- Historical point -> selected period/account deltas -> authoritative filtered transactions

Required chart behavior:
- Neutral models retain exact Money values.
- Renderer-only geometry conversion may use finite numbers; never use those numbers for financial aggregation, comparison, rounding, or accessible display.
- Every chart has an exact equivalent data table/text summary.
- Points/table rows are keyboard reachable.
- Color is never the sole carrier of sign or category meaning.
- Empty, sparse, negative, and mixed-sign data are honest.

Required tests:
- assets-only, liabilities-only, mixed, zero, and negative net worth
- credit, investment, archived, and account-created-mid-history cases
- pending, opening balances, transfers including cross-date pairs, and splits
- refunds/opposite-signed expenses with drill reconciliation
- empty/sparse periods and month/year/leap boundaries
- budget overspending and missing assignments
- positive/negative/completed/overfunded goal contributions
- negative Stage 9 availability and capacity-only clamp
- deterministic repeats and exact Money values
- Store call count/snapshot behavior, load errors, close/reopen and reload
- component loading/error/empty/stale states, chart/table equivalence, keyboard, and compact no-overflow
- production Chromium empty, populated, reload, drill, keyboard, responsive, and failure journeys
- approximately 10,000-record measurement

Performance:
- Reuse the existing 10k persistence test and deterministic fixture patterns.
- Measure Store insert/load, Ledger construction, historical series, Overview composition, drill construction, and production-browser render/interaction where practical.
- Report median/p95 or the existing repository convention.
- Do not invent a failing millisecond threshold. The approximately 200ms product statement is a hypothesis until approved.
- Optimize only after measurement, beginning with one fact snapshot and one bounded historical fold.

Verification:
Run after every final change set:
- npm run typecheck
- npm test
- npm run build
- npm run test:e2e
- git diff --check

Report exact observed test-file/test and E2E counts. Never weaken or delete tests to obtain green. Dispatch an independent read-only audit against the approved contract. Resolve all BLOCKER and REQUIRED findings, rerun all gates, and re-audit as required.

Closeout:
Do not update CURRENT_STATE.md, create docs/archive/stages/STAGE10_REPORT.md, revise the roadmap, commit, or push until the stage owner explicitly authorizes closeout. When authorized, document scope, decisions, invariants, measured performance, tests/counts, audit verdict, limitations, and next boundary. Keep the final diff limited to approved Stage 10 work and report final git status.
```
