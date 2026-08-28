import sqlite3Init from '@sqlite.org/sqlite-wasm';
import { Oo1SqliteConnection } from '../sqlite/oo1-connection';

let initPromise: Promise<Awaited<ReturnType<typeof sqlite3Init>>> | null = null;

/** Lazily initialize the (singleton) SQLite WASM module. */
function getSqlite3(): Promise<Awaited<ReturnType<typeof sqlite3Init>>> {
  initPromise ??= sqlite3Init();
  return initPromise;
}

/**
 * Open a Node-local SQLite connection for the persistence spike tests.
 *
 * `{ filename: ':memory:' }` (default) uses a fresh in-memory database per open,
 * ideal for deterministic unit tests. A real file path opens (creating if
 * needed) a durable on-disk database — used by the spike harness and the
 * performance sanity check.
 */
export async function openNodeConnection(options?: {
  readonly filename?: string;
}): Promise<Oo1SqliteConnection> {
  const filename = options?.filename ?? ':memory:';
  const sqlite3 = await getSqlite3();
  const db =
    filename === ':memory:' ? new sqlite3.oo1.DB() : new sqlite3.oo1.DB(filename, 'c');
  return new Oo1SqliteConnection(db, filename === ':memory:' ? 'memory' : 'file', filename);
}
