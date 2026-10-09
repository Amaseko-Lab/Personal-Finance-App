import { describe, it, expect } from 'vitest';
import { openNodeConnection } from '../../persistence/node/open-node';
import { openPersistence } from '../../persistence/open';
import { runMigrations, SCHEMA_VERSION } from '../../persistence/migrations';
import { SCHEMA_V1, SCHEMA_V2_ADDITIONS, SCHEMA_V3_ADDITIONS } from '../../persistence/schema';
import { DatabaseTooNewError, MigrationError, isDatabaseTooNewError } from '../../persistence/errors';
import { SqlitePersistenceStore } from '../../persistence/sqlite-repos';
import type { SqliteConnection } from '../../persistence/connection';
import { acceptanceSeed, seedStore } from './spike-fixtures';

/**
 * Spike §12/§13 — schema versioning via `PRAGMA user_version`:
 *   - initial (V1) schema migrates to V2 exactly once, keeping data;
 *   - a V2 database does not re-run the migrations;
 *   - a failed migration rolls back and leaves the DB at its prior, openable
 *     version;
 *   - a DB newer than this build is refused (no silent downgrade).
 *
 * NOTE: the official Node-WASM build is in-memory only (no real FS VFS), so
 * "reopen" across connections is not possible under Vitest; the migration
 * engine's run-once/rollback semantics are proven on one live connection here,
 * and true cross-page-reload durability (with OPFS) is proven by the browser
 * Playwright test.
 */
describe('schema versioning & migration', () => {
  /** A fresh in-memory connection already stamped as a V1 database. */
  async function buildV1Db(): Promise<SqliteConnection> {
    const conn = await openNodeConnection();
    await conn.exec(SCHEMA_V1);
    await conn.setUserVersion(1);
    return conn;
  }

  async function buildV3Db(): Promise<SqliteConnection> {
    const conn = await buildV1Db();
    await conn.exec(SCHEMA_V2_ADDITIONS);
    await conn.exec(SCHEMA_V3_ADDITIONS);
    await conn.setUserVersion(3);
    return conn;
  }

  it('a V1 database migrates to the current version exactly once and keeps its data', async () => {
    const v1 = await buildV1Db();
    // Seed through the repo layer directly (no migration yet — the DB is V1).
    const v1Store = new SqlitePersistenceStore(v1);
    await seedStore(v1Store, acceptanceSeed());

    // Now the normal open path runs the pending migration.
    const { store, schemaVersion } = await openPersistence(v1);
    expect(schemaVersion).toBe(SCHEMA_VERSION);
    expect(await v1.userVersion()).toBe(SCHEMA_VERSION);

    // The V2 column now exists; pre-migration data is untouched.
    const cols = await v1.all('PRAGMA table_info(transactions)');
    expect(cols.some((c) => String(c.name) === 'import_row_id')).toBe(true);

    expect((await store.accounts.list()).length).toBe(2);
    expect((await store.transactions.list()).length).toBe(5);
    expect(await store.integrity()).toBe('');
    await v1.close();
  });

  it('opening an up-to-date database does not re-run the migrations', async () => {
    const conn = await buildV1Db();
    const { store } = await openPersistence(conn); // V1 -> V2
    await seedStore(store, acceptanceSeed());
    expect(await conn.userVersion()).toBe(SCHEMA_VERSION);

    // Running migrations again must be a no-op (if V2 re-ran, the ALTER would
    // collide with the existing column and throw).
    const version = await runMigrations(conn);
    expect(version).toBe(SCHEMA_VERSION);
    expect(await conn.userVersion()).toBe(SCHEMA_VERSION);
    await conn.close();
  });

  it('a failed migration rolls back and leaves the DB at its prior version', async () => {
    const conn = await openNodeConnection();
    await conn.exec(SCHEMA_V1);
    // Add the column by hand so V2's ALTER collides (simulates a
    // partially-applied migration not reflected in user_version).
    await conn.exec('ALTER TABLE transactions ADD COLUMN import_row_id TEXT');
    await conn.setUserVersion(1);

    await expect(runMigrations(conn)).rejects.toBeInstanceOf(MigrationError);
    // Rollback keeps the DB openable at its prior version — a migration must
    // never half-apply.
    expect(await conn.userVersion()).toBe(1);
    const cols = await conn.all('PRAGMA table_info(transactions)');
    expect(cols.length).toBeGreaterThan(0);
    // The V1 schema is still fully usable.
    await conn.run('INSERT INTO accounts (id, name, type, currency) VALUES (?,?,?,?)', [
      'a1', 'Checking', 'checking', 'USD',
    ]);
    await conn.close();
  });

  it('migrates V3 to V4 with data, foreign keys, and indexes intact', async () => {
    const conn = await buildV3Db();
    await conn.run('INSERT INTO accounts (id, name, type, currency) VALUES (?, ?, ?, ?)', [
      'a', 'Checking', 'checking', 'USD',
    ]);
    await conn.run(
      'INSERT INTO transactions (id, account_id, date, amount_cents, currency, status, kind, import_row_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      ['existing', 'a', '2026-09-01', -50n, 'USD', 'cleared', 'expense', 'legacy-row'],
    );

    expect(await runMigrations(conn)).toBe(SCHEMA_VERSION);
    expect(await conn.userVersion()).toBe(SCHEMA_VERSION);
    expect(await conn.get('SELECT id, import_row_id FROM transactions WHERE id = ?', ['existing']))
      .toMatchObject({ id: 'existing', import_row_id: 'legacy-row' });

    const tables = await conn.all(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('import_batches', 'import_rows') ORDER BY name",
    );
    expect(tables.map((row) => row.name)).toEqual(['import_batches', 'import_rows']);
    const indexes = await conn.all(
      "SELECT name FROM sqlite_master WHERE type = 'index' AND name LIKE 'idx_import_%' ORDER BY name",
    );
    expect(indexes.map((row) => row.name)).toEqual([
      'idx_import_batches_account',
      'idx_import_rows_batch',
    ]);
    const batchForeignKeys = await conn.all('PRAGMA foreign_key_list(import_batches)');
    expect(batchForeignKeys).toEqual(expect.arrayContaining([
      expect.objectContaining({ table: 'accounts', from: 'account_id', to: 'id' }),
    ]));
    const rowForeignKeys = await conn.all('PRAGMA foreign_key_list(import_rows)');
    expect(rowForeignKeys).toEqual(expect.arrayContaining([
      expect.objectContaining({ table: 'import_batches', from: 'batch_id', to: 'id' }),
      expect.objectContaining({ table: 'transactions', from: 'transaction_id', to: 'id' }),
    ]));
    await conn.close();
  });

  it('rolls back a forced V4 collision without advancing or leaving partial V4 schema', async () => {
    const conn = await buildV3Db();
    await conn.exec('CREATE TABLE import_rows (collision TEXT)');

    await expect(runMigrations(conn)).rejects.toBeInstanceOf(MigrationError);

    expect(await conn.userVersion()).toBe(3);
    expect(await conn.get(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'import_batches'",
    )).toBeUndefined();
    expect(await conn.all(
      "SELECT name FROM sqlite_master WHERE type = 'index' AND name LIKE 'idx_import_%'",
    )).toEqual([]);
    expect(await conn.all('PRAGMA table_info(import_rows)')).toEqual([
      expect.objectContaining({ name: 'collision' }),
    ]);
    await conn.close();
  });

  it('refuses a database stamped newer than this build (no silent downgrade)', async () => {
    const conn = await openNodeConnection();
    await conn.exec(SCHEMA_V1);
    await conn.setUserVersion(SCHEMA_VERSION + 1);
    const refused = await runMigrations(conn).then(() => null, (e: unknown) => e);
    expect(refused).toBeInstanceOf(MigrationError);
    expect(refused).toBeInstanceOf(DatabaseTooNewError);
    expect(isDatabaseTooNewError(refused)).toBe(true);
    expect(await conn.userVersion()).toBe(SCHEMA_VERSION + 1); // untouched
    await conn.close();
  });
});