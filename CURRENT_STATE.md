# CURRENT_STATE.md — Stage 8 (Budget Application UI) Complete

> Stages 0/0.5 (product + architecture), 1A (`Money`), 1B (ledger), 1C (budget
> engine), 1G (SQLite-WASM + OPFS spike), 2 (production Store), 3
> (savings-goals domain + persistence), 4 (design-system foundation + application
> shell), 5 (transaction application UI), 6 (safe CSV import), and **Stage 7 —
> account/category lifecycle and categorization — are complete. Stage 8 adds the
> monthly budget application UI on top of the Stage 1C budget engine. See
> `docs/STAGE8_REPORT.md`.**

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
  `e2e/budget.spec.ts` (column-model integrity, authoritative spent, assignment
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

All gates above were re-run **after** the independent-verification repairs
landed (stale-month render gate + three state-branch tests, then the drill
mixed-sign reconciliation); the recorded counts are from that post-repair run.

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
committed Stage 8 baseline; Stage 9 has not begun.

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
e2e/budget.spec.ts                                     # production budget journeys (5)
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
- A repo-root `AFK_KANBAN_EXECUTION_POLICY.md` (a queue/execution-policy note
  outside Stage 8 scope) is left untracked and is not part of the Stage 8 commit.

## Next recommended task

No next-stage implementation has begun. **Stage 9 has not been started.** The
Stage 8 repair commit is the completed baseline; goals UI, overview /
net-worth, visualization, and AI remain separate approved-stage scope in
`docs/NEXT_STAGES_PLAN.md`.