# CURRENT_STATE.md — Stage 5 (Transaction Application UI) Complete

> Stages 0/0.5 (product + architecture), 1A (`Money`), 1B (ledger), 1C (budget
> engine), 1G (SQLite-WASM + OPFS spike), 2 (production Store), 3
> (savings-goals domain + persistence), 4 (design-system foundation + application
> shell), and **Stage 5 — transaction application UI — are complete.** The
> Transactions route is the first real production screen over the Store. See
> `docs/STAGE5_REPORT.md`.

## What Stage 5 produced

- **`src/app/store/` — app-level Store lifecycle:** the production SQLite-WASM +
  OPFS Store opens once and is shared through React context; loading and failed
  boot states are explicit, with an in-place retry. The route never opens its
  own database. A narrow root `data-state` snapshot supports browser-test
  observability without bringing Store internals into React.
- **`src/app/transactions/` — transaction application layer:** first-account
  setup, empty/loading/error states, a dense semantic transaction ledger, and
  create/edit/delete forms over Store-backed commands. The UI supports income,
  expense, and signed opening-balance transactions; it has account, movement,
  direction, status, kind, date-range, and free-text filters plus deterministic
  pagination (25 rows per page).
- **Transfer behavior:** transfers are created, edited, and deleted only as
  paired Store operations. The two legs share an identity, retain exact opposite
  signs, and preserve their row identities through edits. A malformed orphan
  transfer is refused rather than being converted into an ordinary transaction.
- **Opening balances:** `openingBalance` is a classification, not a direction.
  Its entered/stored amount is signed, so positive and negative balances both
  round-trip through create and edit; they affect balances and net worth but are
  excluded from ordinary income/spending. Categories are not offered or submitted
  for opening balances.
- **Responsive ledger:** one semantic table DOM is rendered at every viewport.
  CSS reflows the same rows into stacked records below 1024px instead of mounting
  separate desktop and mobile trees, preserving table/control semantics and
  avoiding duplicate accessibility-tree entries.
- **Architecture boundary:** React renders Store facts and invokes the
  transaction command/query layer; exact money parsing, transaction construction,
  transfer validation, and all financial derivation remain outside React/UI code.

## Key decisions (Stage 5)

1. **One Store lifecycle for the application:** `StoreProvider` owns boot state;
   routes consume the ready Store rather than creating worker/database handles.
2. **Commands are the only write path:** forms submit exact `Money` values to
   `commands.ts`, which builds domain transactions and delegates paired transfer
   writes to Store operations.
3. **Transfers remain two ledger rows:** each leg stays a first-class fact and
   names its counterparty; pair invariants are protected rather than hidden by a
   synthetic UI record.
4. **Classification is distinct from amount direction:** income/expense inputs
   are magnitude-driven; opening balances use their own signed input so editing
   cannot silently invert a persisted negative balance.
5. **Query rules are pure:** filter, total ordering, empty-state distinction, and
   pagination live in `query.ts`, not in JSX or SQL.
6. **Test hooks are narrow and opt-in:** `?seed=1` prepares deterministic browser
   data and `?forceBootFailure=1` exercises the real failure surface; neither is
   a user-facing feature.

## Verification (all green)

- `npm run typecheck` → PASS (app, node, and E2E TypeScript projects).
- `npm test` → **40 files / 419 tests, 0 failures**.
- `npm run build` → PASS (production build succeeds → `dist/`).
- `npm run test:e2e` → **14 tests passing** (Chromium), including Store boot,
  persistence/reload, transaction CRUD, transfer editing/deletion, responsive
  one-DOM rendering, and forced boot failure.

## Files (important)

```text
src/app/store/{StoreProvider,boot,state-reporter}.ts(x)  # Store lifecycle + observability
src/app/transactions/{AccountSetup,TransactionsRoute,TransactionsPage,TransactionForm,commands,query,useTransactions}.ts(x)
src/app/transactions/{TransactionsPage,TransactionForm}.css
e2e/{helpers,transactions}.ts                             # browser workflow coverage
src/test/app/{transactions-commands,transactions-query,transactions-ui}.test.ts(x)
tsconfig.e2e.json, vitest.config.ts                        # explicit test-project boundaries
```

## Known / deferred limitations

- Pagination is unit-tested, but not E2E-tested with a dataset beyond the
  `PAGE_SIZE` threshold.
- Playwright runs Chromium only; mobile coverage is a viewport size, not a
  real-device browser project.
- The `?seed=1` and `?forceBootFailure=1` test URL switches are in the production
  bundle; production hardening should build-time gate or remove them.
- Delete confirmation still uses `window.confirm`.
- Transfers display as two ledger rows, not one collapsed logical-transfer row.
- `npm audit` was not part of Stage 5 verification.

## Next recommended task

No next-stage implementation has begun. The repository planning documents retain
future work such as CSV import, transaction splits/categorization rules, account
management, budget UI, overview/net-worth, goals UI, visualization, and AI as
separate scope; Stage 5 completed only the transaction application slice above.
