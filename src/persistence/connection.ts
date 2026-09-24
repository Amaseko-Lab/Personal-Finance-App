/**
 * The storage-backend seam for the persistence spike.
 *
 * A `SqliteConnection` is a minimal async wrapper over "run some SQL, get some
 * rows, do it atomically". It is implemented twice for the spike:
 *
 *  - `NodeSqliteConnection` — wraps the official `@sqlite.org/sqlite-wasm`
 *    `sqlite3.oo1.DB` directly (in-memory or temp-file), used by the Node
 *    Vitest suite.
 *  - the browser worker client — forwards each call over `postMessage` to a
 *    dedicated Web Worker that holds the same `sqlite3.oo1` DB on the OPFS VFS,
 *    keeping SQL off the main UI thread (and enabling OPFS at all).
 *
 * The repository layer (`sqlite-repos.ts`) depends only on this interface, so
 * SQL is written once and runs identically under both backends. This is the
 * repository seam ARCHITECTURE.md/DATABASE.md describe, kept deliberately tiny
 * for the spike (no query-builder, no ORM).
 *
 * IMPORTANT: nothing in this file (or the repos) reaches into the domain; and
 * nothing here imports OPFS/browser APIs — those live only in the worker.
 */

/** Values we bind to SQLite parameters. `bigint` is used for exact money. */
export type SqlValue = string | number | bigint | null | Uint8Array;

/** A row as returned by a query; column names are keys. */
export type SqlRow = Record<string, SqlValue | undefined>;

export type Listener = (event: string) => void;

export interface SqliteConnection {
  /** The storage backend in use (e.g. `'memory'`, `'file'`, `'opfs'`, `'opfs-sahpool'`). */
  readonly backend: string;
  /** Human-readable DB identity (filename / path), for diagnostics. */
  readonly name: string;

  /** Run one or more SQL statements that return no rows (DDL, PRAGMA). */
  exec(sql: string): Promise<void>;
  /** Run a query and return every matching row. */
  all(sql: string, params?: readonly SqlValue[]): Promise<SqlRow[]>;
  /** Run a query and return the first matching row (or `undefined`). */
  get(sql: string, params?: readonly SqlValue[]): Promise<SqlRow | undefined>;
  /** Run a statement (INSERT/UPDATE/DELETE) and ignore its result rows. */
  run(sql: string, params?: readonly SqlValue[]): Promise<void>;
  /** Execute a prepared statement repeatedly (bulk inserts); commits nothing. */
  runMany(sql: string, rows: ReadonlyArray<readonly SqlValue[]>): Promise<void>;

  /** Read `PRAGMA user_version`. */
  userVersion(): Promise<number>;
  /** Set `PRAGMA user_version`. */
  setUserVersion(version: number): Promise<void>;
  /** Run `PRAGMA integrity_check` and return the text report. */
  integrityCheck(): Promise<string>;

  /**
   * Run `fn` inside a single database transaction (BEGIN…COMMIT / ROLLBACK).
   *
   * `fn` receives `tx`, the handle that owns the transaction: every statement
   * (and every nested `tx.transaction()`, which becomes a SAVEPOINT) that
   * belongs to it MUST go through `tx`. Calls on the root connection are
   * independent operations: they wait until the open transaction has ended
   * and never join it — so calling the root connection from inside `fn` and
   * awaiting it would wait on itself. See `transaction-ownership.ts` (RC1 B2).
   */
  transaction<T>(fn: (tx: SqliteConnection) => Promise<T>): Promise<T>;

  /** Release the connection. */
  close(): Promise<void>;
}
