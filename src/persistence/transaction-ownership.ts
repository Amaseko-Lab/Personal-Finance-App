/**
 * Transaction ownership for one SQLite connection (1.0.0-rc.1 finding B2).
 *
 * A SQLite connection has one transaction at a time: every statement sent
 * while `BEGIN` is open belongs to it, whoever sent it. Deciding "this call is
 * nested" from a shared depth counter is therefore unsound — an unrelated
 * caller that merely arrives while another transaction is open would be folded
 * into it, so its write could resolve and then be erased by that transaction's
 * rollback, or a rejected write could be committed by someone else's COMMIT.
 *
 * Browsers have no async-context API, so ownership is passed explicitly:
 *
 *  - The connection is the **root** handle. Every root operation (plain
 *    statements and root `transaction()` calls) is admitted through one
 *    per-connection {@link SerialGate}, one at a time, in call order. A root
 *    transaction holds the gate from `BEGIN` until `COMMIT`/`ROLLBACK` has
 *    completed, so no independent operation can reach the database while it
 *    is open — it waits, then runs on its own.
 *  - The transaction callback receives a {@link TransactionHandle}: the only
 *    handle whose statements belong to that transaction. `handle.transaction()`
 *    is a genuine nested transaction (a uniquely named SAVEPOINT).
 *  - Operations on one handle are also admitted one at a time, and a nested
 *    transaction holds its parent handle until its savepoint is released or
 *    rolled back, so sibling savepoints can never interleave.
 *  - A handle expires when its transaction or savepoint ends; later use throws
 *    rather than writing into an unrelated transaction.
 *
 * Contract for callers: inside a transaction callback, use the handle it was
 * given. Awaiting the root connection (or its parent handle) from inside the
 * callback waits for the transaction that is waiting for it.
 */

import type { SqliteConnection, SqlRow, SqlValue } from './connection';
import { InvalidStoreStateError } from './errors';

/** The unguarded statement surface of one connection. */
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

/** Runs admitted operations strictly one at a time, in admission order. */
export class SerialGate {
  private tail: Promise<unknown> = Promise.resolve();

  run<T>(op: () => Promise<T>): Promise<T> {
    const result = this.tail.then(op);
    // The next operation waits for this one to settle, whatever its outcome.
    this.tail = result.catch(() => undefined);
    return result;
  }

  /** Settles once everything admitted so far has settled. */
  idle(): Promise<void> {
    return this.tail.then(() => undefined);
  }
}

let savepointSequence = 0;

/** The handle that owns one open transaction or savepoint. */
export class TransactionHandle implements SqliteConnection {
  private active = true;
  private readonly gate = new SerialGate();

  constructor(
    private readonly raw: RawSqlOps,
    readonly backend: string,
    readonly name: string,
  ) {}

  /** Expire the handle, then wait for any operation already running on it. */
  end(): Promise<void> {
    this.active = false;
    return this.gate.idle();
  }

  private admit<T>(op: () => Promise<T>): Promise<T> {
    const guarded = async (): Promise<T> => {
      if (!this.active) throw new InvalidStoreStateError('a transaction handle was used after its transaction ended');
      return op();
    };
    return this.active ? this.gate.run(guarded) : guarded();
  }

  exec(sql: string): Promise<void> { return this.admit(() => this.raw.exec(sql)); }
  all(sql: string, params?: readonly SqlValue[]): Promise<SqlRow[]> { return this.admit(() => this.raw.all(sql, params)); }
  get(sql: string, params?: readonly SqlValue[]): Promise<SqlRow | undefined> { return this.admit(() => this.raw.get(sql, params)); }
  run(sql: string, params?: readonly SqlValue[]): Promise<void> { return this.admit(() => this.raw.run(sql, params)); }
  runMany(sql: string, rows: ReadonlyArray<readonly SqlValue[]>): Promise<void> { return this.admit(() => this.raw.runMany(sql, rows)); }
  userVersion(): Promise<number> { return this.admit(() => this.raw.userVersion()); }
  setUserVersion(version: number): Promise<void> { return this.admit(() => this.raw.setUserVersion(version)); }
  integrityCheck(): Promise<string> { return this.admit(() => this.raw.integrityCheck()); }

  /** A nested transaction: a SAVEPOINT that holds this handle until it ends. */
  transaction<T>(fn: (tx: SqliteConnection) => Promise<T>): Promise<T> {
    const savepoint = `MERIDIAN_SP_${++savepointSequence}`;
    return this.admit(() =>
      runOwned(this.raw, this.backend, this.name, fn, {
        begin: `SAVEPOINT ${savepoint}`,
        commit: [`RELEASE ${savepoint}`],
        rollback: [`ROLLBACK TO ${savepoint}`, `RELEASE ${savepoint}`],
      }),
    );
  }

  async close(): Promise<void> {
    throw new InvalidStoreStateError('a connection cannot be closed from inside one of its transactions');
  }
}

interface Boundary {
  readonly begin: string;
  readonly commit: readonly string[];
  readonly rollback: readonly string[];
}

async function runOwned<T>(
  raw: RawSqlOps,
  backend: string,
  name: string,
  fn: (tx: SqliteConnection) => Promise<T>,
  boundary: Boundary,
): Promise<T> {
  await raw.exec(boundary.begin);
  const handle = new TransactionHandle(raw, backend, name);
  let result: T;
  try {
    result = await fn(handle);
    await handle.end();
    for (const sql of boundary.commit) await raw.exec(sql);
  } catch (err) {
    await handle.end();
    try {
      for (const sql of boundary.rollback) await raw.exec(sql);
    } catch {
      /* the original error is the one that matters */
    }
    throw err;
  }
  return result;
}

/**
 * The root half of a connection: every public connection method goes through
 * {@link root}; {@link transaction} holds the gate from BEGIN to COMMIT/ROLLBACK.
 */
export class TransactionOwnership {
  private readonly gate = new SerialGate();

  constructor(
    private readonly raw: RawSqlOps,
    private readonly identity: () => { readonly backend: string; readonly name: string },
  ) {}

  root<T>(op: () => Promise<T>): Promise<T> {
    return this.gate.run(op);
  }

  transaction<T>(fn: (tx: SqliteConnection) => Promise<T>): Promise<T> {
    return this.gate.run(() => {
      const { backend, name } = this.identity();
      return runOwned(this.raw, backend, name, fn, { begin: 'BEGIN', commit: ['COMMIT'], rollback: ['ROLLBACK'] });
    });
  }
}
