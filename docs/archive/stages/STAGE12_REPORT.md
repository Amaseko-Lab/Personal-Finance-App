# Stage 12 Report — Ledger CSV / Spreadsheet Export

## Status

Complete against the approved Stage 12 boundary. Stage 13 has **not** begun.

## Baseline

- **Starting commit:** `bb391c1558d36109f009bed01f4c383fe003496a` — `feat: deliver Stage 11 local data ownership` on `main`.
- **Stage boundary:** local-only ledger CSV export from `/transactions`; no persistence, import, backup, or financial-domain change.

## Delivered scope

- A pure, dependency-free serializer at `src/app/transactions/export.ts` reuses the transaction screen's authoritative query model and emits the entire filtered result, rather than its visible page.
- A secondary **Export CSV** action on `/transactions` uses the existing local Blob/object-URL download boundary. It reports success, empty-result success, and failure without changing ledger facts.
- The Stage 11 download seam now accepts an optional MIME type while retaining `application/json` as its default; CSV invokes `text/csv;charset=utf-8`.
- The shared compact page header wraps actions at small widths so the new action does not introduce horizontal overflow.

## Locked CSV contract

### Header and row identity

The exact UTF-8 header is:

```text
Date,Account ID,Account,Amount,Currency,Status,Kind,Transaction ID,Row Type,Split Index,Split Count,Category ID,Category,Transfer ID,Counterparty Account ID,Counterparty Account,Memo,Text Safety Escape Applied
```

One CSV row is an **exported ledger allocation row**:

- An unsplit transaction, transfer leg, or opening balance emits one `transaction` row with the stored parent amount.
- A split emits only its child allocation rows, in stored child-index order; it emits no parent amount row. Each child repeats the parent `Transaction ID`, carries zero-based `Split Index` and `Split Count`, and has its own exact child amount/category. The child rows reconcile exactly to the suppressed parent amount, preventing spreadsheet double counting.
- Each transfer keeps its own leg, signed amount, `Transfer ID`, and resolved opposite-account ID/name. No synthetic collapsed transfer row exists.
- `Kind=openingBalance` remains distinct from ordinary income. `Status` preserves stored `pending` or `cleared`; export does not reinterpret reporting inclusion.
- Missing optional metadata is an empty field, never invented. Account/category names are resolved from current facts; account/category identifiers preserve the stored IDs.

### Ordering, filters, and pagination

Export uses the existing `TransactionQuery` semantics exactly: account, kind, transfer scope, direction by signed amount, inclusive dates, status, and the existing case-insensitive search haystack. Parent order is `(date DESC, transaction ID ASC)`; split children follow child index order. The serializer resets to page 1 with a page size covering the loaded transaction set, so **all matching records** export, not only the on-screen 25-row page. An empty filter result is a valid header-plus-LF file and reports `0 matching records`.

### Exact money and date representation

`Amount` is emitted directly from `Money.toDecimalString()`: signed, fixed two-decimal, period-decimal text with no locale formatting, currency symbol, grouping, float conversion, rounding, debit/credit reinterpretation, or financial reclassification. `Currency` is the stored code. `Date` is the stored timezone-free `YYYY-MM-DD` calendar date.

### CSV, encoding, and spreadsheet safety

- Text is UTF-8 without BOM, one header, and LF (`\n`) record terminators.
- Fields containing comma, quote, CR, or LF are RFC4180-style quoted, with embedded quotes doubled. Unicode and leading/trailing whitespace are retained.
- In textual ID/name/memo cells only, a value beginning with `=`, `+`, `-`, `@`, tab, CR, or LF receives a leading apostrophe so common spreadsheet software reads it as text. The stored ledger fact is never changed. `Text Safety Escape Applied` is `yes` when any textual cell in that row received this representation-only escape, otherwise `no`.
- Numeric `Amount` is never escaped, including negative amounts.
- The deterministic filename is `meridian-ledger-YYYY-MM-DD.csv`, based on the UTC date of an injected timestamp.

## User interaction and accessibility

The Transactions header action is keyboard-operable. It is disabled while source data is loading, while source-data loading has failed, and during export. Success uses `role="status"`; a failure uses the existing `ErrorNote` alert surface. The success message names both the matching-record count and that CSV is spreadsheet data, **not a backup**. The existing Stage 11 JSON backup remains the complete-dataset recovery format.

## Architecture and persistence boundary

Data flow is loaded transactions/accounts/categories → existing pure transaction query → pure CSV serializer → local `downloadTextFile` Blob/object URL. No Store write occurs. There is no schema/migration/backup-format change, no dependency change, no Stage 6 parser/mapping/dedupe/provenance modification, and no new financial semantics. Backup format remains v2.

## Tests and adversarial coverage

- `src/test/app/transactions-export.test.ts` covers exact header/order, filters, pagination independence, exact positive/negative values, split allocation/no-double-count semantics, transfer legs, opening/pending rows, empty output, missing metadata, RFC4180 quote/comma/newline behavior, Unicode, formula safety, and filename determinism.
- `src/test/app/transactions-export-ui.test.tsx` covers injected local downloads, keyboard completion, full filtered export beyond the visible page, empty export, success status, and failure alert.
- `e2e/transactions.spec.ts` captures a real Chromium/OPFS download after an active filter and checks filename, exact header, filtered row count, signed amount, and status feedback. Existing compact viewport coverage proves the integrated header remains one DOM without overflow.

No existing test was weakened, deleted, skipped, relaxed, retimed, or replaced.

## Independent verification

A fresh read-only verifier that did not implement Stage 12 read the complete uncommitted diff against `bb391c1`, inspected this plan and adjacent source paths, ran typecheck and focused tests, exercised the built Chromium download, and byte-audited the result at default and 390px viewport.

```text
PASS — no open BLOCKER/REQUIRED findings.
```

- **BLOCKER:** 0.
- **REQUIRED:** 0.
- **FOLLOW-UP 1 (deferred):** the plan listed a dedicated compact-header E2E. Existing `e2e/transactions.spec.ts` compact no-overflow coverage and the verifier's 390px live check covered the new action, but no extra dedicated assertion was added. This is redundant coverage, not an acceptance gap.
- **FOLLOW-UP 2 (deferred):** `Preparing CSV…` cannot visibly paint for the synchronous serialize-and-download operation. Busy state still prevents re-entry within the handler; making export asynchronous would add behavior without acceptance benefit.

The verifier byte-checked no BOM, LF-only output, the exact 18-column header, a filtered signed row, filename shape, and compact viewport overflow. It found no Stage 13 scaffold, schema/import/backup change, new dependency, scope creep, or false round-trip promise.

## Final verification

- `npm run typecheck` → PASS.
- `npm test` → **74 files / 685 tests, 0 failures**.
- `npm run build` → PASS (only the pre-existing cosmetic `INEFFECTIVE_DYNAMIC_IMPORT` warning).
- `npm run test:e2e` → **40 passed** (Chromium, production build, real OPFS).
- `git diff --check` → PASS.

## Remaining limitations

1. CSV is export-only ledger data; it does not promise Stage 6 import round-trip fidelity or bank-specific format compatibility.
2. Formula safety deliberately changes the **exported representation** of formula-looking textual cells with a leading apostrophe; the explicit flag records that change while stored facts remain untouched.
3. Browser E2E is Chromium-only; compact viewport checks are not real-device coverage (pre-existing).
4. The two independent-verifier FOLLOW-UP items above remain outside the approved Stage 12 acceptance boundary.

## Non-goals honoured

No Stage 13 PWA/install/service-worker work; no cloud, bank sync, CSV import change, backup/restore change, report, projection, investment, schema migration, dependency, persistence write, or financial-engine change.

## Files

```text
docs/archive/plans/STAGE12_LEDGER_CSV_EXPORT_PLAN.md       locked implementation contract
src/app/transactions/export.ts                         pure serializer and filename
src/app/transactions/TransactionsPage.tsx              export action/status/error composition
src/app/settings/download.ts                            MIME-capable local download seam
src/app/shell/AppShell.css                              compact header wrapping
e2e/transactions.spec.ts                               real download journey
src/test/app/transactions-export.test.ts               serializer regression coverage
src/test/app/transactions-export-ui.test.tsx           UI regression coverage
```

## Next boundary

**Stage 13 has not begun.** It requires separate explicit authorization and fresh baseline verification after this Stage 12 commit.
