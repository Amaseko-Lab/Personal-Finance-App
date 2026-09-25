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
 *    nested `transaction()` calls made through the scope bypass the
 *    connection gate (their owner already holds it) and use the documented
 *    SAVEPOINT semantics for nesting. Each scope has its own gate, so its
 *    sibling nested transactions and direct statements run one at a time and
 *    savepoints can never overlap (see {@link TransactionScope}).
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

/**
 * Admits the operations of one handle strictly one at a time (FIFO): the
 * root operations of a connection, or the statements and nested transactions
 * issued on one {@link TransactionScope}.
 */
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

  /** Settles once everything admitted so far has settled (never rejects). */
  idle(): Promise<void> {
    return this.tail;
  }
}

let savepointSeq = 0;

/**
 * The handle owned by one open transaction (or savepoint).
 *
 * Every scope has its own {@link ConnectionGate} (RC1 B2, round 3). All
 * statements and nested `transaction()` calls made on one scope are admitted
 * through it one at a time, in call order, and a nested transaction holds its
 * parent's gate from `SAVEPOINT` until `RELEASE`/`ROLLBACK TO` completes. So:
 *
 *  - two sibling nested transactions started concurrently on one scope run
 *    one after the other — their savepoints can never overlap;
 *  - a statement issued directly on a parent scope while one of its child
 *    savepoints is open waits until that child has finished, and then runs in
 *    the parent's scope, never inside the child's savepoint (so a child's
 *    rollback cannot take a parent write with it);
 *  - nested-within-nested goes through the child's own gate, so a child never
 *    waits on the parent gate it is holding.
 *
 * Consequence: code running inside a nested callback must use that callback's
 * handle; awaiting the parent handle from inside it would wait on itself.
 */
export class TransactionScope implements SqliteConnection {
  private active = true;
  private readonly gate = new ConnectionGate();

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

  /**
   * End this handle; called by its owner when the transaction/savepoint ends.
   * Work still queued on the handle is then rejected (it checks `active` when
   * admitted), and the returned promise settles once any operation already
   * executing on the handle has finished — so the owner's RELEASE, ROLLBACK
   * or COMMIT is never interleaved with it.
   */
  end(): Promise<void> {
    this.active = false;
    return this.gate.idle();
  }

  private admit<T>(op: () => Promise<T>): Promise<T> {
    try {
      this.check();
    } catch (err) {
      return Promise.reject(err);
    }
    return this.gate.exclusive(async () => {
      this.check();
      return op();
    });
  }

  exec(sql: string): Promise<void> { return this.admit(() => this.raw.exec(sql)); }
  all(sql: string, params?: readonly SqlValue[]): Promise<SqlRow[]> { return this.admit(() => this.raw.all(sql, params)); }
  get(sql: string, params?: readonly SqlValue[]): Promise<SqlRow | undefined> { return this.admit(() => this.raw.get(sql, params)); }
  run(sql: string, params?: readonly SqlValue[]): Promise<void> { return this.admit(() => this.raw.run(sql, params)); }
  runMany(sql: string, rows: ReadonlyArray<readonly SqlValue[]>): Promise<void> { return this.admit(() => this.raw.runMany(sql, rows)); }
  userVersion(): Promise<number> { return this.admit(() => this.raw.userVersion()); }
  setUserVersion(version: number): Promise<void> { return this.admit(() => this.raw.setUserVersion(version)); }
  integrityCheck(): Promise<string> { return this.admit(() => this.raw.integrityCheck()); }

  /**
   * A nested transaction owned by this scope: a SAVEPOINT, admitted through
   * this scope's gate and holding it until the savepoint is released or rolled
   * back. Its success stays part of the enclosing transaction (released, not
   * committed); its failure rolls back to the savepoint and rethrows, and the
   * enclosing transaction's own rollback still undoes everything.
   */
  transaction<T>(fn: (tx: SqliteConnection) => Promise<T>): Promise<T> {
    return this.admit(async () => {
      const name = `MERIDIAN_SP_${++savepointSeq}`;
      await this.raw.exec(`SAVEPOINT ${name}`);
      const child = new TransactionScope(this.raw, this.backend, this.name);
      try {
        const result = await fn(child);
        await child.end();
        await this.raw.exec(`RELEASE ${name}`);
        return result;
      } catch (err) {
        await child.end();
        try {
          await this.raw.exec(`ROLLBACK TO ${name}`);
          await this.raw.exec(`RELEASE ${name}`);
        } catch {
          /* subsumed by the original error */
        }
        throw err;
      }
    });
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
    await scope.end();
    await raw.exec('COMMIT');
    return result;
  } catch (err) {
    await scope.end();
    try {
      await raw.exec('ROLLBACK');
    } catch {
      /* ROLLBACK failure is subsumed by the original error. */
    }
    throw err;
  }
}
