import { describe, it, expect } from 'vitest';
import { openNodeConnection } from '../../persistence/node/open-node';
import { openPersistence } from '../../persistence/open';
import { runMigrations, SCHEMA_VERSION } from '../../persistence/migrations';
import { SCHEMA_V1 } from '../../persistence/schema';
import { MigrationError } from '../../persistence/errors';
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

  it('refuses a database stamped newer than this build (no silent downgrade)', async () => {
    const conn = await openNodeConnection();
    await conn.exec(SCHEMA_V1);
    await conn.setUserVersion(SCHEMA_VERSION + 1);
    await expect(runMigrations(conn)).rejects.toBeInstanceOf(MigrationError);
    expect(await conn.userVersion()).toBe(SCHEMA_VERSION + 1); // untouched
    await conn.close();
  });
});