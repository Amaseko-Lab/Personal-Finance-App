# Stage 6 Report — Safe CSV Import

## Objective

Deliver a complete, review-before-write CSV import journey over the production
Store: file parsing, column mapping, row validation, deterministic duplicate
review, preview, atomic commit, and a bounded undo — with imported rows carrying
enough provenance for deduplication to be auditable, deterministic, and
reproducible after reload, backup, and restore.

## Scope Completed

Stage 6 added a pure CSV adapter (`src/import/`), additive import provenance
persistence (schema V4) with atomic commit/undo (`store.importBatches`), format-2
backup support with legacy format-1 restore, and a transaction-adjacent import
journey on `/transactions` whose result offers Undo and Close.

The scope is deliberately narrow: Stage 6 imports **unsplit, uncategorized
income/expense rows** (pending or cleared) only. It does not import transfers or
opening balances, and it does not implement categorization, rules, split
authoring, account management, budget UI, overview, or goals UI.

## Locked CSV policy

The implementation plan locked these decisions before coding; they are what the
tests enforce:

| Decision | Policy |
|---|---|
| Encoding / dialect | UTF-8 text (optional leading BOM), comma delimiter, RFC4180-style double-quoted fields with doubled-quote escaping, LF or CRLF only, blank records ignored. No delimiter or encoding auto-detection. A lone bare `CR` is rejected with an actionable error. |
| Header | First non-blank record is the header; headers must be non-empty and unique. |
| Mapping | Required and distinct: date, memo/payee, amount. Optional: status, external id. Missing or conflicting mappings are refused before any row work. |
| Dates | Canonical `YYYY-MM-DD` and explicit US `MM/DD/YYYY` only; normalized by string construction (never a timezone-based conversion); whitespace, non-canonical shapes and impossible calendar dates are invalid. |
| Amounts | Canonical signed decimal only (`[+-]?digits[.dd]`); currency symbols, grouping separators, whitespace, scientific notation, and more than two decimals are invalid. Zero is invalid. Values outside signed 64-bit minor units are invalid **before** preview. |
| Orientation | The user states one orientation for the whole file: positive values are money in, or positive values are money out (inverted bank convention). |
| Classification | The importer writes explicit `income`/`expense` kinds with income positive and expense negative. Classification never derives from sign alone. |
| Status | Blank or omitted → `cleared`; exact lowercase `cleared`/`pending` accepted; anything else is invalid (never guessed). |
| Rows | Unsplit and uncategorized only. No opening balances, no transfers, no splits. |
| Malformed rows | Stay visible and excluded with a stable 1-based source record **and** physical line identity plus an actionable reason. Valid rows still preview. |
| Duplicates | Deterministic, visibly excluded, and cannot be force-included in Stage 6. |
| Dedupe identity | Scoped to `csv-v1` + destination account. A mapped non-blank external id is the identity; otherwise the canonical tuple of normalized date, signed minor-unit string, status, and normalized memo. First same-file occurrence wins. |
| Undo lifetime | The latest committed batch only, recovered after a page reload in the same browser profile, ended by Undo or by closing the result. No import-history management. |

## Implemented Modules

- **`src/import/csv.ts` / `index.ts`** — `parseCsv`, `validateColumnMapping`,
  `buildCsvImportPreview`. Output is a frozen preview with accepted / invalid /
  duplicate / excluded groups, source-ordered rows, an exact accepted `Money`
  total, and an id-free commit-ready result (transactions + provenance). The
  module imports no React, no Store, no SQL, and uses no randomness or clock.
- **`src/persistence/schema.ts` / `migrations.ts`** — additive `SCHEMA_V4_ADDITIONS`
  creating `import_batches` and `import_rows` with foreign keys, cascade rules,
  uniqueness constraints, and lookup indexes. `SCHEMA_VERSION` is 4. The legacy V2
  `transactions.import_row_id` column is preserved and not repurposed.
- **`src/store/import-repository.ts`** — `ImportBatchRepository` (`get`, `list`,
  `listRows`, `findExistingDedupeKeys`, `commit`, `undo`). `commit` revalidates the
  entire batch before writing — account existence and currency agreement, source
  identity and key/record/id uniqueness, allowed kind, exact sign, permitted
  status, no splits, no category, no transfer, non-zero amount, signed-64-bit
  bounds, and exact count/total agreement — then inserts the batch, its
  transactions, and its provenance in one SQLite transaction. `undo` orders
  inside one transaction, verifies ownership is complete, deletes every owned
  transaction id (whatever its current ordinary field values), and removes the
  batch. Both methods own their transactions; the application composes no raw
  import writes.
- **`src/store/backup.ts`** — `BACKUP_FORMAT_VERSION = 2` exports
  `importBatches`/`importRows` with exact integer-string totals. Validation
  accepts legacy format 1 (restoring with empty import provenance) and format 2
  (which requires both arrays and validates account/currency agreement, ownership,
  permitted status/kind/sign, i64 totals, external-id shape, and exact
  count/total reconciliation) before any destructive write. Restore clears
  provenance before ledger parents and repopulates transactions before provenance
  inside the existing replace transaction.
- **`src/app/transactions/import-commands.ts`** — application commands composing
  the pure importer with the Store: rebuild the preview with persisted dedupe
  keys, build domain transactions with injectable id/clock providers, commit
  atomically, read the persisted batch back, and undo. No React, no financial
  math.
- **`src/app/transactions/ImportCsvPanel.tsx` / `.css`** — the five-step journey
  (select → map → review → preview → result), native labelled controls, exact
  `MoneyText` totals, review tables showing every exclusion with its source record
  and reason, a single semantic table DOM at every viewport, and explicit busy
  states that block repeat writes. `TransactionsPage.tsx` hosts the action in the
  page header and reloads authoritative ledger data after commit and undo.

## Financial / Domain Invariants Preserved

- Every authoritative amount is exact `Money` (integer minor units, never a
  floating-point reduction), and is validated against the signed-64-bit storage
  boundary before preview and again before write.
- Transaction kind — not sign alone — carries financial meaning; imported income
  is positive and imported expense negative, with the direction stated by the user.
- Dates are canonical calendar dates; no timezone conversion is involved.
- Imported rows are unsplit and uncategorized; no splits are synthesized.
- Transfers are never imported, so the paired-leg model is untouched; existing
  transfer, pending, opening-balance, and split semantics are unchanged.
- Pending rows keep their existing semantics: they count toward the current
  account balance but are excluded from cleared balance, net worth, and ordinary
  income/spending.
- Balances and reports remain derived; preview count/total and persisted batch
  count/total reconcile from the same accepted facts.
- Duplicate detection is deterministic, reviewable, and database-enforced, and
  provenance survives reload and backup/restore.

## Testing

| Gate | Final verified result |
|---|---|
| Typecheck | PASS (app, node, E2E projects) |
| Unit | **45 files / 457 tests passing** |
| Production build | PASS |
| E2E | **16 passing** (Chromium, production bundle, real OPFS) |

Coverage added by Stage 6:

- **Pure adapter (unit):** dialect parsing (BOM, CRLF, LF, blank records, quoted
  and escaped delimiters, comma-containing values, Unicode, multiline fields,
  record/line identity), malformed-input rejection (stray quotes, text after a
  closing quote, NUL, duplicate/empty headers, bare CR), mapping conflicts,
  strict date/amount/status validation, orientation handling, i64 and zero
  rejection, same-file and persisted dedupe (including false-positive controls),
  ordering, and exact totals.
- **Store / persistence (integration):** V3→V4 forward migration preserving data
  and the legacy column, no-op reopen, forced V4 collision rollback leaving
  `user_version` at 3 with no partial schema, future-version refusal, atomic
  commit, forced mid-batch collision leaving zero rows, provenance and dedupe-key
  reads after reopen, pending persistence with unchanged ledger semantics, undo
  after ordinary edits removing exactly the owned rows and preserving unrelated
  ones, closed-store guards, and backup v2 round-trip plus legacy v1 clearing.
- **Application / component:** preview rebuilt from persisted keys writing nothing,
  exact persisted values and provenance, empty-preview commit refusal, the full
  mapped journey with every exclusion shown, preview-before-write, result
  recovery after remount, scoped undo, Close clearing only the affordance, and
  commit failure leaving the review recoverable with no rows written.
- **E2E (production OPFS):** fresh account → import → reload with exact records →
  complete re-import deduplication without new rows → undo surviving a reload
  while an unrelated record remains → mixed valid/invalid file committing only the
  accepted row; plus a keyboard-operated import at 390×844 asserting single
  controls, no page/panel overflow, and persisted records after reload.

## Defects Found and Repaired

1. **Pending imports were blocked.** The first persistence slice accepted only
   cleared rows, contradicting the locked policy and the pure importer's output.
   The repository now accepts exactly `pending` or `cleared`; a regression test
   proves a persisted pending row is excluded from ordinary spending.
2. **Undo could orphan an edited imported row.** Undo originally filtered the
   delete by the row's *current* shape, so editing an imported row made undo skip
   it and then drop the batch anyway. Undo now deletes every transaction the batch
   owns, verified against ownership, and a regression test edits an owned row
   before undoing.
3. **Backup validation was incomplete.** Provenance could be restored with
   mismatched account/currency, wrong sign for kind, an empty external id, an
   out-of-range total, or inconsistent counts. Validation now rejects each before
   any write.
4. **Missing V4 migration evidence.** Forward-preservation and forced-collision
   rollback tests were added for V4 specifically.
5. **Bare CR was accepted** although the locked dialect is LF/CRLF only — found by
   independent verification, repaired in the parser with the verifier's preserved
   adversarial test as the regression.
6. **No production keyboard/compact evidence** for the new journey — found by
   independent verification, repaired by adding the 390×844 keyboard-operated
   E2E test.
7. **Stale backup-format comments** still described format 1 — found by
   independent verification, corrected in the module contract comments with no
   behavior change.

## Independent Verification

Verification ran as: independent review (3 REQUIRED findings, no BLOCKERs) →
targeted repair → independent re-verification of the repairs and the complete
diff.

The re-verifier reported no BLOCKER and no open REQUIRED findings, confirmed each
of the three repairs was genuine rather than masked, found no new parser or
backup defect, confirmed scope is Stage 6-only with no dependency, test-weakening,
or unrelated change, and issued:

**`PASS WITH FOLLOW-UPS — Stage 6 may close; listed follow-ups remain outside scope.`**

Two FOLLOW-UP items were recorded and not repaired (both outside the acceptance
boundary): no regression test pins manual deletion of an imported transaction
followed by a failed undo, and `DATABASE.md` had no V4 section (added during
documentation below).

## Known / Deferred Limitations

- **Manual deletion of an imported transaction dead-ends that batch's undo.**
  Deleting an imported row through the ordinary ledger path cascades its
  provenance row, so undo fails explicitly (`ownership is incomplete`) rather
  than deleting anything ambiguous or silently succeeding. Nothing is lost
  silently, but the affordance cannot be completed for that batch, and no
  regression test pins this path.
- Playwright runs Chromium only; the compact-viewport test is an emulated
  viewport, not a real-device browser project.
- Backup/restore provenance is proven against the Store SQLite implementation;
  there is no user-facing backup UI yet.
- Migration rollback is proven with an injected collision, not a damaged
  production OPFS file.
- Session-storage denial is exercised at the component level, not under a real
  browser privacy policy.
- Large-file responsiveness has no approved threshold and was not benchmarked.
- The import parses on the main thread; worker/streaming parsing remains deferred.
- `?seed=1` / `?forceBootFailure=1` test switches remain in the production bundle.
- `npm audit` was not part of Stage 6 verification.

## Explicitly Out of Scope

Stage 6 did not implement OFX/QIF/PDF parsing, bank sync, saved mapping templates,
automatic format recognition, AI categorization, transfer-pair or split import,
full import-history management, additional bank adapters, background/streaming
import, streaming performance work, account management, categories, manual
categorization, rules, split authoring, budget UI, goals UI, overview/net-worth,
charts, projections, settings, sync, encryption, or IndexedDB fallback. No
dependency was upgraded and no existing test was weakened or deleted.

## Stage Boundary

The next stage can assume: a pure, tested import seam; additive V4 provenance with
atomic commit/undo; format-2 backups that keep older v1 backups loadable; and a
review-before-write import journey whose result is recoverable after reload. It
can compose budget/category work on top of imported facts, which arrive
uncategorized by design.

Repository planning identifies Stage 7 (accounts, categories, manual
categorization, deterministic rules, split authoring) and later budget, goals,
overview, visualization, and AI work, but this report does not define or begin
Stage 7.
