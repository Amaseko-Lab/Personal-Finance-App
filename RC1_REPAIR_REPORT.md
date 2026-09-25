# RC1 Repair Report

Branch: `rc1-defect-repair` · Version: `1.0.0-rc.1` (unchanged)

| Commit | Role |
|---|---|
| `d6ece6b` | Independent release-audit baseline (`docs/INDEPENDENT_RELEASE_VERIFICATION.md`) |
| `4088d5f` | Round 1 repair attempt. Independent (Codex) verification: B1, M1, M3 resolved; A1 classification accepted; **B2 and M2 not resolved**. The round-1 version of this report overstated B2 and M2. |
| `bfdb9c2` | Round 2 candidate. Codex: M2, B1, M1, M3 resolved; A1 expected by contract; release evidence resolved; **B2 not resolved** (concurrent sibling nested operations on one handle). |
| Round-3 commit (the commit containing this version of the report) | **Local repair candidate awaiting independent verification**, B2 only (see "B2 round 3" below). Nothing here is an independent acceptance or a 1.0.0 readiness claim; B2 is not claimed resolved. |

Still separate and open: Vercel production deployment with live-header
checks, and the manual Chrome install check (`docs/roadmap/RC1_VERIFICATION_REPORT.md`).

## Finding status

| ID | Status in this candidate | Evidence (local) |
|---|---|---|
| B2 | Repaired in round 2 (round 1 was insufficient) | `src/test/persistence/concurrent-transactions.test.ts`, 17 tests; all 17 fail against `4088d5f`, all pass now |
| B1 | Preserved from round 1 (accepted by Codex) | `src/test/persistence/worker-open-failure.test.ts`, 3 tests pass |
| M1 | Preserved from round 1 (accepted by Codex) | `src/test/app/plan-month-param.test.tsx`, 2 tests; `dashboard-ui.test.tsx` link assertion; pass |
| M2 | Repaired in round 2 across every net-worth surface (round 1 fixed only one Assistant sentence) | `src/test/app/assistant-temporal-net-worth.test.tsx`, 6 tests; all 6 fail against `4088d5f`, all pass now |
| M3 | Preserved from round 1 (accepted by Codex): `fileParallelism: false` in `vitest.config.ts`; no timeouts changed | Default `npm test` passes 117/117 files |
| A1 | Unchanged: expected by the documented dedupe contract (Codex: false positive) | No code change |

## B2 — transaction ownership

### What was wrong with round 1

Round 1 queued a root `transaction()` only when the shared depth counter was
0. Once transaction A had entered its callback (depth 1), any independent
operation B arriving afterwards — a second `transaction()`, or a plain
repository write — was classified as nested and ran inside A's transaction.
B could fulfil and then be erased by A's rollback, or a failed B could be
committed by A. Codex reproduced this on both adapters and through the real
import commands: a 1-row CSV import fulfilled while a 24-row QIF import
failed, and state then diverged from the promise outcomes.

### Design now

A call's membership in a transaction is decided by **which handle it is made
on**, not by timing or by how many transactions happen to be open
(`src/persistence/transaction-ownership.ts`):

1. **Root handle = the connection.** Every public method on
   `Oo1SqliteConnection` and `WorkerSqliteConnection` (`exec`, `all`, `get`,
   `run`, `runMany`, `userVersion`, `setUserVersion`, `integrityCheck`,
   `transaction`, `close`) is a root operation. It is admitted through the
   connection's `ConnectionGate`, one at a time in FIFO order. A root
   transaction holds the gate from `BEGIN` until `COMMIT`/`ROLLBACK` has
   completed. An independent operation therefore cannot reach the database
   while someone else's transaction is open, whether it is a transaction or a
   plain write, and whenever it arrives.
2. **Owner handle = `TransactionScope`.** `transaction(fn)` now calls
   `fn(tx)`. `tx` is the only handle whose statements belong to that
   transaction. It bypasses the gate, because its owner already holds it.
   `tx.transaction(inner)` is a genuine nested transaction: a uniquely named
   `SAVEPOINT`. On success it is `RELEASE`d, so it remains part of the outer
   transaction. On failure it runs `ROLLBACK TO` + `RELEASE` and rethrows, and
   the outer transaction's own rollback still undoes everything.
3. **Handles expire.** A scope is invalidated as soon as its transaction or
   savepoint ends. A leaked `tx` then throws `InvalidStoreStateError` rather
   than writing into a later, unrelated transaction.
4. **Store level.** `Store.transaction(fn)` passes `fn` a `TransactionStore`:
   the full repository set bound to `tx` (`createRepositorySet(tx, …)`). The
   spike `PersistenceStore.transaction` does the same. Repository methods that
   open their own transactions (for example `saveMany`, `createTransfer`,
   holdings/prices, plan save and import commit/undo) run their bodies through
   the `tx` they receive. They therefore nest correctly when they are called
   through a `TransactionStore`, and they are independent roots when they are
   called on the Store.
5. **Legitimate nested callers were converted** to use the handle: backup
   restore (`src/store/backup.ts` builds repositories over its own `tx`; the
   caller's repository arguments now only select which sections to restore),
   the spike backup restore, migrations, categorization commands and
   Settings rule reordering.

Serialization is at the connection boundary, which is the only correct
boundary for a single SQLite handle. No individual import command was
patched. The browser worker's existing FIFO pump is unchanged underneath.

**Contract consequence (documented in `connection.ts` and `store.ts`):**
inside a transaction callback, statements must go through `tx`. Awaiting the
root connection or Store from inside the callback would wait on itself. All
production call sites were converted. The full suite and E2E exercise them.

### B2 tests (`src/test/persistence/concurrent-transactions.test.ts`)

These run on both `Oo1SqliteConnection` and the real `WorkerSqliteConnection`
client. The worker client runs over an in-process stand-in for
`db.worker.js` that uses the same message protocol and error envelope. B
starts only after A has provably entered its callback: A resolves a latch
after its first write, and the test uses no sleeps. Each test asserts the
state that actually persisted.

- (1) independent success + success: both persist; B does not settle while A is open.
- (2) A rolls back + independent B succeeds: only B persists.
- (3) A succeeds + independent B fails: only A persists.
- Both fail: nothing leaks.
- (4) independent plain `accounts.create` during A (A rolls back): the plain write persists and is not owned by A.
- (5) legitimate awaited nesting (`tx.transactions.saveMany` inside `store.transaction`): the inner write is part of the outer transaction; an outer rollback after nested success removes everything.
- (6) nested failure caught by the outer: rolls back to its savepoint only, and the outer transaction commits the rest. An uncaught nested failure rolls back the whole transaction. The integrity check stays clean.
- A leaked handle cannot write after its transaction has ended.
- (7–10) the real `createQifImportPreview`/`createCsvImportPreview` →
  `commitImport` path on the worker adapter, in Codex's arrival order. The
  24-row QIF commit is paused inside its transaction at its first provenance
  insert. The 1-row CSV commit then starts. The QIF commit is made to fail at
  its 24th provenance row. Assertions: the QIF promise rejects and the CSV
  promise fulfils; the CSV does not settle while the QIF transaction is open;
  (8) import batches are exactly `['csv-1']`; (9) provenance is the CSV's one
  row, and the QIF has none; (10) transactions are exactly the CSV's one; the
  integrity check is clean.

Against `4088d5f`, all 17 fail. On that code, the import-path test
reproduces the defect: the CSV import fulfilled, yet `importBatches.list()`
was `[]`.

### Production files (B2)

`src/persistence/transaction-ownership.ts` (new), `connection.ts`,
`sqlite/oo1-connection.ts`, `browser/worker-client.ts`, `sqlite-repos.ts`,
`migrations.ts`, `backup.ts`; `src/store/store.ts`, `repositories.ts`,
`import-repository.ts`, `plan-repository.ts`, `backup.ts`;
`src/app/transactions/categorization-commands.ts`,
`src/app/sections/SettingsPage.tsx`. Existing tests that used the old
closure style (`store.transaction(async () => store.x…)`) were moved to the
`tx` handle, with their assertions unchanged: `atomicity`, `performance`,
`lifecycle`, `store`, `overview-performance`.

## B2 round 3 — sibling nested operations on one handle

**Defect in `bfdb9c2`** (the "remaining uncertainty" that round 2 listed).
A `TransactionScope` passed its statements and nested `transaction()` calls
straight to the connection. Two sibling operations started concurrently on
one handle therefore each opened a `SAVEPOINT` on the same database
transaction and interleaved: B's savepoint opened inside A's, and A's
`RELEASE` removed B's savepoint. B's `ROLLBACK TO` then failed with a missing
savepoint, that failure was swallowed, and B's rejected write stayed in the
outer transaction and was committed.

Reproduced against `bfdb9c2` on both adapters before any production change.
Test: `Promise.allSettled([tx.transactions.saveMany([a1, a2]),
tx.transactions.saveMany([b1, b1])])`. The second call writes `b1` and then
fails on the duplicate id. Durable state after the outer commit:
- worker client: `['a1', 'a2', 'b1']`, so the rejected write persisted;
- Oo1: `[]`.

The expected state is `['a1', 'a2']`. All 5 new round-3 tests (10 across the
two adapters) failed on `bfdb9c2`.

**Repair** (`src/persistence/transaction-ownership.ts` only). Every
`TransactionScope` has its own `ConnectionGate`, the same FIFO gate the
connection uses for root operations.

- **One at a time per handle.** Each statement and each nested
  `transaction()` on a scope is admitted through that scope's gate, one at a
  time, in call order.
- **The parent is held while a child is open.** A nested transaction holds
  its parent's gate from `SAVEPOINT` until `RELEASE` or `ROLLBACK TO` has
  completed.
- **Nested calls use the child's own gate.** A nested-within-nested call is
  made on the child handle, so a child never waits on the parent gate it is
  holding.
- **Ending a handle is ordered.** It marks the handle inactive, so queued work
  rejects when it is admitted. It then waits for any operation already
  running on the handle before the owner's `RELEASE`, `ROLLBACK TO` or
  `COMMIT`.

Callers are unchanged, and nothing specific to `saveMany` was added.

**Concurrency contract** (documented on `TransactionScope`):

- Two nested operations started concurrently on one handle run one after the
  other, in call order. Each fulfils or rejects on its own. A rejected one's
  writes are rolled back to its own savepoint, and a fulfilled one stays part
  of the enclosing transaction.
- A statement issued directly on a parent handle while one of its child
  savepoints is open waits until the child has released or rolled back. It
  then runs in the parent's scope, never inside the child's savepoint, so a
  child rollback cannot take a parent write with it. The alternative (letting
  it run inside the open child) would make the parent write depend on the
  child's outcome, which is the ownership confusion B2 is about.
- Inside a nested callback, use that callback's handle. Awaiting the parent
  handle from inside it waits on itself.
- Work queued on a handle whose transaction has ended rejects with
  `InvalidStoreStateError`.

**Tests added** to `src/test/persistence/concurrent-transactions.test.ts`.
Each runs on both adapters: 5 tests, 10 test runs.

- Concurrent siblings both succeed: both persist.
- The Codex reproduction above: statuses are `fulfilled`/`rejected`, the
  rejection is not a missing-savepoint error, and the durable state after the
  outer commit is exactly `['a1', 'a2']`.
- Siblings succeed, then the outer transaction rolls back: nothing persists.
- A parent statement issued while a failing child is open: the child's write
  is rolled back and the parent's write persists.
- Work queued behind an open child when the callback returns: rejected as
  stale, and nothing persists.

All 17 round-2 tests in the file pass unmodified, including the
late-arrival root, the independent plain write, sequential nesting, stale
handles and the overlapping CSV/QIF import.

**Caller audit.** Every `Promise.all` / `Promise.allSettled` in `src/store`,
`src/persistence` and `src/app` is a root read. None runs on a transaction
handle. No production callback keeps its `tx` after it returns. All nested
use is sequential awaits: backup restore, import commit/undo, `saveMany`,
transfers, holdings/prices, plan save, categorization, and Settings rule
order.

**Local verification (round 3, working tree before commit):**

- Focused: `concurrent-transactions` 27/27. Persistence and store suites plus
  the B1/M1/M2 regressions (`worker-open-failure`, `plan-month-param`,
  `dashboard-ui`, `assistant-temporal-net-worth`): 26 files, 222 tests, all
  pass.
- `npm run typecheck`: PASS.
- `npm test`: PASS, **117 files / 1,077 tests**.
- `npm run build`: PASS.
- `npm run test:e2e`: five runs.
  - Run 1: 81 passed, 1 failed with `expect(locator).toBeVisible()`. The
    failing test's name was not captured.
  - Run 2: 81 passed, 1 failed. `budget.spec.ts:77` hit `browser.newContext:
    Target page, context or browser has been closed`, a browser-process
    failure.
  - Runs 3–5: **82/82** each.

  Neither failure reproduced. A deadlock from this change would fail the same
  way every time, and all production nested use is sequential. Still, run 1's
  failure is unexplained, and it is recorded here rather than dismissed.
- `npm audit`: 0 vulnerabilities.
- `git diff --check`: PASS.

## M2 — temporal scope of net worth

Financial calculations are unchanged. `Ledger.netWorth()` is still today's
figure over every cleared date. The historical fold still gives the figure
through a month-end. What was wrong: surfaces labelled with the selected
month-end showed today's figure.

The read models now carry both figures, named by scope:
`OverviewModel.monthEndNetWorth` and `NetWorthModel.monthEndNetWorth`, each
equal to `historical.asOf(monthEndDate(month)).netWorth` (the same value as
the last history point), next to the existing `netWorth` (today). Each
surface's decision:

| Surface | Decision |
|---|---|
| Dashboard headline | Selected month-end: `monthEndNetWorth` under "As of {month-end}". If later cleared activity exists, a separate "Today: {netWorth} at book value, including cleared activity after {month-end}" line appears. The market block is relabelled "Today at market value", and "Today's book value plus {adjustment} from investments at their latest prices". |
| Net Worth page headline | Selected month-end: `monthEndNetWorth` under "As of {month-end}", plus a separately labelled "Today" line when the two differ. |
| Assistant net-worth answer | Opens with "At the end of {month} your net worth was {monthEnd}". The month change and 12-month change are month-end scoped. Today's book value (when different) and today's market value are each stated as "Today, …". Facts: `net-worth` (end of month), `net-worth-today`, and `net-worth-market` labelled "today (latest prices)". |
| Assistant summary | "Net worth at the end of {month}: {monthEnd} at book value; today: {book}, {market} with investments at their latest prices". The August book value and today's market value are no longer placed in one unscoped phrase. |
| Claude data slice | `netWorth: { endOfMonth: { date, bookValue }, today: { bookValue, atMarketValue } }`, and `balancesByAccountType` is renamed `balancesByAccountTypeToday` (those balances are today's cleared balances). |

### M2 tests (`src/test/app/assistant-temporal-net-worth.test.tsx`)

The fixture is the seed portfolio with the selected month set to August
2026. It has cleared activity in September. Values: $67,700.00 at the end of
August, $70,700.00 today at book value, $79,050.00 today at market value.
The tests assert amount and label together:

- the fixture really separates the scopes;
- Dashboard (rendered `OverviewPage`): `net-worth` = $67,700.00 with "As of
  Aug 31, 2026"; the "Today" line is $70,700.00; market is $79,050.00 under
  "Today at market value";
- Net Worth page (real `NetWorthRoute` at `/net-worth?month=2026-08`):
  $67,700.00 with "As of Aug 31, 2026", plus the "Today" line;
- Assistant answer: the prose and each fact's label/value pair;
- Assistant summary: the exact scoped sentence and the fact;
- Claude data slice: the exact scoped object.

All 6 fail against `4088d5f`. Existing assistant tests were updated to the
new wording and fact order for September. In September no "today" line
appears, because the two scopes coincide. Values are unchanged:
`assistant-engine`, `assistant-ui`, `assistant-claude`.

## Local verification of the round-2 candidate

Focused:

- B2: `concurrent-transactions.test.ts`, 17/17 pass. Persistence + store suites: 23 files / 199 tests pass.
- M2: `assistant-temporal-net-worth` + `assistant-engine` + `assistant-ui` + `assistant-claude`, 4 files / 39 tests pass.
- B1/M1 preserved: `worker-open-failure`, `plan-month-param`, `dashboard-ui`, `net-worth-ui`, 4 files / 15 tests pass.

Full gates on the working tree before commit:

- `npm run typecheck`: PASS.
- `npm test` (default command): PASS, **117 files / 1,067 tests**.
- `npm run build`: PASS.
- `npm run test:e2e`: PASS, **82/82**.
- `npm audit`: **0 vulnerabilities**.
- `git diff --check`: PASS.

No schema change (v8), no backup-format change (4), no import-policy change,
no timeout increases, and no skipped, focused or weakened tests.

## Remaining uncertainties

- Within one owner, if a callback runs two `tx.transaction()` calls
  concurrently without awaiting (for example `Promise.all`), their savepoints
  interleave. This is the owner's own concurrency and cannot mix in another
  caller's writes. No current caller does it.
- Transaction ownership is enforced by an API contract (use `tx`). A future
  caller that awaits the root Store inside a callback would wait on itself
  rather than corrupt data. That would be visible as a hang in tests, not
  silent.
- The round-2 commit has not been independently verified.
