# Stage 5 Report

## Objective

Deliver the first production transaction-management screen over Meridian's
existing Store and financial domain: an honest account-first path, transaction
create/edit/delete, transfer-safe mutation, search/filter/pagination, responsive
ledger presentation, and browser verification against SQLite-WASM + OPFS.

## Scope Completed

Stage 5 implemented `/transactions` as the first real Store-backed application
screen. It opens the shared production Store once, guides a new database through
first-account setup, renders loading/error/empty/filtered states, and provides a
responsive ledger with transaction and transfer mutation paths.

The scope is deliberately narrower than the architecture plan's eventual
transaction/import slice: there is no CSV import flow, split authoring, rules
engine, full account management, or category-management screen.

## Transaction Application Layer

- **Create:** first-account setup creates the minimum account needed to book a
  transaction. The form creates income, expense, or opening-balance facts through
  domain construction and Store commands.
- **Edit and delete:** ordinary transactions preserve their ids on edit and are
  removed through the ordinary Store operation after confirmation. The screen
  reloads authoritative Store data after every successful mutation instead of
  retaining an optimistic parallel ledger.
- **Filtering/search:** the pure query layer filters by account, kind, transfer
  membership, signed direction, status, inclusive date range, and case-insensitive
  text. Search covers memo, category, account and transfer counterparty, kind,
  status, date, and exact decimal amount.
- **Pagination:** results are deterministically ordered by date descending then
  id ascending, paged at 25 rows by default, and clamp an out-of-range page.
  Changing a filter resets the page to one. The UI distinguishes an empty ledger
  from a filter with no matches.
- **Account/category handling:** a transaction cannot be created until an
  account exists. Account selection is required. Category is optional for
  ordinary single transactions and not applicable to opening balances.
- **Validation:** the form validates required accounts, distinct transfer
  accounts, ISO date shape, nonzero amounts, and domain decimal parsing. Domain
  factories remain authoritative for amount/date/kind validity; Store errors are
  shown rather than silently repaired.

## Transfer Behavior

Transfers are represented by two first-class ledger rows sharing a `transferId`.
The source leg is negative and the destination leg is positive, with the same
magnitude, date, status, memo, currency, and shared identity; together they sum
exactly to zero.

Creation writes the pair atomically. Editing accepts one source/destination/magnitude
draft, identifies the negative source leg even when the user opened the incoming
row, rebuilds both legs together, and preserves both row ids and the shared
transfer identity. Deleting either displayed leg invokes paired deletion.

The command/domain/store layers protect the paired-leg model: transfer legs cannot
enter the single-transaction edit path, Store transfer operations validate the
pair, and an edit refuses an unknown, malformed, or orphan transfer instead of
inventing a counterpart or converting the surviving leg into an expense. These
protections retain exact opposite amounts, distinct accounts, and transfer
classification, and keep transfers outside ordinary income/spending and net-worth
movement.

## Opening Balances

`openingBalance` is a **classification**, not a direction. Its amount is genuinely
signed: a positive opening balance represents money already in an account; a
negative one represents an overdrawn or liability position. Both forms are
supported.

The opening-balance field displays and submits its stored signed decimal value.
Editing therefore preserves a persisted sign until the user explicitly changes the
sign in the field. Positive and negative opening balances affect account balance
and net worth, but do not count as ordinary income or spending. Categories are
not applicable: the UI hides and clears the field, and the domain rejects a
category on this kind.

Verification found that the original form's magnitude-oriented sign logic treated
an opening balance like an expense. The first repair made opening balances signed;
a later targeted check found that magnitude-only editing could still silently
re-sign a persisted negative balance. The final implementation round-trips the
signed stored value and has regression coverage for positive/negative create,
unchanged save, magnitude edit, explicit sign change, and category applicability.

## Responsive Ledger

The initial implementation rendered separate desktop-table and mobile-card DOM
trees. That duplicated rows and controls at responsive boundaries, including in
the accessibility tree.

The final implementation renders one semantic table DOM. Below 1024px CSS reflows
the same table rows into stacked records while retaining the header association
and one instance of every control. This avoids duplicate accessible names and
keyboard controls, while preserving table semantics. Browser coverage asserts one
edit control and five rows before and after a 390px viewport change, retains the
table, and checks that no material horizontal overflow is introduced.

## Store / Persistence Integration

`StoreProvider` opens the production Store once and shares it through context;
`StoreReady` gates Store-dependent routes. `TransactionsRoute` checks whether an
account exists, then `useTransactions` reads accounts and transactions from the
Store. The write layer builds validated domain transactions and calls Store
operations; the page reloads Store data after mutations.

Stage 5 browser tests prove account creation, ordinary transaction create/edit/
delete, transfer edit/delete, and repeated reloads against the production
SQLite-WASM + OPFS Store. The persisted record and edited value are asserted after
fresh page loads. Financial derivation remains in the domain/ledger layer; React
neither calculates balances nor constructs persistence records directly.

## Boot and Failure Surfaces

The app visibly reports Store opening (`aria-busy`) and an actionable Store-open
failure inside the shell, including a retry control. A narrow root data snapshot
reports ready/error boot state plus backend/schema/counts for browser verification.

The E2E failure path uses `?forceBootFailure=1` to reject `bootStore`, asserts the
real rendered failure surface and retry control, and verifies the shell remains
visible. `?seed=1` resets and seeds deterministic browser-test data. These are
opt-in test URL switches, not user-facing features.

## Type Safety

`npm run typecheck` checks three strict TypeScript projects:

- the app project (`tsconfig.app.json`),
- the Node/configuration project (`tsconfig.node.json`), and
- the Playwright E2E project (`tsconfig.e2e.json`, covering `e2e/` and
  `playwright.config.ts`).

The transaction form's `SingleKind = Exclude<TransactionKind, 'transfer'>` keeps
`transfer` out of the single-transaction value path at compile time. Transfers
have their own form mode and paired command path.

## Testing

| Gate | Final verified result |
|---|---|
| Typecheck | PASS |
| Unit | **40 files / 419 tests passing** |
| Production build | PASS |
| E2E | **14 passing** |

Important Stage 5 regression coverage includes:

- one-DOM responsive ledger rendering at desktop and mobile viewport sizes;
- transaction CRUD and Store reload/persistence behavior;
- paired transfer creation, incoming-leg editing, direction reversal, exact
  zero-sum invariants, paired deletion, and malformed/orphan refusal;
- positive and negative opening-balance creation and editing;
- signed-value preservation, explicit-only sign changes, and category
  inapplicability for opening balances;
- Store boot loading/failure surface and real forced-failure injection;
- query ordering, filters, search, page clamping, and empty-state distinction;
- first-account persistence and repeated initialization without duplicate rows.

## Defects Found During Stage 5 Verification

1. **Duplicated responsive transaction DOM:** separate desktop/mobile render
   trees duplicated controls and accessibility-tree entries. Replaced with one
   semantic table DOM and responsive CSS reflow.
2. **Incoming transfer-leg edit corruption:** opening the positive leg reversed
   source/target derivation. Editing now identifies the negative source and
   atomically rewrites both legs.
3. **Orphan transfer edit wrong path:** a transfer with no partner could fall
   toward a single-transaction path. UI and command layers now refuse it.
4. **Inert boot-failure test surface:** failure injection did not exercise a
   real failed Store boot. `?forceBootFailure=1` now rejects boot and the E2E
   test asserts the visible failure state.
5. **E2E TypeScript missing from typecheck:** a dedicated E2E project is now a
   TypeScript project reference and is invoked by `npm run typecheck`.
6. **Opening balance treated as negative:** original form sign logic applied
   expense-style direction to `openingBalance`. It now accepts a signed amount.
7. **Magnitude-only negative opening-balance edit re-signed data:** re-opening a
   negative stored balance could silently make it positive. The signed field now
   displays and round-trips the stored value exactly.
8. **Opening-balance category applicability:** the form could retain category
   state for a kind that forbids categories. It now removes and clears that input.

## Independent Verification

Stage 5 underwent initial independent verification, blocker repair, blocker
re-verification, opening-balance repair, and final targeted independent
verification. The final verifier reported:

**PASS — Stage 5 is safe to document and commit.**

This records the verification sequence and verdict only; it does not claim review
of paths beyond those reported by the independent verifier.

## Known / Deferred Limitations

- Pagination is not E2E-tested with data beyond the `PAGE_SIZE` threshold.
- Playwright currently runs Chromium only.
- Responsive mobile coverage uses viewport sizing, not a real-device browser
  project.
- Test URL switches are in the production bundle and should eventually be
  build-time gated or removed for production hardening.
- Delete confirmation still uses `window.confirm`.
- Transfer legs are displayed as two ledger rows rather than a collapsed logical
  transfer row.
- `npm audit` was not part of Stage 5 verification.

## Explicitly Out of Scope

Stage 5 did not implement CSV import/mapping/preview/dedup/undo, split authoring,
category rules or management, full account management, budget UI, overview or
net-worth UI, savings-goals UI, charting, projections, settings, sync, or AI.
Those remain separate work identified by the architecture and Stage 1 planning
documents. The existing domain behavior was used; Stage 5 did not change financial
derivation semantics.

## Stage Boundary

The next stage can safely assume a shared production Store lifecycle, a verified
first-account entry path, and a Store-backed transaction ledger whose ordinary
transactions, opening balances, and transfers can be mutated without moving
financial derivation into React. It can compose the established design-system
primitives and Store/domain seams rather than replace them.

Repository planning identifies future CSV import, richer transaction behavior,
budget, overview, goals, visualization, and AI work, but does not define Stage 6
requirements in this report.
