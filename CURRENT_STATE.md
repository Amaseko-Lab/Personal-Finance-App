# CURRENT_STATE.md — Stage 9 (Savings Goals Application) Complete

> Stages 0/0.5 (product + architecture), 1A (`Money`), 1B (ledger), 1C (budget
> engine), 1G (SQLite-WASM + OPFS spike), 2 (production Store), 3
> (savings-goals domain + persistence), 4 (design-system foundation + application
> shell), 5 (transaction application UI), 6 (safe CSV import), 7
> (account/category lifecycle and categorization), 8 (monthly budget application
> UI), and **Stage 9 — savings goals application UI and available-funds planning —
> are complete. See `docs/STAGE9_REPORT.md`.**

## What Stage 9 produced

- **Production savings-goals page at `/goals`:** goals can be created, edited,
  deleted, and displayed with target, target month, account/category planning
  metadata, progress, remaining, overfunded amount, and completion state.
- **Signed contribution workflow:** contributions can be added, edited, and
  deleted with canonical dates and exact signed amounts. Contribution history is
  visible per goal. Positive contributions reserve funds; negative contributions
  release funds. Saved amounts are never capped at the target, and completed or
  overfunded goals remain allocated until authoritative goal/contribution state
  changes.
- **Authoritative available-funds composition:** the application query layer
  computes exactly `L - B_remaining(m) - G`, where `L` is cleared balances from
  non-archived checking, savings, and cash accounts; `B_remaining(m)` is the
  signed sum of selected-month `Budget.monthResults(m)[].remaining`; and `G`
  is the signed sum of `calculateGoals(...).progress.saved` across all goals.
  Pending, investment, credit, liability, and archived accounts are excluded.
  The signed `availableToBudget` value remains visible; separate
  `availableCapacity = max(availableToBudget, 0)` is used only for non-negative
  allocation/deadline guidance.
- **Auditability and honest limitations:** the query model exposes cleared
  liquid funds, signed budget remaining, signed goal allocations, signed
  availability, and capacity. Goal contributions are not inferred to overlap
  with budget assignments because the existing model has no provenance link;
  both remain explicit reservations. Negative availability is explained in the
  UI rather than clamped or hidden.
- **Deadline guidance:** target-month goals expose required monthly funding,
  capacity-limited guidance, and an impossible-deadline warning when the
  remaining target cannot be met under the signed planning result. Completed and
  overdue goals do not produce misleading deadline warnings.
- **States, accessibility, and responsive behavior:** loading, load-error,
  write-error, empty, signed-negative-availability, labelled month controls,
  semantic alerts/statuses, and compact responsive layouts are covered in the
  component tests and styles. Goal arithmetic remains in the application/query
  layer, never in React components or `src/domain/goals`.
- **Persistence and production wiring:** the existing Stage 3 goals and
  contributions schema/repositories are reused without a schema migration.
  `/goals` is wired through the production Store gate. The production Chromium
  journey creates a goal, records a contribution, verifies signed availability,
  navigates without the seed URL, and confirms persisted history.

## Stage 9 verification (all green)

- `npm run typecheck` → PASS.
- `npm test` → **56 files / 527 tests, 0 failures**.
- `npm run build` → PASS (production build succeeds).
- `npm run test:e2e` → **25 tests passing** (Chromium), including 2 Stage 9
  savings-goal journeys.
- `git diff --check` → PASS.

The Stage 9 requirements audit found 0 unresolved BLOCKER or REQUIRED findings.
The two initial E2E numeric failures were repaired by aligning the assertions
with signed overspending in the selected month's `remaining` value: the seeded
month's unassigned `$150` expense makes budget remaining `-$150`, producing
`+$4,750.00` after a `$250` contribution and `-$1,000.00` after a `$6,000`
contribution. No Stage 10 work has begun.

## What Stage 8 produced


- **Month-addressable budget page at `/budget`:** a header month label with
  Previous / Next / "This month" navigation and a dense envelope table — one row
  per category with Category, Assignment (inline editor), Carry in, Spent
  (drill-through button), Remaining, and an explicit Status badge (`no
  assignment`, `overspent`, `exhausted`, `carried deficit`, `no spending`,
  `available`). Status is labelled, never colour alone.
- **Authoritative composition:** every envelope number is derived by the pure
  Stage 1C `Budget` engine over Store facts (`loadBudgetMonth` reads ledger +
  assignments + categories, `Ledger.from` + `Budget.from`, single reload path).
  React never computes a budget amount. `spent` is the ledger fold's cleared
  expense contribution by kind/date/category; income, transfers, and pending
  rows never enter the equation. Each month's `spent` reconciles exactly to the
  drill-through below.
- **Assignment editing (single-statement atomic):** `saveAssignment` validates
  (`createBudgetAssignment` + `assertRolloverPolicy`, non-negative amount) and
  `upsert`s on the natural `(categoryId, month)` key; `resetAssignment` deletes
  the row. An invalid value surfaces an inline field error; a failed write
  surfaces a per-row alert. Rollover policy is stored on each monthly assignment
  and edited inline (No rollover / Surplus only / Full).
- **Domain-defined rollover:** carry-in into a month is always
  `rolloverCarry(policyOf(prev), remaining(prev))` — a prior surplus carries
  according to the prior month's effective policy, a deficit guides `full` /
  `none`, and the earliest known month carries zero (history is never invented).
  Verified at the component boundary (surplus carries into the selected month)
  and throughout the existing budget-calc / rollover-policy / ledger-integration
  domain tests.
- **Transaction drill-through / auditability:** clicking a month's Spent value
  opens an audit panel listing every transaction that produced it (date, memo,
  exact **signed** contribution), reusing the ledger's exact classification rule
  (split children contribute their own amount; un-split expenses their parent
  amount; only that calendar month; cleared expenses only). The magnitude of the
  panel's signed contributions reconciles to the row's `spent` — including when
  a category-month mixes a refund and a charge (a net-then-magnitude rule
  matching `Ledger.categorySpendingByMonth`).
- **States and accessibility:** loading skeleton (`aria-busy`), an honest empty
  state, an explicit error note on load failure, a real button for drill-through
  (keyboard-reachable), labelled fields, labelled month controls, and Enter-to-save
  on the assignment editor. Below 1024px the table reflows to stacked records in
  a single DOM (no horizontal page overflow at 360px, verified in production).
  Rows are only ever rendered for the month actually selected: while a newly-
  chosen month's reload is in flight (or the first load is pending) the page
  stays on the loading skeleton instead of showing the previous month's rows
  under the new month's heading (a stale-month render gate).
- **Coverage:** application/unit (`budget-query`, `budget-commands`,
  `budget-spending-query`), Store integration (`budget-assignments`), component
  (`budget-ui`: 11 tests incl. rollover carry, overspent labelling, assignment
  save/clear, month navigation, drill, plus loading / stale-month / load-error
  state coverage), and six production Chromium E2E journeys in
  `e2e/budget.spec.ts` (column-model and compact semantic-cell placement
  integrity, authoritative spent, assignment
  persistence over a page reload, drill-through, compact-viewport no-overflow,
  keyboard commit). The `/budget` placeholder assertion in `e2e/shell.spec.ts`
  was updated to the real page.

## Stage 8 verification (all green)

- `npm run typecheck` → PASS.
- `npm test` → **53 files / 513 tests, 0 failures** (508 committed Stage 8 + 3
  state-branch repair tests + 2 drill mixed-sign regression tests).
- `npm run build` → PASS (production build succeeds).
- `npm run test:e2e` → **23 tests passing** (Chromium): the 17 Stage 7 suite plus
  6 Stage 8 budget journeys (incl. the responsive column-model integrity test).
- `git diff --check` → PASS.

All gates above were re-run **after** the independent-verification repairs and
the responsive semantic-cell mapping reconciliation landed; the recorded counts
are from that post-repair run.

## Independent verification (Stage 8)

An independent verifier (separate from the builder) reviewed the Stage 8 commit
`05637335587402964` per `docs/VERIFICATION_PROTOCOL.md` (against a clean detached
worktree of the commit; it measured 53 files / 508 tests and 22 E2E on that
committed state). Its verdict was **`FAIL — REQUIRED findings remain`** with a
single REQUIRED: **drill-through mixed-sign reconciliation** (the drill summed
per-transaction magnitudes while `spent` is net-then-magnitude, so a
category-month mixing a refund or opposite-sign split child with a charge
over-stated the panel total). That finding was adjudicated valid
(`ledger.ts:377-385,423-429` vs the old drill), repaired in `spending-query.ts`
(signed contributions, magnitude-of-sum reconciliation, sign-aware display), and
re-verified green with two adversarial regression tests. Builder-side findings
are 0 BLOCKER / 0 REQUIRED / 6 FOLLOW-UP (deferred, not repaired). A later
documentation REQUIRED for stale pre-repair wording in `docs/STAGE8_REPORT.md`
was fixed without production changes. A fresh narrow independent re-verification
confirmed both documents agree and returned **`PASS — Stage 8 satisfies the
approved acceptance boundary.`** The Stage 8 repairs are included in the
committed Stage 8 baseline.

## What Stage 7 produced (previous)

- **Account lifecycle:** accounts can be created, edited, archived, restored,
  and displayed with archive state. Archived accounts remain available for
  history but are excluded from new transaction selectors; Store repositories
  reject new transactions against archived accounts.
- **Categorization:** categories and manual transaction categorization are
  persisted through Store commands. Manual replacement and uncategorization
  clear stale rule provenance.
- **Rules:** rules can be created, edited, enabled/disabled, and reordered.
  Order is persisted and deterministic; enabled rules alone participate in
  application, with atomic Store transaction boundaries.
- **Inspectable preview:** Settings lists each affected transaction with date,
  memo, old category, new category, and matching rule before application.
  Preview is pure and non-mutating.
- **Persistence and backup:** Stage 7 categories, rules, priority/state,
  account archive state, categorized transactions, provenance, and split
  category state round-trip through the existing backup format and validation.
- **Coverage:** Settings component tests cover lifecycle, rule management,
  preview, and application; production Chromium E2E covers the complete
  account/rule/preview/apply/reload journey.

## Stage 7 verification (green)

- `npm run typecheck` → PASS.
- `npm test` → **48 files / 487 tests, 0 failures**.
- `npm run build` → PASS.
- `npm run test:e2e` → **17 tests passing** (Chromium).
- `git diff --check` → PASS.

Independent final audit found no unresolved Stage 7 REQUIRED/BLOCKER findings.

## Key decisions (Stage 6, retained)

1. **A narrow, documented CSV dialect beats convenience** (one delimiter, one
   encoding, LF or CRLF, explicit date formats); anything else is an actionable
   rejection rather than a guess.
2. **Sign never determines classification on its own** — the user states amount
   orientation once; the importer writes explicit income/expense kinds.
3. **Dedupe identity is adapter + account scoped** — external id when present,
   else the normalized (date, amount, status, memo) tuple.
4. **Provenance is a first-class table** (`import_batches` / `import_rows`).
5. **Undo scope is the batch, decided by ownership.**
6. **Backup format is versioned honestly** — import provenance is v2; v1 keeps
   restoring.

## Files (important)

```text
src/app/budget/{query,commands,spending-query,useBudget,BudgetRoute,BudgetPage,month-label}.ts(x)
src/app/budget/BudgetPage.css
src/app/App.tsx                                        # /budget now renders BudgetRoute
src/test/app/budget-query.test.ts                      # exact carry/available/spent/remaining, missing month, repeat query
src/test/app/budget-commands.test.ts                   # save/reset, negative/currency rejection
src/test/app/budget-spending-query.test.ts             # drill classification incl. splits + exclusions
src/test/store/budget-assignments.test.ts              # persistence, rollover config, archived category, atomicity
src/test/app/budget-ui.test.tsx                        # budget screen component tests
e2e/budget.spec.ts                                     # production budget journeys (6)
e2e/shell.spec.ts                                      # /budget placeholder → real page
src/domain/budget/{budget,rollover-policy,assignment,month,errors}.ts  # reused Stage 1C engine (unchanged)
```

## Known / deferred limitations (Stage 8)

- The browser suite runs Playwright Chromium only; mobile coverage is a compact
  viewport, not a real-device browser project (pre-existing).
- The `?seed=1` and `?forceBootFailure=1` test URL switches remain in the
  production bundle (pre-existing).
- The budget page's **default** visible month is the caller's local current month
  (`currentMonthKey`, used only to pick the initial view); every budget
  calculation and month derivation remains timezone-free and deterministic.
- No budget performance threshold is defined; a large ledger is not benchmarked
  in this stage (pre-existing style for all screens).
- Import streaming, delete-confirmation UX, and `npm audit` remain deferred from
  earlier stages.

## Known / deferred limitations (Stage 9)

- Goal contributions and budget assignments have no shared provenance link, so
  the application intentionally keeps both as explicit reservations and does not
  infer, prohibit, or deduplicate overlap.
- The browser suite runs Playwright Chromium only; compact viewport coverage is
  not a real-device browser project (pre-existing).
- The `?seed=1` and `?forceBootFailure=1` test URL switches remain in the
  production bundle for browser verification (pre-existing).
- No performance threshold is defined for a large ledger, and import streaming,
  delete-confirmation UX, and `npm audit` remain deferred from earlier stages.

## Next recommended task

No next-stage implementation has begun. **Stage 10 has not been started.** The
Stage 9 commit is the completed baseline; overview / net-worth, visualization,
and AI remain separate approved-stage scope in `docs/NEXT_STAGES_PLAN.md`.
