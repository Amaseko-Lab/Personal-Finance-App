import type { Database } from '@sqlite.org/sqlite-wasm';
import type { SqliteConnection, SqlRow, SqlValue } from '../connection';
import { ConnectionGate, runRootTransaction, type RawSqlOps } from '../transaction-ownership';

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
 *
 * Transaction ownership (RC1 B2): every public method is a *root* operation
 * admitted through this connection's {@link ConnectionGate}; statements that
 * belong to an open transaction go through the handle passed to that
 * transaction's callback. See `transaction-ownership.ts`.
 */
export class Oo1SqliteConnection implements SqliteConnection {
  readonly backend: string;
  readonly name: string;
  private readonly db: Database;
  private _closed = false;
  private readonly gate = new ConnectionGate();
  private readonly raw: RawSqlOps;

  constructor(db: Database, backend: string, name: string) {
    this.db = db;
    this.backend = backend;
    this.name = name;
    const rawAll = async (sql: string, params?: readonly SqlValue[]): Promise<SqlRow[]> => {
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
    };
    const rawGet = async (sql: string, params?: readonly SqlValue[]): Promise<SqlRow | undefined> =>
      (await rawAll(sql, params))[0];
    const rawExec = async (sql: string): Promise<void> => {
      this.db.exec(sql);
    };
    this.raw = {
      exec: rawExec,
      all: rawAll,
      get: rawGet,
      run: async (sql, params) => {
        const stmt = this.db.prepare(sql);
        try {
          if (params) stmt.bind([...params]);
          stmt.step();
        } finally {
          stmt.finalize();
        }
      },
      runMany: async (sql, rows) => {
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
      },
      userVersion: async () => {
        const value = await rawGet('PRAGMA user_version').catch(() => undefined);
        return typeof value?.user_version === 'number' ? value.user_version : 0;
      },
      setUserVersion: async (version) => {
        await rawExec(`PRAGMA user_version = ${Math.trunc(version)}`);
      },
      integrityCheck: async () => {
        const rows = await rawAll('PRAGMA integrity_check');
        return rows
          .map((r) => {
            const first = Object.values(r)[0];
            return first === undefined ? '' : String(first);
          })
          .filter((s) => s.length > 0)
          .join('\n');
      },
    };
  }

  exec(sql: string): Promise<void> {
    return this.gate.exclusive(() => this.raw.exec(sql));
  }
  all(sql: string, params?: readonly SqlValue[]): Promise<SqlRow[]> {
    return this.gate.exclusive(() => this.raw.all(sql, params));
  }
  get(sql: string, params?: readonly SqlValue[]): Promise<SqlRow | undefined> {
    return this.gate.exclusive(() => this.raw.get(sql, params));
  }
  run(sql: string, params?: readonly SqlValue[]): Promise<void> {
    return this.gate.exclusive(() => this.raw.run(sql, params));
  }
  runMany(sql: string, rows: ReadonlyArray<readonly SqlValue[]>): Promise<void> {
    return this.gate.exclusive(() => this.raw.runMany(sql, rows));
  }
  userVersion(): Promise<number> {
    return this.gate.exclusive(() => this.raw.userVersion());
  }
  setUserVersion(version: number): Promise<void> {
    return this.gate.exclusive(() => this.raw.setUserVersion(version));
  }
  integrityCheck(): Promise<string> {
    return this.gate.exclusive(() => this.raw.integrityCheck());
  }

  /** A root transaction: holds the gate from BEGIN to COMMIT/ROLLBACK; `fn` owns it through `tx`. */
  transaction<T>(fn: (tx: SqliteConnection) => Promise<T>): Promise<T> {
    return this.gate.exclusive(() => runRootTransaction(this.raw, this.backend, this.name, fn));
  }

  close(): Promise<void> {
    return this.gate.exclusive(async () => {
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
