# CURRENT_STATE.md — Stage 3 (Savings-Goals Domain) Complete

> Stage 0 / 0.5 (product + architecture), Stage 1A (`Money`), Stage 1B (ledger
> semantics), Stage 1C (budget engine + rollover), Stage 1G (SQLite-WASM + OPFS
> **persistence spike**), Stage 2 (the production persistence Store) and
> **Stage 3 — the savings-goals domain + goal persistence — are complete.**
> Next: **design-system foundation + application shell**, then the first real
> transaction-management UI. See `docs/SAVINGS_GOALS_REPORT.md`.

## What Stage 3 produced

- **`src/domain/goals/**` — the pure savings-goals domain** (React/db/OPFS-free,
  exact BigInt Money):
  - `goal.ts` — authoritative `Goal` (id, name, exact non-negative target,
    optional `YYYY-MM` target month, optional account/category **planning
    metadata**) and `GoalContribution` (id, goalId, `YYYY-MM-DD` date, **signed**
    exact Money). Progress model: **explicit contributions (Option B)** — never
    an account balance (multiple goals sharing one account would double-count).
    Duplicate contribution ids rejected; cross-goal leakage structurally
    impossible; currency mismatches typed.
  - `progress.ts` — pure query engine: `calculateGoal` / `calculateGoals` /
    `monthsRemaining` / `monthAfter`. Derived `GoalProgress` (exact `saved`,
    clamped `remaining`, separate `overfunded`, integer-basis-point
    `completionBps`, `isComplete`) and `GoalPlanning` (months-remaining rule:
    **current month excluded, target month included**; overdue; **ceiling**
    `ceil(remaining/periods)` required monthly contribution in BigInt — never
    underfunds). No derived value is ever stored.
- **Schema V3 + goal repositories** — additive migration (transactional,
  rollback-safe); `goals` + `goal_contributions` tables (signed contribution
  amounts; FK cascade); `GoalRepository` / `GoalContributionRepository` in
  `src/store/repositories.ts` following the existing create/update/upsert/
  delete semantics exactly. Goal deletion cascades contributions
  transactionally and never touches the ledger.
- **Backup/restore extended** — optional `goals` / `goalContributions` backup
  sections (format version stays 1; additive ⇒ pre-goals backups still restore);
  full validation (duplicate ids, references, negative targets, invalid months);
  **fixed a real pre-existing restore bug**: the clear phase now removes
  transfer legs as atomic pairs (`deleteTransfer`) instead of tripping
  `TransferIntegrityError` on any store containing a transfer.

## Key decisions (Stage 3)

1. **Explicit contributions, not linked-balance progress** — the only model
   that avoids double-counting shared accounts; supports withdrawal/
   reallocation via signed amounts.
2. **Month-precision target dates** (`YYYY-MM`, the budget `Month` model) —
   no `Date`, no timezone; monthly planning needs no day precision.
3. **Ceiling rounding for required contributions** — guarantees the target is
   reached; never rounds a goal underfunded.
4. **Zero-target goals are complete** (10000 bps) — no NaN/Infinity anywhere.
5. **Global `Σ allocations ≤ available funds` is documented as NOT yet
   enforced** — it belongs to the future application/query layer; the engine
   enforces per-goal exactness only.

## Verification (all green)

- `npm run typecheck` → 0 errors (strict).
- `npm test` → **36 files / 348 tests, 0 failures** (305 inherited + 34 domain
  goals + 9 goal-persistence; 4 schema-version assertions updated 2→3).
- `npm run build` → production build succeeds → `dist/`.
- `npm run test:e2e` → Playwright OPFS reload-durability **pass**.

## Files (important)

```text
src/domain/goals/{goal,progress,errors,index}.ts
src/test/domain/goals/goals.test.ts        # 34 tests
src/test/store/goals.test.ts               # 9 tests
src/persistence/{schema,migrations}.ts     # V3 (additive)
src/store/{repositories,store,row-mapping,backup,index}.ts  # goal repos + backup
docs/SAVINGS_GOALS_REPORT.md               # full Stage 3 report
```

## Next recommended task (Stage 4 — NOT started)

**Design-system foundation + application shell** (token values locked, base
primitives, AppShell + navigation). The authoritative MVP domain and the
persistence layer are deep enough to support real UI without inventing backend
semantics inside components. Then the transaction-management UI (the first real
screen over the Store).
