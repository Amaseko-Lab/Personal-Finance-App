# Roadmap Stage 13 — Import / Data Portability

> Numbering note: the roadmap Stages 13–20 (Import, Reporting, Planning,
> Investments, Dashboard, AI assistant, UX polish, Release) are the product
> roadmap the owner set after repository Stage 15. They are recorded under
> `docs/roadmap/`. The earlier repository reports `docs/archive/stages/STAGE13_REPORT.md`
> (PWA), `docs/archive/stages/STAGE14_REPORT.md` (reports) and `docs/archive/stages/STAGE15_REPORT.md`
> (holdings) keep their original meaning. See `docs/roadmap/README.md`.

## Objective

Bring external transaction and account data into the app safely: more source
formats, validation, duplicate handling (including duplicates that arrive by a
different route), error reporting and tests.

## What shipped

- **OFX / QFX statements** (`src/import/ofx.ts`): OFX 1.x SGML (unclosed
  leaves, empty leaves, entities) and OFX 2.x XML; bank (`STMTRS`) and credit
  card (`CCSTMTRS`) statements; multiple statements per file. `TRNAMT` is signed
  by the format (positive = money in), dates are the first eight digits of
  `DTPOSTED` with no timezone math, `.` or `,` decimal marks are accepted and
  extra decimals only when they are zeros. `FITID` is the dedupe identity. A
  bank-marked transfer (`XFER`) imports as income/expense with a visible note;
  no transfer pair is ever synthesized from one side of a statement.
- **QIF registers** (`src/import/qif.ts`): Bank, Cash, CCard, Oth A, Oth L.
  Investment and multi-account files are rejected. The day/month order is an
  explicit user choice; Quicken's `'YY` years are handled. Split lines are not
  turned into splits: the parent is imported once with a note.
- **CSV dialects** (`src/import/csv.ts`, additive): explicit column separator
  (comma, semicolon, tab) with a one-column hint, explicit date formats
  (ISO/US default, `DD/MM/YYYY`, `DD.MM.YYYY`, `YYYY/MM/DD`, …), grouped amount
  formats (`$1,234.56`, `(12.00)`, `1.234,56`) and separate debit/credit
  columns. Defaults are byte-identical to Stage 6, including dedupe keys.
- **Cross-source duplicate review** (`src/import/review.ts`): an accepted row
  whose account, date and exact amount match an existing ledger transaction
  (typed by hand, imported from another format, or a transfer leg) becomes a
  **possible duplicate**, excluded unless the user ticks "Import record N
  anyway". Matching is one-to-one in file order, and ledger transactions that
  are the exact provenance of an already-imported row are consumed first so
  they never double as a match.
- **Account data**: a statement's account (masked `••••1234`, never the full
  number), institution, currency and period are shown, and a new destination
  account can be created from them (single-currency rule enforced before
  anything is written). After an OFX import, the bank's `LEDGERBAL` is compared
  with Meridian's cleared balance on the same date through
  `HistoricalBalances.asOf`; the difference is reported, never auto-adjusted.
- **Error reporting**: every excluded row keeps its record/line and reasons;
  "Download excluded rows (CSV)" saves them locally for fixing.
- **Saved CSV mappings** (`import-preferences.ts`): column names and parsing
  choices (never contents or amounts) are remembered per header signature in
  `localStorage` and offered with an explicit "Use saved mapping" button.
- **Import history** in Settings: every batch (CSV, OFX/QFX, QIF) with account,
  time, rows and exact signed total, and a two-step per-batch undo that removes
  only that batch's rows and invalidates every surface.
- **Store**: `findTransactionIdsByDedupeKeys` (read-only) and a defensive undo
  guard that refuses to remove a row that has become a transfer leg (backup
  validation already makes that state unreachable; a test proves it).
- Compact layout fix: page-header actions now wrap inside 390 px.

## Boundaries kept

No schema, migration or backup-format change. Adapters never write; every
commit goes through the existing atomic `importBatches.commit`. No category,
split or transfer is synthesized. Amounts are exact `Money` parsed from text.
File contents never leave the device and are not stored.

## Verification

- `npm run typecheck` → PASS.
- `npm test` → 94 files / 914 tests passed (baseline 88 / 866; +48 new tests in
  `ofx-import`, `qif-import`, `csv-dialects`, `ledger-matches`,
  `statement-import-commands`, `statement-import-ui`).
- `npm run build` → PASS.
- E2E (Chromium) → 49 / 50. New: `e2e/statement-import.spec.ts` (2). The one
  failure is `pwa-offline.spec.ts:50`, whose installability probe reports
  `in-incognito` under this container's pre-installed Chromium 141 (the pinned
  headless shell is not available here); it fails identically on the untouched
  baseline. `playwright.config.ts` gained an optional
  `PLAYWRIGHT_CHROMIUM_EXECUTABLE` override for such environments, and the
  developer harness gained a favicon link so its console stays clean.

## Deferred

OFX investment statements, multi-account QIF, auto-detected encodings other
than UTF-8, and scheduled/automatic bank sync remain out of scope.
