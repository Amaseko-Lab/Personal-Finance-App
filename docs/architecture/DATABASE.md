# DATABASE.md — Entities, Schema, Local-First Storage

> Stage 0 foundation, updated by Stage 1G (persistence spike). Describes the
> entities and schema behind the storage seam. **The SQLite-WASM + OPFS storage
> strategy and the money-boundary column read are now validated by the spike**
> (recommendation: **ADOPT WITH CONSTRAINTS**) — see `PERSISTENCE_SPIKE_REPORT.md`.
> Column read type: **signed 64-bit `INTEGER`**, exact `bigint` round-trip, with
> out-of-range values rejected at the adapter boundary (Option A).

## Storage strategy

- **Canonical store: SQLite (WASM, OPFS persistence)** held behind the repository seam. Rationale: a real relational engine for the joins the financial mix needs (transactions × categories × budgets × goals — >10k rows), full SQL, and easy later extension to a sync backend. **Validated (Stage 1G):** SQLite runs in a dedicated **Web Worker** (OPFS requires a worker) on the **`opfs-sahpool` VFS** by default — no COOP/COEP headers, no cross-origin isolation, Safari ≥ 16.4. (The default `opfs` VFS — multi-tab — would require COOP/COEP + the async-proxy worker; see the spike report.)
- **In-memory fakes** implement the same interfaces for deterministic tests, and an **IndexedDB adapter** is the documented fallback for environments where OPFS is unavailable.
- **Local-only by default.** Nothing goes to the network without explicit user action (export/upload or an enabled cloud-AI/cloud-sync feature). Store is isolated per profile/database instance.
- **One source of truth:** balances, budget envelopes, projections, net worth are **derived** (via the engine) from the stored fact tables, never stored and allowed to drift.
- **Integer money:** all `amount_*` columns store minor units (cents) as INTEGER (matching the engine's `Money`). Currency is a separate column (ISO 4217 code); MVP is single-currency per budget with multi-currency isolated per account as a documented stretch. **Resolved (Stage 1G, Option A):** `bigint` minor units are stored as a signed 64-bit `INTEGER` and **validated against the 64-bit range at the adapter boundary**, rejecting out-of-range values (`MoneyOutOfRangeError`) rather than truncating or coercing. The driver round-trips `INTEGER` exactly as `bigint` across the full range, so no precision is ever lost. See `FINANCIAL_ENGINE.md` "Persistence boundary".

## Entity model (informational)

Key facts. **Transaction** is the heart; everything else derives from it.

```
Account ─┐
         │ 1:N
Transaction ─── N:1 ──► Category
  │  (transfers link two accounts via a child "transfer" leg)
  └── TransactionSplit (1:N): each leg has amount + optional category
BudgetMonth ──┬─► Category (envelope) with allocation
Goals ──► GoalContributions
```

## Core schema (provisional, SQL-flavored)

```sql
-- >>> Account
CREATE TABLE accounts (
  id          TEXT PRIMARY KEY,          -- uuid
  name        TEXT NOT NULL,
  type        TEXT NOT NULL,             -- checking | savings | credit | cash | investment | liability
  currency    TEXT NOT NULL DEFAULT 'USD',   -- ISO 4217; multi-currency stretch
  hidden      INTEGER NOT NULL DEFAULT 0,
  archivedAt  INTEGER,                   -- nullable ms epoch
  sortOrder   INTEGER NOT NULL DEFAULT 0,
  openedAt    INTEGER,                   -- first balance anchor (for net-worth series)
  createdAt   INTEGER NOT NULL,
  updatedAt   INTEGER NOT NULL
);

-- Transactions (the ledger fact table)
CREATE TABLE transactions (
  id            TEXT PRIMARY KEY,
  accountId     TEXT NOT NULL REFERENCES accounts(id),
  date          TEXT NOT NULL,           -- ISO 'YYYY-MM-DD' (app date; timezone handling in engine)
  payee         TEXT,                    -- display name
  amountCents   INTEGER NOT NULL,        -- net minor units for the whole txn
  currency      TEXT NOT NULL,
  status        TEXT NOT NULL DEFAULT 'settled',  -- pending | cleared | scheduled
  notes         TEXT,
  importRowId   TEXT,                    -- nullable; dedupe marker from import
  createdAt     INTEGER NOT NULL,
  updatedAt     INTEGER NOT NULL
);

-- Splits (each transaction can be split across categories/accounts)
CREATE TABLE transaction_splits (
  id           TEXT PRIMARY KEY,
  transactionId TEXT NOT NULL REFERENCES transactions(id),
  index        INTEGER NOT NULL,
  categoryId   TEXT,                     -- nullable (transfer leg has accountId instead)
  accountId    TEXT,                     -- for transfer legs (the "other side")
  amountCents  INTEGER NOT NULL,         -- signed
  notes        TEXT
);
-- Invariant: sum(split.amountCents) == transactions.amountCents
-- A transfer = two rows in two accounts, cross-linked (child id / transferRef), net zero.

-- Categories (hierarchy; the budgeting axis)
CREATE TABLE categories (
  id         TEXT PRIMARY KEY,
  parentId   TEXT REFERENCES categories(id),   -- nullable (group)
  name       TEXT NOT NULL,
  type       TEXT NOT NULL DEFAULT 'expense',  -- expense | income | transfer | hidden
  sortOrder  INTEGER NOT NULL DEFAULT 0,
  deletedAt  INTEGER
);

-- Budgets: per category per month, an envelope allocation + rollover policy
CREATE TABLE budget_months (
  id           TEXT PRIMARY KEY,
  year         INTEGER NOT NULL,
  month        INTEGER NOT NULL,              -- 1-12
  categoryId   TEXT NOT NULL REFERENCES categories(id),
  allocatedCents INTEGER NOT NULL DEFAULT 0,  -- allocated for this month
  rollover     TEXT NOT NULL DEFAULT 'none',  -- none | surplus_only | full  (actual-style)
  carryoverCents INTEGER NOT NULL DEFAULT 0,  -- snapshot of the envelope carried into this month
  UNIQUE (year, month, categoryId)
);

-- Goals
CREATE TABLE goals (
  id             TEXT PRIMARY KEY,
  name           TEXT NOT NULL,
  targetCents    INTEGER NOT NULL,
  targetDate      TEXT,                    -- nullable (no deadline → by-save)
  accountId      TEXT REFERENCES accounts(id),  -- optional linked pool account
  categoryId     TEXT,                    -- optional linked budget line for contributions
  plannedAwayContributionCents INTEGER,   -- the accepted monthly amount (see ENGINE)
  createdAt      INTEGER NOT NULL,
  updatedAt      INTEGER NOT NULL
);
CREATE TABLE goal_contributions (
  id            TEXT PRIMARY KEY,
  goalId        TEXT NOT NULL REFERENCES goals(id),
  transactionId TEXT,                     -- optional link to the funding txn
  amountCents   INTEGER NOT NULL,
  date          TEXT NOT NULL,
  createdAt     INTEGER NOT NULL
);
```

### Goals schema — shipped (Stage 3, V3, actual)

Stage 3 added the goals tables as **schema version 3** (additive migration,
`PRAGMA user_version`, rollback-safe). Actual DDL lives in
`src/persistence/schema.ts` (`SCHEMA_V3_ADDITIONS`):

```sql
CREATE TABLE goals (
  id           TEXT PRIMARY KEY,
  name         TEXT NOT NULL,
  target_cents INTEGER NOT NULL,          -- non-negative minor units, i64-validated
  currency     TEXT NOT NULL,
  target_month TEXT,                       -- nullable 'YYYY-MM' (month precision)
  account_id   TEXT,                       -- optional planning metadata
  category_id  TEXT,                       -- optional planning metadata
  created_at   INTEGER NOT NULL,
  updated_at   INTEGER NOT NULL
);
CREATE TABLE goal_contributions (
  id            TEXT PRIMARY KEY,
  goal_id       TEXT NOT NULL REFERENCES goals(id) ON DELETE CASCADE,
  date          TEXT NOT NULL,             -- canonical 'YYYY-MM-DD'
  amount_cents  INTEGER NOT NULL,          -- SIGNED (withdrawal/reallocation)
  currency      TEXT NOT NULL,
  created_at    INTEGER NOT NULL
);
```

Semantics: **progress is derived, never stored** — no saved/remaining/percent
columns exist. Contributions are goal-allocation metadata (not ledger
transactions); deleting a goal cascades its contributions and never touches
`transactions`. Repository contracts: `GoalRepository` and
`GoalContributionRepository` in `src/store/repositories.ts` (explicit
create/update/upsert/delete semantics, closed-store guards, i64 Money
boundary). Backups carry optional `goals` / `goalContributions` arrays (goals were
additive while the format was still v1; the current format is **v2**, bumped by
Stage 6 import provenance — see below — and no derived progress is ever exported).

### CSV import provenance — shipped (Stage 6, V4, actual)

Stage 6 added CSV import provenance as **schema version 4** (additive migration —
no existing table or column changed, and the legacy V2 `transactions.import_row_id`
column is left untouched). Actual DDL lives in `src/persistence/schema.ts`
(`SCHEMA_V4_ADDITIONS`):

```sql
CREATE TABLE import_batches (
  id                   TEXT PRIMARY KEY,      -- batch identity (undo scope)
  account_id           TEXT NOT NULL REFERENCES accounts(id),
  source_name          TEXT NOT NULL,         -- the CSV file name, display only
  adapter_version      TEXT NOT NULL,         -- the dedupe-key adapter scope, e.g. 'csv-v1'
  imported_at          INTEGER NOT NULL,
  accepted_count       INTEGER NOT NULL CHECK (accepted_count >= 0),
  accepted_total_cents INTEGER NOT NULL,      -- signed minor units, i64-validated
  currency             TEXT NOT NULL
);
CREATE TABLE import_rows (
  batch_id         TEXT NOT NULL REFERENCES import_batches(id) ON DELETE CASCADE,
  transaction_id   TEXT NOT NULL UNIQUE REFERENCES transactions(id) ON DELETE CASCADE,
  source_record    INTEGER NOT NULL CHECK (source_record > 0),
  source_line      INTEGER NOT NULL CHECK (source_line > 0),
  dedupe_key       TEXT NOT NULL UNIQUE,      -- adapter + account + identity
  external_id      TEXT,
  PRIMARY KEY (batch_id, source_record)
);
```

Semantics: a batch is the **undo scope and the dedupe history**. `import_rows` is
simultaneously provenance, ownership, and the unique key consulted on re-import —
the `UNIQUE` constraints, not application-only checks, are what make dedupe
deterministic under a check-then-write race. `transaction_id UNIQUE` proves a
transaction belongs to at most one import. Deleting a batch alone intentionally
does **not** delete ledger rows, so the only destructive path stays the guarded,
atomic `undo`. The pure importer keeps every amount as exact `Money` and the
repository revalidates count, total, currency, kind, sign, status, and ownership
before a single row is written.

**Detach on edit.** An import-owned row must still look like the bank row its
batch counted (same account and currency, income/expense, unsplit, non-zero with a
matching sign), because backup restore and `undo` check exactly that against
`accepted_count` / `accepted_total_cents`. So when an edit changes an imported
transaction's **amount, income/expense kind, account (or currency), or gives it
splits**, `TransactionRepository.update` releases it from its import in the SAME
write as the edit: it deletes the `import_rows` row, decrements the batch's
`accepted_count` by 1 and subtracts the row's ORIGINAL amount (exact bigint minor
units) from `accepted_total_cents`. Every edit path (form save, `editTransaction`,
categorization and receipt commands) goes through `update`, so all are covered.
Edits to category, memo, date or pending/cleared do not detach. A batch whose last
row detaches stays as an empty batch (count 0, total 0) so import history keeps its
record; `undo` then removes just the batch. `undo` removes only the rows still
attached; a detached transaction stays in the ledger. Consequence for re-import:
the detached row's dedupe key is gone, so the same statement row is no longer
recognised as "already imported". If the date and amount are unchanged (for example
after adding splits) the ledger match still flags it as a possible duplicate; if the
amount changed it is offered as a new row. Categorization provenance is untouched.
**Deleting** an import-owned transaction (`delete`, `deleteEntries`) does the same
counter update in the same write, before the row and its `import_rows` entry
cascade away, so the batch always equals the rows it owns (an emptied batch stays at
0/0). `restoreEntries` (undo of a delete) re-inserts the `import_rows` entry and adds
the row's count and amount back, so delete followed by undo-delete round-trips the
batch exactly.

**Batch counters are derived.** `accepted_count` and `accepted_total_cents` always
equal the count and the sum of the amounts of the rows the batch owns in
`import_rows`. Versions before the delete fix could leave them stale, so they are
recomputed rather than trusted: backup restore (`validateBackup`) recomputes each
batch's values from the import rows present in the payload (the per-row ownership
checks all still apply, and a batch with no rows restores at 0/0), and
`createStore` runs `repairImportBatchCounters` once on open, one aggregate
`UPDATE` that touches only batches whose stored values differ (idempotent, no schema
change). `commit` at import time stays strict.

Repository contract: `ImportBatchRepository` in `src/store/import-repository.ts`
(`get` / `list` / `listRows` / `findExistingDedupeKeys` / `commit` / `undo`), reached
as `store.importBatches`. `commit` and `undo` own their SQLite transactions so the
application never composes raw import writes.

Backups emit **format version 2**, which carries `importBatches` / `importRows`;
format v1 remains accepted and restores with empty import provenance, so a
pre-Stage-6 backup still loads. Export rejects nothing on restore by accident: v2
payloads are validated for account/currency agreement, ownership, exact counts and
totals, i64 bounds, and key uniqueness before any destructive write. (Stage 15
bumped the current format to **3** — see below; v1 and v2 still restore.)

### Investment holdings and manual prices — shipped (Stage 15, V7, actual)

Stage 15 added **schema version 7** (additive; no existing table, column or row
changed). Actual DDL lives in `src/persistence/schema.ts` (`SCHEMA_V7_ADDITIONS`):

```sql
CREATE TABLE holdings (
  id              TEXT PRIMARY KEY,
  account_id      TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  name            TEXT NOT NULL,
  symbol          TEXT,                    -- optional, NOT unique
  quantity_scaled INTEGER NOT NULL,        -- quantity × 10^8, integer, ≥ 0
  currency        TEXT NOT NULL            -- = the account currency
);
CREATE TABLE holding_prices (
  holding_id   TEXT NOT NULL REFERENCES holdings(id) ON DELETE CASCADE,
  price_date   TEXT NOT NULL,              -- 'YYYY-MM-DD'
  price_scaled INTEGER NOT NULL,           -- unit price × 10^6, integer, ≥ 0
  currency     TEXT NOT NULL,
  PRIMARY KEY (holding_id, price_date)     -- one manual price per holding per date
);
```

plus CHECKs (`typeof(...) = 'integer'`, non-negative, non-empty text), the index
`idx_holdings_account(account_id, name, id)` and triggers that keep holdings on
investment accounts and stop an account with holdings from changing type or
currency. Repositories `HoldingRepository` / `HoldingPriceRepository`
(`store.holdings` / `store.holdingPrices`) additionally treat an archived
account's holdings as read-only and reject any (quantity, price) pair whose
value would exceed the signed-64-bit minor-unit range. No valuation is ever
stored; holdings value is not part of net worth.

Backups now emit **format version 3**, which requires `holdings`
(`quantity` as a canonical 8-decimal string) and `holdingPrices` (`price` as a
canonical 6-decimal string). Formats 1 and 2 remain accepted and restore with
empty holdings/prices (the restore summary names them); a format 1/2 payload that
carries holdings is rejected rather than silently dropped. Every reference,
account type, currency, key and value bound is validated before the atomic
REPLACE restore writes anything.

### Plan category changes — shipped (V9, actual)

Schema **version 9** (additive; no existing table, column or row changed) adds
the per-category spending changes of Plan scenarios
(`SCHEMA_V9_ADDITIONS` in `src/persistence/schema.ts`):

```sql
CREATE TABLE plan_category_changes (
  scenario_id  TEXT NOT NULL REFERENCES plan_scenarios(id) ON DELETE CASCADE,
  category_id  TEXT NOT NULL REFERENCES categories(id),
  change_cents INTEGER NOT NULL CHECK(typeof(change_cents) = 'integer' AND change_cents <> 0),
  currency     TEXT NOT NULL CHECK(length(currency) = 3),
  PRIMARY KEY (scenario_id, category_id)
);
```

Schema 9 also adds, to `plan_scenarios`, the optional CPF Ordinary Account
columns `cpf_start_cents`, `cpf_contribution_cents` (non-negative integers) and
`cpf_interest_bp` (0–1000), and to `plan_events` the column
`pay_from_cpf_first INTEGER NOT NULL DEFAULT 0 CHECK(pay_from_cpf_first IN (0,1))`.
The three CPF columns are NULL together (no CPF) or all set; SQLite cannot add a
table-level CHECK with `ALTER TABLE`, so "all or none" is enforced by the plan
repository (which rejects a half-set row on read) and the scenario factory.
Existing scenarios migrate with no CPF and existing events with the flag 0.

`change_cents` is a signed monthly amount in today's money (negative = spend
less); one row per scenario and category. `PlanScenarioRepository.save` replaces
the scenario, its events and its category changes in one transaction, and
revalidates through `createPlanScenario` on read. A category cannot be deleted
while a plan changes it (categories are archived, never deleted). Existing
databases migrate with the table empty.

Backups from this stage emit **format version 5**: each `planScenarios[]` entry carries a
required `categoryChanges: [{ categoryId, change: { minorUnits, currency } }]`.
Formats 1–4 remain accepted; a format 4 backup restores with no category
changes, and a format 4 payload that carries `categoryChanges` is rejected.
Format 5 also adds an optional scenario `cpf: { startBalance, monthlyContribution,
interestBp }` and a required boolean `payFromCpfFirst` on every plan event (format 4
backups restore with no CPF and `false`; format 4 payloads carrying either are
rejected). Restore validates that every `categoryId` exists in the backup's categories,
that the currency matches, that there are no duplicates and no zero change,
before anything is written. Restore clears `plan_category_changes` before it
replaces categories, and writes scenarios after categories.

### Repeating bills — shipped (issue #130, V10, actual)

Schema version 10 adds one table (additive; no existing table, column or row
changed). Actual DDL lives in `src/persistence/schema.ts`
(`SCHEMA_V10_ADDITIONS`):

```sql
CREATE TABLE recurring_items (
  id           TEXT PRIMARY KEY,
  account_id   TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  payee        TEXT NOT NULL,             -- becomes the confirmed transaction's memo
  amount_cents INTEGER NOT NULL,          -- money going out: integer minor units, < 0
  currency     TEXT NOT NULL,             -- = the account currency
  category_id  TEXT REFERENCES categories(id),
  frequency    TEXT NOT NULL,             -- weekly | fortnightly | monthly | yearly
  next_date    TEXT NOT NULL,             -- 'YYYY-MM-DD', earliest not yet confirmed or skipped
  day_of_month INTEGER NOT NULL           -- 1-31: monthly/yearly day (month end when shorter)
);
```

plus CHECKs (non-empty text, `typeof(amount_cents) = 'integer'`, the frequency
set, day 1–31). A row is a **schedule, never a ledger fact**: nothing in the
ledger, budget or reports reads it. Confirming a due bill
(`src/app/recurring/commands.ts`) is the only path to the ledger: one SQLite
transaction adds an ordinary cleared expense (with a manual categorization
record when the bill has a category) and moves `next_date` on one step;
skipping moves it on without a ledger write. Both refuse when the stored next
date is no longer the one the person saw, so a bill is never added twice.
`day_of_month` is kept apart from `next_date` so a short month does not pull
later dates back (31 → 30 Apr → 31 May; 29 Feb → 28 Feb → 29 Feb).

Repository: `RecurringItemRepository` in `src/store/recurring-repository.ts`
(`store.recurringItems`: `list` / `get` / `save` (insert or replace) /
`delete`). `save` revalidates through `createRecurringItem` and rejects a bill
whose currency differs from its account's.

Backups emit **format version 6**, which requires `recurringItems` (amount as
exact minor-unit strings). Formats 1–5 remain accepted and restore with no
repeating items (restore is a complete REPLACE); a format 1–5 payload that
carries them is rejected. Each item's account, currency, category, frequency,
dates and day are validated before the restore writes anything. Drive sync
carries them, because it syncs the backup snapshot.

### Money owed — shipped (V12, actual)

Schema version 12 adds one table (additive; no existing table, column or row
changed). Actual DDL lives in `src/persistence/schema.ts`
(`SCHEMA_V12_ADDITIONS`):

```sql
CREATE TABLE owed_items (
  id                     TEXT PRIMARY KEY,
  person                 TEXT NOT NULL,     -- who, 1-80 characters
  direction              TEXT NOT NULL,     -- owed_to_me | i_owe
  amount_cents           INTEGER NOT NULL,  -- integer minor units, > 0
  currency               TEXT NOT NULL,
  note                   TEXT,              -- optional, up to 200 characters
  created_on             TEXT NOT NULL,     -- 'YYYY-MM-DD'
  remind_at              TEXT,              -- 'YYYY-MM-DDTHH:MM', the phone's local time
  settled_on             TEXT,              -- 'YYYY-MM-DD' once settled
  settled_transaction_id TEXT               -- optional link; needs settled_on
);
```

A row is a **note, never a ledger fact**: nothing in the ledger, budget or
reports reads it, and settling only stamps the row (optionally with the id of
the transaction that looked like the money moving). The link has no foreign
key, so deleting that transaction never deletes the note.

Reminders: on Android, `OwedRemindersPlugin` receives the full list of open
reminders still to come after every write, store load and restore, and
`OwedReminders` schedules each with `AlarmManager.setAndAllowWhileIdle`
(inexact, no exact-alarm permission). The list is kept in the app's
SharedPreferences so `OwedReminderReceiver` can schedule it again after a
reboot or an app update (`RECEIVE_BOOT_COMPLETED`, a normal permission with no
prompt). The notification channel is `meridian_money_owed`, private on the lock
screen, and tapping a reminder opens `/owed`. The web version stores and shows
the items but posts no notifications.

Repository: `OwedItemRepository` in `src/store/owed-repository.ts`
(`store.owedItems`: `list` / `get` / `save` / `delete`).

Backups emit **format version 8**, which requires `owedItems` (amount as exact
minor-unit strings). Formats 1–7 remain accepted and restore with no money
owed (restore is a complete REPLACE); a format 1–7 payload that carries them is
rejected, and so is an item whose currency differs from the backup's. Drive sync
carries them, because it syncs the backup snapshot.

## Values & constraints (write strictness)

- Foreign keys **enforced** on; cascade rules explicit in the adapter layer (avoid silent ghost child rows).
- Application-level uniqueness: a transaction `importRowId` + accountId is unique for import-dedupe.
- Dates compare as `YYYY-MM-DD` (sorted lexicographically); a timezone is applied per user in the presentation/import layer, not stored against USD.
- Soft-delete where it matters (categories, accounts) to preserve history in derived net-worth.

## Post-MVP entity additions (note, not designed fully)

- ~~`investment_holdings`, `prices`~~ — shipped in Stage 15 as `holdings` / `holding_prices` (per-holding dated prices, not symbol-keyed; see above).
- `forecast_scenarios` (parameter set), `reports_snapshots` (optional caching), `ai_log` (audit trail: which model, which provider, which rows were touched, consent state). These will be added to this doc in the Stage(s) that introduce them.

## Migration strategy

- SQLite schema versioned, using a migration runner (e.g. `aegir`-style list or Kysely `db.migrate`); MVP ships migration v1. Backward-in-place migrations must **not** alter stored money without a recompute pass.
- Migrations track `PRAGMA user_version`; each migration is backward-compatible where possible; a migration failure must leave the DB openable at the prior version (or restore from backup) — never a half-applied schema.

## Persistence spike (de-risk before the app depends on storage)

> **Status (Stage 1G): COMPLETE — all 12 items validated; recommendation ADOPT
> WITH CONSTRAINTS.** Full evidence in `PERSISTENCE_SPIKE_REPORT.md`. Summary:
> create ✓ · schema ✓ · write accounts/transactions ✓ · real browser reload ✓
> (Playwright, `opfs-sahpool`) · recover records ✓ · query ✓ · export/import ✓ ·
> migration V1→V2 (rollback-safe) ✓ · migration-failure handled safely ✓ ·
> browser behavior documented (Chromium/Firefox/Safari/iOS) ✓.

A small spike, before wiring storage into the app, must prove (DATABASE.md and docs/archive/stages/RISK_REGISTER.md R7–R10):

1. create database · 2. create schema · 3. write accounts · 4. write transactions · 5. reload the browser · 6. recover records · 7. query a realistic transaction history · 8. export data/database · 9. restore data/database · 10. run a schema migration · 11. handle a migration failure safely · 12. test persistence behavior in supported browsers (Chromium, Safari/WebKit, mobile).

**Purpose:** confirm SQLite-WASM + OPFS is the right canonical store (vs IndexedDB) across Safari/private/incognito/mobile, and lock the backup/restore/export/import story. Findings + risks recorded here / in RISK_REGISTER. Documents whether an IndexedDB adapter is a *fallback* or the primary for some browsers.

## Backup / export / import / corruption recovery

- **Backup & export:** a full database export (and structured JSON/CSV export) is a first-class feature and the user's real safety net against storage eviction — storage is not a backup (RISK R8). Backup is MVP-adjacent but the mechanism is designed now.
- **Restore:** import a backup into a fresh profile; validates before replacing.
- **Import:** CSV via the import seam (docs/archive/stages/STAGE1_PLAN.md Phase 10); JSON via export/import. Shipped CSV import order is map → validate → dedupe → preview → atomic commit → undo (Stage 6); the earlier preview-first wording below describes the intended safety property, not a different sequence.
- **Corruption recovery:** `PRAGMA integrity_check` on open; on corruption, surface a clear restore path (backup) and export the readable subset; never silently lose data.

## Compaction & lifecycle (large histories)

- SQLite WAL + periodic **compaction**/`VACUUM`-style maintenance (and IndexedDB equivalent) for long-lived large DBs; OPFS growth handled deliberately.
- Indexing planned for the 100k+ transaction case behind the repository seam (performance boundaries in VISUALIZATION_ARCHITECTURE §6 / RISK R11).

## Repository interface (the seam — what engine tests use)

The production application-facing boundary lives in `src/store` (see
`PRODUCTION_PERSISTENCE_REPORT.md`). In brief:

```ts
// createMemoryStore() / createBrowserStore() → Store
interface Store {
  backend; schemaVersion; name;
  accounts;             // list / get / create / update / upsert / delete
  transactions;         // list(filter) / get / create / update / delete
                        // + createTransfer / updateTransfer / deleteTransfer (atomic)
                        // + saveMany
  budgetAssignments;    // list / get(cat,month) / upsert / delete
  goals;                // list / get / create / update / upsert / delete (delete cascades contributions)
  goalContributions;    // list(goalId?) / get / create / update / upsert / delete
  importBatches;        // get / list / listRows / findExistingDedupeKeys / commit / undo (atomic)
  holdings;             // Stage 15: list(accountId?) / get / create / update / delete (cascades prices)
  holdingPrices;        // Stage 15: list(holdingId?) / get / upsert (same-date replace) / delete
  recurringItems;       // issue #130: list / get / save / delete (schedules, never ledger facts)
  transaction(fn);      // atomic batch for imports & multi-writes; fn(tx) must write
                        // through tx (repositories bound to the transaction).
                        // Independent calls wait for it and never join it
                        // (1.0.0-rc.1 finding B2, src/persistence/transaction-ownership.ts)
  integrity(); status(); requestPersistentStorage();
  close();              // release connection / terminate worker
}
```

`createMemoryStore()` (real SQLite in memory) backs tests; `createBrowserStore()`
(OPFS worker) runs the browser. The two share one `SqliteConnection` seam and
one Store implementation → this is a **real seam**.