# FINANCIAL_ENGINE.md — The Deep Module

> Stage 0 foundation. The financial engine is the product's **deepest module**: a lot of behaviour behind a small command/query interface, placed at the seam between the UI and the store. The whole product's integrity rests on it, so this doc nails its boundaries and invariants before code.

## What it is

A pure, framework-agnostic TypeScript core (no React, no DOM, no HTTP). It is the **implementation** behind a small command/query **interface** that the UI and tests both cross. Everything a caller must know is tiny; everything it does is huge. That is **depth**.

```
┌──────────────────────────────────────────┐
│  INTERFACE (small)                      │
│  engine.commands.{addTransaction,       │
│    categorize, setBudget, fundGoal,…}    │
│  engine.queries.{balance, budgets,       │
│    projection, netWorth, report,…}       │
├──────────────────────────────────────────┤
│  IMPLEMENTATION (deep, pure)            │
│  ledger · money · budget · goals        │
│  forecast · report · engineState        │
└──────────────────────────────────────────┘
        │ repository seam (DATABASE.md)
        ▼
    Store adapter (SQLite / FakeStore)
```

## Deletion test (is it earning its keep?)

Delete the engine and the complexity must reappear across UI callers: every screen would recompute balances, rollover, projections in its own way → drift, bugs, and duplicated math. It earns its keep: **locality** (all money logic in one place) and **leverage** (one implementation served by every caller and test).

## Money model (non-negotiable)

- All amounts are **integer minor units** (100 per major unit) inside an immutable, framework-independent `Money` class — **implemented in `src/domain/money` (Stage 1A)**. It uses **BigInt**, not `number`, so there is no `2^53` safe-integer ceiling across decades of aggregates and long projections, and arithmetic is exact (`see money.ts` header for the full representation rationale).

```ts
type Currency = string;               // ISO 4217, e.g. 'USD'. MVP is single-currency but the
                                      // code is structurally multi-currency-capable (carries one per value).
class Money {
  readonly minorUnits: bigint;        // integer minor units (never a float, never NaN)
  readonly currency: Currency;
  // Factories:  Money.zero(currency?)
  //             Money.fromMinorUnits(integer)         — rejects fractional/unsafe numbers
  //             Money.fromDecimalString('10.99')      — strict canonical-decimal parser
  //             Money.fromJSON(...)                   — lossless round-trip of toJSON()
  // Ops:  equals / compareTo / isGreaterThan… ; plus / minus / negated / abs ;
  //       isZero / isPositive / isNegative / sign()
  // Split: allocate(weights) / allocateEqually(n) — BigInt-exact deterministic
  //       largest-remainder; sum(parts) === original, always (no unit lost or created).
  // Serialization: toDecimalString() / toIntegerMinorUnitsString() / toJSON()
  // Presentation:  format(locale) — Intl.NumberFormat at the boundary; never mutates.
}
```

- **No floats for money, ever.** Rounding is explicit and happens at a defined point (tiers/budget math), never implicitly. The decimal parser (`src/domain/money/parse.ts`) is strict and **rejects** more-than-two decimals, whitespace, symbols, grouping, and scientific notation rather than silently rounding.
- Split math is deterministic and **always reconciles exactly to the parent** (invariant #5/#7); `allocate` returns explicit whole parts whose sum equals the total.
- Signed-by-flow: expenses are negative, income positive. Balances are sums of amounts.

## Stage 1B ledger semantics (implemented)

Transaction and ledger semantics are implemented in `src/domain/ledger` (pure TS, no React/db). The authoritative rules tests lock:

- **Explicit financial meaning, never sign heuristics.** Each transaction has a `kind`: `income | expense | transfer | openingBalance`. A positive amount is income only when `kind='income'`; a positive leg of a transfer is a transfer, not income. Refunds/reimbursements/credit-card payments/adjustments later map onto income/expense without redesign.
- **Ledger cap on `kind`**: `income`/`expense` classify ordinary reporting; `transfer` is excluded from ordinary income and spending and from net-worth movement (invariant #6); `openingBalance` counts toward balance/net worth only, never income.
- **Transfers** are **two linked transaction legs** sharing a `transferId`, on **different accounts**, with exact opposite amounts (net zero). Construction rejects any transfer that is not exactly two legs, uses the same account twice, fails to reconcile to zero, or mixes currencies — **no silent correction**, so a broken transfer can never yield a misleading report (invariant #8).
- **Splits** are a parent transaction plus children that reconcile **exactly** (`sum(splits) === parent`). The parent amount moves the account balance exactly once; the children determine category/reporting classification. Splits never double-count the account balance.
- **Pending/cleared** (`status`): pending counts toward the *current* account balance but is excluded from the cleared balance and from all authoritative reporting (net worth, ordinary income/spending, category spending). This is deliberate and tested.
- **Opening balance** is an explicit `openingBalance` transaction — auditable, import-friendly, deterministic; never income.
- **Dates** are canonical ISO `YYYY-MM-DD` calendar dates with validation; no timezone, so a bank date never shifts.
- **Edits/deletes are derivation-based**: balances are never stored; changing the input set to `Ledger.from` recomputes every derived value down one code path (invariant #3/#8).

## Stage 1C budget engine (implemented)

Monthly envelope budgets on top of the Stage 1B ledger, in `src/domain/budget`
(pure TS, React/db-free, exact BigInt Money). Architecture:
`ledger → budget engine → application/query layer`.

- **Month model:** a canonical, timezone-free `Month` = `YYYY-MM` (branded), validated
  (rejects `2026-00`/`2026-13`/single-digit/timestamps). Orders by plain string
  comparison; `nextMonth`/`previousMonth`/`shiftMonth` are pure arithmetic.
- **Assignment model:** one authoritative `BudgetAssignment { categoryId, month,
  assigned: Money (non-negative), rollover }` per `(category, month)`. Only
  user-set inputs are stored; spending/remaining/overspend are **derived**.
- **Spending integration:** the budget's `spent` input is the ledger's own
  category-spending semantics, bucketed by month in the **same single fold**
  (expense-only, splits classify, parent not double counted, transfers/income/
  opening-balance excluded, cleared-only). The engine never re-classifies a
  transaction. `categoryNetSpendingForMonth(month)` supplies signed net spending:
  charges are positive, net refunds negative, and exact-zero category-months
  remain active via `categoryIdsSpendingInMonth(month)`. A net refund therefore
  increases remaining and rolls over under the same policy as any other surplus
  (owner decision 2026-10-13, issue #65; supersedes Stage 8/14 Decision A).
- **Core equations (exact):** `available = assigned + carryIn`;
  `remaining = available − spent`; `overspent = remaining` when negative else 0.
- **Rollover policies:** `none` (carry is always $0), `surplus_only`
  (`max(remaining, 0)`), `full` (exact remaining).
- **Carry timing:** `carryIn(N) = rolloverCarry(policyOf(N−1), remaining(N−1))`.
  The policy governing month N−1 is the **nearest assignment at or before N−1**
  (a missing month inherits the most recent prior policy). Spending never
  influences a month's starting carry.
- **Missing assignment:** `assigned = 0` in a month with no assignment, but
  rollover continues into it (`§10`). **First known month** carries zero — no
  invented history (`§11`).
- **Public engine API:** small immutable `Budget.from(assignments, ledger)` with
  pure queries: `categoryForMonth`, `categoryForMonths`, `carryInto`,
  `monthResults`, `categories`, `effectivePolicyFor`. No mutable BudgetManager.

## Stage 3 savings-goals engine (implemented)

Savings-goal semantics live in `src/domain/goals` (pure TS, React/db-free,
exact BigInt Money). Architecture: `ledger → budget / goals → application`.
Goals do **not** import the ledger or the budget engine — they are composable,
never coupled (a budget category is never implicitly a goal).

- **Progress model — explicit contributions (Option B).** `saved` is the exact
  signed sum of a goal's own `GoalContribution` records, never an account
  balance: multiple goals sharing one savings account would double-count.
  Signed amounts express withdrawal/reallocation (move $500 A→B = −500 A,
  +500 B; no special transfer concept). Contributions for other goal ids are
  excluded; duplicate contribution ids are rejected; currency mismatches are
  typed errors. `accountId`/`categoryId` on a goal are planning metadata only —
  never authoritative progress. A checking→savings transfer never auto-becomes
  a contribution (false attribution).
- **Derived state only.** saved/remaining/overfunded/percentage/completeness/
  required contribution are recomputed from `(goal, contributions, asOfMonth)`;
  nothing is stored (invariant 3 discipline). `remaining = max(target−saved, 0)`;
  `overfunded = max(saved−target, 0)`; the underlying `saved` is never capped.
- **Target dates are month-precision `YYYY-MM`** (the budget `Month` model —
  timezone-free, string-ordered; no `Date`). Months remaining counts full
  periods **after** the current month **through** the target month inclusive
  (2026-08 → 2026-12 = 4); the current month is already underway. Past/at
  deadline while incomplete ⇒ overdue, zero periods, no required amount.
- **Required monthly contribution** = `ceil(remaining / periods)` in exact
  BigInt minor units — ceiling guarantees the target is reached, never
  underfunds by rounding; zero for a complete goal; `undefined` (never
  invented) without a target month.
- **Completion percentage** is an integer basis-point query value
  (`floor(saved×10000/target)`); a zero target is complete (10000 bps) — no
  NaN/Infinity. Authoritative state stays Money.
- **Public API:** `calculateGoal` / `calculateGoals` (isolated multi-goal),
  `monthsRemaining`, `monthAfter` — pure queries, no mutable manager.
- **Global allocation limit NOT yet enforced** (documented): the engine has no
  `availableToBudget` input; `Σ goal allocations ≤ available funds` is a
  future application/query-layer responsibility. Per-goal exactness is
  enforced today. The engine-level `goalState(goalId)` query and the
  `availableToBudget` cap on suggestions land in the application layer.

## Stage 15 investments — manual holdings and current valuation (implemented)

`src/domain/investments` (pure TS, React/db-free). Full contract:
`docs/archive/plans/STAGE15_INVESTMENT_HOLDINGS_PLAN.md` and `docs/archive/stages/STAGE15_REPORT.md`.

- **Facts:** a `Holding` is a manually authored position (`id`, investment
  `accountId`, `name`, optional non-unique `symbol`, `Quantity`, account
  currency) — never derived from ledger transactions; no cost basis, lots or
  gains. A `HoldingPrice` is a dated manual observation, one per holding per
  date.
- **Exact primitives:** `Quantity` (BigInt × 10^8, ≤ 8 dp) and `UnitPrice`
  (BigInt × 10^6, ≤ 6 dp), both non-negative and bounded to signed 64-bit;
  strict parsers never round extra decimals.
- **Valuation (the only implementation, `valueHolding`):**
  `minorUnits = floor((q.scaled × p.scaled + ½·10^12) / 10^12)` — quantity ×
  the **latest-dated** price, rounded half-up to cents **once per holding**;
  account and total holdings values are exact sums of the rounded values; a
  holding without a price is not valued, is excluded from totals and counted.
  A value above the i64 minor-unit range is rejected on write.
- **Net-worth boundary (approved decision B):** holdings value is a separate
  read model. `Ledger.netWorth()` and every Stage 10/14 value are unchanged; an
  investment account still enters net worth only through its cleared ledger
  balance. Older prices are never applied to past dates (no historical
  portfolio valuation).

## Repeating bills and bills still to pay (issue #130, implemented)

`src/domain/recurring` (pure TS). A `RecurringItem` is a schedule — payee,
account, optional category, an exact negative `Money` amount (bills are money
going out), a frequency (weekly, every 2 weeks, monthly, yearly), `nextDate`
and `dayOfMonth`. It is never a ledger fact.

- **Schedule:** `followingDate` steps weekly/fortnightly by 7/14 days and
  monthly/yearly to `dayOfMonth`, or the month's last day when shorter (31 →
  30 Apr → 31 May; 29 Feb → 28 Feb in other years). `scheduleDay` keeps the
  old day while an edited next date still falls on it.
- **Still to pay (`upcomingBills`):** for today's month, every unconfirmed date
  from `nextDate` through the month's end (missed earlier dates included) times
  the bill's amount, summed exactly in the ledger currency. A bill whose
  `nextDate` is today or earlier is due. The Overview model carries it only for
  the current month; forecasting beyond it is out of scope.
- **Ledger boundary:** a bill reaches the ledger only when the person confirms a
  due date (an ordinary cleared expense, dated the due date, memo = payee), in
  the same write that moves the bill on. Nothing is ever posted automatically,
  and the existing import dedupe treats a confirmed bill like any other
  transaction.
- **Storage:** schema v10 adds the `recurring_items` table and backup format 6
  carries `recurringItems` (see `DATABASE.md`); Drive sync carries them with the
  backup snapshot. Formats 1–5 restore with no repeating bills.

### Persistence boundary — BigInt vs SQLite signed 64-bit (resolved by the Stage 1G spike)

`Money` is backed by JavaScript **`bigint`**, which is **unbounded**. SQLite `INTEGER` is **signed 64-bit** (`-9,223,372,036,854,775,808 … 9,223,372,036,854,775,807`). These are not automatically the same range, and a `bigint` outside the SQLite range must **never silently truncate or be mis-stored**. The Stage 1G spike resolved this at the repository boundary using Option A:

- **Validate** every stored `Money.minorUnits` against the SQLite signed 64-bit limits at the adapter boundary and **reject** out-of-range values with a typed `MoneyOutOfRangeError` (the MVP path — values are comfortably within range). The driver round-trips `INTEGER` exactly as `bigint`, so in-range values lose nothing.
- For values outside that range (long-horizon projections, exotic aggregates) the documented fallback is to store exact minor units as a **lossless textual representation** (Option B) — not needed for MVP.

This is a persistence concern only and did not change `Money`'s `bigint` representation. Full evidence in `PERSISTENCE_SPIKE_REPORT.md`.

## Plan scenarios — per-category spending changes (implemented, schema v9)

A Plan scenario (`src/domain/planning/scenario.ts`) carries `categoryChanges`:
a list of `{ categoryId, change }` where `change` is a signed monthly `Money`
amount in today's money (negative = spend less, positive = spend more). Never
zero, at most one per category, same currency as the scenario; the factory
rejects a zero, a duplicate or a foreign-currency change. They are assumptions
(class B above), never ledger facts, and never edit a budget or a transaction.

- **Baseline spending** is `max(0, basis + Σ changes)` (`adjustedSpending`,
  applied in `startFor`, `src/app/plan/query.ts`). The basis is whichever the
  scenario uses (trailing average, budget total or manual figure). The
  projection engine is unchanged: the adjusted figure then rises with inflation
  like all other spending. When the sum would go below zero the projection holds
  spending at zero and reports `spendingClamped`, which the page states.
- **Per-category "now"** (`PlanBaseline.categorySpending`) is each category's
  average monthly net spending over the same trailing months, with the same
  partial-first-month rule, month-count divisor and `averageOf` rounding as
  `trailingSpending`. It uses the ledger's category buckets, so it agrees with
  Reports and Budget: splits count in their own categories, transfers are out,
  refunds reduce a category. Spending with no category is shown read-only
  (`uncategorizedSpending`) and cannot be changed. Non-archived categories are
  listed even at zero; an archived one only with spending or a saved change.
- **Editing:** the person types the amount they want per category "in this
  plan"; the stored change is that amount minus the average now, and an amount
  equal to the average removes the change.
- Categories are archived, never deleted (no code path deletes one; the
  database also refuses it while a plan changes the category).

## Plan scenarios — CPF Ordinary Account (implemented, schema v9)

A scenario may carry `cpf: { startBalance, monthlyContribution, interestBp }`
(balance and contribution ≥ 0, interest 0–10 %, default 2.5 %). Absent means no
CPF, and the projection is exactly what it was before CPF existed (every CPF
figure is zero). A money-out `PlanEvent` may set `payFromCpfFirst` (the factory
rejects it on money-in events).

In the projection (`projection.ts`, "one month, in order"):

- CPF is a separate pot. It earns `interestBp / 12` each month with the same
  exact half-away-from-zero rounding as cash.
- The monthly contribution goes straight into the pot. It is **not income and
  not part of the surplus**. It is raised by `incomeGrowthBp` on each 12-month
  anniversary like working income and stops from the retirement month.
- Each `payFromCpfFirst` event takes `min(pot, amount)` from the pot; only the
  remainder is an outflow in the surplus. `events` still shows the full amount;
  `fromCpf` shows the CPF share. The first month a CPF-first event cannot be
  fully covered records a `cpf-short` milestone (only when the scenario has CPF).
- A deficit never draws on CPF.
- CPF is included in `netWorth` (it is the person's money) and shown as its own
  `cpf` line in months and yearly snapshots. It is **not** counted toward the
  financial-independence test, which looks at investments only, because CPF can
  usually only be used for housing and certain other purposes.
- The low/high range runs change only the investment return, as before.

## Core invariants (the engine guarantees, tests lock)

1. **Ledger consistency:** `sum(transaction_splits.amountCents) == transactions.amountCents` for every non-split txn (= its single split). Every txn has exactly one or more splits; splits cover the whole amount.
2. **No money created or destroyed:** a transfer produces two rows (source and target account legs) whose net is zero. Any write that breaks the reconciliation is rejected.
3. **Balances are derived, never stored:** `balance(account, asOfDate)` is computed by folding the sorted transaction set; there is no stored balance field to drift. (Caching is an engine-side optimization, invalidated on every write, same code path as a cold read.)
4. **Determinism:** identical transaction set + same inputs ⇒ identical derived output (budgets, projections, net worth). No wall-clock or randomness in pure queries (only explicitly `now`‑labelled views are time-tagged).
5. **No unreviewed mutation of money from AI/categorization:** the engine only ever applies *typed, validated* command intents. AI suggestions are proposals the user (or a batched rule) accepts into commands; the engine never consumes free text as a number.
6. **Transfers never create income or expense, and never change net worth:** an internal transfer (incl. credit-card payments, cash withdrawals, goal funding) is one logical transaction with two account legs whose net is zero, categorized as `transfer`; it is excluded from ordinary income/expense and from net-worth movement.
7. **Splits reconcile to the parent exactly:** `sum(splits) == parent` for *every* transaction; a split transaction is not committed until its legs sum to the parent amount (the leftover is explicit via `SplitResult`, never silently absorbed).
8. **Edit/delete deterministically recomputes derived values:** any transaction mutation triggers a deterministic recompute of affected balances, budgets, and net-worth series along a single code path — never a hand-edited stored value (balances are never stored, invariant 3).
9. **Budget calculations are deterministic and rollover is deterministic:** identical inputs ⇒ identical envelope available/spent/remaining and identical carryover; overspend policy (cap-to-zero vs infect-next-month) is a fixed, documented rule (locked by policy-table test, not per-run).
10. **Historical records are never modified by projections; projection assumptions are never historical facts:** three strictly separated classes — (A) **historical financial facts** (transactions, account records, imports, reconciliations, investment valuations, historical balances/income/expense), (B) **user planning assumptions** (expected salary/expenses/savings rate/return/inflation, future purchases/recurring items), (C) **calculated projections** (projected net worth / balances / goals / retirement / cash flow / portfolio, scenario comparisons). A and B are independently editable facts; C is derived output, never written back over history. Projections run on a copy of assumptions, read history read-only.
11. **Imported transactions retain provenance; AI categorization retains provenance:** every imported row keeps its source identity (import batch, external id/hash, bank format) for dedupe + audit; every AI/rule categorization records who/what decided it (`ai_log`; deterministic rules are first-class).
12. **Duplicate detection is deterministic and reviewable:** the dedupe key (accountId + external id/hash) and matching are stable and reproducible; duplicates are surfaced for review, never silently merged.
13. **Integer-exact money end-to-end:** authoritative monetary amounts are integer minor units at every boundary (engine, schema, AI input slices, formatting); no floating-point arithmetic for money anywhere.

## Command vs query surface (the interface)

### Commands (mutations) — do the work
- `saveAccount`, `archiveAccount`
- `addTransaction`, `updateTransaction`, `deleteTransaction`, `splitTransaction`
- `categorize(transactionId, categoryId)` (user or rule/import-driven; accounts audit)
- `setBudgetMonth(year, month, categoryId, allocationCents, rollover)`
- `createGoal`, `addContribution`, `deleteContribution`, `setPlannedContribution`, `completeGoal`
- `importResult(stagedRows)` — runs validation + dedup + commit as one atomic store transaction
- `applyCategorizationRule(payeePattern, categoryId)` (+ impact report → preview only)

Each returns a `Result` (success + a deterministic `state snapshot` for optimistic UI, or a typed error with a caller-visible reason, e.g. `BalanceMismatchError`).

### Queries (derived) — read the state
- `balance(account, asOf?)`, `balancesAll(asOf?)`, `netWorthSeries(from,to)`
- `monthlyBuckets(categoryId, year, month)` → allocated/spent/carryover per envelope
- `budgetHealth(year, month)` → over/under per category
- `incomeVsExpense(year, month)`, `categoryRollup(year, month)`
- `goalState(goalId)` → progress, months-to-target, suggested contribution
- `availableToBudget()` (derived from money available across accounts, reconcilable)
- `transactions(filter)` — search/sort/page

Post-MVP: `projection(scenario)`, `scenarioCompare(a,b)`, `cashFlowSeries`.

The interface is deliberately **small**: dozens of behaviours reachable through a handful of typed commands and queries. That's **depth-as-leverage**.

## Internal structure (private, swappable, not part of interface)

The engine's *internals* can be small modular parts with their own **internal seams** (tested by the engine's own tests), as long as they stay behind the public interface:

- `money/` — `Money`, `Currency`, `parse/format`, split math.
- `ledger/` — transaction model, transfer linking, balance folding (b-tree / segmented fold ≥ fast balance at arbitrary dates), reconciliation.
- `budget/` — envelope algebra: allocation − spend ± carryover from rollover policies; overspend semantics; carryover snapshot.
- `goals/` — progress = currentSaved / target; suggested monthly = remaining / monthsLeft (data-driven, capped by `availableToBudget`).
- `import/` — column mapping, row validation, dedupe key, staging.
- `categorization/` — deterministic rules engine (payee glob/regex, order, `asOf`) — the fallback that always works even with no AI.
- `index/` — reverse indexes for fast search/joins over 10k rows.
- (`forecast/`, `report/` — post-MVP).

## Budgeting rules (rollover semantics, Actual-inspired)

- Each **(category, month)** has an `allocatedCents`, a `rollover` policy, and a computed `carryoverCents` from the prior month.
- `availableMonth = carried + allocated`; `spent = −sum(txn this month in category)`; `remaining = available − spent`.
- Rollover policies: `none` (surplus does not carry), `surplus_only` (carried forward up to ceiling), `full` (unspent always rolls). Overspend (`remaining < 0`) either caps carryover to zero or infects the next month depending on policy — decided and documented in Stage 1 tests.
- Ordering: months fold in sequence; `availableToBudget` surfaces how much of total available cash is uncontracted to any envelope/goal (the classic envelope "to budget" value).

## Error model

Typed errors, surfaced at the interface as explicit but actionable:
- `BalanceError` (violation of invariant 1/2),
- `CategoryCycleError`,
- `GoalDeadlineImpossible` (needs >100% of available each month — surfaced as a warning, not a silent clamp),
- `ImportValidationError` (per-row reasons),
- `UnsupportedCurrencyError` (multi-currency stretch).

Every error carries a user-facing `message` + machine `code` + where relevant affected index (for UI drills) — coexists with the guideline "errors state cause + fix".

## Testability shape (so TDD can bite)

- Engine is fully pure tests run against `FakeStore` **and** the real SQLite adapter (both cross the same seam → "the interface is the test surface").
- **State-model tests (property-based):** arbitrary sequence of `add txn → split → categorize → budget → rollover` must never break invariants and match a trivial slow reference implementation on balances.
- **Golden ledger tests:** a fixed checked-in transaction CSV → exact asserted `budgetHealth`, `netWorth` series, `goalState` snapshot.
- **Rollover policy table test:** each policy × (surplus/deficit × extended and depleted) yields the documented carryover.
- **Determinism test (fuzz):** same seed + same inputs ⇒ byte-identical output twice.
- Import uses `FakeImporter`/CSV with known columns for validation, repeat/dedupe.

Stage 1 eligibility of the engine: these tests pass before any UI exists.

## Engine acceptance scenario (must pass before UI)

The single end-to-end scenario that proves the core domain math before any UI work (full table in `docs/archive/stages/STAGE1_PLAN.md`):

**Start** checking $0. Salary +$5,000 checking; Groceries −$150 checking; Transfer −$1,000 checking/+$1,000 savings; Split −$100 checking into $60 dining / $40 entertainment.

**Asserted:** Checking $3,750 · Savings $1,000 · Net worth $4,750 · Budget spend Groceries $150 / Dining $60 / Entertainment $40 · Transfer spending $0 · Total ordinary spending $250. The $1,000 transfer must not create income, expense, or net-worth change; splits sum exactly to the parent.

Turn this into an automated engine test first (the acceptance is the first "golden" case).

## Fetched daily closing prices (holdings)
The Investments page can fetch daily closes from Twelve Data (`src/market/`, `src/app/investments/price-sync.ts`) for holdings that have a symbol. Prices are exact: the JSON close stays a string and goes through `UnitPrice.fromDecimalString`; nothing is converted or rounded. They reuse the `holding_prices` table (no schema change) and are INSERT-only: a date that already has a price (manual or fetched) is never overwritten, so manual prices always win. A quote whose currency differs from the holding's is flagged and not saved. A bar dated today in the exchange's time zone is skipped (the close is not final), so the latest price can lag by one day. The "last fetched" day is recorded unless a retryable problem (no internet, key, limit, unreadable reply) occurred; a permanent per-holding problem (unknown or ambiguous symbol, currency mismatch) is shown but does not cause a refetch on every visit. Bare US tickers are sent with `country=United States`. Each holding is all-or-nothing, and one failing symbol never blocks the others.
