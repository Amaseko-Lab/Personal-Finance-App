# Independent Verification Protocol

## Purpose

Independent verification decides whether one approved Meridian stage satisfies its acceptance boundary without compromising existing financial, persistence, security, accessibility, or application behavior. It is not a rubber stamp on the builder summary and not an invitation to expand scope.

## Independence

The verifier must not be the sole builder of the behavior under review. Start from:

- the verified baseline SHA;
- the approved stage entry and stage-specific implementation plan;
- the repository and full diff;
- current tests/configuration;
- relevant completed-stage and architecture documents.

The builder's summary may identify claimed behavior, but it is not evidence. Independently inspect definitions, callers, persistence mappings, tests, and user-visible paths.

## Severity levels

### BLOCKER

Financial-integrity problem, data loss/corruption, violated domain invariant, security-critical issue, or fundamental required behavior missing.

Stage cannot close.

Examples include floating-point authoritative money, non-atomic partial import, transfer imbalance, split double-counting, destructive undo affecting unrelated records, silent dedupe/data loss, migration/restore corruption, or an absent core journey that defines the stage.

### REQUIRED

Acceptance criterion not satisfied, meaningful regression, incorrect required behavior, or materially inadequate required verification.

Stage cannot close.

Examples include an incorrect mapping error, inaccessible required control, persisted result not verified across reload, missing regression test for a changed invariant, or a documented supported backup path that no longer works.

### FOLLOW-UP

Valid improvement outside the agreed stage acceptance boundary.

Stage may close.

Examples include a browser/project not required by the approved plan, optional polish, broader refactoring, or a pre-existing limitation unaffected by the stage. A desirable enhancement is not REQUIRED without evidence tying it to an acceptance criterion, regression, or invariant.

## Verification procedure

### 1. Establish review state

Run:

```bash
git rev-parse HEAD
git log -1 --format=%s
git status --short
git diff --stat
git diff --check
git diff
```

Confirm the comparison baseline and list all changed/untracked files. If the baseline is wrong, the diff includes unexplained work, or the builder cannot identify the intended review state, stop with `VERIFICATION ABORTED — invalid review state; human direction required.` This is a no-repair workflow stop, not a product finding and not an entry into the BLOCKER repair loop.

### 2. Build a traceability matrix

For every acceptance criterion, identify:

- implementation path(s);
- unit/domain test(s);
- persistence/Store integration test(s), if applicable;
- component test(s), if applicable;
- production E2E evidence, if applicable;
- failure/adversarial case;
- result: PASS, BLOCKER, REQUIRED, or NOT APPLICABLE with reason.

Also map each changed production module to at least one approved scope item. Unmapped production changes are scope findings.

### 3. Inspect code independently

Trace changed symbols to definitions and usages. Inspect adjacent call paths that share the same invariant, especially create/edit/delete, backup/restore, migration, reload, and error paths. Confirm actual installed dependencies and schema rather than following stale diagrams.

For financial/data changes, explicitly check:

- authoritative money remains integer-exact from input through persistence and formatting;
- SQLite signed-64-bit boundaries reject rather than truncate;
- classification uses explicit transaction kind, not sign heuristics;
- transfers remain paired, same-currency, distinct-account, exact zero-sum, atomic, and excluded from ordinary reporting/net-worth movement;
- authored splits reconcile exactly; parents affect balances once and children classify reporting;
- pending/cleared and opening-balance semantics remain unchanged unless explicitly approved;
- balances, budgets, goal progress, and report values remain derived rather than stored patches;
- budget month/rollover timing and goals contribution/deadline rules remain deterministic;
- import/rule/AI provenance is reviewable and no suggestion silently mutates money;
- migrations, backup, restore, undo, and deletion cannot lose or corrupt unrelated data.

### 4. Inspect tests rather than count them

Check that tests assert outcomes at the authoritative boundary, not merely implementation details or mocked callbacks. Financial mutation tests should read persisted facts and re-derive affected totals. Failure tests must prove no partial write. UI tests must not substitute React-calculated totals for domain output.

The verifier may add targeted adversarial tests to prove or disprove important invariants. Keep them narrow and stage-relevant. Do not rewrite production code as part of verification. If an adversarial test exposes a defect, preserve the test and report the finding; repair belongs to the repair loop.

Useful adversarial dimensions include:

- positive/negative/zero and signed-64-bit boundaries;
- invalid date shapes and impossible calendar dates;
- duplicate, reordered, repeated, and partially failing inputs;
- incoming/outgoing transfer legs, orphan/malformed pairs, direction reversal;
- split remainder and edit/delete behavior;
- pending versus cleared reporting;
- reload, close/reopen, backup/restore, migration failure;
- keyboard-only and narrow-viewport completion;
- datasets crossing page and performance thresholds defined by the stage.

### 5. Run verification

Run focused tests first, then the repository gates:

```bash
npm run typecheck
npm test
npm run build
npm run test:e2e
git diff --check
git status --short
```

Report exact file/test/E2E totals from output. Do not infer totals from documentation. A command not run must be named as unverified; do not replace it with historical evidence.

### 6. Check scope and documentation

Confirm:

- every change belongs to the approved stage or required regression coverage;
- explicit non-goals remain unimplemented;
- no dependency upgrade, test weakening, broad refactor, or unrelated defect repair slipped in;
- changed architecture/schema/backup contracts are documented accurately;
- current-state and stage-report claims match actual behavior and commands;
- deferred limitations are honest and do not imply coverage that was not performed;
- no later stage has begun.

Do not classify a pre-existing issue as stage-blocking unless the stage caused it, relies on it, or the approved acceptance boundary cannot be met safely because of it. Record other valid issues as FOLLOW-UP with evidence.

## Finding format

Each finding must contain:

```text
Severity: BLOCKER | REQUIRED | FOLLOW-UP
Title: concise failure statement
Acceptance/invariant: exact criterion or rule affected
Evidence: path:line, command output, and/or minimal reproduction
Impact: financial/data/user/verification consequence
Required repair: smallest behavior and regression coverage needed
Scope note: why this is inside or outside the approved stage
```

Avoid vague quality judgments. A finding must be reproducible or tied to explicit repository evidence.

## Verdicts

Use exactly one:

- `FAIL — BLOCKER findings remain; Stage N cannot close.`
- `FAIL — REQUIRED findings remain; Stage N cannot close.`
- `PASS WITH FOLLOW-UPS — Stage N may close; listed follow-ups remain outside scope.`
- `PASS — Stage N satisfies the approved acceptance boundary.`

Any BLOCKER takes precedence over REQUIRED. A PASS verdict requires all mandatory gates run and green, no unexplained diff, and zero open BLOCKER/REQUIRED findings. FOLLOW-UP items must not be silently repaired unless the stage is formally re-scoped.

## Re-verification after repair

Review the repair diff and regression test, rerun the focused reproduction, inspect adjacent invariant paths, and rerun all mandatory gates. Reassess the complete stage diff, not only the last patch. A repair that changes acceptance semantics or introduces a new architecture decision returns to human approval.

Repair limits are two attempts per finding and three cycles per stage. If exceeded, issue a failure verdict and request human review rather than continuing modifications.

## Verifier report

Conclude with:

1. baseline and reviewed diff;
2. acceptance traceability summary;
3. findings grouped by severity;
4. adversarial tests added or run;
5. exact gate results/counts;
6. unverified paths and limitations;
7. scope assessment;
8. one exact verdict line.

The lead independently adjudicates the report; the verifier does not commit, push, start repairs, expand scope, or begin the next stage.