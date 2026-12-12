# Stage 15 — Investment Holdings and Manual Valuation (locked plan)

Status: **LOCKED** after the product-decision gate (all four decisions approved
by the human approver on 2026-09-23; see §3). Executed by Claude Code using the
`.hermes/plans` convention.

## 1. Verified starting baseline

- Branch `main`, HEAD `0060c3150ec52c1a88b653c129f950b6cc950f22`
  (`feat: deliver Stage 14 reports`), 0 ahead / 0 behind `origin/main`.
- Only local change: unrelated tool artifact `graphify-out/cache/last_query_stamp`
  (never staged or committed by this stage).
- Baseline gates (fresh, sequential, this machine):
  - `npm run typecheck` → PASS
  - `npm test` → PASS, **82 files / 759 tests** (the known load-sensitive jsdom
    timeout pattern did not appear in this run)
  - `npm run build` → PASS (known cosmetic `INEFFECTIVE_DYNAMIC_IMPORT` warning)
  - `npm run test:e2e` → **46 passed**
  - `git diff --check` → PASS
- Schema version **6**; backup format **2** (format 1 accepted as legacy).

## 2. Authoritative repository evidence

| Question | Evidence | Consequence |
|---|---|---|
| Stage scope | `docs/NEXT_STAGES_PLAN.md` Stage 15 row: holdings + prices tables (migration), valuation read model, backup-format bump, holdings UI; non-goals market data / growth / Monte Carlo | exactly these four deliverables |
| Investment account today | `src/domain/ledger/account.ts` (type only); `Ledger.netWorth()` = Σ cleared balances of **all** accounts incl. investment + archived (`docs/archive/stages/STAGE10_REPORT.md`, NW-1); Stage 10 plan: "may enter net worth only through its persisted Ledger balance" | the ledger balance is the only authoritative investment-account value today |
| Unsettled semantics | Stage 11 planning note: holdings "needed … new valuation semantics … that the repository does not settle → a new financial semantic decision" | product-decision gate (§3) |
| Currency | `Ledger.from` rejects mixed-currency accounts; `NEXT_STAGES_PLAN` lists multi-currency as not approved | holdings/prices are single-currency = the owning account's currency |
| Available funds | `src/app/goals/availability.ts` excludes investment accounts | unchanged |
| Money | `Money` = BigInt minor units (2 decimals); strict parser rejects >2 decimals; i64 boundary `assertStorableMinorUnits` | valuation must end in `Money`; a narrow scaled-decimal primitive is required for quantity/price |
| Migrations | `runMigrations` wraps each migration in a transaction and bumps `user_version` only on success; schema/migration history frozen | add forward migration **v7**; never edit v1–v6 |
| Backup | `src/store/backup.ts` format 2 (required import arrays, optional Stage 7 sections), v1 accepted; validate-before-write; REPLACE restore in one transaction | bump to **format 3**; v1/v2 keep restoring with empty holdings/prices |
| Account lifecycle | type/currency editable through `accounts.update`; no app delete path (repository delete used by restore, cascades transactions); archived accounts reject new transactions (`repositories.ts`) | define type-change, archive and delete behaviour for holdings |
| Historical facts | `FINANCIAL_ENGINE.md` invariant 10 lists investment valuations as class-A historical facts; `DATABASE.md` sketches `prices (symbol→value at date)`; `RISK_REGISTER` R4 "manual-price valuations … no holdings engine" | dated manual price observations; no trade engine |
| Cost basis | Roadmap approves only holdings / manual prices / current value | no cost basis, lots, gains, dividends |
| Navigation | `src/app/shell/nav.ts` 5 primary items; secondary list (Reports, Settings) desktop-only; mobile entry via Overview links (Stage 14 precedent) | non-primary `/investments` route |

## 3. Approved product decisions (gate resolved)

1. **Net worth — Option B (separate).** Holdings valuation is its own labelled
   read model. `Ledger.netWorth()` and every Stage 10/14 value (Overview,
   net-worth history, telemetry rail, Reports, Budget, Goals availability) are
   **unchanged**. An investment account's ledger balance keeps its existing
   meaning and is shown next to — never summed with — its holdings value. The
   UI states that holdings value is not included in net worth.
2. **Price model — dated manual price observations per holding.**
3. **Precision/rounding — quantity ≤ 8 dp, price ≤ 6 dp, half-up per holding,
   totals are sums of rounded holding values.**
4. **Lifecycle — permissive zero, strict sign.** Zero quantity and zero price
   allowed; negatives rejected; holding delete cascades its prices; holdings of
   an archived account are read-only (still shown and valued); an account's
   type (and currency) cannot change away while it has holdings.

## 4. Stage 15 boundary

In scope: exact quantity/price primitives; holding + price domain contracts;
schema v7; Store repositories; backup format 3 with legacy restore; pure
valuation; application read model and commands; `/investments` UI; secondary
nav + Overview link; production E2E; docs.

### Explicit non-goals

Market data feeds / external price APIs, brokerage or bank sync, projections,
scenarios, expected returns, growth simulation, Monte Carlo, retirement
planning, AI advice, cloud sync, multi-currency, cost basis, lots, realized /
unrealized gains, tax, dividends, trade execution / transaction-derived
positions, portfolio analytics or allocation charts, historical portfolio
valuation, any change to net worth or Stage 10/14 semantics, primary-nav
change, Stage 16 accessibility/browser hardening.

## 5. Domain contracts (`src/domain/investments/`, pure, no React/DB)

### 5.1 Exact scaled decimals (`quantity.ts`, `unit-price.ts`, shared `scaled-decimal.ts`)

- `Quantity` — immutable; `scaled: bigint` = quantity × 10^8
  (`QUANTITY_SCALE = 8`). Range `0 ≤ scaled ≤ 2^63−1` (max
  92,233,720,368.54775807 units). Fractional holdings supported.
- `UnitPrice` — immutable; `scaled: bigint` = price × 10^6
  (`PRICE_SCALE = 6`) and `currency` (validated ISO code). Range
  `0 ≤ scaled ≤ 2^63−1`.
- Strict parsers (`fromDecimalString`): grammar `DIGITS ( '.' DIGIT{1,scale} )?`;
  no sign, whitespace, grouping, symbols or exponent. A leading `-` yields a
  specific "must not be negative" error; more than `scale` decimals is rejected
  (never rounded); above the i64 range is rejected. BigInt only — no `number`.
- `fromScaled(bigint)` validates range/integrality (used by row mapping).
- `toDecimalString()` — canonical fixed-scale string (`"1.50000000"`,
  `"412.300000"`), used by backups. Display helpers trim trailing zeros
  (quantity) or keep 2–6 decimals (price) at the presentation boundary only.
- Typed errors (`InvalidQuantityError`, `InvalidUnitPriceError`,
  `HoldingValueOutOfRangeError`, `InvalidHoldingError`,
  `InvalidHoldingPriceError`) extending an `InvestmentError` base with `code`.

### 5.2 Holding (`holding.ts`)

`Holding { id, accountId, name, symbol?, quantity: Quantity, currency }`.
`createHolding` requires non-empty `id`, `accountId`, `name`; `symbol` is
optional, free text, **not unique** and not an identity (absent or non-empty);
currency must be a valid ISO code. Identity is `id` only — duplicate
names/symbols are allowed (no uniqueness assumption).

### 5.3 Price observation (`holding.ts`)

`HoldingPrice { holdingId, date: CalendarDate, price: UnitPrice }`. Natural key
`(holdingId, date)`: at most one observation per holding per date; saving the
same date replaces it; observations may be deleted. Any valid calendar date is
accepted (the domain has no wall clock).

### 5.4 Valuation (`valuation.ts`)

- **Selected price** for a holding = the observation with the greatest `date`
  (unique by key ⇒ deterministic). No observation ⇒ **missing price**.
- **Equation** (exact, BigInt):

  ```text
  product      = quantity.scaled × price.scaled          (scale 10^14)
  minorUnits   = floor((product + 5·10^11) / 10^12)       (round half-up to cents)
  value        = Money.fromMinorUnits(minorUnits, price.currency)
  ```

  Operands are non-negative, so half-up ≡ half away from zero.
- **Overflow:** a holding value above `2^63−1` minor units throws
  `HoldingValueOutOfRangeError`. Writes that would create such a pair are
  rejected (repository + backup validation), so persisted data is always
  valuable. Account/grand totals are in-memory BigInt `Money` sums (cannot
  overflow; never persisted).
- **Currency:** price currency must equal the holding currency, which must equal
  the account currency; a mismatch throws (never converts).
- **Aggregation:** account holdings value = Σ rounded values of **priced**
  holdings; grand total = Σ account holdings values (archived accounts included
  and marked, mirroring net-worth account universe). Unpriced holdings are
  excluded from totals and counted (`unpricedCount`) so the UI can say the total
  is partial. Rows therefore reconcile exactly to their totals.
- `valueInvestments(accounts, holdings, prices)` is the single valuation
  function; nothing else multiplies quantity × price.

## 6. Account relationship and lifecycle

- A holding belongs to exactly one account of type `investment` in the same
  currency, for its lifetime (`accountId` is immutable on update).
- **Archived account:** holdings stay visible and valued (marked archived);
  create/update/delete of holdings and price writes/deletes are rejected with
  `InvalidStoreStateError` ("restore it before changing holdings").
- **Type/currency change:** `accounts.update/upsert` rejects changing an account
  away from `investment` (or changing its currency) while it has holdings
  (`InvalidStoreStateError`); a DB trigger backs this up.
- **Account delete** (repository/restore only; no app path): cascades holdings
  → prices via FK, consistent with transactions.
- **Holding delete:** hard delete, cascades its prices (FK). UI uses an inline
  two-step confirmation because price history is removed with it.
- Ordering: accounts by `(name, id)` (same comparator as Overview); holdings by
  `(name, id)`; price history by `date` descending.

## 7. Net-worth and historical boundary

- Net worth = `Ledger.netWorth()` exactly as Stage 10. No holdings value enters
  net worth, net-worth history, Overview cards/rail, Reports, Budget or Goals.
- Historical portfolio valuation is **out of scope**: older price observations
  are stored and listed but never used to value past dates; a current price is
  never applied to history.
- Tests prove the Overview/net-worth/reports/budget/availability outputs are
  byte-identical with and without holdings/prices present.

## 8. Schema v7 (forward migration; `SCHEMA_V7_ADDITIONS`)

```sql
CREATE TABLE holdings (
  id              TEXT PRIMARY KEY CHECK(length(id) > 0),
  account_id      TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  name            TEXT NOT NULL CHECK(length(name) > 0),
  symbol          TEXT CHECK(symbol IS NULL OR length(symbol) > 0),
  quantity_scaled INTEGER NOT NULL CHECK(typeof(quantity_scaled) = 'integer' AND quantity_scaled >= 0),
  currency        TEXT NOT NULL CHECK(length(currency) = 3)
);
CREATE INDEX idx_holdings_account ON holdings(account_id, name, id);

CREATE TABLE holding_prices (
  holding_id   TEXT NOT NULL REFERENCES holdings(id) ON DELETE CASCADE,
  price_date   TEXT NOT NULL CHECK(length(price_date) = 10),
  price_scaled INTEGER NOT NULL CHECK(typeof(price_scaled) = 'integer' AND price_scaled >= 0),
  currency     TEXT NOT NULL CHECK(length(currency) = 3),
  PRIMARY KEY (holding_id, price_date)
);

-- holdings may only belong to investment accounts
CREATE TRIGGER trg_holdings_investment_insert BEFORE INSERT ON holdings
  WHEN (SELECT type FROM accounts WHERE id = NEW.account_id) IS NOT 'investment'
  BEGIN SELECT RAISE(ABORT, 'holdings require an investment account'); END;
CREATE TRIGGER trg_holdings_investment_update BEFORE UPDATE OF account_id ON holdings
  WHEN (SELECT type FROM accounts WHERE id = NEW.account_id) IS NOT 'investment'
  BEGIN SELECT RAISE(ABORT, 'holdings require an investment account'); END;
CREATE TRIGGER trg_accounts_keep_investment BEFORE UPDATE OF type ON accounts
  WHEN NEW.type <> 'investment' AND EXISTS (SELECT 1 FROM holdings WHERE account_id = NEW.id)
  BEGIN SELECT RAISE(ABORT, 'account has holdings and must remain an investment account'); END;
```

- `SCHEMA_VERSION` 6 → 7. Additive only; no existing table/row touched; new
  tables empty after upgrade. Runs in the existing per-migration transaction;
  failure leaves `user_version = 6` with no partial table/index/trigger.
- Mapping: `quantity_scaled`/`price_scaled` ↔ `bigint` (i64 checked on write);
  `price_date` ↔ `CalendarDate`; `symbol` NULL ↔ absent. Rows are revalidated
  through domain constructors (`InvalidStoredValueError` on corruption).

## 9. Repositories and Store

```ts
interface HoldingRepository {
  list(accountId?: string): Promise<Holding[]>;           // ORDER BY name, id
  get(id: string): Promise<Holding | undefined>;
  create(holding: Holding): Promise<void>;                 // Duplicate/NotFound/archived/type/currency checks
  update(holding: Holding): Promise<void>;                 // accountId immutable; value-bound vs its prices
  delete(id: string): Promise<void>;                       // archived check; cascades prices
}
interface HoldingPriceRepository {
  list(holdingId?: string): Promise<HoldingPrice[]>;      // ORDER BY holding_id, price_date
  get(holdingId: string, date: string): Promise<HoldingPrice | undefined>;
  upsert(price: HoldingPrice): Promise<void>;              // holding exists; archived; currency; value-bound
  delete(holdingId: string, date: string): Promise<void>;  // archived check
}
```

Exposed as `store.holdings` / `store.holdingPrices`; closed-store guard
applies. Friendly repository checks run first; FK/CHECK/trigger constraints are
the backstop.

## 10. Backup format 3

- `BACKUP_FORMAT_VERSION = 3`. Export adds:
  - `holdings: [{ id, accountId, name, symbol?, quantity: "1.50000000", currency }]`
  - `holdingPrices: [{ holdingId, date: "YYYY-MM-DD", price: "412.300000", currency }]`

  Deterministic order: holdings `(name, id)`, prices `(holdingId, date)`.
  Canonical fixed-scale strings (exact, never floats).
- Validation (before any write): format 3 requires both arrays; formats 1/2
  must **not** carry them (rejected rather than silently dropped). Checks:
  unique holding ids; `accountId` exists in the payload, is `investment`, same
  currency; non-empty name; symbol absent or non-empty string; quantity/price
  canonical `^\d+\.\d{8}$` / `^\d+\.\d{6}$` within i64; price `holdingId`
  exists; valid calendar date; unique `(holdingId, date)`; price currency =
  holding currency; quantity × price within the value bound.
- Restore (same atomic REPLACE transaction): clear `holding_prices`,
  `holdings` before accounts; insert holdings/prices after accounts via direct
  SQL (restore must also recreate holdings of archived accounts). Failure rolls
  back everything.
- Legacy: formats 1 and 2 remain supported and restore with **empty**
  holdings/prices; the restore summary lists "investment holdings" and
  "holding prices" among collections that will be empty. Unknown/future
  formats (≥ 4) are rejected.
- Settings restore summary gains Holdings / Holding prices counts.

## 11. Application read model and commands (`src/app/investments/`)

- `loadInvestments(store)` — one `Promise.all` over accounts, transactions,
  holdings, holdingPrices; `Ledger.from` for each investment account's
  **cleared ledger balance** (displayed separately, labelled, never summed with
  holdings value); `valueInvestments` for all money. Returns an exact-`Money`
  neutral model (accounts → holdings → current price/value/missing, account
  totals, grand total, counts, currency).
- `commands.ts` — `saveHolding`, `deleteHolding`, `savePrice`, `deletePrice`;
  parse user text with the domain parsers (field-level typed errors); no
  arithmetic.
- `useInvestments` — load/reload after writes, data-revision aware,
  request-identity guarded (same pattern as goals/reports).

## 12. UI

- Route `/investments` (Store-gated, non-primary). Secondary nav gains
  "Investments" (desktop); the Overview "Account balances" section gains an
  "Investment holdings →" link when an investment account exists (mobile entry,
  Stage 14 precedent). Primary nav unchanged (5).
- Page: header + statement that holdings value is manual, current-price only
  and **not included in net worth**; total holdings value (exact) with partial
  note; per investment account section (archived marked) showing its cleared
  ledger balance (labelled "counted in net worth") and a holdings table: name /
  symbol, quantity, current price with "as of" date or "No price", value or
  "Not valued"; tfoot account holdings value (+ excluded count).
- Forms: add/edit holding (name, optional symbol, quantity), add/replace price
  (date defaults to local today at presentation only, price), price history
  list with delete, inline two-step holding delete. Archived accounts are
  read-only. Empty states: no investment accounts (link to Settings); account
  with no holdings.
- Every number is text from the read model (no chart; no React arithmetic);
  real labels, `role="alert"` errors, `role="status"` results, single-DOM
  responsive layout without horizontal overflow at 390px.

## 13. Implementation slices (TDD where financial/migration behaviour)

1. Domain primitives + holding/price contracts + valuation (+ unit tests).
2. Schema v7 + migration tests.
3. Row mapping + repositories + Store exposure (+ Store tests, account guards).
4. Backup format 3 export/validate/restore + legacy + summary (+ tests;
   adapt fixtures that encode "current format"/"future format").
5. Application query + commands (+ tests incl. no-double-count/invariance).
6. UI route/page/hook, nav, Overview link (+ component tests).
7. Production E2E.
8. Builder audit, full gates, independent verification, repairs, docs, commit.

## 14. Test strategy (minimum)

- **Primitives:** whole/fractional; zero; negative rejected; 8/6-dp max
  precision accepted, 9/7 rejected; i64 max accepted, max+1 rejected; malformed
  grammar; canonical round-trip.
- **Valuation:** exact products; fractional×fractional; half-up boundary
  (…4999 down, …5000 up); zero; missing price; latest-date selection with
  multiple observations; overflow error; multi-holding/account/grand
  aggregation equals sum of rounded rows; currency mismatch throws.
- **Store:** CRUD + reload; duplicate id; unknown account; non-investment
  account; archived read-only; type/currency change blocked (repo + trigger);
  holding delete cascades prices; account delete cascades; price upsert
  replaces same date; value-bound rejection; closed-store guard.
- **Migration:** v6 DB with Stage 14-shaped data → v7: facts preserved exactly,
  new tables empty, FKs/CHECKs/triggers/indexes present and active; forced
  collision rolls back to v6 with no partial schema; reopen no-op.
- **Backup:** v3 export shape/order; round trip deterministic (export → restore
  → export identical); malformed quantity/price, bad refs, non-investment
  account, currency mismatch, duplicate keys, value overflow, v2-with-holdings
  rejected; v1/v2 restore empties holdings; failed validation/restore leaves
  existing data (including holdings) untouched.
- **Invariance:** Overview/NetWorth/Reports/Budget/Goals models identical with
  and without holdings; ledger balances, transfers, pending, opening balances
  untouched.
- **Component:** empty states, create/edit/delete holding, price entry/replace,
  missing price, validation errors, archived read-only, exact text values.
- **Adapted existing tests** (intent preserved, documented): fixtures that
  encode "the current format" gain empty holdings arrays; "future format 3"
  cases become "future format 4"; legacy/absent-collection expectations gain the
  two new honestly-absent collections; `formatVersion 2` export assertion
  becomes 3.

## 15. Production E2E acceptance (`e2e/investments.spec.ts`)

Real OPFS production bundle: seed baseline (`?seed=1`) → record net worth →
create investment account in Settings → `/investments` → add holding with
fractional quantity → enter fractional price → exact value → reload persists →
replace price → exact revaluation → add second price date → latest selected →
net worth, budget and reports unchanged → backup export → restore → holdings,
prices and value restored; plus a no-overflow 390px check. Existing Stage 13
offline and Stage 14 reports journeys remain green.

## 16. Reversibility

Additive schema and backup sections; no stored money altered. Integrating
holdings into net worth later is a read-model change over existing data (dated
prices already stored). Dropping the feature would require a forward migration
removing two tables; backups ≥ 3 would then need a documented legacy path.

## 17. Risks

- New financial semantics (mitigated by the approved decisions, one valuation
  function, exact BigInt, invariance tests).
- Migration/backup compatibility (forward-only v7, legacy v1/v2 restore tests,
  validate-before-write).
- Presentation double-counting (ledger balance and holdings value shown apart,
  never summed; UI copy says so).
- Scope creep into analytics/cost basis (non-goals above).
- Known load-sensitive jsdom timeouts in `npm test` (reported, never retimed).

## 18. Verification and repair record (appended during execution)

- **Cycle 1** (fresh read-only verifier; gates re-run; ~44k-pair rounding oracle;
  9 adversarial scratch tests; baseline `0060c31` extracted and run for the
  timeout comparison): `VERDICT: BLOCKER=0 REQUIRED=0 FOLLOW-UP=4 | PASS`.
- **F1** default `npm test` 5000 ms jsdom timeouts — pre-existing (reproduced on
  the baseline, never in Stage 15 tests). **Deferred**; timeouts not changed.
- **F2** no test proved `/investments` re-reads after a restore — **repaired**:
  component test bumps the data revision while mounted (mutation-checked: removing
  `revision` from the load deps fails it).
- **F3** currency change blocked only in the repository — **repaired in scope**:
  v7 (unreleased, introduced by this stage) gains
  `trg_accounts_keep_currency` (`BEFORE UPDATE OF currency … WHEN NEW.currency <>
  OLD.currency AND EXISTS holdings`), with migration-test coverage. This extends
  the §8 trigger list; no earlier migration was touched.
- **F4** entry points untested — **repaired**: Overview link hidden without an
  investment account / present with one; `SECONDARY_NAV` and five-item
  `PRIMARY_NAV` asserted.
