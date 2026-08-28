# CURRENT_STATE.md — Stage 1B Complete

> Stage 0 / 0.5 (product + architecture + financial-correctness review) and Stage 1A (scaffold + `Money` primitive) approved; **Stage 1B (transaction + ledger semantics) is complete**. No budgets, persistence, CSV import, UI screens, projections, charts, or AI yet. **Next: Stage 1C — NOT begun, awaiting review.**

## What Stage 1B produced

- **`src/domain/ledger`** — authoritative transaction & ledger semantics on top of the `Money` primitive:
  - `account.ts` — minimal `Account` (id, name, type, currency). No stored balance; opening balance is a first-class transaction.
  - `transaction.ts` — `Transaction` value model: amount, calendar date, status, explicit `kind`, category, splits, transfer link.
  - `calendar-date.ts` — canonical ISO `YYYY-MM-DD` calendar-date type (no timezone).
  - `ledger.ts` — `Ledger` derivation/query layer (balances, net worth, income, spending, category totals, transfer flows) with construction-time validation of all invariants.
  - `errors.ts` — typed domain errors (no silent coercion).
- **Fully tested** — 10 new test files, +102 tests (185 total). Includes the Stage 0.5 engine acceptance scenario as a first-class end-to-end test.

## Key decisions (Stage 1B)

1. **Explicit financial meaning (`kind`), never amount-sign heuristics** — `income | expense | transfer | openingBalance`. A positive amount is only income if `kind='income'`, etc. Smallest extensible set; refunds/reimbursements/CC-payments/adjustments later map onto income/expense without redesign.
2. **Record model** — a transaction is an immutable value with `amount` (parent), `date`, `status`, `kind`, `categoryId?`, optional `splits`, optional `transferId`. Splits reconcile exactly to the parent; a split parent must not carry its own `categoryId`.
3. **Transfers** — one logical transfer = **two linked transactions** (legs) sharing a `transferId`, on different accounts, exact opposite amounts. Validated at ledger construction: exactly two legs, different accounts, reconcile to zero, same currency. Malformed transfers throw — never silently misreport.
4. **Splits** — parent amount moves the account balance **exactly once**; the children own category/reporting classification. `sum(splits)===parent` enforced at construction.
5. **Pending/cleared** — pending counts toward the *current* account balance but is excluded from the cleared balance **and** from all authoritative reporting (net worth, income, spending, categories). Tested.
6. **Opening balance** — an explicit `openingBalance` **transaction** (not hidden account metadata): auditable, import-friendly, deterministic; counts toward balance/net worth, never income.
7. **Dates** — canonical `YYYY-MM-DD` calendar dates, validated, no timezone (a bank date never shifts).
8. **Derivation-based edits/deletes** — balances are never stored; editing/deleting just changes the input set to `Ledger.from` and objects'recomputed. Tests prove it.
9. **BigInt/SQLite boundary** — `Money` stays `bigint` (unbounded); documented that SQLite `INTEGER` is signed 64-bit, and the future persistence rule (validate at the SQLite adapter boundary, or store a lossless textual form) is recorded in `FINANCIAL_ENGINE.md`. Not solved now (Stage 7–9).

## Verification (all green)

- `npm run typecheck` → 0 errors (strict, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `verbatimModuleSyntax`, `noUnusedLocals/Parameters`).
- `npm test` (vitest run) → **17 files, 185 tests, 0 failures** (Stage 1A: 4 files / 83 tests; Stage 1B adds 10 files / 102 tests).
- `npm run build` → production build succeeds → static `dist/` (Vercel-ready).
- Engine purity verified: `src/domain/**` imports no React / browser / Vite / DB / Graphify / UI, enforced by an automated guard test.

## Files (important)

```
src/domain/ledger/{account,transaction,calendar-date,ledger,errors,index}.ts
src/test/domain/ledger/{acceptance,calendar-date,account,transaction,ledger-construction,
  balance,income-spending,transfer,split,edit-delete,opening-balance,property}.test.ts
src/test/domain/engine-purity.test.ts   # domain imports no React/browser/Vite/DB/UI
docs/STAGE1B_REPORT.md                   # full Stage 1B report
```

## Next recommended task (Stage 1C — NOT started)

**Budget engine + rollover semantics on top of the now-stable ledger** (STAGE1_PLAN Phase 5): envelope budgets (allocated/spent/remaining), rollover policies (`none`/`surplus_only`/`full`), overspend semantics, carryover snapshot — building on the stable transaction/ledger derivations (income/spending/category totals) Stage 1B locks down. The persistence spike (Phase 8) can be pulled earlier only if a real need emerges from Stage 1C.

Stop here for review before Stage 1C.