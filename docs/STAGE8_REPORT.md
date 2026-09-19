# Stage 8 Report — Budget Application UI

## Scope

Stage 8 is complete. It covers the monthly budget application UI over the
existing Stage 1C budget engine: a month-addressable `/budget` page, inline
assignment editing with rollover policy, domain-defined rollover carry,
authoritative ledger spending composition, transaction drill-through /
auditability, and the loading / empty / error / accessibility / keyboard /
responsive states. **Stage 9 work was not begun.**

## Delivered behavior

- `/budget` renders a real month-addressable page (replacing the placeholder):
  a header month label with Previous / Next / "This month" navigation and one
  envelope row per category.
- **Composition is authoritative.** `loadBudgetMonth` reads ledger,
  assignments, and categories once and delegates every equation to the pure
  `Budget` engine: `available = assigned + carryIn`, `remaining = available −
  spent`, `overspent = remaining` when negative. React never derives a budget
  amount. A single `reload` path re-reads the Store after any mutation, so what
  is rendered is what is persisted.
- **Assignment mutation is atomic and validated.** `saveAssignment` invokes
  `createBudgetAssignment` (non-negative, currency-consistent) and `upsert`s on
  the natural `(categoryId, month)` key; `resetAssignment` deletes the row.
  Rollover policy lives on each monthly assignment and is edited inline from the
  same editor.
- **Rollover is domain-defined.** Carry-in into a month is always
  `rolloverCarry(policyOf(prev), remaining(prev))`, inheriting the nearest
  prior assignment's policy for missing months, carrying zero before the
  earliest known month, and never inventing history. A prior surplus carries
  per the selected policy; a prior deficit guides `full` / `none` /
  `surplus_only`. Verified end-to-end at the component boundary.
- **Spending is authoritative ledger output.** `spent` reflects only cleared
  expenses in that calendar month for that category (including split children),
  mirroring `Budget.spent`. Income, transfers, opening balances, and pending
  transactions are excluded.
- **Drill-through / auditability.** Clicking a month's Spent value opens a panel
  listing every transaction that produced it — date, memo, and exact
  contribution — reusing the ledger's classification rule so the panel total
  reconciles to the row. Only the selected month is enumerated.
- **States:** loading skeleton (`aria-busy`), an honest empty state, an explicit
  error note on load failure, labelled controls, a real (keyboard-focusable)
  drill button, Enter-to-commit assignment editing, and a single-DOM responsive
  reflow below 1024px (verified free of horizontal overflow at 360px). Rows are
  rendered only for the month actually selected — while a newly-chosen month's
  reload is in flight (or the first load is pending) the page shows the loading
  skeleton rather than the previous month's rows under the new month's heading
  (a stale-month render gate; money values are never wrong — the model stays
  internally consistent).
- **Status is labelled, never colour alone:** `no assignment`, `overspent`,
  `exhausted`, `carried deficit`, `no spending`, `available`.

## Application / query composition

- **`src/app/budget/query.ts` — `loadBudgetMonth(store, selected)`** is the single,
  authoritative read path. It fetches the Store's facts
  (`accounts`, `transactions`, `budgetAssignments`, `categories`) in one
  `Promise.all`, composes `Ledger.from(accounts, transactions)` then
  `Budget.from(assignments, ledger)`, and maps `Budget.monthResults(selected)`
  into `BudgetRow`s — adding each category's `name`, `archived` flag,
  exact-month `assignment`, and `policySourceMonth` (nearest prior assignment)
  from its history. It returns `{ month, currency, rows, transactions }`; the
  audit `transactions` are the very facts the rows were composed from, so the
  drill can never disagree with the rows. React performs no arithmetic here.
- **`src/app/budget/commands.ts`** — `saveAssignment` builds a validated
  `BudgetAssignment` (`createBudgetAssignment` rejects malformed month /
  negative amount, `assertRolloverPolicy` rejects an unknown policy) then
  `store.budgetAssignments.upsert`s on the natural `(categoryId, month)` key;
  `resetAssignment` deletes exactly that row. Both are single-statement and
  atomic (a closed store fails with no partial write).
- **`src/app/budget/useBudget.ts`** — the only mutable screen state: `selected`
  month and `drillCategoryId`. It owns the single `reload` path (re-reads the
  Store and re-derives after any mutation, so rendered == persisted), the
  timezone-free Prev / Next / This-month navigation, and the month-scoped
  write/clear handlers.
- **`src/app/budget/spending-query.ts`** — `categorySpendingTransactions`
  enumerates the cleared expenses behind `spent` for one category+month using
  the ledger fold's exact rule (un-split `categoryId`, or any split child's
  `categoryId`; split children contribute their signed amount; pending and
  non-expense rows excluded; calendar-month scoped), sorted deterministically.
  Each line carries its exact contribution; the panel total reconciles to the
  row's `spent` (asserted).
- **`src/app/budget/BudgetRoute.tsx` / `BudgetPage.tsx`** — the route threads the
  Store-backed `useBudget` result into `BudgetPage`, which renders only `row.*`
  values (no equations) and gates the table on `model.month === selected`, so a
  newly-selected month never shows the previous month's rows.

## Budget Application UI architecture

The budget screen follows the app-wide local-first pattern (feature-local
command/query + authoritative reload) layered, outermost to innermost:

- **Route / presentation** — `App.tsx` routes `/budget` to `BudgetRoute`, which
  pulls the shared Store from `StoreProvider`, drives `useBudget`, and renders
  `BudgetPage` (semantic table, labelled controls, `BudgetPage.css` single-DOM
  responsive reflow). `BudgetPage` is purely presentational: it reads `row.*` /
  `model.*` and never recomputes an amount.
- **Hooks (React state)** — `useBudget` owns the only two mutable values on the
  screen (`selected` month, `drillCategoryId`), the single `reload` path, and the
  month-scoped write/clear handlers. React state holds *which* month to show,
  not *what its numbers are*.
- **Feature-local services** — `query.ts` (compose + map the model over Store
  facts), `commands.ts` (validated, atomic mutations), `spending-query.ts`
  (audit drill over the ledger's own rule), `month-label.ts` (label formatting).
  These are thin: they assemble inputs and marshal results but contain no
  financial equations.
- **Pure domain (unchanged Stage 1B/1C)** — `Budget` / `Ledger` /
  `rollover-policy` / `assignment` / `month` own every equation and invariant;
  `src/domain/budget` was not modified by Stage 8.
- **Store (data authority)** — the single persistence boundary; the query path
  reads all facts in one `Promise.all`, and mutations are committed through the
  app-layer commands.

Boundaries that hold throughout: React never derives a budget amount; derived
budget values are never persisted (no schema change in the commit); every
displayed number is reproducible from Store facts via the pure engine; a single
`reload` after each mutation guarantees rendered == persisted; month identities
are timezone-free `YYYY-MM`; the screen is one accessible DOM at every viewport.

## Rollover / carry semantics

A category's months fold forward in deterministic calendar order
(timezone-free `YYYY-MM`; no `Date`). A month's carry-in comes from the
**previous** month's ending `remaining` — never from that month's own spending:

`carryIn(N) = rolloverCarry(policyOf(N−1), remaining(N−1))`

- **Policies** (`rollover-policy.ts`, the single deciding place):
  `none` → carry is always `$0`; `surplus_only` → `max(remaining, 0)` (surplus
  rolls, overspend does not); `full` → the exact `remaining` (surplus and
  overspend both roll). A surplus is never clipped; a negative is floored to
  zero exactly where the policy requires (`none`, `surplus_only`).
- **Effective policy source** — `policyOf(N−1)` is the **nearest assignment at
  or before** month N−1. A month without its own assignment inherits the most
  recent prior policy; when no assignment exists at or before N−1, `carryIn = 0`
  — the earliest known month starts fresh and historical rollover is **never
  invented**.
- **Deficit carry is locked to `full`** (`policyCarriesDeficit`): only `full`
  carries a negative ending balance forward; `none` / `surplus_only` never
  propagate debt, so an unmanaged overspend cannot silently accumulate. A
  carried deficit renders as negative `carryIn` and the `carried deficit` status
  badge (visible, not hidden). Under `full` a deficit persists forward until a
  later month replenishes it — the explicit meaning of *include overspend*.
- **Exact and derived**: the fold is a single deterministic pass of integer
  `Money` (BigInt), category-scoped; every month's `assigned` (or `$0`),
  `carryIn`, `available = assigned + carryIn`, `spent`, `remaining = available −
  spent`, and `isOverspent` is recomputed per query and **never stored**. The
  screen reads only `row.carryIn` / `row.rollover` / `row.isOverspent` and never
  re-implements the fold.

Verified at the domain boundary (`budget-calc`, `rollover-policy`,
`ledger-integration`: surplus carry chains, deficit roll, missing-assignment
inheritance, earliest-zero, any deficit clipped under `surplus_only`) and through the
application (`budget-query`: Dec→Jan carry `10001n` under `full`, inherited
`policySourceMonth`; `budget-assignments`: revert → `surplus_only` inherited;
`budget-ui`: prior surplus `+$40.00` carries into the selected month).

## Transaction drill-through / auditability

Every month's **Spent** cell is a real, keyboard-reachable `<button>`
(`aria-label` names the amount and category). Activating it opens the audit
panel for that category and month, listing the exact transactions and
contributions behind `spent`:

- **Classification reuses the ledger fold's exact rule** (`spending-query.ts`
  `categorySpendingTransactions`, over the same `model.transactions` the rows
  were composed from): a cleared `expense` whose calendar month matches
  (`tx.date.slice(0, 7) === month`) and whose category is the target — the
  un-split `categoryId`, **or** any split child's `categoryId`. Split children
  contribute their **signed amount**; an un-split expense its signed parent
  amount;
  pending and non-expense rows are excluded; only the selected month is
  enumerated. The list is sorted deterministically (`compareTransactions`).
- **Auditability**: each line shows the transaction `date`, `memo` (or
  `Untitled`), and its **exact** integer-`Money` contribution — so a reviewer
  can reproduce `spent` line by line. The panel heading names the category and
  month; an honest empty message renders when nothing produced the amount; a
  labelled **Close** button dismisses it.
- **Reconciliation invariant**: because the drill is a separate derivation under
  the same rule as `Budget.spent`, the **magnitude of the sum of its (signed)
  contributions equals the row's `spent`** for that category+month — asserted for
  all-charge months (e.g. un-split −10 + split food child −20 → `3000n`) and,
  after independent review, also when a category-month **mixes signs** (a
  positive-magnitude refund or an opposite-sign split child nets against charges
  exactly as the ledger does, e.g. `|−10 + +3| = 7.00`). Contributions keep their
  sign so the audit trail shows a refund offsetting a charge.
- The panel only renders while the model matches the selected month (same
  stale-month gate as the table).

Verified by `budget-spending-query.test.ts` (contributions, split-child
signed contributions, month scoping, pending/transfer/income exclusion, reconcile-to-budget
`3000n`), `budget-ui.test.tsx` (drill shows the in-month dates, excludes the
prior month's transaction), and `e2e/budget.spec.ts` (drill lists the contributing
`Seed groceries`; never `Seed transfer` / `Seed salary`, in the production OPFS
build).

## Account / transaction semantics preserved

All Stage 1B/1C invariants are untouched and re-verified through the existing
ledger and budget domain suites: integer-minor-unit money throughout, no float
in any budget arithmetic, deterministic calendar month math (no timezone), and
derived budget values that are never stored.

## Verification coverage

**Unit / application** — `src/test/app/`:
- `budget-query.test.ts` — exact carry-in, available, spent, remaining across a
  year boundary; missing-assignment month; repeat-query stability.
- `budget-commands.test.ts` — save/reset; negative and wrong-currency amounts
  rejected; unrelated categories unchanged.
- `budget-spending-query.test.ts` — drill classification: un-split, split
  children (signed contributions), month scoping, and pending / transfer / income
  exclusion.

**Store / integration** — `src/test/store/budget-assignments.test.ts`:
persistence + read-back of an assignment and its rollover policy, archived-category
assignment retention, income-not-counted-as-spending, and write atomicity.

**Component** — `src/test/app/budget-ui.test.tsx` (over a real in-memory Store):
month heading + one row per category; deterministic month navigation across a
year boundary; exact assignment save with authoritative reload; invalid-value
field error; clear-to-zero; labelled overspent status not colour alone; a prior
surplus carrying into the selected month via domain rollover; and the three
independent-review state branches — accessible loading skeleton, no stale-month
rows under a newly-selected month, and the load-error note on read failure.

**Production E2E** — `e2e/budget.spec.ts` (6) against `vite preview` + OPFS:
the table column model and compact semantic cell placement are consistent (header
and body cells 1:1); authoritative
spent from cleared expenses (pending / transfer / income excluded); assignment
edit persists and survives a page reload; drill-through enumerates only the
contributing month; compact 360px viewport has no horizontal overflow; keyboard
reaches the assigned field and commits with Enter. `e2e/shell.spec.ts`
now asserts the real `/budget` page rather than the placeholder.

## Defects found and fixed during Stage 8

- Corrected a table column-count mismatch (7 header columns vs 6 body cells —
  the editor folds Assigned + Rollover into one cell) to 6 header columns, and
  replaced positional responsive grid selectors with explicit `data-budget-cell`
  mapping so the compact category, assignment, carry, spent, remaining, and
  status cells retain their intended grid areas.
- Removed a stale `.meridian-budget__row--open` rule left over from an earlier
  row-highlight design.
- Removed an unused exported helper (`monthKeyFrom`) from `month-label.ts`.
- Scoped ambiguous component-test queries to the category row and to wait for
  the loaded table (the initial heading renders before Store facts resolve).

## Independent-review repairs (REQUIRED, in scope)

An independent reviewer per `docs/VERIFICATION_PROTOCOL.md` surfaced REQUIRED
items, all repaired within the stage boundary (rendering / test truth — no
domain change, no schema change, no test weakened):

- **A stale-month render gate** (`BudgetPage.tsx`): rows are now rendered only
  when `model.month === selected`; while a newly-chosen month's reload is in
  flight the page stays on the loading skeleton instead of showing the previous
  month's rows under the new month's heading. Money values are never wrong (the
  model is internally consistent) — this prevents displaying the prior month's
  table during the transition. (The reviewer's report independently classified
  this pre-fix behavior as its FOLLOW-UP.)
- **Loading-state component test**: asserts the `aria-busy` skeleton is shown
  while the first month is still resolving.
- **Stale-month regression test**: with `selected` = 2026-02 and a stale 2026-01
  model while loading, the skeleton is shown and no table is rendered.
- **Load-error component test**: with the authoritative budget read forced to
  reject, the page surfaces the `ErrorNote` ("We couldn't load your budget" +
  reload hint) rather than rows.
- **Drill-through mixed-sign reconciliation** (the reviewer's REQUIRED finding,
  reproduced by its two adversarial tests): `Budget.spent` is the ledger fold's
  **net-then-magnitude** per category-month (signed sum per
  `ledger.ts:377-385,423-429`), but the drill summed per-transaction
  *magnitudes*, so a category-month mixing a refund/opposite-sign split child
  with a charge over-stated the audit total (e.g. `|−10.00 + +3.00| = 7.00` is
  the authoritative `spent`, but the old drill showed 13.00). Fixed
  (`spending-query.ts`): each contribution now keeps its **signed** amount
  (split children signed, un-split the parent's signed amount), the drill only
  renders its sum's **magnitude**, and the sign-aware `MoneyText` shows a refund
  in positive tone — so the panel reconciles to `spent` under mixed signs.
  Regression tests added for both the un-split and the split-child mixed-sign
  cases, each asserting the authoritative `Ledger.categorySpendingByMonth` value
  and the drill's magnitude-of-sum reconciliation.

These repairs were applied on top of the Stage 8 commit
`05637335587402964` and are included in the follow-up repair commits; all full gates were re-run green after the production,
test, and E2E repairs landed (see Final gates). The later documentation-only
wording repair was verified with `git diff --check` and did not change
production behavior. The six FOLLOW-UP findings (e.g. misnamed
`budget-commands` test, optional drill "uncleared excluded" hint,
split-predicate extraction) are outside Stage 8 scope and were **not** repaired.

## Final independent verification

A fresh narrow verifier re-inspected the repaired report and `CURRENT_STATE.md`
after the documentation repair. It confirmed that the three stale current-
behavior descriptions now state signed split-child / un-split contributions,
that net-then-magnitude remains the authoritative category-month rule, that
historical magnitude wording is clearly limited to the old defect narrative,
and that no new BLOCKER or REQUIRED finding was introduced.

- Original financial REQUIRED: mixed-sign drill-through reconciliation; fixed
  in `spending-query.ts` with signed contributions and two adversarial tests.
- Documentation REQUIRED: stale current-behavior "own magnitude" wording;
  fixed in this report without production changes.
- Narrow re-verification verdict: **`PASS — Stage 8 satisfies the approved
  acceptance boundary.`**
- Post-documentation verification: `git diff --check` — PASS; the full gates
  below remain the measured results for the repaired implementation.

## Post-baseline reconciliation repair

A read-only reconciliation of the committed Stage 8 baseline confirmed that the
compact row's six body cells were being assigned responsive grid areas from the
wrong positional selectors: the carry selector began at `nth-child(4)` even
though carry is body cell 3, and the trailing status selector targeted a
nonexistent seventh cell. The repair adds explicit `data-budget-cell` semantics
to the rendered cells and maps those semantics directly to the compact grid
areas. No budget equations, ledger classification, persistence schema, or
financial meaning changed.

The existing production column-model regression was strengthened to wait for the
data-bearing row and assert the complete semantic-to-grid-area mapping at a
360px viewport. The regression was observed RED against the old mapping and
GREEN after the repair. The stale `CURRENT_STATE.md` statement about a missing
repo-root `AFK_KANBAN_EXECUTION_POLICY.md` was removed after direct repository
inspection confirmed that file was absent. The untracked Stage 9 audit report
and alternate Playwright configuration were preserved outside the repository
and explicitly removed; neither is part of the Stage 8 baseline.

## Deferred limitations / follow-ups

- Playwright runs Chromium only; mobile is a compact viewport, not a real-device
  browser (pre-existing).
- The `?seed=1` / `?forceBootFailure=1` boot switches remain in the production
  bundle (pre-existing).
- The budget page's default visible month is the caller's local current month —
  used only to choose the initial view; all budget equations and month math stay
  timezone-free and deterministic.
- No budget performance threshold is defined; a large ledger was not benchmarked
  here (consistent with the other screens).
- Import streaming, delete-confirmation UX, and `npm audit` remain deferred from
  earlier stages.

## Final gates

- `npm run typecheck` — PASS.
- `npm test` — PASS, **53 files / 513 tests**.
- `npm run build` — PASS.
- `npm run test:e2e` — PASS, **23 Chromium tests**.
- `git diff --check` — PASS.

All gates above were re-run **after** the independent-review repairs landed
(including the drill mixed-sign reconciliation); the counts reflect the
committed repaired baseline.

## Status

Stage 9 has not begun. The Stage 8 commit `05637335587402964` plus the
follow-up repair commits (stale-month render gate and three state-branch tests,
the drill mixed-sign reconciliation, the final documentation consistency fix,
and the responsive semantic-cell mapping reconciliation) are the only Stage 8
changes. Builder-side findings: 0 BLOCKER / 0 REQUIRED /
6 FOLLOW-UP (deferred). The original independent verification's single
REQUIRED (drill-through mixed-sign reconciliation) was repaired and accepted
with adversarial regression tests. The subsequent documentation REQUIRED
(stale current-behavior magnitude wording) was corrected without production
changes. A fresh narrow independent re-verification returned **`PASS — Stage 8
satisfies the approved acceptance boundary.`** The repaired baseline is
committed. No Stage 9 work has begun.
