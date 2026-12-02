# Stage 12 Implementation Plan — Ledger CSV / Spreadsheet Export

## Baseline and boundary

- **Authorized baseline:** `bb391c1558d36109f009bed01f4c383fe003496a` — `feat: deliver Stage 11 local data ownership`.
- **Initial verification:** clean working tree; `origin/main...HEAD = 0 0`; typecheck PASS; unit PASS (**72 files / 675 tests**); build PASS; production Chromium E2E PASS (**39**); `git diff --check` PASS.
- **Stage boundary:** local-only CSV export from `/transactions` of the complete current filtered ledger result. Stage 13 and all later stages remain out of scope.
- **Persistence/dependency boundary:** no schema, migration, backup-format, Store write, or dependency change. `src/persistence/**` remains untouched.

## Repository evidence

- The authoritative transaction filter, ordering, and pagination contract is `src/app/transactions/query.ts`: filter → total order `(date DESC, id ASC)` → paginate (`queryTransactions`, lines 157–254).
- The transaction hook already loads the complete transaction/account/category sets once and applies that query locally (`src/app/transactions/useTransactions.ts:56–65, 120–125`).
- Money renders canonically and exactly with `Money.toDecimalString()` (`src/domain/money/money.ts:203–211`); no numeric conversion is permitted.
- Ledger facts identify kind explicitly, keep opening balances distinct, pair transfers by `transferId`, and make split children reconcile to their parent (`src/domain/ledger/transaction.ts:5–25, 59–77, 127–158`).
- Stage 11 provides the local, injectable Blob/object-URL download seam (`src/app/settings/download.ts`). It will be generalized without changing its JSON default.

## Locked CSV contract

### Scope and row identity

A CSV row is one **exported ledger allocation row**:

1. An unsplit transaction exports exactly one `transaction` row containing its authoritative parent signed amount.
2. A split transaction exports **only its split-child rows**, one per authoritative child, in child-array order. The parent has no additional amount row, preventing double counting. Every split row repeats the parent transaction ID and carries `splitIndex` / `splitCount`; its signed amount is the authoritative child amount. The set of child rows reconciles exactly to the parent amount.
3. Each transfer leg exports as its own `transaction` row. `transferId`, account IDs/names, direction-preserving signed amount, and counterparty IDs/names make the pair auditable. No synthetic collapsed transfer exists.
4. An opening balance exports as a `transaction` row with `kind=openingBalance`; it remains distinguishable from income.

### Exact header and column order

```text
Date,Account ID,Account,Amount,Currency,Status,Kind,Transaction ID,Row Type,Split Index,Split Count,Category ID,Category,Transfer ID,Counterparty Account ID,Counterparty Account,Memo,Text Safety Escape Applied
```

| Column | Contract |
|---|---|
| `Date` | Canonical timezone-free `YYYY-MM-DD`. |
| `Account ID` / `Account` | Stored account identifier and currently stored account name; unknown/missing name is empty, never invented. |
| `Amount` | Canonical fixed-two-decimal signed text emitted directly by `Money.toDecimalString()`; period decimal separator; no currency symbol, grouping, locale formatting, float conversion, or debit/credit reinterpretation. |
| `Currency` | Stored ISO currency code. |
| `Status` | Stored `cleared` or `pending`. |
| `Kind` | Stored `income`, `expense`, `transfer`, or `openingBalance`; never derived from amount sign. |
| `Transaction ID` | Stored parent transaction ID; repeats for split children. |
| `Row Type` | `transaction` for unsplit/transfer/opening rows; `split` for a split child. |
| `Split Index` / `Split Count` | Empty for a `transaction` row; zero-based child index and total children for `split` rows. |
| `Category ID` / `Category` | Empty for transfer/opening rows; for unsplit rows the stored parent category; for split rows the stored child category. Category name is resolved from current category facts; missing name is empty. |
| `Transfer ID` | Empty unless the stored row is a transfer leg. |
| `Counterparty Account ID` / `Counterparty Account` | Empty unless the stored transfer pair resolves to the opposite leg; empty rather than invented if a historical account is unavailable. |
| `Memo` | Stored memo, or empty when absent. |
| `Text Safety Escape Applied` | `yes` if any textual cell in this output row is formula-escaped; otherwise `no`. |

### Serialization and security

- UTF-8 text **without BOM**, one header row, LF (`\n`) record terminators, RFC4180-style comma delimiter and quote doubling. Every field containing comma, quote, CR, or LF is quoted; empty values remain empty fields; Unicode and leading/trailing whitespace are preserved.
- Spreadsheet-formula safety is an explicit export-boundary policy: in textual cells only, values beginning with `=`, `+`, `-`, `@`, tab, CR, or LF receive a leading apostrophe (`'`). The raw ledger fact is never mutated. `Text Safety Escape Applied=yes` records the visible representation change; numeric `Amount` is never escaped, including negative values.
- The policy applies to all textual identifiers/names/memo values, not fixed enum/date/amount fields. This prevents a user-authored memo/account/category or imported identifier from becoming a spreadsheet formula while keeping the actual signed financial amount numeric and exact.

### Ordering, filtering, empty result, and filename

- Apply the existing `TransactionQuery` filter semantics exactly (account, kind, transfer state, sign direction, inclusive dates, status, and existing case-insensitive search haystack). Pagination is deliberately excluded: re-run the same pure query with a one-page size covering the full loaded set, then serialize all matching results.
- Parent transaction order is `(date DESC, transaction ID ASC)`; split children of the same parent are `splitIndex ASC`. Thus identical facts yield byte-identical row order.
- An empty filtered result exports the header followed by one LF and reports `0 matching records`; it is not an error.
- Filename: `meridian-ledger-YYYY-MM-DD.csv`, where `YYYY-MM-DD` is the UTC calendar date of an injected export timestamp (`toISOString().slice(0, 10)`). It is locale-independent and deterministic under an injected clock.

### Explicit distinctions

- This is spreadsheet-friendly ledger data, not a complete backup. Stage 11 JSON backup/restore remains the complete-dataset recovery format.
- This CSV does not promise Stage 6 re-import/round-trip fidelity and does not modify Stage 6 parsing, mapping, dedupe, or provenance semantics.

## Delivery slices

1. **Pure export contract (TDD):** add serializer/filename/query-to-full-result composition tests first; observe RED; implement a small dependency-free export module. Cover exact headers/order, empty output, canonical large/signed decimal strings, all kinds/statuses, split/transfer/opening semantics, missing metadata, RFC4180 escaping, Unicode, formula safety and deterministic filename/order.
2. **Download/application composition (TDD):** generalize Stage 11’s download seam to preserve JSON default while allowing CSV MIME; compose export against current loaded facts and active query only. Cover all filters and prove pagination cannot truncate results.
3. **Transactions UI (TDD):** add an accessible secondary Export CSV action in the existing transactions header, scope copy explaining complete filtered-result export and that it is not backup, plus busy/status/error and empty-result handling. Inject download/clock in component tests. Preserve the current single-DOM compact layout.
4. **Production E2E (TDD):** capture real downloads from built Chromium/OPFS; test filtered inclusion/exclusion, filename/content, keyboard invocation, transfer and split fixtures, pagination independence, compact no-overflow, and reload persistence with no Stage 12 write regression.
5. **Independent verification:** fresh read-only review of the full diff against this contract; retain any adversarial tests; repair only accepted BLOCKER/REQUIRED findings.
6. **Documentation/closeout only after clean review:** update `CURRENT_STATE.md`, add `docs/archive/stages/STAGE12_REPORT.md`, append current status in `docs/NEXT_STAGES_PLAN.md`, then rerun all gates and commit one stage-level commit. Do not push.

## Stop conditions

Stop for human direction if repository evidence requires a schema/migration/backup format change, a new dependency, a change to Stage 6 import semantics, a second filter engine, or a material conflict with this locked contract.
