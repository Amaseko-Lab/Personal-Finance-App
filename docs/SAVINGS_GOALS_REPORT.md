# SAVINGS_GOALS_REPORT.md — The Savings-Goals Domain (Stage 3)

> Stage 3 · Savings Goals. A small, deterministic, pure-TypeScript goals module
> (`src/domain/goals`) on top of the Money/Ledger foundation, plus production
> persistence (schema V3), backup/restore extension, and no UI. Builds directly
> on Stage 2's production Store. All quality gates green.

## 1. Chosen goal-progress model — explicit contributions (Option B)

**Progress derives from explicit per-goal contribution records, never from an
account balance.** Rationale:

- Multiple goals can share one savings account. Deriving every goal's progress
  from the *full* account balance would double-count the same money across
  goals — the failure mode the stage brief warns about (§5).
- Explicit records isolate each goal's funding exactly, support **signed**
  amounts (withdrawal/reallocation — a transfer of $500 between goals is a
  `−500` on A and a `+500` on B; the engine needs no special transfer model),
  and make multi-goal isolation structural: a contribution carries a `goalId`
  and contributions for other goals are excluded from a calculation, never
  leaked in.
- The ledger is deliberately NOT consulted: a checking→savings transfer does
  not reliably mean "Emergency Fund contribution" (§23 false attribution). If a
  stronger funding semantic is introduced later, an application action can
  *create* a contribution record from a ledger event — the domain stays pure.
- `accountId`/`categoryId` on a goal are **optional planning metadata only**
  (where funding is expected to come from; a budget line to automate later).
  The engine never infers progress from either, and a budget category is never
  implicitly a goal (§22) — Budget answers "how much do I intend to allocate
  this month"; Goal answers "how much progress exists toward this target".

**Documented limitation (§5/§21):** the architecture does not yet enforce
`Σ goal allocations ≤ available funds` globally — the engine has no
`availableToBudget` input and no account-balance coupling by design. The
invariant that *is* enforced: per-goal saved is the exact signed sum of that
goal's contributions. The global reconciliation belongs to the future
application/query layer.

## 2. Data model (authoritative inputs only)

```ts
// src/domain/goals/goal.ts
interface Goal {
  id: string;
  name: string;
  target: Money;            // exact, non-negative (zero target is valid)
  targetMonth?: Month;      // 'YYYY-MM', month precision — see §3
  accountId?: string;       // planning metadata, never authoritative progress
  categoryId?: string;      // planning metadata, never authoritative progress
}
interface GoalContribution {
  id: string;
  goalId: string;
  date: string;             // canonical 'YYYY-MM-DD' (ledger date model)
  amount: Money;            // SIGNED — withdrawal/reallocation/correction
}
```

No UI metadata (icons, colors, layouts) exists anywhere in the model. **No
derived value is ever stored** (§18/§26): saved, remaining, overfunded,
completion %, months remaining, required contribution, and completeness are
all recomputed by the engine from `(goal, contributions, asOfMonth)`. An
edit/delete of a contribution is just a new input set — no repair step.

Engine API (pure queries, no mutable manager — §19):

```ts
calculateGoal(goal, contributions, asOfMonth): GoalResult
calculateGoals(goals, contributions, asOfMonth): GoalResult[]   // isolated per goal
monthsRemaining(asOfMonth, targetMonth): number
monthAfter(asOfMonth, n): Month
```

`GoalResult = { progress: GoalProgress, planning: GoalPlanning }`:

- `GoalProgress`: `target`, `saved`, `remaining` (`max(target−saved, 0)`),
  `overfunded` (`max(saved−target, 0)` — exposed separately so negative
  "remaining" can never confuse callers; the underlying `saved` is **never
  capped**), `completionBps`, `isComplete`.
- `GoalPlanning`: `targetMonth?`, `monthsRemaining`, `isOverdue`,
  `requiredMonthlyContribution?` (exact Money; `undefined` when no valid
  planning period exists; zero for a complete goal — never negative).

## 3. Target-date semantics

- **Month precision** (`YYYY-MM`), reusing the budget module's validated,
  timezone-free, string-comparable `Month`. A `Date` object is never used;
  day-level deadlines add no planning value when the deliverable is a monthly
  contribution amount. Invalid months (`2026-13`, `2026-1`, timestamps) are
  rejected at construction.
- **Months-remaining rule (deterministic):** full contribution periods
  **after** the current month, **through** the target month inclusive —
  `2026-08 → 2026-12 = 4` (Sep…Dec). The current month is excluded: it is
  already underway, so its saving is not plannable as a full period; planning
  begins with the next full budget month (aligned with the budget UX). Tested
  at the current/target boundary and across year boundaries.
- **Overdue:** `asOfMonth >= targetMonth` while incomplete ⇒ `isOverdue`,
  zero periods, and **no** `requiredMonthlyContribution` (no division by zero,
  no invented deadline extension). A complete goal is never overdue.

## 4. Required monthly contribution — exact integer ceiling

`requiredMonthly = ceil(remaining.minorUnits / monthsRemaining)` in BigInt
minor units. **Ceiling guarantees the target is reached** — rounding down could
underfund by the leftover; e.g. remaining $800.00 over 12 periods ⇒ $66.67
(exact 66667 minor units), $1,000.00 over 3 ⇒ $333.34. No minor unit is ever
lost; a complete goal requires zero; a goal without a target month has no
required amount (`undefined` — none is invented).

## 5. Completion percentage — integer basis points

`completionBps = floor(saved × 10000 / target)` — a **presentation/query
value**, isolated from authoritative Money math. A **zero target is complete by
definition** and yields `10000` (never NaN/Infinity). Overfunded goals report
their true >10000 value.

## 6. Invariants locked by tests (§24)

1. target is exact Money, non-negative (negative rejected); zero target valid
2. contributions use compatible currency (mismatch typed
   `GoalCurrencyMismatchError`; Money ops independently reject cross-currency)
3. progress is derived — recalculation after edit/delete needs no stored repair
4. contributions never mutate a Goal; signed amounts change saved exactly
5. remaining/overfunded deterministic and complementary (property loop)
6. completed goals never require additional contribution (zero, not negative)
7. ceiling division never loses a minor unit; `required × periods ≥ remaining`
   and never over-requires by a full period (property loop)
8. contributions for other goal ids excluded (multi-goal isolation)
9. duplicate contribution identity rejected (`DuplicateGoalContributionError`)
10. timezone never touches goal dates/months (pure `YYYY-MM` / `YYYY-MM-DD`
    strings; no `Date` in the module)

## 7. Persistence (schema V3)

- **Migration V2→V3** (`PRAGMA user_version`, transactional, rollback-safe,
  additive only — no existing table or column edited): new `goals` and
  `goal_contributions` tables. Pre-release policy followed; migration history
  not rewritten (V1, V2 statements untouched).
- `goals`: `id PK, name, target_cents INTEGER (non-negative, i64-validated),
  currency, target_month TEXT nullable, account_id, category_id, created_at,
  updated_at`. `goal_contributions`: `id PK, goal_id FK → goals ON DELETE
  CASCADE, date 'YYYY-MM-DD', amount_cents INTEGER (signed), currency,
  created_at`.
- **Repositories** (`GoalRepository`, `GoalContributionRepository`) follow the
  existing Store patterns exactly: `list / get / create / update / upsert /
  delete` with `DuplicateRecordError` on duplicate create,
  `RecordNotFoundError` on missing update, contribution `create` validating
  the parent goal exists, `list(goalId?)` filtering, closed-store guards, and
  the i64 Money boundary (`MoneyOutOfRangeError`) on every write.
- **Goal deletion cascades its contributions transactionally** (FK) and never
  touches ledger transactions — goal records are planning/allocation metadata,
  not bank history. Tested.
- **Persistence acceptance (§31):** goal → persist → close → reopen → reload →
  rebuild `calculateGoal` ⇒ identical saved/remaining/percentage/required
  contribution, exact Money, month, and IDs — via both the re-seed path and the
  full backup→restore path.

## 8. Backup / restore (§30)

- `BackupData` gains **optional** `goals` and `goalContributions` arrays (exact
  minor-unit strings, no derived progress — asserted by test). The arrays are
  optional so a **pre-goals (v1) backup still validates and restores**; the
  backup format version deliberately stays **1** because the change is purely
  additive (restoring an old backup yields empty goal data, exactly what it
  contained).
- Validation extends with: goal shape/name/non-negative target/valid
  `targetMonth`/duplicate goal ids; contribution shape/valid date/duplicate
  ids/**references-existing-goal**; non-array sections rejected. All failures
  are typed `BackupError`s **before** any destructive write (replace-restore
  keeps the existing DB intact on failure — unchanged semantics).
- **Bug fixed en route:** `restoreBackup`'s clear phase used generic
  `transactions.delete()`, which throws `TransferIntegrityError` on transfer
  legs — restore into any store containing a transfer was broken. Legs are now
  removed as atomic pairs (`deleteTransfer`) before plain transactions. New
  test covers restore-with-transfers end to end.

## 9. Tests & verification

- **34 new domain tests** (`src/test/domain/goals/goals.test.ts`): validation,
  progress (zero/partial/exact/over/zero-target), contributions (signed,
  duplicate-id, cross-goal, currency, edit/delete recompute), months-remaining
  rule (boundary + year), planning (exact/ceiling/no-date/complete/overdue/
  one-period), multi-goal isolation + reallocation, property-style loops,
  and the §26 acceptance scenario.
- **9 new persistence tests** (`src/test/store/goals.test.ts`): repository
  CRUD + errors, cascade delete (ledger untouched), i64 boundary, dual-path
  persistence acceptance, backup export/restore, legacy-backup compatibility,
  malformed-goal rejection (5 malformed shapes, live data intact).
- **4 existing version assertions updated 2→3** (schemaVersion expectations in
  lifecycle/backup/migration tests) — no assertion weakened; migration tests
  now assert against `SCHEMA_VERSION`.
- **Full gates:** `npm run typecheck` 0 errors · `npm test` **36 files /
  348 tests, 0 failures** (305 → 348) · `npm run build` succeeds ·
  `npm run test:e2e` Playwright OPFS reload-durability passes (see §10).

## 10. Verification table

| Gate | Result |
|---|---|
| `npm run typecheck` | 0 errors (strict, noUncheckedIndexedAccess, exactOptional, verbatim, noUnused…) |
| `npm test` | 36 files / 348 tests · 0 failures |
| `npm run build` | production build succeeds → `dist/` |
| `npm run test:e2e` | OPFS reload-durability pass via the production Store |

## 11. Acceptance scenario (§26, locked as a test)

Emergency Fund: target $12,000.00 by `2027-08`; contributions $2,000 +
$1,500 + $500 ⇒ **saved exactly $4,000.00**, **remaining exactly $8,000.00**,
`isComplete = false`, `completionBps = 3333`, `monthsRemaining = 12`
(Sep 2026 … Aug 2027 inclusive), **required monthly = ceil(800000/12) =
$666.67 (66667 minor units)**, not overdue.

## 12. Deviations / architectural notes

- The brief's §9 offered "signed remaining"; **both** are exposed: clamped
  `remaining` + separate `overfunded` (cleaner for callers than a signed value
  whose meaning flips at completion).
- `STATUS` field on goals was considered and **omitted** (§3 "status if
  genuinely necessary") — completeness is derived; a stored status could drift.
- Budget coupling deferred: budgeting monthly savings *toward* a goal is a
  future composition (budget assignment ↔ contribution intent), not engine
  coupling.
- `availableToBudget`-based suggestion capping (STAGE1_PLAN Phase 6) is
  intentionally out of this stage — it belongs to the application/query layer
  once accounts + budgets compose.

## 13. Exact next task (NOT begun)

**Design-system foundation + application shell** (STAGE1_PLAN Phases 12–14):
lock token values, export TS/CSS vars, build the base primitives, and stand up
the AppShell — the Money/Ledger/Budget/Goals domains and the production Store
are now deep enough to support real UI without inventing backend semantics
inside components. Then the first transaction-management UI.
