# STAGE1B_REPORT.md — Stage 1B: Transaction & Ledger Semantics

> Stage 1B implements the authoritative transaction and ledger semantics on top of the Stage 1A `Money` primitive. **No budgets, persistence, CSV import, UI screens, projections, charts, or AI were implemented.** Stopped for review before Stage 1C. Stage 1B is complete only because the financial engine now proves, via automated tests: exact account balances, exact net worth, correct ordinary income, correct ordinary spending, exact split reconciliation, and transfer neutrality.

## 1. Domain model

All living in `src/domain/ledger` (pure TS; no React, no browser, no database).

| Concept | Representation | Notes |
|---------|----------------|-------|
| **Account** | `Account { id, name, type, currency }` (`account.ts`) | Minimal: `checking | savings | credit | cash | investment | liability`. No stored balance; no UI metadata. Currency validated ISO 4217. |
| **Transaction** | `Transaction { id, accountId, date, amount: Money, status, kind, categoryId?, memo?, splits, transferId? }` (`transaction.ts`) | Immutable value built via `createTransaction`. Parent `amount` is the account-mover; `splits` classify reporting. |
| **Financial meaning** | `TransactionKind = 'income' | 'expense' | 'transfer' | 'openingBalance'` | **Never inferred from amount sign.** Smallest extensible set; refunds/reimbursements/credit-card-payments/adjustments map onto income/expense later without redesign. |
| **Status** | `TransactionStatus = 'pending' | 'cleared'` | Pending → current balance only. Cleared → cleared balance **and** all authoritative reporting. Deliberate + tested. |
| **Calendar date** | branded `CalendarDate` = validated ISO `YYYY-MM-DD` (`calendar-date.ts`) | No timezone — a bank date never shifts. Comparisons are pure string ordering. |
| **Transfers** | two linked transactions sharing a `transferId` (kind `transfer`), different accounts, exact opposite amounts | Explicit relationship; no amount/date heuristics. A `TransferPair` is exposed. |
| **Splits** | parent transaction + children `TransactionSplit { categoryId, amount }`, `sum(splits) === parent` | Parent moves the account balance once; children classify reporting. Enforced at construction. |
| **Opening balance** | an explicit `openingBalance` transaction | Auditable, import-friendly, deterministic; counts toward balance/net worth, never income. |

Identity: ids are stable plain strings (deterministic in tests); not tied to any database library. Duplicate transaction/account ids within a ledger are rejected.

## 2. Engine API

`Ledger.from(accounts, transactions): Ledger` — validates the whole set (unique ids, account existence, single-currency ledger, transfer pairing, split/currency invariants) then pre-folds derived values. Query methods (all return `Money`, framework-independent):

- `accountBalance(accountId)` — current (incl. pending), signed
- `clearedBalance(accountId)` — cleared only, signed
- `netWorth()` — sum of cleared balances across all accounts, signed
- `ordinaryIncome()` — cleared income magnitude
- `ordinarySpending()` — cleared expense magnitude (non-negative)
- `categorySpending(categoryId)` / `categorySpendingTotals()` — non-negative magnitudes from expense splits + un-split expense categories
- `transferInflow()` / `transferOutflow()` — cleared transfer leg magnitudes
- `transfers()` — validated `TransferPair[]`

Construction is the single validation boundary; every derived value is recomputed from the given records (never stored), so edits/deletes = a modified input set.

## 3. Financial invariants enforced in code

1. **Explicit meaning:** a transaction's income/spending/transfer classification comes from `kind`, never from amount sign.
2. **Ledger consistency / no double count:** `sum(splits) === parent` for every split; the parent moves the account balance exactly once (children never separately add to the balance).
3. **Transfers net to zero:** a transfer is exactly two legs, different accounts, exact opposite amounts, same currency → excluded from ordinary income, ordinary spending, and net worth.
4. **Malformed transfers throw** (`InvalidTransferError`): incomplete/over-complete, same-account, amount-mismatch, kind/transferId inconsistency, currency mismatch — never silently corrected, so no misleading report is possible.
5. **Balances derived, never stored** — edit/delete deterministically recomputes via one fold.
6. **Pending excluded from reporting** — current balance ≠ cleared balance & net worth.
7. **MVP single-currency ledger** — transactions must match their account's currency; mixed-currency ledgers rejected (`IncompatibleCurrencyError`).
8. **Identity integrity** — duplicate transaction/account ids rejected (`DuplicateTransactionIdError` / `DuplicateAccountIdError`), unknown account rejected.
9. **Opening balance is not income.**
10. **Date validity** — canonical, real, timezone-free calendar dates only (`InvalidDateError`).

## 4. Acceptance scenario

`src/test/domain/ledger/acceptance.test.ts` — the Stage 0.5 / FINANCIAL_ENGINE acceptance scenario as one end-to-end test. Computed results (integer cents; `$` shown):

| Assertion | Result | |
|-----------|--------|---|
| Checking balance | `375000n` = **$3,750** | 500000 − 15000 − 100000 − 10000 |
| Savings balance | `100000n` = **$1,000** | +100000 |
| Net worth | `475000n` = **$4,750** | 375000 + 100000 |
| Category — Groceries | `15000n` = **$150** | un-split expense |
| Category — Dining | `6000n` = **$60** | split child |
| Category — Entertainment | `4000n` = **$40** | split child |
| Ordinary income | `500000n` = **$5,000** | NOT $6,000 (transfer excluded) |
| Ordinary spending | `25000n` = **$250** | 150 + 100, NOT $350 (transfer excluded) |
| Transfer net-worth impact | `$0` | removing the transfer leaves net worth unchanged |
| Split reconciliation | `sum(-60,-40) === -100` | exact |

## 5. Tests

**Files (10 new + 1 purity guard):**

```
src/test/domain/ledger/acceptance.test.ts    # Stage 0.5 engine acceptance (end-to-end)
src/test/domain/ledger/calendar-date.test.ts # ISO date validity, ordering, no-timezone
src/test/domain/ledger/account.test.ts       # account construction + validation
src/test/domain/ledger/transaction.test.ts   # txn shape, kind/status, split/transfer rules
src/test/domain/ledger/ledger-construction.test.ts # id integrity, currency, unknown acct, meaning-not-sign
src/test/domain/ledger/balance.test.ts       # no txns / opening / income / expense / signed / pending-cleared
src/test/domain/ledger/income-spending.test.ts    # income, expense, transfers excluded, split counting
src/test/domain/ledger/transfer.test.ts      # valid + same-acct / mismatch / partial / over-complete / currency reject
src/test/domain/ledger/split.test.ts         # valid / invalid / one / many / negative / exact minor units / not doubled
src/test/domain/ledger/edit-delete.test.ts   # edit amount & category, delete income/expense/split, transfer edit, malformed reject
src/test/domain/ledger/opening-balance.test.ts # opening balance, net worth, composition, deterministic
src/test/domain/ledger/property.test.ts      # §19 property loops (transfer neutrality, split sum, removal-fidelity)
src/test/domain/engine-purity.test.ts        # §24 guard: domain imports no React/browser/Vite/DB/UI
```

**Total: 185 tests across 17 files (Stage 1A: 83 in 4 files; Stage 1B adds 102).** Major cases covered: ordinary income counted; ordinary expense counted; transfers excluded from income/spending; split parent not double counted; split categories counted from children; valid/invalid splits; negative expense splits; exact minor-unit reconciliation; pending vs cleared balance + reporting; net-worth neutrality of transfers; every transfer malformation rejected; edit/delete determinism vs a direct fold; property loops over representative value grids.

## 6. Verification (all commands pass)

| Gate | Result |
|------|--------|
| `npm run typecheck` | exit 0 (strict, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `verbatimModuleSyntax`, `noUnusedLocals/Parameters`, `forceConsistentCasing`) |
| `npm test` (`vitest run`) | **17 files · 185 tests · 0 failures** |
| `npm run build` | production build OK → static `dist/` (Vercel-ready) |

No `lint` script exists in `package.json` (`dev/build/preview/test/test:watch/typecheck` only), so nothing to run per the brief; strict typing was not weakened and no suppression directives were added to production code.

## 7. Architectural changes

**One Stage 0.5 / 1A assumption clarified, none reversed for correctness:**

- **Transfer representation.** `FINANCIAL_ENGINE.md` and `DATABASE.md` had sketched a transfer as "one logical transaction with two account legs" (the Actual-Budget / split-leg flavored shape). Stage 1B implemented the brief's preferred **two linked transactions sharing a `transferId`** — one transaction per account, net zero, linked explicitly. This was chosen for simplicity, integrity, edit/delete behavior (each leg is a first-class editable transaction), and clean future persistence (no synthetic child rows). The net-zero invariant the docs promise is preserved exactly. Documented in the ledger model and `FINANCIAL_ENGINE.md`.
- **Pending/cleared semantics** were not pinned in the docs; Stage 1B made and locked the decision: pending affects only the *current* balance; cleared drives net worth and all reporting.
- **Opening balance** as an explicit `openingBalance` transaction (not account metadata), per the brief's auditable option.
- **BigInt / SQLite boundary** documented as a future persistence rule (validate vs signed 64-bit at the adapter boundary, or store a lossless textual form) — see `FINANCIAL_ENGINE.md` and `DATABASE.md`. Persistence not implemented.

Everything else (deep-module engine, integer money, seams, boundary discipline) is unchanged and carried.

## 8. Exact next task (Stage 1C — NOT begun)

**Budget engine + rollover semantics on top of the now-stable ledger** (STAGE1_PLAN Phase 5): envelope budgets per `(category, month)` — `allocated` / `spent` / `available`; rollover policies `none | surplus_only | full`; overspend semantics (cap-to-zero vs infect-next-month); carryover snapshot; and the rollover policy-table test + month-sequencing determinism test. It reuses Stage 1B's stable `ordinarySpending` / `categorySpending` derivations for the `spent` inputs and adds a pure budget module (`src/domain/budget`).

The persistence spike (Phase 8) should stay where it is unless a real need surfaces from Stage 1C — nothing in Stage 1B required it earlier.

---

*Stage 1B complete. Awaiting your approval before beginning Stage 1C.*