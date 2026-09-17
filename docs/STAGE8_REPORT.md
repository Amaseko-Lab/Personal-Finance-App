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
  reflow below 1024px (verified free of horizontal overflow at 360px).
- **Status is labelled, never colour alone:** `no assignment`, `overspent`,
  `exhausted`, `carried deficit`, `no spending`, `available`.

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
  children (own magnitude), month scoping, and pending / transfer / income
  exclusion.

**Store / integration** — `src/test/store/budget-assignments.test.ts`:
persistence + read-back of an assignment and its rollover policy, archived-category
assignment retention, income-not-counted-as-spending, and write atomicity.

**Component** — `src/test/app/budget-ui.test.tsx` (over a real in-memory Store):
month heading + one row per category; deterministic month navigation across a
year boundary; exact assignment save with authoritative reload; invalid-value
field error; clear-to-zero; labelled overspent status not colour alone; and a
prior surplus carrying into the selected month via domain rollover.

**Production E2E** — `e2e/budget.spec.ts` (5) against `vite preview` + OPFS:
authoritative spent from cleared expenses (pending / transfer / income excluded);
assignment edit persists and survives a page reload; drill-through enumerates
only the contributing month; compact 360px viewport has no horizontal overflow;
keyboard reaches the assigned field and commits with Enter. `e2e/shell.spec.ts`
now asserts the real `/budget` page rather than the placeholder.

## Defects found and fixed during Stage 8

- Corrected a table column-count mismatch (7 header columns vs 6 body cells —
  the editor folds Assigned + Rollover into one cell) to 6 header columns, and
  realigned the responsive grid `nth-child` mapping so the `status` cell keeps
  its grid area (it was previously unplaced in the stacked layout).
- Removed a stale `.meridian-budget__row--open` rule left over from an earlier
  row-highlight design.
- Removed an unused exported helper (`monthKeyFrom`) from `month-label.ts`.
- Scoped ambiguous component-test queries to the category row and to wait for
  the loaded table (the initial heading renders before Store facts resolve).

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
- `npm test` — PASS, **53 files / 508 tests**.
- `npm run build` — PASS.
- `npm run test:e2e` — PASS, **22 Chromium tests**.
- `git diff --check` — PASS.

## Status

Stage 9 has not begun. The Stage 8 commit is the only change this run produced;
the independent verification and documentation are complete.