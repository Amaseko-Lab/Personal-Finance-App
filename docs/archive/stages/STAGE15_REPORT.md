# Stage 15 Report — Investment Holdings and Manual Valuation

## Status

Complete against the approved Stage 15 boundary. Independent verification: **PASS** (0 BLOCKER / 0 REQUIRED; 3 of 4 FOLLOW-UPs repaired in scope, 1 pre-existing deferred). Stage 16 has **not** begun.

## Baseline

- **Starting commit:** `0060c3150ec52c1a88b653c129f950b6cc950f22` — `feat: deliver Stage 14 reports` (`HEAD == origin/main`, 0/0).
- **Baseline gates (before any change):** typecheck PASS; `npm test` **82 files / 759 tests, all passed** (the known jsdom timeout pattern did not appear in that run); build PASS; E2E **46 passed**; `git diff --check` clean.
- **Schema before → after:** v6 → **v7**. **Backup format before → after:** 2 → **3** (1 and 2 still restore).
- **Locked plan:** `docs/archive/plans/STAGE15_INVESTMENT_HOLDINGS_PLAN.md` (§18 records the verification/repair loop).

## Human decisions (product-decision gate)

The repository did not settle the financial semantics (the Stage 11 planning note says holdings "needed … new valuation semantics … that the repository does not settle"). Investigation stopped before planning and the approver chose:

1. **Net worth — B (separate).** Holdings value is its own labelled read model; `Ledger.netWorth()` and every Stage 10/14 value are unchanged. Rejected: A (add holdings on top of the ledger balance — double counts money moved in and the securities bought with it) and A′ (replace an investment account's ledger balance — transfers would move net worth, breaking FINANCIAL_ENGINE invariant 6, and the headline would stop reconciling with the ledger-based history).
2. **Price model — dated manual price observations per holding** (current = latest date).
3. **Precision/rounding — quantity ≤ 8 dp, price ≤ 6 dp, half-up once per holding; totals are sums of rounded values.**
4. **Lifecycle — zero allowed, negatives rejected;** holding delete cascades its prices; archived accounts' holdings are read-only; an account with holdings keeps its type and currency.

Single currency and "manual facts, no cost basis" were settled by repository evidence (`Ledger.from` rejects mixed currencies; the roadmap approves only holdings, manual prices and current value).

## Contracts

| Area | Contract |
|---|---|
| Holding | `id` (sole identity), investment `accountId` (immutable), required `name`, optional free-text `symbol` (not unique, not an identity), `Quantity`, account currency. Manually authored; never derived from transactions |
| Quantity | exact BigInt × 10^8; 0 ≤ q ≤ 92,233,720,368.54775807; strict grammar `DIGITS(.DIGIT{1,8})?`; more decimals rejected, never rounded |
| Price | dated observation `(holdingId, date)` unique; exact BigInt × 10^6; 0 ≤ p ≤ 9,223,372,036,854.775807; same-date save replaces; deletable; any valid calendar date |
| Current price | the observation with the greatest date; none ⇒ **not valued** (shown "No price" / "Not valued", excluded from totals, counted) |
| Valuation | `minorUnits = floor((q.scaled × p.scaled + ½·10^12) / 10^12)` → `Money` in the price currency (half-up to the cent, once per holding) |
| Aggregation | account holdings value = Σ rounded priced holdings; total = Σ account values; archived accounts included and marked |
| Overflow | a holding value > 2^63−1 minor units is rejected on every write path (repository, backup validation) and throws in the domain; in-memory totals are unbounded BigInt |
| Currency | holding = account currency = price currency; mismatch rejected, never converted |
| Net worth | unchanged (`Ledger.netWorth()`); an investment account counts only through its cleared ledger balance, displayed beside — never summed with — its holdings value |
| History | no historical portfolio valuation; older prices are listed but never applied to past dates |
| Lifecycle | archived account ⇒ holdings/prices read-only (still shown and valued); account type/currency locked while holdings exist (repository + triggers); holding delete cascades prices (two-step UI confirmation); account delete (restore path only) cascades holdings and prices |

## Persistence

- **Schema v7** (`SCHEMA_V7_ADDITIONS`, forward-only, additive): `holdings`, `holding_prices` (integer-typed, non-negative CHECKs; FKs with `ON DELETE CASCADE`; PK `(holding_id, price_date)`), index `idx_holdings_account`, triggers `trg_holdings_investment_insert/update`, `trg_accounts_keep_investment`, `trg_accounts_keep_currency`. Runs in the existing per-migration transaction; a forced failure leaves v6 intact. v1–v6 untouched.
- **Store:** `store.holdings` (`list/get/create/update/delete`), `store.holdingPrices` (`list/get/upsert/delete`), row mapping revalidated through domain constructors, closed-store guard.
- **Backup format 3:** `holdings[{id, accountId, name, symbol?, quantity:"1.50000000", currency}]` ordered by (name, id) and `holdingPrices[{holdingId, date, price:"412.300000", currency}]` ordered by (holdingId, date). Full validation before any write (references, investment type, currencies, canonical strings, bounds, duplicates, value range). Format 1/2 restore with empty holdings/prices and the Settings summary says so; 1/2 payloads carrying holdings are rejected; ≥ 4 unsupported. Restore stays one atomic REPLACE transaction (including holdings of archived accounts).

## UI

- **`/investments`** (Store-gated, non-primary): total holdings value with a "not included in net worth" statement and partial-total note; per investment account (archived marked, read-only) its ledger balance "(counted in net worth)" and holdings value "(not in net worth)"; a holdings table (name + symbol, quantity, current price with "as of" date or "No price", value or "Not valued", account total with excluded count); add/edit holding form; per-holding price panel (history newest first, "Current" marker, add/replace, delete); two-step holding delete; empty states; field-level errors; stacked single-DOM layout at ≤ 720 px.
- **Entry points:** "Investments" in the desktop secondary nav (primary nav stays at five) and "Investment holdings (manual values, not in net worth) →" in the Overview account balances when an investment account exists (mobile entry).
- No chart; every figure is exact text from the read model; React does no arithmetic.

## Tests

107 new tests (82 → 88 files; 759 → 866 tests):

- `src/test/domain/investments/investments.test.ts` (37): parsing, bounds, canonical/display strings, contracts, exact products, half-up boundaries, zero, > 2^53, overflow, latest-price selection, aggregation, ordering, currency/reference/duplicate rejection, determinism.
- `src/test/persistence/investments-migration.test.ts` (7): Stage 14-shaped v6 database → v7 with every fact table byte-identical, empty new tables, keys/index/triggers, live constraints and cascades, forced-failure rollback to v6, no-op re-run + Store open, newer-DB refusal.
- `src/test/store/holdings.test.ts` (14) and `src/test/store/holdings-backup.test.ts` (27): Store CRUD/order/reload, account rules, archived read-only, cascades, value bound, ledger untouched; format 3 export shape, deterministic round trip, legacy v1/v2, 19 malformed-payload cases each leaving the store untouched, atomic mid-write failure.
- `src/test/app/investments-query.test.ts` (10): exact read model, separate ledger balance, **Overview/Net worth/Reports/Budget/Goals/ledger byte-identical with and without holdings**, revaluation, command validation, exact presentation text at the precision limits.
- `src/test/app/investments-ui.test.tsx` (12): empty states, create/price, edit/revalue, same-date replace and price delete, confirmed delete, validation errors, archived read-only, load error/loading, restore-revision refresh (mutation-checked), Overview link visibility, nav placement.
- `e2e/investments.spec.ts` (2, production + real OPFS): full journey (fractional holding and price → exact value → reload → same-date replace → older price not current → second holding → total → Overview/Reports/Budget/Transactions text identical → format 3 backup → wipe → restore → exact values → reload) and a 390 px stacked layout with no horizontal overflow.

**Adapted existing tests (intent preserved, approved format bump only):** fixtures meaning "the current format" gained `holdings: []` / `holdingPrices: []`; "future format 3" cases became "future format 4" (`data-management.test.ts`, `e2e/fixtures/backup-unsupported-version.json`); hard-coded `formatVersion` `2` export assertions became `3` (`categorization.test.ts`, `import-repository.test.ts`); honestly-absent collection lists for v1/v2 payloads gained "investment holdings" and "holding prices"; one exported-key list and one counts object gained the two new fields. No assertion was weakened, deleted, skipped or retimed.

## Independent verification

A fresh read-only verifier reviewed the full diff against the locked plan, re-ran all gates, extracted the baseline to compare the timeout pattern, checked rounding against an independent reference over ~44k pairs and ran 9 adversarial scratch tests:

```text
VERDICT: BLOCKER=0 REQUIRED=0 FOLLOW-UP=4 | PASS
```

- **F1** default `npm test` jsdom 5000 ms timeouts — pre-existing (same files fail on the baseline; never Stage 15 tests). **Deferred.**
- **F2** no test for re-reading after a restore — **repaired** (revision-bump test; fails if `revision` is removed from the load dependencies).
- **F3** currency change blocked only in the repository — **repaired** (`trg_accounts_keep_currency` added to the unreleased v7 migration, with tests).
- **F4** entry points untested — **repaired** (Overview link hidden/present, nav placement).

A fresh cycle-2 verifier then re-checked the repairs, the split test (every original assertion retained), the documentation and the test counts:

```text
VERDICT: BLOCKER=0 REQUIRED=0 FOLLOW-UP=0 | PASS
```

## Final verification

Fresh, sequential, after all code and documentation changes:

- `npm run typecheck` → PASS.
- `npm test` → **88 files / 866 tests: 864 passed, 2 failed** — both
  `Test timed out in 5000ms` in the pre-existing flake files `csv-import-ui` and
  `goals-ui` (the baseline shows the same pattern; the verifier reproduced it on
  an extracted `0060c31`). Both files pass 9/9 in isolation;
  `npx vitest run --maxWorkers=6` passes **88 / 866** (supplementary only).
- `npm run build` → PASS.
- `npm run test:e2e` → **48 passed** (Chromium production build, real OPFS;
  Stage 14 baseline 46 + 2 Stage 15; all Stage 13 offline and Stage 14 Reports
  journeys preserved).
- `git diff --check` → PASS.

During closeout one Stage 15 journey test (create → price → edit) also hit the
5000 ms limit under load in one run; it was split into two shorter tests with
every assertion kept (no timeout change), and it did not time out again.
No existing test was weakened, deleted, skipped, relaxed or retimed.

## Deferred follow-ups

- Load-sensitive jsdom timeouts in default `npm test` (pre-existing; Stage 13 F1 / Stage 14 F4). Stage 15 adds one jsdom file (`investments-ui`, 12 tests), slightly increasing suite load.
- Historical portfolio valuation and any integration of holdings value into net worth (a later, explicitly approved read-model change over already-stored dated prices).
- Mobile entry to `/investments` is the Overview link (the secondary list is desktop-only, as for Reports and Settings).

## Non-goals honoured

No market data or price APIs, brokerage/bank sync, projections, scenarios, expected returns, growth simulation, Monte Carlo, retirement planning, AI advice, cloud sync, multi-currency, cost basis, lots, gains, tax, dividends, trade engine, portfolio analytics/charts, historical valuation, net-worth or Stage 10/14 semantic change, primary-nav change, dependency change, or Stage 16 work.

## Files

- Production: `src/domain/investments/*`, `src/persistence/{schema,migrations}.ts`, `src/store/{repositories,row-mapping,store,backup,index}.ts`, `src/app/investments/*`, `src/app/settings/{backup-summary.ts,DataManagementPanel.tsx}`, `src/app/{App.tsx,shell/nav.ts,overview/OverviewPage.tsx}`.
- Tests: the six new files above, `e2e/investments.spec.ts`, and the adapted files listed.
- Docs: `docs/archive/plans/STAGE15_INVESTMENT_HOLDINGS_PLAN.md`, this report, `CURRENT_STATE.md`, `docs/NEXT_STAGES_PLAN.md`, `README.md`, `docs/architecture/{DATABASE,FINANCIAL_ENGINE,ARCHITECTURE}.md`.

## Next boundary

Stage 16 (accessibility and browser hardening) is the next approved candidate in `docs/NEXT_STAGES_PLAN.md` and requires its own authorization. It has not begun.
