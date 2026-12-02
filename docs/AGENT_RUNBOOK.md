# Agent Runbook

## Mission

Execute exactly one approved Meridian stage with minimal human supervision while preserving financial/data integrity, scope, evidence, and a clean committed baseline. The lead/orchestrator owns the result and must not blindly trust subagent summaries.

Work now arrives as GitHub issues, one per task, as described in [`docs/AGENT_WORKFLOW.md`](AGENT_WORKFLOW.md); the issue is the authorization and names the scope. Use this runbook for the procedure (baseline, verification, review, commit). An authorization covers one task only. It does not authorize the following stage, a push, unrelated repairs, or speculative architecture changes.

A whole-codebase review is a separate, read-only procedure. See [Codebase bug hunt](#codebase-bug-hunt).

## Permanent controls

1. Repository implementation and current completed-stage documents are the source of truth.
2. A stage begins only from its approved clean commit and ends only at a new verified clean commit.
3. Exact-money, transfer, split, pending, derived-state, provenance, and backup/migration invariants outrank convenience.
4. Tests may be added or strengthened; valid tests are never weakened or deleted to force PASS.
5. Subagent success claims require lead verification through repository reads, diffs, and command output.
6. Stop before the next stage.

## Model-cost policy

### Use the cheapest capable agent for

- file inventories and symbol/call-site maps;
- extracting scope or acceptance criteria;
- established-pattern CRUD or UI subtasks with narrow files;
- fixtures and straightforward unit/component tests;
- mechanical documentation and path-reference checks;
- formatting, `git diff --check`, and repeated gate execution.

Candidates include Claude Haiku 5.5 (cheapest, for reading-heavy sweeps and inventories), Claude Sonnet 5.5 (for checking findings and routine builds), or another inexpensive capable model when available. Choose by capability, not name alone.

### Escalate to stronger reasoning for

- new or disputed architecture boundaries;
- ambiguous transaction signs, transfers, splits, budgets, goals, dedupe, or available-funds semantics;
- migrations, restore behavior, data loss/corruption risk;
- changes spanning domain + persistence + application contracts;
- unexpected regressions or contradictory tests/docs;
- conflicting reviewer findings;
- final stage synthesis and closure.

Do not use multiple expensive agents to inspect the entire repository. Default to at most five concurrent inexpensive agents and one focused strong reviewer per stage; the lead must record a reason before exceeding either budget. A codebase bug hunt has its own budget (see below). One focused stronger review is preferable to redundant broad reviews. If model selection is unavailable, say so in the closeout; never misreport the model used.

## One-stage execution procedure

### Step 1 — Establish baseline or stop

Read `CURRENT_STATE.md`, the latest completed-stage report, `docs/NEXT_STAGES_PLAN.md`, and `docs/DEVELOPMENT_WORKFLOW.md`. Run:

```bash
git rev-parse HEAD
git log -1 --format=%s
git status --short
npm run typecheck
npm test
npm run build
npm run test:e2e
git status --short
```

Compare SHA, subject, status, and exact test totals to the documented known-good baseline. A mismatch is a hard stop. Do not reset, stash, clean, or repair it.

### Step 2 — Take exactly one task

Take the GitHub issue you were assigned (see `docs/AGENT_WORKFLOW.md`); `docs/NEXT_STAGES_PLAN.md` lists candidate work but does not select it. Confirm the verified HEAD is the baseline the issue names. Extract objective, scope, non-goals, invariants, acceptance criteria, dependencies, and risks.

If the task is ambiguous because documents disagree, stop and ask.

### Step 3 — Focused repository reconnaissance

Delegate narrow read-only work in parallel:

- relevant domain/invariants and tests;
- persistence/schema/backup/store paths;
- application/UI patterns and components;
- verification/E2E fixtures and configuration;
- documentation conflicts that could mislead implementation.

Require citations to exact paths/lines and an explicit “no files modified.” The lead resolves disagreement by reading only necessary areas. Do not let every agent traverse the full repository.

### Step 4 — Produce the stage-specific implementation plan

Turn the approved roadmap entry into ordered, non-overlapping tasks. Each task states:

- exact objective and likely paths;
- prerequisite tasks;
- invariant/acceptance criteria served;
- test-first RED/GREEN evidence where financial or persistence behavior changes;
- focused and full verification commands;
- forbidden scope;
- expected handoff artifact.

Lock unresolved product, financial, migration, and destructive-operation decisions before implementation. Ask the human only when repository evidence cannot decide safely.

### Step 5 — Delegate implementation economically

Assign cheap capable builders where patterns are established. Keep risky schema or cross-domain work under the lead or a stronger specialist. Parallelize only tasks with disjoint files and settled interfaces. Never permit concurrent edits to schema/migrations, shared Store interfaces, backup formats, or the same component family.

Every builder brief must include:

- baseline and stage identifier;
- bounded files and behavior;
- exact invariants and non-goals;
- required tests and gates;
- no commit/push/next-stage authority;
- request for changed-file list, concise rationale, and real command output.

### Step 6 — Integrate continuously

For each returned task, the lead:

1. reads the actual diff;
2. traces changed symbols to callers and tests;
3. rejects unrelated edits;
4. runs the focused tests;
5. checks cross-task contract compatibility;
6. records unresolved risks.

Do not integrate by trusting a summary, test count, or claimed file path. External side effects and generated files require direct read-back/status verification.

### Step 7 — Builder verification

When scope is implemented, run the complete gates and inspect the complete diff:

```bash
npm run typecheck
npm test
npm run build
npm run test:e2e
git diff --check
git status --short
git diff --stat
git diff
```

Record exact counts. A builder PASS means only that independent review may begin.

### Step 8 — Launch independent verification

Use a fresh agent that did not build the affected behavior. Provide the baseline SHA, approved stage text, and repository path. Require it to follow `docs/VERIFICATION_PROTOCOL.md` and independently inspect code, tests, and relevant sibling paths.

The verifier may add narrow adversarial tests when necessary. It must not refactor implementation, broaden product scope, or treat possible improvements as required acceptance work.

### Step 9 — Classify and adjudicate

The lead checks every finding against code and stage criteria:

- **BLOCKER:** financial integrity, data loss/corruption, invariant/security failure, or fundamental required behavior missing.
- **REQUIRED:** unmet acceptance criterion, meaningful regression, incorrect required behavior, or materially inadequate required verification.
- **FOLLOW-UP:** valid improvement outside the approved boundary; stage may close.

Use a stronger neutral agent only when findings conflict or financial semantics remain ambiguous. Majority vote is not evidence.

### Step 10 — Targeted repair loop

For each accepted BLOCKER/REQUIRED finding, assign the smallest repair plus regression coverage. No cleanup, docs, or follow-up work accompanies a repair. Run focused tests, then all gates, then targeted independent re-verification.

Limits:

- maximum two repair attempts per finding;
- maximum three repair cycles per stage;
- stop immediately if a repair needs an unapproved architecture/product decision or threatens persisted data.

On limit exhaustion, preserve the tree, report its exact status/diff and request human review. Never loop indefinitely or weaken a test.

### Step 11 — Documentation after PASS

Only after zero open BLOCKER/REQUIRED findings:

- update `CURRENT_STATE.md`;
- create the stage report;
- update authoritative architecture documentation only for contracts actually changed;
- record exact gate counts, independent verifier verdict, repairs, limitations, non-goals, and next-stage boundary.

Use a cheap documentation agent for a draft or cross-check, but the lead verifies every claim/path against the repository. Do not declare the next stage started.

### Step 12 — Final verification and diff audit

Rerun all gates after documentation. Inspect all changes since the baseline, not just the last repair. Verify no production test hook, dependency, generated output, secret, unrelated cleanup, test weakening, or undocumented migration slipped in. Run `git diff --check` and ensure every referenced path exists.

Any change after final gates requires final gates again.

### Step 13 — Commit, verify, stop

Commit only if authorized by the instruction and repository workflow. Do not push unless explicitly requested. Read back the full SHA, subject, and clean status. Report the new baseline and stop. Never begin planning or implementation of the following stage.

## Mandatory stop conditions

Stop and request human review when:

- baseline mismatch or dirty starting tree;
- no unambiguous approved stage;
- acceptance criteria conflict with implementation reality;
- unresolved financial semantics or data-integrity concern;
- migration/restore compatibility cannot be proven;
- required action crosses a stated non-goal;
- unrelated defect blocks completion;
- independent BLOCKER/REQUIRED cannot be repaired within limits;
- tests/gates are flaky, contradictory, or cannot be run;
- credentials, destructive history changes, dependency replacement, or external publication would be required;
- commit is not authorized by the applicable instruction/workflow.

## Evidence ledger for the closeout

The lead's final closeout must state:

1. old baseline SHA/subject and initial gate results;
2. stage executed and acceptance outcome;
3. agents/models used, bounded assignments, and any model-selection limitation;
4. changed files and migration/backup impact;
5. independent findings by severity and repair results;
6. final command results with exact files/tests/E2E counts;
7. complete-diff scope assessment and remaining FOLLOW-UP risks;
8. new commit SHA/subject and clean status, or why no commit occurred;
9. explicit confirmation that the next stage was not started.

If the stage fails, replace completion claims with the exact blocker, dirty-file state, repair attempts used, and human decision required.

## Codebase bug hunt

A read-only review of the whole codebase that ends in a verified findings report. It is separate from stage execution. It changes no repository files, and it does not authorize fixes. Each fix goes through the normal stage or PR flow afterwards.

### When to run one

- before a release, or after several stages land without a whole-codebase review;
- after a change to money, transfer, sync, backup or migration code that touched many modules;
- when the human asks for one.

### Shape: sweep, verify, merge

One agent reviewing everything misses most bugs: its context fills up and it reports done early. Instead, many cheap agents each read one area in full. A stronger agent then checks every finding against the code, because sweepers over-report. The lead merges the results.

| Phase | Model | Count | Job |
|---|---|---|---|
| Sweep | Haiku 5.5 | one per area (about 10) | Read every non-test file in the area and report suspected bugs with a concrete trigger. |
| Verify | Sonnet 5.5 | one per sweep report | Check each finding against code, tests and docs, and give it a verdict. Reproduce cheaply where possible. |
| Merge | lead (Opus 5.5) | 1 | De-duplicate, check against `CURRENT_STATE.md` known issues, re-read the code behind every P1, and write the report. |

Budget: this procedure may exceed the five-concurrent-agent default in [Model-cost policy](#model-cost-policy). Run all sweepers in parallel. Start each verifier as soon as its sweep report arrives, so verifiers overlap the remaining sweeps. Skip verifying a finding another verifier already holds, and record the duplicate. A full pass over about 37k lines of `src/` used about 2.2M Haiku tokens and 1.2M Sonnet tokens (2026-10-10). Locally these run on the Claude Code subscription. Claude Managed Agents dynamic workflows can run the same shape on API credits, but need a session budget cap and send the code to Anthropic's sandbox. Use them only when the human chooses that.

### Step 1: split into areas

Size areas from current line counts, about 2–5k lines each, and keep tightly coupled modules together:

```bash
git ls-files 'src/*' | grep -E '\.(ts|tsx)$' | grep -v '^src/test/' | awk -F/ '{print $2"/"$3}' | sort -u
```

The 2026-10-10 split, to reuse unless the tree has changed:

1. `src/domain/money/`, `src/domain/ledger/`
2. the other `src/domain/` folders
3. `src/store/` except `backup.ts`
4. `src/store/backup.ts`, `src/persistence/`
5. `src/import/`, `src/receipts/`, `src/ai/`
6. `src/sync/`, `src/app/sync/`
7. `src/app/transactions/`
8. `src/app/{overview,reports,net-worth}/`, `src/viz/`, `src/components/charts/`
9. `src/app/{budget,goals,plan,investments,settings,assistant}/`
10. `src/app/{store,shell,sections,pwa}/`, `src/app/App.tsx`, `src/components/ui/`, `src/security/`

Give each sweeper a focus line naming the risks particular to its area (for example "encryption envelope, conflict overwrite, partial restore" for sync).

### Step 2: sweep brief

Write the brief once to a scratch file. Each sweeper prompt is then "read the brief, then your area is X". It must say:

- **Read-only.** Edit nothing, make no state-changing git calls, and stay in the area except to trace a call. Do not report bugs in tests.
- **What counts as a bug.** A wrong result, a crash, data loss or corruption, a leak, or a broken invariant, each for a concrete input or state. List this project's invariants from [AGENTS.md](../AGENTS.md) Rules and Review guidelines.
- **What not to report.** Style, refactors, missing features, and anything without a concrete trigger.
- **Report format**, one block per finding, most severe first:

  ```
  ### F<n>: <title>
  - File: <path>:<line>
  - Severity: P0 (data loss/corruption, money wrong, leak) | P1 (wrong result/crash in normal use) | P2 (edge case)
  - Confidence: high | medium | low
  - Trigger: <concrete input/state>
  - Wrong outcome: <what happens vs what should happen>
  - Evidence: <short code quote and related code checked>
  ```

  End with a coverage note listing the files read in full and any skipped, with reasons.

### Step 3: verify brief

The verifier gets the sweeper's findings verbatim, plus the specific questions the lead wants answered. It must:

- read the cited code and its surroundings, the tests under `src/test/`, `CURRENT_STATE.md` and the relevant `docs/architecture/*.md`;
- check **intent**: a documented, test-locked behaviour is not a bug unless it breaks an AGENTS.md or FINANCIAL_ENGINE.md invariant;
- check **reachability**: find a real UI, import, restore, sync or seed path that produces the trigger;
- stay read-only in the repo. Throwaway reproduction tests go in the session scratch directory only.

Verdicts:

- **CONFIRMED**: real, reachable, wrong as described
- **PLAUSIBLE**: likely real, but reachability or intent is unconfirmed
- **INTENDED**: documented or deliberate
- **UNREACHABLE**: no real path produces the trigger; note it as optional hardening
- **WRONG**: the code doesn't do what was claimed

Each verdict carries the verifier's own severity, a 2–5 sentence reason and, for CONFIRMED or PLAUSIBLE, a one-line fix sketch. A clearly real bug found nearby is added as `NEW-<n>`.

### Step 4: merge and report

The lead keeps a running results log as verdicts arrive, then:

1. re-reads the code behind every P1 itself before reporting it;
2. folds duplicates into one entry and leaves out known issues already listed in `CURRENT_STATE.md`;
3. separates **decisions for the human** from bugs. These are items that change money, budget, transfer, split or dedupe semantics, need a schema or backup-format change, or are product calls (see [AGENTS.md](../AGENTS.md) "When to stop and ask"). Give each a recommended answer;
4. checks `git status --short` matches the starting state, and removes scratch files. If a verifier linked `node_modules` into the scratch directory, remove only the link (`cmd /c rmdir <link>` on Windows), never recursively.

The report gives the method, counts (reported / confirmed / plausible / ruled out), P1s with file:line, trigger and fix, confirmed P2s grouped by area, plausible items, decisions, and a short ruled-out list with the reason for each. Do not commit the report unless asked. Fixes follow as separate test-first changes.
