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
