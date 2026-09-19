# Stage 9 Report — Savings Goals Application

## Status

Stage 9 is complete against the approved acceptance boundary. Stage 10 has not
begun.

## Approved product decision

The Stage 9 available-funds metric uses Option 1 from the product decision
provided in the Stage 9 execution brief. The composition is application-layer
code, not a goal-domain rule:

```text
L = sum of cleared balances from non-archived checking, savings, and cash accounts
B_remaining(m) = sum of selected-month Budget.monthResults(m)[].remaining
G = sum of calculateGoals(...).progress.saved across all goals

availableToBudget = L - B_remaining(m) - G
availableCapacity = max(availableToBudget, 0)
```

`availableToBudget` is authoritative, signed, and never clamped. Negative
values remain visible and auditable. `availableCapacity` is a separate,
non-negative application guidance value for actions such as additional
allocation or deadline guidance; it does not replace the signed result.

The decision intentionally excludes investment, credit, liability, archived,
and pending account facts. Budget remaining is signed, so overspending is not
clamped before composition. Goal saved amounts are exact signed values:
positive contributions reserve funds, negative contributions release funds,
and saved amounts are not capped at the goal target. Reaching or exceeding a
target does not release an allocation automatically.

The existing model has no provenance link between a goal contribution and a
budget assignment. Stage 9 therefore does not infer, prohibit, or deduplicate
overlap. If both records exist, both remain explicit reservations. This is a
known product-model limitation rather than a silently corrected result.

## Delivered scope

### Application composition

- `src/app/goals/query.ts` composes ledger, budget, and goal facts using exact
  `Money`/BigInt operations.
- Liquid balances are filtered to non-archived checking, savings, and cash
  accounts, then obtained from cleared ledger balances. Pending transactions
  and excluded account types cannot enter `L`.
- The selected month is evaluated through the existing `Budget` engine. The
  signed sum of `remaining` values is used, including negative rows and
  spending without an assignment.
- Goal allocations are the signed sum of `calculateGoals(...).progress.saved`
  for all goals, including completed and overfunded goals.
- The read model exposes the component values needed to reconcile the equation,
  the signed result, and the non-negative capacity. Goal arithmetic remains out
  of `src/domain/goals` and out of React components.

### Goal workflows

- `src/app/goals/commands.ts` supports create, update, delete, contribution
  create/update/delete, currency validation, and exact signed inputs.
- `src/app/goals/useGoals.ts` provides guarded loading, reload, and mutation
  behavior for the Store-backed route.
- `src/app/goals/GoalsRoute.tsx`, `GoalsPage.tsx`, and `GoalsPage.css` provide
  the production page with goal forms, target months, account/category
  planning metadata, contribution history, progress, remaining and overfunded
  values, deadline guidance, capacity warnings, and signed availability.
- Loading, load-error, write-error, empty, negative-availability, responsive,
  and labelled accessibility states are represented in the UI.
- `src/app/App.tsx` wires `/goals` through the production Store gate.
- `src/app/store/boot.ts` memoizes the optional browser seed operation so a
  production-store navigation after seeded setup does not erase persisted goal
  data; test reset clears both boot and seed memoization.

### Persistence and boundaries

No schema or migration change was needed. Stage 9 reuses the Stage 3 goals and
contributions repositories and their existing cascade/persistence contracts.
Account and category IDs remain planning metadata only; they do not imply
ledger movement or contribution provenance.

## Verification coverage

- `src/test/app/goals-query.test.ts` covers the Option 1 equation, excluded
  account classes, cleared-only balances, signed budget remaining, signed goal
  totals, completed/overfunded reservations, negative availability, capacity,
  and deadline guidance.
- `src/test/app/goals-commands.test.ts` covers goal and contribution mutations
  and currency validation.
- `src/test/app/goals-ui.test.tsx` covers form workflows, contribution history,
  signed values, warning/status semantics, and page states.
- `e2e/goals.spec.ts` runs against the production build and verifies goal
  creation, contribution persistence, navigation away from the seed URL,
  signed availability, and negative-capacity guidance.

The independent requirements audit reported 0 unresolved BLOCKER findings and 0
unresolved REQUIRED findings. Its two E2E findings were test expectation
calibration issues, not implementation defects: the seeded month contains an
unassigned `$150` expense, so signed budget remaining is `-$150`.
Consequently:

```text
$4,850 liquid cleared
− (−$150) budget remaining
− $250 goal allocation
= $4,750 availableToBudget

$4,850 liquid cleared
− (−$150) budget remaining
− $6,000 goal allocation
= −$1,000 availableToBudget
```

The assertions were repaired to reflect the approved signed contract. The
unused `budgetRows` surface was removed from the goals read model so the query
API exposes only consumed composition facts.

## Final gates

- `npm run typecheck` — PASS.
- `npm test` — **56 files / 527 tests, 0 failures**.
- `npm run build` — PASS.
- `npm run test:e2e` — **25 Chromium tests passing**.
- `git diff --check` — PASS.

## Deferred limitations

- Goal/budget overlap remains explicit because no shared provenance exists.
- Playwright coverage is Chromium-only; compact viewport checks are not a real
  device project.
- `?seed=1` and `?forceBootFailure=1` remain production-bundle test switches.
- No large-ledger performance threshold, import streaming, delete-confirmation
  UX, or `npm audit` gate was added in this stage.

No Stage 10 files or behavior were introduced.
