# CURRENT_STATE.md — Stage 1C Complete

> Stage 0 / 0.5 (product + architecture) and Stage 1A (`Money`) and Stage 1B
> (transaction + ledger semantics) approved; **Stage 1C (budget engine + rollover
> semantics) is complete**. No persistence, CSV import, UI screens, projections,
> charts, or AI yet. **Next: Stage 2 — a decision between savings goals (Phase 6)
> and the SQLite-WASM + OPFS persistence spike (Phase 8).** See STAGE1C_REPORT §12.

## What Stage 1C produced

- **`src/domain/budget`** — a pure, framework-independent monthly budgeting engine
  on the stable Stage 1B ledger:
  - `month.ts` — canonical timezone-free `Month` (`YYYY-MM`), validation,
    ordering, `nextMonth`/`previousMonth`/`shiftMonth`.
  - `rollover-policy.ts` — `none | surplus_only | full` + the single deterministic
    `rolloverCarry(policy, remaining)`.
  - `assignment.ts` — authoritative `BudgetAssignment { categoryId, month,
    assigned, rollover }` (derived values never stored).
  - `budget.ts` — immutable `Budget.from(assignments, ledger)` with pure queries:
    `categoryForMonth`, `categoryForMonths`, `carryInto`, `monthResults`,
    `categories`, `effectivePolicyFor`.
  - `errors.ts` — typed budget errors (`InvalidMonthError`,
    `DuplicateBudgetAssignmentError`, …), reusing the money module's
    `CurrencyMismatchError` for cross-currency rejection.
- **Additive ledger extension** (`src/domain/ledger/ledger.ts`): the same single
  fold now also buckets cleared category spending by calendar month, exposed as
  `categorySpendingByMonth(categoryId, month)` and
  `categoryIdsSpendingInMonth(month)`. No Stage 1B *semantics* changed — the
  budget engine reuses the ledger's authoritative classification, never
  re-classifying a transaction.
- **Fully tested** — 6 new test files, +58 tests (243 total, of which the original
  185 are untouched and still green).

## Key decisions (Stage 1C)

1. **Month = `YYYY-MM`, no timezone.** Comparisons are pure string ordering.
2. **Derived results, never stored.** `CategoryMonthResult` (assigned, carryIn,
   available, spent, remaining, overspent) is query output only. Editing an
   assignment or a ledger transaction re-derives automatically — no repair.
3. **Rollover equations (exact):** `available = assigned + carryIn`;
   `remaining = available − spent`. `carryIn(N) = rolloverCarry(policyOf(N−1),
   remaining(N−1))` — spending never affects a month's starting carry.
4. **Missing assignment:** still `assigned = 0` while rollover continues into the
   month; the first known month carries zero (no invented history).
5. **Policy changes:** the policy attached to the *previous* month's assignment
   (nearest at-or-before N−1) governs what leaves it — a late `none` change does
   not erase an earlier `full` overspend as it enters the next month.
6. **Duplicates & currency:** duplicate `(category, month)` rejected; assignment
   currency must match the ledger (single-currency MVP).
7. **No YNAB extras** — no age-of-money, credit-card categories, group funding,
   debt planners, or auto-assignment were added (scope control).

## Verification (all green)

- `npm run typecheck` → 0 errors (strict, `noUncheckedIndexedAccess`,
  `exactOptionalPropertyTypes`, `verbatimModuleSyntax`, `noUnusedLocals/Parameters`).
- `npm test` (vitest run) → **23 files, 243 tests, 0 failures** (Stage 1A/B: 17
  files / 185 tests — unchanged; Stage 1C adds 6 files / 58 tests).
- `npm run build` → production build succeeds → static `dist/` (Vercel-ready).
- Engine purity verified: `src/domain/**` (now incl. `budget/`) imports no React /
  browser / Vite / DB / Graphify / UI.

## Files (important)

```text
src/domain/budget/{month,rollover-policy,assignment,budget,errors,index}.ts
src/domain/ledger/ledger.ts                      # +2 additive month-scoped queries
src/test/domain/budget/{month,rollover-policy,assignment,budget-calc,ledger-integration,property}.test.ts
docs/STAGE1C_REPORT.md                            # full Stage 1C report
```

## Next recommended task (Stage 1F — NOT started)

**The SQLite-WASM + OPFS persistence spike (Phase 8)** — recommended over savings
goals (Phase 6) now, because an authoritative `Money`/ledger/budget domain exists
to exercise realistic storage, migrations, export/restore/reload. Rationale and
the alternative (savings goals) are in `docs/STAGE1C_REPORT.md §12`.

Stop here for review before Stage 1F.