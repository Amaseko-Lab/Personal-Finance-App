import type { Database } from '@sqlite.org/sqlite-wasm';
import type { SqliteConnection, SqlRow, SqlValue } from '../connection';
import { TransactionOwnership } from '../transaction-ownership';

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
  private readonly ownership: TransactionOwnership;

  constructor(db: Database, backend: string, name: string) {
    this.db = db;
    this.backend = backend;
    this.name = name;
    this.ownership = new TransactionOwnership(
      {
        exec: (sql) => this.rawExec(sql),
        all: (sql, params) => this.rawAll(sql, params),
        get: (sql, params) => this.rawGet(sql, params),
        run: (sql, params) => this.rawRun(sql, params),
        runMany: (sql, rows) => this.rawRunMany(sql, rows),
        userVersion: () => this.rawUserVersion(),
        setUserVersion: (version) => this.rawSetUserVersion(version),
        integrityCheck: () => this.rawIntegrityCheck(),
      },
      () => ({ backend: this.backend, name: this.name }),
    );
  }

  private async rawExec(sql: string): Promise<void> {
    this.db.exec(sql);
  }

  private async rawAll(sql: string, params?: readonly SqlValue[]): Promise<SqlRow[]> {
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

  private async rawGet(sql: string, params?: readonly SqlValue[]): Promise<SqlRow | undefined> {
    const rows = await this.rawAll(sql, params);
    return rows[0];
  }

  private async rawRun(sql: string, params?: readonly SqlValue[]): Promise<void> {
    const stmt = this.db.prepare(sql);
    try {
      if (params) stmt.bind([...params]);
      stmt.step();
    } finally {
      stmt.finalize();
    }
  }

  private async rawRunMany(sql: string, rows: ReadonlyArray<readonly SqlValue[]>): Promise<void> {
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

  private async rawUserVersion(): Promise<number> {
    const value = await this.rawGet('PRAGMA user_version').catch(() => undefined);
    return typeof value?.user_version === 'number' ? value.user_version : 0;
  }

  private async rawSetUserVersion(version: number): Promise<void> {
    await this.rawExec(`PRAGMA user_version = ${Math.trunc(version)}`);
  }

  private async rawIntegrityCheck(): Promise<string> {
    const rows = await this.rawAll('PRAGMA integrity_check');
    const parts = rows
      .map((r) => {
        const first = Object.values(r)[0];
        return first === undefined ? '' : String(first);
      })
      .filter((s) => s.length > 0);
    return parts.join('\n');
  }

  // Every public method is a root operation admitted through the ownership
  // gate; statements inside an open transaction go through the handle passed
  // to its callback, which nests as savepoints (see `transaction-ownership.ts`).

  exec(sql: string): Promise<void> { return this.ownership.root(() => this.rawExec(sql)); }
  all(sql: string, params?: readonly SqlValue[]): Promise<SqlRow[]> { return this.ownership.root(() => this.rawAll(sql, params)); }
  get(sql: string, params?: readonly SqlValue[]): Promise<SqlRow | undefined> { return this.ownership.root(() => this.rawGet(sql, params)); }
  run(sql: string, params?: readonly SqlValue[]): Promise<void> { return this.ownership.root(() => this.rawRun(sql, params)); }
  runMany(sql: string, rows: ReadonlyArray<readonly SqlValue[]>): Promise<void> { return this.ownership.root(() => this.rawRunMany(sql, rows)); }
  userVersion(): Promise<number> { return this.ownership.root(() => this.rawUserVersion()); }
  setUserVersion(version: number): Promise<void> { return this.ownership.root(() => this.rawSetUserVersion(version)); }
  integrityCheck(): Promise<string> { return this.ownership.root(() => this.rawIntegrityCheck()); }

  transaction<T>(fn: (tx: SqliteConnection) => Promise<T>): Promise<T> {
    return this.ownership.transaction(fn);
  }

  close(): Promise<void> {
    return this.ownership.root(async () => {
      if (this._closed) return;
      this._closed = true;
      try {
        this.db.close();
      } catch {
        /* already closed / transient — treat as closed. */
      }
    });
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
