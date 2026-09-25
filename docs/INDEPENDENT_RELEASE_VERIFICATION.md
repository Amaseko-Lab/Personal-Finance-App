# Independent release verification — incomplete

Date: 2026-09-24. Reviewed candidate: `9ad1d0d97e09870e408873598d02b37a2ec72788`, version `1.0.0-rc.1`.

**Promotion is blocked. The independent audit and adjudication are incomplete; no production repairs or version changes were made.**

The checkout was refreshed by the owner during initial inspection. All results below concern the refreshed candidate unless explicitly identified as setup failures. Exact lockfile dependencies were installed with `npm ci --ignore-scripts`.

## Executable evidence

| Check | Observed result |
|---|---|
| `npm run typecheck` | PASS after installing the pulled candidate's missing dependencies |
| `npm test` | FAIL: 112 files, 1,035 tests; 1,031 passed, four five-second UI timeouts in csv-import-ui (one), goals-ui (one), plan-ui (two) |
| Focused timeout diagnostic | PASS: all 13 tests in those three files with `npx vitest run src/test/app/csv-import-ui.test.tsx src/test/app/goals-ui.test.tsx src/test/app/plan-ui.test.tsx --maxWorkers=2`; supplementary evidence only, not a replacement for the default gate |
| `npm run build` | PASS |
| `npm run test:e2e` | PASS: all 82 tests, 3.4 minutes, against production build and preview security headers; includes OPFS reload, offline recovery, CSP, and accessibility |
| `npm audit --json` | PASS: zero vulnerabilities |
| `git diff --check` | PASS on reviewed candidate |
| Persistent normal Chromium profile | PASS: full Chromium via `launchPersistentContext`, no manifest/installability errors, browser closed and reopened offline using same profile; five transactions, two accounts, schema 8, `opfs-sahpool`, exact net worth `$4,850.00` preserved; uncached network request failed as expected |
| Live deployed headers/deep links | NOT VERIFIED: deployment URL requested, not supplied during this run |

The first typecheck/test attempt lacked the new Anthropic SDK dependency and is not release evidence. The first browser attempt failed at process launch with sandbox `EPERM`; the successful 82-test run used approved elevated execution. The first npm audit request could not reach npm; the subsequent approved request returned the zero-vulnerability result above. No tests, assertions, or timeouts were altered.

## Independent review status

The requested three complementary auditors ran concurrently, with at most four active agents including the main verifier. Mechanical review used GPT-6 Luna; financial and platform review used GPT-6 Sol High. One narrow projection escalation used GPT-6 Astra XHigh after the mechanical auditor finished.

| Area | Status | Final counts |
|---|---|---|
| Financial/data integrity | Interrupted by account usage limit before final report | Unknown; do not interpret as zero |
| Platform/security/persistence | Interrupted by account usage limit before final report | Unknown; do not interpret as zero |
| Mechanical/release consistency | Complete | BLOCKER 0 / REQUIRED 0 / FOLLOW-UP 0 |
| Cross-system/main | Concrete reproductions obtained; final synthesis pending | Not finalized |
| Accepted consolidated findings | Incomplete | Not finalized; promotion prohibited |

The account usage limit also interrupted the targeted XHigh escalation before its final answer. Per the requested repair boundary, repairs must wait until the independent audit and consolidation finish.

## Findings and adjudication record

These are partial results, not a completed severity inventory. “Pending” is explicit where acceptance or severity has not been finalized.

| ID | Source agent | Severity | Area | Finding | Evidence | Accepted / Rejected | Reason | Required action |
|---|---|---|---|---|---|---|---|---|
| M1 | Main; XHigh escalation provisional concurrence | REQUIRED proposed | Dashboard/Plan integration | Opening a saved dashboard plan drops the selected month and changes the projection | `src/app/overview/query.ts` builds baseline at selected month; `src/app/overview/DashboardSections.tsx` links only scenario; `src/app/plan/PlanRoute.tsx` uses default current month | Pending final consolidation | Reproduced with memory Store, `seedPortfolio`, saved default scenario: August dashboard ends at 2056-08 with `$4,043,345.67`; September Plan for same scenario ends at 2056-09 with `$4,043,219.60`. Stage 17 promises the same baseline/engine; current tests pass matching months directly | Finish escalation; preserve valid month through the source link and destination, retain no-param current-month default, add actual route/drill regression if accepted |
| M2 | Main | REQUIRED proposed | Assistant/read-model attribution | Assistant labels all-date cleared net worth as historical month-end net worth | `src/app/assistant/engine.ts` `netWorth`; `src/app/overview/query.ts` returns `ledger.netWorth()` separately from historical points | Pending final consolidation | Reproduced on portfolio fixture for August: prose calls `$70,700.00` end-of-August net worth while authoritative August history is `$67,700.00` | Correct temporal wording or source consistently with existing current/historical contracts; add regression with facts later than selected month |
| M3 | Main | REQUIRED proposed | Release gates | Default unit-test gate fails due to UI timeouts | Full run: 1,031/1,035 passing; relevant files named above | Pending consolidation | A passing reduced-concurrency diagnostic would not replace the required default command | Focused diagnostic passed 13/13 at two workers; repair only demonstrated cause without weakening assertions, then rerun complete gates |
| B1 | Platform | REQUIRED proposed | Worker initialization/recovery | Failed worker `open` response is dereferenced as success; browser factory does not close connection when readiness rejects | `src/persistence/browser/worker-client.ts` constructor uses `r.value.backend` without checking `r.ok`; `src/store/factory.ts` awaits `conn.ready()` outside cleanup | Pending reproduction and consolidation | Worker returns structured error envelopes but startup bypasses normal envelope mapping | Reproduce with failed-open worker; verify typed error and worker cleanup, then repair and regression-test if accepted |
| B2 | Platform | Severity pending | Transaction isolation | Shared transaction depth can treat independent overlapping callbacks as nesting; unrelated successful write may be rolled back | `src/persistence/browser/worker-client.ts` `transaction`; `src/persistence/sqlite/oo1-connection.ts`; `src/store/store.ts` forwards callback; repository methods independently start transactions | Pending reproduction and targeted escalation | Auditor traced absence of callback ownership/serialization but did not finish executable reproduction or production-flow assessment | Isolate concurrent-write reproduction, inspect contracts and callers, escalate only this issue to Astra XHigh before choosing repair |
| B3 | Platform, reconsidered with main | Initially REQUIRED proposed | Backup compatibility | Proposed rejecting backups with future schemaVersion even when formatVersion supported | `src/store/backup.ts` `validateBackup`; `docs/PRODUCTION_PERSISTENCE_REPORT.md` describes schemaVersion as informational | Rejected | Backup format version is the compatibility gate. A future schema number alone does not establish lost data; undocumented hypothetical sections do not prove a defect. Auditor withdrew the proposal | No forward-schema rejection repair; finite/integer metadata validation may be assessed separately |
| A1 | Financial | Initially REQUIRED proposed | Import dedupe | Same-file identical no-ID CSV/QIF rows are classified as duplicates without a keep-both override | `src/import/types.ts` tuple identity; CSV/QIF seen-key handling; preview excludes Duplicate; existing tests enforce first occurrence wins | Pending contract adjudication | Legacy contract explicitly defines tuple identity; therefore legitimate-twin limitation must not automatically be called a regression or repaired by inventing new policy | Finish contract comparison with roadmap possible-duplicate behavior; classify limitation versus defect |

Mechanical audit found matching package/lock versions, consistent route and test inventories, no focused/skipped tests or debug markers, no increased global Playwright timeout, and no unexpected tracked environment file. It treated historical stage documentation as historical rather than current release claims.

## Escalation, repairs and re-verification

- M1 was sent to Astra XHigh with only relevant files/contracts/reproduction. Its provisional conclusion was a REQUIRED source-drill mismatch, not a projection-engine arithmetic defect. It recommended preserving the month and warned against bundling historical reconstruction of current balances. Usage exhaustion prevented the final result.
- No accepted production repairs have been performed.
- No regression tests have been added.
- No independent repair re-verification has occurred.
- Resume by completing A/B audit reports and the M1 escalation, reproducing B1/B2, finishing the consolidated table, then repairing accepted BLOCKER/REQUIRED findings only. Rerun focused tests, full gates, and independent repair verification before a final integration verdict.

The bullets above describe the state when this audit was recorded (audit record committed as `d6ece6b`). They are kept as written.

## Repair status after this audit (current)

| Commit | Role | Independent verdict |
|---|---|---|
| `d6ece6b` | Audit baseline (this record) | — |
| `4088d5f` | First repair attempt | Codex: B1, M1, M3 resolved; A1 false positive (classification accepted); **B2 BLOCKER not resolved; M2 not resolved**; repair report overstated B2/M2 |
| `bfdb9c2` | Round-2 candidate: explicit transaction ownership (B2) and temporal scope on every net-worth surface (M2) | Codex: M2, B1, M1, M3 resolved; A1 expected by contract; release evidence resolved; **B2 BLOCKER not resolved** (concurrent sibling nested operations on one handle interleaved savepoints; a rejected write persisted) |
| Round-3 commit (the commit that adds this row) | Local repair candidate for B2 only: per-handle serialization of nested transactions and statements | **Pending — local repair candidate awaiting independent verification** |

Local evidence for the round-3 candidate is in [`RC1_REPAIR_REPORT.md`](../RC1_REPAIR_REPORT.md). It is local evidence only, not independent acceptance; B2 is not claimed resolved. Promotion to 1.0.0 remains blocked on independent verification, Vercel production deployment with live-header checks, and the manual Chrome install check.
