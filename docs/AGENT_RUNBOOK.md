# Agent Runbook

## Mission

Execute exactly one approved Meridian stage with minimal human supervision while preserving financial/data integrity, scope, evidence, and a clean committed baseline. The lead/orchestrator owns the result and must not blindly trust subagent summaries.

Use this runbook only after a human authorizes a specific stage, for example: “Execute the next approved stage according to `docs/AGENT_RUNBOOK.md`.” That instruction authorizes one stage only. It does not authorize the following stage, a push, unrelated repairs, or speculative architecture changes.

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

Candidates include Luna, Terra, DeepSeek V4.1, or another inexpensive capable model when available. Choose by capability, not name alone.

### Escalate to stronger reasoning for

- new or disputed architecture boundaries;
- ambiguous transaction signs, transfers, splits, budgets, goals, dedupe, or available-funds semantics;
- migrations, restore behavior, data loss/corruption risk;
- changes spanning domain + persistence + application contracts;
- unexpected regressions or contradictory tests/docs;
- conflicting reviewer findings;
- final stage synthesis and closure.

Do not use multiple expensive agents to inspect the entire repository. Default to at most five concurrent inexpensive agents and one focused strong reviewer per stage; the lead must record a reason before exceeding either budget. One focused stronger review is preferable to redundant broad reviews. If model selection is unavailable, say so in the closeout; never misreport the model used.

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

### Step 2 — Select exactly one approved stage

Choose the earliest uncompleted approved stage in `docs/NEXT_STAGES_PLAN.md`. Confirm its predecessor is the verified HEAD. Extract objective, scope, non-goals, invariants, acceptance criteria, dependencies, and risks.

If “next approved stage” is ambiguous because documents disagree, stop for human selection.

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