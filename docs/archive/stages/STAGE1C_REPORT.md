# STAGE1C_REPORT.md — Stage 1C: Budget Engine + Rollover Semantics

> Stage 1C builds a pure, framework-independent monthly budgeting engine on top of
> the stable Stage 1B ledger. **No persistence, SQLite/OPFS, goals, projections,
> UI screens, charts, or AI were implemented.** Stopped for review before Stage
> 1F. Stage 1C is complete only because automated tests prove exact monthly
> spending, transfer exclusion, exact split-category attribution, overspending,
> all three rollover policies, deterministic multi-month rollover, and correct
> behavior after edits/deletes.

---

## 1. Files created (important)

```text
src/domain/budget/{month,rollover-policy,assignment,budget,errors,index}.ts  # engine
src/domain/ledger/ledger.ts        # [+2 additive month-scoped queries, same fold]
src/test/domain/budget/{month,rollover-policy,assignment,budget-calc,ledger-integration,property}.test.ts
src/test/domain/engine-purity.test.ts   # guard now also asserts the budget module
docs/archive/stages/STAGE1C_REPORT.md             # this report
```

No new dependencies were added (no property-testing library, no Radix, no DB).

---

## 2. Budget model

### Month representation
`BudgetMonth` (aka `Month`) in `src/domain/budget/month.ts` — a canonical, branded
`YYYY-MM` string. It is validated (rejects `2026-00`, `2026-13`, single-digit
months, leading/trailing whitespace, timestamps, and a date like `2026-01-01`).
Because it is fixed-width and zero-padded, **ordering is pure string comparison**
— no timezone, no `Date` arithmetic. `nextMonth` / `previousMonth` / `shiftMonth`
are pure calendar arithmetic (handling year boundaries).

### Assignment representation
`BudgetAssignment { categoryId, month, assigned: Money, rollover }` in
`assignment.ts`. It stores only authoritative, user-set inputs — **never** derived
values (spending/remaining/overspend/carry). `assigned` must be non-negative
exact Money; a rollover policy is required. Constructor (and `Budget.from`)
validate: non-empty category, valid month, valid policy, non-negative assignment.

### Result representation
`CategoryMonthResult` (in `budget.ts`) — calculated query output, never a stored
record:

| Field       | Meaning                                                |
|-------------|--------------------------------------------------------|
| `assigned`  | this month's allocation ($0 when there is no assignment) |
| `carryIn`   | rollover entering this month from the previous month's remaining |
| `available` | `assigned + carryIn`                                   |
| `spent`     | ledger-derived category spending this month (non-negative) |
| `remaining` | exact `available − spent` (may be negative)           |
| `isOverspent`| `remaining < 0`                                        |
| `overspent` | exact `remaining` when negative, else `$0`            |
| `rollover`  | effective policy governing this month                  |

### Rollover policies
`none` (carry always $0), `surplus_only` (`max(remaining,0)`), `full` (exact
remaining). All in the single function `rolloverCarry(policy, remaining)`.

**Carry timing (§8):** `carryIn(N) = rolloverCarry(policyOf(N−1), remaining(N−1))`.
A month's spending never influences its starting carry.

---

## 3. Spending integration

Budget `spent` comes **entirely** from the Stage 1B ledger — the engine never
re-classifies a transaction. The ledger's single `fold` was extended to also
bucket cleared category spending by calendar month, exactly along its existing
classification rules (expense-only; split *children* classify so the parent is
not double counted; transfers, income and opening balances excluded; cleared-only
— pending excluded). Two **additive** queries expose it without changing any Stage
1B semantics:

- `Ledger.categorySpendingByMonth(categoryId, month)` → the non-negative magnitude
  spent in that category and calendar month.
- `Ledger.categoryIdsSpendingInMonth(month)` → categories with any cleared expense
  that month (so spending without an assignment is never silently dropped).
- `Budget.from(assignments, ledger)` validates currency equality and duplicates,
  then every query re-derives on demand.

Tests confirm a `groceries −$150` → `spent $150`; a `$1,000` transfer and a
`+$5,000` salary and an opening balance each contribute **$0**; a `−$100` split →
dining `$60` / entertainment `$40` with no extra `$100`; a pending expense is
excluded (consistent with the ledger's cleared reporting).

---

## 4. Rollover semantics

Worked examples (assigned `$500` each month, `full`):

| Month | Outcome (full)      |
|-------|---------------------|
| Jan   | available 500, spent 400 → remaining **+100** |
| Feb   | carry +100, spent 650 → remaining **–50**     |
| Mar   | assigned 500, carry **–50** → available 450   |

| Policy          | February carry | March carry |
|-----------------|---------------:|------------:|
| `none`          |            $0  |        $0   |
| `surplus_only`  |         +$100  |        $0   |
| `full`          |         +$100  |       −$50  |

Policy table (§17) is locked as an automated test:

| Prev remaining | `none` | `surplus_only` | `full` |
|---------------|:-----:|:--------------:|:------:|
| +$100         |  $0   |    +$100       | +$100  |
| $0            |  $0   |      $0        |   $0   |
| −$100         |  $0   |      $0        | −$100  |

Overspending stays an exact negative Money (remaining `−$50` is never clamped);
only `surplus_only` clamps the *next month's* carry (and `none` always carries
zero).

---

## 5. Policy changes

**The policy attached to the previous month's budget assignment — equivalently the
nearest assignment at or before month N−1 — determines what leaves that month and
enters the next.** A later change does not retro-edict the earlier carry. Example
(locked by test): January `full` ends −$100; February changes to `none`; the −$100
still enters February (produced by January's `full`), while February's `none`
policy governs whether any of February's ending balance enters March (zero).

This is the model the brief endorsed; no deviation.

---

## 6. Missing assignments & boundary

- **No assignment in a month:** `assigned = $0`, but the category still receives
  its computed `carryIn` and reports its `spent` (§10) — rollover does **not**
  terminate because an assignment is absent. A `full` +$100 from January gives
  February `assigned 0 / carryIn +100 / available 100`.
- **First known month:** default carryIn = 0 (no invented historical rollover,
  §11). A category queried in a month before its earliest assignment reports
  carry $0.

---

## 7. Public engine API

`Budget.from(assignments, ledger)` returns an immutable engine (like `Ledger.from`)
with pure, deterministic queries — no giant mutable manager, no stored derived
state:

- `categoryForMonth(categoryId, month): BudgetResult`
- `categoryForMonths(categoryId, from, to): BudgetResult[]`
- `carryInto(categoryId, month): Money`
- `monthResults(month): BudgetResult[]` — per active category in the month
  (assigned at-or-before the month, plus any category with spending that month)
- `categories(): string[]`; `effectivePolicyFor(categoryId, month): RolloverPolicy`

---

## 8. Invariants now enforced in code

1. Assigned values use exact `Money` (BigInt minor units) arithmetic.
2. Spending comes from the authoritative ledger derivation (never re-classified).
3. Transfers never affect budget spending.
4. Income never affects budget spending.
5. Split parents are not double-counted.
6. Split-category spending is exact.
7. `available = assigned + carryIn`.
8. `remaining = available − spent`.
9. Rollover policy is deterministic (single `rolloverCarry`).
10. `none` carries zero.
11. `surplus_only` carries `max(remaining, 0)`.
12. `full` carries the exact remaining.
13. Missing assignment does not destroy legitimate rollover.
14. Duplicate `(category, month)` assignments are rejected.
15. Month boundaries are timezone-independent (`YYYY-MM`, string ordering).
16. Recalculation after edits/deletes requires no stored-balance correction.
17. Currency integrity: an assignment whose currency differs from the ledger's is
    rejected at `Budget.from` (also guarded by `Money` ops at every step).

---

## 9. Tests

**Total: 243 tests across 23 files** — the original **185 Stage 1A/B are
untouched and green**; Stage 1C adds **58 tests across 6 files**:

```text
month.test.ts            # Month validation, ordering, next/prev/shift, year boundaries
rollover-policy.test.ts  # policy table + every policy rule + validation
assignment.test.ts       # assignment construction & validation
budget-calc.test.ts      # core equations, §16 multi-month chain, §10/§11 missing,
                         #   §9 policy changes, §14 monthResults
ledger-integration.test.ts # §18 exact spend/transfer/income/split/pending,
                         #   §19 month filtering & year boundary, §20/§21 edit/delete
                         #   and assignment edits, §22/§23 duplicate + currency
property.test.ts         # §25 loops: none carry=0, surplus never<0, full carry
                         #   =prev remaining, identity equations, determinism
```

Major scenarios: exact monthly spending; transfer/income/opening/pending
exclusions; exact split attribution without parent double-count; overspend
exactness; all three policies; multi-month chains; missing assignments; policy
changes; month boundaries (incl. 2026-12-31→2027-01-01); duplicate rejection;
currency mismatch; edit/delete/assignment-change deterministic recomputation.

---

## 10. Verification

| Gate             | Result |
|------------------|--------|
| `npm run typecheck` | exit 0 (strict, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `verbatimModuleSyntax`, `noUnusedLocals/Parameters`) |
| `npm test`       | **23 files · 243 tests · 0 failures** |
| `npm run build`  | production build OK → static `dist/` (Vercel-ready) |

No `lint` script exists in `package.json`, so nothing to run per the brief; strict
typing was not weakened and no suppression directives were added to production
code.

---

## 11. Architectural changes

- **Additive ledger month-bucketing, no reverse.** The only prior-assumption touch
  is purely additive: the Stage 1B `fold` now also accumulates cleared category
  spending per calendar month and exposes the two month-scoped queries. No Stage
  1B *semantic* (income/spending/transfer/split/pending/balances/net worth) was
  altered — the full 185-test suite is unchanged and green.
- **Missing-assignment policy inheritance** is a new, documented decision (the
  nearest prior assignment's policy governs a gap month for carry-out), per the
  brief's call to define and test it. It chose the "do not terminate rollover"
  default.
Everything else (deep-module engine, integer money, derivation, seams, boundary
discipline) is unchanged and carried.

## 12. Exact next task (Stage 1F — NOT begun)

**Recommended: the SQLite-WASM + OPFS persistence spike (Phase 8)**, not savings
goals (Phase 6).

### Why the persistence spike now
The condition the brief sets — "enough authoritative domain data to test realistic
storage, migrations, export, restore, and reload behavior" — is now met. We have
three tested, immutable domain layers (`Money`, `Ledger`, `Budget`) whose inputs
(accounts, transactions, budget assignments) and derived outputs (balances, net
worth, category/month budget results) are all serializable to plain, deterministic
fact rows. A storage spike can finally prove round-tripping those exact values
(including the BigInt↔SQLite-INTEGER boundary documented in FINANCIAL_ENGINE.md)
through create→schema→write→reload→recover→query→export→restore→migrate. Deferring
it only postpones the riskiest unknown (does OPFS + WASM SQLite actually behave?)
until later, when more UI depends on it. It also unblocks the repository/query
seam the engine interface was designed around.

### Why not savings goals first
`availableToBudget()` — which goals need to be correct — is derived from money
available across accounts, and would itself benefit from a persistence-backed
store; and goals add domain surface before we know the storage real story. The
Phase 6 goal math is small and well-scoped enough to be quick **after** the
storage seam exists, and it will then be testable against both the fake and the
real store (the engine's dual-adapter goal).

Stopped after Stage 1C. Not beginning Stage 1F (nor savings goals) until you
approve.

---