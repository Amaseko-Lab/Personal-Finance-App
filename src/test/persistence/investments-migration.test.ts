import { describe, it, expect } from 'vitest';
import { openNodeConnection } from '../../persistence/node/open-node';
import { runMigrations, SCHEMA_VERSION } from '../../persistence/migrations';
import {
  SCHEMA_V1,
  SCHEMA_V2_ADDITIONS,
  SCHEMA_V3_ADDITIONS,
  SCHEMA_V4_ADDITIONS,
  SCHEMA_V5_ADDITIONS,
  SCHEMA_V6_ADDITIONS,
} from '../../persistence/schema';
import { MigrationError } from '../../persistence/errors';
import type { SqliteConnection, SqlRow } from '../../persistence/connection';
import { createStore } from '../../store';

/**
 * Stage 15 — schema v6 (the Stage 14 schema) → v7 (holdings + dated prices).
 * The migration is additive: every existing fact must survive byte-for-byte,
 * the new tables start empty, and every new constraint is live afterwards.
 */

const FACT_TABLES = [
  'accounts',
  'transactions',
  'transaction_splits',
  'budget_assignments',
  'goals',
  'goal_contributions',
  'import_batches',
  'import_rows',
  'categories',
  'categorization_rules',
  'categorization_provenance',
] as const;

async function buildV6Db(): Promise<SqliteConnection> {
  const conn = await openNodeConnection();
  await conn.exec('PRAGMA foreign_keys = ON');
  for (const sql of [SCHEMA_V1, SCHEMA_V2_ADDITIONS, SCHEMA_V3_ADDITIONS, SCHEMA_V4_ADDITIONS, SCHEMA_V5_ADDITIONS, SCHEMA_V6_ADDITIONS]) {
    await conn.exec(sql);
  }
  await conn.setUserVersion(6);
  return conn;
}

/** A Stage 14-shaped dataset touching every fact table, including an investment account. */
async function seedStage14Facts(conn: SqliteConnection): Promise<void> {
  const run = (sql: string, params: unknown[]): Promise<void> => conn.run(sql, params as never);
  await run('INSERT INTO accounts (id, name, type, currency, archived) VALUES (?, ?, ?, ?, ?)', ['chk', 'Checking', 'checking', 'USD', 0]);
  await run('INSERT INTO accounts (id, name, type, currency, archived) VALUES (?, ?, ?, ?, ?)', ['inv', 'Brokerage', 'investment', 'USD', 0]);
  await run('INSERT INTO accounts (id, name, type, currency, archived) VALUES (?, ?, ?, ?, ?)', ['old', 'Old IRA', 'investment', 'USD', 1]);
  await run('INSERT INTO categories (id, name, archived) VALUES (?, ?, ?)', ['groceries', 'Groceries', 0]);
  const tx = 'INSERT INTO transactions (id, account_id, date, amount_cents, currency, status, kind, category_id, transfer_id, memo, import_row_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)';
  await run(tx, ['open', 'chk', '2026-01-01', 500000n, 'USD', 'cleared', 'openingBalance', null, null, 'Opening', null]);
  await run(tx, ['t-out', 'chk', '2026-02-01', -100000n, 'USD', 'cleared', 'transfer', null, 'tr1', 'To brokerage', null]);
  await run(tx, ['t-in', 'inv', '2026-02-01', 100000n, 'USD', 'cleared', 'transfer', null, 'tr1', 'From checking', null]);
  await run(tx, ['split', 'chk', '2026-02-03', -9223372036854775807n, 'USD', 'pending', 'expense', null, null, 'Huge split', null]);
  await run('INSERT INTO transaction_splits (transaction_id, idx, category_id, amount_cents) VALUES (?, ?, ?, ?)', ['split', 0, 'groceries', -9223372036854775807n]);
  await run(tx, ['imp', 'chk', '2026-02-04', -1234n, 'USD', 'cleared', 'expense', null, null, 'Imported', 'row-1']);
  await run('INSERT INTO budget_assignments (category_id, month, assigned_cents, currency, rollover) VALUES (?, ?, ?, ?, ?)', ['groceries', '2026-02', 40000n, 'USD', 'full']);
  await run('INSERT INTO goals (id, name, target_cents, currency, target_month, account_id, category_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', ['g1', 'Trip', 300000n, 'USD', '2026-12', 'chk', null, 1, 2]);
  await run('INSERT INTO goal_contributions (id, goal_id, date, amount_cents, currency, created_at) VALUES (?, ?, ?, ?, ?, ?)', ['c1', 'g1', '2026-02-05', -2500n, 'USD', 3]);
  await run('INSERT INTO import_batches VALUES (?, ?, ?, ?, ?, ?, ?, ?)', ['b1', 'chk', 'bank.csv', 'v1', 10, 1, -1234n, 'USD']);
  await run('INSERT INTO import_rows VALUES (?, ?, ?, ?, ?, ?)', ['b1', 'imp', 1, 2, 'k1', null]);
  await run('INSERT INTO categorization_rules (id, payee_pattern, category_id, enabled, order_num, updated_at) VALUES (?, ?, ?, ?, ?, ?)', ['r1', 'shop', 'groceries', 1, 0, 4]);
  await run('INSERT INTO categorization_provenance (transaction_id, category_id, origin, rule_id, recorded_at) VALUES (?, ?, ?, ?, ?)', ['imp', 'groceries', 'rule', 'r1', 5]);
}

async function dump(conn: SqliteConnection): Promise<Record<string, SqlRow[]>> {
  const out: Record<string, SqlRow[]> = {};
  for (const table of FACT_TABLES) {
    out[table] = await conn.all(`SELECT * FROM ${table} ORDER BY rowid`);
  }
  return out;
}

async function names(conn: SqliteConnection, type: string, like: string): Promise<string[]> {
  const rows = await conn.all(`SELECT name FROM sqlite_master WHERE type = ? AND name LIKE ? ORDER BY name`, [type, like]);
  return rows.map((row) => String(row.name));
}

describe('schema v6 → v7 (Stage 15 investments)', () => {
  // Later stages added the additive v8, v9 (plan category changes), v10
  // (repeating bills) v11 (transaction notes and receipt photos) and v12 (money owed); the chain
  // from a v6 database now ends at 12 (the v7 assertions below are unchanged).
  it('SCHEMA_VERSION is 12 (v7 plus the additive v8, v9, v10, v11 and v12)', () => {
    expect(SCHEMA_VERSION).toBe(12);
  });

  it('upgrades a Stage 14 database, preserving every existing fact exactly and leaving new tables empty', async () => {
    const conn = await buildV6Db();
    await seedStage14Facts(conn);
    const before = await dump(conn);

    expect(await runMigrations(conn)).toBe(12);
    expect(await conn.userVersion()).toBe(12);

    expect(await dump(conn)).toEqual(before);
    // Exact i64 extreme still round-trips as bigint.
    expect((await conn.get('SELECT amount_cents FROM transactions WHERE id = ?', ['split']))?.amount_cents).toBe(-9223372036854775807n);
    expect(await conn.all('SELECT * FROM holdings')).toEqual([]);
    expect(await conn.all('SELECT * FROM holding_prices')).toEqual([]);
    expect(await conn.integrityCheck()).toContain('ok');
    expect(await conn.all('PRAGMA foreign_key_check')).toEqual([]);
    await conn.close();
  });

  it('creates the tables, keys, index and triggers', async () => {
    const conn = await buildV6Db();
    await runMigrations(conn);
    expect(await names(conn, 'table', 'holding%')).toEqual(['holding_prices', 'holdings']);
    expect(await names(conn, 'index', 'idx_holdings%')).toEqual(['idx_holdings_account']);
    expect(await names(conn, 'trigger', 'trg_%')).toEqual([
      'trg_accounts_keep_currency',
      'trg_accounts_keep_investment',
      'trg_holdings_investment_insert',
      'trg_holdings_investment_update',
    ]);
    expect(await conn.all('PRAGMA foreign_key_list(holdings)')).toEqual([
      expect.objectContaining({ table: 'accounts', from: 'account_id', to: 'id', on_delete: 'CASCADE' }),
    ]);
    expect(await conn.all('PRAGMA foreign_key_list(holding_prices)')).toEqual([
      expect.objectContaining({ table: 'holdings', from: 'holding_id', to: 'id', on_delete: 'CASCADE' }),
    ]);
    const pk = (await conn.all('PRAGMA table_info(holding_prices)')).filter((c) => Number(c.pk) > 0).map((c) => String(c.name));
    expect(pk).toEqual(['holding_id', 'price_date']);
    await conn.close();
  });

  it('enforces the new constraints after upgrade', async () => {
    const conn = await buildV6Db();
    await seedStage14Facts(conn);
    await runMigrations(conn);
    const insertHolding = (id: string, account: string, qty: unknown): Promise<void> =>
      conn.run('INSERT INTO holdings (id, account_id, name, symbol, quantity_scaled, currency) VALUES (?, ?, ?, ?, ?, ?)', [id, account, 'Fund', null, qty as bigint, 'USD']);

    await insertHolding('h1', 'inv', 150000000n);
    await expect(insertHolding('h-neg', 'inv', -1n)).rejects.toThrow();
    await expect(insertHolding('h-real', 'inv', 1.5)).rejects.toThrow();
    await expect(insertHolding('h-chk', 'chk', 1n)).rejects.toThrow(/investment account/);
    await expect(insertHolding('h-ghost', 'ghost', 1n)).rejects.toThrow();
    await expect(conn.run("INSERT INTO holdings (id, account_id, name, quantity_scaled, currency) VALUES ('h-e', 'inv', '', 1, 'USD')")).rejects.toThrow();
    await expect(conn.run("INSERT INTO holdings (id, account_id, name, symbol, quantity_scaled, currency) VALUES ('h-s', 'inv', 'x', '', 1, 'USD')")).rejects.toThrow();

    const insertPrice = (holding: string, date: string, price: unknown): Promise<void> =>
      conn.run('INSERT INTO holding_prices (holding_id, price_date, price_scaled, currency) VALUES (?, ?, ?, ?)', [holding, date, price as bigint, 'USD']);
    await insertPrice('h1', '2026-09-01', 412300000n);
    await expect(insertPrice('h1', '2026-09-01', 1n)).rejects.toThrow(); // one per holding per date
    await expect(insertPrice('h1', '2026-09-02', -1n)).rejects.toThrow();
    await expect(insertPrice('h1', '2026-09-03', 0.5)).rejects.toThrow();
    await expect(insertPrice('ghost', '2026-09-01', 1n)).rejects.toThrow();

    // An account with holdings cannot change type; moving a holding to a non-investment account is blocked.
    await expect(conn.run("UPDATE accounts SET type = 'checking' WHERE id = 'inv'")).rejects.toThrow(/must remain an investment account/);
    await expect(conn.run("UPDATE holdings SET account_id = 'chk' WHERE id = 'h1'")).rejects.toThrow(/investment account/);
    await expect(conn.run("UPDATE accounts SET currency = 'EUR' WHERE id = 'inv'")).rejects.toThrow(/currency cannot change/);
    await conn.run("UPDATE accounts SET currency = 'USD', name = 'Brokerage' WHERE id = 'inv'"); // same currency is not a change
    // Accounts without holdings keep changing freely (existing behaviour preserved).
    await conn.run("UPDATE accounts SET type = 'savings' WHERE id = 'chk'");
    await conn.run("UPDATE accounts SET currency = 'EUR' WHERE id = 'chk'");

    // Cascades: holding → prices; account → holdings → prices.
    await conn.run('DELETE FROM holdings WHERE id = ?', ['h1']);
    expect(await conn.all('SELECT * FROM holding_prices')).toEqual([]);
    await insertHolding('h2', 'old', 1n);
    await insertPrice('h2', '2026-09-01', 1n);
    await conn.run('DELETE FROM accounts WHERE id = ?', ['old']);
    expect(await conn.all('SELECT * FROM holdings')).toEqual([]);
    expect(await conn.all('SELECT * FROM holding_prices')).toEqual([]);
    await conn.close();
  });

  it('a failed v7 migration rolls back to v6 with no partial schema and data intact', async () => {
    const conn = await buildV6Db();
    await seedStage14Facts(conn);
    const before = await dump(conn);
    // A pre-existing object named like a v7 index makes the migration fail midway,
    // after the tables would have been created.
    await conn.exec('CREATE TABLE idx_holdings_account (collision TEXT)');

    await expect(runMigrations(conn)).rejects.toBeInstanceOf(MigrationError);
    expect(await conn.userVersion()).toBe(6);
    expect(await names(conn, 'table', 'holding%')).toEqual([]);
    expect(await names(conn, 'trigger', 'trg_%')).toEqual([]);
    expect(await dump(conn)).toEqual(before);
    // Still an openable, writable v6 database.
    await conn.run("UPDATE accounts SET name = 'Checking 2' WHERE id = 'chk'");
    await conn.close();
  });

  it('re-running migrations on a v7 database is a no-op, and a Store opens on it', async () => {
    const conn = await buildV6Db();
    await seedStage14Facts(conn);
    await runMigrations(conn);
    await conn.run('INSERT INTO holdings (id, account_id, name, symbol, quantity_scaled, currency) VALUES (?, ?, ?, ?, ?, ?)', ['h1', 'inv', 'Fund', 'VTI', 150000000n, 'USD']);
    expect(await runMigrations(conn)).toBe(12);
    const store = await createStore({ connection: conn });
    expect(store.schemaVersion).toBe(12);
    expect((await store.accounts.list()).map((a) => a.id)).toEqual(['inv', 'chk', 'old']);
    expect((await store.transactions.list()).length).toBe(5);
    expect(await store.integrity()).toBe('');
    await store.close();
  });

  it('refuses a database newer than the latest version (v12)', async () => {
    const conn = await openNodeConnection();
    await conn.setUserVersion(13);
    await expect(runMigrations(conn)).rejects.toBeInstanceOf(MigrationError);
    await conn.close();
  });
});
