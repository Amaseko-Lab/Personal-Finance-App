/**
 * Provisional SQLite schema for the persistence spike.
 *
 * Covers exactly the current domain model — accounts, transactions (incl.
 * transfer legs and splits), and budget assignments — plus the indexes the
 * spike's queries actually use. Nothing speculative (no investments, goals,
 * AI, sync, devices) is modelled, per the spike brief §6.
 *
 * Schema versioning uses `PRAGMA user_version` (see migrations.ts). This file
 * holds the DDL; migrations.ts decides which statements run for a given
 * version transition.
 */

/** Version 1 — initial schema (current domain model). */
export const SCHEMA_V1 = `
-- Accounts ---------------------------------------------------------------
CREATE TABLE IF NOT EXISTS accounts (
  id       TEXT PRIMARY KEY,
  name     TEXT NOT NULL,
  type     TEXT NOT NULL CHECK (type IN ('checking','savings','credit','cash','investment','liability')),
  currency TEXT NOT NULL
);

-- Transactions (the ledger fact table; a transfer is two linked legs) -----
CREATE TABLE IF NOT EXISTS transactions (
  id           TEXT PRIMARY KEY,
  account_id   TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  date         TEXT NOT NULL,             -- canonical 'YYYY-MM-DD'
  amount_cents INTEGER NOT NULL,          -- signed minor units, validated to i64 at the boundary
  currency     TEXT NOT NULL,
  status       TEXT NOT NULL DEFAULT 'cleared' CHECK (status IN ('pending','cleared')),
  kind         TEXT NOT NULL CHECK (kind IN ('income','expense','transfer','openingBalance')),
  category_id  TEXT,                      -- un-split category (NULL for split/transfer/opening)
  transfer_id  TEXT,                      -- links the two legs of a transfer
  memo         TEXT
);
CREATE INDEX IF NOT EXISTS idx_tx_account  ON transactions(account_id);
CREATE INDEX IF NOT EXISTS idx_tx_date     ON transactions(date);
CREATE INDEX IF NOT EXISTS idx_tx_transfer ON transactions(transfer_id);

-- Transaction splits (children classify a split parent's amount) -----------
CREATE TABLE IF NOT EXISTS transaction_splits (
  transaction_id TEXT NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
  idx            INTEGER NOT NULL,
  category_id    TEXT NOT NULL,
  amount_cents   INTEGER NOT NULL,        -- signed minor units
  PRIMARY KEY (transaction_id, idx)
);
CREATE INDEX IF NOT EXISTS idx_split_txn ON transaction_splits(transaction_id);

-- Budget assignments (one authoritative allocation per category & month) ----
CREATE TABLE IF NOT EXISTS budget_assignments (
  category_id    TEXT NOT NULL,
  month          TEXT NOT NULL,           -- 'YYYY-MM'
  assigned_cents INTEGER NOT NULL,        -- non-negative minor units
  currency       TEXT NOT NULL,
  rollover       TEXT NOT NULL CHECK (rollover IN ('none','surplus_only','full')),
  PRIMARY KEY (category_id, month)
);
CREATE INDEX IF NOT EXISTS idx_budget_month ON budget_assignments(month);
`;

/**
 * Version 2 — one harmless, additive schema change. Adds an optional
 * provenance marker column to transactions (an import/dedupe/audit hint), per
 * the spike brief §12. Migrating V1 → V2 must run exactly once and leave V1
 * data intact.
 */
export const SCHEMA_V2_ADDITIONS = `
ALTER TABLE transactions ADD COLUMN import_row_id TEXT;
`;

/**
 * Version 3 — savings goals (Stage 3). Two new tables: authoritative goal
 * records and their authoritative contribution records. Entirely additive; no
 * existing table or column changes.
 *
 * - `goals.target_cents` is non-negative (validated in the domain too).
 * - `goals.target_month` is nullable `YYYY-MM` (month precision — see
 *   FINANCIAL_ENGINE.md goals section); derived progress is never stored.
 * - `goal_contributions.amount_cents` is **signed** (withdrawals/
 *   reallocation are legitimate goal allocation semantics).
 * - Deleting a goal cascades its contributions (planning metadata, not ledger
 *   facts — real transactions are untouched).
 */
export const SCHEMA_V3_ADDITIONS = `
CREATE TABLE IF NOT EXISTS goals (
  id           TEXT PRIMARY KEY,
  name         TEXT NOT NULL,
  target_cents INTEGER NOT NULL,          -- non-negative minor units, validated to i64
  currency     TEXT NOT NULL,
  target_month TEXT,                       -- nullable 'YYYY-MM' (no deadline → by-save)
  account_id   TEXT,                       -- optional planning metadata
  category_id  TEXT,                       -- optional planning metadata
  created_at   INTEGER NOT NULL,
  updated_at   INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_goals_month ON goals(target_month);

CREATE TABLE IF NOT EXISTS goal_contributions (
  id            TEXT PRIMARY KEY,
  goal_id       TEXT NOT NULL REFERENCES goals(id) ON DELETE CASCADE,
  date          TEXT NOT NULL,             -- canonical 'YYYY-MM-DD'
  amount_cents  INTEGER NOT NULL,          -- signed minor units
  currency      TEXT NOT NULL,
  created_at    INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_goal_contrib_goal ON goal_contributions(goal_id);
`;

export const SCHEMA_V4_ADDITIONS = `
CREATE TABLE import_batches (
  id                   TEXT PRIMARY KEY CHECK(length(id) > 0),
  account_id           TEXT NOT NULL REFERENCES accounts(id),
  source_name          TEXT NOT NULL CHECK(length(source_name) > 0),
  adapter_version      TEXT NOT NULL CHECK(length(adapter_version) > 0),
  imported_at          INTEGER NOT NULL,
  accepted_count       INTEGER NOT NULL CHECK(accepted_count >= 0),
  accepted_total_cents INTEGER NOT NULL,
  currency             TEXT NOT NULL CHECK(length(currency) > 0)
);
CREATE INDEX idx_import_batches_account
  ON import_batches(account_id, imported_at);

CREATE TABLE import_rows (
  batch_id       TEXT NOT NULL REFERENCES import_batches(id) ON DELETE CASCADE,
  transaction_id TEXT NOT NULL UNIQUE REFERENCES transactions(id) ON DELETE CASCADE,
  source_record  INTEGER NOT NULL CHECK(source_record > 0),
  source_line    INTEGER NOT NULL CHECK(source_line > 0),
  dedupe_key     TEXT NOT NULL UNIQUE CHECK(length(dedupe_key) > 0),
  external_id    TEXT,
  PRIMARY KEY(batch_id, source_record)
);
CREATE INDEX idx_import_rows_batch
  ON import_rows(batch_id, source_record);
`;

/**
 * Version 5 — categories, categorization rules and categorization provenance
 * (Stage 7). Three new tables, entirely additive; no existing table/column
 * changes.
 *
 * - `categories` — authoritative ledger categories. Soft-archive lifecycle:
 *   there is **no delete path** anywhere in the app for a referenced category
 *   (transactions, splits, rules, budget assignments and provenance all hold
 *   a category id). `archived` is an explicit boolean, never a magic name.
 * - `categorization_rules` — deterministic payee-pattern rules. The literal
 *   pattern is matched case-insensitively against the transaction memo;
 *   evaluation order is `order` ascending with `id` as the total-order
 *   tie-break. `disabled_at`/`updated_at` are wall-clock bookkeeping only —
 *   never used for ordering or matching.
 * - `categorization_provenance` — ONE current provenance row per transaction
 *   (PRIMARY KEY transaction_id = upsert semantics): how the category was
 *   decided, and the `previous_*` snapshot of the decision it replaced.
 *   Deterministic rule reapplication overwrites in place instead of
 *   appending. This is independent of Stage 6 CSV import provenance
 *   (`import_batches` / `import_rows` / `import_row_id`), which is untouched.
 */
export const SCHEMA_V5_ADDITIONS = `
CREATE TABLE categories (
  id       TEXT PRIMARY KEY CHECK(length(id) > 0),
  name     TEXT NOT NULL CHECK(length(name) > 0),
  archived INTEGER NOT NULL DEFAULT 0 CHECK(archived IN (0, 1))
);

CREATE TABLE categorization_rules (
  id            TEXT PRIMARY KEY CHECK(length(id) > 0),
  payee_pattern TEXT NOT NULL CHECK(length(payee_pattern) > 0),
  category_id   TEXT NOT NULL REFERENCES categories(id),
  enabled       INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0, 1)),
  order_num     INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL
);
CREATE INDEX idx_categorization_rules_order
  ON categorization_rules(order_num, id);

CREATE TABLE categorization_provenance (
  transaction_id TEXT PRIMARY KEY REFERENCES transactions(id) ON DELETE CASCADE,
  category_id    TEXT NOT NULL REFERENCES categories(id),
  origin         TEXT NOT NULL CHECK(origin IN ('manual','rule')),
  rule_id        TEXT,
  previous_category_id TEXT,
  previous_origin      TEXT CHECK(previous_origin IN ('manual','rule')),
  previous_rule_id     TEXT,
  recorded_at    INTEGER NOT NULL,
  CHECK (
    (origin = 'rule' AND rule_id IS NOT NULL) OR (origin = 'manual' AND rule_id IS NULL)
  ),
  CHECK (
    (previous_category_id IS NULL AND previous_origin IS NULL AND previous_rule_id IS NULL) OR
    (previous_category_id IS NOT NULL AND previous_origin IS NOT NULL AND
      ((previous_origin = 'rule' AND previous_rule_id IS NOT NULL) OR (previous_origin = 'manual' AND previous_rule_id IS NULL)))
  )
);
CREATE INDEX idx_categorization_provenance_category
  ON categorization_provenance(category_id);
`;

/** Version 6 — account archive state (Stage 7). */
export const SCHEMA_V6_ADDITIONS = `
ALTER TABLE accounts ADD COLUMN archived INTEGER NOT NULL DEFAULT 0 CHECK(archived IN (0, 1));
`;

/**
 * Version 7 — manual investment holdings and dated manual price observations
 * (Stage 15). Entirely additive; no existing table, column or row changes.
 *
 * - `holdings` — authoritative user-entered positions. `quantity_scaled` is the
 *   exact quantity × 10^8 as a signed-64-bit INTEGER (never REAL), non-negative.
 *   `symbol` is optional and deliberately NOT unique. A holding belongs to one
 *   investment account; deleting the account cascades its holdings.
 * - `holding_prices` — dated manual price observations, one per holding per
 *   date (`PRIMARY KEY (holding_id, price_date)`). `price_scaled` is the exact
 *   unit price × 10^6, non-negative. Deleting a holding cascades its prices.
 * - Triggers keep holdings on investment accounts only and stop an account with
 *   holdings from changing to another type or currency (backstops for the Store
 *   checks).
 *
 * Valuation is always derived (never stored), and holdings value is not part
 * of net worth (Stage 15 decision B).
 */
export const SCHEMA_V7_ADDITIONS = `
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

CREATE TRIGGER trg_holdings_investment_insert BEFORE INSERT ON holdings
  WHEN (SELECT type FROM accounts WHERE id = NEW.account_id) IS NOT 'investment'
  BEGIN SELECT RAISE(ABORT, 'holdings require an investment account'); END;

CREATE TRIGGER trg_holdings_investment_update BEFORE UPDATE OF account_id ON holdings
  WHEN (SELECT type FROM accounts WHERE id = NEW.account_id) IS NOT 'investment'
  BEGIN SELECT RAISE(ABORT, 'holdings require an investment account'); END;

CREATE TRIGGER trg_accounts_keep_investment BEFORE UPDATE OF type ON accounts
  WHEN NEW.type <> 'investment' AND EXISTS (SELECT 1 FROM holdings WHERE account_id = NEW.id)
  BEGIN SELECT RAISE(ABORT, 'account has holdings and must remain an investment account'); END;

CREATE TRIGGER trg_accounts_keep_currency BEFORE UPDATE OF currency ON accounts
  WHEN NEW.currency <> OLD.currency AND EXISTS (SELECT 1 FROM holdings WHERE account_id = NEW.id)
  BEGIN SELECT RAISE(ABORT, 'account has holdings; its currency cannot change'); END;
`;

/**
 * Version 8 — roadmap Stages 15 and 16. Entirely additive.
 *
 * - `holdings.cost_basis_cents` — optional, user-entered total cost of the
 *   current position (non-negative integer minor units, never REAL).
 * - `holdings.asset_class` — optional broad class for allocation views.
 * - `plan_scenarios` / `plan_events` — long-term planning assumptions. They are
 *   assumptions, never ledger facts: nothing in the ledger, budget or goals
 *   references them. Deleting a scenario cascades its events.
 */
export const SCHEMA_V8_ADDITIONS = `
ALTER TABLE holdings ADD COLUMN cost_basis_cents INTEGER
  CHECK(cost_basis_cents IS NULL OR (typeof(cost_basis_cents) = 'integer' AND cost_basis_cents >= 0));
ALTER TABLE holdings ADD COLUMN asset_class TEXT
  CHECK(asset_class IS NULL OR asset_class IN ('stocks','bonds','cash','real-estate','crypto','other'));

CREATE TABLE plan_scenarios (
  id                      TEXT PRIMARY KEY CHECK(length(id) > 0),
  name                    TEXT NOT NULL CHECK(length(name) > 0),
  currency                TEXT NOT NULL CHECK(length(currency) = 3),
  horizon_years           INTEGER NOT NULL CHECK(horizon_years BETWEEN 1 AND 60),
  expected_return_bp      INTEGER NOT NULL CHECK(expected_return_bp BETWEEN -5000 AND 5000),
  return_band_bp          INTEGER NOT NULL CHECK(return_band_bp BETWEEN 0 AND 2000),
  cash_return_bp          INTEGER NOT NULL CHECK(cash_return_bp BETWEEN -5000 AND 5000),
  inflation_bp            INTEGER NOT NULL CHECK(inflation_bp BETWEEN -2000 AND 5000),
  income_growth_bp        INTEGER NOT NULL CHECK(income_growth_bp BETWEEN -5000 AND 5000),
  monthly_income_cents    INTEGER CHECK(monthly_income_cents IS NULL OR monthly_income_cents >= 0),
  spending_basis          TEXT NOT NULL CHECK(spending_basis IN ('trailing','budget','manual')),
  monthly_spending_cents  INTEGER CHECK(monthly_spending_cents IS NULL OR monthly_spending_cents >= 0),
  invest_surplus_bp       INTEGER NOT NULL CHECK(invest_surplus_bp BETWEEN 0 AND 10000),
  fund_goals              INTEGER NOT NULL CHECK(fund_goals IN (0, 1)),
  pay_debt_first          INTEGER NOT NULL CHECK(pay_debt_first IN (0, 1)),
  retirement_month        TEXT CHECK(retirement_month IS NULL OR length(retirement_month) = 7),
  retirement_income_cents INTEGER NOT NULL CHECK(retirement_income_cents >= 0),
  withdrawal_rate_bp      INTEGER NOT NULL CHECK(withdrawal_rate_bp BETWEEN 100 AND 1000),
  sort_order              INTEGER NOT NULL,
  CHECK ((spending_basis = 'manual') = (monthly_spending_cents IS NOT NULL))
);

CREATE TABLE plan_events (
  id           TEXT PRIMARY KEY CHECK(length(id) > 0),
  scenario_id  TEXT NOT NULL REFERENCES plan_scenarios(id) ON DELETE CASCADE,
  label        TEXT NOT NULL CHECK(length(label) > 0),
  month        TEXT NOT NULL CHECK(length(month) = 7),
  amount_cents INTEGER NOT NULL CHECK(amount_cents <> 0),
  currency     TEXT NOT NULL CHECK(length(currency) = 3),
  recurrence   TEXT NOT NULL CHECK(recurrence IN ('once','monthly','yearly')),
  end_month    TEXT CHECK(end_month IS NULL OR length(end_month) = 7)
);
CREATE INDEX idx_plan_events_scenario ON plan_events(scenario_id, month, id);
`;

/**
 * Version 9 — per-category spending changes in Plan scenarios. Entirely
 * additive: existing tables and rows are untouched.
 *
 * - `plan_category_changes` — one signed monthly change (integer minor units,
 *   never zero, in today's money) to a category's spending inside a scenario.
 *   At most one row per scenario and category. They are assumptions, never
 *   ledger facts. Deleting a scenario cascades its changes; a category that has
 *   a change cannot be deleted (categories are archived, never deleted).
 * - `plan_scenarios.cpf_*` — an optional CPF Ordinary Account (balance now,
 *   monthly contribution, annual interest in basis points). The three columns
 *   are NULL together (no CPF) or all set. SQLite cannot add a table-level
 *   CHECK with ALTER TABLE, so "all or none" is enforced by the plan
 *   repository and the scenario factory; each column carries its own range
 *   CHECK. Existing scenarios get NULL (no CPF).
 * - `plan_events.pay_from_cpf_first` — 0/1, default 0 (existing events); the
 *   factory only allows 1 on money-out events.
 */
export const SCHEMA_V9_ADDITIONS = `
ALTER TABLE plan_scenarios ADD COLUMN cpf_start_cents INTEGER
  CHECK(cpf_start_cents IS NULL OR (typeof(cpf_start_cents) = 'integer' AND cpf_start_cents >= 0));
ALTER TABLE plan_scenarios ADD COLUMN cpf_contribution_cents INTEGER
  CHECK(cpf_contribution_cents IS NULL OR (typeof(cpf_contribution_cents) = 'integer' AND cpf_contribution_cents >= 0));
ALTER TABLE plan_scenarios ADD COLUMN cpf_interest_bp INTEGER
  CHECK(cpf_interest_bp IS NULL OR cpf_interest_bp BETWEEN 0 AND 1000);
ALTER TABLE plan_events ADD COLUMN pay_from_cpf_first INTEGER NOT NULL DEFAULT 0
  CHECK(pay_from_cpf_first IN (0, 1));

CREATE TABLE plan_category_changes (
  scenario_id  TEXT NOT NULL REFERENCES plan_scenarios(id) ON DELETE CASCADE,
  category_id  TEXT NOT NULL REFERENCES categories(id),
  change_cents INTEGER NOT NULL CHECK(typeof(change_cents) = 'integer' AND change_cents <> 0),
  currency     TEXT NOT NULL CHECK(length(currency) = 3),
  PRIMARY KEY (scenario_id, category_id)
);
`;

/**
 * Version 10 — repeating bills (issue 130). Entirely additive.
 *
 * `recurring_items` holds schedules, never ledger facts: a row only says when
 * a bill is next due. `amount_cents` is money going out (negative integer
 * minor units); `day_of_month` is the day monthly and yearly items fall on
 * (the month's last day when shorter). Deleting an account removes its
 * repeating items; a category with repeating items cannot be deleted.
 */
export const SCHEMA_V10_ADDITIONS = `
CREATE TABLE recurring_items (
  id           TEXT PRIMARY KEY CHECK(length(id) > 0),
  account_id   TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  payee        TEXT NOT NULL CHECK(length(payee) > 0),
  amount_cents INTEGER NOT NULL CHECK(typeof(amount_cents) = 'integer' AND amount_cents < 0),
  currency     TEXT NOT NULL CHECK(length(currency) = 3),
  category_id  TEXT REFERENCES categories(id),
  frequency    TEXT NOT NULL CHECK(frequency IN ('weekly','fortnightly','monthly','yearly')),
  next_date    TEXT NOT NULL CHECK(length(next_date) = 10),
  day_of_month INTEGER NOT NULL CHECK(day_of_month BETWEEN 1 AND 31)
);
`;

/**
 * V11: a transaction's own note and receipt photo (Meridian board: Add details,
 * Edit transaction). Additive. Kept apart from the ledger row on purpose: every
 * existing write of a transaction leaves this table alone, so no edit path that
 * does not know about notes or photos can wipe one. A row goes when its
 * transaction goes (FK cascade).
 */
export const SCHEMA_V11_ADDITIONS = `
CREATE TABLE transaction_attachments (
  transaction_id TEXT PRIMARY KEY REFERENCES transactions(id) ON DELETE CASCADE,
  note           TEXT CHECK(note IS NULL OR (length(note) BETWEEN 1 AND 500)),
  receipt_mime   TEXT CHECK(receipt_mime IS NULL OR receipt_mime IN ('image/jpeg','image/png','image/webp')),
  receipt_data   BLOB CHECK(receipt_data IS NULL OR (typeof(receipt_data) = 'blob' AND length(receipt_data) BETWEEN 1 AND 1048576)),
  CHECK((receipt_mime IS NULL) = (receipt_data IS NULL)),
  CHECK(note IS NOT NULL OR receipt_data IS NOT NULL)
);
`;

/**
 * V12: money owed (who owes the person, and whom they owe), with an optional
 * reminder. Additive. Rows are notes, never ledger facts: nothing here changes a
 * balance. `settled_transaction_id` names the transaction the person linked when
 * marking an item settled; it is deliberately not a foreign key, so no ledger
 * write (an edit that rewrites a transaction row, a restore) can be blocked by or
 * cascade into an owed item. A link to a transaction that no longer exists reads
 * as "settled" with no link.
 */
export const SCHEMA_V12_ADDITIONS = `
CREATE TABLE owed_items (
  id                     TEXT PRIMARY KEY CHECK(length(id) > 0),
  person                 TEXT NOT NULL CHECK(length(person) BETWEEN 1 AND 80),
  direction              TEXT NOT NULL CHECK(direction IN ('owed_to_me','i_owe')),
  amount_cents           INTEGER NOT NULL CHECK(typeof(amount_cents) = 'integer' AND amount_cents > 0),
  currency               TEXT NOT NULL CHECK(length(currency) = 3),
  note                   TEXT CHECK(note IS NULL OR length(note) BETWEEN 1 AND 200),
  created_on             TEXT NOT NULL CHECK(length(created_on) = 10),
  remind_at              TEXT CHECK(remind_at IS NULL OR length(remind_at) = 16),
  settled_on             TEXT CHECK(settled_on IS NULL OR length(settled_on) = 10),
  settled_transaction_id TEXT CHECK(settled_transaction_id IS NULL OR (length(settled_transaction_id) > 0 AND settled_on IS NOT NULL))
);
`;
