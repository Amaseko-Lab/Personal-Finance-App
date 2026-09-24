# RC1 Repair Report

Starting SHA: `d6ece6b8929f02fea0b61b2b70fd3bffa5726c55` (branch base, `origin/main`, version `1.0.0-rc.1`)
Branch: `rc1-defect-repair`

This track reproduced each candidate finding from `docs/INDEPENDENT_RELEASE_VERIFICATION.md`
before making any change, classified it, and repaired only confirmed defects. No
version bump, push, merge, or promotion was performed. A concurrent read-only
release audit was running independently; this track did not touch
`docs/INDEPENDENT_RELEASE_VERIFICATION.md` or duplicate its role.

## Finding-by-finding classification

### B2 — shared transaction-depth handling (CONFIRMED DEFECT, repaired)

**Contract**: `SqliteConnection.transaction()` (`src/persistence/sqlite/oo1-connection.ts`,
`src/persistence/browser/worker-client.ts`) is documented as "reentrant-safe":
a top-level call opens `BEGIN`; a call made while one is already open uses
`SAVEPOINT` so nested atomic writes (e.g. backup restore → repository
`saveMany`) don't deadlock.

**Defect**: nesting was inferred purely from a shared instance counter
(`_txnDepth`/`txnDepth`) incremented on every call, with no way to tell "a
call made from inside the currently running transaction's own callback" apart
from "an unrelated call that happens to arrive while another transaction is
open." Two independent transactions invoked concurrently (e.g. via
`Promise.all`) could have the second one increment the counter while the
first was still open, so it ran as a `SAVEPOINT` *inside* the first's
transaction instead of its own. If the first later failed and rolled back,
the second — which had already resolved as if it succeeded — was silently
discarded along with it.

**Reproduction**: `src/test/persistence/concurrent-transactions.test.ts`.
Against the pre-fix code, "an independent successful transaction is not
rolled back by an unrelated failing one" failed with `expected [] to include
'safe'` — the independent write vanished.

**Repair**: both connections now queue independent (root, depth-0) calls
behind whichever root transaction is currently running, so they are
serialized rather than folded into each other's scope. A call that arrives
while `_txnDepth > 0` is — by construction, since every other caller is
parked in the queue — a genuine synchronous descendant of the transaction
currently running on that connection, so it keeps using `SAVEPOINT` nesting
exactly as before. Files: `src/persistence/sqlite/oo1-connection.ts`,
`src/persistence/browser/worker-client.ts`.

**Regression tests**: `src/test/persistence/concurrent-transactions.test.ts`
(2 tests) — one proves the independent-failure case above, the other proves
two independent successful concurrent transactions both commit. Existing
`src/test/persistence/atomicity.test.ts` (4 tests, genuine nesting) still
passes unchanged, confirming nesting behavior is preserved.

**Remaining uncertainty**: this fix distinguishes "nested" from "independent"
using the invariant that nothing else can be mid-transaction on a connection
except that transaction's own descendants once concurrent root calls are
queued. It does not use call-stack/context tracking (e.g. Node's
`AsyncLocalStorage`), which would be a more general solution but is Node-only
and cannot be imported into `oo1-connection.ts`/`worker-client.ts` without
breaking the browser bundle (both files are reachable from
`src/store/factory.ts`, which the production browser app imports
unconditionally). The current fix covers every call shape actually used in
this codebase (root-vs-root concurrency, and intentional nesting from backup
restore / repository composition); it would not additionally protect a
hypothetical future caller that fires an unrelated transaction from
*within* another transaction's callback without intending to nest it — no
such caller exists today.

### B1 — failed worker `open` dereferenced as success (CONFIRMED DEFECT, repaired)

**Contract**: every other worker op response is a `{ ok, value, error, code }`
envelope, mapped through `errorFromEnvelope` into a typed `PersistenceError`
on failure (`WORKER_ERROR_CODES`, documented at the top of
`worker-client.ts`).

**Defect**: the constructor's handling of the `open` op's response
bypassed that envelope check entirely: `(r.value as { backend:
string }).backend` was read unconditionally. When `open` failed (`r.ok ===
false`, `r.value` undefined), this threw a bare `TypeError` instead of a
typed error, as an unhandled promise rejection, and `src/store/factory.ts`'s
`createBrowserStore` never reached its `conn.close()` cleanup call (it awaited
`conn.ready()` outside any error handling), leaking the worker.

**Reproduction**: `src/test/persistence/worker-open-failure.test.ts`, using a
minimal fake `Worker` that returns `{ ok: false, code, error }` for `open`.
Against the pre-fix code: `ready()` rejected with a bare `TypeError` (not
`DatabaseOpenError`/`PersistenceError`), `worker.terminate()` was never
called, and the rejection surfaced as an unhandled rejection in the test run.

**Repair**: `WorkerSqliteConnection`'s `open` handler now checks `r.ok`,
terminates the worker and rejects with `errorFromEnvelope(r.code, r.error)`
on failure; the `_ready` promise is defensively `.catch()`-guarded so an
unawaited rejection never becomes an unhandled rejection.
`createBrowserStore` now wraps `await conn.ready()` in try/catch and closes
the connection (which terminates the worker via its own `finally`) on any
rejection, not only on the `'unavailable'` string result. Files:
`src/persistence/browser/worker-client.ts`, `src/store/factory.ts`.

**Regression tests**: `src/test/persistence/worker-open-failure.test.ts` (3
tests) — typed-error surfacing, worker termination, and no unhandled
rejection.

### M1 — dashboard → Plan drops the selected month (CONFIRMED DEFECT, repaired)

**Contract**: Stage 17 documents the dashboard and Plan sharing the same
baseline/engine over the *selected* month.

**Defect**: `DashboardSections.tsx`'s "Open the plan →" link
(`/plan?scenario=...`) never carried the dashboard's selected month.
`usePlan(store, asOfMonth = currentGoalsMonth())` had no way to read a month
from the URL at all, so `PlanRoute` (which calls `usePlan(store)` with no
argument) always projected from *today's* month regardless of what the
dashboard was showing — changing the final projection out from under the
person with no indication.

**Reproduction**: `src/test/app/plan-month-param.test.tsx` renders the real
`PlanRoute` (the exact component mounted at `/plan`) through `MemoryRouter`
with two different `?month=` values on the same seeded portfolio and a saved
scenario, and asserts the rendered `plan-final`/`plan-final-net-worth` figures
differ — a genuine temporal mismatch, not a same-month helper-function check.
Against the pre-fix code, both months rendered the identical
current-month projection.

**Repair**: `usePlan` now reads `?month=` from the URL, validating it with
the domain's `month()` parser; a present and valid value takes priority over
the `asOfMonth` default, and an absent/malformed value falls back to the
existing default unchanged. `DashboardSections.tsx`'s Plan link now appends
`&month=${model.month}`. Files: `src/app/plan/usePlan.ts`,
`src/app/overview/DashboardSections.tsx`.

**Regression tests**: `src/test/app/plan-month-param.test.tsx` (2 tests).
Updated `src/test/app/dashboard-ui.test.tsx` (existing assertion on the
link's exact `href` updated to include `&month=2026-09`, since that link
correctly changed shape).

**Related, out of scope**: the dashboard's own net-worth headline
(`OverviewPage.tsx`'s `NetWorthHeadline`) labels `model.netWorth` — the
ledger's current all-dates net worth — as "As of {selected month's date}",
which has the same root-cause pattern as M2 for a *past* selected month. It
was not in the assigned finding list; flagging it as a follow-up rather than
fixing it here to keep this repair scoped to the six named findings.

### M2 — Assistant mislabels current net worth as historical (CONFIRMED DEFECT, repaired)

**Defect**: `netWorth()` and `summary()` in `src/app/assistant/engine.ts` used
`model.netWorth` (`ledger.netWorth()` in `overview/query.ts` — current,
all-cleared-dates) while telling the person it was "as of the end of
{model.month}". `model.netWorthHistory`'s last point (folded via
`historical.asOf(monthEndDate(asOfMonth))`) is the actual historical
month-end figure for the selected month; the two only agree when the
selected month is the current one.

**Reproduction**: `src/test/app/assistant-temporal-net-worth.test.ts`, using
the seeded portfolio (which has cleared activity in September after August)
with `model.month = '2026-08'`. Confirms the fixture's August-historical and
current(September) figures genuinely differ ($67,700.00 vs $70,700.00), then
asserts the assistant's reply. Against the pre-fix code, the reply said "Your
net worth is $70,700.00 ... as of the end of Aug 2026" — attributing
September's activity to August.

**Repair**: `netWorth()` and `summary()` now source the "as of end of month"
sentence/fact from `model.netWorthHistory`'s last point (the true historical
value for `model.month`), and — when that historical figure differs from
`model.netWorth` — add an explicit, separately labeled "As of today it is
{value}" sentence and fact instead of silently substituting one for the
other. File: `src/app/assistant/engine.ts`.

**Regression tests**: `src/test/app/assistant-temporal-net-worth.test.ts` (2
tests). Updated existing assertions in `src/test/app/assistant-engine.test.ts`
and `src/test/app/assistant-ui.test.tsx` from "Your net worth is $70,700.00"
to "Your net worth was $70,700.00" (wording only — the September fixture has
no later activity, so the figure itself is unchanged there; the assertion was
not weakened, only reworded to match the corrected, still-accurate sentence).

### M3 — default `npm test` UI timeouts (TEST-HARNESS PROBLEM, repaired)

**Diagnosis**: reproduced the default `npm test` run three times before
changing anything. Each run produced 1–3 failing files, always `Error: Test
timed out in 5000ms` in jsdom + `@testing-library/user-event` files — but the
specific file varied between runs (`csv-import-ui`, `goals-ui`, `plan-ui`,
`dashboard-ui`, `settings-page`, `statement-import-ui` each appeared in at
least one run), which is itself evidence against a deterministic app-logic
cause. A focused run of any failing file alone always passed. The default
thread pool spins up one worker per logical CPU (`os.cpus().length` reports
20 in this environment) and runs that many jsdom environments fully in
parallel; each depends on the real Node event loop for `userEvent`'s timers
and React's microtask-driven updates, so CPU contention across 20 concurrent
workers delays those timers past the 5s budget on whichever file's timing
happens to be tightest at that moment.

Tried, in order: capping `poolOptions.threads.maxThreads` to 4 (still
flaked, different file); switching `pool: 'forks'` with `maxForks: 4` (still
flaked) — ruling out a threads-specific issue and ruling out "just reduce the
worker count a little." Removing file-level parallelism entirely
(`fileParallelism: false`, one file at a time) removed the contention: two
consecutive full `npm test` runs both passed 117/117 files, 1048/1048 tests,
in ~117s — a normal, CI-viable duration, and no test's timeout or assertion
was touched.

**Repair**: `vitest.config.ts` sets `fileParallelism: false`, with the
diagnosis recorded in a comment above it.

**Verification**: `npm test` run three additional times after this repair
(one during the full gate pass below) — 117/117 files, 1048/1048 tests, every
time.

### A1 — same-file no-ID CSV/QIF row dedup (EXPECTED BY CONTRACT, unchanged)

**Contract check**: `src/import/types.ts`'s `makeDedupeKey` doc comment
explicitly documents the algorithm: "Deterministic dedupe identity: an
external id when the source supplies one, else the normalized (date, amount,
status, memo) tuple." `src/import/csv.ts` and `src/import/qif.ts` both
classify a same-file repeat of that identity as `DuplicateImportRow` with
`duplicateOf: 'same-file'` — a distinct, explicit type from
`PossibleDuplicateImportRow` (cross-source matches against the existing
ledger), which alone has the "Import record N anyway" override
(`docs/roadmap/STAGE13_IMPORT_REPORT.md`, "Cross-source duplicate review").
Existing tests enforce first-occurrence-wins for the same-file case as
established, intentional behavior, not an oversight.

**Classification**: the repository's own contract documentation endorses
this dedup behavior for identical no-ID rows; it does not establish that
identical legitimate twin rows must be retainable. Per the task's own
instruction ("if the contract is silent or endorses dedup, classify
accordingly and leave behavior unchanged"), no code change was made.

## Files changed (repair)

- `src/persistence/sqlite/oo1-connection.ts` — B2
- `src/persistence/browser/worker-client.ts` — B2, B1
- `src/store/factory.ts` — B1
- `src/app/plan/usePlan.ts` — M1
- `src/app/overview/DashboardSections.tsx` — M1
- `src/app/assistant/engine.ts` — M2
- `vitest.config.ts` — M3

## Regression tests added

- `src/test/persistence/concurrent-transactions.test.ts` (2 tests) — B2: an
  independent successful transaction survives an unrelated concurrent
  failure; two independent concurrent transactions both commit.
- `src/test/persistence/worker-open-failure.test.ts` (3 tests) — B1: typed
  error surfaced (not a bare `TypeError`), worker terminated on failed open,
  no unhandled rejection.
- `src/test/app/plan-month-param.test.tsx` (2 tests) — M1: `PlanRoute`
  projects from the URL's `?month=`, including via the dashboard's
  scenario+month link shape.
- `src/test/app/assistant-temporal-net-worth.test.ts` (2 tests) — M2: the
  assistant reports the true historical month-end net worth for a past
  selected month, disclosing today's figure separately when it differs.

Existing tests updated (wording/link-shape only, not weakened):
`src/test/app/assistant-engine.test.ts`, `src/test/app/assistant-ui.test.tsx`,
`src/test/app/dashboard-ui.test.tsx`.

## Focused test results per repair

- B2: `npx vitest run src/test/persistence/concurrent-transactions.test.ts src/test/persistence/atomicity.test.ts` → 6/6 pass.
- B1: `npx vitest run src/test/persistence/worker-open-failure.test.ts` → 3/3 pass.
- M1: `npx vitest run src/test/app/plan-month-param.test.tsx` → 2/2 pass.
- M2: `npx vitest run src/test/app/assistant-temporal-net-worth.test.ts src/test/app/assistant-engine.test.ts src/test/app/assistant-ui.test.tsx` → 28/28 pass.
- M3: `npm test` (full, default) → 117/117 files, 1048/1048 tests, run twice, both clean.

Each fix was also confirmed to actually reproduce the pre-fix failure by
temporarily stashing just that file's change and re-running its test (B2,
B1, M1, M2 all reproduced the exact reported symptom before the fix was
restored).

## Complete gate results (after all repairs)

- `npm run typecheck` — **PASS** (no output, exit 0).
- `npm test` — **PASS**: 117 files / 1048 tests, all passing. Run twice
  consecutively after the M3 fix (~117s each), no flakes.
- `npm run build` — **PASS**.
- `npm run test:e2e` — **PASS**: 82/82 tests, ~1.8 minutes.
- `npm audit` — **PASS**: 0 vulnerabilities.
- `git diff --check` — **PASS**: no whitespace errors.

No gate failures remain, pre-existing or otherwise.

## Remaining uncertainties

- B2's fix relies on the invariant that concurrent root transactions are
  queued (see B2 section above) rather than true call-stack/context
  tracking; documented above as a known scope limit, not a gap against any
  caller that exists in this codebase today.
- M1's dashboard net-worth headline has the same underlying pattern as M2
  for a past selected month, but is outside the six assigned findings; noted
  as a follow-up, not fixed here.
- The Vercel deployment/live-header gate (flagged as unresolved in
  `docs/roadmap/RC1_VERIFICATION_REPORT.md`) is outside this track's scope
  (implementation/regression-testing) and was not attempted.
- The concurrent, independent read-only release audit may have additional
  findings not yet consolidated at the time of this repair; this track only
  addressed the six findings listed in the assignment.

## Final diff summary

```
 src/app/assistant/engine.ts              | 32 +++++++++++++++++++++------
 src/app/overview/DashboardSections.tsx   |  2 +-
 src/app/plan/usePlan.ts                  | 30 ++++++++++++++++++++++----
 src/persistence/browser/worker-client.ts | 30 +++++++++++++++++++++++++-
 src/persistence/sqlite/oo1-connection.ts | 37 ++++++++++++++++++++++++++++++++
 src/store/factory.ts                     | 13 +++++++++--
 src/test/app/assistant-engine.test.ts    |  2 +-
 src/test/app/assistant-ui.test.tsx       |  2 +-
 src/test/app/dashboard-ui.test.tsx       |  4 +++-
 vitest.config.ts                         | 24 +++++++++++++++++++++
 10 files changed, 159 insertions(+), 17 deletions(-)
```

Plus 4 new test files (314 lines total, not counted above since they are
untracked additions): `src/test/app/plan-month-param.test.tsx` (103),
`src/test/persistence/concurrent-transactions.test.ts` (96),
`src/test/persistence/worker-open-failure.test.ts` (61),
`src/test/app/assistant-temporal-net-worth.test.ts` (54).

No schema, migration, or backup-format change. No version bump.
