# CURRENT_STATE.md — Stage 1G (Persistence Spike) Complete

> Stage 0 / 0.5 (product + architecture), Stage 1A (`Money`), Stage 1B
> (transaction + ledger semantics), and Stage 1C (budget engine + rollover
> semantics) are approved. **Stage 1G — the SQLite-WASM + OPFS persistence
> spike (Phase 8) — is complete and recommends ADOPT WITH CONSTRAINTS.** No
> production persistence, CSV import, UI screens, projections, charts, or AI
> yet. **Next: the production repository implementation.** See
> `PERSISTENCE_SPIKE_REPORT.md`.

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

## What Stage 1G (persistence spike) produced

- **`src/persistence/`** — a self-contained persistence spike behind the clean
  repository seam (`SqliteConnection` + account/transaction/budget-account
  repositories). Domain modules (`Money`/`Ledger`/`Budget`) are untouched and
  never import SQLite/OPFS. Two backends share one seam: a Node in-memory
  backend (Vitest) and a **Web Worker on the OPFS `opfs-sahpool` VFS** (browser).
  Official `@sqlite.org/sqlite-wasm` v3.53.0.
- **Proven:** exact `bigint` ↔ 64-bit `INTEGER` money round-trip (Option A);
  schema migrations V1→V2 via `PRAGMA user_version` (run-once, rollback-safe);
  atomic saves (transfer legs + split parent/children); FK + constraints; logical
  JSON export/restore; and **browser reload durability** (Playwright, real
  Chromium, backend `opfs-sahpool`). Acceptance dataset re-derives identical
  balances/net worth/income/spending/categories/budget before and after
  persistence. 10k transactions ≈ 450 ms insert / 125 ms load / 10 ms ledger.
- **Quality gates green:** typecheck 0 errors · **266 tests** (243 existing
  untouched + 23 new persistence) · production build (worker + `sqlite3.wasm`
  emitted) · Playwright reload test pass.

## Next recommended task (Stage 2 — NOT started)

**The production repository implementation** — turn the spike's repository layer
into the real `Store` the engine interface is written against (wire the write path,
add remaining MVP repos: categories, goals), plus the primary backup/export and
private-mode/eviction detection UX. See `PERSISTENCE_SPIKE_REPORT.md` §18.

Stop here for review before Stage 2.