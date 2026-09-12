# Development Workflow

## Purpose

This is the permanent lifecycle for one approved Meridian development stage. It protects financial integrity, controls scope and model cost, and leaves each completed stage as a reproducible known-good baseline.

```text
KNOWN-GOOD BASELINE
→ BASELINE VERIFICATION
→ STAGE PLAN
→ IMPLEMENTATION
→ BUILDER VERIFICATION
→ INDEPENDENT REVIEW
→ REPAIR IF REQUIRED
→ RE-VERIFICATION
→ DOCUMENTATION
→ FINAL GATES
→ COMMIT
→ NEW KNOWN-GOOD BASELINE
→ STOP
```

A later stage never begins until the preceding stage has a verified clean commit. “Implementation complete,” green tests in a dirty tree, or an uncommitted documentation update is not a baseline.

## Roles

- **Human approver:** approves the stage boundary and any product/architecture decision that exceeds it; authorizes execution and, where repository policy requires, commit.
- **Lead/orchestrator:** owns baseline verification, evidence synthesis, delegation, integration, scope control, finding classification, final diff review, and the close/stop decision. Subagent claims are evidence leads, not facts until checked.
- **Builder(s):** implement bounded tasks and provide diffs plus command output.
- **Independent verifier:** starts from the approved plan and repository, not the builder summary; inspects implementation/tests and reports findings under `docs/VERIFICATION_PROTOCOL.md`.
- **Repair agent:** addresses only accepted BLOCKER/REQUIRED findings and their regression coverage.

One agent must not serve as both the sole builder and the independent verifier for a stage.

## 1. Known-good baseline

Record:

- full commit SHA and subject;
- branch and upstream relation;
- `git status --short`;
- expected gate commands and exact test counts from the latest completed-stage report.

Current baseline when this workflow was authored is Stage 5 commit `0cb684fe30f4ba77d48d78bd8929f59ff5f2ebf7`, with 40 files / 419 Vitest tests and 14 Playwright tests.

### Stop conditions

Stop without repair if the SHA, commit subject, expected counts, or clean-tree state materially differs from the approved baseline. Report the discrepancy and request human direction. Generated ignored files are not a reason to reinterpret tracked changes. Never reset, stash, clean, amend, or “fix forward” an unexplained baseline.

## 2. Baseline verification

From the repository root run, in order:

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

Capture exact files/tests/E2E totals. If any command fails, or verification changes tracked files, stop. Baseline repair is a separate approved task.

## 3. Stage plan

Read the approved stage in `docs/NEXT_STAGES_PLAN.md`, current state/report, relevant architecture documents, implementation, tests, and configuration. Inspect actual symbols and schema before naming files or APIs.

Create a stage-specific implementation plan that locks:

- objective and acceptance criteria;
- scope and explicit non-goals;
- dependencies and migration/backup implications;
- affected financial invariants;
- application and accessibility behavior;
- unit/integration/component/E2E coverage;
- task ownership and integration order;
- stop conditions and open human decisions.

If the approved roadmap and repository materially disagree, stop for plan revision. Do not reinterpret the roadmap during implementation.

## 4. Economical delegation

Use the cheapest capable model for each bounded task. Prefer inexpensive agents for repository inventories, narrow CRUD/UI work with an established pattern, fixture/test mechanics, documentation, formatting, and repetitive gate execution. Use stronger reasoning only for architecture boundaries, ambiguous financial semantics, migrations with data-integrity risk, cross-domain composition, unexpected regressions, and conflicting review findings.

Do not delegate merely to increase agent count. Default to no more than five concurrent inexpensive agents and one focused strong reviewer per stage. Exceeding either budget requires the lead to record why narrower work or cheaper capability was insufficient. Do not have several expensive agents read the whole repository. Parallelize independent read-only or disjoint tasks; serialize schema/API prerequisites and overlapping edits. The lead must verify every integrated diff and relevant command itself.

If the runtime cannot select a model explicitly, record that limitation and still keep tasks narrow; do not claim a cheaper model was used.

## 5. Implementation

- Start only after explicit stage authorization.
- Assign builders non-overlapping bounded tasks with exact scope, paths, invariants, tests, and forbidden changes.
- Use test-first work for financial rules, persistence semantics, and defect repairs.
- Reuse current domain, Store, application, and design-system seams; repository implementation overrides stale aspirational docs.
- No dependency upgrades, broad refactors, test weakening, production-semantic changes, or documentation cleanup outside approved scope.
- Builders do not commit unless the lead explicitly assigns a commit boundary consistent with repository policy.
- The lead checks `git diff`, `git status`, and overlapping behavior before integrating the next dependent task.

### Implementation stop conditions

Stop and request human review when:

- an acceptance criterion needs an unapproved product or financial decision;
- a migration cannot preserve existing data/backup behavior with confidence;
- a financial invariant appears contradictory or underspecified;
- required work crosses an explicit non-goal;
- an unrelated pre-existing defect blocks the stage;
- changes would require history rewrite, secret access, destructive repository action, or unapproved dependency replacement;
- two repair attempts on the same finding fail, or three total repair cycles have occurred;
- tests are flaky or contradictory enough that PASS cannot be established honestly.

## 6. Builder verification

Builders run focused tests during work. Before review, the integrated tree must pass:

```bash
npm run typecheck
npm test
npm run build
npm run test:e2e
```

The lead records exact counts and inspects:

```bash
git status --short
git diff --stat
git diff --check
git diff
```

Builder verification is not independent verification. A green suite does not prove scope or semantics.

## 7. Independent review

Give the verifier the approved stage plan, baseline SHA, and repository path—not a conclusion to confirm. The verifier follows `docs/VERIFICATION_PROTOCOL.md`, independently reads the diff and affected call paths, runs relevant tests, and may add targeted adversarial tests to prove/disprove an invariant.

The lead classifies each finding:

- **BLOCKER** or **REQUIRED:** stage cannot close; enter targeted repair.
- **FOLLOW-UP:** record outside the stage unless it is reclassified with acceptance-boundary evidence.
- **Not a finding:** explain why with repository/plan evidence.

Conflicting findings are resolved by the lead through focused inspection or one stronger neutral reviewer, not by majority vote.

## 8. Repair and re-verification

A repair brief contains only:

- accepted finding and severity;
- root-cause evidence;
- allowed files/behavior;
- required regression test;
- commands to run;
- explicit prohibition on unrelated cleanup.

After every repair, rerun the focused regression plus all four gates. Return the full change to independent verification for the affected invariant and adjacent paths. Never delete, skip, loosen, or rewrite a valid test merely to obtain green.

At most two repair attempts are allowed per finding and at most three repair cycles per stage. Exceeding either limit requires human review.

## 9. Documentation

Only after independent review has no open BLOCKER/REQUIRED findings:

- update `CURRENT_STATE.md` to the completed stage;
- add the stage report with objective, exact scope, decisions, invariants, tests, defects/repairs, verifier verdict, limitations, explicit non-goals, and next boundary;
- update architecture docs only where the approved stage changed an authoritative contract;
- update test counts and important paths from real command output;
- keep historical reports historical—do not rewrite them to look current.

Documentation must not declare a later stage begun. Deferred items are not automatically the next stage.

## 10. Final gates and complete diff

From the documented near-final tree run:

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

Confirm:

- all acceptance criteria are evidenced;
- zero open BLOCKER/REQUIRED findings;
- test counts did not shrink without an explicit approved explanation;
- no secrets, generated artifacts, dependency drift, unrelated files, or test weakening;
- migration and backup compatibility are documented where relevant;
- docs, implementation, and actual commands agree;
- the intended commit includes the complete stage and nothing else.

Any code change after these gates invalidates them and requires the full final gate sequence again.

## 11. Commit and new baseline

Commit only when the human instruction or established repository workflow authorizes it. Use one stage-level commit unless an approved plan specifies otherwise. Then verify:

```bash
git rev-parse HEAD
git log -1 --format=%s
git status --short
```

Record the new full SHA, subject, exact gate counts, verifier PASS, and clean status in the closeout. Do not push unless explicitly asked.

## 12. Stop

Stop immediately after establishing the new known-good baseline. Do not inventory, plan, scaffold, or implement the next stage in the same authorization. A new stage requires a new explicit instruction and a fresh baseline verification.

## Failure closeout

When a stage cannot close, report:

- last verified baseline;
- exact failed command/finding and evidence;
- current dirty files and whether they are safe, partial, or unknown;
- repair attempts used;
- decision required from the human;
- confirmation that no later stage began.

Never describe an unverified or dirty state as complete.