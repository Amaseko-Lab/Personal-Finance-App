# CURRENT_STATE.md — Stage 7 (Categorization and Account Lifecycle) Complete

> Stages 0/0.5 (product + architecture), 1A (`Money`), 1B (ledger), 1C (budget
> engine), 1G (SQLite-WASM + OPFS spike), 2 (production Store), 3
> (savings-goals domain + persistence), 4 (design-system foundation + application
> shell), 5 (transaction application UI), and **Stage 6 — safe CSV import — are
> complete. Stage 7 adds account/category lifecycle, manual categorization,
> deterministic rules, inspectable preview, and provenance. See
> `docs/STAGE7_REPORT.md`.

## What Stage 7 produced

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

## What Stage 6 produced

- **`src/import/` — pure import adapter:** a narrow CSV decoder (UTF-8 text with
  optional BOM, comma/header RFC4180-style quoting, LF or CRLF only, escaped
  quotes, blank records ignored), column-mapping validation, strict row
  normalization/validation, deterministic dedupe, and a frozen commit-ready
  result. It imports no React, no Store, no SQL, and uses no wall clock or
  randomness. See `docs/STAGE6_REPORT.md` for the locked dialect policy.
- **Import provenance persistence (schema V4):** additive `import_batches` and
  `import_rows` tables give each accepted batch an identity, an exact persisted
  count/total, per-row source identity, and a unique dedupe key. The legacy V2
  `transactions.import_row_id` column is untouched. Format-2 backups carry this
  provenance; legacy format-1 backups still restore, with empty provenance.
- **`store.importBatches` — atomic import operations:** `commit` revalidates the
  whole batch (account/currency agreement, ownership, kind, sign, status, exact
  count and total, signed-64-bit bounds, unique keys/records/ids) and then writes
  transactions and provenance in one SQLite transaction, so any failure leaves
  zero rows. `undo` removes every transaction owned by the batch — and only those
  — atomically.
- **`src/app/transactions/` — CSV import journey:** a transaction-adjacent
  **Import CSV** action drives an explicit five-step flow: select file → map
  columns + amount orientation → validate/duplicate review → preview exact totals
  → commit, with an import result offering Undo and Close. Commit and undo reload
  authoritative Store data.
- **Bounded, reload-surviving undo affordance:** only the latest result batch id
  is kept (sessionStorage `meridian.stage6.latestImportBatchId`), and the result is
  re-read from the Store on mount. Closing the result — or undoing — ends the
  affordance. There is no import-history UI.
- **Financial boundary preserved:** every imported amount is exact `Money` parsed
  from the CSV and revalidated in the repository; React neither parses nor
  arithmetic-reduces CSV values. Imported rows are unsplit, uncategorized
  income/expense facts (pending or cleared); transfers and opening balances are
  not importable.

## Key decisions (Stage 6)

1. **A narrow, documented CSV dialect beats convenience:** one delimiter, one
   encoding, LF or CRLF, and an explicit date-format set. Anything else is an
   actionable rejection rather than a guess.
2. **Sign never determines classification on its own:** the user states the
   amount orientation once, the importer writes explicit income/expense kinds and
   the signed value, so a bank's inverted convention cannot silently invert
   reporting.
3. **Dedupe identity is adapter + account scoped:** a mapped external id when
   present, otherwise the normalized (date, amount, status, memo) tuple. First
   same-file occurrence wins; duplicates are excluded and cannot be forced in.
4. **Provenance is a first-class table, not an opaque hint:** the previous
   write-only `import_row_id` could not answer "have I imported this?", so Stage 6
   added queryable batch/row provenance with database-level uniqueness.
5. **Undo scope is the batch, decided by ownership:** imported rows are ordinary
   ledger facts, so undo deletes exactly the ids the batch owns, regardless of
   later edits to those rows.
6. **Backup format is versioned honestly:** import provenance is a real format
   change (v2); older v1 backups keep restoring.

## Stage 7 verification (all green)

- `npm run typecheck` → PASS.
- `npm test` → **48 files / 487 tests, 0 failures**.
- `npm run build` → PASS (production build succeeds).
- `npm run test:e2e` → **17 tests passing** (Chromium).
- `git diff --check` → PASS.

Independent final audit found no unresolved Stage 7 REQUIRED/BLOCKER findings.

## Verification (Stage 6 baseline)

- `npm run typecheck` → PASS (app, node, and E2E TypeScript projects).
- `npm test` → **45 files / 457 tests, 0 failures**.
- `npm run build` → PASS (production build succeeds → `dist/`).
- `npm run test:e2e` → **16 tests passing** (Chromium), including the Stage 6
  import journey, a keyboard-only compact-viewport import, and the existing
  transaction/persistence/responsive/boot-failure coverage.

Independent verification found no BLOCKER and no open REQUIRED findings after one
targeted repair cycle; the verifier's verdict was `PASS WITH FOLLOW-UPS`.

## Files (important)

```text
src/import/{csv,index}.ts                                # pure CSV adapter + mapping/validation/dedupe/preview
src/persistence/{schema,migrations}.ts                   # additive V4 import provenance
src/store/{import-repository,store,repositories,backup}.ts  # atomic commit/undo, Store wiring, backup v2
src/app/transactions/{ImportCsvPanel.tsx,ImportCsvPanel.css,import-commands.ts,TransactionsPage.tsx}
src/test/import/*.test.ts, src/test/store/import-repository.test.ts, src/test/app/csv-import-*.test.ts(x)
src/test/fixtures/import/*.csv, e2e/fixtures/import-mixed.csv
e2e/import.spec.ts                                        # production OPFS import + keyboard/compact journeys
```

## Known / deferred limitations

- Manual deletion of an imported transaction outside the import flow cascades its
  provenance row, so that batch's `undo` fails **explicitly**
  (`ownership is incomplete`) instead of deleting anything ambiguous. No silent
  over-deletion, but the affordance is dead-ended for that batch; no regression
  test pins this path (independent verifier FOLLOW-UP).
- Playwright runs Chromium only; mobile coverage is a viewport size, not a
  real-device browser project.
- Large-file responsiveness has no approved threshold and was not benchmarked;
  streaming/worker parsing stays deferred.
- The `?seed=1` and `?forceBootFailure=1` test URL switches remain in the
  production bundle.
- Delete confirmation still uses `window.confirm`.
- `npm audit` was not part of Stage 6 verification.
- Stage 0 architecture documents remain partly aspirational where they conflict
  with shipped behavior; `DATABASE.md` was updated for V4/v2 only.

## Next recommended task

No next-stage implementation has begun. Account management, categories and manual
categorization, deterministic rules, split authoring, budget UI, goals UI,
overview/net-worth, visualization, and AI remain separate approved-stage scope in
`docs/NEXT_STAGES_PLAN.md`; Stage 6 completed only the CSV import slice above.
