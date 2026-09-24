/**
 * Transaction ownership for a single SQLite connection (RC1 finding B2).
 *
 * A SQLite connection has exactly one transaction at a time, so every
 * statement sent while `BEGIN` is open belongs to that transaction, whoever
 * sent it. Inferring "this call is nested" from a shared depth counter is
 * therefore unsound: an unrelated caller that happens to arrive while another
 * transaction is open would be folded into it, and could resolve as if it had
 * committed only to be erased by that transaction's later rollback (or, in
 * reverse, a rejected write could be committed by someone else's COMMIT).
 *
 * Ownership is made explicit instead:
 *
 *  - The connection itself is a **root** handle. Every root operation — a
 *    plain `run`/`get`/`exec`, and every root `transaction()` — is admitted
 *    through one per-connection {@link ConnectionGate}, strictly one at a
 *    time. A root transaction holds the gate from `BEGIN` until its
 *    `COMMIT`/`ROLLBACK` has completed, so nothing that does not own the
 *    transaction can reach the database while it is open.
 *  - The transaction callback receives a {@link TransactionScope}: the only
 *    handle that may issue statements inside that transaction. Statements and
 *    nested `transaction()` calls made through the scope bypass the gate
 *    (their owner already holds it) and use the documented SAVEPOINT
 *    semantics for nesting.
 *  - A scope is invalidated the moment its transaction (or savepoint) ends,
 *    so a handle that leaks past its transaction cannot write into a later,
 *    unrelated one.
 *
 * Nesting is thus decided by *which handle the call is made on*, never by
 * timing or by how many transactions happen to be open.
 */

import type { SqliteConnection, SqlRow, SqlValue } from './connection';
import { InvalidStoreStateError } from './errors';

/** The raw, unguarded statement surface of one connection. */
export interface RawSqlOps {
  exec(sql: string): Promise<void>;
  all(sql: string, params?: readonly SqlValue[]): Promise<SqlRow[]>;
  get(sql: string, params?: readonly SqlValue[]): Promise<SqlRow | undefined>;
  run(sql: string, params?: readonly SqlValue[]): Promise<void>;
  runMany(sql: string, rows: ReadonlyArray<readonly SqlValue[]>): Promise<void>;
  userVersion(): Promise<number>;
  setUserVersion(version: number): Promise<void>;
  integrityCheck(): Promise<string>;
}

/** Admits root operations on one connection strictly one at a time (FIFO). */
export class ConnectionGate {
  private tail: Promise<void> = Promise.resolve();

  exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.tail.then(fn);
    // The gate must always advance; only `run`'s own caller observes its outcome.
    this.tail = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }
}

let savepointSeq = 0;

/** The handle owned by one open transaction (or savepoint). */
export class TransactionScope implements SqliteConnection {
  private active = true;

  constructor(
    private readonly raw: RawSqlOps,
    readonly backend: string,
    readonly name: string,
  ) {}

  private check(): void {
    if (!this.active) {
      throw new InvalidStoreStateError('transaction handle used after its transaction ended');
    }
  }

  /** Invalidate this handle; called by its owner when the transaction/savepoint ends. */
  end(): void {
    this.active = false;
  }

  async exec(sql: string): Promise<void> { this.check(); return this.raw.exec(sql); }
  async all(sql: string, params?: readonly SqlValue[]): Promise<SqlRow[]> { this.check(); return this.raw.all(sql, params); }
  async get(sql: string, params?: readonly SqlValue[]): Promise<SqlRow | undefined> { this.check(); return this.raw.get(sql, params); }
  async run(sql: string, params?: readonly SqlValue[]): Promise<void> { this.check(); return this.raw.run(sql, params); }
  async runMany(sql: string, rows: ReadonlyArray<readonly SqlValue[]>): Promise<void> { this.check(); return this.raw.runMany(sql, rows); }
  async userVersion(): Promise<number> { this.check(); return this.raw.userVersion(); }
  async setUserVersion(version: number): Promise<void> { this.check(); return this.raw.setUserVersion(version); }
  async integrityCheck(): Promise<string> { this.check(); return this.raw.integrityCheck(); }

  /**
   * A nested transaction owned by this scope: a SAVEPOINT. Its success stays
   * part of the enclosing transaction (released, not committed); its failure
   * rolls back to the savepoint and rethrows, and the enclosing transaction's
   * own rollback still undoes everything.
   */
  async transaction<T>(fn: (tx: SqliteConnection) => Promise<T>): Promise<T> {
    this.check();
    const name = `MERIDIAN_SP_${++savepointSeq}`;
    await this.raw.exec(`SAVEPOINT ${name}`);
    const child = new TransactionScope(this.raw, this.backend, this.name);
    try {
      const result = await fn(child);
      child.end();
      await this.raw.exec(`RELEASE ${name}`);
      return result;
    } catch (err) {
      child.end();
      try {
        await this.raw.exec(`ROLLBACK TO ${name}`);
        await this.raw.exec(`RELEASE ${name}`);
      } catch {
        /* subsumed by the original error */
      }
      throw err;
    }
  }

  async close(): Promise<void> {
    throw new InvalidStoreStateError('a connection cannot be closed from inside one of its transactions');
  }
}

/**
 * Run a root transaction. The caller must invoke this through its
 * connection's {@link ConnectionGate} so the gate is held from BEGIN to
 * COMMIT/ROLLBACK.
 */
export async function runRootTransaction<T>(
  raw: RawSqlOps,
  backend: string,
  name: string,
  fn: (tx: SqliteConnection) => Promise<T>,
): Promise<T> {
  await raw.exec('BEGIN');
  const scope = new TransactionScope(raw, backend, name);
  try {
    const result = await fn(scope);
    scope.end();
    await raw.exec('COMMIT');
    return result;
  } catch (err) {
    scope.end();
    try {
      await raw.exec('ROLLBACK');
    } catch {
      /* ROLLBACK failure is subsumed by the original error. */
    }
    throw err;
  }
}
