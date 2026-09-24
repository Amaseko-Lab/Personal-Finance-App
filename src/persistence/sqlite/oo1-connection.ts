import type { Database } from '@sqlite.org/sqlite-wasm';
import type { SqliteConnection, SqlRow, SqlValue } from '../connection';

/**
 * A `SqliteConnection` over the official `@sqlite.org/sqlite-wasm`
 * `sqlite3.oo1.Database` object.
 *
 * This is the shared SQL engine used two ways:
 *  - in Node (Vitest): wrapping an in-memory or temp-file `oo1.DB`;
 *  - in the browser worker: wrapping an `oo1.OpfsDb`/`oo1.DB` on the OPFS VFS.
 *
 * All methods are async in signature but the underlying `oo1` API is
 * synchronous; the promises just expose the async seam the browser worker
 * client shares. `INTEGER` columns round-trip as JS `bigint` (exact across the
 * full signed 64-bit range), which is what the money boundary relies on.
 */
export class Oo1SqliteConnection implements SqliteConnection {
  readonly backend: string;
  readonly name: string;
  private readonly db: Database;
  private _closed = false;
  private _txnDepth = 0;
  /**
   * Serializes independent (non-nested) `transaction()` calls (#B2). Two
   * unrelated callers invoking `transaction()` concurrently — e.g. via
   * `Promise.all` — used to be told apart from genuine nesting purely by
   * `_txnDepth > 0`, which cannot distinguish "a call made from inside the
   * currently running transaction's own callback" from "an unrelated call
   * that happens to arrive while another transaction is open". That let an
   * independent write share the active transaction's fate: it could resolve
   * as if it had succeeded and then be silently erased by an unrelated
   * failure's ROLLBACK. Any call that arrives while `_txnDepth === 0` now
   * queues behind the currently running root transaction instead of being
   * folded into it, so independent transactions never interleave — each one
   * fully commits or rolls back before the next begins. A call that arrives
   * while `_txnDepth > 0` is, by construction, a synchronous descendant of
   * the transaction currently running on this connection (nothing else can
   * reach `_txnDepth > 0` — every other caller is parked in the queue), so it
   * keeps using SAVEPOINT-based nesting as before.
   */
  private _queue: Promise<void> = Promise.resolve();

  constructor(db: Database, backend: string, name: string) {
    this.db = db;
    this.backend = backend;
    this.name = name;
  }

  async exec(sql: string): Promise<void> {
    this.db.exec(sql);
  }

  async all(sql: string, params?: readonly SqlValue[]): Promise<SqlRow[]> {
    const stmt = this.db.prepare(sql);
    try {
      if (params && params.length > 0) stmt.bind([...params]);
      const columns = stmt.getColumnNames();
      const rows: SqlRow[] = [];
      while (stmt.step()) {
        const row: SqlRow = {};
        for (let i = 0; i < columns.length; i++) {
          row[columns[i]!] = toSqlValue(stmt.get(i));
        }
        rows.push(row);
      }
      return rows;
    } finally {
      stmt.finalize();
    }
  }

  async get(sql: string, params?: readonly SqlValue[]): Promise<SqlRow | undefined> {
    const rows = await this.all(sql, params);
    return rows[0];
  }

  async run(sql: string, params?: readonly SqlValue[]): Promise<void> {
    const stmt = this.db.prepare(sql);
    try {
      if (params) stmt.bind([...params]);
      stmt.step();
    } finally {
      stmt.finalize();
    }
  }

  async runMany(sql: string, rows: ReadonlyArray<readonly SqlValue[]>): Promise<void> {
    const stmt = this.db.prepare(sql);
    try {
      for (const row of rows) {
        stmt.bind([...row]);
        stmt.step();
        stmt.reset();
        stmt.clearBindings();
      }
    } finally {
      stmt.finalize();
    }
  }

  async userVersion(): Promise<number> {
    const value = await this.get('PRAGMA user_version').catch(() => undefined);
    return typeof value?.user_version === 'number' ? value.user_version : 0;
  }

  async setUserVersion(version: number): Promise<void> {
    await this.exec(`PRAGMA user_version = ${Math.trunc(version)}`);
  }

  async integrityCheck(): Promise<string> {
    const rows = await this.all('PRAGMA integrity_check');
    const parts = rows
      .map((r) => {
        const first = Object.values(r)[0];
        return first === undefined ? '' : String(first);
      })
      .filter((s) => s.length > 0);
    return parts.join('\n');
  }

  async transaction<T>(fn: () => Promise<T>): Promise<T> {
    // Reentrant-safe: the top-level call opens a real transaction; nested calls
    // use savepoints so an inner atomic write (e.g. restore → saveMany) is
    // still atomic without deadlocking on "a transaction within a transaction".
    if (this._txnDepth > 0) {
      return this.runTransactionBody(fn);
    }
    // Root transaction: queue behind any other root transaction already in
    // flight so independent callers are strictly serialized (#B2) rather than
    // being merged into whichever transaction happens to be open when they
    // arrive.
    const runner = this._queue.then(() => this.runTransactionBody(fn));
    // The queue itself must always advance, even when `runner` rejects —
    // only `runner`'s rejection should propagate to this call's caller.
    this._queue = runner.then(
      () => undefined,
      () => undefined,
    );
    return runner;
  }

  private async runTransactionBody<T>(fn: () => Promise<T>): Promise<T> {
    const depth = ++this._txnDepth;
    const name = depth > 1 ? `MERIDIAN_SP_${depth}` : null;
    if (name !== null) {
      this.db.exec(`SAVEPOINT ${name}`);
    } else {
      this.db.exec('BEGIN');
    }
    try {
      const result = await fn();
      if (name !== null) {
        this.db.exec(`RELEASE ${name}`);
      } else {
        this.db.exec('COMMIT');
      }
      return result;
    } catch (err) {
      try {
        if (name !== null) {
          this.db.exec(`ROLLBACK TO ${name}`);
          this.db.exec(`RELEASE ${name}`);
        } else {
          this.db.exec('ROLLBACK');
        }
      } catch {
        /* ROLLBACK failure is subsumed by the original error. */
      }
      throw err;
    } finally {
      this._txnDepth--;
    }
  }

  async close(): Promise<void> {
    if (this._closed) return;
    this._closed = true;
    try {
      this.db.close();
    } catch {
      /* already closed / transient — treat as closed. */
    }
  }
}

/**
 * Normalize a value returned by `sqlite3.oo1` into our `SqlValue` shape.
 * The oo1 `get()` may type blobs as `ArrayBuffer`; we keep byte arrays as
 * `Uint8Array` and pass everything else (null, number, bigint, string) through.
 */
function toSqlValue(raw: unknown): SqlValue | undefined {
  if (raw === undefined || raw === null) return null;
  if (typeof raw === 'string' || typeof raw === 'number' || typeof raw === 'bigint') return raw;
  if (raw instanceof Uint8Array) return raw;
  if (globalThis.ArrayBuffer && raw instanceof ArrayBuffer) return new Uint8Array(raw);
  return String(raw) as SqlValue;
}
