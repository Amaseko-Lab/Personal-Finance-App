import type { SqliteConnection } from './connection';
import { runMigrations } from './migrations';
import { SqlitePersistenceStore, type PersistenceStore } from './sqlite-repos';

/**
 * Bring a raw connection under schema control and return a ready
 * {@link PersistenceStore}:
 *
 *  1. enable foreign-key enforcement (SQLite doesn't enable it by default,
 *     and the WASM build is no exception) and best-effort WAL journaling;
 *  2. run any pending schema migrations (V1 → V2);
 *  3. wrap the connection in the repository store.
 *
 * Everything here is storage-backend agnostic, so the exact same call
 * initializes a Node in-memory DB (tests), a Node file DB (harness), or a
 * browser OPFS DB (via the worker connection). Returns the schema version the
 * migrated database ended at.
 */
export async function openPersistence(
  conn: SqliteConnection,
): Promise<{ store: PersistenceStore; schemaVersion: number }> {
  // Foreign keys are off by default per-connection — turn them on explicitly.
  await conn.exec('PRAGMA foreign_keys = ON');
  // WAL is best-effort (no-op on some backends/transient DBs).
  try {
    await conn.exec('PRAGMA journal_mode = WAL');
  } catch {
    /* WAL unavailable (e.g. some OPFS variants) — not fatal. */
  }

  const schemaVersion = await runMigrations(conn);
  const store = new SqlitePersistenceStore(conn);
  return { store, schemaVersion };
}
